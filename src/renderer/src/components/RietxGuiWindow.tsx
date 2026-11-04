import React, { useEffect, useRef, useState } from 'react';
import { METHOD_LABELS, type RefinementMethod } from '../../../shared/refinement';
import { DEFAULT_DISPERSION, DISPERSION_WARNING, validateDispersionPolicy, type DispersionPolicy } from '../../../shared/dispersion';
import type { RefinementPreparationFailure } from '../../../shared/refinementPreparation';

export default function RietxGuiWindow() {
  const [query]=useState(()=>new URLSearchParams(location.search));
  const [url,setUrl]=useState('');
  const [method,setMethod]=useState((query.get('method')||'rietveld') as RefinementMethod);
  const [dispersionMode,setDispersionMode]=useState<DispersionPolicy['mode']>('table');
  const [measured,setMeasured]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const [issues,setIssues]=useState<RefinementPreparationFailure['issues']>();
  const [warnings,setWarnings]=useState<string[]>([]);
  function selectedPolicy():DispersionPolicy {
    if(dispersionMode==='neglect' && !confirmed) throw new Error('Confirm the source-wide anomalous-dispersion approximation before applying it.');
    return validateDispersionPolicy({mode:dispersionMode,overrides:dispersionMode==='measured'?JSON.parse(measured):[]});
  }
  function showFailure(failure:RefinementPreparationFailure){setError(failure.message);setErrorDetails(failure.details||'');setIssues(failure.issues);}
  function restorePolicy(policy:DispersionPolicy){setDispersionMode(policy.mode);setMeasured(policy.mode==='measured'?JSON.stringify(policy.overrides,null,2):'');setConfirmed(policy.mode==='neglect');}
  async function applyPolicy(){
    try {
      const policy=selectedPolicy();setBusy(true);setError('');setErrorDetails('');setIssues(undefined);
      const result=await window.cifApi.setRietxDispersion(policy);
      if('error' in result)showFailure(result.error);else {restorePolicy(result.policy??policy);setWarnings(result.warnings??[]);}
    } catch(error){setError(error instanceof Error?error.message:String(error));}
    finally{setBusy(false);}
  }
  useEffect(()=>{
    if(!url)return;
    let active=true;
    void window.cifApi.setRietxDispersion().then(result=>{if(active&&'ok' in result&&result.policy){restorePolicy(result.policy);setWarnings(result.warnings??[]);}}).catch(()=>{});
    return()=>{active=false;};
  },[url]);
  const frame=useRef<HTMLIFrameElement>(null);
  const [busy,setBusy]=useState(true);
  const started=useRef(false);
  const starting=useRef(false);
  const [error,setError]=useState('');
  const [errorDetails,setErrorDetails]=useState('');
  const [experimentalId,setExperimentalId]=useState(query.get('experimentalId')||'');
  const ids=(query.get('entryIds')||query.get('entryId')||'').split(',').map(Number);
  async function start(){
    if(starting.current)return;
    starting.current=true;
    setBusy(true);setError('');setErrorDetails('');
    try {
      let id=experimentalId;
      if(!id){const pattern=await window.cifApi.importExperimental();if(!pattern)return;id=pattern.id;setExperimentalId(id);}
      const dispersion=selectedPolicy();
      const result=await window.cifApi.startRietxGui({entryIds:ids,experimentalId:id,method,wavelength:Number(query.get('wavelength'))||1.5406,dispersion});
      if ('error' in result) {showFailure(result.error);return;}
      setUrl(result.url);
    }catch(e){setError(e instanceof Error?e.message:'Unable to open refinement.');setErrorDetails(String(e));}finally{starting.current=false;setBusy(false);}
  }
  useEffect(()=>{
    if(started.current)return;
    started.current=true;
    void start();
  },[]);
  async function exportPlot(){setBusy(true);setError('');setErrorDetails('');try{await window.cifApi.openPlotExport(await window.cifApi.rietxGuiPlot());}catch(e){setError(String(e));}finally{setBusy(false);}}
  useEffect(()=>{
    if(!url)return;
    const receive=async(event:MessageEvent)=>{
      if(event.source!==frame.current?.contentWindow || event.origin!==new URL(url).origin || busy)return;
      const action=event.data?.type;
      if(action!=='cif-export-plot' && action!=='cif-work-folder')return;
      try {
        if(action==='cif-export-plot')await exportPlot();
        else {setBusy(true);setError('');setErrorDetails('');await window.cifApi.openRietxWorkFolder();}
      }catch(e){setError(String(e));}
      finally{setBusy(false);frame.current?.contentWindow?.postMessage({type:'cif-toolbar-ready'},new URL(url).origin);}
    };
    window.addEventListener('message',receive);
    return()=>window.removeEventListener('message',receive);
  },[url,busy]);
  const sourceControls=<fieldset disabled={busy} className="space-y-2 text-xs">
    {!url && <label className="block">Refinement mode <select aria-label="Refinement mode" className="ml-2 border p-1" value={method} onChange={e=>setMethod(e.target.value as RefinementMethod)}>{Object.entries(METHOD_LABELS).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>}
    <label className="block">Anomalous dispersion <select aria-label="Anomalous dispersion policy" className="ml-2 border p-1" value={dispersionMode} onChange={e=>{setDispersionMode(e.target.value as DispersionPolicy['mode']);setConfirmed(false);}}>
      <option value="table">Keep enabled — standard table (default)</option>
      <option value="measured">Use measured element-specific overrides</option>
      <option value="neglect">Neglect anomalous dispersion — approximation</option>
    </select></label>
    {dispersionMode==='table' && <p>Unsupported edge interpolation is blocked. Le Bail and Pawley do not use anomalous factors for their empirical reflection intensities.</p>}
    {dispersionMode==='measured' && <label className="block">Measured overrides (JSON)
      <textarea aria-label="Measured dispersion overrides" className="mt-1 block h-28 w-full border p-2 font-mono" value={measured} onChange={e=>setMeasured(e.target.value)} />
      <span>Each item requires element, fp, fpp (electrons; fpp ≥ 0), wavelengths (Å) covering every active line, and identifiable provenance. RietX uses one measured pair per element across those declared lines.</span>
    </label>}
    {dispersionMode==='neglect' && <label className="block text-amber-900"><input type="checkbox" aria-label="Confirm neglecting anomalous dispersion" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} /> I accept this approximation. {DISPERSION_WARNING}</label>}
    {warnings.map((warning,i)=><p key={i} className="text-amber-900">{warning}</p>)}
    {url && <button type="button" className="btn-w32 px-2 py-1" onClick={()=>void applyPolicy()}>Apply source policy</button>}
  </fieldset>;
  return <main className="flex h-screen flex-col bg-white">
    {error && <div role="alert" className="border-b p-2 text-red-800"><p>{error}</p>
      {issues?.map((issue,i)=><p key={i} className="text-xs">Phase {issue.phase} ({issue.phaseName}): {issue.element}, {issue.energyKeV.toFixed(4)} keV / {issue.wavelength.toFixed(6)} Å; standard dispersion validation refused this source.</p>)}
      {errorDetails && <details className="mt-2 text-xs"><summary className="cursor-pointer">Technical details</summary><pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap select-text">{errorDetails}</pre></details>}
    </div>}
    {url && <details className="border-b px-3 py-2"><summary className="cursor-pointer text-xs">X-ray source dispersion policy: {dispersionMode}</summary><div className="mt-2">{sourceControls}</div></details>}
    {url ? <iframe ref={frame} title="RietX refinement controls" referrerPolicy="no-referrer" src={url} className="min-h-0 w-full flex-1 border-0" /> : <section className="m-auto max-w-xl space-y-4 p-6">
      {sourceControls}
      {busy ? <p role="status">Opening refinement…</p> : <button className="btn-w32 btn-primary" onClick={()=>void start()}>{experimentalId?'Retry opening refinement':'Import experimental pattern'}</button>}
    </section>}
  </main>;
}
