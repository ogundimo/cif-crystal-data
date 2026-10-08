"""Exercise real two-phase GUI sessions, their fit routes and export curves."""
import json, os, subprocess, sys, tempfile, time, urllib.request
from pathlib import Path
import numpy as np
import rietx as rx
sys.path.insert(0,str(Path(__file__).resolve().parent))
from test_refinement import cif

root=Path(__file__).resolve().parents[1]
folder=Path(tempfile.mkdtemp(prefix='rietx-gui-test-'))
phases=[]
for i,text in enumerate([cif,cif.replace('5.64','6.1')]):
    path=folder/f'{i}.cif';path.write_text(text)
    phases.extend(rx.Structure.from_cif(str(path),phase_name=f'phase{i}').phases)
from rietx.schemas.instrument import Geometry
instrument=rx.Instrument.debye_scherrer(1.5406,polarization=.5)
instrument.geometry=Geometry(kind='bragg_brentano',goniometer_radius_mm=250)
x=np.arange(15,65,.05)
y=rx.Refinement(rx.Structure(phases=phases),instrument).predict(x)
for method in ['lebail','pawley','rietveld']:
    work=folder/method;work.mkdir()
    request=work/'request.json'
    request.write_text(json.dumps(dict(folder=str(work),method=method,wavelength=1.5406,phases=[dict(text=cif,name='NaCl'),dict(text=cif.replace('5.64','6.1'),name='second')],points=np.column_stack([x,y]).tolist())))
    log=(work/'stderr.txt').open('w')
    process=subprocess.Popen([sys.executable,'-u',str(root/'engine/gui_bridge.py'),str(request)],stdout=subprocess.PIPE,stderr=log,text=True,env={**os.environ,'OPENBLAS_NUM_THREADS':'1','NUMBA_CACHE_DIR':str(folder/'cache')})
    try:
        line=process.stdout.readline()
        if not line: raise RuntimeError((work/'stderr.txt').read_text())
        url=json.loads(line)['url']
        def api(path,data=None):
            body=None if data is None else json.dumps(data).encode()
            req=urllib.request.Request(url+path,data=body,headers={'Content-Type':'application/json'})
            with urllib.request.urlopen(req,timeout=120) as response:return json.load(response)
        project=api('api/project');assert project['n_phases']==2,project
        with urllib.request.urlopen(url) as response: assert b'assets/' in response.read()
        with urllib.request.urlopen(url+'plotly.js') as response: assert response.status==200
        api('api/run',{'kind':'stage','stage':{'name':'scale test','turn_on':['phases.*.scale'],'max_iter':3,'lebail_cycles':2}})
        for _ in range(600):
            state=api('api/run/state')
            if state.get('state') == 'idle':break
            time.sleep(.2)
        assert not state['run'].get('error'), state
        live=api('api/desktop/live')
        assert live['revision'] > 0 and live['curves'], live
        assert np.allclose(np.array(live['curves']['y_obs'])-live['curves']['y_calc'],live['curves']['delta_raw'])
        curves=api('api/result/window?max_points=200000');result=api('api/result')['result']
        assert len(curves['two_theta'])==len(x)
        assert len(curves['ticks'])==2,curves['ticks']
        assert np.isfinite(result['statistics']['rwp'])
        assert np.allclose(np.array(curves['y_obs'])-curves['y_calc'],curves['delta_raw'])
        for repeat in range(2):
            before=api('api/desktop/live')
            previous=before['revision']
            api('api/run',{'kind':'stage','stage':{'name':'repeat scale','turn_on':['phases.*.scale'],'max_iter':3,'lebail_cycles':2}})
            for _ in range(600):
                state=api('api/run/state')
                if state['state']=='idle':break
                time.sleep(.05)
            again=api('api/desktop/live')
            assert not state['run'].get('error'),state
            assert again['run_id']>before['run_id'],(method,repeat,'run ID did not advance')
            assert again['revision']>previous and again['curves'],(method,repeat,previous,again['revision'])
        print('PASS',method,'two phases, GUI assets, fit and full-resolution plot export',flush=True)
    finally:
        process.terminate();process.wait(timeout=15);log.close()
print('Saved test projects:',folder)




