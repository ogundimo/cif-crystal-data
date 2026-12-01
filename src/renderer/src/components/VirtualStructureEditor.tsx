import React,{useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import type {AtomSiteRow} from '../../../shared/types';
import {ELEMENT_SYMBOLS} from '../../../shared/periodicTableData';
import {copySites,prepareVirtualStructure,duplicateVirtualSite,addVirtualSite,type PreparedVirtualStructure} from '../virtualStructure';
import {resetQuickMatch,type QuickMatch} from '../quickMatch';
import type {SimulatedPattern} from '../useSimulatedPatterns';
import {formatFormula} from '../formatFormula';
import QuickMatchControls from './QuickMatchControls';

interface Props {
 onDraftEdit:(id:number)=>void;
 geometry: React.MutableRefObject<EditorGeometry | undefined>;
 embeddedHost: HTMLElement;
 onEmbed:()=>void;
 onDetach:()=>void;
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
const coordinateFields=[['fract_x','x'],['fract_y','y'],['fract_z','z'],['occupancy','Occupancy']] as const;

function SiteCell({label,value,kind,onCommit}:{
 label:string; value:string|number|null; kind:'label'|'element'|'number'|'occupancy';
 onCommit:(value:string|number|null)=>void;
}){
 const [editing,setEditing]=useState(false);
 const button=useRef<HTMLButtonElement>(null);
 const restoreFocus=useRef(false);
 useLayoutEffect(()=>{
  if(!editing&&restoreFocus.current){
   restoreFocus.current=false;
   button.current?.focus();
  }
 },[editing]);

 const numeric=kind==='number'||kind==='occupancy';
 const commit=(input:HTMLInputElement)=>{
  if(!input.validity.valid)return;
  const next=input.value===''?null:numeric?input.valueAsNumber:input.value;
  if(next!==value)onCommit(next);
 };
 if(editing)return <input autoFocus aria-label={label} className="structure-site-value rounded border border-stroke bg-white"
  type={numeric?'number':'text'} defaultValue={value??''} list={kind==='element'?'virtual-elements':undefined}
  step={numeric?'any':undefined} min={kind==='occupancy'?0:undefined} max={kind==='occupancy'?1:undefined}
  onBlur={event=>{commit(event.currentTarget);setEditing(false);}}
  onKeyDown={event=>{
   if(event.key!=='Enter'&&event.key!=='Escape')return;
   event.preventDefault();
   event.stopPropagation();
   if(event.key==='Enter'){
    if(!event.currentTarget.reportValidity())return;
    commit(event.currentTarget);
   }
   restoreFocus.current=true;
   setEditing(false);
  }}/>;

 const text=value??'—';
 return <button ref={button} type="button" className="structure-site-value truncate text-left hover:bg-blue-50"
  aria-label={`Edit ${label}: ${text}`} title={`${text} · Double-click or press F2 to edit`}
  onDoubleClick={()=>setEditing(true)} onClick={event=>{if(event.detail===0)setEditing(true);}}
  onKeyDown={event=>{if(event.key==='F2'){event.preventDefault();setEditing(true);}}}>
  {text}
 </button>;
}

export default function VirtualStructureEditor({geometry,embeddedHost,onEmbed,onDetach,patterns,activeId,onSelect,onQuickMatch,onSimulate,onResetLattice,onResetStructure,onResetEntire,onClose,onDraftEdit}:Props){
 const panel=useRef<HTMLDivElement>(null);
 const siteScroll=useRef<HTMLDivElement>(null);
 const detachedWindow=useRef<Window|null>(null);
 const [detachedBody,setDetachedBody]=useState<HTMLElement|null>(null);
 const [floating,setFloating]=useState(false);
 const [detachError,setDetachError]=useState('');
 const drag=useRef<{id:number;dx:number;dy:number}>();
 const resize=useRef<{id:number;pointerX:number;pointerY:number;bounds:DOMRect}>();
 const [opacity,setOpacity]=useState(geometry.current?.opacity??75);
 const controllers=useRef(new Map<number,AbortController>()),committed=useRef(new Map<number,string>()),pending=useRef(new Map<number,{fingerprint:string;promise:Promise<void>}>());
 const [drafts,setDrafts]=useState<Map<number,AtomSiteRow[]>>(()=>new Map(patterns.map(p=>[p.id,copySites((p.virtual?.input??p.input).atomSites)])));
 const [busy,setBusy]=useState<Set<number>>(new Set()),[errors,setErrors]=useState<Map<number,string>>(new Map()),[closing,setClosing]=useState(false);
 const active=patterns.find(p=>p.id===activeId)??patterns[0];
 useLayoutEffect(()=>{
  if(siteScroll.current)siteScroll.current.scrollTop=0;
 },[active?.id,detachedBody]);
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
   onClose();
  },{once:true});
  setDetachError('');
  setDetachedBody(doc.body);
  onDetach();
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
  if(!floating||detachedBody||!panel.current)return;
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
 },[detachedBody,floating]);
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
 const close=async()=>{setClosing(true);await Promise.all(patterns.map(p=>run(p.id)));dock();setFloating(false);setClosing(false);onClose();};
 const selectPhase=(id:number)=>{void run(active.id);onSelect(id);};
 const modified=(pattern:SimulatedPattern)=>!!pattern.virtual||JSON.stringify(pattern.quickMatch)!==JSON.stringify(resetQuickMatch(pattern.entry));
 const detachAction=detachedBody?'Embed Back':'Pop Out';
 const embedded=!detachedBody&&!floating;
 const virtualFormula=validation.value?.formula??active.virtual?.formula??'—';
 return createPortal(<div ref={panel} role={embedded?'region':'dialog'} aria-labelledby="virtual-editor-title" data-testid={embedded?'integrated-structure-editor':'floating-structure-editor'}
  className={`structure-editor flex flex-col overflow-hidden text-sm text-[#2f4052] ${embedded?'h-full min-h-0 rounded-lg':detachedBody?'fixed inset-0 bg-white':'fixed left-0 top-0 z-[10000] w-[900px] rounded border border-stroke shadow-xl'}`}
  style={!floating||detachedBody?undefined:{height:'min(520px, 80vh)',minWidth:`min(${MIN_WIDTH}px, 100vw)`,minHeight:`min(${MIN_HEIGHT}px, 100vh)`,maxWidth:'100vw',maxHeight:'100vh',backgroundColor:`rgba(255,255,255,${opacity/100})`}}
  onKeyDown={event=>{if(event.key==='Escape'&&!closing){event.stopPropagation();void close();}}}>
  <header data-testid="structure-editor-titlebar" className={`flex shrink-0 select-none items-center gap-2 border-b border-stroke px-2 py-1 ${floating&&!detachedBody?'cursor-move touch-none':''}`}
   onPointerDown={event=>{
    if(!floating||detachedBody||event.button!==0||!event.isPrimary||(event.target as Element).closest('label,button,input'))return;
    const {x,y}=geometry.current!;
    drag.current={id:event.pointerId,dx:event.clientX-x,dy:event.clientY-y};
    event.currentTarget.setPointerCapture(event.pointerId);
   }}
   onPointerMove={event=>{const held=drag.current;if(held?.id===event.pointerId)move(event.clientX-held.dx,event.clientY-held.dy);}}
   onLostPointerCapture={()=>{drag.current=undefined;}}>
   <h2 id="virtual-editor-title" className="min-w-0 flex-1 truncate text-[15px] font-semibold">Edit Structure</h2>
   {floating&&!detachedBody&&<label className="flex items-center gap-1 whitespace-nowrap">Opacity
    <input aria-label="Editor opacity" type="range" min={25} max={100} step={5} value={opacity} className="w-20"
     onChange={event=>{const value=event.currentTarget.valueAsNumber;geometry.current!.opacity=value;setOpacity(value);}}/>
    <span className="w-8 text-right">{opacity}%</span>
   </label>}
   <button type="button" className="btn-w32 flex h-7 w-7 shrink-0 items-center justify-center p-0" title={detachAction} aria-label={detachAction}
    disabled={closing} onClick={detachedBody?()=>{dock();onEmbed();}:detach}>
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
     className={`lucide shrink-0 ${detachedBody?'lucide-panel-top':'lucide-external-link'}`} fill="none">
     {detachedBody?<><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/></>
      :<><path d="M15 3h6v6M21 3l-9 9"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></>}
    </svg>
   </button>
   <button type="button" className="btn-w32 flex h-7 w-7 shrink-0 items-center justify-center p-0" title="Close" aria-label="Close"
    aria-busy={closing} disabled={closing} onClick={()=>void close()}>
    <svg aria-hidden="true" className="lucide lucide-x shrink-0" width="16" height="16" viewBox="0 0 24 24"
     fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>
   </button>
  </header>
  <fieldset disabled={closing} className="mr-1 flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overflow-x-hidden p-2">
  {detachError&&<p role="alert">{detachError}</p>}
  <p className="my-1 text-[13px] text-text-dim">Double-click a cell or press F2 to edit. Duplicate splits occupancy equally. Keep special-position constraints when editing coordinates.</p>
  <div className="structure-site-region">
   <div className="structure-site-layout">
    <div ref={siteScroll} className="structure-site-scroll rounded border border-stroke">
     <table className="structure-site-table w-full table-fixed text-left tabular-nums">
      <colgroup><col/><col className="w-[4.25rem]"/><col className="w-[6.5rem]"/><col span={3}/><col className="w-[4.75rem]"/><col className="w-16"/></colgroup>
      <thead className="sticky top-0 bg-[#e5ecf3]"><tr>{['Label','Element','Site/Wyckoff','x','y','z','Occupancy','Actions'].map(s=><th key={s} scope="col">{s}</th>)}</tr></thead>
      <tbody key={active.id}>
       {draft.map((site,i)=><tr key={site.id} data-testid="virtual-atom-row">
        <td><SiteCell kind="label" label={`Label site ${i+1}`} value={site.site_label} onCommit={value=>change(i,'site_label',value)} /></td>
        <td><SiteCell kind="element" label={`Element site ${i+1}`} value={site.type_symbol} onCommit={value=>change(i,'type_symbol',value)} /></td>
        <td className="px-1">{site.wyckoff_symbol??'—'}{validation.value?.input.atomSites[i]&&` · m=${validation.value.input.atomSites[i].symmetry_multiplicity}`}</td>
        {coordinateFields.map(([key,label])=><td key={key}><SiteCell kind={key==='occupancy'?'occupancy':'number'}
         label={`${label} site ${i+1}`} value={site[key]} onCommit={value=>change(i,key,value)} /></td>)}
        <td><div className="flex justify-center gap-0.5">
         <button type="button" className="btn-w32 structure-site-icon" title="Duplicate site" aria-label={`Duplicate site ${i+1}`}
          onClick={()=>replace(duplicateVirtualSite(draft,i),true)}>
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
           <rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 5V4H4v12h1"/>
          </svg>
         </button>
         <button type="button" className="btn-w32 structure-site-icon" title="Remove site" aria-label={`Remove site ${i+1}`}
          onClick={()=>replace(draft.filter((_,j)=>j!==i),true)}>
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
           <path d="m6 6 12 12M18 6 6 18"/>
          </svg>
         </button>
        </div></td>
       </tr>)}
      </tbody>
     </table>
    </div>
    <div className="structure-phase-panel">
     <section aria-label="Phase Overview">
      <h3 className="mb-1 font-semibold">Phases</h3>
      <ul className="structure-phase-list">
       {patterns.map((pattern,index)=>{
        const selected=pattern.id===active.id;
        const formula=pattern.virtual?.formula??pattern.entry.formula;
        const count=(pattern.virtual?.input??pattern.input).atomSites.length;
        const group=pattern.entry.space_group?.trim()|| (pattern.entry.sg_number ? `No. ${pattern.entry.sg_number}` : '');
        return <li key={pattern.id} className="min-w-0">
         <button type="button" aria-pressed={selected}
          className={`block w-full rounded border px-2 py-1 text-left ${selected?'border-blue-300 bg-blue-50':'border-stroke bg-white hover:bg-blue-50'}`}
          title={pattern.entry.source_filename} onClick={()=>selectPhase(pattern.id)}>
          <span className="structure-phase-summary">
           <span className="structure-phase-identity">
            <span className="flex flex-wrap items-center gap-x-1.5">
             <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{backgroundColor:pattern.color}} />
             <span className="min-w-0 break-words font-semibold">{formula?formatFormula(formula):`Phase ${index+1}`}</span>
             {modified(pattern)&&<span aria-label="modified" className="shrink-0 text-amber-700">●</span>}
             {selected&&<span className="shrink-0 text-xs font-semibold text-blue-800">Editing</span>}
            </span>
            <span className="block text-[13px] text-text-dim">{[group,count ? `${count} independent ${count===1?'site':'sites'}` : ''].filter(Boolean).join(' · ')}</span>
           </span>
           {selected&&<span data-testid="virtual-preview" aria-live="polite" className="structure-phase-formula text-[13px]">
            Virtual formula: <span className="font-semibold text-[15px]">{formatFormula(virtualFormula)}</span>
            {busy.has(active.id)&&<span className="block text-text-dim">Updating pattern…</span>}
           </span>}
          </span>
         </button>
        </li>;
       })}
      </ul>
     </section>
     <QuickMatchControls key={active.id} entry={active.entry} value={active.quickMatch} onChange={value=>onQuickMatch(active.id,value)} />
     <section aria-label="Editor Actions" className="structure-site-actions">
     <h3 className="font-semibold">Editor Actions</h3>
     <button className="btn-w32 px-2 py-0.5" onClick={()=>replace(addVirtualSite(draft,active.entry.id),true)}>Add atomic site</button>
     <button className="btn-w32 px-2 py-0.5" onClick={()=>onResetLattice(active.id)}>Reset Lattice</button>
     <button className="btn-w32 px-2 py-0.5" onClick={resetStructure}>Reset Structure</button>
     <button className="btn-w32 px-2 py-0.5" onClick={resetEntire}>Reset Entire Phase</button>
     </section>
    </div>
   </div>
  </div>
  <datalist id="virtual-elements">{ELEMENT_SYMBOLS.map(s=><option key={s} value={s}/>)}</datalist>
  {(validation.error||errors.get(active.id))&&<p role="alert" className="mt-2 text-[13px] text-[#9a3412]">{errors.get(active.id)||validation.error} The last valid simulated pattern is retained.</p>}
  </fieldset>
  {floating&&!detachedBody&&resizeHandles.map(([edge,cursor,position])=><div key={edge} aria-hidden="true" data-resize-edge={edge}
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
 </div>,detachedBody??(floating?document.body:embeddedHost));
}
