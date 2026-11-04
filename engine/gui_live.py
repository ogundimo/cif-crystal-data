"""Desktop-only live plot adapter; leaves the bundled RietX package untouched."""
import shutil
import threading
import time
import json
import copy
from pathlib import Path
import numpy as np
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
    cycle_file = folder / 'desktop-cycles.json'
    try:
        cycles = json.loads(cycle_file.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        cycles = []

    def save_cycles():
        temporary = cycle_file.with_suffix('.tmp')
        temporary.write_text(json.dumps(cycles), encoding='utf-8')
        temporary.replace(cycle_file)

    def start_work(*args, **kwargs):
        nonlocal run_mask, phase_names
        phase_names = [phase.name for phase in session._need_project().refinement.structure.phases]
        run_mask = session._masked_arm(None, None, 6000)
        # Timestamps in RietX have one-second resolution. Each actual worker
        # invocation needs its own identity, even for back-to-back fast fits.
        with lock:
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
        try:
            return work(*args, **kwargs)
        finally:
            after = session.params()
            with lock:
                record.update(after=after['parameters'], after_node=after['head'],
                              status=session.run_state()['run'].get('status', 'finished'))
                save_cycles()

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
        project = str(session._need_project().path)
        with lock:
            records = copy.deepcopy([c for c in cycles if c['project'] == project])
        return dict(cycles=records, current=session.params(), running=session.run_state()['state'] != 'idle',
                    phase_names=[phase.name for phase in session._need_project().refinement.structure.phases],
                    atom_labels=[[atom.label for atom in phase.atoms]
                                 for phase in session._need_project().refinement.structure.phases])

    def restore_cycle(_session, _query, body):
        from rietx.gui.session import GuiError
        project = str(session._need_project().path)
        with lock:
            record = next((c for c in cycles if c['id'] == body.get('id') and c['project'] == project), None)
            side = body.get('side')
            node = record.get(side+'_node') if record and side in ('before', 'after') else None
        if not node:
            raise GuiError('That cycle snapshot is not available.')
        # The native operation guards against running fits and restores the
        # complete model, including vary flags, while retaining every branch.
        return session.history_checkout({'node_id': node})

    server.ROUTES[('GET', '/api/desktop/cycles')] = cycle_history
    server.ROUTES[('POST', '/api/desktop/cycles/restore')] = restore_cycle
