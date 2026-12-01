const assert=require('node:assert/strict'),{app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const artifacts=fs.mkdtempSync(path.join(os.tmpdir(),'absorption-recovery-ui-'));
app.setPath('userData',artifacts);app.commandLine.appendSwitch('disable-gpu');app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
 let passed=0;
 async function scenario(name,run,extra='',options={}){
  const win=new BrowserWindow({show:false,width:1000,height:780,useContentSize:true,...options,webPreferences:{contextIsolation:true,backgroundThrottling:false}});
  const errors=[];win.webContents.on('console-message',details=>{if(details.level==='error')errors.push(details.message);});
  const js=code=>win.webContents.executeJavaScript(code);
  const wait=async code=>{const end=Date.now()+15000;while(Date.now()<end){if(await js(code))return;await new Promise(r=>setTimeout(r,30));}throw Error(name+': timed out: '+code+'; '+errors.join('; '));};
  const select=async(label,value)=>{await js(`(()=>{const e=document.querySelector('[aria-label="${label}"]');e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`);await new Promise(r=>setTimeout(r,15));};
  const fill=async value=>{await js(`(()=>{const e=document.querySelector('[aria-label="Measured dispersion overrides"]');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,${JSON.stringify(typeof value==='string'?value:JSON.stringify(value))});e.dispatchEvent(new Event('input',{bubbles:true}));})()`);await new Promise(r=>setTimeout(r,15));};
  const click=()=>js(`document.querySelector('[data-testid="continue-refinement"]').click()`);
  const disabled=()=>js(`document.querySelector('[data-testid="continue-refinement"]').disabled`);
  const count=()=>js(`window.dispersionRecoveryFixture.requests.length`);
  const capture=async filename=>{
    win.show();win.focus();await js(`Promise.race([new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))),new Promise(resolve=>setTimeout(resolve,250))])`);
    await new Promise(r=>setTimeout(r,100));fs.writeFileSync(path.join(artifacts,filename),(await win.webContents.capturePage()).toPNG());
  };
  try{
   await win.loadURL(process.env.CIF_UI_TEST_URL+'?dispersion-recovery&entryIds=11,12&experimentalId=test&method=rietveld&wavelength=1.5406'+extra);
   await wait(`!!document.querySelector('[data-testid="absorption-edge-warning"],iframe,[role="alert"]')`);
   await run({win,js,wait,select,fill,click,disabled,count,capture});
   assert.deepEqual(errors,[],name+': renderer errors');passed++;console.log('PASS '+name);
  }finally{if(!win.isDestroyed())win.destroy();}
 }
 const measured=(element='Eu',wavelength=1.5406)=>[{element,fp:-1,fpp:1,wavelengths:[wavelength],provenance:'SYNTHETIC UI TEST ONLY; not physical measured factors'}];
 const openPolicyPanel=async({js,wait})=>{
  // This fixture uses a same-origin stand-in for the bundled RietX iframe.
  await wait(`document.querySelector('iframe').contentWindow.location.href.startsWith(location.origin)`);
  await js(`document.querySelector('iframe').contentWindow.eval("parent.postMessage({type:'cif-open-dispersion',left:50,bottom:25},location.origin)");void 0;`);
  await wait(`!!document.querySelector('[aria-labelledby="dispersion-policy-title"]:popover-open')`);
 };
 await scenario('Eu/Cu warning, compact layout and collapsed diagnostics',async({js,disabled,count,capture})=>{
  assert.equal(await js(`document.querySelector('h1').textContent`),'X-ray Absorption-Edge Warning');
  for(const [testid,value] of [['edge-element','Eu'],['edge-phase','B₂Eu₆S₁₄Si₂'],['edge-energy','8.0478 keV'],['edge-wavelength','1.5406 Å']])assert.ok((await js(`document.querySelector('[data-testid="${testid}"]').textContent`)).includes(value));
  assert.equal(await js(`document.querySelector('details').open`),false);
  assert.equal(await js(`document.querySelector('details pre').checkVisibility()`),false);
  assert.equal(await js(`document.querySelectorAll('[data-testid="absorption-edge-warning"] .btn-primary').length`),1);
  assert.equal(await disabled(),false);assert.equal(await count(),1);
  assert.equal(await js(`document.querySelector('[aria-label="Anomalous dispersion policy"]').value`),'calculated');
  const bounds=await js(`(()=>{const r=document.querySelector('[data-testid="absorption-edge-warning"]').getBoundingClientRect();return {width:r.width,height:r.height,centerX:r.left+r.width/2,centerY:r.top+r.height/2,viewportX:innerWidth/2,viewportY:innerHeight/2};})()`);
  assert.ok(bounds.width<=620&&bounds.height<600);assert.ok(Math.abs(bounds.centerX-bounds.viewportX)<2&&Math.abs(bounds.centerY-bounds.viewportY)<2);
  await capture('eu-standard.png');
 });
 await scenario('preselected calculated single-line recovery waits for Continue',async({js,click,disabled,wait,count})=>{
  assert.equal(await count(),1);
  assert.equal(await disabled(),false);
  assert.ok(await js(`document.body.textContent.includes('Multi-line sources are blocked')`));
  await click();await wait(`!!document.querySelector('iframe')`);
  assert.deepEqual(await js(`window.dispersionRecoveryFixture.requests[1].dispersion`),{mode:'calculated',overrides:[]});
  await openPolicyPanel({js,wait});
  assert.equal(await js(`document.querySelector('#dispersion-policy-title').textContent`),'X-ray source dispersion policy: calculated');
 });
 await scenario('multi-line recovery keeps calculated disabled',async({js,disabled})=>{
  assert.equal(await disabled(),true);
  assert.ok(await js(`document.querySelector('option[value="calculated"]').disabled`));
 },'&case=multi-line');
 await scenario('dynamic Ho phase/element/energy values',async({js})=>{
  assert.equal(await js(`document.querySelector('[data-testid="edge-element"]').textContent`),'Ho');
  assert.ok((await js(`document.querySelector('[data-testid="edge-phase"]').textContent`)).includes('Ho₂O₃'));
  assert.equal(await js(`document.querySelector('[data-testid="edge-energy"]').textContent`),'8.0800 keV');
 },'&edge-element=Ho&edge-phase='+encodeURIComponent('Ho₂O₃')+'&edge-energy=8.08');
 for(const method of ['lebail','pawley'])await scenario('switch to '+method+' without unnecessary overrides',async({js,select,fill,click,disabled,count,wait})=>{
  await select('Anomalous dispersion policy','measured');await fill('{invalid');assert.equal(await disabled(),true);
  await select('Refinement mode',method);assert.equal(await disabled(),false);
  assert.equal(await js(`document.querySelector('[aria-label="Anomalous dispersion policy"]').disabled`),true);
  assert.equal(await js(`!!document.querySelector('[aria-label="Measured dispersion overrides"]')`),false);
  assert.equal(await count(),1);await click();await wait(`!!document.querySelector('iframe[title="RietX refinement controls"]')`);
  const request=await js(`window.dispersionRecoveryFixture.requests[1]`);
  assert.equal(request.method,method);assert.deepEqual(request.dispersion,{mode:'table',overrides:[]});assert.deepEqual(request.entryIds,[11,12]);assert.equal(request.experimentalId,'test');assert.equal(request.wavelength,1.5406);
 });
 await scenario('Rietveld draft survives method switching',async({js,select,fill,disabled})=>{
  await select('Anomalous dispersion policy','measured');await fill('{draft');await select('Refinement mode','lebail');await select('Refinement mode','rietveld');
  assert.equal(await js(`document.querySelector('[aria-label="Measured dispersion overrides"]').value`),'{draft');assert.equal(await disabled(),true);
 });
 await scenario('measured schema, provenance and wavelength validation',async({js,select,fill,disabled,count})=>{
  await select('Anomalous dispersion policy','measured');assert.equal(await js(`document.querySelector('textarea').value`),'');assert.equal(await disabled(),true);
  for(const value of ['{invalid',[],[{...measured()[0],fp:null}],[{...measured()[0],fpp:-1}],[{...measured()[0],provenance:''}],measured('Fe'),measured('Eu',1)]){await fill(value);assert.equal(await disabled(),true);}
  assert.ok((await js(`document.querySelector('[data-testid="edge-recovery-status"]').textContent`)).includes('1.5406'));
  await fill(measured());assert.equal(await disabled(),false);assert.equal(await count(),1);
 });
 await scenario('valid measured recovery retains the scientific preflight gate',async({js,select,fill,click,wait})=>{
  await select('Anomalous dispersion policy','measured');await fill(measured());await click();await wait(`!!document.querySelector('iframe')`);
  assert.deepEqual(await js(`window.dispersionRecoveryFixture.requests[1].dispersion.overrides`),measured());
  assert.equal(await js(`!!document.querySelector('[data-testid="absorption-edge-warning"]')`),false);
 });
 await scenario('source-wide approximation needs explicit acknowledgment',async({win,js,select,click,disabled,count,wait,capture})=>{
  await select('Anomalous dispersion policy','neglect');assert.equal(await disabled(),true);await click();assert.equal(await count(),1);
  assert.ok((await js(`document.body.textContent`)).includes('entire source'));
  assert.equal(await js(`document.querySelector('[aria-label="Confirm neglecting anomalous dispersion"]').checked`),false);
  await capture('eu-approximation.png');
  await js(`document.querySelector('[aria-label="Confirm neglecting anomalous dispersion"]').click()`);assert.equal(await disabled(),false);await click();await wait(`!!document.querySelector('iframe')`);
  assert.equal(await js(`window.dispersionRecoveryFixture.requests[1].dispersion.mode`),'neglect');
  await openPolicyPanel({js,wait});
  assert.equal(await js(`document.querySelector('#dispersion-policy-title').textContent`),'X-ray source dispersion policy: neglect');
  assert.match(await js(`document.querySelector('[aria-labelledby="dispersion-policy-title"]').innerText`),/entire source/);
  await select('Anomalous dispersion policy','table');
  assert.match(await js(`document.querySelector('#dispersion-policy-title').textContent`),/neglect$/);
  await js(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Apply source policy').click()`);
  await wait(`window.dispersionRecoveryFixture.policyUpdates.length===1`);assert.equal(await js(`window.dispersionRecoveryFixture.policyUpdates[0].mode`),'table');
  await wait(`document.querySelector('#dispersion-policy-title').textContent.endsWith(': table')`);
 });
 await scenario('unsupported standard Rietveld remains blocked',async({js,click,disabled,count,select})=>{
  await select('Anomalous dispersion policy','table');
  await click();await select('Refinement mode','pawley');await select('Refinement mode','rietveld');await click();
  assert.equal(await disabled(),true);assert.equal(await count(),1);assert.equal(await js(`!!document.querySelector('iframe')`),false);
 });
 await scenario('new preflight failure updates warning without launching',async({js,select,fill,click,wait,disabled})=>{
  await select('Anomalous dispersion policy','measured');await fill(measured());
  await js(`window.dispersionRecoveryFixture.nextFailure={kind:'dispersion',message:'Additional Ho absorption-edge validation failed.',details:'New retained diagnostic details',issues:[{phase:1,phaseName:'Ho phase',element:'Ho',line:1,wavelength:1.5406,energyKeV:8.0478,reason:'Absorption edge'}]};void 0;`);
  await click();await wait(`document.querySelector('[data-testid="edge-element"]')?.textContent==='Ho'`);assert.equal(await disabled(),true);assert.equal(await js(`!!document.querySelector('iframe')`),false);
 });
 await scenario('keyboard labels and smaller-window layout',async({win,js,capture})=>{
  win.show();win.focus();await new Promise(r=>setTimeout(r,80));
  await js(`document.querySelector('[aria-label="Refinement mode"]').focus()`);win.webContents.sendInputEvent({type:'keyDown',keyCode:'TAB'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'TAB'});await new Promise(r=>setTimeout(r,40));
  assert.equal(await js(`document.activeElement.getAttribute('aria-label')`),'Anomalous dispersion policy');
  win.setContentSize(420,680);await new Promise(r=>setTimeout(r,100));
  assert.equal(await js(`document.documentElement.scrollWidth<=innerWidth`),true);
  assert.ok(await js(`(()=>{const button=document.querySelector('[data-testid="continue-refinement"]');button.scrollIntoView({block:'nearest'});const r=button.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight;})()`));
  await capture('eu-small.png');
 });
 await scenario('unaffected Rietveld opens without an edge warning',async({js,wait})=>{
  await wait(`!!document.querySelector('iframe')`);assert.equal(await js(`!!document.querySelector('[data-testid="absorption-edge-warning"]')`),false);
  assert.equal(await js(`window.dispersionRecoveryFixture.requests[0].dispersion.mode`),'table');
 },'&case=unaffected');
 await scenario('genuine software errors keep separate diagnostics',async({js})=>{
  assert.equal(await js(`!!document.querySelector('[data-testid="absorption-edge-warning"]')`),false);
  assert.ok((await js(`document.querySelector('[role="alert"]').textContent`)).includes('Unable to open refinement.'));
  assert.equal(await js(`document.querySelector('[role="alert"] details').open`),false);
 },'&case=software-error');
 const parent=new BrowserWindow({show:false,width:500,height:300,webPreferences:{contextIsolation:true}});
 await parent.loadURL('data:text/html,<title>Main selection fixture</title>');
 const preserved={entryIds:[11,12],experimentalId:'test',points:[[10,1],[20,2]],history:['existing history'],checkpoint:'existing checkpoint'};
 await parent.webContents.executeJavaScript(`window.mainSelection=${JSON.stringify(preserved)};void 0;`);
 await scenario('Cancel / Back preserves the parent selection and data',async({win,js})=>{
  assert.deepEqual(await js(`window.dispersionRecoveryFixture.savedData`),preserved);
  assert.equal(await js(`window.dispersionRecoveryFixture.requests.length`),1);
  const closed=new Promise(resolve=>win.once('closed',resolve));await js(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Cancel / Back').click()`);await closed;
  assert.equal(parent.isDestroyed(),false);assert.deepEqual(await parent.webContents.executeJavaScript('window.mainSelection'),preserved);
 },'',{parent});parent.destroy();
 console.log(`${passed} absorption-edge UI scenarios passed. Visual captures: ${artifacts}`);app.exit(0);
}).catch(error=>{console.error(error);app.exit(1);});
