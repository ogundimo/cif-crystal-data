import { describe,expect,it } from 'vitest';
import { readFileSync,existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { parseCif } from '../parser/cifParser';
import type { EntryRow,AtomSiteRow,SymmetryOperationRow,AtomSiteAnisotropicRow } from '../shared/types';
import { storedStructureCif,refinementCifToken } from './refinementSource';
const entry={id:7,formula:'NaCl',cell_a:.564,cell_b:.564,cell_c:.564,cell_a_angstrom:5.64,cell_b_angstrom:5.64,cell_c_angstrom:5.64,cell_angle_alpha:90,cell_angle_beta:90,cell_angle_gamma:90,space_group:'P 1',sg_number:1} as EntryRow;
const atoms=[{site_label:'Na1',type_symbol:'Na',fract_x:.123456789123456,fract_y:-.2,fract_z:1.3,occupancy:.8,u_iso_or_equiv:.02,b_iso_or_equiv:null},{site_label:'Cl1',type_symbol:'Cl',fract_x:.5,fract_y:.5,fract_z:.5,occupancy:0,u_iso_or_equiv:null,b_iso_or_equiv:1.5}] as AtomSiteRow[];
const ops=[{operation_id:'1',operation_xyz:'x,y,z'}] as SymmetryOperationRow[];
const write=(e=entry,a=atoms)=>storedStructureCif(e,a,ops,[]);
const fixture=readFileSync(join(process.cwd(),'src/main/__fixtures__/refinement-malformed-metadata.cif'),'utf8');
function importedModel(text:string) {
 const p=parseCif(text);
 const model={...entry,cell_a:p.cell_a,cell_b:p.cell_b,cell_c:p.cell_c,cell_a_angstrom:p.cellAAngstrom,cell_b_angstrom:p.cellBAngstrom,cell_c_angstrom:p.cellCAngstrom,cell_angle_alpha:p.cellAlpha,cell_angle_beta:p.cellBeta,cell_angle_gamma:p.cellGamma,space_group:p.space_group,sg_number:p.sg_number};
 const sites=p.atomSites.map(a=>({site_label:a.siteLabel,type_symbol:a.typeSymbol,fract_x:a.fractX,fract_y:a.fractY,fract_z:a.fractZ,occupancy:a.occupancy,u_iso_or_equiv:a.uIsoOrEquiv,b_iso_or_equiv:a.bIsoOrEquiv})) as AtomSiteRow[];
 return {model,sites};
}
describe('canonical refinement CIF',()=>{
 it('serializes a normal structure into a safe minimal block',()=>{
  const output=write();expect(output.startsWith('data_refinement_7\n')).toBe(true);expect(parseCif(output).atomSites).toHaveLength(2);
  expect(output).not.toMatch(/undefined|null|NaN|\[object Object\]/);
 });
 it('preserves lengths, angles and fractional coordinates without wrapping or rounding',()=>{
  const restored=parseCif(write());expect([restored.cellAAngstrom,restored.cellBAngstrom,restored.cellCAngstrom,restored.cellAlpha,restored.cellBeta,restored.cellGamma]).toEqual([5.64,5.64,5.64,90,90,90]);
  expect(restored.atomSites[0]).toMatchObject({fractX:.123456789123456,fractY:-.2,fractZ:1.3});
 });
 it('preserves occupancies including zero, labels and element identities',()=>{
  expect(parseCif(write()).atomSites.map(a=>[a.siteLabel,a.typeSymbol,a.occupancy])).toEqual([['Na1','Na',.8],['Cl1','Cl',0]]);
 });
 it('preserves supported partial-occupancy disorder sites independently',()=>{
  const sites=[{...atoms[0],site_label:'Na A',occupancy:.35},{...atoms[0],site_label:'Na B',occupancy:.65}];
  const restored=parseCif(write(entry,sites));expect(restored.atomSites.map(a=>[a.siteLabel,a.fractX,a.occupancy])).toEqual([['Na A',atoms[0].fract_x,.35],['Na B',atoms[0].fract_x,.65]]);
 });
 it('retains space group and existing operations',()=>{
  const restored=parseCif(write());expect(write()).toContain("_space_group_name_H-M_alt\n'P 1'");expect(restored.space_group).toBe('P1');expect(restored.sg_number).toBe(1);expect(restored.symmetryOperations[0].operationXyz).toBe('x,y,z');
 });
 it('does not require optional publication, formula or displacement metadata',()=>{
  const clean=atoms.map(a=>({...a,u_iso_or_equiv:null,b_iso_or_equiv:null}));
  const output=write({...entry,formula:undefined} as unknown as EntryRow,clean);
  expect(output).not.toContain('_chemical_formula');expect(output).not.toContain('_atom_site_U_iso');expect(parseCif(output+"_chemical_formula_sum 'Na Cl'\n").atomSites).toHaveLength(2);
 });
 it('removes irrelevant multiline, quoted and private database metadata from parsed source',()=>{
  const {model,sites}=importedModel(fixture),output=write(model,sites);
  expect(output).not.toMatch(/_publ|_audit|_database|unterminated|apostrophes|publication/);
  expect(parseCif(output).atomSites[0].fractX).toBe(.123456789123456);
 });
 it('preserves parsed and original source data unchanged',()=>{
  const {model,sites}=importedModel(fixture),before=JSON.stringify({model,sites});write(model,sites);
  expect(JSON.stringify({model,sites})).toBe(before);expect(readFileSync(join(process.cwd(),'src/main/__fixtures__/refinement-malformed-metadata.cif'),'utf8')).toBe(fixture);
 });
 it('uses safe identifiers even when imported IDs are unusable',()=>{
  expect(write({...entry,id:NaN})).toMatch(/^data_refinement_phase\n/);
 });
 it('quotes whitespace/reserved strings and uses column-one text delimiters for mixed quotes',()=>{
  expect(refinementCifToken('loop_')).toBe("'loop_'");expect(refinementCifToken('Fe alpha')).toBe("'Fe alpha'");
  expect(refinementCifToken(`Fe 'alpha' "beta"`)).toBe(`;Fe 'alpha' "beta"\n;`);
  expect(()=>refinementCifToken(`text\n;bad`)).toThrow('semicolon');expect(()=>refinementCifToken(undefined as never)).toThrow('string');
 });
 it.each([NaN,Infinity,-Infinity,null])('rejects invalid required cell field %s',value=>{
  expect(()=>write({...entry,cell_a_angstrom:value,cell_a:value} as EntryRow)).toThrow('cell length a');
 });
 it('rejects missing angles, nonphysical metric and missing atom sites',()=>{
  expect(()=>write({...entry,cell_angle_beta:null})).toThrow('cell angle beta');
  expect(()=>write({...entry,cell_angle_alpha:10,cell_angle_beta:10,cell_angle_gamma:170})).toThrow('volume');
  expect(()=>write(entry,[])).toThrow('atomic sites');
 });
 it('rejects malformed atom coordinates, occupancy and unknown elements with useful fields',()=>{
  expect(()=>write(entry,[{...atoms[0],fract_x:NaN}])).toThrow('fractional coordinate x at atom Na1');
  expect(()=>write(entry,[{...atoms[0],occupancy:null}])).toThrow('occupancy at atom Na1');
  expect(()=>write(entry,[{...atoms[0],occupancy:-.1}])).toThrow('occupancy at atom Na1');
  expect(()=>write(entry,[{...atoms[0],type_symbol:'Xx'}])).toThrow('unknown element at atom Na1');
 });
 it('rejects unresolved space group without substituting symmetry',()=>{expect(()=>write({...entry,space_group:''})).toThrow('Unresolved space group');});
 it('preserves isotropic U and converts B-only sites to the equivalent U that Gemmi actually reads',()=>{
  const restored=parseCif(write());expect(restored.atomSites[0].uIsoOrEquiv).toBe(.02);
  expect(restored.atomSites[1].uIsoOrEquiv).toBeCloseTo(1.5/(8*Math.PI**2),14);
 });
 it('preserves complete anisotropic tensors and rejects unsupported partial tensors',()=>{
  const tensor={site_label:'Na1',u_11:.01,u_22:.02,u_33:.03,u_12:-.001,u_13:.002,u_23:.003,b_11:null,b_22:null,b_33:null,b_12:null,b_13:null,b_23:null} as AtomSiteAnisotropicRow;
  const restored=parseCif(storedStructureCif(entry,atoms,ops,[tensor]));expect(restored.atomSiteAnisotropic[0]).toMatchObject({u11:.01,u22:.02,u33:.03,u12:-.001,u13:.002,u23:.003});
  expect(()=>storedStructureCif(entry,atoms,ops,[{...tensor,u_23:null}])).toThrow('Incomplete anisotropic');
 });
 const python=join(process.cwd(),'.tools/rietx-runtime/python/python.exe');
 it.skipIf(!existsSync(python))('round-trips through bundled Gemmi and reproduces the raw-source regression',()=>{
  const {model,sites}=importedModel(fixture);
  const quoted=write(entry,[{...atoms[0],site_label:`Na 'alpha' "beta"`}]);
  const script=`import sys,json,tempfile,pathlib,gemmi
texts=json.load(sys.stdin)
with tempfile.TemporaryDirectory() as folder:
 for i,text in enumerate(texts):
  path=pathlib.Path(folder)/f'{i}.cif';path.write_text(text,encoding='utf-8')
  if i==0:
   try: gemmi.read_small_structure(str(path))
   except ValueError: pass
   else: raise AssertionError('raw malformed metadata unexpectedly accepted')
  else:
   s=gemmi.read_small_structure(str(path));assert s.sites;assert s.spacegroup
   if i==1:
    assert abs(s.sites[0].fract.x-0.123456789123456)<1e-15
    assert s.sites[0].occ==0.8
   if i==2:
    assert abs(s.sites[1].u_iso-1.5/(8*3.141592653589793**2))<1e-15
    assert s.sites[1].occ==0
   if i==3: assert s.sites[0].label == 'Na '+chr(39)+'alpha'+chr(39)+' '+chr(34)+'beta'+chr(34)
print('Gemmi canonical regression passed')`;
  const result=spawnSync(python,['-B','-c',script],{input:JSON.stringify([fixture,write(model,sites),write(),quoted]),encoding:'utf8',windowsHide:true});
  expect(result.stderr).toBe('');expect(result.status).toBe(0);expect(result.stdout).toContain('passed');
 });
});
