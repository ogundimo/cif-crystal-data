import {describe,it,expect} from 'vitest';
import {HKL_FAMILIES,hklFamilyLabel,reflectionOptions,selectedReflection} from './reflectionNavigator';
import {annotatePeaks} from './hklAnnotations';
import {simulatePxrd} from './pxrd';
import {quickMatchPattern,resetQuickMatch} from './quickMatch';
import type {EntryRow} from '../../shared/types';
const reflections=[{hkl:'2 0 0',twoTheta:40,intensity:100,d:2},{hkl:'1 0 0',twoTheta:20,intensity:.0001,d:4},{hkl:'0 2 0',twoTheta:40,intensity:30,d:2},{hkl:'0 0 2',twoTheta:40,intensity:30,d:2}];
const entry={sg_number:1,cell_a_angstrom:4,cell_b_angstrom:4,cell_c_angstrom:4,cell_angle_alpha:90,cell_angle_beta:90,cell_angle_gamma:90} as EntryRow;
describe('reflection navigator',()=>{
 it('provides exactly four families',()=>expect(HKL_FAMILIES).toEqual(['h00','0k0','00l','All HKL']));
 it('uses the compact cascading-menu labels',()=>expect(HKL_FAMILIES.map(hklFamilyLabel)).toEqual(['h00','0k0','00l','hkl']));
 it('uses existing weak reflections and sorts by displayed angle without inventing absent HKLs',()=>expect(reflectionOptions(reflections,'h00').map(r=>r.hkl)).toEqual(['1 0 0','2 0 0']));
 it('filters axial families correctly',()=>{expect(reflectionOptions(reflections,'0k0').map(r=>r.hkl)).toEqual(['0 2 0']);expect(reflectionOptions(reflections,'00l').map(r=>r.hkl)).toEqual(['0 0 2']);});
 it('includes every calculated identity in All HKL and handles empty families',()=>{expect(reflectionOptions(reflections,'All HKL')).toHaveLength(4);expect(reflectionOptions([reflections[0]],'00l')).toEqual([]);});
 it('excludes actual P21 screw absences while retaining allowed axial reflections',()=>{const e={...entry,sg_number:4,space_group:'P 21'},sites=[{id:1,type_symbol:'O',fract_x:.13,fract_y:.1,fract_z:.21,occupancy:1,u_iso_or_equiv:0,b_iso_or_equiv:0}] as import('../../shared/types').AtomSiteRow[],ops=['x,y,z','-x,y+1/2,-z'].map((operation_xyz,i)=>({id:i,entry_id:1,operation_order:i,operation_id:String(i),operation_xyz}));const peaks=simulatePxrd(e,sites,ops,1.5406),rs=annotatePeaks(peaks,1.5406,0).flatMap(p=>p.reflections),options=reflectionOptions(rs,'0k0').map(r=>r.hkl);expect(options).toContain('0 2 0');expect(options).not.toContain('0 1 0');});
 it('selects one overlapping identity without modifying any other components',()=>{const groups=annotatePeaks(reflections,1.5406,0),before=JSON.stringify(groups);expect(selectedReflection(groups,'0 2 0')?.hkl).toBe('0 2 0');expect(JSON.stringify(groups)).toBe(before);});
 it('has no default highlight, clears safely, and never borrows another phase identity',()=>{const groups=annotatePeaks(reflections,1.5406,0);expect(selectedReflection(groups)).toBeUndefined();expect(selectedReflection(groups,'9 0 0')).toBeUndefined();});
 it('tracks HKL through combined Quick Match scale and zero offset while preserving d for pure offset',()=>{const base=[{hkl:'1 0 0',twoTheta:Math.asin(1.5406/8)*360/Math.PI,intensity:100}],q=resetQuickMatch(entry);const read=(s:typeof q)=>selectedReflection(annotatePeaks(quickMatchPattern(entry,base,s,.1).peaks,1.5406,s.offset),'1 0 0')!;expect(read({...q,offset:.3}).d).toBeCloseTo(4);expect(read({...q,scalePercent:1,offset:.3}).d).toBeCloseTo(4.04);expect(read({...q,scalePercent:1}).twoTheta).toBeLessThan(read(q).twoTheta);});
});
