const {app,BrowserWindow,dialog,nativeImage}=require('electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),ts=require('typescript');
const root=path.resolve(__dirname,'..'),folder=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'bragg-export-'));
app.setAppPath(root);app.setPath('userData',folder);app.commandLine.appendSwitch('disable-gpu');
app.on('window-all-closed',()=>{});app.on('browser-window-created',(_,win)=>win.hide());
require.extensions['.ts']=(m,p)=>m._compile(ts.transpileModule(fs.readFileSync(p,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,p);
app.whenReady().then(async()=>{
 const plot=require('../src/shared/plot.ts'),{BRAGG_COLOR}=require('../src/shared/bragg.ts');
 const snapshot=plot.simulatedPatternsSnapshot([{label:'K2S',color:'#0000ff',profile:[{twoTheta:5,intensity:0},{twoTheta:20,intensity:100},{twoTheta:40,intensity:50},{twoTheta:80,intensity:0}]}]);
 snapshot.design.bragg={phase:'K2S',color:BRAGG_COLOR,reflections:[{hkl:'1 0 0',twoTheta:20,intensity:100,d:4},{hkl:'0 1 0',twoTheta:20,intensity:80,d:4},{hkl:'2 0 0',twoTheta:40,intensity:50,d:2}],labels:[{twoTheta:20,text:'(100)',intensity:100},{twoTheta:40,text:'(200)',intensity:50}]};
 const original=JSON.stringify(snapshot.frame);
 require('../src/main/plotExport.ts').registerPlotExportHandlers(path.join(root,'dist-electron/main'));
 const html=path.join(folder,'parent.html');fs.writeFileSync(html,'<!doctype html><title>Export test</title>');
 const parent=new BrowserWindow({show:false,webPreferences:{preload:path.join(root,'dist-electron/preload/index.cjs'),contextIsolation:true,nodeIntegration:false}});
 await parent.loadFile(html);await parent.webContents.executeJavaScript(`window.cifApi.openPlotExport(${JSON.stringify(snapshot)})`);
 const child=BrowserWindow.getAllWindows().find(w=>w.id!==parent.id);assert.ok(child,'export window opened');
 const js=s=>child.webContents.executeJavaScript(s);
 const end=Date.now()+10000;while(Date.now()<end){if(await js(`document.querySelectorAll('[data-role="pxrd-bragg-tick"]').length===3`))break;await new Promise(r=>setTimeout(r,50));}
 assert.equal(await js(`document.querySelectorAll('[data-role="pxrd-bragg-tick"]').length`),3);
 assert.equal(await js(`document.querySelectorAll('[data-role="pxrd-hkl-label"]').length`),2);
 for(const format of ['svg','png','pdf']){
  const output=path.join(folder,'with-bragg.'+format);dialog.showSaveDialog=async()=>({canceled:false,filePath:output});
  const design={...snapshot.design,format,dpi:96};
  assert.equal(await js(`window.cifApi.savePlotExport(${JSON.stringify(design)},${JSON.stringify(snapshot.view)})`),output);
  const bytes=fs.readFileSync(output);assert.ok(bytes.length>100);
  if(format==='svg'){const svg=bytes.toString();assert.equal((svg.match(/data-role="pxrd-bragg-tick"/g)||[]).length,3);assert.ok(svg.includes('(100)')&&svg.includes('(200)'));}
  if(format==='pdf')assert.equal(bytes.subarray(0,4).toString(),'%PDF');
  if(format==='png'){
   const image=nativeImage.createFromBuffer(bytes),bitmap=image.toBitmap();let tickPixels=0;
   for(let i=0;i<bitmap.length;i+=4)if(bitmap[i]===130&&bitmap[i+1]===109&&bitmap[i+2]===82)tickPixels++;
   assert.ok(tickPixels>5,'native raster output contains the distinct Bragg ink');
  }
 }
 const output=path.join(folder,'hkl-off.svg');dialog.showSaveDialog=async()=>({canceled:false,filePath:output});
 const off={...snapshot.design,format:'svg',bragg:{...snapshot.design.bragg,labels:[]}};
 await js(`window.cifApi.savePlotExport(${JSON.stringify(off)},${JSON.stringify(snapshot.view)})`);
 const svg=fs.readFileSync(output,'utf8');assert.equal((svg.match(/data-role="pxrd-bragg-tick"/g)||[]).length,3);assert.ok(!svg.includes('data-role="pxrd-hkl-label"'));
 assert.equal(JSON.stringify(snapshot.frame),original,'export does not alter profile samples');
 child.destroy();parent.destroy();console.log('Bragg export passed: real preview and SVG/PNG/PDF files retain ticks and visible HKLs; HKL OFF retains ticks. Artifacts: '+folder);app.quit();
}).catch(error=>{console.error(error);app.exit(1);});
