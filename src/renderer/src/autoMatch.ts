import { isPxrdEligible, INCOMPLETE_STRUCTURE } from '../../shared/structureEligibility';
import type { DiffractionInput, EntryRow } from '../../shared/types';
import { createPxrdProfile, PXRD_RANGE, type PxrdPeak, type PxrdProfilePoint } from './pxrd';
import { adjustedPeaks, quickMatchPattern, resetQuickMatch } from './quickMatch';

export const MATCH_CONFIG = {
  sigma: .12, cutoffSigma: 3, significant: .02, prominence: .025, noiseMultiplier: 4,
  minimumSpacing: .12, baselineRadius: .75, profileTopN: 10, optimizeTopN: 5,
  maxCell: 2, maxOffset: .30, coarseCell: .20, coarseOffset: .05, fineCell: .05, fineOffset: .01,
  positionWeight: .50, experimentalWeight: .25, calculatedWeight: .15, intensityWeight: .10,
  peakWeight: .75, profileWeight: .25
} as const;
export interface MatchPeak { twoTheta: number; intensity: number }
export interface PeakScore { score: number; position: number; experimentalCoverage: number; calculatedCoverage: number; intensity: number; assigned: number }
export interface ProcessedExperimental { points: PxrdProfilePoint[]; peaks: MatchPeak[]; min: number; max: number }
export interface MatchCandidate { entry: EntryRow; peaks: PxrdPeak[]; error?: string; ineligible?:boolean }
export function classifyMatchCandidate(entry:EntryRow,input:DiffractionInput,peaks:PxrdPeak[]):MatchCandidate {
  return isPxrdEligible(entry,input) ? {entry,peaks} : {entry,peaks:[],ineligible:true,error:INCOMPLETE_STRUCTURE};
}
export interface MatchResult {
  id: number; rank: number; raw: number; match: number; scalePercent: number; offset: number;
  components: PeakScore; rawComponents: PeakScore; profile?: number; rawProfile?: number;
  stage2: boolean; optimized: boolean; error?: string; ineligible?:boolean;
}
export interface MatchStats { candidates: number; profiles: number; optimizations: number; trials: number }
const clamp = (n: number) => Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
const sum = (peaks: MatchPeak[]) => peaks.reduce((s,p) => s+p.intensity,0);

