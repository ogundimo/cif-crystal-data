import { describe, it, expect } from 'vitest';
import type { EntryRow, AtomSiteRow, DiffractionInput } from './types';
import { isPxrdEligible } from './structureEligibility';
import { simulatePxrd, createPxrdProfile } from '../renderer/src/pxrd';
import { classifyMatchCandidate, rankCandidates, matchTooltip, prepareExperimental } from '../renderer/src/autoMatch';
const entry={id:1,sg_number:1,space_group:'P1',cell_a:.4,cell_b:.4,cell_c:.4,
 cell_a_angstrom:4,cell_b_angstrom:4,cell_c_angstrom:4,cell_angle_alpha:90,cell_angle_beta:90,cell_angle_gamma:90} as EntryRow;
const site={type_symbol:'Na',site_label:'Na1',fract_x:0,fract_y:0,fract_z:0,occupancy:1,b_iso_or_equiv:0,u_iso_or_equiv:0} as AtomSiteRow;
const input:DiffractionInput={atomSites:[site],symmetryOperations:[]};
describe('explicit structure eligibility',()=>{
 it('accepts explicit P1, without assuming P1 for unknown symmetry',()=>{
  expect(isPxrdEligible(entry,input)).toBe(true);
  expect(isPxrdEligible({...entry,sg_number:null,space_group:''},input)).toBe(false);
 });
 it('requires usable sites, occupancies, complete cell and physical metric',()=>{
  for(const invalid of [{...entry,cell_angle_alpha:null},{...entry,cell_a:null,cell_a_angstrom:null},
   {...entry,cell_angle_alpha:10,cell_angle_beta:10,cell_angle_gamma:170}]) expect(isPxrdEligible(invalid,input)).toBe(false);
  expect(isPxrdEligible(entry,{...input,atomSites:[]})).toBe(false);
  expect(isPxrdEligible(entry,{...input,atomSites:[{...site,occupancy:null}]})).toBe(false);
  expect(isPxrdEligible(entry,{...input,atomSites:[{...site,occupancy:.5}]})).toBe(true);
 });
 it('requires a usable complete symmetry loop for non-P1 rather than silently using identity',()=>{
  expect(isPxrdEligible({...entry,sg_number:2},input)).toBe(false);
  const operations=['x,y,z','-x,-y,-z'].map((operation_xyz,id)=>({id,entry_id:1,operation_order:id,operation_id:String(id),operation_xyz}));
  expect(isPxrdEligible({...entry,sg_number:2},{...input,symmetryOperations:operations})).toBe(true);
  expect(isPxrdEligible({...entry,sg_number:2},{...input,symmetryOperations:[{...operations[0],operation_xyz:'broken'}]})).toBe(false);
 });
 it('never creates peaks from cell lengths alone, missing angles or absent symmetry',()=>{
  expect(simulatePxrd(entry,[],[])).toEqual([]);
  expect(simulatePxrd({...entry,sg_number:null},[site],[])).toEqual([]);
  expect(simulatePxrd({...entry,cell_angle_alpha:null},[site],[])).toEqual([]);
  expect(simulatePxrd(entry,[site],[]).length).toBeGreaterThan(5);
 });
 it('keeps incomplete candidates visible as N/A, without scoring, optimization or rank interference',()=>{
  const peaks=simulatePxrd(entry,[site],[]),exp=prepareExperimental(createPxrdProfile(peaks,.1));
  const valid=classifyMatchCandidate(entry,input,peaks);
  const invalid=classifyMatchCandidate({...entry,id:2,sg_number:null},{...input,atomSites:[]},peaks);
  const alone=rankCandidates([valid],exp,.1),mixed=rankCandidates([invalid,valid],exp,.1);
  expect(mixed.results[0]).toEqual(alone.results[0]);expect(mixed.stats).toEqual(alone.stats);
  expect(mixed.results[1]).toMatchObject({id:2,ineligible:true,optimized:false,stage2:false,rank:0});
  expect(matchTooltip(mixed.results[1])).toContain('N/A');expect(invalid.peaks).toEqual([]);
 });
});
