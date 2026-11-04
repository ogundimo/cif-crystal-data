"""Launch the bundled RietX GUI with the desktop's live-plot adapter."""
import json
import sys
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
from rietx.gui.session import GuiSession
from rietx.gui.server import serve


def main():
    request = json.loads(Path(sys.argv[1]).read_text(encoding='utf-8'))
    folder = Path(request['folder'])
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
    pattern = folder / 'experimental.xy'
    pattern.write_text('\n'.join(f'{p[0]} {p[1]}' for p in request['points']), encoding='utf-8')
    instrument = rx.Instrument.debye_scherrer(request['wavelength'], polarization=0.5)
    instrument.geometry = Geometry(kind='bragg_brentano', goniometer_radius_mm=250)
    policy = configure_source(instrument, request.get('dispersion'))
    report = preflight(rx.Structure(phases=phases), instrument, request['method'], policy, folder)
    project = Project.create(folder / 'refinement.rex', pattern=pattern,
                             structure=rx.Structure(phases=phases), instrument=instrument,
                             mode=request['method'])
    project.doc.ui[KEY] = {'current':report,'history':[report]}
    project.save()
    session = GuiSession(project, state_dir=folder.parent / 'gui-state')
    install(session, folder)
    serve(session, port=0, open_browser=False, machine=True)


if __name__ == '__main__':
    try:
        main()
    except (CifPreparationError, DispersionPreparationError) as error:
        print('CIF_PREPARATION_ERROR ' + json.dumps(error.failure), flush=True)
        sys.exit(1)

