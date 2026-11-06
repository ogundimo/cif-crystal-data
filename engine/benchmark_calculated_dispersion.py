"""Reproduce the archived Eu fit using the production calculated policy."""
import hashlib
import json
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parent))

import numpy as np
import rietx as rx
from rietx.schemas.instrument import BackgroundChebyshev, Geometry
from refinement_dispersion import configure_source, preflight
from rietx_compat import check_runtime


def main(request_path, cif_path):
    check_runtime()
    paths = (Path(request_path), Path(cif_path))
    hashes = [hashlib.sha256(path.read_bytes()).hexdigest() for path in paths]
    request = json.loads(paths[0].read_text(encoding='utf-8'))
    points = np.asarray(request['points'])
    assert len(points) == 5087 and request['wavelength'] == 1.5406
    structure = rx.Structure.from_cif(str(paths[1]))
    atoms = structure.phases[0].atoms
    instrument = rx.Instrument.debye_scherrer(request['wavelength'], polarization=.5)
    instrument.geometry = Geometry(kind='bragg_brentano', goniometer_radius_mm=250)
    instrument.profile.w.value = .02
    instrument.background = BackgroundChebyshev.with_terms(6, vary=False)
    baseline = instrument.background.coefficients[0].value = float(np.percentile(points[:,1],10))
    policy = configure_source(instrument, {'mode':'calculated'})
    provenance = preflight(structure, instrument, 'rietveld', policy)
    ref = rx.Refinement(structure, instrument)
    prediction = np.asarray(ref.predict(points[:,0]))
    ref.set_values({'phases.0.scale':max(1e-8,float(np.sum(points[:,1]-baseline)/np.sum(prediction-baseline)))})
    ref.set_vary('*', False)
    plan = rx.RefinementPlan(stages=[
        rx.Stage('background-scale',['instrument.background.c*','phases.*.scale'],max_iter=12),
        rx.Stage('cell-profile',['phases.*.cell.*','instrument.profile.u','instrument.profile.v',
                                 'instrument.profile.w','instrument.profile.x','instrument.profile.y'],max_iter=18),
    ])
    result = ref.fit(rx.PatternData(two_theta=points[:,0].tolist(),intensity=points[:,1].tolist()),
                     mode='rietveld', plan=plan, telemetry=False)
    assert ref.fitted_structure.phases[0].atoms == atoms
    assert hashes == [hashlib.sha256(path.read_bytes()).hexdigest() for path in paths]
    stats = result.model_dump(mode='json')['statistics']
    residual = points[:,1] - np.asarray(result.y_calc)
    weights = 1/np.maximum(points[:,1],1)
    rwp = float(100*np.sqrt(np.sum(weights*residual**2)/np.sum(weights*points[:,1]**2)))
    assert abs(rwp-7.0904051801) <= .005, rwp
    print(json.dumps({'rwpPercent':rwp, 'statistics':stats, 'status':result.status,
                      'cell':ref.fitted_structure.phases[0].cell.lengths_angles(),
                      'inputHashes':dict(zip(map(str,paths),hashes)), 'dispersion':provenance},indent=2))


if __name__ == '__main__':
    main(*sys.argv[1:])
