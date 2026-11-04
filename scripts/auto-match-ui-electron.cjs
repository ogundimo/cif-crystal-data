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
 const ranked=`document.querySelector('#results-band [role="status"]')?.textContent==='520 candidates ranked'`;
 await window.loadURL(process.env.CIF_UI_TEST_URL+'?app-regression');
 await wait(`!!document.querySelector('#quick-search-space-group-number')`);
 await js(`(()=>{
  window.autoRequests=[];window.autoInputs=0;window.autoRefinements=[];
  const base={id:1,source_filename:'1.cif',formula:'NaCl',cell_a:.4,cell_b:.4,cell_c:.4,cell_a_angstrom:4,cell_b_angstrom:4,cell_c_angstrom:4,cell_angle_alpha:90,cell_angle_beta:90,cell_angle_gamma:90,cell_volume:64,sg_number:1,space_group:'P1',reference:'Synthetic',level_struct_studies:'Complete structure determined',sample_type:'Powder',crystal_colour:'',publ_title:'',citation_doi:'',database_code_ccdc:'',database_code_csd:'',database_code_icsd:'',journal_language:'',formula_units_z:1,radiation_type:'X-rays',radiation_wavelength_angstrom:1.5406};
  window.autoRows=Array.from({length:520},(_,i)=>({...base,id:i+1,source_filename:(i+1)+'.cif'}));
  window.cifApi.searchPage=async req=>{window.autoRequests.push(req.offset);return {rows:window.autoRows.slice(req.offset,req.offset+req.limit),total:520};};
  const original=window.cifApi.getDiffractionInput;window.cifApi.getDiffractionInput=async id=>{window.autoInputs++;return original(id);};
  window.cifApi.openRefinementWindow=async(...args)=>window.autoRefinements.push(args);
  const e=document.querySelector('#quick-search-space-group-number');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'221');e.dispatchEvent(new Event('input',{bubbles:true}));
 })()`);
 await wait(`!document.querySelector('button[type="submit"]').disabled`);
 await js(`document.querySelector('button[type="submit"]').click()`);
 await wait(`!!document.querySelector('tr[data-entry-id="1"]')`);
 assert.equal(await js(`document.querySelector('button[title^="Compare all search candidates"]').disabled`),true);
 await js(`(async()=>{
   const pxrd=await import('/src/pxrd.ts'),qm=await import('/src/quickMatch.ts');
   const input=await window.cifApi.getDiffractionInput(1),entry=window.autoRows[0];
   const peaks=pxrd.simulatePxrd(entry,input.atomSites,input.symmetryOperations,1.5406);
   window.autoExperimental=qm.quickMatchPattern(entry,peaks,{...qm.resetQuickMatch(entry),scalePercent:.6,offset:.1},.12).profile;
   window.cifApi.importExperimental=async()=>({id:'auto-exp',fileName:'synthetic.xy',points:window.autoExperimental});
 })()`);
 await click('Import Exp.');await wait(`!!document.querySelector('[data-role="pxrd-experimental-profile"]')`);
 await js(`window.autoTicks=0;window.autoMaxGap=0;window.autoLast=performance.now();window.autoTimer=setInterval(()=>{const now=performance.now();window.autoMaxGap=Math.max(window.autoMaxGap,now-window.autoLast);window.autoLast=now;window.autoTicks++;},10);`);
 await click('Auto Match');await wait(ranked);
 assert.ok(await js('Math.max(window.autoMaxGap,performance.now()-window.autoLast)')<500,'UI event loop must stay responsive while worker ranks');
 assert.ok((await js('window.autoRequests')).includes(500),'Auto Match must fetch the unseen search page');
 assert.equal(await js(`document.querySelector('#results-band table').getAttribute('aria-rowcount')`),'521');
 assert.deepEqual(await js(`Array.from(document.querySelectorAll('#results-band th')).slice(0,4).map(e=>e.textContent.trim())`),['Rank','Match','Raw','Formula']);
 const before=await js(`Array.from(document.querySelectorAll('#results-band tbody tr[data-entry-id]')).map(r=>({id:r.dataset.entryId,score:r.querySelector('td:nth-child(2)').textContent,raw:r.querySelector('td:nth-child(3)').textContent}))`);
 assert.ok(Number.parseFloat(before[0].score)>=Number.parseFloat(before[0].raw));
 await js(`document.querySelector('#results-band tbody tr[data-entry-id]').click()`);
 await wait(`!!document.querySelector('[aria-label="Quick Match"]') && !document.body.textContent.includes('Loading selected structure…')`);
 await click('Keep');
 const rankMetadata=await js(`document.querySelector('#results-band tbody tr[data-entry-id] td:nth-child(2) span').title`);
 assert.ok(rankMetadata.includes('experimental coverage')&&rankMetadata.includes('Δcell'),'interpretable components and adjustments in tooltip');
 await js(`document.querySelector('[aria-label="Quick Match"] button').click()`);
 assert.equal(await js(`document.querySelector('input[aria-label="Cell scale [%]"]').value`),'0');
 assert.equal(await js(`document.querySelector('#results-band tbody tr[data-entry-id] td:nth-child(2) span').title`),rankMetadata,'manual Reset preserves ranking');
 await edit('Cell scale [%]',1.1);
 await js(`document.querySelectorAll('#results-band tbody tr[data-entry-id]')[1].click()`);
 await wait(`!document.body.textContent.includes('Loading selected structure…')`);
 await js(`document.querySelector('#results-band tbody tr[data-entry-id]').click()`);
 await wait(`document.querySelector('input[aria-label="Cell scale [%]"]').value==='1.1'`);
 assert.equal(await js(ranked),true,'selection must not re-rank');
 // Refinement still uses original entry IDs and the unchanged bridge.
 await click('Refine ▾');await click('Rietveld');await wait('window.autoRefinements.length===1');
 assert.equal((await js('window.autoRefinements[0]'))[0],Number(before[0].id));
 // FWHM change invalidates scores while retaining manual cell edits.
 await click('fwhm');
 await js(`(()=>{const e=document.querySelector('[data-testid="pxrd-fwhm-input"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'0.12');e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
 await click('Apply');
 await wait(`!Array.from(document.querySelectorAll('#results-band th')).some(e=>e.textContent==='Match')`);
 assert.equal(await js(`document.querySelector('input[aria-label="Cell scale [%]"]').value`),'1.1');
 await click('Auto Match');await wait(ranked);
 // Selecting another imported experimental dataset invalidates ranking.
 await js(`window.cifApi.importExperimental=async()=>({id:'second-exp',fileName:'second.xy',points:window.autoExperimental.map(p=>({...p,twoTheta:p.twoTheta+.08}))});void 0;`);
 await click('Import Exp.');await wait(`!!document.querySelector('[aria-label="Auto Match experimental pattern"]')`);
 await js(`(()=>{const e=document.querySelector('[aria-label="Auto Match experimental pattern"]');e.value='second-exp';e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
 await wait(`!Array.from(document.querySelectorAll('#results-band th')).some(e=>e.textContent==='Match')`);
 await click('Auto Match');await wait(ranked);
 // Wavelength change also invalidates scores.
 await js(`document.querySelector('[aria-label="PXRD wavelength"]').click()`);
 await js(`document.querySelectorAll('[aria-label="Wavelength options"] button')[1].click()`);
 await wait(`!Array.from(document.querySelectorAll('#results-band th')).some(e=>e.textContent==='Match')`);
 await js('clearInterval(window.autoTimer)');
 assert.deepEqual(errors,[]);
 window.destroy();console.log('Auto Match UI passed: all 520 paginated candidates, worker responsiveness, ranking, selection, manual edits, original refinement bridge, and experimental/FWHM/wavelength invalidation.');
}
app.whenReady().then(run).then(()=>app.exit(0)).catch(e=>{console.error(e);app.exit(1);});
