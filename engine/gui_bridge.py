"""Launch the bundled RietX GUI with the desktop's live-plot adapter."""
import json
import os
import shutil
import sys
import tempfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from rietx_compat import check_runtime
check_runtime()
from refinement_dispersion import configure_source, preflight, DispersionPreparationError, KEY
from gui_live import install
from refinement_cif import prepare_phase_files, CifPreparationError
import rietx as rx
from rietx.project import Project
from rietx.schemas.instrument import Geometry
from rietx.gui.session import EXPORT_DEFAULTS, GuiError, GuiSession
from rietx.gui.server import serve
from refinement_outputs import DesktopOutputs, PROJECT_KEY, allocate_output, export_folder, metadata
from refinement_archive import ArchiveError, ProjectSlot, archive_for, document, lease, recovery_path, slot_for


class RecoveryError(Exception):
    pass


class DesktopSession(GuiSession):
    """Remember this window's project separately from the shared recent list."""
    def __init__(self, project, folder, state_dir=None, app_version=None, locked=None):
        self.project_marker = folder / 'active-project.json'
        self.app_version = app_version
        self.project_lease = locked
        self.staged_slot = None
        super().__init__(project, state_dir=state_dir or folder.parent / 'gui-state')
        self.desktop_outputs = DesktopOutputs(self)
        self.desktop_outputs.install()
        self._record_project(project)

    def _record_project(self, project):
        temporary = self.project_marker.with_suffix('.tmp')
        path = str(project.path.resolve())
        info = metadata(project)
        record = ({key:info[key] for key in ('archiveSlot', 'id', 'source', 'outputMethod')} | {'path':path}
                  if info.get('archiveSlot') else path)
        temporary.write_text(json.dumps(record), encoding='utf-8')
        temporary.replace(self.project_marker)

    def _adopt(self, project):
        # Refuse switching if we cannot identify the new project on recovery.
        with self._cond:
            if self.staged_slot:
                slot, locked = self.staged_slot
                try:
                    with slot.publish(project.path.resolve(), metadata(project)['id']) as path:
                        selected = Project.open(path, backend=self.backend, solver=self.solver)
                        self._record_project(selected)
                except BaseException:
                    self._record_project(self._need_project())
                    raise
                self._select_project(selected, locked, record=False)
                self.remember_archive(slot)
            else:
                self._select_project(project)

    def _select_project(self, project, locked=None, record=True):
        if record:
            self._record_project(project)
        super()._adopt(project)
        previous, self.project_lease = self.project_lease, locked
        if previous and previous != locked:
            previous[0].close()
        self.desktop_outputs.warning = ''
        self.desktop_outputs.current_fit = None
        self.desktop_outputs.pending_source = None

    def remember_archive(self, slot):
        if slot.published_archive:
            self._remember(slot.published_archive)
            self._remember(self._need_project().path)

    def project_open(self, body):
        with self._cond:
            self._require_idle()
            locked = None
            try:
                path = Path(body['path']).resolve(strict=True)
                if path.is_file() and path.name == 'project.json':
                    path = path.parent
                info = document(path).get('ui', {}).get(PROJECT_KEY, {})
                key = project_lock(path, info)
                if key and self.project_lease and self.project_lease[1] == key:
                    locked = self.project_lease
                elif key:
                    locked = (lease(key), key)
                if key and document(path).get('ui', {}).get(PROJECT_KEY, {}).get('id') != info.get('id'):
                    raise ArchiveError('The saved project changed while opening. Select it again.')
                project = Project.open(path, backend=self.backend, solver=self.solver)
                self._select_project(project, locked)
                return self.project_doc()
            except (OSError, ValueError, KeyError, TypeError) as error:
                if locked and locked != self.project_lease:
                    locked[0].close()
                raise GuiError(str(error), code='PROJECT_ERROR') from error

    def project_new(self, body):
        with self._cond:
            self._require_idle()
            locked = None
            try:
                source = self.desktop_outputs.resolve_pattern(body)
                if source is None:
                    return super().project_new(body)
                mode = body.get('mode') or 'rietveld'
                output = allocate_output(source, mode)
                slot = ProjectSlot(source, mode)
                locked = (slot.acquire(), slot.lock)
                self.staged_slot = (slot, locked)
                extra = dict(source=str(source), id=output.name, outputMethod=mode, archiveSlot=True,
                             version=self.app_version or metadata(self._need_project()).get('version'))
                return super().project_new({**body, 'path':str(output / 'refinement.rex'),
                        'ui':{**(body.get('ui') or {}), PROJECT_KEY:extra}})
            except (OSError, ValueError, KeyError, TypeError) as error:
                raise GuiError(f'Could not create the method-specific project: {error}', code='PROJECT_PATH') from error
            finally:
                self.staged_slot = None
                if locked and locked != self.project_lease:
                    locked[0].close()

    def export_desktop(self, kind, body, annotate):
        if kind not in EXPORT_DEFAULTS:
            return super().export(kind, body)
        with self._cond:
            self._require_idle()
            explicit = body.get('filename')
            try:
                root = export_folder(self._need_project())
                root.mkdir(exist_ok=True)
                candidate = root / (explicit or EXPORT_DEFAULTS[kind])
                parent = candidate.parent.resolve(strict=True)
                parent.relative_to(root)
                target = parent / candidate.name
                fd, name = tempfile.mkstemp(prefix='.xray-export-', suffix=target.suffix, dir=parent)
                os.close(fd)
                temporary = Path(name)
                provenance = temporary.with_name(temporary.name + '.dispersion.json')
                try:
                    exported = super().export(kind, {'filename':str(temporary.relative_to(root))})
                    annotate(temporary)
                    destination = target
                    suffix = 2
                    while True:
                        sidecar = destination.with_name(destination.name + '.dispersion.json')
                        reserved = []
                        try:
                            for path in (destination, sidecar):
                                with path.open('xb'):
                                    reserved.append(path)
                        except FileExistsError:
                            for path in reserved:
                                path.unlink()
                            if explicit:
                                raise ValueError(f'An export already exists at {destination}. Choose another name.')
                            destination = target.with_name(f'{target.stem}-{suffix}{target.suffix}')
                            suffix += 1
                        except OSError:
                            for path in reserved:
                                path.unlink()
                            raise
                        else:
                            try:
                                os.replace(temporary, destination)
                                os.replace(provenance, sidecar)
                            except OSError:
                                for path in reserved:
                                    path.unlink(missing_ok=True)
                                raise
                            break
                    return {**exported, 'path':str(destination), 'name':destination.name}
                finally:
                    temporary.unlink(missing_ok=True)
                    provenance.unlink(missing_ok=True)
            except (OSError, ValueError, TypeError) as error:
                raise GuiError(f'Could not save the RietX export: {error}', code='EXPORT_PATH') from error


