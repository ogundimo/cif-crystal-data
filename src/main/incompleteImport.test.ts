import { describe, expect, it } from 'vitest';
import { readFileSync, mkdtempSync, mkdirSync, copyFileSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseCif, parseCifForImport, splitCifDataBlocks } from '../parser/cifParser';
import { isParsedPxrdEligible } from '../shared/structureEligibility';
import { importCifFolder } from './ingest';
import type { EntryWriteItem } from './db';
const fixtures=join(dirname(fileURLToPath(import.meta.url)),'../parser/import-fixtures');
const read=(name:string)=>readFileSync(join(fixtures,name),'utf8');
const synthetic=readFileSync(join(fixtures,'../__fixtures__/synthetic-test.cif'),'utf8');
const structure=(name:string)=>splitCifDataBlocks(read(name)).map(b=>parseCifForImport(b.text)).filter(e=>e!==null);

describe('robust CIF block import and incomplete records',()=>{
 it('indexes 540010 with its actual composition and known cell, without inventing symmetry or sites',()=>{
  const entry=structure('540010.cif')[0]!;
  expect(entry.elements).toEqual([{element:'Ag',count:1},{element:'S',count:2},{element:'Sb',count:1}]);
  // Retain the existing formula normalizer/order used throughout the database.
  expect(entry.formula).toBe('Ag1S2Sb1');
  expect([entry.cellAAngstrom,entry.cellBAngstrom,entry.cellCAngstrom]).toEqual([11.218,11.218,11.218]);
  expect(entry.sg_number).toBeNull();expect(entry.space_group).toBe('');expect(entry.atomSites).toEqual([]);
  expect(isParsedPxrdEligible(entry)).toBe(false);
 });
 it('imports mar structural content independently of its metadata-only block',()=>{
  const blocks=splitCifDataBlocks(read('mar1540_0m.cif'));
  expect(blocks).toHaveLength(2);expect(parseCifForImport(blocks[0].text)).toBeNull();
  expect(blocks[1].name).toBe('Sm3GaOSe5');expect(structure('mar1540_0m.cif')).toHaveLength(1);
  expect(isParsedPxrdEligible(structure('mar1540_0m.cif')[0]!)).toBe(true);
 });
 it('classifies by contents rather than the data block name',()=>{
  expect(parseCifForImport(synthetic.replace('data_synthetic_test','data_global'))).not.toBeNull();
  expect(parseCifForImport('data_structure\n_audit_creation_method test')).toBeNull();
  expect(()=>parseCifForImport('data_bad\n_unknown_tag broken')).toThrow('Missing chemical formula');
 });
 it('recovers only the recognized degree suffix and preserves every structural field',()=>{
  const original=read('aki001_Sr3As2S8.cif');
  expect(original).toContain('29.632°');
  const block=splitCifDataBlocks(original)[1];
  const repaired=parseCifForImport(block.text)!;
  expect(repaired.recoveredMetadata).toHaveLength(1);
  const normal=parseCif(block.text.replace('29.632°','29.632'));
  const {recoveredMetadata,...fields}=repaired;
  expect(fields).toEqual(normal);expect(normal.recoveredMetadata).toBeUndefined();
  expect(isParsedPxrdEligible(repaired)).toBe(true);
 });
 it('never repairs a cell length or unrecognized metadata value',()=>{
  expect(()=>parseCif(synthetic.replace(/(_cell_length_a\s+)5/,'$15°'))).toThrow('Invalid _cell_length_a');
  expect(()=>parseCif(synthetic+'\n_cell_measurement_theta_max impossible')).toThrow('Invalid numeric metadata');
 });
 it('does not fabricate absent cell lengths, angles, or space-group fields',()=>{
  const entry=parseCif("data_missing\n_chemical_formula_sum 'Na Cl'");
  expect([entry.cell_a,entry.cellAAngstrom,entry.cellAlpha,entry.cellVolume,entry.sg_number]).toEqual([null,null,null,null,null]);
  expect(isParsedPxrdEligible(entry)).toBe(false);
 });
 it('keeps a complete existing non-MPDS fixture eligible',()=>expect(isParsedPxrdEligible(parseCif(synthetic))).toBe(true));
 it('reports files separately from blocks, records, recoveries and incomplete structures',()=>{
  const written:EntryWriteItem[]=[],before=['540010.cif','mar1540_0m.cif','aki001_Sr3As2S8.cif'].map(read);
  const result=importCifFolder(fixtures,{writeBatch:items=>{written.push(...items);return [];}});
  expect(result).toMatchObject({total:3,importedCount:3,skippedCount:0,failures:[],details:{importedEntries:3,incompleteRecords:1,skippedMetadataBlocks:2,recoveredFiles:1,failedFiles:0}});
  expect(written.map(i=>i.dataBlockIndex).sort()).toEqual([0,1,1]);
  expect(['540010.cif','mar1540_0m.cif','aki001_Sr3As2S8.cif'].map(read)).toEqual(before);
 });
 it('retains good blocks and retries partially failed physical files',()=>{
  const dir=mkdtempSync(join(tmpdir(),'partial-cif-'));
  try {
   writeFileSync(join(dir,'mixed.cif'),synthetic+'\ndata_broken\n_cell_length_a 4');
   const written:EntryWriteItem[]=[];
   const result=importCifFolder(dir,{writeBatch:items=>{written.push(...items);return [];}});
   expect(result.importedCount).toBe(0);expect(result.details?.importedEntries).toBe(1);
   expect(result.details?.failedFiles).toBe(1);expect(written[0].recordFingerprint).toBe(false);
   expect(result.failures[0].reason).toBe('Missing chemical formula');
  } finally {rmSync(dir,{recursive:true,force:true});}
 });
 it('counts metadata-only files separately, with consistent file totals',()=>{
  const dir=mkdtempSync(join(tmpdir(),'metadata-cif-'));
  try {
   writeFileSync(join(dir,'meta.cif'),'data_any\n_audit_creation_method test');
   const result=importCifFolder(dir,{writeBatch:()=>[]});
   expect(result.details?.metadataOnlyFiles).toBe(1);expect(result.details?.skippedMetadataBlocks).toBe(1);
   expect(result.total).toBe(result.importedCount+result.skippedCount+result.details!.metadataOnlyFiles+result.details!.failedFiles);
  } finally {rmSync(dir,{recursive:true,force:true});}
 });
});