/** Sliding-window extrema in O(n), used for a morphological opening baseline. */
function rolling(points: PxrdProfilePoint[], values: number[], minimum: boolean): number[] {
  const deque: number[] = [], result: number[] = [];
  let head=0, right=0;
  for (let i=0;i<points.length;i++) {
    while (right<points.length && points[right].twoTheta<=points[i].twoTheta+MATCH_CONFIG.baselineRadius) {
      while (deque.length>head && (minimum ? values[deque[deque.length-1]]>=values[right] : values[deque[deque.length-1]]<=values[right])) deque.pop();
      deque.push(right++);
    }
    while (head<deque.length && points[deque[head]].twoTheta<points[i].twoTheta-MATCH_CONFIG.baselineRadius) head++;
    result.push(values[deque[head]]);
  }
  return result;
}
/** Process a copy only: displayed experimental data is never baseline-corrected. */
export function prepareExperimental(source: PxrdProfilePoint[]): ProcessedExperimental {
  const points = source.filter(p=>Number.isFinite(p.twoTheta)&&Number.isFinite(p.intensity)).map(p=>({...p})).sort((a,b)=>a.twoTheta-b.twoTheta);
  if (points.length<3) throw new Error('Auto Match needs at least three experimental samples.');
  if (points.some((p,i)=>i>0 && p.twoTheta===points[i-1].twoTheta)) throw new Error('Auto Match needs distinct experimental angles.');
  const values = points.map(p=>p.intensity);
  const baseline = rolling(points,rolling(points,values,true),false);
  const corrected = values.map((n,i)=>Math.max(0,n-baseline[i]));
  const smooth = corrected.map((n,i)=>i>0&&i<corrected.length-1 ? (corrected[i-1]+2*n+corrected[i+1])/4 : n);
  const differences = corrected.slice(1).map((n,i)=>Math.abs(n-corrected[i])).sort((a,b)=>a-b);
  const noise = differences[Math.floor(differences.length/2)] ?? 0;
  const maximum = smooth.reduce((a,b)=>Math.max(a,b),0);
  const threshold = Math.max(maximum*MATCH_CONFIG.prominence,noise*MATCH_CONFIG.noiseMultiplier);
  const maxima: MatchPeak[] = [];
  for (let i=1;i<smooth.length-1;i++) {
    if (smooth[i]<=smooth[i-1]) continue;
    let end=i;
    while (end+1<smooth.length && smooth[end+1]===smooth[i]) end++;
    if (end>=smooth.length-1 || smooth[end+1]>=smooth[i]) {i=end;continue;}
    let left=smooth[i],right=smooth[end];
    for(let j=i-1;j>=0 && points[i].twoTheta-points[j].twoTheta<=MATCH_CONFIG.minimumSpacing*2;j--) left=Math.min(left,smooth[j]);
    for(let j=end+1;j<smooth.length && points[j].twoTheta-points[end].twoTheta<=MATCH_CONFIG.minimumSpacing*2;j++) right=Math.min(right,smooth[j]);
    if (smooth[i]>=threshold && smooth[i]-Math.max(left,right)>=threshold) maxima.push({twoTheta:(points[i].twoTheta+points[end].twoTheta)/2,intensity:smooth[i]});
    i=end;
  }
  maxima.sort((a,b)=>b.intensity-a.intensity||a.twoTheta-b.twoTheta);
  const kept: MatchPeak[]=[];
  // The detected list is small; suppress adjacent noise maxima deterministically.
  for(const peak of maxima) if(!kept.some(p=>Math.abs(p.twoTheta-peak.twoTheta)<MATCH_CONFIG.minimumSpacing)) kept.push(peak);
  const peakMax=kept.reduce((a,p)=>Math.max(a,p.intensity),0);
  const peaks=kept.map(p=>({...p,intensity:p.intensity/peakMax})).sort((a,b)=>a.twoTheta-b.twoTheta);
  if (!peaks.length) throw new Error('No significant experimental peaks found for Auto Match.');
  return {points:points.map((p,i)=>({...p,intensity:corrected[i]})),peaks,min:Math.max(PXRD_RANGE.min,points[0].twoTheta),max:Math.min(PXRD_RANGE.max,points.at(-1)!.twoTheta)};
}
function significant(peaks: MatchPeak[], min: number, max: number): MatchPeak[] {
  const inside=peaks.filter(p=>p.twoTheta>=min && p.twoTheta<=max && Number.isFinite(p.intensity) && p.intensity>0);
  const maximum=inside.reduce((s,p)=>Math.max(s,p.intensity),0);
  return inside.map(p=>({twoTheta:p.twoTheta,intensity:p.intensity/maximum})).filter(p=>p.intensity>=MATCH_CONFIG.significant).sort((a,b)=>a.twoTheta-b.twoTheta);
}
/** Sparse, deterministic greedy assignment by Gaussian position compatibility.
 * Ties prefer intensity agreement then index; a peak is consumed at most once.
 * This avoids a dense Hungarian matrix and any new numerical dependency.
 */
