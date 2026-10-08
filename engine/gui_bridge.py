"""Launch the bundled RietX GUI with the desktop's live-plot adapter."""
import json
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from gui_live import install
import rietx as rx
from rietx.project import Project
from rietx.schemas.instrument import Geometry
from rietx.gui.session import GuiSession
from rietx.gui.server import serve


def main():
    request = json.loads(Path(sys.argv[1]).read_text(encoding='utf-8'))
    folder = Path(request['folder'])
    phases = []
    for i, item in enumerate(request['phases']):
        path = folder / f'phase-{i + 1}.cif'
        path.write_text(item['text'], encoding='utf-8')
        phases.extend(rx.Structure.from_cif(str(path), phase_name=item['name']).phases)
    pattern = folder / 'experimental.xy'
    pattern.write_text('\n'.join(f'{p[0]} {p[1]}' for p in request['points']), encoding='utf-8')
    instrument = rx.Instrument.debye_scherrer(request['wavelength'], polarization=0.5)
    instrument.geometry = Geometry(kind='bragg_brentano', goniometer_radius_mm=250)
    project = Project.create(folder / 'refinement.rex', pattern=pattern,
                             structure=rx.Structure(phases=phases), instrument=instrument,
                             mode=request['method'])
    session = GuiSession(project, state_dir=folder.parent / 'gui-state')
    install(session, folder)
    serve(session, port=0, open_browser=False, machine=True)


if __name__ == '__main__':
    main()

