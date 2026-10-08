const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {execFileSync} = require('node:child_process');
const vm = require('node:vm');
const {DOMParser} = require('@xmldom/xmldom');
vm.runInThisContext(readFileSync(join(__dirname,'converter.js'),'utf8'));
const api = globalThis.PxrdConverter;
const python=join(__dirname,'runtime/python/python.exe');
function engine(...args){return JSON.parse(execFileSync(python,[join(__dirname,'bridge.py'),...args],{encoding:'utf8',windowsHide:true,maxBuffer:64*1024*1024}));}
const formats=engine('--formats');
assert.ok(formats.formats.some(f=>f.name==='xrdml'));
assert.equal(formats.formats.length,26);
for(const [file,format] of [['empyrean.xrdml','xrdml'],['BT86_.UXD','uxd'],['Cu3Au-1.raw','bruker_raw'],['1517474.cif','pdcif'],['xy_text.txt','text'],['with_sigma.txt','text']]){
  const result=engine(join(__dirname,'fixtures',file),format);
  assert.ok(result.scans.length);
  for(const scan of result.scans){assert.ok(scan.columns.length>=2);assert.ok(scan.columns[0].values.length>=2);}
  console.log(`${file}: ${result.scans.length} scans, ${result.scans[0].columns.length} columns`);
}
const result=engine(join(__dirname,'fixtures/empyrean.xrdml'));
const scan=api.selectColumns(result.scans[0],0,1);
assert.equal(scan.points.length,196);
assert.equal(scan.points[0].twoTheta,30.05);
assert.ok(Math.abs(scan.points.at(-1).twoTheta-41.75)<1e-10);
const reference=api.parseXrdml(readFileSync(join(__dirname,'fixtures/empyrean.xrdml'),'utf8'),DOMParser)[0];
scan.points.forEach((point,i)=>{assert.ok(Math.abs(point.twoTheta-reference.points[i].twoTheta)<1e-10);assert.equal(point.intensity,reference.points[i].intensity);});
// Use the application's actual importer to verify the resulting two-column text.
const ts=require('typescript');
const importer=ts.transpileModule(readFileSync(join(__dirname,'../../src/renderer/src/experimentalPxrd.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const context={exports:{}};vm.runInNewContext(importer,context);
assert.equal(context.exports.parseExperimentalPxrd(api.toXY(scan)).length,196);
assert.ok(api.toXY(scan).trim().split('\n').every(row=>row.split('\t').length===2));
assert.throws(()=>api.selectColumns(result.scans[0],0,0),/different/);
assert.throws(()=>api.selectColumns({columns:[{values:[1,1]},{values:[2,3]}]},0,1),/Duplicate/);
assert.throws(()=>api.selectColumns({columns:[{values:[200,201]},{values:[2,3]}]},0,1),/0–180/);
assert.throws(()=>api.parseXrdml('<!DOCTYPE bad><xrdMeasurements/>',DOMParser),/document types/);
assert.throws(()=>api.parseXrdml('<other/>',DOMParser),/not an XRDML/);
console.log('PASS: xylib readers, XRDML angle/intensity fidelity, strict two-column export and existing importer compatibility.');
