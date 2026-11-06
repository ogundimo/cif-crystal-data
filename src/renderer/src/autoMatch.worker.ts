import type { DiffractionInput, EntryRow } from '../../shared/types';
import { simulatePxrd, type PxrdPeak } from './pxrd';
import { prepareExperimental, rankCandidates, type MatchCandidate, type ProcessedExperimental } from './autoMatch';
import type { PxrdProfilePoint } from './pxrd';
import { isPxrdEligible, INCOMPLETE_STRUCTURE } from '../../shared/structureEligibility';
const candidates: MatchCandidate[]=[];
self.onmessage=(event:MessageEvent<
  {type:'candidate';entry:EntryRow;input?:DiffractionInput;peaks?:PxrdPeak[];wavelength:number;error?:string} |
  {type:'rank';points:PxrdProfilePoint[];processed?:ProcessedExperimental;fwhm:number}
>)=>{
  try {
    const data=event.data;
    if(data.type==='candidate') {
      const ineligible=data.input ? !isPxrdEligible(data.entry,data.input) : !data.peaks;
      let peaks=ineligible ? [] : data.peaks ?? [],error=ineligible ? INCOMPLETE_STRUCTURE : data.error;
      try { if(!ineligible && !data.peaks && data.input) peaks=simulatePxrd(data.entry,data.input.atomSites,data.input.symmetryOperations,data.wavelength); }
      catch(e) {error=String(e);}
      candidates.push({entry:data.entry,peaks,error,ineligible});
      self.postMessage({type:'reflections',id:data.entry.id,peaks,error,ineligible});
    } else {
      const processed=data.processed ?? prepareExperimental(data.points);
      const result=rankCandidates(candidates,processed,data.fwhm);
      const best=result.results.find(item=>!item.ineligible&&!item.error);
      const bestPeaks=best&&candidates.find(candidate=>candidate.entry.id===best.id)?.peaks;
      self.postMessage({type:'done',...result,processed,best:best&&bestPeaks?{id:best.id,peaks:bestPeaks}:undefined});
    }
  } catch(error) {self.postMessage({type:'error',message:error instanceof Error?error.message:String(error)});}
};
