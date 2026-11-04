import { describe,expect,it,vi } from 'vitest';
import { mkdtemp,readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadRefinementPhases,parsePreparationFailure,startupFailure,RefinementPreparationError } from './refinementPreparation';
describe('refinement preparation errors',()=>{
 it('prepares every phase in selected order with unchanged canonical text and settings ownership',async()=>{
  const folder=await mkdtemp(join(tmpdir(),'cif-phase-ok-'));
  const source={text:'data_clean\n',warnings:[],formula:'NaCl'};const snapshot=JSON.stringify(source);
  const get=vi.fn(async()=>source);const phases=await loadRefinementPhases([7,12],get,folder);
  expect(get.mock.calls).toHaveLength(2);expect(phases.map(p=>p.entryId)).toEqual([7,12]);expect(phases.map(p=>p.text)).toEqual([source.text,source.text]);expect(JSON.stringify(source)).toBe(snapshot);
 });
 it('blocks startup with a phase-specific error and retains a diagnostic log if any source is invalid',async()=>{
  const folder=await mkdtemp(join(tmpdir(),'cif-phase-bad-'));
  const get=vi.fn(async(id:number)=>{if(id===12)throw Error('Missing fractional coordinate x at atom Fe2.');return {text:'data_clean\n',warnings:[]};});
  const error=await loadRefinementPhases([7,12,19],get,folder).catch(e=>e);
  expect(error).toBeInstanceOf(RefinementPreparationError);expect(get).toHaveBeenCalledTimes(3);
  expect(startupFailure(error)).toMatchObject({phase:2,entryId:12,message:expect.stringContaining('Unable to prepare Phase 2')});
  expect(error.failure.details).toContain('phase-2.cif');expect(await readFile(join(folder,'cif-preflight.log'),'utf8')).toContain('Fe2');
 });
 it('parses structured Gemmi errors without showing tracebacks in the primary message',()=>{
  const failure={message:'Unable to prepare Phase 2 for refinement.',details:'ValueError: phase-2.cif:89:40: parse error',phase:2,line:89,column:40,path:'phase-2.cif'};
  expect(parsePreparationFailure('CIF_PREPARATION_ERROR '+JSON.stringify(failure))).toEqual(failure);
  expect(parsePreparationFailure('other engine output')).toBeUndefined();expect(parsePreparationFailure('CIF_PREPARATION_ERROR {bad')).toBeUndefined();
  const normalized=startupFailure(new Error('Traceback: technical engine error'));
  expect(normalized.message).not.toContain('Traceback');expect(normalized.details).toContain('Traceback');
 });
 it('recognizes dispersion failures without putting raw engine details into the primary message',()=>{
  const failure={kind:'dispersion',message:'Rietveld requires special treatment of Eu.',details:'Forbidden atomic-table interval; full retained diagnostics',issues:[{phase:1,element:'Eu',energyKeV:8.0478,wavelength:1.5406}]};
  expect(parsePreparationFailure('DISPERSION_PREFLIGHT_ERROR '+JSON.stringify(failure))).toEqual(failure);
  expect(parsePreparationFailure('DISPERSION_PREFLIGHT_ERROR {bad')).toBeUndefined();
 });
});
