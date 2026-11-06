import React,{useEffect,useId,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import type {BraggReflection} from '../../../shared/bragg';
import {formatHkl} from '../../../shared/bragg';
import {HKL_FAMILIES,hklFamilyLabel,reflectionOptions,type HklFamily} from '../reflectionNavigator';

interface Props {
 disabled:boolean;
 family:HklFamily;
 reflections:BraggReflection[];
 selectedHkl?:string;
 showFamily:boolean;
 onFamily:(family:HklFamily)=>void;
 onSelect:(hkl:string)=>void;
 onClear:()=>void;
}

export default function HklMenu({disabled,family,reflections,selectedHkl,showFamily,onFamily,onSelect,onClear}:Props){
 const [open,setOpen]=useState(false),button=useRef<HTMLButtonElement>(null),menu=useRef<HTMLDivElement>(null),id=useId();
 const options=reflectionOptions(reflections,family);
 useEffect(()=>{if(!open)return;const dismiss=(event:PointerEvent)=>{if(!menu.current?.contains(event.target as Node)&&!button.current?.contains(event.target as Node))setOpen(false);};const close=()=>setOpen(false);document.addEventListener('pointerdown',dismiss);window.addEventListener('resize',close);return()=>{document.removeEventListener('pointerdown',dismiss);window.removeEventListener('resize',close);};},[open]);
 const bounds=button.current?.getBoundingClientRect();
 const width=Math.min(350,window.innerWidth-8),left=bounds?Math.max(4,Math.min(bounds.left,window.innerWidth-width-4)):4;
 const top=bounds?Math.max(4,Math.min(bounds.bottom+3,window.innerHeight-286)):4;
 return <>
  <button ref={button} className="btn-w32 h-6 px-2 py-0" disabled={disabled} aria-haspopup="menu" aria-expanded={open} aria-controls={open?id:undefined}
   onClick={()=>setOpen(value=>!value)}>HKL ▾</button>
  {open&&createPortal(<div ref={menu} id={id} role="menu" aria-label="HKL navigator" data-testid="hkl-cascade-menu"
   className="fixed z-[20000] grid max-h-72 overflow-hidden rounded border border-stroke bg-white text-xs text-[#2f4052] shadow-lg"
   style={{top,left,width,display:'grid',gridTemplateColumns:'88px minmax(0,1fr)'}} onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();setOpen(false);button.current?.focus();}}}>
   <div className="border-r border-stroke py-1" aria-label="HKL families">
    {HKL_FAMILIES.map(item=><button key={item} role="menuitem" aria-current={family===item&&showFamily?'true':undefined}
     className={`flex w-full items-center justify-between px-2 py-1.5 text-left hover:bg-blue-50 focus:bg-blue-50 focus:outline-none ${family===item?'bg-blue-50 font-semibold':''}`}
     onClick={()=>onFamily(item)}><span>{hklFamilyLabel(item)}</span><span aria-hidden="true">›</span></button>)}
    <button role="menuitem" className="mt-1 block w-full border-t border-stroke px-2 py-1.5 text-left hover:bg-blue-50 focus:bg-blue-50 focus:outline-none"
     onClick={()=>{onClear();setOpen(false);}}>Clear</button>
   </div>
   <div className="min-w-0 overflow-y-auto py-1" aria-label={`${hklFamilyLabel(family)} reflections`}>
    <button role="menuitem" className={`block w-full truncate px-3 py-1.5 text-left hover:bg-blue-50 focus:bg-blue-50 focus:outline-none ${showFamily&&!selectedHkl?'font-semibold text-blue-800':''}`}
     onClick={()=>{onFamily(family);setOpen(false);}}>Show all {hklFamilyLabel(family)} reflections</button>
    {options.length?options.map(reflection=><button key={reflection.hkl} role="menuitem" aria-checked={selectedHkl===reflection.hkl}
     className={`block w-full truncate px-3 py-1.5 text-left hover:bg-blue-50 focus:bg-blue-50 focus:outline-none ${selectedHkl===reflection.hkl?'bg-amber-50 font-semibold text-amber-900':''}`}
     title={`${formatHkl(reflection.hkl)} · ${reflection.twoTheta.toFixed(3)}°`} onClick={()=>{onSelect(reflection.hkl);setOpen(false);}}>
     {formatHkl(reflection.hkl,true)} · {reflection.twoTheta.toFixed(3)}°</button>):<span className="block px-3 py-2 text-text-dim">No reflections available</span>}
   </div>
  </div>,document.body)}
 </>;
}
