const {app,BrowserWindow,shell,nativeTheme}=require('electron');
let openedFolder; shell.openPath=async folder=>{openedFolder=folder;return '';};
const fs=require('node:fs');const path=require('node:path');const assert=require('node:assert/strict');const ts=require('typescript');
const root=path.resolve(__dirname,'..');
app.setAppPath(root);app.setPath('userData',fs.mkdtempSync(path.join(require('node:os').tmpdir(),'cif-gui-ui-')));
app.commandLine.appendSwitch('disable-gpu');
nativeTheme.themeSource='light';
require.extensions['.ts']=(module,p)=>module._compile(ts.transpileModule(fs.readFileSync(p,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,p);
const fixture=JSON.parse(fs.readFileSync(process.env.CIF_GUI_FIXTURE,'utf8'));
require('../src/main/refinement.ts').getExperimental=()=>({id:'test',fileName:'test.xy',folder:'',points:fixture.points.map(p=>({twoTheta:p[0],intensity:p[1]}))});
require('../src/main/rietxGui.ts').registerRietxGui(async id=>({text:fixture.phases[id-1].text,warnings:[]}));
require('../src/main/plotExport.ts').registerPlotExportHandlers(path.join(root,'dist-electron/main'));
const pause=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
 const win=new BrowserWindow({width:1500,height:950,show:false,webPreferences:{preload:path.join(root,'dist-electron/preload/index.cjs'),contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
 const js=code=>win.webContents.executeJavaScript(code);
 await win.loadFile(path.join(root,'dist/index.html'),{query:{view:'refinement',entryId:'1',entryIds:'1,2',method:process.env.CIF_GUI_METHOD||'rietveld',experimentalId:'test',wavelength:'1.5406'}});
 let url;
 for(let i=0;i<600;i++){url=await js(`document.querySelector('iframe')?.src`);if(url)break;await pause(100);}
 assert.ok(url,await js('document.body.innerText'));
 assert.ok(!await js(`document.body.innerText.includes('Refine your selected phases together')`),'refinement opens automatically without the welcome screen');
 const api=async(route,body)=>{const r=await fetch(url+route,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});const d=await r.json();assert.ok(r.ok,JSON.stringify(d));return d;};
 await pause(2000);
 const child=win.webContents.mainFrame.frames.find(f=>f.url.startsWith(url));assert.ok(child,'embedded GUI loaded');
 const text=await child.executeJavaScript('document.body.innerText');assert.match(text,/Parameters/);assert.match(text,/History/);assert.match(text,/Model/);
 for(let i=0;i<100&&!await child.executeJavaScript(`!!document.querySelector('[aria-label="diffraction pattern"]')?.__desktop`);i++)await pause(100);
 assert.ok(await child.executeJavaScript(`!!window.Plotly.__desktopPlot`),'desktop plot adapter installed');
 assert.equal((await api('api/project')).n_phases,2);
 const startupRange=await child.executeJavaScript(`(async()=>{const d=document.querySelector('[aria-label="diffraction pattern"]'),s=d.__desktop,data=s.baseData,layout=s.baseLayout,config=s.config;delete s.xBounds;s.ranges={};await Plotly.react(d,[],{...layout,xaxis:{...layout.xaxis,range:[-1,6],autorange:false}},config);const emptyBounds=s.xBounds;await Plotly.react(d,data,layout,config);return {emptyBounds,range:d._fullLayout.xaxis.range,min:Math.min(...data.find(t=>t.name==='observed').x),max:Math.max(...data.find(t=>t.name==='observed').x)};})()`);
 assert.equal(startupRange.emptyBounds,undefined,'loading plot cannot establish zoom limits');
 assert.deepEqual(startupRange.range,[startupRange.min,startupRange.max],'initial X axis matches experimental data without padding');
 await api('api/run',{kind:'stage',stage:{name:'scale',turn_on:['phases.*.scale'],max_iter:3}});
 for(let i=0;i<600;i++){const s=await api('api/run/state');if(s.state==='idle'){assert.ok(!s.run.error,JSON.stringify(s));break;}await pause(100);}
 await pause(1000);
 assert.deepEqual(await child.executeJavaScript(`document.querySelector('[aria-label="diffraction pattern"]')._fullLayout.xaxis.range`),startupRange.range,'Run preserves the full X range');
 const live=await api('api/desktop/live');assert.ok(live.revision>0,'real solver evaluations captured');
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
 await pause(700);
 assert.equal(await child.executeJavaScript(`document.querySelector('[aria-label="diffraction pattern"]').dataset.liveRevision`),String(live.revision+100));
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
 await pause(700);
 assert.equal(await child.executeJavaScript(`document.querySelector('[aria-label="diffraction pattern"]').dataset.liveRun`),String(repeatFrame.run_id));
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
 for(let repeat=0;repeat<2;repeat++){
   await api('api/run',{kind:'stage',stage:{name:'repeat scale',turn_on:['phases.*.scale'],max_iter:3}});
   for(let i=0;i<600;i++){const s=await api('api/run/state');if(s.state==='idle'){assert.ok(!s.run.error,JSON.stringify(s));break;}await pause(50);}
   const repeated=await api('api/desktop/live');
   for(let i=0;i<100;i++){if(await child.executeJavaScript(`document.querySelector('[aria-label="diffraction pattern"]').dataset.completedRun===${JSON.stringify(String(repeated.run_id))}`))break;await pause(100);}
   assert.equal(await child.executeJavaScript(`document.querySelector('[aria-label="diffraction pattern"]').dataset.completedRun`),String(repeated.run_id),'completed short repeat run reaches plot');
 }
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
 const readoutLayout=await child.executeJavaScript(`(()=>{const d=document.querySelector('[aria-label="diffraction pattern"]'),r=document.querySelector('.desktop-plot-readout'),b=r.getBoundingClientRect(),p=d.getBoundingClientRect();return {above:b.bottom<=p.top+1,left:b.left,axisLeft:p.left+d._fullLayout._size.l,wrap:getComputedStyle(r).flexWrap,border:getComputedStyle(document.querySelector('.desktop-plot-strip .protocol')).borderTopWidth};})()`);
 assert.ok(readoutLayout.above && Math.abs(readoutLayout.left-readoutLayout.axisLeft)<2,'horizontal readout sits above plot at Y axis');assert.equal(readoutLayout.wrap,'nowrap');assert.equal(readoutLayout.border,'0px');
 const rangeRow=await child.executeJavaScript(`(()=>{const r=document.querySelector('.desktop-plot-strip .readout').getBoundingClientRect(),p=document.querySelector('.desktop-plot-strip .protocol'),b=p.getBoundingClientRect();return {after:b.left>=r.right,aligned:Math.abs((b.top+b.bottom)/2-(r.top+r.bottom)/2)<2,wrap:getComputedStyle(p).flexWrap};})()`);
 assert.ok(rangeRow.after && rangeRow.aligned,'fitted range follows cursor readouts in the same horizontal row');assert.equal(rangeRow.wrap,'nowrap');
 const originalControlValues=await child.executeJavaScript(`Array.from(document.querySelectorAll('.desktop-plot-controls input')).map(i=>i.value)`);
 await child.executeJavaScript(`document.querySelector('[aria-label="Hide plot controls"]').click()`);await pause(100);
 assert.equal(await child.executeJavaScript(`getComputedStyle(document.querySelector('.desktop-plot-controls-body')).display`),'none');
 assert.equal(await child.executeJavaScript(`document.querySelector('[aria-label="Show plot controls"]').getAttribute('aria-expanded')`),'false');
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
 const changeCells=await child.executeJavaScript(`Array.from(document.querySelectorAll('.desktop-parameter-scroll tr.desktop-parameter-value')).map(row=>row.cells[3].textContent)`);
 assert.ok(changeCells.some(value=>/^-?\d+\.\d{4}$/.test(value)),'parameter changes show four decimal places');
 assert.ok(changeCells.every(value=>value==='—'||/^-?\d+\.\d{4}$/.test(value)),'all displayed changes use compact precision');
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
 for(let i=0;i<50&&!openedFolder;i++)await pause(100);
 const project=await api('api/project');assert.equal(openedFolder,fs.statSync(project.path).isDirectory()?project.path:path.dirname(project.path),'Work Folder opens current project directory');
 await pause(100);
 await child.executeJavaScript(`document.querySelector('[data-desktop-export]').click()`);
 for(let i=0;i<100&&BrowserWindow.getAllWindows().length<2;i++)await pause(100);
 assert.equal(BrowserWindow.getAllWindows().length,2,'existing plot editor opened');
 const exporter=BrowserWindow.getAllWindows().find(w=>w!==win);exporter.hide();
 await pause(1000);if(process.env.CIF_SKIP_WINDOW_SCREENSHOT!=='1'){fs.mkdirSync(path.join(root,'build'),{recursive:true});fs.writeFileSync(path.join(root,'build/rietx-gui.png'),(await win.webContents.capturePage()).toPNG());}
 await child.executeJavaScript(`document.querySelector('.desktop-fit-range-button').click()`);await pause(100);
 await child.executeJavaScript(`(()=>{const editor=document.querySelector('.desktop-fit-range-editor'),inputs=editor.querySelectorAll('input');inputs[0].value='20.5';inputs[0].dispatchEvent(new Event('input',{bubbles:true}));Array.from(editor.querySelectorAll('button')).find(b=>b.textContent==='Set').click();})()`);await pause(100);
 assert.equal(await child.executeJavaScript(`document.querySelector('.desktop-fit-range-editor').hidden`),false,'fractional fit ranges are rejected');
 await child.executeJavaScript(`(async()=>{const editor=document.querySelector('.desktop-fit-range-editor'),inputs=editor.querySelectorAll('input');[20,60].forEach((v,i)=>{inputs[i].value=String(v);inputs[i].dispatchEvent(new Event('input',{bubbles:true}));});await new Promise(r=>setTimeout(r,30));Array.from(editor.querySelectorAll('button')).find(b=>b.textContent==='Set').click();})()`);await pause(600);
 assert.equal(await child.executeJavaScript(`document.querySelector('.desktop-fit-range-editor').hidden`),true,'integer range editor closes after applying');
 assert.match(await child.executeJavaScript(`document.querySelector('.desktop-fit-range-button').title`),/20.*60/,'hover shows the fitted range');
 assert.deepEqual((await api('api/project')).doc.two_theta_limits,[20,60],'integer fit range is applied to the refinement project');
 // Run a narrowed fit, restore all channels, and repeat without double-clicking.
 const runRangeFit=async()=>{
   await api('api/run',{kind:'stage',stage:{name:'range regression',turn_on:['phases.*.scale'],max_iter:3}});
   for(let i=0;i<600;i++){const s=await api('api/run/state');if(s.state==='idle'){assert.ok(!s.run.error,JSON.stringify(s));break;}await pause(50);}
   await pause(1000);
 };
 const resetFitRange=async()=>{
   for(let i=0;i<100;i++){if(await child.executeJavaScript(`Array.from(document.querySelector('.desktop-fit-range-editor').querySelectorAll('button')).some(b=>b.textContent==='All'&&!b.disabled)`))break;await pause(100);}
   await child.executeJavaScript(`(()=>{document.querySelector('.desktop-fit-range-button').click();Array.from(document.querySelector('.desktop-fit-range-editor').querySelectorAll('button')).find(b=>b.textContent==='All').click();})()`);
   await pause(500);
   assert.equal((await api('api/project')).doc.two_theta_limits,null);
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
 await child.executeJavaScript(`(()=>{const p=document.querySelector('.protocol');Array.from(p.querySelectorAll('button')).find(b=>b.textContent.includes('range')&&!b.classList.contains('desktop-fit-range-button')).click();})()`);await pause(100);
 // Plotly stores selected point indices during a range drag, separately from
 // the selection rectangle; those indices must not survive a fit redraw.
 await child.executeJavaScript(`(async()=>{const d=document.querySelector('[aria-label="diffraction pattern"]'),i=d.data.findIndex(t=>t.name==='observed');await Plotly.restyle(d,{selectedpoints:[[0,1,2]]},[i]);})()`);
 assert.ok(await child.executeJavaScript(`document.querySelector('[aria-label="diffraction pattern"]')._fullData.find(t=>t.name==='observed').selectedpoints.length===3`),'range gesture leaves selected point indices');
 await child.executeJavaScript(`document.querySelector('[aria-label="diffraction pattern"]').emit('plotly_selected',{range:{x:[25,70]}});void 0`);await pause(500);
 assert.deepEqual((await api('api/project')).doc.two_theta_limits,[25,70]);
 await runRangeFit();
 assert.ok(await child.executeJavaScript(`document.querySelector('[aria-label="diffraction pattern"]')._fullData.every(t=>t.selectedpoints==null)`),'range selection cannot dim resampled points inside the fitted range');
await resetFitRange();await runRangeFit();await checkRangePlot();
 assert.equal((await api('api/settings')).ui.theme,'system','refinement defaults to system theme');
 assert.equal(await child.executeJavaScript(`getComputedStyle(document.querySelector('header .theme')).display`),'none','theme selector is hidden');
 nativeTheme.themeSource='dark';
 for(let i=0;i<50;i++){if(await child.executeJavaScript(`document.documentElement.dataset.theme==='dark'`))break;await pause(100);}
 assert.equal(await child.executeJavaScript(`document.documentElement.dataset.theme`),'dark','system dark theme is followed');
 assert.notEqual(await child.executeJavaScript(`document.querySelector('[aria-label="diffraction pattern"]').layout.paper_bgcolor`),'#ffffff','plot follows dark theme');
 nativeTheme.themeSource='light';
 for(let i=0;i<50;i++){if(await child.executeJavaScript(`document.documentElement.dataset.theme==='light'`))break;await pause(100);}
 assert.equal(await child.executeJavaScript(`document.documentElement.dataset.theme`),'light','system light theme is followed');
 const history=await api('api/desktop/cycles');assert.ok(history.cycles.length>=3,'each completed run has a recorded cycle');
 const cycle=history.cycles[0];assert.ok(cycle.before.length && cycle.after.length && cycle.before_node && cycle.after_node);
 const values=rows=>Object.fromEntries(rows.map(r=>[r.path,{value:r.value,vary:r.vary}]));
 const restoredBefore=await api('api/desktop/cycles/restore',{id:cycle.id,side:'before'});
 assert.deepEqual(values(restoredBefore.parameters),values(cycle.before),'restore before recovers parameter values and vary flags');
 const restoredAfter=await api('api/desktop/cycles/restore',{id:cycle.id,side:'after'});
 assert.deepEqual(values(restoredAfter.parameters),values(cycle.after),'restore after recovers parameter values and vary flags');
 assert.equal((await api('api/desktop/cycles')).cycles.length,history.cycles.length,'restoring keeps later cycles');
 console.log('PASS: actual embedded GUI, two phases, real fit, validated snapshot and original Export Plot editor.');
 for(const w of BrowserWindow.getAllWindows())w.destroy();app.quit();
}).catch(e=>{console.error(e);app.exit(1);});

