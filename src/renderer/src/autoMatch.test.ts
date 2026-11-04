import { describe, expect, it } from 'vitest';
import type { AtomSiteRow, EntryRow } from '../../shared/types';
import { createPxrdProfile, type PxrdPeak } from './pxrd';
import { quickMatchPattern, resetQuickMatch } from './quickMatch';
import { MATCH_CONFIG, matchSessionKey, prepareExperimental, profileSimilarity, rankCandidates, scorePeaks } from './autoMatch';
import { ReflectionCache } from './reflectionCache';
const entry={id:1,sg_number:221,space_group:'P m -3 m',cell_a:.4,cell_b:.4,cell_c:.4,cell_a_angstrom:4,cell_b_angstrom:4,cell_c_angstrom:4,cell_angle_alpha:90,cell_angle_beta:90,cell_angle_gamma:90} as EntryRow;
const peaks:PxrdPeak[]=[15,25,40,55,68].map((twoTheta,i)=>({twoTheta,intensity:[100,80,60,45,30][i],hkl:`${i+1} 0 0`}));
const move=(offset:number)=>peaks.map(p=>({...p,twoTheta:p.twoTheta+offset}));
const processed=()=>prepareExperimental(createPxrdProfile(peaks,.12));
const stage1={profileTopN:0,optimizeTopN:0};
const candidate=(id:number,p=peaks)=>({entry:{...entry,id},peaks:p});
describe('fast peak screening',()=>{
  it('gives the exact pattern full component scores',()=>{
    const score=scorePeaks(peaks,peaks);expect(score.score).toBeCloseTo(1,12);
    expect(score.assigned).toBe(5);expect(score.position).toBe(1);expect(score.experimentalCoverage).toBe(1);expect(score.calculatedCoverage).toBe(1);
  });
  it('scores small positional deviations slightly lower',()=>{expect(scorePeaks(peaks,move(.04)).score).toBeLessThan(1);expect(scorePeaks(peaks,move(.04)).score).toBeGreaterThan(.95);});
  it('scores badly shifted peaks substantially lower',()=>{expect(scorePeaks(peaks,move(1)).score).toBe(0);});
  it('broad coverage beats strongest-two-only and wrong-position candidates: A > B > C',()=>{
    const result=rankCandidates([candidate(3,move(1)),candidate(2,peaks.slice(0,2)),candidate(1)],processed(),.12,stage1);
    expect(result.results.map(r=>r.id)).toEqual([1,2,3]);
    expect(result.results[0].match).toBeGreaterThan(result.results[1].match);
    expect(result.results[1].match).toBeGreaterThan(result.results[2].match);
  });
  it('penalizes strong unmatched calculated peaks',()=>{
    const result=scorePeaks(peaks,[...peaks,{twoTheta:32,intensity:100}]);expect(result.score).toBeLessThan(1);expect(result.calculatedCoverage).toBeLessThan(1);
  });
  it('penalizes strong unmatched experimental peaks',()=>{
    const result=scorePeaks([...peaks,{twoTheta:32,intensity:100}],peaks);expect(result.score).toBeLessThan(1);expect(result.experimentalCoverage).toBeLessThan(1);
  });
  it('weights position mismatch more than relative intensity differences',()=>{
    const altered=peaks.map((p,i)=>({...p,intensity:i===0?30:100}));
    expect(scorePeaks(peaks,altered).score).toBeGreaterThan(scorePeaks(peaks,move(.2)).score);
  });
  it('consumes one experimental peak at most once',()=>{
    const result=scorePeaks([{twoTheta:20,intensity:1}],[{twoTheta:19.99,intensity:1},{twoTheta:20.02,intensity:1}]);
    expect(result.assigned).toBe(1);expect(result.calculatedCoverage).toBe(.5);
  });
  it('consumes one calculated peak at most once',()=>{
    const result=scorePeaks([{twoTheta:19.99,intensity:1},{twoTheta:20.02,intensity:1}],[{twoTheta:20,intensity:1}]);
    expect(result.assigned).toBe(1);expect(result.experimentalCoverage).toBe(.5);
  });
  it('normalizes independently and ignores peaks outside common range',()=>{
    expect(scorePeaks(peaks,peaks.map(p=>({...p,intensity:p.intensity*700}))).score).toBeCloseTo(1);
    expect(scorePeaks(peaks,[...peaks,{twoTheta:81,intensity:1e6}])).toEqual(scorePeaks(peaks,peaks));
    expect(scorePeaks(peaks,peaks,24,56).assigned).toBe(3);
  });
  it('is bounded with empty/zero patterns',()=>{expect(scorePeaks([],peaks).score).toBe(0);expect(scorePeaks(peaks,[]).score).toBe(0);expect(scorePeaks([{twoTheta:20,intensity:0}],[]).score).toBe(0);});
  it('weights stronger experimental peaks more heavily in position agreement',()=>{
    const x=[{twoTheta:20,intensity:100},{twoTheta:40,intensity:10}];
    expect(scorePeaks(x,[{twoTheta:20,intensity:100},{twoTheta:40.2,intensity:10}]).position).toBeGreaterThan(scorePeaks(x,[{twoTheta:20.2,intensity:100},{twoTheta:40,intensity:10}]).position);
  });
});
describe('experimental preprocessing',()=>{
  it('detects local maxima once with deterministic peak spacing',()=>{
    const exp=processed();expect(exp.peaks).toHaveLength(5);
    exp.peaks.forEach((p,i)=>{expect(p.twoTheta).toBeCloseTo(peaks[i].twoTheta,2);expect(p.intensity).toBeGreaterThan(0);});
  });
  it('rejects tiny noise peaks and flat backgrounds',()=>{
    const profile=createPxrdProfile([...peaks,{twoTheta:32,intensity:.1,hkl:'1 2 3'}],.12);
    expect(prepareExperimental(profile).peaks).toHaveLength(5);
    expect(()=>prepareExperimental([{twoTheta:5,intensity:7},{twoTheta:10,intensity:7},{twoTheta:20,intensity:7}])).toThrow('No significant');
  });
  it('removes background without changing displayed experimental data',()=>{
    const profile=createPxrdProfile(peaks,.12).map(p=>({...p,intensity:p.intensity+50})),before=JSON.stringify(profile);
    const corrected=prepareExperimental(profile);
    expect(profileSimilarity(corrected,createPxrdProfile(peaks,.12))).toBeGreaterThan(.99);
    expect(JSON.stringify(profile)).toBe(before);
  });
  it('suppresses neighboring noise maxima with minimum spacing',()=>{
    const noisy=createPxrdProfile([{twoTheta:20,intensity:100,hkl:'1 0 0'},{twoTheta:20.08,intensity:30,hkl:'2 0 0'}],.03,.01);
    expect(prepareExperimental(noisy).peaks).toHaveLength(1);
  });
});
describe('staged ranking and conservative Quick Match',()=>{
  it('ranks exact pattern highest and breaks ties deterministically by ID',()=>{
    const list=[candidate(3,move(.05)),candidate(2),candidate(1)];
    const first=rankCandidates(list,processed(),.12,stage1).results;
    const second=rankCandidates([...list].reverse(),processed(),.12,stage1).results;
    expect(first.map(r=>r.id)).toEqual([1,2,3]);expect(first).toEqual(second);
  });
  it('retains Raw from original CIF parameters while improving adjusted Match',()=>{
    const target=prepareExperimental(quickMatchPattern(entry,peaks,{...resetQuickMatch(entry),scalePercent:.8,offset:.1},.12).profile);
    const baseline=rankCandidates([candidate(1)],target,.12,{profileTopN:10,optimizeTopN:0}).results[0];
    const best=rankCandidates([candidate(1)],target,.12).results[0];
    expect(best.raw).toBe(baseline.raw);expect(best.match).toBeGreaterThan(best.raw+.1);
    expect(best.scalePercent).toBeCloseTo(.8,1);expect(best.offset).toBeCloseTo(.1,1);
  });
  it('does not mutate the original structure, reflections or refinement source',()=>{
    const list=[candidate(1)],snapshot=JSON.stringify(list);
    rankCandidates(list,processed(),.12);expect(JSON.stringify(list)).toBe(snapshot);
    expect(resetQuickMatch(entry).cell.a).toBe(4);
  });
  it('never corrects excessive mismatch beyond allowed bounds',()=>{
    const target=prepareExperimental(createPxrdProfile(move(5),.12));
    const best=rankCandidates([candidate(1)],target,.12).results[0];
    expect(Math.abs(best.scalePercent)).toBeLessThanOrEqual(2);expect(Math.abs(best.offset)).toBeLessThanOrEqual(.30);
    expect(best.match).toBeLessThan(.3);
  });
  it('retains independent scores and adjustments for different phases',()=>{
    const result=rankCandidates([candidate(1),candidate(2,move(.15))],processed(),.12).results;
    expect(result[0].raw).toBeGreaterThan(result[1].raw);
    expect(result.find(r=>r.id===1)!.offset).toBe(0);
    expect(result.find(r=>r.id===2)!.offset).toBeLessThan(0);
  });
  it('uses Raw as secondary sort key for final-score ties',()=>{
    const results=rankCandidates([candidate(2,move(.1)),candidate(1)],processed(),.12).results;
    expect(results[0].id).toBe(1);expect(results[0].raw).toBeGreaterThan(results[1].raw);
  });
  it('limits full-profile scoring and optimization to configured top-N',()=>{
    const {stats,results}=rankCandidates(Array.from({length:20},(_,i)=>candidate(i+1,move(i*.005))),processed(),.12,{profileTopN:3,optimizeTopN:2});
    expect(results.filter(r=>r.stage2)).toHaveLength(3);expect(results.filter(r=>r.optimized)).toHaveLength(2);
    expect(stats.profiles).toBe(5);expect(stats.optimizations).toBe(2);
    results.filter(r=>!r.optimized).forEach(r=>expect(r.match).toBe(r.raw));
  });
  it('records unavailable candidates rather than silently dropping rows',()=>{
    const {results}=rankCandidates([{entry,peaks:[],error:'Missing source CIF'}],processed(),.12);
    expect(results[0]).toMatchObject({match:0,raw:0,error:'Missing source CIF'});
  });
  it('screens a realistic 300 candidates without scaling detailed work with candidate count',()=>{
    const start=performance.now();
    const realistic:PxrdPeak[]=Array.from({length:60},(_,i)=>({twoTheta:6+i*1.15,intensity:20+(i*37)%80,hkl:`${i+1} 0 0`}));
    const list=Array.from({length:300},(_,i)=>candidate(i+1,realistic.map(p=>({...p,twoTheta:p.twoTheta+(i%50)*.008}))));
    const experimental=prepareExperimental(createPxrdProfile(realistic,.12));
    const {stats,results}=rankCandidates(list,experimental,.12);
    expect(results).toHaveLength(300);expect(stats.profiles).toBe(MATCH_CONFIG.profileTopN+MATCH_CONFIG.optimizeTopN);
    expect(stats.optimizations).toBe(MATCH_CONFIG.optimizeTopN);expect(stats.trials).toBeLessThan(2500);
    expect(performance.now()-start).toBeLessThan(8000);
    console.info('Auto Match benchmark:',{...stats,ms:Math.round(performance.now()-start)});
  });
});
describe('session validity and shared reflection cache',()=>{
  it('invalidates scores when experimental data changes, even with same dataset ID',()=>{
    const key=matchSessionKey([entry],1,{id:'one',points:peaks},1.54,.1);
    expect(matchSessionKey([entry],1,{id:'one',points:move(.1)},1.54,.1)).not.toBe(key);
    expect(matchSessionKey([entry],1,{id:'one',points:peaks},1.54,.1)).toBe(key);
  });
  it('invalidates wavelength, generation settings, result set and search session changes',()=>{
    const base=matchSessionKey([entry],1,peaks,1.54,.1,1);
    for(const key of [matchSessionKey([entry],1,peaks,1.55,.1,1),matchSessionKey([entry],1,peaks,1.54,.2,1),matchSessionKey([],0,peaks,1.54,.1,1),matchSessionKey([entry],1,peaks,1.54,.1,2)]) expect(key).not.toBe(base);
  });
  it('shares cached calculated reflections and invalidates source/wavelength changes',()=>{
    const input={atomSites:[{type_symbol:'Na',fract_x:0,fract_y:0,fract_z:0,occupancy:1,b_iso_or_equiv:0,u_iso_or_equiv:0} as AtomSiteRow],symmetryOperations:[]};
    const cache=new ReflectionCache(),first=cache.get(entry,input,1.54);
    expect(cache.get(entry,input,1.54)).toBe(first);
    expect(cache.peek(entry,1.54)!.peaks).toBe(first);
    expect(cache.peek(entry,1.55)).toBeUndefined();
    expect(cache.peek({...entry,cell_a_angstrom:4.1},1.54)).toBeUndefined();
    const next=cache.get(entry,{...input,atomSites:[]},1.54);expect(next).toEqual([]);
    cache.clear();expect(cache.peek(entry,1.54)).toBeUndefined();
  });
});
