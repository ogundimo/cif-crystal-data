import { readdirSync, statSync, readFileSync } from 'node:fs';
import { join, extname, basename } from 'node:path';
import { parseCifForImport, splitCifDataBlocks } from '../parser/cifParser';
import {
  createEntryWriter,
  type EntryWriteItem,
  type EntryWriter,
  type FileFingerprint
} from './db';
import type { ImportFailure, ImportProgress, ImportResult } from '../shared/types';

import { isParsedPxrdEligible } from '../shared/structureEligibility';

const IMPORT_BATCH_SIZE = 250;

function blockSourceFilename(filename: string, blockName: string, index: number, total: number): string {
  if (total === 1) return filename;
  const safeName = blockName.replace(/[^A-Za-z0-9_.-]+/g, '_') || `block-${index + 1}`;
  return `${filename}#${index + 1}-${safeName}`;
}

function walkCifFiles(root: string): FileFingerprint[] {
  const results: FileFingerprint[] = [];
  const stack: string[] = [root];
  while (stack.length) {
    const dir = stack.pop() as string;
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of entries) {
      const full = join(dir, name);
      let stat;
      try {
        stat = statSync(full);
      } catch {
        continue;
      }
      if (stat.isDirectory()) {
        stack.push(full);
      } else if (extname(name).toLowerCase() === '.cif') {
        results.push({ path: full, mtimeMs: stat.mtimeMs, size: stat.size });
      }
    }
  }
  return results;
}

export function importCifFolder(
  rootDir: string,
  writer: EntryWriter = createEntryWriter(),
  onProgress?: (progress: ImportProgress) => void
): ImportResult {
  const files = walkCifFiles(rootDir);
  const failures: ImportFailure[] = [];
  let importedCount = 0, skippedCount = 0;
  const details = {importedEntries:0,incompleteRecords:0,skippedMetadataBlocks:0,metadataOnlyFiles:0,recoveredFiles:0,failedFiles:0,warnings:[] as ImportFailure[]};
  onProgress?.({processed:0,total:files.length,importedCount:0,skippedCount:0,failureCount:0});
  for (let offset=0; offset<files.length; offset+=IMPORT_BATCH_SIZE) {
    const batch=files.slice(offset,offset+IMPORT_BATCH_SIZE),pending:EntryWriteItem[]=[];
    const outcomes=new Map<string,{items:EntryWriteItem[];failed:boolean;recovered:boolean}>();
    for (const file of batch) {
      const filename=basename(file.path);
      if (writer.isUnchanged?.(file)) {skippedCount++;continue;}
      const outcome={items:[] as EntryWriteItem[],failed:false,recovered:false};
      outcomes.set(file.path,outcome);
      try {
        const blocks=splitCifDataBlocks(readFileSync(file.path,'utf-8'));
        blocks.forEach((block,index)=>{
          const preferred=blockSourceFilename(filename,block.name,index,blocks.length);
          const sourceFilename=writer.resolveSourceFilename?.(file.path,preferred,index) ?? preferred;
          try {
            const entry=parseCifForImport(block.text);
            if (!entry) {details.skippedMetadataBlocks++;return;}
            if (entry.recoveredMetadata?.length) {
              outcome.recovered=true;
              details.warnings.push(...entry.recoveredMetadata.map(reason=>({filename:sourceFilename,reason})));
            }
            outcome.items.push({sourceFilename,sourcePath:file.path,sourceMtimeMs:file.mtimeMs,sourceSize:file.size,dataBlockIndex:index,entry});
          } catch (error) {
            outcome.failed=true;
            failures.push({filename:sourceFilename,reason:error instanceof Error?error.message:String(error)});
          }
        });
        if(outcome.failed) outcome.items.forEach(item=>{item.recordFingerprint=false;});
        pending.push(...outcome.items);
      } catch(error) {
        outcome.failed=true;
        failures.push({filename,reason:error instanceof Error?error.message:String(error)});
      }
    }
    const writeFailures=pending.length ? writer.writeBatch(pending) : [];
    const failedItems=new Set(writeFailures.map(f=>f.item));
    for(const failure of writeFailures) {
      outcomes.get(failure.item.sourcePath!)!.failed=true;
      failures.push({filename:failure.item.sourceFilename,reason:failure.error instanceof Error?failure.error.message:String(failure.error)});
    }
    for(const [path,outcome] of outcomes) {
      const written=outcome.items.filter(item=>!failedItems.has(item));
      details.importedEntries+=written.length;
      details.incompleteRecords+=written.filter(item=>!isParsedPxrdEligible(item.entry)).length;
      if(outcome.recovered) details.recoveredFiles++;
      if(outcome.failed) details.failedFiles++;
      else {
        if(written.length) importedCount++;
        else details.metadataOnlyFiles++;
        writer.removeStaleSourceEntries?.(path,outcome.items.map(item=>item.sourceFilename));
      }
    }
    onProgress?.({processed:offset+batch.length,total:files.length,importedCount,skippedCount,failureCount:details.failedFiles});
  }
  const result:ImportResult={importedCount,skippedCount,failures,total:files.length};
  if(details.incompleteRecords || details.skippedMetadataBlocks || details.recoveredFiles || details.importedEntries!==importedCount || details.failedFiles!==failures.length) result.details=details;
  return result;
}
