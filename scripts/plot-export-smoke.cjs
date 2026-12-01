const assert=require('node:assert/strict');
const {app,BrowserWindow,dialog,screen}=require('electron');
const {mkdirSync,writeFileSync,readFileSync,existsSync}=require('node:fs');
const {join,resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const root=resolve(__dirname,'..'),folder=join(root,'.tools','plot-export-test');mkdirSync(folder,{recursive:true});
app.setAppPath(root);app.setPath('userData',join(folder,'profile-'+Date.now()));app.commandLine.appendSwitch('disable-gpu');
let savePath,cancel=false,lastDefaultPath;dialog.showSaveDialog=async(...args)=>{
 const options=args.at(-1);lastDefaultPath=options.defaultPath;assert.deepEqual(options.filters.flatMap(f=>f.extensions).sort(),['csv','jpeg','jpg','pdf','png','svg','tif','tiff']);
 return {canceled:cancel,filePath:savePath};
};
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(win,expression){for(let i=0;i<200;i++){if(await win.webContents.executeJavaScript(expression))return;await pause(50);}throw Error('Timeout: '+expression);}
(async()=>{
 await import(pathToFileURL(join(root,'dist-electron/main/index.js')).href);await app.whenReady();while(!BrowserWindow.getAllWindows().length)await pause(50);
 const main=BrowserWindow.getAllWindows()[0];await wait(main,'Boolean(window.cifApi)');
 const style=(color,mode='line')=>({color,mode,width:1.5,size:2.7,legend:true,visible:true});
 const design={width:8,height:4,dpi:300,format:'png',fontSize:12,title:'Refined PXRD',xLabel:'2θ (degrees)',yLabel:'Intensity (input units)',legend:{x:.65,y:.07},curves:{observed:style('#1a1a1a','scatter'),calculated:style('#ff7f0e'),background:style('#b5793a'),difference:style('#737373'),reflections:style('#1a1a1a','ticks')}};
 const profile=Array.from({length:1001},(_,i)=>{const x=10+i*.07,y=30+300*Math.exp(-(((x-30)/.35)**2))+180*Math.exp(-(((x-55)/.6)**2)),obs=y+3*Math.sin(i);return[x,obs,y,30,obs-y];});
 const snapshot={chemicalFormula:"NaCl",refinementMethod:"lebail",design,frame:{profile,range:[10,80],ticks:{phase:[30,55]},rwp:1.2,rp:.8,rexp:1,gof:1.2},view:{x:[10,80],y:[0,350],difference:[-5,5]}};
 await main.webContents.executeJavaScript(`window.cifApi.openPlotExport(${JSON.stringify(snapshot)})`);
 const win=BrowserWindow.getAllWindows().find(w=>w!==main);await wait(win,'!!document.querySelector("[data-legend]")');
 const evaluate=async code=>{try{return await win.webContents.executeJavaScript(code);}catch(error){console.error('Failed renderer check:',code);throw error;}};
 const exportDefaults=await evaluate('window.cifApi.getPlotExport()');
 assert.equal(exportDefaults.design.width,5);assert.equal(exportDefaults.design.height,5);assert.equal(exportDefaults.design.dpi,600);assert.equal(exportDefaults.design.showYNumbers,false);assert.equal(exportDefaults.design.curves.background.visible,false);
 await evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Curve appearance…').click()`);await pause(50);
 await evaluate(`document.querySelector('[aria-label="background show curve"]').click()`);await pause(100);
 await evaluate(`document.querySelector('[aria-label="Close curve editor"]').click()`);

 assert.deepEqual(await evaluate(`[...document.querySelectorAll('[data-statistics] text')].map(text=>text.textContent)`),
   ['Rwp = 1.2%','Rp = 0.8%','Rexp = 1.0%','GoF = 1.2']);
 const statsBefore=await evaluate("document.querySelector('[data-statistics]').getAttribute('transform')");
 await evaluate(`(()=>{const g=document.querySelector('[data-statistics]'),r=g.getBoundingClientRect(),root=g.closest('[data-testid]');g.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerId:1,clientX:r.x+10,clientY:r.y+10}));root.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerId:1,clientX:r.x-40,clientY:r.y+30}));root.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,pointerId:1}));})()`);await pause(100);
 assert.notEqual(await evaluate("document.querySelector('[data-statistics]').getAttribute('transform')"),statsBefore);
 const initial=await evaluate('document.querySelector("svg").outerHTML');
 await evaluate(`document.querySelector('svg').dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:-100,clientX:900,clientY:250}))`);await pause(100);
 assert.equal(await evaluate('document.querySelector("svg").outerHTML'),initial,'Export wheel cannot zoom');
 await evaluate(`(()=>{const svg=document.querySelector('svg'),root=svg.closest('[data-testid]');svg.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerId:1,clientX:900,clientY:250}));root.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerId:1,clientX:950,clientY:290}));root.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,pointerId:1}));svg.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));})()`);await pause(100);
 assert.equal(await evaluate('document.querySelector("svg").outerHTML'),initial,'Export plot cannot pan or double-click zoom');
 const area=screen.getDisplayMatching(win.getBounds()).workArea;
 const within=()=>{const b=win.getBounds();assert.ok(b.x>=area.x&&b.y>=area.y&&b.x+b.width<=area.x+area.width&&b.y+b.height<=area.y+area.height,JSON.stringify({b,area}));};
 const vertical=await evaluate(`(()=>{const panel=document.querySelector('.plot-export-controls').getBoundingClientRect(),preview=document.querySelector('.plot-export-preview').getBoundingClientRect();const inputs=['Width (inches)','Height (inches)','Resolution (dpi)','Export format'].map(label=>document.querySelector('[aria-label="'+label+'"]').getBoundingClientRect());return {left:panel.right<=preview.left,stacked:inputs.every((r,i)=>i===0||r.top>=inputs[i-1].bottom),ratio:Math.abs(preview.width/panel.width-9)<.05};})()`);
 assert.deepEqual(vertical,{left:true,stacked:true,ratio:true});
 const saveLayout=await evaluate(`(()=>{const full=Array.from(document.querySelectorAll('.export-size-row button')).find(b=>b.textContent==='Full pattern');return {afterFull:full.nextElementSibling?.textContent==='Save plot…',header:!!document.querySelector('.export-heading')};})()`);
 assert.deepEqual(saveLayout,{afterFull:true,header:false});
 within();win.setSize(area.width+500,area.height+500);await pause(100);within();
 win.setSize(Math.min(1000,area.width),Math.min(700,area.height));await pause(100);within();
 assert.equal(await evaluate('document.documentElement.scrollHeight>innerHeight||document.documentElement.scrollWidth>innerWidth'),false,'Editor fits resized window');
 assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('[data-x-tick] text')).map(t=>t.textContent)`),['10','20','30','40','50','60','70','80']);
 const inputValue=async(label,value)=>{await evaluate(`(()=>{const input=document.querySelector('[aria-label="${label}"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'${value}');input.dispatchEvent(new Event('input',{bubbles:true}));})()`);await pause(100);};
 assert.equal(await evaluate(`!!document.getElementById('export-tab-Axes')`),false);
 const sourceCurve=await evaluate(`document.querySelector('[data-curve="calculated"] path').getAttribute('d')`);
 await evaluate(`document.querySelector('[data-edit-axis="y"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
 await inputValue('Plot Y minimum',-10);await inputValue('Plot Y maximum',200);
 assert.equal(await evaluate(`document.querySelector('[aria-label="Plot Y maximum"]').value`),'200');

 assert.notEqual(await evaluate(`document.querySelector('[data-curve="calculated"] path').getAttribute('d')`),sourceCurve);
 await evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Source Y range').click()`);await pause(100);
 assert.equal(await evaluate(`document.querySelector('[data-curve="calculated"] path').getAttribute('d')`),sourceCurve);
 await evaluate(`document.querySelector('[aria-label="Close axis range editor"]').click()`);
 await evaluate(`document.querySelector('[data-edit-axis="x"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
 await inputValue('Plot X minimum',25);await inputValue('Plot X maximum',60);
 await evaluate(`document.querySelector('[aria-label="Plot X maximum"]').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
 assert.equal(await evaluate(`!!document.querySelector('[role="dialog"]')`),false);
 assert.equal(await evaluate(`Array.from(document.querySelectorAll('button')).some(b=>/Apply [XY] range/.test(b.textContent))`),false);
 const rangeTicks=await evaluate(`Array.from(document.querySelectorAll('[data-x-tick] text')).map(e=>Number(e.textContent))`);
 assert.ok(rangeTicks.length>0&&rangeTicks.every(x=>x>=25&&x<=60),'X range controls crop plot ticks');
 await evaluate(`document.querySelector('[data-edit-axis="x"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
 await inputValue('Plot X minimum',70);
 assert.ok(await evaluate(`document.querySelector('[role="alert"]').textContent.includes('minimum')`));
 await evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Full pattern').click()`);await pause(100);
 assert.equal(await evaluate(`document.querySelector('[aria-label="Plot X minimum"]').value`),'10');
 await evaluate(`document.querySelector('[aria-label="Close axis range editor"]').click()`);
 assert.equal(await evaluate(`!!document.getElementById('export-tab-Ticks')`),false);
 await evaluate(`document.querySelector('[data-edit-axis="x"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
 await inputValue('Major interval (°)',20);await inputValue('Labels between majors',1);
 await inputValue('X minor ticks',2);
 assert.ok(await evaluate(`document.querySelectorAll('[data-minor-tick="x"]').length>0`));
 await evaluate(`document.querySelector('[aria-label="Close axis range editor"]').click()`);
 assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('[data-x-tick="major"] text')).map(t=>t.textContent)`),['20','40','60','80']);
 assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('[data-x-tick="intermediate"] text')).map(t=>t.textContent)`),['10','30','50','70']);
 for(const [width,height] of [[1400,850],[1000,700],[800,500]]) {
    win.setSize(Math.min(width,area.width),Math.min(height,area.height));await pause(200);
    for(const tab of ['Size & file']) {
      const layout=await evaluate(`(()=>{const controls=document.querySelector('.export-settings-body');const save=Array.from(document.querySelectorAll('button')).find(b=>b.textContent.startsWith('Save plot'));save.scrollIntoView({block:'nearest'});return {page:document.documentElement.scrollHeight<=innerHeight&&document.documentElement.scrollWidth<=innerWidth,panel:controls.scrollWidth<=controls.clientWidth,save:save.getBoundingClientRect().bottom<=innerHeight};})()`);
      assert.deepEqual(layout,{page:true,panel:true,save:true},width+'x'+height+' '+tab);
    }
  }
  win.setSize(Math.min(1000,area.width),Math.min(700,area.height));await pause(200);
 assert.equal(await evaluate(`document.querySelector('[role=tab]').textContent`),'Export Plot');
  const stage=await evaluate(`(()=>{const r=document.querySelector('.plot-export-stage').getBoundingClientRect();return [r.width,r.height]})()`);
 const assertPreviewFits=async()=>{
   const bounds=await evaluate(`(()=>{const stage=document.querySelector('.plot-export-stage').getBoundingClientRect(),svg=document.querySelector('.plot-export-stage svg').getBoundingClientRect();return {fits:svg.top>=stage.top-1&&svg.left>=stage.left-1&&svg.bottom<=stage.bottom+1&&svg.right<=stage.right+1,height:svg.height,width:svg.width};})()`);
   assert.ok(bounds.fits&&bounds.height>0&&bounds.width>0,'Entire SVG must fit preview: '+JSON.stringify(bounds));
 };
 await assertPreviewFits();

 await inputValue('Width (inches)',5);await inputValue('Height (inches)',5);await assertPreviewFits();
 await inputValue('Width (inches)',4);await inputValue('Height (inches)',12);await assertPreviewFits();
 assert.deepEqual(await evaluate(`(()=>{const r=document.querySelector('.plot-export-stage').getBoundingClientRect();return [r.width,r.height]})()`),stage,'Aspect-ratio changes do not resize preview area');
 await inputValue('Width (inches)',8);await inputValue('Height (inches)',4);await assertPreviewFits();
 await evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Full pattern').click()`);await pause(100);
 await evaluate(`document.querySelector('[data-curve-label="calculated"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
 await inputValue('Edit curve label','Cancelled label');
 await evaluate(`document.querySelector('[aria-label="Edit curve label"]').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
 assert.equal(await evaluate(`document.querySelector('[data-legend]').textContent.includes('Cancelled label')`),false);
 await evaluate(`document.querySelector('[data-curve-label="calculated"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
 await inputValue('Edit curve label','Custom calculated');
 await evaluate(`document.querySelector('[aria-label="Edit curve label"]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))`);
 await pause(100);
 assert.equal(await evaluate(`document.querySelector('[data-curve-label="calculated"]').textContent`),'Custom calculated');
 assert.ok(await evaluate(`document.querySelector('[data-legend]').textContent.includes('Custom calculated')`));
 for(const [field,inputName,value] of [['xLabel','Edit X axis label','Custom X'],['yLabel','Edit Y axis label','Custom Y'],['title','Edit plot title','Custom title']]){
   await evaluate(`document.querySelector('[data-plot-label="${field}"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
   await inputValue(inputName,value);
   await evaluate(`document.querySelector('[aria-label="${inputName}"]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))`);
   await pause(50);
   assert.equal(await evaluate(`document.querySelector('[data-plot-label="${field}"]').textContent`),value);
 }
 assert.equal(await evaluate(`!!document.getElementById('export-tab-Fonts')`),false);
 for(const selector of ['[data-plot-label="title"]','[data-plot-label="xLabel"]','[data-curve-label="calculated"]','[data-statistics]']){
   await evaluate(`document.querySelector('${selector}').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
   await evaluate(`(()=>{const select=document.querySelector('[aria-label="Text font"]');select.value='Times New Roman';select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
   await inputValue('Text font size',18);
   await evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Done').click()`);await pause(80);
 }
 assert.equal(await evaluate(`document.querySelector('[data-plot-label="title"]').getAttribute('font-family')`),'Times New Roman');
 await evaluate(`document.querySelector('[data-edit-axis="y"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
 assert.equal(await evaluate(`!!document.querySelector('.export-settings-body [aria-label="Show Y-axis numbers"]')`),false);
 await evaluate(`document.querySelector('[aria-label="Show Y-axis numbers"]').click()`);await pause(50);
 await evaluate(`document.querySelector('[aria-label="Close axis range editor"]').click()`);await pause(50);
 for(const [selector,axis] of [['[data-edit-axis="x"]','X'],['[data-x-tick] text','X'],['[data-edit-axis="y"]','Y'],['[data-y-number="intensity"]','Y']]){
   await evaluate(`document.querySelector('${selector}').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
   assert.ok(await evaluate(`!!document.querySelector('[aria-label="Plot ${axis} minimum"]')&&!!document.querySelector('[aria-label="Axis tick font"]')`));
   await evaluate(`(()=>{const select=document.querySelector('[aria-label="Axis tick font"]');select.value='Times New Roman';select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
   await inputValue('Axis tick font size',18);
   if(axis==='Y'){
     await inputValue('Y minor ticks',2);
     assert.ok(await evaluate(`document.querySelectorAll('[data-minor-tick="y"]').length>0`));
   }
   await evaluate(`document.querySelector('[aria-label="Close axis range editor"]').click()`);await pause(50);
 }
 await evaluate(`document.querySelector('[data-edit-axis="y"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
 assert.equal(await evaluate(`!!document.querySelector('.export-settings-body [aria-label="Show Y-axis numbers"]')`),false);
 await evaluate(`document.querySelector('[aria-label="Show Y-axis numbers"]').click()`);await pause(50);
 await evaluate(`document.querySelector('[aria-label="Close axis range editor"]').click()`);await pause(50);

 for(const group of ['data-axis-font','data-tick-font','data-legend','data-statistics']){
   assert.equal(await evaluate(`document.querySelector('[${group}]').getAttribute('font-family')`),'Times New Roman');
   assert.equal(await evaluate(`document.querySelector('[${group}]').getAttribute('font-size')`),'18');
 }
 assert.equal(await evaluate(`!!document.getElementById('export-panel-Statistics')`),false);
 await evaluate(`document.querySelector('[data-statistics]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
 await evaluate(`document.querySelector('[aria-label="Show fit statistics"]').click()`);await pause(50);
 await evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Done').click()`);await pause(50);
 assert.ok(await evaluate(`!!document.querySelector('[data-statistics-placeholder]')`));
 await evaluate(`document.querySelector('[data-statistics-placeholder]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
 await evaluate(`document.querySelector('[aria-label="Show fit statistics"]').click()`);await pause(50);
 await evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Done').click()`);await pause(50);
 assert.equal(await evaluate(`!!document.querySelector('[data-statistics-placeholder]')`),false);
 const oldLegend=await evaluate('document.querySelector("[data-legend]").getAttribute("transform")');
 await evaluate(`(()=>{const g=document.querySelector('[data-legend]'),r=g.getBoundingClientRect(),root=g.closest('[data-testid]');g.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerId:1,clientX:r.x+10,clientY:r.y+10}));root.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerId:1,clientX:r.x-70,clientY:r.y+50}));root.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,pointerId:1}));})()`);await pause(100);
 assert.notEqual(await evaluate('document.querySelector("[data-legend]").getAttribute("transform")'),oldLegend,'Whole legend moves');
 assert.equal(await evaluate(`!!document.getElementById('export-tab-Legend')`),false);
 await evaluate(`document.querySelector('[data-curve-label="background"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
 await evaluate(`document.querySelector('[aria-label="Show curve label in legend"]').click()`);await pause(100);
 await evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Done').click()`);await pause(50);
 assert.equal(await evaluate(`document.querySelector('[data-legend]').textContent.includes('Background')`),false);
 assert.equal(await evaluate(`!!document.querySelector('[data-curve=background]')`),true);
 await evaluate(`document.querySelector('[data-curve="background"] path').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
 await evaluate(`document.querySelector('[aria-label="background show legend"]').click()`);await pause(100);
 await evaluate(`document.querySelector('[aria-label="Close curve editor"]').click()`);await pause(50);
 assert.equal(await evaluate(`document.querySelector('[data-legend]').textContent.includes('Background')`),true);
 assert.equal(await evaluate(`!!document.getElementById('export-tab-Curves')`),false);
 await evaluate(`document.querySelector('[data-curve="calculated"] path').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
 await inputValue('calculated thickness',2.5);
 await inputValue('calculated color','#127834');
 await evaluate(`document.querySelector('[aria-label="calculated show curve"]').click()`);await pause(50);
 assert.equal(await evaluate(`!!document.querySelector('[data-curve="calculated"]')`),false);
 await evaluate(`document.querySelector('[aria-label="calculated show curve"]').click()`);await pause(50);
 await evaluate(`(()=>{const s=document.querySelector('[aria-label="calculated style"]');s.value='scatter';s.dispatchEvent(new Event('change',{bubbles:true}));})()`);await pause(100);
 assert.equal(await evaluate(`!!document.querySelector('[data-curve=calculated] circle')`),true);
 assert.equal(await evaluate(`document.querySelector('[data-curve=calculated] circle').getAttribute('stroke-width')`),'2.5');
 assert.equal(await evaluate(`document.querySelector('[data-curve=calculated] circle').getAttribute('fill')`),'#127834');
 await evaluate(`document.querySelector('[aria-label="Close curve editor"]').click()`);
 await evaluate(`document.querySelector('[data-curve-label="calculated"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
 await evaluate(`(()=>{const input=document.querySelector('[aria-label="Edit curve label"]');input.setSelectionRange(0,6);input.dispatchEvent(new KeyboardEvent('keydown',{key:'+',ctrlKey:true,bubbles:true}));})()`);await pause(50);
 await evaluate(`(()=>{const input=document.querySelector('[aria-label="Edit curve label"]');input.setSelectionRange(7,17);input.dispatchEvent(new KeyboardEvent('keydown',{key:'-',ctrlKey:true,bubbles:true}));})()`);await pause(50);
 await evaluate(`document.querySelector('[aria-label="Edit curve label"]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))`);await pause(50);
 assert.equal(await evaluate(`document.querySelector('[data-curve-label="calculated"] [baseline-shift="sub"]').textContent`),'Custom');
 assert.equal(await evaluate(`document.querySelector('[data-curve-label="calculated"] [baseline-shift="super"]').textContent`),'calculated');
 await evaluate(`document.querySelector('[data-plot-label="title"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
 await evaluate(`(()=>{const input=document.querySelector('[aria-label="Edit plot title"]');input.setSelectionRange(0,6);input.dispatchEvent(new KeyboardEvent('keydown',{key:'+',ctrlKey:true,bubbles:true}));})()`);await pause(50);
 await evaluate(`(()=>{const input=document.querySelector('[aria-label="Edit plot title"]');input.setSelectionRange(7,12);input.dispatchEvent(new KeyboardEvent('keydown',{key:'-',ctrlKey:true,bubbles:true}));})()`);await pause(50);
 await evaluate(`document.querySelector('[aria-label="Edit plot title"]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))`);await pause(50);
 assert.equal(await evaluate(`document.querySelector('[data-plot-label="title"] [baseline-shift="sub"]').textContent`),'Custom');
 assert.equal(await evaluate(`document.querySelector('[data-plot-label="title"] [baseline-shift="super"]').textContent`),'title');
 await evaluate(`document.querySelector('[data-plot-label="title"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
 for(const label of ['Bold','Italic','Regular','Bold','Italic']){
   await evaluate(`(()=>{const input=document.querySelector('[aria-label="Edit plot title"]');input.focus();input.setSelectionRange(0,6);Array.from(document.querySelectorAll('[aria-label="Selected text formatting"] button')).find(b=>b.textContent==='${label}').click();})()`);await pause(50);
 }
 await evaluate(`document.querySelector('[aria-label="Edit plot title"]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))`);await pause(50);
 assert.equal(await evaluate(`document.querySelector('[data-plot-label="title"] tspan').getAttribute('font-weight')`),'bold');
 assert.equal(await evaluate(`document.querySelector('[data-plot-label="title"] tspan').getAttribute('font-style')`),'italic');
 assert.equal(await evaluate(`document.querySelector('[data-plot-label="title"] tspan').getAttribute('baseline-shift')`),'sub');



 if(process.env.CIF_SKIP_WINDOW_SCREENSHOT!=='1')writeFileSync(join(folder,'export-window.png'),(await win.webContents.capturePage()).toPNG());
 // Save the actual edited UI state, not only an IPC fixture.
 savePath=join(folder,'custom-ticks.svg');
 await evaluate(`(()=>{const select=document.querySelector('[aria-label="Export format"]');select.value='svg';select.dispatchEvent(new Event('change',{bubbles:true}));})()`);await pause(100);
 await evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Save plot…').click()`);
 await wait(win,`document.querySelector('[role=status]')?.textContent.includes('custom-ticks.svg')`);
 const customized=readFileSync(savePath,'utf8');
 assert.ok(customized.includes('font-weight="bold" font-style="italic">Custom</tspan>'));
 assert.equal((customized.match(/data-x-tick="major"/g)||[]).length,4);
 assert.equal((customized.match(/data-x-tick="intermediate"/g)||[]).length,4);
 assert.ok(customized.includes('baseline-shift="sub" font-size="75%">Custom</tspan>'));
 assert.ok(customized.includes('baseline-shift="super" font-size="75%">calculated</tspan>'));
 for(const label of ['Custom X','Custom Y'])assert.ok(customized.includes(label));
 assert.ok(customized.includes('width="8in" height="4in"'));
 for(const format of ['png','jpg','tiff','svg','pdf']){savePath=join(folder,'plot.'+format);const chosen={...design,format:'png'};const saved=await evaluate(`window.cifApi.savePlotExport(${JSON.stringify(chosen)},${JSON.stringify(snapshot.view)})`);assert.equal(saved,savePath);assert.ok(existsSync(savePath));const bytes=readFileSync(savePath);assert.ok(bytes.length>1000);const signature={png:[137,80,78,71],jpg:[255,216],tiff:[73,73,42,0],svg:[60,115,118,103],pdf:[37,80,68,70]}[format];assert.deepEqual([...bytes.subarray(0,signature.length)],signature);console.log(format+' selected from Save dialog while editor stays on PNG: passed');}
 savePath=join(folder,'NaCl_LeBail_Result.csv');
 await evaluate(`(()=>{const select=document.querySelector('[aria-label="Export format"]');select.value='csv';select.dispatchEvent(new Event('change',{bubbles:true}));})()`);await pause(100);
 await evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.startsWith('Save plot')).click()`);
 await wait(win,`document.querySelector('[role=status]')?.textContent.includes('NaCl_LeBail_Result.csv')`);
 assert.ok(lastDefaultPath.endsWith('Custom title.csv'),lastDefaultPath); // Current title-based filename policy.
 const csv=readFileSync(savePath,'utf8').trimEnd().split('\r\n');assert.equal(csv.length,1002);
 assert.equal(csv[0],'2theta,Experimental,Calculated,Difference,Background,Bragg Refelctions');
 assert.deepEqual(csv[1].split(',').map(Number),[...profile[0].slice(0,3),profile[0][4],profile[0][3],30]);
 console.log('CSV data, exact column order and current title-based filename passed');
 // Navigator uses the same renderer for preview, vector PDF and raster PNG.
 const navDesign={...design,simulatedPattern:true,showStatistics:false,simulatedCurves:[{key:'sim0',label:'EuO Virtual'},{key:'sim1',label:'Prototype'}],curves:{...design.curves,sim0:style('#0000ff'),sim1:style('#16803c')},bragg:{phase:'EuO Virtual',color:'#526d82',reflections:[{hkl:'1 0 0',twoTheta:30,d:2.976,intensity:.1},{hkl:'0 1 0',twoTheta:30,d:2.976,intensity:100},{hkl:'2 0 0',twoTheta:50,d:1.818,intensity:35}],labelHkls:['1 0 0','2 0 0'],selection:{hkl:'1 0 0',twoTheta:30,d:2.976,intensity:.1,peakTwoTheta:30,peakIntensity:100,yOffset:0}}};
 const navSnapshot={design:navDesign,frame:{...snapshot.frame,simulatedProfiles:{sim0:profile.map(r=>[r[0],r[2]]),sim1:profile.map(r=>[r[0],r[2]*.5])},ticks:{}},view:snapshot.view};
 await main.webContents.executeJavaScript(`window.cifApi.openPlotExport(${JSON.stringify(navSnapshot)})`);
 const navWindow=BrowserWindow.getAllWindows().find(w=>w!==main&&w!==win);
 await wait(navWindow,`!!document.querySelector('[data-role="pxrd-hkl-selection"]')`);
 assert.equal(await navWindow.webContents.executeJavaScript(`document.querySelectorAll('[data-role="pxrd-bragg-tick"]').length`),3);
 assert.equal(await navWindow.webContents.executeJavaScript(`document.querySelectorAll('[data-role="pxrd-hkl-label"]').length`),1);
 assert.equal(await navWindow.webContents.executeJavaScript(`document.querySelectorAll('[data-role="pxrd-hkl-family-label"]').length`),1);
 for(const format of ['svg','png','pdf']){
  savePath=join(folder,'navigator-highlight.'+format);
  const result=await navWindow.webContents.executeJavaScript(`window.cifApi.savePlotExport(${JSON.stringify({...navDesign,format})},${JSON.stringify(snapshot.view)})`);
  assert.equal(result,savePath);const bytes=readFileSync(savePath);assert.ok(bytes.length>1000);
  if(format==='svg'){const text=bytes.toString('utf8');assert.equal((text.match(/data-role="pxrd-bragg-tick"/g)||[]).length,3);assert.equal((text.match(/data-role="pxrd-hkl-label"/g)||[]).length,1);assert.equal((text.match(/data-role="pxrd-hkl-family-label"/g)||[]).length,1);assert.ok(text.includes('(1 0 0)')&&text.includes('(2 0 0)'));assert.ok(text.includes('data-curve="sim0"'));assert.ok(text.includes('data-curve="sim1"'));}
  else assert.deepEqual([...bytes.subarray(0,4)],format==='png'?[137,80,78,71]:[37,80,68,70]);
 }
 console.log('Navigator selected-phase ticks, one HKL highlight/label, all curves and actual SVG/PNG/PDF exports passed.');
 if(process.env.CIF_NARROW_SNAPSHOT){
  const narrow=JSON.parse(readFileSync(process.env.CIF_NARROW_SNAPSHOT,'utf8'));
  const strip=narrow.design.braggPhases?.[0]??narrow.design.bragg;
  assert.ok(narrow.frame.simulatedProfiles.sim0.length>3751);assert.ok(strip.selection);
  const existing=new Set(BrowserWindow.getAllWindows());
  await main.webContents.executeJavaScript(`window.cifApi.openPlotExport(${JSON.stringify(narrow)})`);
  const narrowWindow=BrowserWindow.getAllWindows().find(w=>!existing.has(w));
  await wait(narrowWindow,`!!document.querySelector('[data-role="pxrd-hkl-label"]')`);
  const retained=await narrowWindow.webContents.executeJavaScript('window.cifApi.getPlotExport()');
  assert.deepEqual(retained.frame.simulatedProfiles,narrow.frame.simulatedProfiles,'export must not resample .001-degree data');
  for(const format of ['svg','png','pdf']){
   savePath=join(folder,'narrow-001.'+format);
   await narrowWindow.webContents.executeJavaScript(`window.cifApi.savePlotExport(${JSON.stringify({...retained.design,format})},${JSON.stringify(retained.view)})`);
   const bytes=readFileSync(savePath);assert.ok(bytes.length>1000);
   if(format==='svg'){const text=bytes.toString('utf8');assert.equal((text.match(/data-role="pxrd-bragg-tick"/g)||[]).length,strip.reflections.length);assert.equal((text.match(/data-role="pxrd-hkl-label"/g)||[]).length,1);}
   else assert.deepEqual([...bytes.subarray(0,4)],format==='png'?[137,80,78,71]:[37,80,68,70]);
  }
  console.log('Actual 0.001-degree adaptive simulation, all Bragg reflections, selected HKL and unchanged source grids passed SVG/PNG/PDF export.');
 }
 if(process.env.CIF_MULTIPHASE_SNAPSHOT){
  const exported=JSON.parse(readFileSync(process.env.CIF_MULTIPHASE_SNAPSHOT,'utf8'));
  const phases=exported.design.braggPhases;
  assert.deepEqual(phases.map(row=>row.phase),['B2Eu6S14Si2','B2Eu1S4']);
  assert.deepEqual(phases.map(row=>row.color),['#0000ff','#16803c']);
  const existing=new Set(BrowserWindow.getAllWindows());
  await main.webContents.executeJavaScript(`window.cifApi.openPlotExport(${JSON.stringify(exported)})`);
  const phaseWindow=BrowserWindow.getAllWindows().find(w=>!existing.has(w));
  await wait(phaseWindow,`document.querySelectorAll('[data-bragg-curve]').length===2`);
  const readRows=()=>phaseWindow.webContents.executeJavaScript(`[...document.querySelectorAll('[data-bragg-curve]')].map(row=>{
   const ticks=row.querySelectorAll('[data-role="pxrd-bragg-tick"] line');
   return {key:row.dataset.braggCurve,count:ticks.length,color:ticks[0].getAttribute('stroke'),y:ticks[0].getAttribute('y1')};
  })`);
  const rows=await readRows();
  const counts=phases.map(row=>row.reflections.filter(r=>r.twoTheta>=exported.view.x[0]&&r.twoTheta<=exported.view.x[1]).length);
  assert.deepEqual(rows.map(({key,count,color})=>({key,count,color})),phases.map((row,i)=>({key:row.curveKey,count:counts[i],color:row.color})));
  assert.notEqual(rows[0].y,rows[1].y);
  for(const [format,signature] of Object.entries({png:[137,80,78,71],jpg:[255,216],tiff:[73,73,42,0],svg:[60,115,118,103],pdf:[37,80,68,70]})){
   savePath=join(folder,'real-multiphase.'+format);
   const saved=await phaseWindow.webContents.executeJavaScript(`window.cifApi.savePlotExport(${JSON.stringify({...exported.design,format})},${JSON.stringify(exported.view)})`);
   assert.equal(saved,savePath);
   const bytes=readFileSync(savePath);
   assert.deepEqual([...bytes.subarray(0,signature.length)],signature);
   if(format==='svg'){
    const svg=bytes.toString('utf8');
    assert.equal((svg.match(/data-role="pxrd-bragg-tick"/g)||[]).length,counts[0]+counts[1]);
    for(const row of rows)assert.ok(svg.includes(`data-bragg-curve="${row.key}"`)&&svg.includes(`y1="${row.y}"`)&&svg.includes(`stroke="${row.color}"`));
   }
  }
  console.log('Real B2Eu6S14Si2/B2EuS4 Bragg rows, positions and colors passed SVG/PDF/PNG/JPG/TIFF export.');
 }
 cancel=true;assert.equal(await evaluate(`window.cifApi.savePlotExport(${JSON.stringify(design)},${JSON.stringify(snapshot.view)})`),null);
 await assert.rejects(evaluate(`window.cifApi.savePlotExport(${JSON.stringify({...design,dpi:1200,width:24,height:18})},${JSON.stringify(snapshot.view)})`),/megapixels/);
 console.log('Fixed export preview, screen bounds, tick controls, aspect-ratio changes, legend drag/hide/restore, styles and all exports passed.');app.exit(0);
})().catch(e=>{console.error(e);app.exit(1);});
