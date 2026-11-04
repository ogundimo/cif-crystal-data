import { describe, expect, it } from 'vitest';
import type { EntryRow, AtomSiteRow } from '../../shared/types';
import { createPxrdProfile, simulatePxrd, type PxrdPeak } from './pxrd';
import { adjustedPeaks, cellGroups, displayedCell, editQuickMatch, originalCell, preserveQuickMatch, quickMatchPattern, resetQuickMatch, updatePhaseQuickMatch, validQuickMatch } from './quickMatch';
const entry = { id: 1, sg_number: 221, space_group: 'P m -3 m', cell_a: .4, cell_b: .4, cell_c: .4,
  cell_a_angstrom: 4, cell_b_angstrom: 4, cell_c_angstrom: 4, cell_angle_alpha: 90, cell_angle_beta: 90, cell_angle_gamma: 90 } as EntryRow;
const peaks: PxrdPeak[] = [{ hkl: '1 0 0', twoTheta: 22.2, intensity: 100 }, { hkl: '2 0 0', twoTheta: 45.3, intensity: 30 }];
const state = () => resetQuickMatch(entry);
describe('Quick Match', () => {
  it('zero adjustment reproduces the original peaks and profile exactly', () => {
    expect(adjustedPeaks(entry, peaks, state())).toBe(peaks);
    expect(quickMatchPattern(entry, peaks, state(), .1)).toEqual({ peaks, profile: createPxrdProfile(peaks, .1) });
  });
  it.each([1, -1])('scale %s follows Bragg law with angle-dependent shifts', percent => {
    const result = adjustedPeaks(entry, peaks, { ...state(), scalePercent: percent });
    result.forEach((peak, i) => {
      expect(peak.twoTheta).toBeCloseTo(Math.asin(Math.sin(peaks[i].twoTheta * Math.PI / 360) / (1 + percent / 100)) * 360 / Math.PI, 10);
      expect(Math.sign(peak.twoTheta - peaks[i].twoTheta)).toBe(-Math.sign(percent));
      expect(peak.intensity).toBe(peaks[i].intensity);
    });
    expect(result[1].twoTheta - peaks[1].twoTheta).not.toBeCloseTo(result[0].twoTheta - peaks[0].twoTheta, 3);
  });
  it('cubic editing and isotropic scaling preserve a=b=c', () => {
    const value = editQuickMatch(entry, { ...state(), scalePercent: 2 }, 'a', 5);
    expect(displayedCell(value)).toEqual({ a: 5, b: 5, c: 5, alpha: 90, beta: 90, gamma: 90 });
    expect(cellGroups(entry)).toEqual([['a','b','c']]);
  });
  it.each([123, 166, 194])('tetragonal/hexagonal setting %s preserves a=b and independent c', sg_number => {
    const hex = { ...entry, sg_number, cell_c_angstrom: 6, cell_angle_gamma: sg_number === 123 ? 90 : 120 };
    const value = editQuickMatch(hex, resetQuickMatch(hex), 'a', 4.1);
    expect(value.cell.a).toBe(4.1); expect(value.cell.b).toBe(4.1); expect(value.cell.c).toBe(6);
    expect(cellGroups(hex)).toEqual([['a','b'],['c']]);
  });
  it('supports rhombohedral axes and angle equality', () => {
    const rh = { ...entry, sg_number: 166, cell_angle_alpha: 76, cell_angle_beta: 76, cell_angle_gamma: 76 };
    expect(cellGroups(rh)).toEqual([['a','b','c'], ['alpha','beta','gamma']]);
    expect(editQuickMatch(rh, resetQuickMatch(rh), 'alpha', 77).cell).toMatchObject({alpha:77,beta:77,gamma:77});
  });
  it('supports orthorhombic, monoclinic unique-axis settings, triclinic and unknown cells', () => {
    expect(cellGroups({...entry,sg_number:62})).toEqual([['a'],['b'],['c']]);
    expect(cellGroups({...entry,sg_number:14,cell_angle_beta:105})).toEqual([['a'],['b'],['c'],['beta']]);
    expect(cellGroups({...entry,sg_number:14,cell_angle_gamma:105})).toEqual([['a'],['b'],['c'],['gamma']]);
    expect(cellGroups({...entry,sg_number:3,space_group:'P 1 1 2'})).toEqual([['a'],['b'],['c'],['gamma']]);
    expect(cellGroups({...entry,sg_number:3,space_group:'P 2 1 1'})).toEqual([['a'],['b'],['c'],['alpha']]);
    expect(cellGroups({...entry,sg_number:1})).toHaveLength(6);
    expect(cellGroups({...entry,sg_number:0})).toHaveLength(6);
  });
  it('offset translates every profile sample and peak by a constant, independent of lattice scale', () => {
    for (const scalePercent of [0, 2]) {
      const baseline = quickMatchPattern(entry, peaks, {...state(),scalePercent}, .1);
      const shifted = quickMatchPattern(entry, peaks, {...state(),scalePercent,offset:.17}, .1);
      for (const key of ['peaks','profile'] as const) shifted[key].forEach((p,i) => {
        expect(p.twoTheta - baseline[key][i].twoTheta).toBeCloseTo(.17, 12);
        expect(p.intensity).toBe(baseline[key][i].intensity);
      });
    }
  });
  it('disabling symmetry allows independent axes and reenabling restores constraints', () => {
    const edited = editQuickMatch(entry, {...state(),preserveSymmetry:false}, 'b', 5);
    expect(edited.cell.a).toBe(4); expect(edited.cell.b).toBe(5);
    expect(preserveQuickMatch(entry, edited, true).cell).toEqual(originalCell(entry));
  });
  it('splits formerly coincident reflections without losing integrated intensities', () => {
    const original = [{ hkl:'1 0 0',twoTheta:22.2,intensity:100,components:[
      {hkl:'1 0 0',twoTheta:22.2,intensity:60},{hkl:'0 1 0',twoTheta:22.2,intensity:40}]}];
    const moved = adjustedPeaks(entry, original, editQuickMatch(entry,{...state(),preserveSymmetry:false}, 'a', 4.2));
    expect(moved).toHaveLength(2); expect(moved.map(p=>p.intensity)).toEqual([60,40]);
  });
  it('reset restores original cell, zero scale/offset, symmetry and calculated pattern', () => {
    const phases = [{id:1,quickMatch:{...state(),scalePercent:3,offset:.2,preserveSymmetry:false}}];
    const reset = updatePhaseQuickMatch(phases,1,resetQuickMatch(entry))[0].quickMatch;
    expect(reset).toEqual(state()); expect(quickMatchPattern(entry,peaks,reset,.1)).toEqual(quickMatchPattern(entry,peaks,state(),.1));
  });
  it('does not mutate original CIF/model, peaks, or another phase with the same entry', () => {
    const snapshot = JSON.stringify({entry,peaks});
    const other = {id:2,quickMatch:state()}, phases = [{id:1,quickMatch:state()},other];
    const changed = updatePhaseQuickMatch(phases,1,editQuickMatch(entry,state(),'a',4.2));
    adjustedPeaks(entry,peaks,changed[0].quickMatch);
    expect(changed[1]).toBe(other); expect(phases[0].quickMatch).toEqual(state());
    expect(JSON.stringify({entry,peaks})).toBe(snapshot);
  });
  it('rejects invalid and nonphysical cells', () => {
    expect(validQuickMatch(entry,{...state(),scalePercent:-100})).toBe(false);
    expect(validQuickMatch(entry,{...state(),offset:NaN})).toBe(false);
    expect(validQuickMatch(entry,{...state(),cell:{...state().cell,alpha:10,beta:10,gamma:170}})).toBe(false);
  });
  it('preserves a real simulated pattern and its constituent intensities', () => {
    const site = {type_symbol:'Na',site_label:'Na1',fract_x:0,fract_y:0,fract_z:0,occupancy:1,b_iso_or_equiv:0,u_iso_or_equiv:0} as AtomSiteRow;
    const original = simulatePxrd({...entry,sg_number:1,space_group:'P1'},[site],[],1.5406), snapshot=JSON.stringify(original);
    expect(original.length).toBeGreaterThan(5);
    expect(adjustedPeaks(entry,original,state())).toBe(original);
    const moved = adjustedPeaks(entry,original,{...state(),scalePercent:1});
    expect(moved.reduce((s,p)=>s+p.intensity,0)).toBeCloseTo(original.reduce((s,p)=>s+p.intensity,0),10);
    expect(JSON.stringify(original)).toBe(snapshot);
  });
});