def project_lock(path, info):
    slot = slot_for(info)
    if slot is None:
        return None
    archive = archive_for(path, info, slot)
    if archive is None and slot.journal.exists():
        raise ArchiveError(f'An archive transaction was interrupted. Start New Refinement again to recover it, or inspect {slot.journal}.')
    if slot.root.resolve() != slot.root:
        raise ArchiveError(f'The method folder points to another directory: {slot.root}')
    return archive / '.xray-open.lock' if archive else slot.lock


def reopen_project(previous, folder, saved):
    marker = previous / 'active-project.json'
    try:
        doc_path = saved / 'project.json'
        doc = json.loads(doc_path.read_text(encoding='utf-8'))
        destination = folder / 'refinement.rex'
        destination.mkdir()
        # Copy the durable project files, not live telemetry, temp writes or
        # process state. Validate the copy with the native project reader.
        names = {'project.json', doc['history_file'], *(item['filename'] for item in doc['patterns'])}
        for name in names:
            relative = Path(name)
            if relative.anchor or '..' in relative.parts:
                raise ValueError(f'Unsupported project file path: {name}')
            source = (saved / relative).resolve(strict=True)
            source.relative_to(saved)
            target = destination / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, target)
        project = Project.open(destination)
        info = metadata(project)
        archive = archive_for(saved, info, slot_for(info))
        if archive:
            info['archiveDirectory'] = str(archive)
            project.save()
    except (OSError, ValueError, KeyError, TypeError) as error:
        raise RecoveryError(f'{marker}\n{error}') from error

    # Carry only desktop snapshots that refer to persisted native history.
    # The previous diagnostic files are still available in the old folder.
    # Copy the app's fit payloads and native run logs, keeping them within the
    # recovered project. The old project and its exports remain untouched.
    for name, patterns in [('exports', ('xray-fit-*.json',)), ('live', ('*/events.jsonl', '*/meta.json', '*/status.json', '*/snapshot.json', '*/summary.txt'))]:
        for pattern in patterns:
            for source in (saved / name).glob(pattern):
                try:
                    source.resolve(strict=True).relative_to(saved)
                    if not source.is_file():
                        continue
                    target = destination / source.relative_to(saved)
                    target.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(source, target)
                except (OSError, ValueError) as error:
                    print(f'Could not copy optional fit record {source}: {error}', file=sys.stderr)
    try:
        cycle_root = saved if metadata(project).get('archiveSlot') else saved.parent if metadata(project).get('outputMethod') else previous
        cycles = json.loads((cycle_root / 'desktop-cycles.json').read_text(encoding='utf-8'))
        retained = []
        for cycle in cycles:
            if not metadata(project).get('archiveSlot') and Path(cycle['project']).resolve() != saved:
                continue
            cycle['project'] = str(project.path)
            if cycle.get('before_node') not in project.history.nodes:
                continue
            if cycle.get('after_node') not in project.history.nodes:
                cycle.update(after=None, after_node=None)
            if cycle.get('status') == 'running':
                cycle['status'] = 'interrupted'
            cycle['id'] = len(retained) + 1
            retained.append(cycle)
        cycle_root = project.path if metadata(project).get('archiveSlot') else folder
        (cycle_root / 'desktop-cycles.json').write_text(json.dumps(retained), encoding='utf-8')
    except FileNotFoundError:
        pass  # Optional cycle history may never have been written.
    except (OSError, ValueError, KeyError, TypeError) as error:
        print(f'Could not copy optional parameter history from {previous}: {error}', file=sys.stderr)
    return project


