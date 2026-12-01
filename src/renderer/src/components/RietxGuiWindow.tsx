import React, { useEffect, useRef, useState } from 'react';
import { METHOD_LABELS, type RefinementMethod } from '../../../shared/refinement';
import { DEFAULT_DISPERSION, DISPERSION_WARNING, validateDispersionPolicy, type DispersionPolicy } from '../../../shared/dispersion';
import type { RefinementPreparationFailure, RietxGuiExit, RietxGuiStartupResult } from '../../../shared/refinementPreparation';

export default function RietxGuiWindow() {
  const [query]=useState(()=>new URLSearchParams(location.search));
  const [url,setUrl]=useState('');
  const [method,setMethod]=useState((query.get('method')||'rietveld') as RefinementMethod);
  const [dispersionMode,setDispersionMode]=useState<DispersionPolicy['mode']>('table');
  const [activeDispersion,setActiveDispersion]=useState<DispersionPolicy['mode']>('table');
  const [measured,setMeasured]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const [issues,setIssues]=useState<RefinementPreparationFailure['issues']>();
  const [failureKind,setFailureKind]=useState<RefinementPreparationFailure['kind']>();
  const modeControl=useRef<HTMLSelectElement>(null);
  const recoverySeen=useRef(false);
  const [calculatedEligible,setCalculatedEligible]=useState(false);
  const edgeWarning=!url && failureKind==='dispersion' && !!issues?.length;
  useEffect(()=>{if(edgeWarning)modeControl.current?.focus();},[edgeWarning]);
  const [warnings,setWarnings]=useState<string[]>([]);
  function selectedPolicy():DispersionPolicy {
    // Empirical-intensity methods do not need the Rietveld override draft.
    // Keep that draft intact if the user switches back to Rietveld.
    if(!url && method!=='rietveld')return DEFAULT_DISPERSION;
    if(dispersionMode==='neglect' && !confirmed) throw new Error('Confirm the source-wide anomalous-dispersion approximation before applying it.');
    return validateDispersionPolicy({mode:dispersionMode,overrides:dispersionMode==='measured'?JSON.parse(measured):[]});
  }
  function showFailure(failure:RefinementPreparationFailure){
    setError(failure.message);setErrorDetails(failure.details||'');setIssues(failure.issues);setFailureKind(failure.kind);
    if(!url && failure.kind==='dispersion'){
      const eligible=failure.calculatedEligible===true;
      setCalculatedEligible(eligible);
      if(!recoverySeen.current && eligible && dispersionMode==='table')setDispersionMode('calculated');
      recoverySeen.current=true;
    }
  }
  function restorePolicy(policy:DispersionPolicy){setActiveDispersion(policy.mode);setDispersionMode(policy.mode);setMeasured(policy.mode==='measured'?JSON.stringify(policy.overrides,null,2):'');setConfirmed(policy.mode==='neglect');}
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
    void window.cifApi.setRietxDispersion().then(result=>{if(active&&'ok' in result&&result.policy){restorePolicy(result.policy);setWarnings(result.warnings??[]);setCalculatedEligible(result.calculatedEligible===true);}}).catch(()=>{});
    return()=>{active=false;};
  },[url]);
  const frame=useRef<HTMLIFrameElement>(null);
  const dispersionPanel=useRef<HTMLDivElement | null>(null);
  const dispersionStatus=`X-ray source dispersion policy: ${activeDispersion}`;
  // Calculated mode reports its model limitations as an advisory.
  const dispersionWarning=activeDispersion==='neglect' || (activeDispersion!=='calculated' && warnings.length>0);
  function publishDispersionStatus(){
    if(url)frame.current?.contentWindow?.postMessage({
      type:'cif-dispersion-status', label:dispersionStatus, warning:dispersionWarning
    },new URL(url).origin);
  }
  useEffect(publishDispersionStatus,[url,activeDispersion,dispersionWarning]);
  function closeDispersionPanel(){
    dispersionPanel.current?.hidePopover();
    frame.current?.contentWindow?.postMessage({type:'cif-focus-dispersion'},new URL(url).origin);
  }
  const [busy,setBusy]=useState(true);
  const started=useRef(false);
  const starting=useRef(false);
  const sessionId = useRef<string>();
  const earlyExit = useRef<RietxGuiExit>();
  const [stopped, setStopped] = useState<RietxGuiExit>();
  const [reopening, setReopening] = useState(false);
  const [reopenFailure, setReopenFailure] = useState<RefinementPreparationFailure>();
  const [error,setError]=useState('');
  const [errorDetails,setErrorDetails]=useState('');
  const [experimentalId,setExperimentalId]=useState(query.get('experimentalId')||'');
  const ids=(query.get('entryIds')||query.get('entryId')||'').split(',').map(Number);
  function showExit(exit: RietxGuiExit) {
    sessionId.current = undefined;
    setUrl('');
    setStopped(exit);
    setReopenFailure(undefined);
  }
  useEffect(() => window.cifApi.onRietxGuiExit(exit => {
    if (exit.sessionId === sessionId.current) showExit(exit);
    else if (starting.current) earlyExit.current = exit;
  }), []);

  function showSession(result: Exclude<RietxGuiStartupResult, {error: RefinementPreparationFailure}>) {
    const exit = earlyExit.current;
    earlyExit.current = undefined;
    if (exit && exit.sessionId === result.sessionId) { showExit(exit); return; }
    sessionId.current = result.sessionId;
    setStopped(undefined);
    setUrl(result.url);
  }

  async function reopen() {
    if (starting.current) return;
    starting.current = true;
    setReopening(true);
    setReopenFailure(undefined);
    try {
      const result = await window.cifApi.reopenRietxGui();
      if ('error' in result) setReopenFailure(result.error);
      else {
        setError('');
        setErrorDetails('');
        setIssues(undefined);
        setFailureKind(undefined);
        showSession(result);
      }
    } catch (error) {
      setReopenFailure({message:'Unable to reopen RietX. Check the saved project files and try again.', details:String(error)});
    } finally {
      starting.current = false;
      setReopening(false);
    }
  }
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
      setActiveDispersion(dispersion.mode);
      showSession(result);
    }catch(e){setFailureKind(undefined);setIssues(undefined);setError(e instanceof Error?e.message:'Unable to open refinement.');setErrorDetails(String(e));}finally{starting.current=false;setBusy(false);}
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
      if(event.source!==frame.current?.contentWindow || event.origin!==new URL(url).origin)return;
      const action=event.data?.type;
      if(action==='cif-open-dispersion') {
        const panel=dispersionPanel.current, bounds=frame.current?.getBoundingClientRect();
        const {left,bottom}=event.data;
        if(!panel || !bounds || !Number.isFinite(left) || !Number.isFinite(bottom))return;
        const top=`clamp(8px, ${bounds.top+bottom+4}px, 25dvh)`;
        panel.style.top=top;
        panel.style.left=`clamp(8px, ${bounds.left+left}px, max(8px, calc(100% - 32rem - 8px)))`;
        panel.style.maxHeight=`calc(100dvh - ${top} - 8px)`;
        if(!panel.matches(':popover-open'))panel.showPopover();
        panel.querySelector('button')?.focus();
        return;
      }
      if(busy)return;
      const fileAction=action==='cif-work-folder'?'data-folder'
        :action==='cif-choose-data'?'choose-data'
        :action==='cif-open-listing'?'open-listing':undefined;
      if(action!=='cif-export-plot' && !fileAction)return;
      try {
        if(action==='cif-export-plot')await exportPlot();
        else if(fileAction) {
          setBusy(true);setError('');setErrorDetails('');
          const value=await window.cifApi.rietxFileAction(fileAction);
          if(value?.bytes)frame.current?.contentWindow?.postMessage({type:'cif-data-selected',value},event.origin);
        }
      }catch(e){setError(String(e));}
      finally{setBusy(false);frame.current?.contentWindow?.postMessage({type:'cif-toolbar-ready'},new URL(url).origin);}
    };
    window.addEventListener('message',receive);
    return()=>window.removeEventListener('message',receive);
  },[url,busy]);
  // Readiness uses the existing validator plus the already reported preflight
  // issues. The unchanged engine preflight remains the final launch gate.
  function recoveryReadiness():{valid:boolean;message:string} {
    if(method!=='rietveld')return {valid:true,message:`${METHOD_LABELS[method]} uses empirical reflection intensities. Anomalous-dispersion overrides are not required.`};
    if(dispersionMode==='table')return {valid:false,message:'Standard dispersion is unsupported for this source. Choose another method or an explicit Rietveld recovery option.'};
    if(dispersionMode==='calculated'&&!calculatedEligible)return {valid:false,message:'Calculated dispersion requires a supported fixed single-line X-ray source.'};
    try {
      const policy=selectedPolicy();
      if(policy.mode==='measured') {
        const missing=[...new Set(issues?.map(issue=>issue.element))].filter(element=>!policy.overrides.some(item=>item.element===element));
        if(missing.length)return {valid:false,message:`Provide measured factors for ${missing.join(', ')}.`};
        const wavelengths=[...new Set([Number(query.get('wavelength'))||1.5406,...(issues?.map(issue=>issue.wavelength)??[])])];
        if(policy.overrides.some(item=>item.wavelengths.length!==wavelengths.length || wavelengths.some(wave=>!item.wavelengths.some(value=>Math.abs(value-wave)<=1e-9)))) {
          return {valid:false,message:`Measured factors must cover the source wavelengths: ${wavelengths.join(', ')} Å.`};
        }
      }
      return {valid:true,message:'Your selection is ready. Scientific preflight will run before refinement opens.'};
    } catch(error) {
      return {valid:false,message:error instanceof SyntaxError?'Enter valid measured-override JSON.':error instanceof Error?error.message:'Complete the required recovery inputs.'};
    }
  }
  const readiness=edgeWarning?recoveryReadiness():undefined;
  const empiricalRecovery=edgeWarning && method!=='rietveld';
  const sourceControls=<fieldset disabled={busy} className="space-y-2 text-xs">
    {!url && <label className="grid grid-cols-1 items-center gap-1 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-2">Refinement method
      <select ref={modeControl} aria-label="Refinement mode" className="h-7 min-w-0 w-full border border-stroke bg-white px-2" value={method} onChange={e=>setMethod(e.target.value as RefinementMethod)}>{Object.entries(METHOD_LABELS).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>
    </label>}
    <label className="grid grid-cols-1 items-center gap-1 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-2">Rietveld dispersion
      <select aria-label="Anomalous dispersion policy" disabled={empiricalRecovery} aria-describedby={edgeWarning?'edge-recovery-status':undefined} className="h-7 min-w-0 w-full border border-stroke bg-white px-2 disabled:bg-[#f1f3f5] disabled:text-text-dim" value={dispersionMode} onChange={e=>{setDispersionMode(e.target.value as DispersionPolicy['mode']);setConfirmed(false);}}>
        <option value="table">Keep standard dispersion (default)</option>
        <option value="calculated" disabled={!calculatedEligible}>Calculated anomalous dispersion — Cromer–Liberman (Recommended)</option>
        <option value="measured">Use measured f′ / f″ factors</option>
        <option value="neglect">Without anomalous dispersion (approximation)</option>
      </select>
    </label>
    {!edgeWarning && dispersionMode==='table' && <p>Unsupported edge interpolation is blocked. Le Bail and Pawley do not use anomalous factors for their empirical reflection intensities.</p>}
    {!empiricalRecovery && dispersionMode==='calculated' && <p>Gemmi calculates theoretical atomic f′ and f″ for one fixed X-ray emission line. Multi-line sources are blocked. Near-edge fine structure and source bandwidth are not modeled.</p>}
    {!empiricalRecovery && dispersionMode==='measured' && <label className="block">Measured overrides (JSON)
      <textarea aria-label="Measured dispersion overrides" spellCheck={false} className="mt-1 block h-24 w-full resize-y border border-stroke p-2 font-mono" value={measured} onChange={e=>setMeasured(e.target.value)} />
      <span className="mt-1 block text-text-dim">Each item requires element, fp, fpp (electrons; fpp ≥ 0), wavelengths (Å) covering every active line, and identifiable provenance. One measured pair per element is shared across those lines.</span>
    </label>}
    {!empiricalRecovery && dispersionMode==='neglect' && <div className="border-l-2 border-[#c79b40] bg-[#fff9ec] px-3 py-2 text-[#71551b]">
      <p>{DISPERSION_WARNING}</p>
      <label className="mt-2 flex items-start gap-2"><input type="checkbox" className="mt-0.5" aria-label="Confirm neglecting anomalous dispersion" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} /> I acknowledge the scientific limitations of this approximation.</label>
    </div>}
    {warnings.map((warning,i)=><p key={i} className="text-amber-900">{warning}</p>)}
    {url && <button type="button" className="btn-w32 px-2 py-1" onClick={()=>void applyPolicy()}>Apply source policy</button>}
  </fieldset>;
  if (stopped) {
    return <main className="rietx-launcher flex h-screen flex-col items-center justify-center overflow-auto p-4">
      <section className="rietx-recovery w-full max-w-[620px] space-y-3 border bg-white p-4">
        <h1 className="font-semibold" role="alert">RietX stopped unexpectedly.</h1>
        <p className="text-xs">Reopen RietX to continue from a copy of the last saved project state. Unsaved changes and in-progress results may be lost.</p>
        {reopenFailure && <p role="alert" className="text-xs text-red-800">{reopenFailure.message}</p>}
        <details className="text-xs">
          <summary>Technical details</summary>
          <pre className="mt-2 whitespace-pre-wrap break-all">{`PID ${stopped.pid ?? 'unknown'} · Exit ${stopped.code ?? 'unknown'}${stopped.signal ? ` · ${stopped.signal}` : ''}\nPrevious work folder: ${stopped.folder}\nProcess log: gui-startup.log\n${stopped.details}${reopenFailure ? '\n\n' + reopenFailure.details : ''}`}</pre>
        </details>
        <button type="button" className="btn-w32 btn-primary px-3 py-1" disabled={reopening} onClick={() => void reopen()}>
          {reopening ? 'Reopening…' : 'Reopen RietX'}
        </button>
      </section>
    </main>;
  }
  if(edgeWarning) {
    const first=issues![0];
    const otherAffected=[...new Set(issues!.slice(1).map(issue=>`${issue.element} (Phase ${issue.phase})`))];
    return <main className="rietx-launcher flex h-screen min-h-0 flex-col overflow-y-auto px-4 py-5">
      <section data-testid="absorption-edge-warning" role="region" aria-labelledby="edge-warning-title" aria-describedby="edge-warning-explanation" className="my-auto w-full max-w-[620px] shrink-0 self-center rounded border border-[#c8d2dc] bg-white shadow-sm">
        <header className="flex items-center gap-3 border-b border-[#d8dee5] bg-[#f7f9fb] px-4 py-3">
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" className="shrink-0 text-[#a77918]"><path d="M12 3 2 21h20L12 3Z" fill="#fff4cf" stroke="currentColor" strokeWidth="1.5" /><path d="M12 9v5m0 3v.1" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
          <h1 id="edge-warning-title" className="text-base font-semibold">X-ray Absorption-Edge Warning</h1>
        </header>
        <div className="space-y-3 px-4 py-3">
          <dl className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
            <dt className="text-text-dim">Affected element</dt><dd data-testid="edge-element" className="font-semibold">{first.element}</dd>
            <dt className="text-text-dim">Affected phase</dt><dd data-testid="edge-phase" className="min-w-0 break-words">{first.phaseName} <span className="text-text-dim">(Phase {first.phase})</span></dd>
            <dt className="text-text-dim">X-ray energy</dt><dd data-testid="edge-energy">{first.energyKeV.toFixed(4)} keV</dd>
            <dt className="text-text-dim">Wavelength</dt><dd data-testid="edge-wavelength">{first.wavelength} Å</dd>
          </dl>
          {otherAffected.length>0 && <p className="text-xs text-text-dim">Also affected: {otherAffected.slice(0,3).join(', ')}{otherAffected.length>3?` and ${otherAffected.length-3} more`:''}. See technical details.</p>}
          <p id="edge-warning-explanation" className="text-xs leading-5">Standard anomalous-scattering interpolation is unreliable near this absorption edge. Choose how to continue; your phases and experimental data will be preserved.</p>
          <div className="space-y-2 border-t border-[#d8dee5] pt-3"><h2 className="text-xs font-semibold">Recovery options</h2>{sourceControls}</div>
          <p id="edge-recovery-status" data-testid="edge-recovery-status" role="status" aria-live="polite" className="text-xs leading-5 text-[#526374]">{busy?'Checking scientific preflight…':readiness!.message}</p>
          {errorDetails && <details className="text-xs text-text-dim"><summary className="cursor-pointer">Technical details</summary><pre className="mt-2 whitespace-pre-wrap break-words text-[11px] select-text">{errorDetails}</pre></details>}
        </div>
        <footer className="flex flex-wrap justify-end gap-2 border-t border-[#d8dee5] bg-[#f7f9fb] px-4 py-3">
          <button type="button" className="btn-w32 px-3 py-1" onClick={()=>window.close()}>Cancel / Back</button>
          <button type="button" data-testid="continue-refinement" aria-describedby="edge-recovery-status" className="btn-w32 btn-primary px-3 py-1" disabled={busy||!readiness!.valid} onClick={()=>void start()}>Continue to Refinement</button>
        </footer>
      </section>
    </main>;
  }
  return <main className="rietx-launcher flex h-screen flex-col">
    {error && <div role="alert" className={`border-b p-2 ${failureKind==='dispersion'?'bg-[#fff9ec] text-[#71551b]':'text-red-800'}`}><p>{error}</p>
      {issues?.map((issue,i)=><p key={i} className="text-xs">Phase {issue.phase} ({issue.phaseName}): {issue.element}, {issue.energyKeV.toFixed(4)} keV / {issue.wavelength.toFixed(6)} Å; standard dispersion validation refused this source.</p>)}
      {errorDetails && <details className="mt-2 text-xs"><summary className="cursor-pointer">Technical details</summary><pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap select-text">{errorDetails}</pre></details>}
    </div>}
    {url ? <>
      <iframe ref={frame} onLoad={publishDispersionStatus} title="RietX refinement controls" referrerPolicy="no-referrer" src={url} className="min-h-0 w-full flex-1 border-0" />
      <div ref={element=>{if(element&&!element.popover)element.popover='auto';dispersionPanel.current=element;}}
        role="dialog" aria-labelledby="dispersion-policy-title"
        className="fixed inset-auto m-0 w-[min(32rem,calc(100%-16px))] overflow-auto border bg-white p-3 text-xs"
        onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();closeDispersionPanel();}}}>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 id="dispersion-policy-title" className="font-semibold">{dispersionStatus}</h2>
          <button type="button" className="btn-w32 px-2 py-1" onClick={closeDispersionPanel}>Close</button>
        </div>
        {sourceControls}
      </div>
    </> : <section className="rietx-startup m-auto max-w-xl space-y-4 p-6">
      {sourceControls}
      {busy ? <p role="status">Opening refinement…</p> : <button className="btn-w32 btn-primary" onClick={()=>void start()}>{experimentalId?'Retry opening refinement':'Import experimental pattern'}</button>}
    </section>}
  </main>;
}
