const {app,BrowserWindow}=require('electron');
const assert=require('node:assert/strict');
app.commandLine.appendSwitch('disable-gpu');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
 const win=new BrowserWindow({show:false,width:1400,height:900,webPreferences:{contextIsolation:false}});
 const js=code=>win.webContents.executeJavaScript(code);
 const wait=async code=>{for(let i=0;i<100;i++){if(await js(code))return;await pause(50);}throw Error(code);};
 await win.loadURL(process.env.CIF_UI_TEST_URL+'?app-regression');
 await wait(`!!document.querySelector('[data-testid="pxrd-drop-zone"]')`);
 assert.equal(await js(`!!document.querySelector('[data-testid="pxrd-toolbar"]')`),false);
 const drop=()=>js(`(()=>{const data=new DataTransfer();data.items.add(new File(['test'],'test.xy'));document.querySelector('[data-testid="pxrd-drop-zone"]').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:data}));})()`);
 await drop();
 await wait(`!!document.querySelector('[role="alert"]')`);
 assert.equal(await js(`!!document.querySelector('[data-testid="pxrd-toolbar"]')`),false);
 await js(`window.cifApi.importDroppedExperimental=async file=>({id:'drop-test',fileName:file.name,folder:'',points:[{twoTheta:10,intensity:10},{twoTheta:20,intensity:20}]});void 0`);
 await drop();await wait(`!!document.querySelector('[data-testid="pxrd-toolbar"]')`);
 await js(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='fwhm').click();void 0`);
 await pause(50);
 assert.equal(await js(`document.querySelector('[data-testid="pxrd-fwhm-input"]').value`),'0.01');
 await wait(`document.querySelector('[data-testid="pxrd-chart"]').clientWidth>500`);
 assert.ok(await js(`document.body.textContent.includes('test.xy')`));
 console.log('PASS: centered landing drop prompt, rejected file, successful file, controls and chart sizing.');
 win.destroy();app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});