def main():
    request = json.loads(Path(sys.argv[1]).read_text(encoding='utf-8'))
    folder = Path(request['folder'])
    if 'reopenFrom' in request:
        previous = Path(request['reopenFrom'])
        try:
            marker = previous / 'active-project.json'
            saved = recovery_path(marker)
            key = project_lock(saved, document(saved).get('ui', {}).get(PROJECT_KEY, {}))
        except (OSError, ValueError, KeyError, TypeError) as error:
            raise RecoveryError(str(error)) from error
        locked = (lease(key), key) if key else None
        try:
            if recovery_path(marker) != saved:
                raise RecoveryError('The saved project moved during recovery. Reopen RietX again.')
        except (OSError, ValueError, KeyError, TypeError) as error:
            raise RecoveryError(str(error)) from error
        project = reopen_project(previous, folder, saved)
        session = DesktopSession(project, folder, request.get('stateDir'), locked=locked)
        install(session, folder)
        serve(session, port=0, open_browser=False, machine=True)
        return
    paths = prepare_phase_files(folder, request['phases'])
    phases = []
    for i, (item, path) in enumerate(zip(request['phases'], paths)):
        try:
            phases.extend(rx.Structure.from_cif(str(path), phase_name=item['name']).phases)
        except Exception as error:
            from refinement_cif import failure_for
            failure = failure_for(i, item, path, error)
            failure['details'] = f"Phase {i+1} (entry {item.get('entryId')})\nCIF: {path}\n{failure['details']}\nDiagnostic log: {folder / 'cif-preflight.log'}"
            with (folder / 'cif-preflight.log').open('a', encoding='utf-8') as log:
                log.write(json.dumps(failure) + '\n')
            raise CifPreparationError(failure) from error
    instrument = rx.Instrument.debye_scherrer(request['wavelength'], polarization=0.5)
    instrument.geometry = Geometry(kind='bragg_brentano', goniometer_radius_mm=250)
    policy = configure_source(instrument, request.get('dispersion'))
    report = preflight(rx.Structure(phases=phases), instrument, request['method'], policy, folder)
    native = folder / 'refinement.rex'
    native.mkdir()
    pattern = native / 'experimental.xy'
    if 'points' in request:
        pattern.write_text('\n'.join(f'{p[0]} {p[1]}' for p in request['points']), encoding='utf-8')
    else:
        (folder / 'experimental.xy').rename(pattern)
    project = Project.create(native, pattern=pattern,
                             structure=rx.Structure(phases=phases), instrument=instrument,
                             mode=request['method'])
    project.doc.ui[KEY] = {'current':report,'history':[report]}
    if request.get('desktop'):
        project.doc.ui[PROJECT_KEY] = {**request['desktop'], 'archiveSlot':True}
        diagnostics = native / 'preflight'
        diagnostics.mkdir()
        for source in [*paths, folder / 'cif-preflight.log', folder / 'dispersion-preflight.log', folder / 'dispersion-policy.json']:
            if source.is_file():
                shutil.copyfile(source, diagnostics / source.name)
    project.save()
    slot = slot_for(metadata(project))
    if slot:
        locked = (slot.acquire(), slot.lock)
        with slot.publish(native.resolve(), metadata(project)['id']) as path:
            project = Project.open(path)
            session = DesktopSession(project, folder, request.get('stateDir'), locked=locked)
            install(session, folder)
        session.remember_archive(slot)
    else:
        session = DesktopSession(project, folder, request.get('stateDir'))
        install(session, folder)
    serve(session, port=0, open_browser=False, machine=True)


if __name__ == '__main__':
    try:
        main()
    except (CifPreparationError, DispersionPreparationError) as error:
        print('CIF_PREPARATION_ERROR ' + json.dumps(error.failure), flush=True)
        sys.exit(1)
    except RecoveryError as error:
        print('RIETX_RECOVERY_ERROR ' + json.dumps({
            'message': 'Could not reopen the saved RietX project. Check that its project, pattern and history files are available.',
            'details': str(error)[:4000],
        }), flush=True)
        sys.exit(1)
    except ArchiveError as error:
        print('RIETX_ARCHIVE_ERROR ' + json.dumps({'message':str(error), 'details':str(error)}), flush=True)
        sys.exit(1)

