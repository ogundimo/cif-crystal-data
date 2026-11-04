/** Shared screen/export geometry; independent of diffraction and structure-factor calculations. */
export const BRAGG_COLOR = '#526d82';
export const BRAGG_STRIP_HEIGHT = 32;
export const BRAGG_PROFILE_GAP = 4;
export const HKL_LABEL_MIN_RELATIVE_INTENSITY = .10;
export const HKL_LABEL_MIN_GAP = 10;
export const HKL_LABEL_FONT_SIZE = 11;
export interface BraggReflection { hkl:string; twoTheta:number; d:number|null; intensity:number }
export interface BraggLabelSource { twoTheta:number; text:string; intensity:number }
export interface BraggLabel extends BraggLabelSource { x:number; y:number; width:number; hkls:string[] }
export interface BraggStripSnapshot { phase:string; color:string; reflections:BraggReflection[]; labels:BraggLabelSource[] }
export function braggStripLayout(axisBottom:number) {
 const top=axisBottom-BRAGG_STRIP_HEIGHT;
 return {top,bottom:axisBottom,tickTop:top+3,tickBottom:top+12,labelY:top+27,profileBottom:top-BRAGG_PROFILE_GAP};
}
export function formatHkl(hkl:string,compact=false):string {
 const indices=hkl.trim().split(/\s+/);
 return `(${indices.join(compact && indices.every(n=>/^\d$/.test(n)) ? '' : ' ')})`;
}
/** Strongest-first interval selection in screen pixels, then restore diffraction-angle order.
 * Bounds checks hide labels rather than shifting them away from their own reflection.
 */
export function selectBraggLabels(source:BraggLabelSource[],range:[number,number],bounds:{left:number;right:number;labelY:number},threshold=HKL_LABEL_MIN_RELATIVE_INTENSITY):BraggLabel[] {
 const maximum=source.reduce((m,p)=>Math.max(m,p.intensity),0);
 if(maximum<=0||range[1]<=range[0])return [];
 const accepted:BraggLabel[]=[];
 const candidates=source.filter(p=>p.twoTheta>=range[0]&&p.twoTheta<=range[1]&&p.intensity>=maximum*threshold)
  .sort((a,b)=>b.intensity-a.intensity||a.twoTheta-b.twoTheta||a.text.localeCompare(b.text));
 for(const p of candidates){
  const x=bounds.left+(p.twoTheta-range[0])/(range[1]-range[0])*(bounds.right-bounds.left);
  const width=p.text.length*HKL_LABEL_FONT_SIZE*.67+4;
  const low=x-width/2,high=x+width/2;
  if(low<bounds.left+2||high>bounds.right-2)continue;
  if(accepted.some(label=>Math.abs(label.x-x)<(label.width+width)/2+HKL_LABEL_MIN_GAP))continue;
  accepted.push({...p,x,y:bounds.labelY,width,hkls:[]});
 }
 return accepted.sort((a,b)=>a.x-b.x);
}
