"""Fast startup/preflight checks using the actual bundled Gemmi and RietX reader."""
import contextlib
import copy
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parent))
import gemmi
import gui_bridge
from refinement_cif import prepare_phase_files, validate_phase, CifPreparationError

CIF = """data_clean
_cell_length_a 5.64
_cell_length_b 5.64
_cell_length_c 5.64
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
Na1 Na 0.123456789123456 0.2 0.3 0.8
Cl1 Cl 0.5 0.5 0.5 1
"""

class PreflightTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='cif-preflight-test-')
        self.folder = Path(self.temp.name)
    def tearDown(self):
        self.temp.cleanup()
    def items(self):
        return [dict(text=CIF,name='NaCl',entryId=7),dict(text=CIF,name='second',entryId=12)]
    def request(self,items):
        value=dict(folder=str(self.folder),phases=items,method='rietveld',wavelength=1.5406,points=[[10,1],[20,2]])
        path=self.folder/'request.json';path.write_text(json.dumps(value),encoding='utf-8')
        return path,value
    def test_every_file_is_written_before_validation(self):
        visited=[]
        def validate(path):
            self.assertTrue((self.folder/'phase-1.cif').exists());self.assertTrue((self.folder/'phase-2.cif').exists())
            visited.append(path.name);return validate_phase(path)
        paths=prepare_phase_files(self.folder,self.items(),validate)
        self.assertEqual(visited,['phase-1.cif','phase-2.cif'])
        small=gemmi.read_small_structure(str(paths[0]))
        self.assertEqual(small.sites[0].occ,.8);self.assertEqual(small.sites[0].fract.x,.123456789123456)
    def test_bad_phase_retains_cif_and_phase_specific_location_log(self):
        items=self.items();items[1]['text']+="_audit_creation_method 'unterminated\n"
        with self.assertRaises(CifPreparationError) as caught:prepare_phase_files(self.folder,items)
        failure=caught.exception.failure
        self.assertEqual(failure['phase'],2);self.assertEqual(failure['entryId'],12)
        self.assertIn('line',failure);self.assertIn('column',failure)
        self.assertTrue((self.folder/'phase-2.cif').exists());self.assertIn('phase-2.cif',(self.folder/'cif-preflight.log').read_text())
    def test_invalid_phase_does_not_skip_other_validation(self):
        visited=[]
        def validate(path):
            visited.append(path.name)
            if path.name=='phase-1.cif':raise ValueError('injected validation failure')
            return validate_phase(path)
        with self.assertRaises(CifPreparationError):prepare_phase_files(self.folder,self.items(),validate)
        self.assertEqual(visited,['phase-1.cif','phase-2.cif'])
    def test_unknown_or_conflicting_space_group_is_rejected(self):
        for text in [CIF.replace("'P 1'","'Not a space group'"),CIF.replace('_space_group_IT_number 1','_space_group_IT_number 225')]:
            with self.assertRaises(CifPreparationError):prepare_phase_files(self.folder,[dict(text=text)])
    def test_nonfinite_cell_and_missing_sites_are_rejected(self):
        for text in [CIF.replace('_cell_length_a 5.64','_cell_length_a NaN'),CIF.split('loop_')[0]]:
            with self.assertRaises(CifPreparationError):prepare_phase_files(self.folder,[dict(text=text)])
    def test_all_preflight_completes_before_rietx_structure_loading_and_normal_launch(self):
        items=self.items();path,request=self.request(items);original=copy.deepcopy(request)
        visited=[];real_prepare=prepare_phase_files;real_read=gui_bridge.rx.Structure.from_cif
        def validate(cif_path):visited.append(cif_path.name);return validate_phase(cif_path)
        def prepare(folder,phases):return real_prepare(folder,phases,validate)
        def read(*args,**kwargs):
            self.assertEqual(visited,['phase-1.cif','phase-2.cif']);return real_read(*args,**kwargs)
        with patch.object(sys,'argv',['gui_bridge.py',str(path)]),patch.object(gui_bridge,'prepare_phase_files',prepare),patch.object(gui_bridge.rx.Structure,'from_cif',side_effect=read) as reader,patch.object(gui_bridge.Project,'create') as project,patch.object(gui_bridge,'DesktopSession'),patch.object(gui_bridge,'install'),patch.object(gui_bridge,'serve') as serve:
            gui_bridge.main()
            self.assertEqual(reader.call_count,2);project.assert_called_once();serve.assert_called_once()
            self.assertEqual(project.call_args.kwargs['mode'],'rietveld')
            self.assertEqual(project.call_args.kwargs['instrument'].source.lines[0].wavelength.value,1.5406)
        self.assertEqual(request,original);self.assertEqual(json.loads(path.read_text()),request)
    def test_one_bad_phase_prevents_all_rietx_structure_loading(self):
        items=self.items();items[1]['text']+="_bad 'unterminated\n";path,_=self.request(items)
        with patch.object(sys,'argv',['gui_bridge.py',str(path)]),patch.object(gui_bridge.rx.Structure,'from_cif') as reader,patch.object(gui_bridge.Project,'create') as project,patch.object(gui_bridge,'serve') as serve:
            with self.assertRaises(CifPreparationError):gui_bridge.main()
            reader.assert_not_called();project.assert_not_called();serve.assert_not_called()
    def test_bad_phase_process_reports_structured_error_without_python_traceback(self):
        items=self.items();items[1]['text']+="_bad 'unterminated\n";path,_=self.request(items)
        result=subprocess.run([sys.executable,'-B',str(Path(gui_bridge.__file__)),str(path)],capture_output=True,text=True,timeout=30)
        self.assertNotEqual(result.returncode,0);self.assertNotIn('Traceback',result.stderr)
        line=next(line for line in result.stdout.splitlines() if line.startswith('CIF_PREPARATION_ERROR '))
        self.assertEqual(json.loads(line.split(' ',1)[1])['phase'],2)

if __name__=='__main__':unittest.main()
