import React, { useEffect, useRef, useState } from 'react';
import type { RefinementMethod } from '../../../shared/refinement';

export default function RietxGuiWindow() {
  const [query]=useState(()=>new URLSearchParams(location.search));
  const [url,setUrl]=useState('');
  const frame=useRef<HTMLIFrameElement>(null);
  const [busy,setBusy]=useState(true);
  const started=useRef(false);
  const starting=useRef(false);
  const [error,setError]=useState('');
  const [experimentalId,setExperimentalId]=useState(query.get('experimentalId')||'');
  const ids=(query.get('entryIds')||query.get('entryId')||'').split(',').map(Number);
  async function start(){
    if(starting.current)return;
    starting.current=true;
    setBusy(true);setError('');
    try {
      let id=experimentalId;
      if(!id){const pattern=await window.cifApi.importExperimental();if(!pattern)return;id=pattern.id;setExperimentalId(id);}
      const result=await window.cifApi.startRietxGui({entryIds:ids,experimentalId:id,method:query.get('method') as RefinementMethod,wavelength:Number(query.get('wavelength'))||1.5406});
      setUrl(result.url);
    }catch(e){setError(String(e));}finally{starting.current=false;setBusy(false);}
  }
  useEffect(()=>{
    if(started.current)return;
    started.current=true;
    void start();
  },[]);
  async function exportPlot(){setBusy(true);setError('');try{await window.cifApi.openPlotExport(await window.cifApi.rietxGuiPlot());}catch(e){setError(String(e));}finally{setBusy(false);}}
  useEffect(()=>{
    if(!url)return;
    const receive=async(event:MessageEvent)=>{
      if(event.source!==frame.current?.contentWindow || event.origin!==new URL(url).origin || busy)return;
      const action=event.data?.type;
      if(action!=='cif-export-plot' && action!=='cif-work-folder')return;
      try {
        if(action==='cif-export-plot')await exportPlot();
        else {setBusy(true);setError('');await window.cifApi.openRietxWorkFolder();}
      }catch(e){setError(String(e));}
      finally{setBusy(false);frame.current?.contentWindow?.postMessage({type:'cif-toolbar-ready'},new URL(url).origin);}
    };
    window.addEventListener('message',receive);
    return()=>window.removeEventListener('message',receive);
  },[url,busy]);
  return <main className="flex h-screen flex-col bg-white">
    {error && <div role="alert" className="border-b p-2 text-red-800">{error}</div>}
    {url ? <iframe ref={frame} title="RietX refinement controls" referrerPolicy="no-referrer" src={url} className="min-h-0 w-full flex-1 border-0" /> : <section className="m-auto max-w-xl space-y-4 p-6">
      {busy ? <p role="status">Opening refinement…</p> : <button className="btn-w32 btn-primary" onClick={()=>void start()}>{experimentalId?'Retry opening refinement':'Import experimental pattern'}</button>}
    </section>}
  </main>;
}
