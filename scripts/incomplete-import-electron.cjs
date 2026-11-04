const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {app}=require('electron'),Database=require('better-sqlite3'),ts=require('typescript');
require.extensions['.ts']=(m,p)=>m._compile(ts.transpileModule(fs.readFileSync(p,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,p);
const root=path.dirname(__dirname),req=p=>require(path.join(root,p));
app.whenReady().then(()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'incomplete-cif-db-')),folder=path.join(dir,'cifs'),userData=path.join(dir,'user');
 fs.mkdirSync(folder);fs.mkdirSync(userData);fs.mkdirSync(path.join(folder,'nested'));
 const files=['540010.cif','mar1540_0m.cif','aki001_Sr3As2S8.cif'];
 for(const name of files)fs.copyFileSync(path.join(root,'src/parser/import-fixtures',name),path.join(folder,name));
 fs.copyFileSync(path.join(folder,files[2]),path.join(folder,'nested',files[2]));
 const before=files.map(name=>fs.readFileSync(path.join(folder,name)));
 const dbmod=req('src/main/db.ts'),db=dbmod.initDb(userData),ingest=req('src/main/ingest.ts').importCifFolder;
 try {
  const first=ingest(folder,dbmod.createEntryWriter(db));
  assert.deepEqual({scanned:first.total,imported:first.importedCount,unchanged:first.skippedCount,failures:first.failures.length,incomplete:first.details.incompleteRecords,metadata:first.details.skippedMetadataBlocks,recovered:first.details.recoveredFiles},
   {scanned:4,imported:4,unchanged:0,failures:0,incomplete:1,metadata:3,recovered:2});
  const rows=dbmod.getAllEntries();assert.equal(rows.length,4);
  const incomplete=rows.find(r=>r.source_filename==='540010.cif');assert.ok(incomplete);assert.equal(incomplete.sg_number,null);assert.equal(incomplete.cell_a_angstrom,11.218);
  assert.equal(dbmod.searchEntriesPage({filter:{slot1:['Ag'],slot2:['Sb'],mode:'AND'},offset:0,limit:100},db).total,1);
  const aliases=rows.filter(r=>r.formula==='As2S8Sr3');assert.equal(aliases.length,2);assert.notEqual(aliases[0].id,aliases[1].id);
  const sources=aliases.map(r=>dbmod.getCifExportSource(r.id));assert.notEqual(sources[0].source_path,sources[1].source_path);assert.equal(sources[0].data_block_index,1);
  const previous=rows.map(r=>({id:r.id,source_filename:r.source_filename}));
  assert.equal(ingest(folder,dbmod.createEntryWriter(db)).skippedCount,4);
  // Reimport without recreating the DB and retain existing IDs, even after source mtimes change.
  for(const name of files)fs.utimesSync(path.join(folder,name),new Date(),new Date(Date.now()+5000));
  const third=ingest(folder,dbmod.createEntryWriter(db));assert.equal(third.importedCount,3);assert.equal(third.skippedCount,1);
  assert.deepEqual(dbmod.getAllEntries().map(r=>({id:r.id,source_filename:r.source_filename})),previous);
  files.forEach((name,i)=>assert.deepEqual(fs.readFileSync(path.join(folder,name)),before[i]));
  const eligibility=req('src/shared/structureEligibility.ts').isPxrdEligible,simulate=req('src/renderer/src/pxrd.ts').simulatePxrd;
  for(const row of dbmod.getAllEntries()){
   const atoms=dbmod.getAtomSites(row.id),operations=dbmod.getSymmetryOperations(row.id),eligible=eligibility(row,{atomSites:atoms,symmetryOperations:operations});
   assert.equal(eligible,row.id!==incomplete.id);
   const peaks=simulate(row,atoms,operations);assert.equal(peaks.length>0,eligible);
  }
  console.log('PASS Electron SQLite: 4 files / 4 records; 3 metadata blocks skipped; 2 recovered; 1 incomplete searchable; duplicate paths independent; reimport IDs/source bytes preserved; PXRD eligibility enforced.');
 } finally {db.close();fs.rmSync(dir,{recursive:true,force:true});}
 app.quit();
}).catch(e=>{console.error(e);app.exit(1);});
