import React,{useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import type {AtomSiteRow} from '../../../shared/types';
import {ELEMENT_SYMBOLS} from '../../../shared/periodicTableData';
import {copySites,prepareVirtualStructure,duplicateVirtualSite,addVirtualSite,type PreparedVirtualStructure} from '../virtualStructure';
import {resetQuickMatch,type QuickMatch} from '../quickMatch';
import type {SimulatedPattern} from '../useSimulatedPatterns';
import QuickMatchControls from './QuickMatchControls';

interface Props {
 onDraftEdit:(id:number)=>void;
 geometry: React.MutableRefObject<EditorGeometry | undefined>;
 patterns:SimulatedPattern[];
 activeId:number;
 onSelect:(id:number)=>void;
 onQuickMatch:(id:number,value:QuickMatch)=>void;
 onSimulate:(id:number,value:PreparedVirtualStructure,signal:AbortSignal)=>Promise<void>;
 onResetLattice:(id:number)=>void;
 onResetStructure:(id:number)=>void;
 onResetEntire:(id:number)=>void;
 onClose:()=>void;
}
export interface EditorGeometry { x:number; y:number; width:number; height:number; opacity:number }
const MIN_WIDTH=340, MIN_HEIGHT=200;
const resizeHandles=[
 ['n','ns-resize','inset-x-3 top-0 h-1.5'],
 ['s','ns-resize','inset-x-3 bottom-0 h-1.5'],
 ['w','ew-resize','inset-y-3 left-0 w-1.5'],
 ['e','ew-resize','inset-y-3 right-0 w-1.5'],
 ['nw','nwse-resize','left-0 top-0'],
 ['ne','nesw-resize','right-0 top-0'],
 ['sw','nesw-resize','left-0 bottom-0'],
 ['se','nwse-resize','right-0 bottom-0'],
] as const;
const fingerprint=(sites:AtomSiteRow[])=>JSON.stringify(sites);
interface Validation {value?:PreparedVirtualStructure;error:string}

export default function VirtualStructureEditor({geometry,patterns,activeId,onSelect,onQuickMatch,onSimulate,onResetLattice,onResetStructure,onResetEntire,onClose,onDraftEdit}:Props){
 const panel=useRef<HTMLDivElement>(null);
 const detachedWindow=useRef<Window|null>(null);
 const [detachedBody,setDetachedBody]=useState<HTMLElement|null>(null);
 const [detachError,setDetachError]=useState('');
 const drag=useRef<{id:number;dx:number;dy:number}>();
 const resize=useRef<{id:number;pointerX:number;pointerY:number;bounds:DOMRect}>();
 const [opacity,setOpacity]=useState(geometry.current?.opacity??75);
 const controllers=useRef(new Map<number,AbortController>()),committed=useRef(new Map<number,string>()),pending=useRef(new Map<number,{fingerprint:string;promise:Promise<void>}>());
 const [drafts,setDrafts]=useState<Map<number,AtomSiteRow[]>>(()=>new Map(patterns.map(p=>[p.id,copySites((p.virtual?.input??p.input).atomSites)])));
 const [busy,setBusy]=useState<Set<number>>(new Set()),[errors,setErrors]=useState<Map<number,string>>(new Map()),[closing,setClosing]=useState(false);
 const active=patterns.find(p=>p.id===activeId)??patterns[0];
 useEffect(()=>()=>{
  for(const controller of controllers.current.values())controller.abort();
  const child=detachedWindow.current;
  detachedWindow.current=null;
  child?.close();
 },[]);
 function detach(){
  const child=window.open('about:blank','xray-structure-editor','popup,width=760,height=540');
  if(!child){setDetachError('Could not open the separate editor window.');return;}
  const doc=child.document;
  doc.title='Edit Structure — X-ray Suite';
  for(const node of document.head.querySelectorAll('style,link[rel="stylesheet"]')){
   const copy=node.cloneNode(true) as HTMLElement;
   if(node instanceof HTMLLinkElement)copy.setAttribute('href',node.href);
   doc.head.append(copy);
  }
  detachedWindow.current=child;
  child.addEventListener('pagehide',()=>{
   if(detachedWindow.current!==child)return;
   detachedWindow.current=null;
   setDetachedBody(null);
  },{once:true});
  setDetachError('');
  setDetachedBody(doc.body);
 }
 function dock(){
  const child=detachedWindow.current;
  detachedWindow.current=null;
  setDetachedBody(null);
  child?.close();
 }
 function move(x:number,y:number){
  const element=panel.current!, saved=geometry.current!;
  saved.x=Math.max(0,Math.min(x,window.innerWidth-element.offsetWidth));
  saved.y=Math.max(0,Math.min(y,window.innerHeight-element.offsetHeight));
  element.style.transform=`translate(${saved.x}px, ${saved.y}px)`;
 }
 function resizeFrom(event:React.PointerEvent<HTMLDivElement>, edge:string){
  const start=resize.current;
  if(start?.id!==event.pointerId)return;
  const {left,right,top,bottom}=start.bounds;
  const dx=event.clientX-start.pointerX,dy=event.clientY-start.pointerY;
  const minWidth=Math.min(MIN_WIDTH,window.innerWidth),minHeight=Math.min(MIN_HEIGHT,window.innerHeight);
  const x=edge.includes('w')?Math.max(0,Math.min(left+dx,right-minWidth)):left;
  const y=edge.includes('n')?Math.max(0,Math.min(top+dy,bottom-minHeight)):top;
  const endX=edge.includes('e')?Math.min(window.innerWidth,Math.max(right+dx,left+minWidth)):right;
  const endY=edge.includes('s')?Math.min(window.innerHeight,Math.max(bottom+dy,top+minHeight)):bottom;
  const saved=geometry.current!,element=panel.current!;
  if(/[ew]/.test(edge))element.style.width=`${saved.width=endX-x}px`;
  if(/[ns]/.test(edge))element.style.height=`${saved.height=endY-y}px`;
  move(x,y);
 }
 useLayoutEffect(()=>{
  if(detachedBody)return;
  const element=panel.current!;
  if(!geometry.current){
   const {innerWidth,innerHeight}=window;
   const margin=10;
   const width=Math.min(innerWidth,Math.max(MIN_WIDTH,Math.round(innerWidth*.45)));
   const height=Math.min(innerHeight,Math.max(MIN_HEIGHT,Math.round(innerHeight*.38)));
   geometry.current={x:Math.max(0,innerWidth-width-margin),y:Math.min(margin,innerHeight-height),width,height,opacity:75};
  }
  const saved=geometry.current;
  element.style.width=`${saved.width}px`;
  element.style.height=`${saved.height}px`;
  const clamp=()=>move(saved.x,saved.y);
  const observer=new ResizeObserver(()=>{
   saved.width=parseFloat(element.style.width);
   saved.height=parseFloat(element.style.height);
   clamp();
  });
  clamp();
  observer.observe(element);
  window.addEventListener('resize',clamp);
  return()=>{observer.disconnect();window.removeEventListener('resize',clamp);};
 },[detachedBody]);
 useEffect(()=>{const ids=new Set(patterns.map(p=>p.id));setDrafts(current=>{const next=new Map(current);for(const id of next.keys())if(!ids.has(id))next.delete(id);for(const p of patterns)if(!next.has(p.id))next.set(p.id,copySites((p.virtual?.input??p.input).atomSites));return next;});for(const id of controllers.current.keys())if(!ids.has(id)){controllers.current.get(id)?.abort();controllers.current.delete(id);committed.current.delete(id);pending.current.delete(id);}},[patterns.map(p=>p.id).join(',')]);
 for(const pattern of patterns)if(!committed.current.has(pattern.id))committed.current.set(pattern.id,fingerprint((pattern.virtual?.input??pattern.input).atomSites));
 const validations=useMemo(()=>new Map<number,Validation>(patterns.map(pattern=>{const draft=drafts.get(pattern.id)??(pattern.virtual?.input??pattern.input).atomSites;try{return [pattern.id,{value:prepareVirtualStructure(pattern.entry,pattern.input,draft),error:''}];}catch(error){return [pattern.id,{value:undefined,error:error instanceof Error?error.message:String(error)}];}})),[patterns,drafts]);
 const abortPhase=(id:number)=>{controllers.current.get(id)?.abort();controllers.current.delete(id);pending.current.delete(id);setBusy(current=>{const next=new Set(current);next.delete(id);return next;});};
 const start=async(id:number,value:PreparedVirtualStructure,mark:string)=>{
  if(mark===committed.current.get(id))return;
  const existing=pending.current.get(id);if(existing?.fingerprint===mark)return existing.promise;
  abortPhase(id);const controller=new AbortController();controllers.current.set(id,controller);setBusy(current=>new Set(current).add(id));setErrors(current=>{const next=new Map(current);next.delete(id);return next;});
  const promise=onSimulate(id,value,controller.signal).then(()=>{if(!controller.signal.aborted)committed.current.set(id,mark);}).catch(error=>{if(!controller.signal.aborted)setErrors(current=>new Map(current).set(id,error instanceof Error?error.message:String(error)));}).finally(()=>{if(controllers.current.get(id)===controller){controllers.current.delete(id);pending.current.delete(id);setBusy(current=>{const next=new Set(current);next.delete(id);return next;});}});
  pending.current.set(id,{fingerprint:mark,promise});return promise;
 };
 const run=async(id:number)=>{const validation=validations.get(id),draft=drafts.get(id);if(validation?.value&&draft)return start(id,validation.value,fingerprint(draft));};
 useEffect(()=>{
  if(closing)return;
  const timers=Array.from(drafts,([id,draft])=>validations.get(id)?.value&&fingerprint(draft)!==committed.current.get(id)
   ?setTimeout(()=>void run(id),300):undefined);
  return()=>timers.forEach(clearTimeout);
 },[drafts,validations,closing]);
 if(!active)return null;
 const draft=drafts.get(active.id)??copySites((active.virtual?.input??active.input).atomSites),validation=validations.get(active.id)!;
 const change=(index:number,key:keyof AtomSiteRow,value:string|number|null)=>{onDraftEdit(active.id);abortPhase(active.id);setDrafts(current=>{const next=new Map(current),rows=copySites(next.get(active.id)??draft);rows[index]={...rows[index],[key]:value,...(['fract_x','fract_y','fract_z'].includes(key)?{wyckoff_symbol:null}:{})};next.set(active.id,rows);return next;});};
 const replace=(rows:AtomSiteRow[],immediate=false)=>{onDraftEdit(active.id);abortPhase(active.id);setDrafts(current=>new Map(current).set(active.id,rows));if(immediate)try{const value=prepareVirtualStructure(active.entry,active.input,rows);void start(active.id,value,fingerprint(rows));}catch{/* Inline validation reports incomplete actions without replacing the last valid simulation. */}};
 const resetStructure=()=>{abortPhase(active.id);const rows=copySites(active.input.atomSites);committed.current.set(active.id,fingerprint(rows));setDrafts(current=>new Map(current).set(active.id,rows));onResetStructure(active.id);};
 const resetEntire=()=>{abortPhase(active.id);const rows=copySites(active.input.atomSites);committed.current.set(active.id,fingerprint(rows));setDrafts(current=>new Map(current).set(active.id,rows));onResetEntire(active.id);};
 const close=async()=>{setClosing(true);await Promise.all(patterns.map(p=>run(p.id)));onClose();};
 const modified=(pattern:SimulatedPattern)=>!!pattern.virtual||JSON.stringify(pattern.quickMatch)!==JSON.stringify(resetQuickMatch(pattern.entry));
 const pinAction=detachedBody?'Pin (Attach)':'Unpin (Detach)';
 return createPortal(<div ref={panel} role="dialog" aria-labelledby="virtual-editor-title" data-testid="floating-structure-editor"
  className={`fixed flex flex-col overflow-hidden text-xs text-[#2f4052] ${detachedBody?'inset-0 bg-white':'left-0 top-0 z-[10000] w-[900px] rounded border border-stroke shadow-xl'}`}
  style={detachedBody?undefined:{height:'min(520px, 80vh)',minWidth:`min(${MIN_WIDTH}px, 100vw)`,minHeight:`min(${MIN_HEIGHT}px, 100vh)`,maxWidth:'100vw',maxHeight:'100vh',backgroundColor:`rgba(255,255,255,${opacity/100})`}}
  onKeyDown={event=>{if(event.key==='Escape'&&!closing){event.stopPropagation();void close();}}}>
  <header data-testid="structure-editor-titlebar" className="flex shrink-0 cursor-move touch-none select-none items-center gap-2 border-b border-stroke px-3 py-2"
   onPointerDown={event=>{
    if(detachedBody||event.button!==0||!event.isPrimary||(event.target as Element).closest('label,button,input'))return;
    const {x,y}=geometry.current!;
    drag.current={id:event.pointerId,dx:event.clientX-x,dy:event.clientY-y};
    event.currentTarget.setPointerCapture(event.pointerId);
   }}
   onPointerMove={event=>{const held=drag.current;if(held?.id===event.pointerId)move(event.clientX-held.dx,event.clientY-held.dy);}}
   onLostPointerCapture={()=>{drag.current=undefined;}}>
   <h2 id="virtual-editor-title" className="min-w-0 flex-1 truncate text-sm font-semibold">Edit Structure</h2>
   {!detachedBody&&<label className="flex items-center gap-1 whitespace-nowrap">Opacity
    <input aria-label="Editor opacity" type="range" min={25} max={100} step={5} value={opacity} className="w-20"
     onChange={event=>{const value=event.currentTarget.valueAsNumber;geometry.current!.opacity=value;setOpacity(value);}}/>
    <span className="w-8 text-right">{opacity}%</span>
   </label>}
   <button type="button" className="btn-w32 flex h-7 w-7 shrink-0 items-center justify-center p-0" title={pinAction} aria-label={pinAction}
    disabled={closing} onClick={detachedBody?dock:detach}>
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
     className={`lucide shrink-0 ${detachedBody?'lucide-pin-off':'lucide-pin'}`} fill={detachedBody?'none':'currentColor'}>
     {detachedBody?<><path d="M2 2l20 20"/><path d="M16 9V4h1a1 1 0 0 0 0-2H7a1 1 0 0 0 0 2h1v1m0 3v1c0 1.1-.5 2.1-1.4 2.7L5 13v3h11m3-1v-2l-1.6-1.3A4 4 0 0 1 16 9"/><path d="M12 16v6"/></>:<><path d="M12 16v6"/><path d="M16 2a1 1 0 0 1 0 2v5c0 1.1.5 2.1 1.4 2.7L19 13v3H5v-3l1.6-1.3A3.5 3.5 0 0 0 8 9V4a1 1 0 0 1 0-2z"/></>}
    </svg>
   </button>
   <button className="btn-w32 px-2 py-1" disabled={closing} onClick={()=>void close()}>{closing?'Saving…':'Close'}</button>
  </header>
  <fieldset disabled={closing} className="mr-2 min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-3">
  {detachError&&<p role="alert">{detachError}</p>}
  <div role="tablist" aria-label="Calculated phases" className="my-2 flex max-w-full gap-1 overflow-x-auto border-b border-stroke pb-1">
   {patterns.map((pattern,index)=><button key={pattern.id} role="tab" aria-selected={pattern.id===active.id} className={`max-w-48 shrink-0 truncate rounded px-3 py-1 ${pattern.id===active.id?'bg-blue-100 font-semibold text-blue-900':'hover:bg-blue-50'}`}
    title={pattern.virtual?.formula??pattern.entry.formula} onClick={()=>{void run(active.id);onSelect(pattern.id);}}>{(pattern.virtual?.formula??pattern.entry.formula)||`Phase ${index+1}`}{modified(pattern)&&<span aria-label="modified" className="ml-1 text-amber-700">●</span>}</button>)}
  </div>
  <p className="mb-2">Prototype: {active.entry.formula} · {active.entry.space_group}. Changes apply only to this simulated phase. Source data and refinement inputs remain unchanged.</p>
  <QuickMatchControls key={active.id} entry={active.entry} value={active.quickMatch} onChange={value=>onQuickMatch(active.id,value)}/>
  <p className="my-2 text-text-dim">Atomic edits update the simulation automatically after a short pause. Duplicate splits occupancy equally. Keep special-position constraints when editing coordinates.</p>
  <div className="max-h-[42vh] overflow-auto rounded border border-stroke"><table className="w-full text-left"><thead className="sticky top-0 bg-[#e5ecf3]"><tr>{['Label','Element','Site/Wyckoff','x','y','z','Occupancy','Actions'].map(s=><th key={s} className="p-1 font-medium">{s}</th>)}</tr></thead><tbody>
   {draft.map((site,i)=><tr key={site.id} data-testid="virtual-atom-row" className="border-t border-stroke">
    <td className="p-1"><input className="w-24 rounded border border-stroke p-1" aria-label={`Label site ${i+1}`} value={site.site_label??''} onChange={e=>change(i,'site_label',e.target.value)} /></td>
    <td className="p-1"><input className="w-14 rounded border border-stroke p-1" list="virtual-elements" aria-label={`Element site ${i+1}`} value={site.type_symbol??''} onChange={e=>change(i,'type_symbol',e.target.value)} /></td>
    <td className="whitespace-nowrap p-1">{site.wyckoff_symbol??'—'}{validation.value?.input.atomSites[i]&&` · m=${validation.value.input.atomSites[i].symmetry_multiplicity}`}</td>
    {(['fract_x','fract_y','fract_z','occupancy'] as const).map((key,k)=><td key={key} className="p-1"><input type="number" step="any" className="w-[76px] rounded border border-stroke p-1" aria-label={`${['x','y','z','Occupancy'][k]} site ${i+1}`} value={site[key]??''} min={key==='occupancy'?0:undefined} max={key==='occupancy'?1:undefined} onChange={e=>change(i,key,e.target.value===''?null:e.target.valueAsNumber)} /></td>)}
    <td className="whitespace-nowrap p-1"><button className="btn-w32 px-1" aria-label={`Duplicate site ${i+1}`} onClick={()=>replace(duplicateVirtualSite(draft,i),true)}>Duplicate</button> <button className="btn-w32 px-1" aria-label={`Remove site ${i+1}`} onClick={()=>replace(draft.filter((_,j)=>j!==i),true)}>Remove</button></td>
   </tr>)}
  </tbody></table></div><datalist id="virtual-elements">{ELEMENT_SYMBOLS.map(s=><option key={s} value={s}/>)}</datalist>
  <button className="btn-w32 my-2 px-2 py-1" onClick={()=>replace(addVirtualSite(draft,active.entry.id),true)}>Add atomic site</button>
  <div data-testid="virtual-preview" aria-live="polite" className="rounded bg-[#f4f7f9] p-2"><span className="font-semibold">Virtual formula: {validation.value?.formula??active.virtual?.formula??'—'}</span>{busy.has(active.id)&&<span className="ml-2 text-text-dim">Updating pattern…</span>}
   {validation.value&&<div className="mt-1 max-h-16 overflow-auto">{validation.value.groups.map((g,i)=><span key={i} className="mr-4 inline-block">{g.labels.join(' / ')}: {Number(g.total.toFixed(6))} occupancy · m={g.multiplicity}{g.total<1-1e-8?' · vacancy':''}</span>)}</div>}
  </div>
  {(validation.error||errors.get(active.id))&&<p role="alert" className="mt-2 text-[#9a3412]">{errors.get(active.id)||validation.error} The last valid simulated pattern is retained.</p>}
  <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><div className="flex flex-wrap gap-2">
   <button className="btn-w32 px-2 py-1" onClick={()=>onResetLattice(active.id)}>Reset Lattice</button>
   <button className="btn-w32 px-2 py-1" onClick={resetStructure}>Reset Structure</button>
   <button className="btn-w32 px-2 py-1" onClick={resetEntire}>Reset Entire Phase</button>
  </div></div>
  </fieldset>
  {!detachedBody&&resizeHandles.map(([edge,cursor,position])=><div key={edge} aria-hidden="true" data-resize-edge={edge}
   className={`absolute z-10 touch-none select-none ${position} ${edge.length===2?'h-3 w-3':''}`}
   style={{cursor}}
   onPointerDown={event=>{
    if(event.button!==0||!event.isPrimary)return;
    event.preventDefault();
    resize.current={id:event.pointerId,pointerX:event.clientX,pointerY:event.clientY,bounds:panel.current!.getBoundingClientRect()};
    event.currentTarget.setPointerCapture(event.pointerId);
   }}
   onPointerMove={event=>resizeFrom(event,edge)}
   onLostPointerCapture={()=>{resize.current=undefined;}}/>)}
 </div>,detachedBody??document.body);
}
