"""Absorption-edge regression matrix against bundled RietX, not replacement factors."""
import copy
import importlib
import inspect
import json
import tempfile
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parent))
import numpy as np
import rietx as rx
from rietx.project import Project
from rietx.gui.session import GuiSession, GuiError
from rietx.schemas.instrument import EmissionLine
from rietx.crystallography.dispersion import dispersion, edges, near_edge
from rietx.crystallography.attenuation import _HC_EV_ANGSTROM
from rietx.model.forward import compile_model
from rietx_compat import check_runtime, OLD, NEW, RESOLVE, RESOLVE_NEW, GUARD, GUARD_NEW
from refinement_dispersion import (configure_source, preflight, validate_policy, annotate_export,
    install_session, DispersionPreparationError, KEY)

TEMPLATE="""data_synthetic
_cell_length_a 5
_cell_length_b 5
_cell_length_c 5
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
_space_group_name_H-M_alt 'P 1'
_space_group_IT_number 1
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
_atom_site_occupancy
{element}1 {element} 0 0 0 1
"""

class DispersionTests(unittest.TestCase):
    def setUp(self):
        check_runtime();self.temp=tempfile.TemporaryDirectory(prefix='rietx-edge-');self.folder=Path(self.temp.name)
        self.x=np.arange(10,60,.15)
        self.flat=rx.PatternData(two_theta=self.x.tolist(),intensity=np.full(len(self.x),10.).tolist())
    def tearDown(self):self.temp.cleanup()
    def structure(self,element='Eu'):
        path=self.folder/(element+'.cif');path.write_text(TEMPLATE.format(element=element));return rx.Structure.from_cif(str(path))
    def instrument(self,wavelength=1.5406):
        i=rx.Instrument.debye_scherrer(wavelength,polarization=.5);i.profile.w.value=.02;return i
    def measured(self,waves=(1.5406,)):
        # API-plumbing fixture only: these are authoritative values at a DIFFERENT,
        # safe wavelength, not claimed measured Eu/Cu values or production defaults.
        fp,fpp=dispersion('Eu',.7107)
        return {'mode':'measured','overrides':[{'element':'Eu','fp':fp,'fpp':fpp,'wavelengths':list(waves),
            'provenance':'SYNTHETIC TEST ONLY: bundled atomic table at 0.7107 A; not measured Eu/Cu data'}]}
    def short_fit(self,structure,instrument,mode,policy=None):
        if policy is not None:configure_source(instrument,policy)
        seed=copy.deepcopy(instrument);seed.source.dispersion=None
        y=np.asarray(rx.Refinement(structure,seed).predict(self.x))+5
        data=rx.PatternData(two_theta=self.x.tolist(),intensity=y.tolist())
        ref=rx.Refinement(structure,instrument);ref.set_vary('*',False)
        plan=rx.RefinementPlan(stages=[rx.Stage('background',['instrument.background.coefficients.0'],max_iter=2,lebail_cycles=2)])
        result=ref.fit(data,mode=mode,plan=plan,telemetry=False)
        predicted=np.asarray(ref.predict(self.x))
        self.assertTrue(np.isfinite(predicted).all());self.assertGreater(predicted.max(),0)
        self.assertTrue(np.isfinite(np.asarray(result.y_calc)).all())
        return ref,result
    def test_eu_cu_reproduces_default_rietveld_refusal(self):
        s,i=self.structure(),self.instrument()
        with self.assertRaisesRegex(ValueError,'absorption edge of Eu'):compile_model(s,i,self.flat,mode='rietveld')
        with self.assertRaises(DispersionPreparationError) as caught:preflight(s,i,'rietveld',folder=self.folder)
        f=caught.exception.failure;self.assertEqual(f['issues'][0]['element'],'Eu');self.assertAlmostEqual(f['issues'][0]['energyKeV'],8.0478,places=4)
        self.assertTrue(f['calculatedEligible'])
        self.assertNotIn('Traceback',f['message']);self.assertIsNotNone(i.source.dispersion)
    def test_actual_eu_structure_regression(self):
        path=Path(__file__).with_name('fixtures')/'eu3bsi7-canonical.cif'
        s=rx.Structure.from_cif(str(path));before=s.model_dump(mode='json')
        self.assertEqual(s.phases[0].atoms[0].label,'Eu01')
        with self.assertRaisesRegex(ValueError,'Eu01'):compile_model(s,self.instrument(),self.flat,mode='rietveld')
        for mode in ('lebail','pawley'):
            with self.subTest(mode=mode):self.short_fit(s,self.instrument(),mode)
        self.assertEqual(s.model_dump(mode='json'),before)
    def test_lebail_complete_forward_and_short_fit(self):self.short_fit(self.structure(),self.instrument(),'lebail')
    def test_pawley_complete_forward_and_short_fit(self):self.short_fit(self.structure(),self.instrument(),'pawley')
    def test_explicit_neglect_has_finite_rietveld_forward_and_short_fit(self):
        i=self.instrument();pol=configure_source(i,{'mode':'neglect'});self.assertIsNone(i.source.dispersion)
        report=preflight(self.structure(),i,'rietveld',pol);self.assertIn('entire source',report['warnings'][0])
        self.short_fit(self.structure(),i,'rietveld',pol)
    def test_synthetic_override_path_has_finite_short_fit(self):
        i=self.instrument();pol=configure_source(i,self.measured());preflight(self.structure(),i,'rietveld',pol)
        self.short_fit(self.structure(),i,'rietveld',pol)
    def test_eu_at_mo_energy_uses_ordinary_tables(self):
        i=self.instrument(.7107);self.assertFalse(preflight(self.structure(),i,'rietveld')['issues'])
        self.short_fit(self.structure(),i,'rietveld')
    def test_holmium_near_its_l3_edge(self):
        edge=min(edges('Ho'),key=lambda e:abs(e-8047.8));i=self.instrument(_HC_EV_ANGSTROM/edge)
        with self.assertRaises(DispersionPreparationError) as caught:preflight(self.structure('Ho'),i,'rietveld')
        self.assertEqual(caught.exception.failure['issues'][0]['element'],'Ho')
    def test_unaffected_iron_cu(self):self.assertFalse(preflight(self.structure('Fe'),self.instrument(),'rietveld')['issues'])
    def test_multiphase_checks_all_phases(self):
        s=rx.Structure(phases=self.structure('Fe').phases+self.structure().phases+self.structure('Ho').phases)
        with self.assertRaises(DispersionPreparationError) as caught:preflight(s,self.instrument(),'rietveld')
        self.assertIn(2,[i['phase'] for i in caught.exception.failure['issues']]);self.assertNotIn(1,[i['phase'] for i in caught.exception.failure['issues']])
    def test_secondary_line_is_checked_and_multi_line_override_requires_every_line(self):
        i=self.instrument(.7107);i.source.lines.append(EmissionLine(wavelength=1.5406,weight={'value':.5}))
        with self.assertRaises(DispersionPreparationError) as caught:preflight(self.structure(),i,'rietveld')
        self.assertTrue(any(issue['line']==2 for issue in caught.exception.failure['issues']))
        with self.assertRaises(ValueError):configure_source(i,self.measured())
        pol=configure_source(i,self.measured((.7107,1.5406)));self.assertFalse(preflight(self.structure(),i,'rietveld',pol)['issues'])
    def test_multi_line_runtime_drift_guard_is_reused(self):
        i=self.instrument(.7107);i.source.lines.append(EmissionLine(wavelength=1.5406,weight={'value':.5}))
        with self.assertRaises(DispersionPreparationError) as caught:preflight(self.structure('Fe'),i,'rietveld')
        self.assertTrue(any('one structure factor' in item['reason'] for item in caught.exception.failure['issues']))
    def test_wavelength_change_revalidates_measured_scope(self):
        i=self.instrument();pol=configure_source(i,self.measured());i.source.lines[0].wavelength.value=.7107
        with self.assertRaisesRegex(ValueError,'every active'):preflight(self.structure(),i,'rietveld',pol)
    def test_runtime_near_edge_advisory_is_not_invented_as_a_new_exclusion(self):
        edge=min(edges('Eu'),key=lambda e:abs(e-8047.8))
        wave=None
        for delta in (35,40,45,-35,-40,-45):
            candidate=_HC_EV_ANGSTROM/(edge+delta)
            try:dispersion('Eu',candidate);wave=candidate;break
            except ValueError:pass
        self.assertIsNotNone(wave);self.assertIsNotNone(near_edge('Eu',wave))
        self.assertTrue(preflight(self.structure(),self.instrument(wave),'rietveld')['warnings'])
    def test_invalid_overrides_and_policy_mismatch_are_rejected(self):
        for change in ({'fpp':-1},{'fp':float('nan')},{'provenance':''},{'wavelengths':[]},{'element':'Eu3+'}):
            pol=self.measured();pol['overrides'][0].update(change)
            with self.assertRaises((ValueError,KeyError)):validate_policy(pol)
        i=self.instrument();i.source.dispersion=None
        with self.assertRaisesRegex(ValueError,'explicitly selected'):preflight(self.structure(),i,'rietveld')
    def test_unaffected_rietveld_numbers_are_bit_identical_to_unpatched_compiler(self):
        forward=importlib.import_module('rietx.model.forward');refine=importlib.import_module('rietx.refine')
        source=inspect.getsource(forward.compile_model).replace(NEW,OLD).replace(RESOLVE_NEW,RESOLVE).replace(GUARD_NEW,GUARD)
        namespace=dict(forward.__dict__);exec(compile(source,'<unpatched-rietx-reference>','exec'),namespace)
        s,i=self.structure('Fe'),self.instrument();actual=rx.Refinement(s,i).predict(self.x)
        with patch.object(refine,'compile_model',namespace['compile_model']):expected=rx.Refinement(s,i).predict(self.x)
        np.testing.assert_array_equal(actual,expected)
    def test_calculated_atomic_factors_and_fixed_line_guard(self):
        import gemmi
        from rietx.crystallography.dispersion import resolve_calculated
        values=[resolve_calculated(['Eu3+'],(wave,))['Eu3+'] for wave in (1.5406,1.5444)]
        np.testing.assert_allclose(values,[-8.92448294+11.27129329j,-8.05673083+11.31772207j],atol=1e-7,rtol=0)
        np.testing.assert_allclose([v.real for v in values],[-8.98129533,-8.11351666],atol=.057)
        np.testing.assert_allclose([v.imag for v in values],[11.27108137,11.31751251],atol=.00022)
        below,above=[resolve_calculated(['Eu'],(gemmi.hc/energy,))['Eu'] for energy in (8051.99,8052.01)]
        self.assertGreater(above.imag-below.imag,1.7)
        with self.assertRaisesRegex(ValueError,'does not support'):
            resolve_calculated(['H'],(1.5406,))
        i=self.instrument();pol=configure_source(i,{'mode':'calculated'});s=self.structure()
        with self.assertRaisesRegex(ValueError,'Fix the wavelength'):
            compile_model(s,i,self.flat,moving_paths={'instrument.source.lines.0.wavelength'})
        for second in (1.5444,1.5406):
            i.source.lines[:]=[i.source.lines[0],EmissionLine(wavelength=second,weight={'value':.5})]
            with self.assertRaisesRegex(ValueError,'exactly one'):
                preflight(s,i,'rietveld',pol)
            with self.assertRaisesRegex(ValueError,'exactly one'):
                compile_model(s,i,self.flat)
        configure_source(i)
        with self.assertRaises(DispersionPreparationError) as caught:
            preflight(s,i,'rietveld')
        self.assertFalse(caught.exception.failure['calculatedEligible'])

    def test_calculated_multiphase_jacobian_and_recompile(self):
        from rietx.optimize.least_squares import _make_jacobian, _make_residual
        from rietx.params.vector import ParameterTable
        from rietx.crystallography.dispersion import resolve_calculated
        s=rx.Structure(phases=[self.structure('Eu').phases[0],self.structure('Fe').phases[0]])
        i=self.instrument();pol=configure_source(i,{'mode':'calculated'})
        ref=rx.Refinement(s,i);ref.set_vary('*',False)
        ref.set_vary('phases.*.scale',True);ref.set_vary('instrument.profile.w',True)
        table=ParameterTable(s,i)
        model=compile_model(s,i,self.flat,moving_paths=set(table.moving_paths))
        expected=resolve_calculated(['Eu','Fe'],(1.5406,))
        for compiled,label in zip(model.phases,expected):
            np.testing.assert_array_equal(compiled.sites.f_anom,[expected[label]])
        jac,res=_make_jacobian(model,table),_make_residual(model,table)
        theta=table.x0()
        for col in range(len(theta)):
            step=np.zeros_like(theta);step[col]=1e-6
            np.testing.assert_allclose(jac(theta)[:,col],(res(theta+step)-res(theta-step))/2e-6,rtol=2e-4,atol=2e-5)
        report=preflight(s,i,'rietveld',pol,self.folder)
        self.assertEqual(set(report['calculation']['factors']),{'Eu','Fe'})
        self.assertEqual(report['calculation']['library'],'Gemmi')
        pattern=self.folder/'calculated.xy'
        np.savetxt(pattern,np.column_stack((self.x,np.full(len(self.x),10.))))
        project=Project.create(self.folder/'calculated.rex',pattern=pattern,structure=s,instrument=i,
                               mode='rietveld',ui={KEY:{'current':report,'history':[report]}})
        reopened=Project.open(project.path)
        self.assertEqual(reopened.doc.ui[KEY]['current'],report)
        self.assertEqual(reopened.refinement.instrument.source.dispersion.table,'gemmi_cromer_liberman')
        target=self.folder/'fit.txt';target.write_text('fit report')
        annotate_export(target,report)
        self.assertEqual(json.loads(target.with_name('fit.txt.dispersion.json').read_text(encoding='utf-8')),report)
        restored=type(i).model_validate_json(i.model_dump_json())
        restored.source.lines[0].wavelength.value=.7107
        updated=compile_model(s,restored,self.flat)
        self.assertNotEqual(updated.phases[0].sites.f_anom[0],model.phases[0].sites.f_anom[0])
        configure_source(restored,{'mode':'neglect'})
        self.assertIsNone(compile_model(s,restored,self.flat).phases[0].sites.f_anom)

    def test_saved_project_history_and_exports_preserve_policy(self):
        from rietx.gui import server
        i=self.instrument();pol=configure_source(i,self.measured());s=self.structure()
        pattern=self.folder/'data.xy';np.savetxt(pattern,np.column_stack((self.x,np.ones(len(self.x)))))
        report=preflight(s,i,'rietveld',pol,self.folder)
        project=Project.create(self.folder/'test.rex',pattern=pattern,structure=s,instrument=i,mode='rietveld',ui={KEY:{'current':report,'history':[report]}})
        session=GuiSession(project,state_dir=self.folder/'gui');install_session(session,self.folder)
        current=server.ROUTES[('GET','/api/desktop/dispersion')](None,None,None)
        self.assertEqual(current['policy'],pol)
        reopened=Project.open(project.path);self.assertEqual(reopened.doc.ui[KEY]['current']['policy'],pol)
        self.assertEqual(reopened.refinement.instrument.source.dispersion.overrides,i.source.dispersion.overrides)
        target=self.folder/'report.txt';target.write_text('fit report');annotate_export(target,report)
        self.assertIn('SYNTHETIC TEST ONLY',target.read_text());self.assertTrue(target.with_name(target.name+'.dispersion.json').exists())
        # In-session source changes are checked before mutation; default policy is never silently changed.
        with self.assertRaises(GuiError):session.params_patch({'values':{'instrument.source.lines.0.wavelength':.7107}})
        self.assertEqual(session._need_project().refinement.instrument.source.lines[0].wavelength.value,1.5406)
    def test_gui_revalidates_mode_and_preserves_explicit_source_choice(self):
        from rietx.gui import server
        i=self.instrument();s=self.structure();pattern=self.folder/'data.xy';np.savetxt(pattern,np.column_stack((self.x,np.ones(len(self.x)))))
        report=preflight(s,i,'lebail',folder=self.folder)
        project=Project.create(self.folder/'test.rex',pattern=pattern,structure=s,instrument=i,mode='lebail',ui={KEY:{'current':report,'history':[report]}})
        session=GuiSession(project,state_dir=self.folder/'gui');install_session(session,self.folder)
        with self.assertRaises(GuiError) as caught:session.project_patch({'mode':'rietveld'})
        self.assertIn('Phase 1',caught.exception.message);self.assertIn('8.0478 keV',caught.exception.message);self.assertTrue(caught.exception.details)
        self.assertEqual(project.doc.mode,'lebail');self.assertIsNotNone(project.refinement.instrument.source.dispersion)
        result=server.ROUTES[('POST','/api/desktop/dispersion')](None,None,{'mode':'neglect'})
        self.assertTrue(result['ok']);session.project_patch({'mode':'rietveld'});self.assertIsNone(project.refinement.instrument.source.dispersion)

    def test_real_bridge_startup_matrix_and_default_refusal(self):
        import os, queue, subprocess, threading, urllib.request
        script=Path(__file__).with_name('gui_bridge.py')
        text=(Path(__file__).with_name('fixtures')/'eu3bsi7-canonical.cif').read_text()
        cases=[('rietveld',{'mode':'table'},False),('lebail',{'mode':'table'},True),
               ('pawley',{'mode':'table'},True),('rietveld',{'mode':'neglect'},True),('rietveld',self.measured(),True),
               ('rietveld',{'mode':'calculated'},True)]
        for index,(mode,policy,success) in enumerate(cases):
            with self.subTest(mode=mode,policy=policy['mode']):
                folder=self.folder/str(index);folder.mkdir()
                request={'folder':str(folder),'method':mode,'wavelength':1.5406,'dispersion':policy,
                    'phases':[{'text':text,'name':'B2Eu6S14Si2','entryId':1}],
                    'points':np.column_stack((self.x,np.full(len(self.x),10.))).tolist()}
                file=folder/'request.json';file.write_text(json.dumps(request))
                stderr=(folder/'stderr.log').open('w')
                proc=subprocess.Popen([sys.executable,'-s','-u',str(script),str(file)],stdout=subprocess.PIPE,
                    stderr=stderr,text=True,encoding='utf-8',env={**os.environ,'PYTHONIOENCODING':'utf-8','OPENBLAS_NUM_THREADS':'1','OMP_NUM_THREADS':'1','NUMBA_CACHE_DIR':str(folder/'cache')})
                lines=queue.Queue()
                def read_lines(stream=proc.stdout):
                    for line in stream:lines.put(line)
                    lines.put(None)
                reader=threading.Thread(target=read_lines,daemon=True);reader.start()
                output=[];boot=None
                try:
                    while True:
                        line=lines.get(timeout=20)
                        if line is None:break
                        output.append(line)
                        try:payload=json.loads(line)
                        except ValueError:continue
                        if isinstance(payload,dict) and 'url' in payload:boot=payload;break
                    if success:
                        self.assertIsNotNone(boot, ''.join(output))
                        with urllib.request.urlopen(boot['url']+'api/instrument',timeout=5) as response:instrument=json.load(response)['instrument']
                        self.assertEqual(instrument['source']['dispersion'] is None,policy['mode']=='neglect')
                        with urllib.request.urlopen(boot['url']+'api/desktop/dispersion',timeout=5) as response:saved=json.load(response)
                        self.assertEqual(saved['policy']['mode'],policy['mode'])
                    else:
                        proc.wait(timeout=5);self.assertEqual(proc.returncode,1)
                        primary=next(line for line in output if line.startswith('CIF_PREPARATION_ERROR '))
                        failure=json.loads(primary.split(' ',1)[1]);self.assertEqual(failure['kind'],'dispersion')
                        self.assertEqual(failure['issues'][0]['element'],'Eu')
                        self.assertTrue((folder/'dispersion-preflight.log').exists());self.assertFalse((folder/'refinement.rex').exists())
                finally:
                    if proc.poll() is None:proc.terminate()
                    proc.wait(timeout=5);reader.join(timeout=2);proc.stdout.close();stderr.close()
                self.assertNotIn('Traceback',(folder/'stderr.log').read_text())
                self.assertEqual(request,json.loads(file.read_text()))

if __name__=='__main__':unittest.main()
