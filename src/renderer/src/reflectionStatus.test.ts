import {describe,it,expect,vi} from 'vitest';
import type {EntryRow} from '../../shared/types';
import type {BraggReflection} from '../../shared/bragg';
import {annotatePeaks} from './hklAnnotations';
import {quickMatchPattern,resetQuickMatch} from './quickMatch';
import {createReflectionStatusStore,findReflectionHit,formatReflectionStatus,indexReflections,REFLECTION_HOVER_TOLERANCE_PX} from './reflectionStatus';
const reflection=(hkl='0 5 3',twoTheta=48.529,intensity=.1,d:number|null=1.8744):BraggReflection=>({hkl,twoTheta,intensity,d});
describe('reflection status hover',()=>{
 it('formats a compact single line at the required scientific precision',()=>{
  expect(formatReflectionStatus({reflection:reflection(),additional:2})).toBe('Reflection: (0 5 3) | 2θ: 48.529° | d: 1.8744 Å | I: 0.1% | +2 overlapping');
 });
 it('omits overlap text when no additional reflections coincide and handles unknown d',()=>{
  expect(formatReflectionStatus({reflection:reflection('1 0 0',20,100,null),additional:0})).toBe('Reflection: (1 0 0) | 2θ: 20.000° | d: — | I: 100.0%');
 });
 it('uses a small four-pixel tolerance and returns nothing outside the reflection neighborhood',()=>{
  expect(REFLECTION_HOVER_TOLERANCE_PX).toBe(4);
  const peaks=indexReflections([reflection('1 0 0',20)]);
  expect(findReflectionHit(peaks,20.003,.004)).not.toBeNull();expect(findReflectionHit(peaks,20.005,.004)).toBeNull();
  expect(findReflectionHit(peaks,NaN,.1)).toBeNull();expect(findReflectionHit(peaks,20,-1)).toBeNull();expect(findReflectionHit([],20,.1)).toBeNull();
 });
 it('chooses the nearest reflection even when a farther reflection is stronger',()=>{
  const near=reflection('1 0 0',20,.1),strong=reflection('2 0 0',20.02,100);
  expect(findReflectionHit(indexReflections([near,strong]),20.001,.1)!.reflection).toBe(near);
 });
 it('breaks equal-distance ties by intensity then stored HKL deterministically',()=>{
  const peaks=[reflection('2 0 0',20.01,20),reflection('1 0 0',19.99,50),reflection('0 1 0',19.99,50)];
  expect(findReflectionHit(indexReflections(peaks),20,.1)!.reflection.hkl).toBe('0 1 0');
  expect(findReflectionHit(indexReflections([...peaks].reverse()),20,.1)).toEqual(findReflectionHit(indexReflections(peaks),20,.1));
 });
 it('summarizes coincident partners without concatenating a list of HKLs',()=>{
  const peaks=indexReflections([reflection('1 0 0',20,100),reflection('0 1 0',20,80),reflection('0 0 1',20.01,5),reflection('2 0 0',21,100)]);
  const hit=findReflectionHit(peaks,20,.1)!;expect(hit.additional).toBe(2);expect(formatReflectionStatus(hit)).toContain('+2 overlapping');expect(formatReflectionStatus(hit)).not.toContain('(0 1 0)');
 });
 it('does not count resolved distant partners as overlaps at high zoom',()=>{
  const peaks=indexReflections([reflection('1 0 0',20),reflection('0 1 0',20.01)]);
  expect(findReflectionHit(peaks,20,.001)!.additional).toBe(0);
 });
 it('indexes cached metadata without mutating reflection arrays or values',()=>{
  const peaks=[reflection('2 0 0',40),reflection('1 0 0',20)],before=JSON.stringify(peaks),index=indexReflections(peaks);
  expect(index[0]).toBe(peaks[1]);expect(JSON.stringify(peaks)).toBe(before);
 });
 it('inspects a bounded local neighborhood in a dense index rather than scanning every peak',()=>{
  const peaks=Array.from({length:10000},(_,i)=>reflection(`${i} 0 0`,i*.01));let reads=0;
  const indexed=new Proxy(peaks,{get(target,key,receiver){if(typeof key==='string'&&/^\d+$/.test(key))reads++;return Reflect.get(target,key,receiver);}});
  expect(findReflectionHit(indexed,50,.001)).not.toBeNull();expect(reads).toBeLessThan(150);
 });
});
describe('footer-only status subscription',()=>{
 it('updates subscribers only when the displayed reflection changes',()=>{
  const store=createReflectionStatusStore(),listener=vi.fn(),r=reflection();store.subscribe(listener);
  for(let i=0;i<100;i++)store.publish({reflection:r,additional:2});expect(listener).toHaveBeenCalledTimes(1);
  store.publish({reflection:{...r},additional:2});expect(listener).toHaveBeenCalledTimes(1);
  store.publish({reflection:r,additional:3});expect(listener).toHaveBeenCalledTimes(2);
 });
 it('restores normal status on clear and supports safe unsubscription',()=>{
  const store=createReflectionStatusStore(),listener=vi.fn(),unsubscribe=store.subscribe(listener);
  expect(store.getSnapshot()).toBeNull();store.publish({reflection:reflection(),additional:0});store.clear();store.clear();expect(store.getSnapshot()).toBeNull();expect(listener).toHaveBeenCalledTimes(2);
  unsubscribe();store.publish({reflection:reflection(),additional:0});expect(listener).toHaveBeenCalledTimes(2);
 });
 it('phase switching clears the old status and uses only the new selected phase index',()=>{
  const store=createReflectionStatusStore(),phaseA=indexReflections([reflection('1 0 0',20)]),phaseB=indexReflections([reflection('0 0 2',40)]);
  store.publish(findReflectionHit(phaseA,20,.1));store.clear();expect(store.getSnapshot()).toBeNull();
  expect(findReflectionHit(phaseB,20,.1)).toBeNull();store.publish(findReflectionHit(phaseB,40,.1));expect(store.getSnapshot()).toContain('(0 0 2)');
 });
});
describe('Quick Match status values',()=>{
 const entry={id:1,sg_number:221,cell_a:.4,cell_b:.4,cell_c:.4,cell_a_angstrom:4,cell_b_angstrom:4,cell_c_angstrom:4,cell_angle_alpha:90,cell_angle_beta:90,cell_angle_gamma:90} as EntryRow;
 const wavelength=1.5406,angle=Math.asin(wavelength/8)*360/Math.PI,peaks=[{hkl:'1 0 0',twoTheta:angle,intensity:100}];
 const metadata=(scalePercent=0,offset=0)=>indexReflections(annotatePeaks(quickMatchPattern(entry,peaks,{...resetQuickMatch(entry),scalePercent,offset},.1).peaks,wavelength,offset).flatMap(p=>p.reflections));
 it('lattice expansion changes angle and d while preserving HKL/intensity and original inputs',()=>{
  const before=JSON.stringify({entry,peaks}),original=metadata()[0],adjusted=metadata(1)[0];
  expect(adjusted.twoTheta).toBeLessThan(original.twoTheta);expect(adjusted.d).toBeCloseTo(4.04,10);expect(adjusted.hkl).toBe(original.hkl);expect(adjusted.intensity).toBe(original.intensity);expect(JSON.stringify({entry,peaks})).toBe(before);
 });
 it('a pure offset moves displayed angle without changing d, HKL, or intensity',()=>{
  const original=metadata()[0],adjusted=metadata(0,.2)[0];expect(adjusted.twoTheta-original.twoTheta).toBeCloseTo(.2,12);expect(adjusted.d).toBe(original.d);expect(adjusted.hkl).toBe(original.hkl);expect(adjusted.intensity).toBe(original.intensity);
 });
 it('Reset restores the original status text',()=>{
  const original=metadata()[0],adjusted=metadata(1,.2)[0];expect(formatReflectionStatus({reflection:adjusted,additional:0})).not.toBe(formatReflectionStatus({reflection:original,additional:0}));expect(metadata()[0]).toEqual(original);
 });
});
