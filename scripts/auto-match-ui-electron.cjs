const assert=require('node:assert/strict');
const {app,BrowserWindow}=require('electron');
const {mkdtempSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
app.setPath('userData',mkdtempSync(join(tmpdir(),'auto-match-ui-')));
app.commandLine.appendSwitch('disable-gpu');
async function run(){
 const window=new BrowserWindow({width:1200,height:800,show:false,webPreferences:{contextIsolation:true,backgroundThrottling:false}});
 const errors=[];window.webContents.on('console-message',d=>{if(d.level==='error') errors.push(d.message);});
 const js=s=>window.webContents.executeJavaScript(s).catch(e=>{throw Error(e.message+'; expression: '+s+'; renderer: '+errors.join('; '));});
 const wait=async s=>{const end=Date.now()+30000;while(Date.now()<end){if(await js(s))return;await new Promise(r=>setTimeout(r,50));}throw Error('Timed out: '+s+'; renderer errors: '+errors.join('; '));};
 const click=text=>js(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(text)}).click()`);
 const edit=(label,value)=>js(`(()=>{const e=document.querySelector('input[aria-label=${JSON.stringify(label)}]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(String(value))});e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
 const ranked=`document.querySelector('#results-band [role="status"]')?.textContent==='519 candidates ranked; 1 N/A'`;
 await window.loadURL(process.env.CIF_UI_TEST_URL+'?app-regression');
 await wait(`!!document.querySelector('#quick-search-space-group-number')`);
 await js(`(()=>{
  window.autoRequests=[];window.autoInputs=0;window.autoWorkers=0;
  const NativeWorker=window.Worker;
  window.Worker=class extends NativeWorker{constructor(url,options){super(url,options);if(String(url).includes('autoMatch.worker'))window.autoWorkers++;}};
  const base={id:1,source_filename:'1.cif',formula:'NaCl',cell_a:.4,cell_b:.4,cell_c:.4,cell_a_angstrom:4,cell_b_angstrom:4,cell_c_angstrom:4,cell_angle_alpha:90,cell_angle_beta:90,cell_angle_gamma:90,cell_volume:64,sg_number:1,space_group:'P1',reference:'Synthetic',level_struct_studies:'Complete structure determined',sample_type:'Powder',crystal_colour:'',publ_title:'',citation_doi:'',database_code_ccdc:'',database_code_csd:'',database_code_icsd:'',journal_language:'',formula_units_z:1,radiation_type:'X-rays',radiation_wavelength_angstrom:1.5406};
  window.autoRows=Array.from({length:520},(_,i)=>({...base,id:i+1,source_filename:(i+1)+'.cif',...(i===0?{cell_a_angstrom:4.7}:{}),...(i===519?{sg_number:null}: {})}));
  window.cifApi.searchPage=async req=>{window.autoRequests.push(req.offset);return {rows:window.autoRows.slice(req.offset,req.offset+req.limit),total:520};};
  const original=window.cifApi.getDiffractionInput;window.cifApi.getDiffractionInput=async id=>{window.autoInputs++;return original(id);};
  document.querySelector('button[aria-label^="Na, atomic number"]').click();
 })()`);
 await wait(`!document.querySelector('button[type="submit"]').disabled`);
 await js(`document.querySelector('button[type="submit"]').click()`);
 await wait(`!!document.querySelector('tr[data-entry-id="1"]')`);
 assert.equal(await js(`!!document.querySelector('button[title^="Compare all search candidates"], #results-band th[data-match]')`),false);
 await js(`(async()=>{
   const pxrd=await import('/src/pxrd.ts'),qm=await import('/src/quickMatch.ts');
   const input=await window.cifApi.getDiffractionInput(2),entry=window.autoRows[1];
   const peaks=pxrd.simulatePxrd(entry,input.atomSites,input.symmetryOperations,1.5406);
   window.autoExperimental=qm.quickMatchPattern(entry,peaks,{...qm.resetQuickMatch(entry),scalePercent:.6,offset:.1},.12).profile;
   window.cifApi.importExperimental=async()=>({id:'auto-exp',fileName:'synthetic.xy',points:window.autoExperimental});
 })()`);
 await js(`window.autoTicks=0;window.autoMaxGap=0;window.autoLast=performance.now();window.autoTimer=setInterval(()=>{const now=performance.now();window.autoMaxGap=Math.max(window.autoMaxGap,now-window.autoLast);window.autoLast=now;window.autoTicks++;},10);`);
 await click('Import Exp.');await wait(ranked);
 assert.ok(await js('Math.max(window.autoMaxGap,performance.now()-window.autoLast)')<500,'UI event loop must stay responsive while worker ranks');
 assert.ok((await js('window.autoRequests')).includes(500),'Auto Match must fetch the unseen search page');
 assert.equal(await js(`document.querySelector('#results-band table').getAttribute('aria-rowcount')`),'521');
 assert.deepEqual(await js(`Array.from(document.querySelectorAll('#results-band th')).slice(0,4).map(e=>e.textContent.trim())`),['Rank','Match','Raw','Formula']);
 const before=await js(`Array.from(document.querySelectorAll('#results-band tbody tr[data-entry-id]')).map(r=>({id:r.dataset.entryId,score:r.querySelector('td:nth-child(2)').textContent,raw:r.querySelector('td:nth-child(3)').textContent}))`);
 assert.ok(Number.parseFloat(before[0].score)>=Number.parseFloat(before[0].raw));
 assert.equal(before[0].id,'2');
 await wait(`document.querySelector('tr[data-entry-id="2"]').getAttribute('aria-selected')==='true' && !!document.querySelector('[data-role="pxrd-bragg-tick"]')`);
 const rankMetadata=await js(`document.querySelector('#results-band tbody tr[data-entry-id] td:nth-child(2) span').title`);
 assert.ok(rankMetadata.includes('experimental coverage')&&rankMetadata.includes('Δcell'),'interpretable components and adjustments in tooltip');
 await click('Edit Structure');
 await edit('Cell scale [%]',1.1);
 await click('Close');
 await js(`document.querySelectorAll('#results-band tbody tr[data-entry-id]')[1].click()`);
 await wait(`document.querySelectorAll('[data-testid="pxrd-pattern-row"]').length===2`);
 assert.equal(await js('window.autoWorkers'),1);
 assert.equal(await js(ranked),true,'selection must not re-rank');
 // Selecting another imported experimental dataset invalidates ranking.
 await js(`window.cifApi.importExperimental=async()=>({id:'second-exp',fileName:'second.xy',points:window.autoExperimental.map(p=>({...p,twoTheta:p.twoTheta+.08}))});void 0;`);
 await click('Import Exp.');await wait(`!!document.querySelector('[aria-label="Auto Match experimental pattern"]')`);
 await js(`(()=>{const e=document.querySelector('[aria-label="Auto Match experimental pattern"]');e.value='second-exp';e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
 await wait(`document.querySelector('#results-band [role="status"]')?.textContent==='Matching…'`);
 await wait(ranked);
 assert.equal(await js('window.autoWorkers'),2);
 await click('Edit Structure');
 assert.equal(await js(`document.querySelector('input[aria-label="Cell scale [%]"]').value`),'1.1');
 await click('Close');
 // Leave an older candidate-page request in flight while a new search ranks.
 await js(`window.cifApi.searchPage=async req=>req.offset
  ? await new Promise(resolve=>{window.releaseOldPage=()=>resolve({rows:[window.autoRows[2]],total:2});})
  : {rows:[window.autoRows[0]],total:2};void 0`);
 await js(`document.querySelector('[title="Edit search criteria"]').click()`);await js(`document.querySelector('button[type="submit"]').click()`);
 await wait(`!!window.releaseOldPage`);
 await js(`window.cifApi.searchPage=async()=>({rows:[window.autoRows[1]],total:1});void 0`);
 await js(`document.querySelector('[title="Edit search criteria"]').click()`);await js(`document.querySelector('button[type="submit"]').click()`);
 await wait(`document.querySelector('#results-band [role="status"]')?.textContent==='1 candidates ranked'`);
 await js(`window.releaseOldPage();void 0`);
 assert.equal(await js(`document.querySelector('#results-band tr[data-entry-id]').dataset.entryId`),'2');
 // An unusable experimental profile removes old scores and leaves the result selectable.
 await js(`window.cifApi.importExperimental=async()=>({id:'flat',fileName:'flat.xy',points:window.autoExperimental.map(p=>({...p,intensity:1}))});void 0`);
 await click('Import Exp.');
 await js(`(()=>{const e=document.querySelector('[aria-label="Auto Match experimental pattern"]');e.value='flat';e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
 await wait(`document.querySelector('#results-band [role="alert"]')?.textContent.includes('experimental peaks')`);
 assert.ok(await js(`document.querySelector('#results-band tr[data-entry-id="2"]')&&!Array.from(document.querySelectorAll('#results-band th')).some(e=>e.textContent==='Match')`));
 await js('clearInterval(window.autoTimer)');
 assert.deepEqual(errors,[]);
 window.destroy();console.log('Automatic element matching passed: pagination, top overlay, incomplete CIF exclusion, preserved edits, dataset rematch, stale search and failed match.');
}
app.whenReady().then(run).then(()=>app.exit(0)).catch(e=>{console.error(e);app.exit(1);});
