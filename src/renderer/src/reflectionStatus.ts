import { formatHkl,type BraggReflection } from '../../shared/bragg';
import { HKL_POSITION_TOLERANCE } from './hklAnnotations';
export const REFLECTION_HOVER_TOLERANCE_PX = 4;
export interface ReflectionHit { reflection:BraggReflection; additional:number }
export function indexReflections(reflections:readonly BraggReflection[]):BraggReflection[] {
 return [...reflections].sort((a,b)=>a.twoTheta-b.twoTheta||b.intensity-a.intensity||a.hkl.localeCompare(b.hkl));
}
function lowerBound(reflections:readonly BraggReflection[],angle:number):number {
 let left=0,right=reflections.length;
 while(left<right){const mid=(left+right)>>>1;if(reflections[mid].twoTheta<angle)left=mid+1;else right=mid;}
 return left;
}
/** Binary search over cached positions, inspecting only the small cursor neighborhood. */
export function findReflectionHit(reflections:readonly BraggReflection[],angle:number,tolerance:number):ReflectionHit|null {
 if(!Number.isFinite(angle)||!Number.isFinite(tolerance)||tolerance<0)return null;
 let nearest:BraggReflection|undefined,distance=Infinity;
 for(let i=lowerBound(reflections,angle-tolerance);i<reflections.length&&reflections[i].twoTheta<=angle+tolerance;i++){
  const candidate=reflections[i],delta=Math.abs(candidate.twoTheta-angle);
  if(delta<distance-1e-10||(Math.abs(delta-distance)<=1e-10&&(!nearest||candidate.intensity>nearest.intensity||
    candidate.intensity===nearest.intensity&&candidate.hkl.localeCompare(nearest.hkl)<0))){nearest=candidate;distance=delta;}
 }
 if(!nearest)return null;
 const coincidence=Math.min(tolerance,HKL_POSITION_TOLERANCE);
 let count=0;
 for(let i=lowerBound(reflections,nearest.twoTheta-coincidence);i<reflections.length&&reflections[i].twoTheta<=nearest.twoTheta+coincidence;i++)count++;
 return {reflection:nearest,additional:Math.max(0,count-1)};
}
export function formatReflectionStatus(hit:ReflectionHit):string {
 const r=hit.reflection;
 return `Reflection: ${formatHkl(r.hkl)} | 2θ: ${r.twoTheta.toFixed(3)}° | d: ${r.d===null?'—':r.d.toFixed(4)+' Å'} | I: ${r.intensity.toFixed(1)}%`+
  (hit.additional?` | +${hit.additional} overlapping`:'');
}
/** Only footer subscribers update. Repeated pointer moves over the same reflection are no-ops. */
export function createReflectionStatusStore(){
 let text:string|null=null,last:ReflectionHit|null=null;
 const listeners=new Set<()=>void>();
 const publish=(hit:ReflectionHit|null)=>{
  if(hit?.reflection===last?.reflection&&hit?.additional===last?.additional)return;
  last=hit;const next=hit?formatReflectionStatus(hit):null;
  if(next===text)return;text=next;listeners.forEach(listener=>listener());
 };
 return {publish,clear:()=>publish(null),getSnapshot:()=>text,subscribe:(listener:()=>void)=>{listeners.add(listener);return ()=>{listeners.delete(listener);};}};
}
export const reflectionStatusStore=createReflectionStatusStore();
