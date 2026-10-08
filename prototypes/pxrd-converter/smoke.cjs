const {app,BrowserWindow,ipcMain}=require('electron');
const {execFileSync}=require('node:child_process');
const {join}=require('node:path');
const {writeFileSync}=require('node:fs');
const assert=require('node:assert/strict');
function engine(...args){return JSON.parse(execFileSync(join(__dirname,'runtime/python/python.exe'),[join(__dirname,'bridge.py'),...args],{encoding:'utf8',windowsHide:true,maxBuffer:64*1024*1024}));}
app.commandLine.appendSwitch('disable-gpu');
app.whenReady().then(async()=>{
  ipcMain.handle('prototype:formats',()=>engine('--formats'));
  ipcMain.handle('prototype:open',()=>engine(join(__dirname,'fixtures/empyrean.xrdml')));
  const win=new BrowserWindow({show:false,width:1150,height:850,webPreferences:{preload:join(__dirname,'preload.cjs'),contextIsolation:true,sandbox:true}});
  await win.loadFile(join(__dirname,'index.html'));
  const js=code=>win.webContents.executeJavaScript(code);
  async function wait(condition){for(let i=0;i<100;i++){if(await js(condition))return;await new Promise(r=>setTimeout(r,50));}throw new Error('UI timeout: '+condition);}
  await wait('document.querySelector("#format").options.length===27');
  await js('document.querySelector("#open").click()');
  await wait('!document.querySelector("#download").disabled');
  assert.match(await js('document.querySelector("#summary").textContent'),/196 points/);
  assert.equal(await js('document.querySelectorAll("#plot path").length'),1);
  await js('document.querySelector("#degrees").click()');
  assert.equal(await js('document.querySelector("#download").disabled'),true);
  await js('document.querySelector("#degrees").click()');
  const download=new Promise((resolve,reject)=>{
    win.webContents.session.once('will-download',(_,item)=>{item.setSavePath(join(__dirname,'fixtures/smoke-output.xy'));item.once('done',(_,state)=>state==='completed'?resolve():reject(new Error(state)));});
  });
  await js('document.querySelector("#download").click()');await download;
  writeFileSync(join(__dirname,'preview.png'),(await win.webContents.capturePage()).toPNG());
  console.log('PASS: desktop reader list, open, scan plot, axis confirmation and XY download.');
  app.exit(0);
}).catch(error=>{console.error(error);app.exit(1);});
