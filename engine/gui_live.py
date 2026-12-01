"""Desktop-only live plot adapter; leaves the bundled RietX package untouched."""
import shutil
import threading
import time
import json
import copy
from pathlib import Path
import numpy as np
from rietx import RefinementCancelled
from rietx.gui import server
from rietx.model.forward import CompiledModel
from rietx.viz.snapshot import stage_ticks


def install(session, folder):
    from refinement_dispersion import install_session
    install_session(session, folder)
    session.settings_patch({"ui": {"theme": "system"}})
    # Serve a private copy with our plot adapter loaded before the upstream app.
    static = folder / 'desktop-gui'
    shutil.copytree(server.STATIC_DIR, static, dirs_exist_ok=True)
    shutil.copyfile(Path(__file__).with_name('gui_plot.js'), static / 'desktop-plot.js')
    shutil.copyfile(Path(__file__).with_name('gui_desktop.css'), static / 'desktop.css')
    shutil.copyfile(Path(__file__).with_name('gui_cycles.js'), static / 'desktop-cycles.js')
    index = static / 'index.html'
    index.write_text(index.read_text(encoding='utf-8').replace(
        '<head>', '<head><script src="/desktop-plot.js"></script>').replace(
        '</head>', '<link rel="stylesheet" href="/desktop.css"><script defer src="/desktop-cycles.js"></script></head>'), encoding='utf-8')
    server.STATIC_DIR = static
    lock = threading.Lock()
    latest = {'revision': 0, 'curves': None, 'run_id': 0}
    run_mask = {}
    phase_names = []
    last_time = [0.0]
    evaluate = CompiledModel.evaluate
    work = session._work
    from refinement_outputs import metadata

    def project_cycles(project):
        return metadata(project).get('archiveSlot', False)

    def cycle_path(project):
        if getattr(session, 'desktop_outputs', None) is not None:
            if project_cycles(project):
                return project.path / 'desktop-cycles.json'
            if metadata(project).get('outputMethod'):
                return project.path.parent / 'desktop-cycles.json'
        return folder / 'desktop-cycles.json'

    cycle_file = None
    cycles = []
    history_warning = None
    history_writable = True
    def select_cycle_file(project):
        nonlocal cycle_file, cycles, history_warning, history_writable
        path = cycle_path(project)
        if cycle_file == path:
            return
        cycle_file = path
        cycles = []
        history_warning = None
        history_writable = True
        try:
            saved = json.loads(path.read_text(encoding='utf-8'))
            if not isinstance(saved, list) or not all(isinstance(c, dict) and 'project' in c and 'id' in c for c in saved):
                raise ValueError('Unexpected parameter history format.')
            cycles = saved
        except FileNotFoundError:
            pass
        except (OSError, ValueError):
            history_writable = False
            history_warning = ('Existing parameter history could not be read and was left intact. '
                               'New parameter snapshots are available only in this session.')

    select_cycle_file(session._need_project())

    def save_cycles():
        nonlocal history_warning
        if not history_writable:
            return
        temporary = cycle_file.with_suffix('.tmp')
        try:
            temporary.write_text(json.dumps(cycles), encoding='utf-8')
            temporary.replace(cycle_file)
        except OSError as error:
            reason = (error.strerror or str(error))[:200]
            history_warning = (f'Parameter history could not be saved ({reason}). '
                               'The latest parameter snapshots are available only in this session.')
        else:
            if history_warning:
                history_warning = 'A parameter history write failed earlier. The parameter history has since been saved.'

    def begin_cycle():
        nonlocal run_mask, phase_names
        project = session._need_project()
        phase_names = [phase.name for phase in project.refinement.structure.phases]
        run_mask = session._masked_arm(None, None, 6000)
        # Timestamps in RietX have one-second resolution. Each actual worker
        # invocation needs its own identity, even for back-to-back fast fits.
        with lock:
            select_cycle_file(project)
            latest['run_id'] += 1
            latest['curves'] = None
            last_time[0] = 0.0
        before = session.params()
        record = dict(id=len(cycles)+1, project=str(session._need_project().path),
                      phase_names=list(phase_names),
                      atom_labels=[[atom.label for atom in phase.atoms]
                                   for phase in session._need_project().refinement.structure.phases],
                      before=before['parameters'], before_node=before['head'],
                      after=None, after_node=None, status='running')
        with lock:
            cycles.append(record)
            save_cycles()
        return record

    def finish_cycle(record, status):
        after = session.params()
        with lock:
            # A native failure may have advanced the in-memory head without
            # persisting it. Do not advertise that state as a saved restore point.
            record.update(after=after['parameters'],
                          after_node=None if status == 'failed' else after['head'],
                          status=status)
            save_cycles()

    def start_work(call, stream, summarize):
        record = None
        outputs = getattr(session, 'desktop_outputs', None)

        def report(result):
            if outputs is not None:
                try:
                    outputs.finish(session._need_project(), result)
                except Exception as error:
                    # Reporting is optional and never changes native run status.
                    outputs.warning = f'Could not update refinement outputs from saved history: {error}'

        def call_with_history(events, token):
            nonlocal record
            # Enter through native _work first so its exception handling and
            # cleanup already own the run, including errors while taking snapshots.
            record = begin_cycle()
            completed = False
            status = 'failed'
            try:
                result = call(events, token)
                completed = True
                return result
            except RefinementCancelled:
                status = 'cancelled'
                raise
            finally:
                if not completed:
                    finish_cycle(record, status)
                    report(None)

        def summarize_with_history(result, token):
            status = 'failed'
            try:
                summary = summarize(result, token)
                status = summary.get('status', 'finished')
                return summary
            finally:
                # Finish while the native run still owns the project. Once it
                # publishes idle, the next run may already be changing the head.
                finish_cycle(record, status)
                report(result if status != 'failed' else None)

        return work(call_with_history, stream, summarize_with_history)

    session._work = start_work

    def capture(model, values, intensities=None):
        result = evaluate(model, values, intensities)
        now = time.monotonic()
        # Read arrays on the solver thread, never evaluate/mutate a running
        # model from an HTTP request. Throttle visualization, not the solver.
        if threading.current_thread().name.endswith('-gui-run') and now-last_time[0] >= .2:
            last_time[0] = now
            try:
                x = np.asarray(model.tt)
                obs, calc = np.asarray(model.y_obs), np.asarray(result)
                background = np.asarray(model.background(values))
                sigma = np.asarray(model.sigma)
                if len(x) < 2 or not all(np.all(np.isfinite(a)) for a in (obs, calc, background)):
                    return result
                # Shared extrema-preserving sample indices for every trace.
                delta = obs-calc
                indices = {0, len(x)-1}
                for block in np.array_split(np.arange(len(x)), min(600, len(x))):
                    for curve in (obs, calc, background, delta):
                        indices.add(int(block[np.argmin(curve[block])]))
                        indices.add(int(block[np.argmax(curve[block])]))
                ids = sorted(indices)
                weighted = np.divide(delta, sigma, out=np.zeros_like(delta), where=sigma>0)
                curves = dict(weighted=model.sigma_measured, two_theta=x[ids].tolist(), y_obs=obs[ids].tolist(),
                              y_calc=calc[ids].tolist(), y_background=background[ids].tolist(),
                              delta_raw=delta[ids].tolist(), delta=weighted[ids].tolist(),
                              cumulative_chi2=np.cumsum(weighted**2)[ids].tolist())
                positions = stage_ticks(model, values)
                curves['ticks'] = {phase_names[i]: positions[f'phase {i}']['two_theta'] for i in range(len(model.phases))}
                curves.update(run_mask)
                with lock:
                    latest.update(revision=latest['revision']+1, curves=curves)
            except Exception:
                # A visualization failure must not abort or alter a fit.
                pass
        return result

    CompiledModel.evaluate = capture

    def live(_session, _query, _body):
        state = session.run_state()
        with lock:
            payload = dict(latest)
        return {**payload, 'state': state['state'], 'run': state['run']}

    server.ROUTES[('GET', '/api/desktop/live')] = live

    def cycle_history(_session, _query, _body):
        project = session._need_project()
        with lock:
            select_cycle_file(project)
            records = copy.deepcopy([c for c in cycles if project_cycles(project) or c['project'] == str(project.path)])
            warning = history_warning
        return dict(cycles=records, current=session.params(), running=session.run_state()['state'] != 'idle',
                    warning=warning,
                    phase_names=[phase.name for phase in session._need_project().refinement.structure.phases],
                    atom_labels=[[atom.label for atom in phase.atoms]
                                 for phase in session._need_project().refinement.structure.phases])

    def restore_cycle(_session, _query, body):
        from rietx.gui.session import GuiError
        project = session._need_project()
        with lock:
            select_cycle_file(project)
            record = next((c for c in cycles if c['id'] == body.get('id')
                           and (project_cycles(project) or c['project'] == str(project.path))), None)
            side = body.get('side')
            node = record.get(side+'_node') if record and side in ('before', 'after') else None
        if not node:
            raise GuiError('That cycle snapshot is not available.')
        # The native operation guards against running fits and restores the
        # complete model, including vary flags, while retaining every branch.
        return session.history_checkout({'node_id': node})

    server.ROUTES[('GET', '/api/desktop/cycles')] = cycle_history
    server.ROUTES[('POST', '/api/desktop/cycles/restore')] = restore_cycle
