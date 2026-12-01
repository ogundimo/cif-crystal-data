import { useEffect, useMemo, useRef, useState } from 'react';
import { startupTiming } from './startupTiming';
import type { DiffractionInput, EntryRow } from '../../shared/types';
import { matchSessionKey, type MatchResult, type MatchStats, type ProcessedExperimental } from './autoMatch';
import type { PxrdPeak, PxrdProfilePoint } from './pxrd';
import type { SimulatedPatternsState } from './useSimulatedPatterns';
interface Ranking { key:string; rows:EntryRow[]; results:MatchResult[]; stats:MatchStats }
export function useAutoMatch(rows:EntryRow[],total:number,state:SimulatedPatternsState,revision:number,
  loadCandidates?: (signal:AbortSignal)=>Promise<EntryRow[]>, automatic=false) {
  const [datasetId,setDatasetId]=useState('');
  const dataset=state.experiments.find(p=>p.id===datasetId) ?? state.experiments[0];
  // In automatic mode the completed search revision identifies the result set.
  // Loading another page of that same search must not cancel the worker.
  const key=useMemo(()=>matchSessionKey(automatic&&loadCandidates ? [] : rows,total,[dataset?.id,dataset?.points],state.wavelength,state.fwhm,revision),
    [rows,total,dataset,state.wavelength,state.fwhm,revision,automatic,loadCandidates]);
  const currentKey=useRef(key);currentKey.current=key;
  const [ranking,setRanking]=useState<Ranking>();
  const [progress,setProgress]=useState<{key:string;text:string}>();
  const [error,setError]=useState<{key:string;text:string}>();
  const worker=useRef<Worker>();
  const abort=useRef<AbortController>();
  const generation=useRef(0);
  const processed=useRef(new WeakMap<PxrdProfilePoint[],ProcessedExperimental>());
  function cancel() { generation.current++;abort.current?.abort();worker.current?.terminate();worker.current=undefined;setProgress(undefined); }
  useEffect(()=>{ cancel();return ()=>{generation.current++;abort.current?.abort();worker.current?.terminate();}; },[key]);
  useEffect(()=>{state.reflectionCache.clear();},[revision,state.reflectionCache]);
  async function start() {
    if(!dataset || !rows.length) return;
    cancel();const token=++generation.current,runKey=key;
    const controller=new AbortController();abort.current=controller;
    const valid=()=>generation.current===token && currentKey.current===runKey && !controller.signal.aborted;
    setRanking(undefined);setError(undefined);setProgress({key:runKey,text:'Loading search candidates…'});
    try {
      const all=loadCandidates ? await loadCandidates(controller.signal) : rows;
      if(!valid()) return;
      if(all.length!==total) throw new Error('The complete search result set could not be loaded. Run the search again.');
      startupTiming('worker.autoMatch.begin');
      const instance=new Worker(new URL('./autoMatch.worker.ts',import.meta.url),{type:'module'});worker.current=instance;
      if (window.xrayStartupTiming) instance.addEventListener('message', () => startupTiming('worker.autoMatch.firstMessage'), { once: true });
      const entriesById=new Map(all.map(entry=>[entry.id,entry]));
      const inputs=new Map<number,DiffractionInput>();
      instance.onerror=event=>{if(valid()){setError({key:runKey,text:event.message||'Auto Match worker failed.'});cancel();}};
      instance.onmessage=(event:MessageEvent<
        {type:'reflections';id:number;peaks:PxrdPeak[];error?:string} |
        {type:'done';results:MatchResult[];stats:MatchStats;processed:ProcessedExperimental;best?:{id:number;peaks:PxrdPeak[]}} |
        {type:'error';message:string}
      >)=>{
        if(!valid()) return;
        const data=event.data;
        if(data.type==='reflections') {
          const entry=entriesById.get(data.id),input=inputs.get(data.id);
          if(entry&&input&&!data.error) state.reflectionCache.remember(entry,input,state.wavelength,data.peaks);
        } else if(data.type==='done') {
          // The best entry can be older than the bounded reflection cache.
          if(data.best){
            const entry=entriesById.get(data.best.id),input=inputs.get(data.best.id);
            if(entry&&input)state.reflectionCache.remember(entry,input,state.wavelength,data.best.peaks);
          }
          processed.current.set(dataset.points,data.processed);
          setRanking({key:runKey,rows:all,results:data.results,stats:data.stats});
          setProgress(undefined);instance.terminate();worker.current=undefined;
        } else {setError({key:runKey,text:data.message});cancel();}
      };
      let next=0,loaded=0;
      await Promise.all(Array.from({length:Math.min(4,all.length)},async()=>{
        while(valid()&&next<all.length) {
          const entry=all[next++];
          try {
            const cached=state.reflectionCache.peek(entry,state.wavelength);
            const input=cached?.input ?? await window.cifApi.getDiffractionInput(entry.id);
            if(!valid()) return;
            inputs.set(entry.id,input);
            instance.postMessage({type:'candidate',entry,input:cached?undefined:input,peaks:cached?.peaks,wavelength:state.wavelength});
          } catch(e) {
            if(!valid()) return;
            instance.postMessage({type:'candidate',entry,wavelength:state.wavelength,error:String(e)});
          }
          loaded++;
          if(loaded===1||loaded%25===0) setProgress({key:runKey,text:`Screening ${loaded}/${all.length} candidates…`});
        }
      }));
      if(!valid()) return;
      setProgress({key:runKey,text:`Scoring ${all.length} candidates and optimizing top matches…`});
      instance.postMessage({type:'rank',points:dataset.points,processed:processed.current.get(dataset.points),fwhm:state.fwhm});
    } catch(e) {if(valid()){setError({key:runKey,text:e instanceof Error?e.message:String(e)});cancel();}}
  }
  useEffect(()=>{
    if(automatic && dataset && total>0)void start();
  },[automatic,key]);
  const active=ranking?.key===key ? ranking : undefined;
  const scores=useMemo(()=>new Map(active?.results.map(result=>[result.id,result])),[active]);
  const rankedRows=useMemo(()=>active ? [...active.rows].sort((a,b)=>!!scores.get(a.id)!.ineligible !== !!scores.get(b.id)!.ineligible ? (scores.get(a.id)!.ineligible ? 1 : -1) : scores.get(a.id)!.rank-scores.get(b.id)!.rank) : rows,[active,scores,rows]);
  const clear = () => { cancel();setRanking(undefined); };
  return {start,cancel,clear,dataset,setDatasetId,ranking:active,scores,rows:rankedRows,busy:progress?.key===key,
    progress:progress?.key===key?progress.text:undefined,error:error?.key===key?error.text:undefined};
}