export function scorePeaks(experimental: MatchPeak[], calculated: MatchPeak[], min=PXRD_RANGE.min as number, max=PXRD_RANGE.max as number): PeakScore {
  const exp=significant(experimental,min,max), calc=significant(calculated,min,max);
  const pairs: {e:number;c:number;weight:number;intensityDelta:number}[]=[];
  const cutoff=MATCH_CONFIG.sigma*MATCH_CONFIG.cutoffSigma;
  let first=0;
  for(let c=0;c<calc.length;c++) {
    while(first<exp.length && exp[first].twoTheta<calc[c].twoTheta-cutoff) first++;
    for(let e=first;e<exp.length && exp[e].twoTheta<=calc[c].twoTheta+cutoff;e++) {
      const delta=exp[e].twoTheta-calc[c].twoTheta;
      pairs.push({e,c,weight:Math.exp(-delta*delta/(2*MATCH_CONFIG.sigma**2)),intensityDelta:Math.abs(exp[e].intensity-calc[c].intensity)});
    }
  }
  pairs.sort((a,b)=>b.weight-a.weight||a.intensityDelta-b.intensityDelta||a.e-b.e||a.c-b.c);
  const usedExp=new Set<number>(), usedCalc=new Set<number>();
  let weighted=0,matchedExp=0,matchedCalc=0,dot=0,ee=0,cc=0;
  for(const pair of pairs) {
    if(usedExp.has(pair.e)||usedCalc.has(pair.c)) continue;
    usedExp.add(pair.e);usedCalc.add(pair.c);
    const e=exp[pair.e].intensity,c=calc[pair.c].intensity;
    weighted+=pair.weight*e;matchedExp+=e;matchedCalc+=c;dot+=e*c;ee+=e*e;cc+=c*c;
  }
  const position=matchedExp ? weighted/matchedExp : 0;
  const experimentalCoverage=sum(exp) ? matchedExp/sum(exp) : 0;
  const calculatedCoverage=sum(calc) ? matchedCalc/sum(calc) : 0;
  const intensity=ee&&cc ? dot/Math.sqrt(ee*cc) : 0;
  const score=clamp(MATCH_CONFIG.positionWeight*position+MATCH_CONFIG.experimentalWeight*experimentalCoverage+MATCH_CONFIG.calculatedWeight*calculatedCoverage+MATCH_CONFIG.intensityWeight*intensity);
  return {score,position,experimentalCoverage,calculatedCoverage,intensity,assigned:usedExp.size};
}
/** Linear interpolation onto the existing calculated profile grid; no all-pairs datapoint comparison. */
export function profileSimilarity(exp: ProcessedExperimental, profile: PxrdProfilePoint[]): number {
  let j=0,dot=0,ee=0,cc=0;
  for(const point of profile) {
    if(point.twoTheta<exp.min||point.twoTheta>exp.max) continue;
    while(j+1<exp.points.length && exp.points[j+1].twoTheta<point.twoTheta) j++;
    const a=exp.points[j],b=exp.points[j+1];
    if(!a||!b) continue;
    const fraction=(point.twoTheta-a.twoTheta)/(b.twoTheta-a.twoTheta);
    const e=Math.max(0,a.intensity+(b.intensity-a.intensity)*fraction),c=point.intensity;
    dot+=e*c;ee+=e*e;cc+=c*c;
  }
  return ee&&cc ? clamp(dot/Math.sqrt(ee*cc)) : 0;
}
const combine = (peak:number,profile:number) => clamp(MATCH_CONFIG.peakWeight*peak+MATCH_CONFIG.profileWeight*profile);
const compare = (a:MatchResult,b:MatchResult) => b.match-a.match||b.raw-a.raw||a.id-b.id;
export function rankCandidates(candidates: MatchCandidate[], exp: ProcessedExperimental, fwhm: number,
  limits: {profileTopN:number;optimizeTopN:number}={profileTopN:MATCH_CONFIG.profileTopN,optimizeTopN:MATCH_CONFIG.optimizeTopN}) {
  const eligible=candidates.filter(candidate=>!candidate.ineligible);
  const stats:MatchStats={candidates:eligible.length,profiles:0,optimizations:0,trials:0};
  const byId=new Map(candidates.map(c=>[c.entry.id,c]));
  const results:MatchResult[]=eligible.map(candidate=>{
    const rawComponents=scorePeaks(exp.peaks,candidate.peaks,exp.min,exp.max);
    return {id:candidate.entry.id,rank:0,raw:rawComponents.score,match:rawComponents.score,scalePercent:0,offset:0,
      rawComponents,components:rawComponents,stage2:false,optimized:false,error:candidate.error ?? (!candidate.peaks.length ? 'No calculated reflections available.' : undefined)};
  }).sort(compare);
  const screened=[...results];
  for(const result of screened.slice(0,Math.max(0,limits.profileTopN))) {
    const candidate=byId.get(result.id)!;
    result.rawProfile=profileSimilarity(exp,createPxrdProfile(candidate.peaks,fwhm,.02,false));stats.profiles++;
    result.profile=result.rawProfile;result.stage2=true;
    result.match=result.raw=combine(result.rawComponents.score,result.rawProfile);
  }
  for(const result of screened.slice(0,Math.min(limits.profileTopN,limits.optimizeTopN))) {
    const {entry,peaks}=byId.get(result.id)!;
    if(!peaks.length) continue;
    stats.optimizations++;
    const original=resetQuickMatch(entry);
    let best={scale:0,offset:0,components:result.rawComponents};
    const search=(cellMin:number,cellMax:number,cellStep:number,offsetMin:number,offsetMax:number,offsetStep:number)=>{
      for(let s=cellMin;s<=cellMax+1e-8;s+=cellStep) {
        const scale=Number(s.toFixed(6));
        if(Math.abs(scale)>MATCH_CONFIG.maxCell+1e-8) continue;
        const lattice=adjustedPeaks(entry,peaks,{...original,scalePercent:scale});
        for(let o=offsetMin;o<=offsetMax+1e-8;o+=offsetStep) {
          const offset=Number(o.toFixed(6));
          if(Math.abs(offset)>MATCH_CONFIG.maxOffset+1e-8) continue;
          const components=scorePeaks(exp.peaks,lattice.map(p=>({twoTheta:p.twoTheta+offset,intensity:p.intensity})),exp.min,exp.max);stats.trials++;
          const effort=Math.abs(scale)/MATCH_CONFIG.maxCell+Math.abs(offset)/MATCH_CONFIG.maxOffset;
          const bestEffort=Math.abs(best.scale)/MATCH_CONFIG.maxCell+Math.abs(best.offset)/MATCH_CONFIG.maxOffset;
          if(components.score>best.components.score+1e-12 || (Math.abs(components.score-best.components.score)<=1e-12 && effort<bestEffort)) best={scale,offset,components};
        }
      }
    };
    search(-MATCH_CONFIG.maxCell,MATCH_CONFIG.maxCell,MATCH_CONFIG.coarseCell,-MATCH_CONFIG.maxOffset,MATCH_CONFIG.maxOffset,MATCH_CONFIG.coarseOffset);
    const center={...best};
    search(center.scale-MATCH_CONFIG.coarseCell,center.scale+MATCH_CONFIG.coarseCell,MATCH_CONFIG.fineCell,
      center.offset-MATCH_CONFIG.coarseOffset,center.offset+MATCH_CONFIG.coarseOffset,MATCH_CONFIG.fineOffset);
    const profile=profileSimilarity(exp,quickMatchPattern(entry,peaks,{...original,scalePercent:best.scale,offset:best.offset},fwhm,false).profile);stats.profiles++;
    const final=combine(best.components.score,profile);
    result.optimized=true;
    // Retain the original solution if the peak optimum worsens whole-pattern agreement.
    if(final>result.raw+1e-12) Object.assign(result,{match:final,scalePercent:best.scale,offset:best.offset,components:best.components,profile});
  }
  results.sort(compare).forEach((result,i)=>result.rank=i+1);
  const empty:PeakScore={score:0,position:0,experimentalCoverage:0,calculatedCoverage:0,intensity:0,assigned:0};
  results.push(...candidates.filter(candidate=>candidate.ineligible).map(candidate=>({id:candidate.entry.id,rank:0,raw:0,match:0,
    scalePercent:0,offset:0,components:empty,rawComponents:empty,stage2:false,optimized:false,ineligible:true,error:candidate.error})));
  return {results,stats};
}
export function matchSessionKey(rows: EntryRow[], total: number, experiments: unknown, wavelength:number, fwhm:number, revision=0): string {
  return JSON.stringify([rows,total,experiments,wavelength,fwhm,revision]);
}
export function matchTooltip(result: MatchResult): string {
  if(result.ineligible) return 'N/A — PXRD simulation unavailable: incomplete crystal structure';
  const p=(n:number)=>(n*100).toFixed(1)+'%';
  return `Pattern similarity, not proof of phase identity. Raw ${p(result.raw)}; Match ${p(result.match)}.\nPosition ${p(result.components.position)}; experimental coverage ${p(result.components.experimentalCoverage)}; calculated coverage ${p(result.components.calculatedCoverage)}; intensity ${p(result.components.intensity)}.\n${result.stage2 ? 'Profile '+p(result.profile ?? 0) : 'Peak screening only'}; ${result.optimized ? 'Quick Match searched' : 'Not optimized'}. Δcell ${result.scalePercent.toFixed(2)}%; Δ2θ ${result.offset.toFixed(2)}°. ${result.error ?? ''}`;
}
