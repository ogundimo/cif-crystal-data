/** Shared screen/export geometry; independent of diffraction and structure-factor calculations. */
export const BRAGG_COLOR = '#526d82';
export const BRAGG_STRIP_HEIGHT = 32;
export const BRAGG_PROFILE_GAP = 4;
export const HKL_LABEL_FONT_SIZE = 11;
export interface BraggReflection { hkl:string; twoTheta:number; d:number|null; intensity:number }
export const HKL_HIGHLIGHT_COLOR = '#b45309';
export interface BraggSelection extends BraggReflection { peakTwoTheta:number; peakIntensity:number; yOffset:number }
export interface BraggStripSnapshot { phase:string; color:string; reflections:BraggReflection[]; labelHkls?:string[]; selection?:BraggSelection }
export interface BraggPhaseSnapshot extends BraggStripSnapshot { curveKey:string }
export function braggStripLayout(axisBottom:number,height=BRAGG_STRIP_HEIGHT) {
 const top=axisBottom-height;
 return {top,bottom:axisBottom,tickTop:top+3,tickBottom:top+12,labelY:Math.min(top+27,axisBottom-3),profileBottom:top-BRAGG_PROFILE_GAP};
}
export function formatHkl(hkl:string,compact=false):string {
 const indices=hkl.trim().split(/\s+/);
 return `(${indices.join(compact && indices.every(n=>/^\d$/.test(n)) ? '' : ' ')})`;
}
/** One selected annotation only; keep text inside plot bounds on narrow exports. */
export function selectedHklLabel(hkl:string, x:number, left:number, right:number) {
 const text=formatHkl(hkl),half=Math.min((right-left)/2,text.length*HKL_LABEL_FONT_SIZE*.34+4);
 return {text,x:Math.max(left+half,Math.min(right-half,x))};
}
/** Deterministic, inexpensive screen-space label selection. Strong reflections win collisions. */
export function visibleHklLabels(reflections:readonly BraggReflection[],labelHkls:readonly string[],x:(angle:number)=>number,left:number,right:number,minSeparation=42,blockedX:readonly number[]=[]) {
 const wanted=new Set(labelHkls),accepted:{reflection:BraggReflection;x:number}[]=[];
 const candidates=reflections.filter(r=>wanted.has(r.hkl)).map(reflection=>({reflection,x:x(reflection.twoTheta)}))
  .filter(item=>item.x>=left&&item.x<=right)
  .sort((a,b)=>b.reflection.intensity-a.reflection.intensity||a.reflection.twoTheta-b.reflection.twoTheta||a.reflection.hkl.localeCompare(b.reflection.hkl));
 for(const candidate of candidates)if(blockedX.every(value=>Math.abs(value-candidate.x)>=minSeparation)&&accepted.every(item=>Math.abs(item.x-candidate.x)>=minSeparation))accepted.push(candidate);
 return accepted.sort((a,b)=>a.x-b.x||a.reflection.hkl.localeCompare(b.reflection.hkl));
}
