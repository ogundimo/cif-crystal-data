const {app,BrowserWindow,shell,nativeTheme}=require('electron');
let openedFolder; shell.openPath=async folder=>{openedFolder=folder;return '';};
const fs=require('node:fs');const path=require('node:path');const assert=require('node:assert/strict');const ts=require('typescript');
const {makeFixture,monitorRietx,pause,rietxApi,rietxFrame,waitFor}=require('./rietx-electron-test.cjs');
const root=path.resolve(__dirname,'..');
const profile=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'cif-gui-ui-'));
app.setAppPath(root);app.setPath('userData',profile);
app.commandLine.appendSwitch('disable-gpu');
app.on('window-all-closed',()=>{});
const monitor=monitorRietx(profile);
nativeTheme.themeSource='light';
require.extensions['.ts']=(module,p)=>module._compile(ts.transpileModule(fs.readFileSync(p,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,p);
app.whenReady().then(async()=>{
 const fixture=process.env.CIF_GUI_FIXTURE ? JSON.parse(fs.readFileSync(process.env.CIF_GUI_FIXTURE,'utf8')) : await makeFixture(root,profile,true);
 const sourcePath=path.join(profile,'test.xy');
 fs.writeFileSync(sourcePath,fixture.points.map(point=>point.join(' ')).join('\n'));
 require('../src/main/refinement.ts').getExperimental=()=>({id:'test',fileName:'test.xy',folder:profile,sourcePath,points:fixture.points.map(p=>({twoTheta:p[0],intensity:p[1]}))});
 require('../src/main/rietxGui.ts').registerRietxGui(async id=>({text:fixture.phases[id-1].text,warnings:[]}));
 require('../src/main/plotExport.ts').registerPlotExportHandlers(path.join(root,'dist-electron/main'));
 const win=new BrowserWindow({width:1500,height:950,show:false,webPreferences:{preload:path.join(root,'dist-electron/preload/index.cjs'),contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
 const js=code=>win.webContents.executeJavaScript(code);
 await win.loadFile(path.join(root,'dist/index.html'),{query:{view:'refinement',entryId:'1',entryIds:'1,2',method:process.env.CIF_GUI_METHOD||'rietveld',experimentalId:'test',wavelength:'1.5406'}});
 const {frame:child,url}=await rietxFrame(win);
 const api=(route,body)=>rietxApi(url,route,body);
 const frameJs=code=>child.executeJavaScript(code);
 const plot=`document.querySelector('[aria-label="diffraction pattern"]')`;
 const dispersionButton=`document.querySelector('header button[data-desktop-dispersion]')`;
 const policyPanel=`document.querySelector('[aria-labelledby="dispersion-policy-title"]')`;
 await waitFor('dispersion toolbar indicator',()=>frameJs(`!!${dispersionButton}`));
 assert.equal(await js(`document.querySelector('main > iframe').getBoundingClientRect().top`),0,'iframe starts at the top with no policy strip');
 assert.equal(await frameJs(`${dispersionButton}.title`),'X-ray source dispersion policy: table');
 assert.equal(await frameJs(`${dispersionButton}.getAttribute('aria-label')`),'X-ray source dispersion policy: table');
 assert.equal(await frameJs(`${dispersionButton}.hasAttribute('data-dispersion-warning')`),false);
 const advancedTrigger='nav.tabs [data-desktop-advanced]';
 const advancedMenu='#desktop-advanced-views';
 const runButton='header .controls [data-desktop-run]';
 const guide='section[aria-label="getting started"]';
 const mainViews=['Model','Plan','Parameters','History','Report'];
 const advancedViews=['Peaks','Text','Series','Build'];
 await waitFor('reorganized refinement views',()=>frameJs(`!!document.querySelector('${advancedTrigger}')`));
 const activeView=label=>frameJs(`(() => {
   const native=document.querySelector('nav.tabs > [data-desktop-tab-source].on');
   const button=document.querySelector('[data-desktop-view="${label}"]');
   return native?.textContent.trim()==='${label}' && button?.classList.contains('on') &&
     (button.getAttribute('aria-checked')==='true'||button.getAttribute('aria-current')==='page') &&
     document.querySelector('${advancedTrigger}').classList.contains('on')===${advancedViews.includes(label)};
 })()`);
 await waitFor('Model is initially active',()=>activeView('Model'));
 assert.equal((await api('api/version')).package_version,'1.4.0');
 const runStyle=await frameJs(`(() => {
   const run=document.querySelector('${runButton}'),style=getComputedStyle(run);
   return {label:run.textContent,disabled:run.disabled,background:style.backgroundColor,color:style.color};
 })()`);
 assert.deepEqual(runStyle,{label:'Run',disabled:false,background:'rgb(8, 127, 112)',color:'rgb(255, 255, 255)'});
 await waitFor('Getting Started report link',()=>frameJs(`[...document.querySelectorAll('${guide} button')].some(b=>b.textContent==='Read the report')`));
 await frameJs(`[...document.querySelectorAll('${guide} button')].find(b=>b.textContent==='Read the report').click()`);
 await waitFor('Getting Started opens Report',()=>activeView('Report'));
 for(const width of [1500,720]){
   win.setContentSize(width,900);
   await waitFor('resized RietX iframe',()=>frameJs(`Math.abs(innerWidth-${width})<5`));
   const tabs=await frameJs(`(()=>{const nav=document.querySelector('nav.tabs'), active=nav.querySelector(':scope > .on:not([data-desktop-tab-source])');return {
     names:[...nav.querySelectorAll(':scope > button.tab')].filter(tab=>tab.checkVisibility()).map(tab=>tab.textContent.trim()),
     navy:getComputedStyle(nav).backgroundColor, active:getComputedStyle(active).backgroundColor
   };})()`);
   assert.deepEqual(tabs.names,[...mainViews,'Advanced ▾']);
   assert.equal(tabs.navy,'rgb(20, 41, 64)');
   assert.notEqual(tabs.active,tabs.navy);
   const panels=new Set();
   for(const label of [...mainViews,...advancedViews]){
     if(advancedViews.includes(label)){
       await frameJs(`document.querySelector('${advancedTrigger}').click()`);
       const menu=await frameJs(`(() => {
         const menu=document.querySelector('${advancedMenu}'), r=menu.getBoundingClientRect();
         return {open:menu.matches(':popover-open'), labels:[...menu.children].map(b=>b.textContent),
           fits:r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight};
       })()`);
       assert.deepEqual(menu,{open:true,labels:advancedViews,fits:true});
     }
     await frameJs(`document.querySelector('[data-desktop-view="${label}"]').click()`);
     await waitFor(`${label} active navigation`,()=>activeView(label));
     assert.equal(await frameJs(`document.querySelector('${advancedMenu}').matches(':popover-open')`),false);
     if(advancedViews.includes(label)){
       assert.ok(await frameJs(`document.activeElement===document.querySelector('${advancedTrigger}') &&
         document.activeElement.getAttribute('aria-label').includes('${label}')`));
     }
     panels.add(await frameJs(`[...document.querySelectorAll('nav.tabs ~ .panel')].findIndex(panel=>panel.checkVisibility())`));
   }
   assert.equal(panels.size,9,'each navigation control opens a distinct panel');
   assert.ok(!panels.has(-1),'every view has a visible panel');
   await frameJs(`document.querySelector('${advancedTrigger}').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}))`);
   assert.equal(await frameJs('document.activeElement.textContent'),'Build');
   await frameJs(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true,cancelable:true}))`);
   assert.equal(await frameJs('document.activeElement.textContent'),'Peaks');
   await frameJs(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}))`);
   assert.equal(await frameJs('document.activeElement.textContent'),'Text');
   await frameJs(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))`);
   await waitFor('Escape closes Advanced and restores focus',()=>frameJs(`document.activeElement===document.querySelector('${advancedTrigger}') &&
     document.activeElement.getAttribute('aria-expanded')==='false' && !document.querySelector('${advancedMenu}').matches(':popover-open')`));
   assert.ok(await frameJs(`(()=>{const b=${dispersionButton},r=b.getBoundingClientRect();b.focus();return document.activeElement===b&&r.width===22&&r.left>=0&&r.right<=innerWidth;})()`));
   await frameJs(`${dispersionButton}.click()`);
   await waitFor('source policy popover',()=>js(`${policyPanel}.matches(':popover-open')`));
   assert.equal(await js(`document.querySelector('#dispersion-policy-title').textContent`),'X-ray source dispersion policy: table');
   assert.ok(await js(`(()=>{const r=${policyPanel}.getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight;})()`));
   await js(`${policyPanel}.querySelector('button').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
   await waitFor('policy popover closed and focus restored',async()=>!(await js(`${policyPanel}.matches(':popover-open')`))&&await frameJs(`document.activeElement===${dispersionButton}`));
 }
 win.setContentSize(1500,950);
 console.log('PASS: all nine RietX views, native Report guide link, Advanced keyboard and active states, and navy navigation at 1500 and 720 px.');
 if(process.env.CIF_GUI_NAVIGATION_ONLY==='1'){
   const running=await frameJs(`(async () => {
     const run=document.querySelector('${runButton}');
     const cancel=[...run.parentElement.querySelectorAll('button')].find(button=>button.textContent==='Cancel');
     run.click();
     const deadline=Date.now()+10000;
     while((!run.disabled||cancel.disabled)&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,15));
     const result={disabled:run.disabled,cancelEnabled:!cancel.disabled,background:getComputedStyle(run).backgroundColor};
     let disabledClick=false;
     run.addEventListener('click',()=>{disabledClick=true;},{once:true});
     run.click();
     cancel.click();
     return {...result,disabledClick};
   })()`);
   assert.deepEqual(running,{disabled:true,cancelEnabled:true,background:'rgb(48, 74, 78)',disabledClick:false});
   await waitFor('Cancel stops the native Run',async()=>{
     const state=await api('api/run/state');
     return state.state==='idle' && state.run.status==='cancelled';
   });
   await waitFor('Run re-enabled after cancellation',()=>frameJs(`!document.querySelector('${runButton}').disabled`));
   assert.ok(await activeView('Build'),'starting and cancelling a run preserves the selected view');
   console.log('PASS: Model opens by default, Run uses teal and muted disabled states, and native Run/Cancel preserves the active view.');
   const pattern=path.join(profile,'pattern-only.xy');
   fs.copyFileSync(sourcePath,pattern);
   const {instrument}=await api('api/instrument');
   await api('api/project/new',{path:path.join(profile,'pattern-only.rex'),pattern,instrument,structure:null,mode:'lebail'});
   await frameJs('location.reload();void 0').catch(()=>{});
   await waitFor('pattern-only Getting Started link',()=>frameJs(`[...document.querySelectorAll('${guide} button')].some(b=>b.textContent==='Have a phase to refine')`).catch(()=>false));
   await frameJs(`[...document.querySelectorAll('${guide} button')].find(b=>b.textContent==='Have a phase to refine').click()`);
   await waitFor('Getting Started opens Advanced Peaks',()=>activeView('Peaks'));
   assert.ok(await frameJs(`document.querySelector('${runButton}').disabled`));
   assert.equal(await frameJs(`document.querySelector('${advancedMenu}').matches(':popover-open')`),false);
   console.log('PASS: native pattern-only Getting Started link selects Peaks and highlights Advanced.');
   await monitor.close(win,monitor.records[0]);
   return;
 }
 async function runStage(name) {
   await api('api/run',{kind:'stage',stage:{name,turn_on:['phases.*.scale'],max_iter:3}});
   await waitFor(`${name} solver completion`,async()=>{
     const state=await api('api/run/state');
     if(state.state!=='idle')return false;
     assert.ok(!state.run.error && state.run.node_id,JSON.stringify(state));
     return true;
   },90000);
   const live=await api('api/desktop/live');
   assert.ok(live.revision>0,'real solver evaluations captured');
   await waitFor(`${name} plotted curves`,()=>frameJs(`${plot}.dataset.completedRun===${JSON.stringify(String(live.run_id))}`));
   return live;
 }
 const text=await child.executeJavaScript('document.body.innerText');assert.match(text,/Parameters/);assert.match(text,/History/);assert.match(text,/Model/);
 assert.ok(await child.executeJavaScript(`!!window.Plotly.__desktopPlot`),'desktop plot adapter installed');
 assert.equal((await api('api/project')).n_phases,2);
 const startupRange=await child.executeJavaScript(`(async()=>{const d=document.querySelector('[aria-label="diffraction pattern"]'),s=d.__desktop,data=s.baseData,layout=s.baseLayout,config=s.config;delete s.xBounds;s.ranges={};await Plotly.react(d,[],{...layout,xaxis:{...layout.xaxis,range:[-1,6],autorange:false}},config);const emptyBounds=s.xBounds;await Plotly.react(d,data,layout,config);return {emptyBounds,range:d._fullLayout.xaxis.range,min:Math.min(...data.find(t=>t.name==='observed').x),max:Math.max(...data.find(t=>t.name==='observed').x)};})()`);
 assert.equal(startupRange.emptyBounds,undefined,'loading plot cannot establish zoom limits');
 assert.deepEqual(startupRange.range,[startupRange.min,startupRange.max],'initial X axis matches experimental data without padding');
 const live=await runStage('scale');
 assert.deepEqual(await child.executeJavaScript(`document.querySelector('[aria-label="diffraction pattern"]')._fullLayout.xaxis.range`),startupRange.range,'Run preserves the full X range');
 const phaseColors=await child.executeJavaScript(`(()=>{const d=document.querySelector('[aria-label="diffraction pattern"]');return d.data.filter(t=>t.yaxis==='y3').map(t=>{const label=[...document.querySelectorAll('.curves button')].find(b=>b.textContent.trim()===t.name);return {name:t.name,ink:t.marker.color,outline:t.marker.line.color,labelInk:label?.style.getPropertyValue('--desktop-phase-color')};});})()`);
 assert.equal(phaseColors.length,2,'both phases have reflection rows');
 assert.equal(new Set(phaseColors.map(p=>p.ink)).size,2,'phase reflection rows have distinct colors');
 for(const phase of phaseColors){assert.equal(phase.labelInk,phase.ink,'phase label matches its reflection color');assert.equal(phase.outline,phase.ink,'open reflection markers use the phase color');}
 const qpaRows=(await api('api/result')).result.qpa?.phases;
 if(qpaRows?.length===2){
   const ranked=[...qpaRows].sort((a,b)=>b.weight_fraction-a.weight_fraction);
   assert.equal(phaseColors.find(p=>p.name===ranked[0].name).ink,'#d62728','majority phase is red');
   assert.equal(phaseColors.find(p=>p.name===ranked[1].name).ink,'#1769aa','minority phase is blue');
 }
 const settings=await child.executeJavaScript(`(()=>{const d=document.querySelector('[aria-label="diffraction pattern"]');return {frame:d.layout.shapes.find(s=>s.name==='desktop-outer-frame'),axes:[d._fullLayout.xaxis,d._fullLayout.yaxis,d._fullLayout.yaxis2].map(a=>({line:a.showline,mirror:a.mirror,color:a.linecolor,ticks:a.ticks})),grid:d._fullLayout.xaxis.showgrid,ygrid:d._fullLayout.yaxis.showgrid,wheel:d._context.scrollZoom,colors:d.data.filter(t=>['observed','calculated','background'].includes(t.name)).map(t=>[t.name,t.line?.color||t.marker?.color])};})()`);
 for(const axis of settings.axes){assert.equal(axis.line,false);assert.equal(axis.mirror,false);assert.equal(axis.ticks,'outside');}
 assert.equal(settings.frame.line.color,'#1a1a1a');assert.equal(settings.frame.type,'rect');assert.equal(settings.frame.xref,'paper');assert.equal(settings.frame.yref,'paper');assert.equal(settings.frame.y0,0);assert.equal(settings.frame.y1,1);
 assert.equal(settings.grid,false);assert.equal(settings.ygrid,false);assert.equal(settings.wheel,true);
 assert.ok(settings.colors.some(([name,color])=>name==='calculated'&&color==='#ff7f0e'),JSON.stringify(settings));
 // Replay the real evaluation through the live route to exercise frontend
 // refresh deterministically even when a tiny test fit finishes between polls.
 await child.executeJavaScript(`window.originalFetch=window.fetch;window.fetch=async(...args)=>String(args[0]).includes('/api/desktop/live')?new Response(JSON.stringify(${JSON.stringify({...live,state:'running',revision:live.revision+100})}),{headers:{'Content-Type':'application/json'}}):window.originalFetch(...args);void 0`);
 await waitFor('replayed live frame',()=>frameJs(`${plot}.dataset.liveRevision===${JSON.stringify(String(live.revision+100))}`));
 // A model edit/checkout returns to raw data even after an earlier fit.
 assert.equal(Object.keys(live.curves.ticks).length,2,'live evaluations include both phases reflection positions');
 await child.executeJavaScript(`(async()=>{const d=document.querySelector('[aria-label="diffraction pattern"]'),s=d.__desktop;window.savedFitted={data:s.baseData,layout:s.baseLayout,config:s.config};const raw=s.baseData.filter(t=>t.name==='observed');await Plotly.react(d,raw,{...s.baseLayout,yaxis2:{title:{text:'(y − fit)/σ per group'},domain:[0,0.22]},yaxis3:undefined},s.config);})()`);
 const rawLive=await child.executeJavaScript(`(()=>{const d=document.querySelector('[aria-label="diffraction pattern"]');return {calculated:d.data.find(t=>t.name==='calculated')?.x.length,difference:d.data.find(t=>t.yaxis==='y2')?.x.length,ticks:d.data.filter(t=>t.yaxis==='y3'&&t.x.length).length};})()`);
 assert.ok(rawLive.calculated>0&&rawLive.difference>0,'live curves reappear on raw view after prior refinement');assert.equal(rawLive.ticks,2,'each phase has live Bragg ticks');
 await child.executeJavaScript(`(async()=>{const d=document.querySelector('[aria-label="diffraction pattern"]'),s=window.savedFitted;await Plotly.react(d,s.data,s.layout,s.config);})()`);
 // A narrow residual zoom from one run must not clip the following run.
 await child.executeJavaScript(`Plotly.relayout(document.querySelector('[aria-label="diffraction pattern"]'),{'yaxis2.range':[-0.01,0.01]})`);await pause(100);
 const repeatFrame={...live,state:'running',run_id:live.run_id+1,revision:live.revision+101,curves:{...live.curves,y_calc:live.curves.y_calc.map(y=>y*.8)}};
 await child.executeJavaScript(`window.fetch=async(...args)=>String(args[0]).includes('/api/desktop/live')?new Response(JSON.stringify(${JSON.stringify(repeatFrame)}),{headers:{'Content-Type':'application/json'}}):window.originalFetch(...args);void 0`);
 await waitFor('replayed repeat-run frame',()=>frameJs(`${plot}.dataset.liveRun===${JSON.stringify(String(repeatFrame.run_id))}`));
 assert.deepEqual(await child.executeJavaScript(`Array.from(document.querySelector('[aria-label="diffraction pattern"]').data.find(t=>t.name==='calculated').y)`),repeatFrame.curves.y_calc,'repeat-run live curve replaces prior data');
 const residualAfterRepeat=await child.executeJavaScript(`(()=>{const d=document.querySelector('[aria-label="diffraction pattern"]'),t=d.data.find(t=>t.yaxis==='y2');return {range:d._fullLayout.yaxis2.range,min:Math.min(...t.y),max:Math.max(...t.y),manual:d.__desktop.ranges.yaxis2};})()`);
 assert.equal(residualAfterRepeat.manual,undefined,'previous residual zoom is cleared for a new run');
 assert.ok(residualAfterRepeat.range[0]<=residualAfterRepeat.min && residualAfterRepeat.range[1]>=residualAfterRepeat.max,'repeat run shows the complete residual rather than clipping it');
 const originalSpan=await child.executeJavaScript(`(()=>{const a=document.querySelector('[aria-label="diffraction pattern"]')._fullLayout.xaxis;return a.range[1]-a.range[0];})()`);
 await child.executeJavaScript(`(()=>{const d=document.querySelector('[aria-label="diffraction pattern"]'),r=d.getBoundingClientRect(),x=d._fullLayout.xaxis,y=d._fullLayout.yaxis;const px=r.left+x._offset+x._length*.5,py=r.top+y._offset+y._length*.5;document.elementFromPoint(px,py).dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,clientX:px,clientY:py,deltaY:-100}));})()`);await pause(350);
 assert.ok(await child.executeJavaScript(`(()=>{const a=document.querySelector('[aria-label="diffraction pattern"]')._fullLayout.xaxis;return a.range[1]-a.range[0];})()`)<originalSpan,'mouse wheel zooms refinement plot');
 await child.executeJavaScript(`(async()=>{const d=document.querySelector('[aria-label="diffraction pattern"]'),r=d.getBoundingClientRect(),x=d._fullLayout.xaxis,y=d._fullLayout.yaxis;const x0=r.left+x._offset+x._length*.2,y0=r.top+y._offset+y._length*.1,x1=r.left+x._offset+x._length*.7,y1=r.top+y._offset+y._length*.8;document.elementFromPoint(x0,y0).dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true,button:0,buttons:1,clientX:x0,clientY:y0}));document.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,buttons:1,clientX:x1,clientY:y1}));await new Promise(r=>setTimeout(r,80));const h=d.querySelector('.desktop-zoom-highlight');window.zoomHighlightCheck=h?{fill:h.getAttribute('fill'),path:h.getAttribute('d')}:null;document.dispatchEvent(new MouseEvent('mouseup',{bubbles:true,button:0,clientX:x1,clientY:y1}));})()`);await pause(350);
 const highlight=await child.executeJavaScript('window.zoomHighlightCheck');assert.ok(highlight?.path,'zoom rectangle is highlighted while dragging');assert.equal(highlight.fill,'rgba(0,120,215,0.22)');
 assert.equal(await child.executeJavaScript(`document.querySelectorAll('.desktop-zoom-highlight').length`),0,'zoom highlight clears on release');
 assert.ok(await child.executeJavaScript(`(()=>{const a=document.querySelector('[aria-label="diffraction pattern"]')._fullLayout.xaxis;return a.range[1]-a.range[0];})()`)<originalSpan*.8,'rectangle zooms refinement plot');
 const zoomBeforeRefresh=await child.executeJavaScript(`document.querySelector('[aria-label="diffraction pattern"]')._fullLayout.xaxis.range`);
 await child.executeJavaScript(`(async()=>{const d=document.querySelector('[aria-label="diffraction pattern"]'),s=d.__desktop;await Plotly.react(d,s.baseData,{...s.baseLayout,xaxis:{...s.baseLayout.xaxis,range:[-1,6],autorange:true}},s.config);})()`);
 assert.deepEqual(await child.executeJavaScript(`document.querySelector('[aria-label="diffraction pattern"]')._fullLayout.xaxis.range`),zoomBeforeRefresh,'refinement redraw preserves user X zoom');
 // Repeated zoom-out must stop at the original full-pattern bounds, even off-center.
 await child.executeJavaScript(`(async()=>{const d=document.querySelector('[aria-label="diffraction pattern"]');for(let i=0;i<30;i++){const r=d.getBoundingClientRect(),x=d._fullLayout.xaxis,y=d._fullLayout.yaxis,px=r.left+x._offset+x._length*.25,py=r.top+y._offset+y._length*.5;document.elementFromPoint(px,py).dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,clientX:px,clientY:py,deltaY:500}));await new Promise(r=>setTimeout(r,60));}})()`);await pause(400);
 const bounded=await child.executeJavaScript(`(()=>{const d=document.querySelector('[aria-label="diffraction pattern"]');return {range:d._fullLayout.xaxis.range,bounds:d.__desktop.xBounds};})()`);
 assert.ok(Math.abs(bounded.range[0]-bounded.bounds[0])<1e-6 && Math.abs(bounded.range[1]-bounded.bounds[1])<1e-6,'wheel zoom-out stops at the original 2theta range');
 const yBeforeLimit=await child.executeJavaScript(`(()=>{const d=document.querySelector('[aria-label="diffraction pattern"]');return [d._fullLayout.yaxis.range,d._fullLayout.yaxis2.range];})()`);
 await child.executeJavaScript(`(async()=>{const d=document.querySelector('[aria-label="diffraction pattern"]');for(const key of ['yaxis','yaxis2']){for(let i=0;i<5;i++){const r=d.getBoundingClientRect(),x=d._fullLayout.xaxis,y=d._fullLayout[key],px=r.left+x._offset+x._length*.5,py=r.top+y._offset+y._length*.5;document.elementFromPoint(px,py).dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,clientX:px,clientY:py,deltaY:500}));await new Promise(r=>setTimeout(r,60));}}})()`);await pause(400);
 assert.deepEqual(await child.executeJavaScript(`(()=>{const d=document.querySelector('[aria-label="diffraction pattern"]');return [d._fullLayout.yaxis.range,d._fullLayout.yaxis2.range];})()`),yBeforeLimit,'extra wheel zoom-out leaves both Y axes unchanged at the X limit');
 for(const xRange of [[25,45],[40,45]]){
   await child.executeJavaScript(`Plotly.relayout(document.querySelector('[aria-label="diffraction pattern"]'),{'xaxis.range[0]':${xRange[0]},'xaxis.range[1]':${xRange[1]},'yaxis.range[0]':-1e12,'yaxis.range[1]':1e12,'yaxis2.range[0]':-1e12,'yaxis2.range[1]':1e12})`);await pause(350);
   const floors=await child.executeJavaScript(`(()=>{const d=document.querySelector('[aria-label="diffraction pattern"]'),x=d._fullLayout.xaxis.range;return ['y','y2'].map((axis,index)=>{let min=Infinity;for(const t of d.data){if(axis==='y'&&!['observed','calculated'].includes(t.name))continue;if((t.yaxis||'y')!==axis||t.visible===false||t.visible==='legendonly')continue;for(let i=0;i<t.x.length;i++)if(t.x[i]>=x[0]&&t.x[i]<=x[1]&&Number.isFinite(t.y[i]))min=Math.min(min,t.y[i]);}return {min,lower:d._fullLayout[index?'yaxis2':'yaxis'].range[0]};});})()`);
   for(const floor of floors)assert.ok(Math.abs(floor.min-floor.lower)<1e-6,'Y floor follows data within the visible X range: '+JSON.stringify(floors));
   const ceiling=await child.executeJavaScript(`(()=>{const d=document.querySelector('[aria-label="diffraction pattern"]'),x=d._fullLayout.xaxis.range;let max=-Infinity;for(const t of d.data){if(!['observed','calculated'].includes(t.name))continue;for(let i=0;i<t.x.length;i++)if(t.x[i]>=x[0]&&t.x[i]<=x[1]&&Number.isFinite(t.y[i]))max=Math.max(max,t.y[i]);}return {max,upper:d._fullLayout.yaxis.range[1]};})()`);
   assert.ok(Math.abs(ceiling.upper-ceiling.max*1.1)<1e-6,'Y zoom-out stops at 110% of visible observed/calculated maximum: '+JSON.stringify(ceiling));

 }
 await child.executeJavaScript(`Plotly.relayout(document.querySelector('[aria-label="diffraction pattern"]'),{'xaxis.range':[25,45],'yaxis.range':[0,10]}).then(()=>{const d=document.querySelector('[aria-label="diffraction pattern"]');d.__desktop.ranges={xaxis:[25,45],yaxis:[0,10]};})`);
 await child.executeJavaScript(`const d=document.querySelector('[aria-label="diffraction pattern"]');d.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,button:0}));void 0`);await pause(300);
 assert.equal(await child.executeJavaScript(`Object.keys(document.querySelector('[aria-label="diffraction pattern"]').__desktop.ranges).length`),0);
 await child.executeJavaScript(`window.fetch=window.originalFetch;void 0`);
 await runStage('repeat scale');
 const snapshot=await js('window.cifApi.rietxGuiPlot()');
 require('../src/shared/plot.ts').validatePlotSnapshot(snapshot);
 assert.equal(Object.keys(snapshot.frame.ticks).length,2);
 const toolbar=await child.executeJavaScript(`(()=>{const h=document.querySelector('header:has(.controls)');return {text:h.innerText,exportBeforeOpen:h.querySelector('.controls').firstElementChild.textContent==='Export Plot',folder:!!h.querySelector('[data-desktop-folder]')};})()`);
 assert.equal(await child.executeJavaScript(`document.querySelector('.desktop-plot-controls-body').hidden`),true,'plot controls start hidden');
 await child.executeJavaScript(`document.querySelector('[aria-label="Show plot controls"]').click()`);await pause(100);
 const controls=await child.executeJavaScript(`(()=>{const d=document.querySelector('[aria-label="diffraction pattern"]'),p=document.querySelector('.desktop-plot-controls'),r=p.getBoundingClientRect(),plot=d.getBoundingClientRect();return {groups:['.knobs'].every(s=>!!p.querySelector(s)),right:r.right,plotRight:plot.right,top:r.top,plotTop:plot.top,y3:d._fullLayout.yaxis3?{ticks:d._fullLayout.yaxis3.ticks,labels:d._fullLayout.yaxis3.showticklabels}:null,main:d._fullLayout.yaxis.showticklabels,residual:d._fullLayout.yaxis2.showticklabels};})()`);
 assert.ok(controls.groups && controls.right<=controls.plotRight && controls.top>controls.plotTop,'plot controls are grouped inside the plot');
 if(controls.y3){assert.equal(controls.y3.ticks,'');assert.equal(controls.y3.labels,false);}
 assert.equal(controls.main,true);assert.equal(controls.residual,true);
 const readoutLayout=await frameJs(`(()=>{const d=${plot},r=document.querySelector('.desktop-plot-readout'),b=r.getBoundingClientRect(),p=d.getBoundingClientRect();return {above:b.bottom<=p.top+1,left:b.left,axisLeft:p.left+d._fullLayout._size.l,wrap:getComputedStyle(r).flexWrap};})()`);
 assert.ok(readoutLayout.above && Math.abs(readoutLayout.left-readoutLayout.axisLeft)<2,'horizontal readout sits above plot at Y axis');assert.equal(readoutLayout.wrap,'nowrap');
 const fitRange=`[...document.querySelectorAll('[aria-label="Plot controls"] button')].find(b=>b.textContent.trim()==='Fit Range')`;
 assert.ok(await frameJs(`Boolean((${fitRange})?.closest('.desktop-plot-controls-header'))`),'Fit Range belongs to the plot controls header');
 const originalControlValues=await child.executeJavaScript(`Array.from(document.querySelectorAll('.desktop-plot-controls input')).map(i=>i.value)`);
 await child.executeJavaScript(`document.querySelector('[aria-label="Hide plot controls"]').click()`);await pause(100);
 assert.equal(await child.executeJavaScript(`getComputedStyle(document.querySelector('.desktop-plot-controls-body')).display`),'none');
 assert.equal(await child.executeJavaScript(`document.querySelector('[aria-label="Show plot controls"]').getAttribute('aria-expanded')`),'false');
 assert.ok(await frameJs(`Boolean((${fitRange})?.getClientRects().length && !(${fitRange}).disabled)`),'Fit Range remains usable when other plot controls are collapsed');
 await child.executeJavaScript(`document.querySelector('[aria-label="Show plot controls"]').click()`);await pause(100);
 assert.equal(await child.executeJavaScript(`getComputedStyle(document.querySelector('.desktop-plot-controls-body')).display`),'flex');
 assert.deepEqual(await child.executeJavaScript(`Array.from(document.querySelectorAll('.desktop-plot-controls input')).map(i=>i.value)`),originalControlValues,'hide/show preserves control values');
 assert.equal(await child.executeJavaScript(`document.querySelector('.desktop-cycle-toolbar input[type="checkbox"]').checked`),true,'changed-only starts enabled');
 await child.executeJavaScript(`document.querySelector('.desktop-cycle-toolbar input[type="checkbox"]').click()`);await pause(100);
 assert.equal(await child.executeJavaScript(`document.querySelector('.desktop-background-group').open`),false,'background coefficients start collapsed');
 await child.executeJavaScript(`document.querySelector('.desktop-background-group summary').click()`);await pause(100);
 assert.ok(await child.executeJavaScript(`document.querySelector('.desktop-background-group').open && document.querySelectorAll('.desktop-background-group .desktop-parameter-value').length>0`),'background coefficients expand on click');
 await child.executeJavaScript(`document.querySelector('.desktop-background-group summary').click();document.querySelector('.desktop-cycle-toolbar input[type="checkbox"]').click()`);await pause(100);
 await child.executeJavaScript(`const f=document.querySelector('.desktop-cycle-toolbar input[type="checkbox"]');if(f.checked)f.click();void 0`);await pause(100);
 const changeCells=await frameJs(`Array.from(document.querySelectorAll('[aria-label="Refinement parameter changes"] tr.desktop-parameter-value'),row=>{
   const headers=[...row.closest('table').querySelectorAll(':scope > thead th')].map(cell=>cell.textContent);
   return row.cells[headers.indexOf('After')].textContent;
 })`);
 const parameterValue=/^-?\d+\.\d{4}(?: \[(?:\d+|<1)\])?$/;
 assert.ok(changeCells.some(value=>parameterValue.test(value)),'After values show four decimals');
 assert.ok(changeCells.every(value=>value==='—'||parameterValue.test(value)),'After values support bracketed uncertainty');
 const desktopState=await child.executeJavaScript(`(()=>{const d=document.querySelector('[aria-label="diffraction pattern"]'),panel=document.querySelector('.desktop-cycle-panel');return {modebar:d._context.displayModeBar,legend:d._fullLayout.showlegend,rows:panel.querySelectorAll('tbody tr').length,header:getComputedStyle(document.querySelector('[data-desktop-export]')).fontSize};})()`);
 assert.equal(desktopState.modebar,false);assert.equal(desktopState.legend,false);assert.ok(desktopState.rows>0);assert.equal(desktopState.header,'15px');
 const dragBefore=await child.executeJavaScript(`(()=>{const p=document.querySelector('.desktop-plot-controls');return {x:p.offsetLeft,y:p.offsetTop};})()`);
 await child.executeJavaScript(`(()=>{const h=document.querySelector('.desktop-plot-controls-header'),r=h.getBoundingClientRect();h.setPointerCapture=()=>{};h.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,pointerId:1,clientX:r.left+10,clientY:r.top+10}));h.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerId:1,clientX:r.left-110,clientY:r.top+60}));h.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,pointerId:1}));})()`);await pause(100);
 const dragAfter=await child.executeJavaScript(`(()=>{const p=document.querySelector('.desktop-plot-controls');return {x:p.offsetLeft,y:p.offsetTop};})()`);
 assert.ok(dragAfter.x<dragBefore.x && dragAfter.y>dragBefore.y,'plot controls can be dragged');
 await child.executeJavaScript(`document.querySelector('.desktop-plot-controls-header').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);await pause(100);
 assert.equal(await child.executeJavaScript(`document.querySelector('.desktop-plot-controls').offsetLeft`),dragBefore.x,'double-click restores top-right default');
 const fonts=await child.executeJavaScript(`(()=>{const d=document.querySelector('[aria-label="diffraction pattern"]');return {body:getComputedStyle(document.body).fontFamily,button:getComputedStyle(document.querySelector('[data-desktop-export]')).fontFamily,plot:d._fullLayout.font.family,ticks:d._fullLayout.xaxis.tickfont.size};})()`);
 assert.ok(fonts.body.includes('Segoe UI') && fonts.button.includes('Segoe UI') && fonts.plot.includes('Segoe UI'),JSON.stringify(fonts));assert.equal(fonts.ticks,14);
 assert.ok(toolbar.folder && toolbar.exportBeforeOpen,'desktop actions are in the refinement toolbar');
 assert.ok(!toolbar.text.includes('refinement.rex'),'full work path is hidden');
 await child.executeJavaScript(`document.querySelector('[data-desktop-folder]').click()`);
 await child.executeJavaScript(`document.querySelector('[data-desktop-open-data-folder]').click()`);
 await waitFor('native Work Folder action',()=>openedFolder);
 assert.equal(openedFolder,path.dirname(sourcePath),'Work Folder opens the original data directory');
 await pause(100);
 await child.executeJavaScript(`document.querySelector('[data-desktop-export]').click()`);
 await waitFor('multiphase plot export window',()=>BrowserWindow.getAllWindows().length===2);
 assert.equal(BrowserWindow.getAllWindows().length,2,'existing plot editor opened');
 const exporter=BrowserWindow.getAllWindows().find(w=>w!==win);exporter.hide();
 const exported=await waitFor('multiphase export snapshot',()=>exporter.webContents.executeJavaScript('window.cifApi?.getPlotExport()'));
 assert.equal(Object.keys(exported.frame.ticks).length,2);
 if(process.env.CIF_SKIP_WINDOW_SCREENSHOT==='0')fs.writeFileSync(path.join(profile,'rietx-gui.png'),(await win.webContents.capturePage()).toPNG());
 const rangeDialog=`document.querySelector('[role="dialog"][aria-label="Fit Range"]')`;
 const rangeButton=name=>`[...(${rangeDialog}).querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(name)})`;
 async function fillRange(min,max) {
   await frameJs(`[["Minimum 2θ",${min}],["Maximum 2θ",${max}]].forEach(([label,value])=>{
     const input=(${rangeDialog}).querySelector('[aria-label="' + label + '"]');
     input.value=String(value);input.dispatchEvent(new Event('input',{bubbles:true}));
   });void 0`);
   await frameJs(`(${rangeButton('Set')}).click()`);
 }
 async function waitForRange(min,max) {
   await waitFor(`applied fit range ${min}–${max}`,async()=>{
     const limits=(await api('api/project')).doc.two_theta_limits;
     return limits?.[0]===min && limits?.[1]===max;
   });
 }
 await frameJs(`(${fitRange}).click()`);
 await fillRange(20.5,60);
 assert.equal(await frameJs(`(${rangeDialog}).hidden`),false,'fractional fit ranges are rejected');
 assert.match(await frameJs(`(${rangeDialog}).querySelector('[role="alert"]').textContent`),/whole numbers/);
 assert.equal((await api('api/project')).doc.two_theta_limits,null,'invalid range leaves project limits unchanged');
 await fillRange(20,60);
 await waitForRange(20,60);
 await waitFor('range editor to close and show new range',()=>frameJs(`(${rangeDialog}).hidden && /20.*60/.test((${fitRange}).title)`));
 // Run a narrowed fit, restore all channels, and repeat without double-clicking.
 const runRangeFit=()=>runStage('range regression');
 const resetFitRange=async()=>{
   await frameJs(`(${fitRange}).click()`);
   await waitFor('enabled All fit-range action',()=>frameJs(`(${rangeButton('All')}) && !(${rangeButton('All')}).disabled`));
   await frameJs(`(${rangeButton('All')}).click()`);
   await waitFor('full fit range reset',async()=>(await api('api/project')).doc.two_theta_limits===null);
   await waitFor('closed fit-range editor',()=>frameJs(`(${rangeDialog}).hidden`));
 };
 const checkRangePlot=async()=>{
   const state=await child.executeJavaScript(`(()=>{const d=document.querySelector('[aria-label="diffraction pattern"]');return {masked:d.data.find(t=>t.name==='masked')?.x.length||0,x:d._fullLayout.xaxis.range,y:d._fullLayout.yaxis.range,obs:d.data.find(t=>t.name==='observed')?.x.length,calc:d.data.find(t=>t.name==='calculated')?.x.length,manual:d.__desktop.ranges};})()`);
   assert.equal(state.masked,0,'reset removes stale gray masked points');
   assert.ok(state.obs>100 && state.calc>100,'curves remain drawn after reset and refinement');
   assert.deepEqual(state.x,startupRange.range,'fit range changes preserve the X viewport');
   assert.ok(state.y[1]>100,'Y axis does not retain an empty plot range');
   assert.equal(state.manual.yaxis,undefined,'automatic axis pins are not remembered as user zoom');
 };
 await runRangeFit();await resetFitRange();await runRangeFit();await checkRangePlot();
 // Exercise the same lifecycle through native range selection.
 await frameJs(`(${fitRange}).click()`);
 await frameJs(`[...document.querySelectorAll('[role="dialog"][aria-label="Fit Range"] .arm button')].find(b=>/range/i.test(b.textContent)).click()`);
 await waitFor('native range selection armed',()=>frameJs(`document.querySelector('[role="dialog"][aria-label="Fit Range"]').hidden && ${plot}._fullLayout.dragmode==='select'`));
 // Plotly stores selected point indices during a range drag, separately from
 // the selection rectangle; those indices must not survive a fit redraw.
 await child.executeJavaScript(`(async()=>{const d=document.querySelector('[aria-label="diffraction pattern"]'),i=d.data.findIndex(t=>t.name==='observed');await Plotly.restyle(d,{selectedpoints:[[0,1,2]]},[i]);})()`);
 assert.ok(await child.executeJavaScript(`document.querySelector('[aria-label="diffraction pattern"]')._fullData.find(t=>t.name==='observed').selectedpoints.length===3`),'range gesture leaves selected point indices');
 await frameJs(`${plot}.emit('plotly_selected',{range:{x:[25,70]}});void 0`);
 await waitForRange(25,70);
 await runRangeFit();
 assert.ok(await child.executeJavaScript(`document.querySelector('[aria-label="diffraction pattern"]')._fullData.every(t=>t.selectedpoints==null)`),'range selection cannot dim resampled points inside the fitted range');
 await resetFitRange();await runRangeFit();await checkRangePlot();
 assert.equal((await api('api/settings')).ui.theme,'system','refinement defaults to system theme');
 assert.equal(await child.executeJavaScript(`getComputedStyle(document.querySelector('header .theme')).display`),'none','theme selector is hidden');
 nativeTheme.themeSource='dark';
 await waitFor('system dark theme and plot redraw',()=>frameJs(`document.documentElement.dataset.theme==='dark' && ${plot}.layout.paper_bgcolor!=='#ffffff'`));
 nativeTheme.themeSource='light';
 await waitFor('system light theme',()=>frameJs(`document.documentElement.dataset.theme==='light'`));
 const history=await api('api/desktop/cycles');assert.ok(history.cycles.length>=3,'each completed run has a recorded cycle');
 const cycle=history.cycles[0];assert.ok(cycle.before.length && cycle.after.length && cycle.before_node && cycle.after_node);
 const values=rows=>Object.fromEntries(rows.map(r=>[r.path,{value:r.value,vary:r.vary}]));
 const restoredBefore=await api('api/desktop/cycles/restore',{id:cycle.id,side:'before'});
 assert.deepEqual(values(restoredBefore.parameters),values(cycle.before),'restore before recovers parameter values and vary flags');
 const restoredAfter=await api('api/desktop/cycles/restore',{id:cycle.id,side:'after'});
 assert.deepEqual(values(restoredAfter.parameters),values(cycle.after),'restore after recovers parameter values and vary flags');
 assert.equal((await api('api/desktop/cycles')).cycles.length,history.cycles.length,'restoring keeps later cycles');
 console.log('PASS: actual embedded GUI, two phases, real fit, validated snapshot and original Export Plot editor.');
 await monitor.close(win,monitor.records[0]);
}).then(()=>monitor.finish(),error=>monitor.finish(error));

