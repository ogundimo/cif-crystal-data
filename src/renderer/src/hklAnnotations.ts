import type { PxrdPeak } from './pxrd';
import type { BraggReflection } from '../../shared/bragg';
export { formatHkl } from '../../shared/bragg';

// Mirrors the existing calculated-reflection merge tolerance in pxrd.ts.
export const HKL_POSITION_TOLERANCE = .025;
export type ReflectionAnnotation = BraggReflection;
export interface PeakAnnotation { twoTheta:number; intensity:number; reflections:ReflectionAnnotation[]; representative:string }
export interface LabelView { xMin:number; xMax:number; yMin:number; yMax:number }
export interface LabelBounds { left:number; right:number; top:number; bottom:number }

/** Display metadata only. Components retain lattice angles; the parent includes the plot zero offset.
 * Bragg's law gives d from already-calculated lattice angles, with no structure-factor work.
 */
export function annotatePeaks(peaks:PxrdPeak[],wavelength:number,offset:number):PeakAnnotation[] {
  const annotations=peaks.map(peak=>({twoTheta:peak.twoTheta,intensity:peak.intensity,representative:peak.hkl,
    reflections:(peak.components ?? [{...peak,twoTheta:peak.twoTheta-offset}]).map(component=>{
      const sinTheta=Math.sin(component.twoTheta*Math.PI/360);
      return {hkl:component.hkl,twoTheta:component.twoTheta+offset,intensity:component.intensity,
        d:sinTheta>0 && wavelength>0 ? wavelength/(2*sinTheta) : null};
    })})).sort((a,b)=>a.twoTheta-b.twoTheta);
  const grouped:PeakAnnotation[]=[];
  for(const peak of annotations) {
    const last=grouped.at(-1);
    if(last && Math.abs(peak.twoTheta-last.twoTheta)<HKL_POSITION_TOLERANCE) {
      const total=last.intensity+peak.intensity;
      last.twoTheta=total ? (last.twoTheta*last.intensity+peak.twoTheta*peak.intensity)/total : last.twoTheta;
      if(peak.intensity>last.intensity) last.representative=peak.representative;
      last.intensity=total;last.reflections.push(...peak.reflections);
    } else grouped.push({...peak,reflections:[...peak.reflections]});
  }
  return grouped;
}
