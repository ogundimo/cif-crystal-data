import {describe,expect,it} from 'vitest';
import {readFileSync,mkdtempSync,copyFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {parseCif,FORMULA_TAG_PRIORITY} from './cifParser';
import {importCifFolder} from '../main/ingest';
import type {EntryWriteItem} from '../main/db';
const mpds=readFileSync(join(process.cwd(),'src/parser/formula-fixtures/mpds-k2s.cif'),'utf8');
const legacy=readFileSync(join(process.cwd(),'src/parser/__fixtures__/synthetic-test.cif'),'utf8');
const noFormula=mpds.replace(/^_pauling_file_chemical_formula.*$/m,'');
const simple=(tags='',sites='K1 K 0.25 0.25 0.25 1\nS1 S 0 0 0 1',symmetry="'x,y,z'")=>`data_test
${tags}
_cell_length_a 5
_cell_length_b 5
_cell_length_c 5
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
_space_group_IT_number 1
_space_group_name_H-M_alt 'P 1'
loop_
_space_group_symop_operation_xyz
${symmetry}
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
_atom_site_occupancy
${sites}
`;
describe('centralized formula fallbacks',()=>{
 it('keeps the requested priority centralized',()=>{expect(FORMULA_TAG_PRIORITY).toEqual(['_chemical_formula_sum','_chemical_formula_structural','_chemical_formula_moiety','_pauling_file_chemical_formula']);});
 it('preserves standard sum output and its element counts',()=>{
  const e=parseCif(mpds.replace('_pauling_file_chemical_formula K2S',"_chemical_formula_sum 'K2 S'"));
  expect(e.formula).toBe('K2S1');expect(e.elements).toEqual([{element:'K',count:2},{element:'S',count:1}]);
 });
 it('accepts compact structural fallback before moiety and MPDS',()=>{
  expect(parseCif(mpds+"\n_chemical_formula_structural K3S\n_chemical_formula_moiety 'K4 S1'\n").formula).toBe('K3S');
 });
 it('accepts moiety fallback before MPDS',()=>{
  expect(parseCif(mpds+"\n_chemical_formula_moiety '2(K1),S1'\n").formula).toBe('K2S1');
 });
 it('imports the exact reported compact MPDS K2S formula',()=>{expect(parseCif(mpds).formula).toBe('K2S');});
 it('honors CIF tag case, quotation, surrounding whitespace and unknown placeholders',()=>{
  const text=mpds.replace('_pauling_file_chemical_formula K2S',`_PaUlInG_FiLe_ChEmIcAl_FoRmUlA "  K2S  "`)+"\n_chemical_formula_sum '?'\n_chemical_formula_structural '.'\n";
  expect(parseCif(text).formula).toBe('K2S');
 });
 it('prefers explicit tags over a conflicting derived composition',()=>{expect(parseCif(mpds.replace('K2S','K3S')).formula).toBe('K3S');});
 it('does not silently replace a malformed explicit formula with derived atoms',()=>{expect(()=>parseCif(mpds.replace('K2S','not_a_formula'))).toThrow('Unable to parse formula');});
 it('retains all original structural fields and ignores MPDS metadata',()=>{
  const a=parseCif(mpds),b=parseCif(mpds.replace('_pauling_file_chemical_formula K2S',"_chemical_formula_sum 'K2 S'"));
  expect({...a,formula:b.formula}).toEqual(b);expect(a.atomSites).toHaveLength(2);
 });
 it('keeps existing non-MPDS sum CIF output unchanged',()=>{const e=parseCif(legacy);expect(e.formula).toBe('Cl1Na1');expect(e.elements).toEqual([{element:'Cl',count:1},{element:'Na',count:1}]);expect([e.cellAAngstrom,e.cellBAngstrom,e.cellCAngstrom,e.sg_number]).toEqual([5,6,7,1]);});
});
describe('reliable site composition fallback',()=>{
 it('uses crystallographic multiplicities, occupancies and formula units Z',()=>{const e=parseCif(noFormula);expect(e.formula).toBe('K2S');expect(e.elements).toEqual([{element:'K',count:2},{element:'S',count:1}]);});
 it('reduces the whole-cell composition when Z is absent',()=>{expect(parseCif(noFormula.replace(/^_cell_formula_units_Z.*$/m,'')).formula).toBe('K2S');});
 it('derives P1 composition from valid sites without declared multiplicities',()=>{expect(parseCif(simple('', 'K1 K 0 0 0 1\nK2 K .5 .5 .5 1\nS1 S .25 .25 .25 1')).formula).toBe('K2S');});
 it('expands symmetry and deduplicates special positions instead of counting asymmetric sites',()=>{
  const text=simple('', 'K1 K .1 .2 .3 1\nS1 S 0 0 0 1',"'x,y,z'\n'-x,-y,-z'").replace('_space_group_IT_number 1','_space_group_IT_number 2').replace("'P 1'","'P -1'");
  expect(parseCif(text).formula).toBe('K2S');
 });
 it('recovers the actual formula-less eight-operation CIF from the saved folder',()=>{
  const text=readFileSync(join(process.cwd(),'src/parser/formula-fixtures/formula-less-symmetry.cif'),'utf8');
  const e=parseCif(text);expect(e.elements).toEqual([{element:'As',count:1},{element:'Na',count:3},{element:'S',count:4}]);expect(e.symmetryOperations).toHaveLength(8);
 });
 it('retains sensible fractional occupancies with supplied formula units',()=>{
  const text=simple('_cell_formula_units_Z 1','Fe1 Fe 0 0 0 .5\nMn1 Mn 0 0 0 .5\nO1 O .5 .5 .5 1');
  const e=parseCif(text);expect(e.formula).toBe('Fe0.5Mn0.5O');expect(e.formula).not.toMatch(/NaN|undefined|e-/);
 });
 it('preserves measured fractions that cannot be reduced to a small rational formula',()=>{
  const e=parseCif(simple('', 'K1 K 0 0 0 .12345\nS1 S .5 .5 .5 1'));expect(e.formula).toBe('K0.12345S');
 });
 it('does not invent P1 symmetry for non-P1 structures missing operations/multiplicities',()=>{
  expect(()=>parseCif(simple().replace('_space_group_IT_number 1','_space_group_IT_number 225').replace("'P 1'","'F m -3 m'"))).toThrow('Missing chemical formula');
 });
 it('rejects incomplete or malformed symmetry loops rather than inventing composition',()=>{
  for(const symmetry of ["'x,y,z'\n'x+1/3,y,z'","'x,y,z'\n'invalid,y,z'"]){
   const text=simple('',undefined,symmetry).replace('_space_group_IT_number 1','_space_group_IT_number 3').replace("'P 1'","'P 2'");
   expect(()=>parseCif(text)).toThrow('Missing chemical formula');
  }
 });
 it('retains the clear missing-formula failure for unknown atoms or occupancies',()=>{
  for(const sites of ['X1 Xx 0 0 0 1','K1 K ? 0 0 1','K1 K 0 0 0 ?','K1 K 0 0 0 -.1'])expect(()=>parseCif(simple('',sites))).toThrow('Missing chemical formula');
  expect(()=>parseCif('data_empty\n')).toThrow('Missing chemical formula');
 });
});
describe('MPDS folder import',()=>{
 it('imports a valid MPDS structure without rewriting its source',()=>{
  const folder=mkdtempSync(join(tmpdir(),'mpds-import-')),path=join(folder,'mpds.cif');
  copyFileSync(join(process.cwd(),'src/parser/formula-fixtures/mpds-k2s.cif'),path);
  const before=readFileSync(path),written:EntryWriteItem[]=[];
  const result=importCifFolder(folder,{writeBatch:items=>{written.push(...items);return [];}});
  expect(result).toMatchObject({total:1,importedCount:1,skippedCount:0,failures:[],details:{incompleteRecords:1}});expect(written[0].entry.formula).toBe('K2S');expect(readFileSync(path)).toEqual(before);
 });
 it('isolates an unusable file while importing MPDS and legacy CIFs',()=>{
  const folder=mkdtempSync(join(tmpdir(),'mpds-mixed-'));writeFileSync(join(folder,'mpds.cif'),mpds);writeFileSync(join(folder,'legacy.cif'),legacy);writeFileSync(join(folder,'bad.cif'),'data_empty\n');
  const result=importCifFolder(folder,{writeBatch:()=>[]});expect(result.total).toBe(3);expect(result.importedCount).toBe(2);expect(result.failures).toEqual([{filename:'bad.cif',reason:'Missing chemical formula'}]);
 });
});
