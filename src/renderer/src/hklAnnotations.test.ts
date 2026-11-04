import { describe,expect,it } from 'vitest';
import type { EntryRow,AtomSiteRow } from '../../shared/types';
import { HKL_DEFAULT_VISIBLE,HKL_LABEL_MIN_RELATIVE_INTENSITY,annotatePeaks,formatHkl,layoutHklLabels } from './hklAnnotations';
import { quickMatchPattern,resetQuickMatch,editQuickMatch } from './quickMatch';
import { simulatePxrd,type PxrdPeak } from './pxrd';
const entry={id:1,sg_number:221,cell_a:.4,cell_b:.4,cell_c:.4,cell_a_angstrom:4,cell_b_angstrom:4,cell_c_angstrom:4,cell_angle_alpha:90,cell_angle_beta:90,cell_angle_gamma:90} as EntryRow;
const lambda=1.5406;
const angle=(d:number)=>Math.asin(lambda/(2*d))*360/Math.PI;
const peaks:PxrdPeak[]=[{hkl:'1 0 0',twoTheta:angle(4),intensity:100},{hkl:'0 0 2',twoTheta:angle(2),intensity:4}];
const view={xMin:5,xMax:80,yMin:0,yMax:110};
const bounds={left:34,right:786,top:12,bottom:352};
const annotations=()=>annotatePeaks(peaks,lambda,0);
describe('HKL display metadata',()=>{
 it('defaults OFF',()=>{expect(HKL_DEFAULT_VISIBLE).toBe(false);});
 it('formats stored indices without inferring or changing signed/multidigit indices',()=>{
  expect(formatHkl('1 0 0',true)).toBe('(100)');expect(formatHkl('0 0 2',true)).toBe('(002)');
  expect(formatHkl('-1 10 2',true)).toBe('(-1 10 2)');expect(formatHkl('1 1 2')).toBe('(1 1 2)');
 });
 it('reports original calculated angle, d spacing and original relative intensity',()=>{
  const first=annotations()[0];expect(first.reflections[0]).toMatchObject({hkl:'1 0 0',twoTheta:peaks[0].twoTheta,intensity:100});
  expect(first.reflections[0].d).toBeCloseTo(4,12);
 });
 it('hides weak labels below ten percent of current Imax but retains all hover metadata',()=>{
  expect(HKL_LABEL_MIN_RELATIVE_INTENSITY).toBe(.10);
  const groups=annotations(),labels=layoutHklLabels(groups,view,bounds);
  expect(labels).toHaveLength(1);expect(labels[0].text).toBe('(100)');
  expect(groups[1].reflections[0]).toMatchObject({hkl:'0 0 2',intensity:4});
 });
 it('includes the exact threshold and normalizes visibility to current Imax',()=>{
  const groups=annotatePeaks([{...peaks[0],intensity:20},{...peaks[1],intensity:2}],lambda,0);
  expect(layoutHklLabels(groups,view,bounds)).toHaveLength(2);
 });
 it('uses Quick Match lattice positions with unchanged HKL and intensity',()=>{
  const original=JSON.stringify({entry,peaks});
  const result=quickMatchPattern(entry,peaks,{...resetQuickMatch(entry),scalePercent:1},.1);
  const first=annotatePeaks(result.peaks,lambda,0)[0].reflections[0];
  expect(first.twoTheta).toBeLessThan(peaks[0].twoTheta);expect(first.d).toBeCloseTo(4.04,10);
  expect(first.hkl).toBe('1 0 0');expect(first.intensity).toBe(100);expect(JSON.stringify({entry,peaks})).toBe(original);
 });
 it('follows individual lattice edits without changing orthogonal reflections HKL',()=>{
  const state=editQuickMatch(entry,{...resetQuickMatch(entry),preserveSymmetry:false},'a',4.2);
  const result=annotatePeaks(quickMatchPattern(entry,peaks,state,.1).peaks,lambda,0);
  const a=result.flatMap(p=>p.reflections).find(p=>p.hkl==='1 0 0')!;
  const c=result.flatMap(p=>p.reflections).find(p=>p.hkl==='0 0 2')!;
  expect(a.d).toBeCloseTo(4.2,10);expect(c.d).toBeCloseTo(2,10);
 });
 it('plot-only offset translates the displayed angle and preserves d and HKL',()=>{
  const state={...resetQuickMatch(entry),offset:.23};
  const result=annotatePeaks(quickMatchPattern(entry,peaks,state,.1).peaks,lambda,state.offset);
  expect(result[0].reflections[0].twoTheta-peaks[0].twoTheta).toBeCloseTo(.23,12);
  expect(result[0].reflections[0].d).toBeCloseTo(4,12);expect(result[0].reflections[0].hkl).toBe('1 0 0');
 });
 it('separates combined cell-scale and offset adjustments',()=>{
  const state={...resetQuickMatch(entry),scalePercent:-1,offset:.3};
  const reflection=annotatePeaks(quickMatchPattern(entry,peaks,state,.1).peaks,lambda,state.offset)[0].reflections[0];
  expect(reflection.d).toBeCloseTo(3.96,10);expect(reflection.twoTheta).toBeCloseTo(angle(3.96)+.3,10);
 });
 it('Reset restores original positions and tooltip values',()=>{
  const reset=resetQuickMatch(entry);
  expect(annotatePeaks(quickMatchPattern(entry,peaks,reset,.1).peaks,lambda,0)).toEqual(annotations());
 });
 it('uses constituent lattice angles rather than the shifted merged centroid for d',()=>{
  const original=[{hkl:'1 0 0',twoTheta:30.005,intensity:100,components:[
   {hkl:'1 0 0',twoTheta:30,intensity:60},{hkl:'0 1 0',twoTheta:30.012,intensity:40}]}];
  const result=annotatePeaks(quickMatchPattern(entry,original,{...resetQuickMatch(entry),offset:.2},.1).peaks,lambda,.2)[0];
  expect(result.reflections).toHaveLength(2);expect(result.reflections.map(p=>p.twoTheta)).toEqual([30.2,30.212]);
  expect(result.reflections[0].d).toBeCloseTo(lambda/(2*Math.sin(30*Math.PI/360)),12);
 });
 it('combines near overlaps deterministically using plot tolerance',()=>{
  const groups=annotatePeaks([{hkl:'1 0 1',twoTheta:30,intensity:60},{hkl:'1 1 0',twoTheta:30.01,intensity:40}],lambda,0);
  expect(groups).toHaveLength(1);
  expect(layoutHklLabels(groups,view,bounds)[0].text).toBe('(101)');expect(groups[0].reflections).toHaveLength(2);
  expect(layoutHklLabels(groups,view,bounds)).toEqual(layoutHklLabels(groups,view,bounds));
 });
 it('hides collisions deterministically rather than staggering or concatenating labels',()=>{
  const groups=annotatePeaks(Array.from({length:30},(_,i)=>({hkl:`1 0 ${i}`,twoTheta:30+i*.03,intensity:100-i})),lambda,0);
  const labels=layoutHklLabels(groups,view,bounds);
  expect(labels.length).toBeLessThan(30);expect(labels.every(p=>!p.text.includes('/')&&!p.text.includes('+'))).toBe(true);
  for(let i=1;i<labels.length;i++)expect(labels[i].x-labels[i-1].x).toBeGreaterThan((labels[i].width+labels[i-1].width)/2);
  expect(labels).toEqual(layoutHklLabels(groups,view,bounds));
 });
 it('keeps horizontal labels inside strip bounds during zoom and resize',()=>{
  for(const b of [bounds,{left:34,right:206,top:12,bottom:132}]) {
   for(const v of [view,{xMin:20,xMax:50,yMin:80,yMax:110}]) {
    for(const label of layoutHklLabels(annotations(),v,b)) {
     expect(label.x).toBeGreaterThanOrEqual(b.left+7);expect(label.x).toBeLessThanOrEqual(b.right-7);
     expect(label.y-11).toBeGreaterThanOrEqual(b.top);expect(label.y).toBeLessThanOrEqual(b.bottom);
    }
   }
  }
 });
 it('renders only visible significant reflections',()=>{
  expect(layoutHklLabels(annotations(),{...view,xMin:30,xMax:80},bounds)).toHaveLength(0);
  expect(layoutHklLabels(annotations(),{...view,yMin:105},bounds)).toHaveLength(1);
 });
 it('keeps the marker row independent of intensity-axis zoom',()=>{
  expect(layoutHklLabels(annotations(),view,bounds)).toEqual(layoutHklLabels(annotations(),{...view,yMin:40,yMax:50},bounds));
 });
 it('retains correct d values through real simulated degenerate reflections and symmetry breaking',()=>{
  const site={type_symbol:'Na',fract_x:0,fract_y:0,fract_z:0,occupancy:1,b_iso_or_equiv:0,u_iso_or_equiv:0} as AtomSiteRow;
  const original=simulatePxrd({...entry,sg_number:1,space_group:'P1'},[site],[],lambda),snapshot=JSON.stringify(original);
  const state=editQuickMatch(entry,{...resetQuickMatch(entry),preserveSymmetry:false,offset:.2},'a',4.1);
  const groups=annotatePeaks(quickMatchPattern(entry,original,state,.1).peaks,lambda,.2);
  const reflection=groups.flatMap(p=>p.reflections).find(p=>p.hkl==='1 0 0')!;
  expect(reflection.d).toBeCloseTo(4.1,10);expect(reflection.twoTheta).toBeCloseTo(angle(4.1)+.2,10);
  expect(JSON.stringify(original)).toBe(snapshot);
 });
});
