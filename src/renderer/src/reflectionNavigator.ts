import type { BraggReflection, BraggSelection } from '../../shared/bragg';
import type { PeakAnnotation } from './hklAnnotations';
export const HKL_FAMILIES = ['h00', '0k0', '00l', 'All HKL'] as const;
export type HklFamily = typeof HKL_FAMILIES[number];
export const hklFamilyLabel=(family:HklFamily)=>family==='All HKL'?'hkl':family;
/** Filter existing reflection identities only, including arbitrarily weak calculated components. */
export function reflectionOptions(reflections:BraggReflection[], family:HklFamily):BraggReflection[] {
 return reflections.filter(r=>{
  const [h,k,l]=r.hkl.trim().split(/\s+/).map(Number);
  return family==='All HKL'||family==='h00'&&h!==0&&k===0&&l===0||family==='0k0'&&h===0&&k!==0&&l===0||family==='00l'&&h===0&&k===0&&l!==0;
 }).sort((a,b)=>a.twoTheta-b.twoTheta||a.hkl.localeCompare(b.hkl));
}
export function selectedReflection(peaks:PeakAnnotation[],hkl?:string, yOffset=0):BraggSelection|undefined {
 if(!hkl)return undefined;
 for(const peak of peaks){const r=peak.reflections.find(r=>r.hkl===hkl);if(r)return {...r,peakTwoTheta:peak.twoTheta,peakIntensity:peak.intensity,yOffset};}
 return undefined;
}
