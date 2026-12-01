import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RefinementSource } from './refinementSource';
import type { RefinementPreparationFailure } from '../shared/refinementPreparation';

export class RefinementPreparationError extends Error {
  constructor(public failure:RefinementPreparationFailure) {super(failure.message);}
}
export async function loadRefinementPhases(ids:number[],getCif:(id:number)=>Promise<RefinementSource>,folder:string):Promise<RefinementSource[]> {
  const sources:RefinementSource[]=[],failures:RefinementPreparationFailure[]=[];
  for(let i=0;i<ids.length;i++) {
    try {sources.push({...await getCif(ids[i]),entryId:ids[i]});}
    catch(error) {
      const reason=error instanceof Error?error.message:String(error);
      failures.push({phase:i+1,entryId:ids[i],path:join(folder,`phase-${i+1}.cif`),
        message:`Unable to prepare Phase ${i+1} for refinement. ${reason}`,details:reason});
    }
  }
  if(failures.length) {
    const log=join(folder,'cif-preflight.log');
    await writeFile(log,failures.map(f=>JSON.stringify(f)).join('\n')+'\n','utf8');
    throw new RefinementPreparationError({...failures[0],details:failures.map(f=>`Phase ${f.phase} (entry ${f.entryId})\nCIF: ${f.path}\n${f.details}`).join('\n\n')+`\nDiagnostic log: ${log}`});
  }
  return sources;
}
export function parsePreparationFailure(line:string):RefinementPreparationFailure|undefined {
  const prefix=['CIF_PREPARATION_ERROR ','DISPERSION_PREFLIGHT_ERROR ','RIETX_RECOVERY_ERROR ','RIETX_ARCHIVE_ERROR '].find(prefix=>line.startsWith(prefix));
  if(!prefix) return;
  try {
    const data=JSON.parse(line.slice(prefix.length));
    if(typeof data.message==='string' && typeof data.details==='string') return data;
  } catch { /* Other engine output is handled by normal startup diagnostics. */ }
}
export function startupFailure(error:unknown):RefinementPreparationFailure {
  return error instanceof RefinementPreparationError ? error.failure : {
    message:'Unable to open refinement. View technical details for more information.',details:error instanceof Error?error.message:String(error)};
}
