const {app,BrowserWindow}=require('electron');
const assert=require('node:assert/strict');
app.commandLine.appendSwitch('disable-gpu');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
 const win=new BrowserWindow({show:false,width:1400,height:900,webPreferences:{contextIsolation:false}});
 const js=code=>win.webContents.executeJavaScript(code);
 const ready=async()=>{for(let i=0;i<150;i++){if(await js(`!!document.querySelector('#quick-search-space-group-number')`))return;await pause(50);}throw Error('Search form not ready');};
 await win.loadURL(process.env.CIF_UI_TEST_URL);await ready();
 await js(`localStorage.removeItem('cif.quick-search.history.v1')`);win.reload();await pause(200);await ready();
 for(let i=1;i<=12;i++){
   await js(`(()=>{const input=document.querySelector('#quick-search-space-group-number');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'${i}');input.dispatchEvent(new Event('input',{bubbles:true}));})()`);await pause(30);
   await js(`document.querySelector('form').requestSubmit()`);await pause(30);
 }
 assert.equal(await js(`document.querySelectorAll('[aria-label="Recent searches"] button').length`),10);
 win.reload();await pause(200);await ready();
 assert.equal(await js(`document.querySelectorAll('[aria-label="Recent searches"] button').length`),10);
 await js(`window.addEventListener('test-search',event=>window.historyTestFilter=event.detail);document.querySelectorAll('[aria-label="Recent searches"] button')[3].click()`);await pause(50);
 assert.equal(await js(`window.historyTestFilter.sgQuery`),'9');
 assert.equal(await js(`document.querySelector('#quick-search-space-group-number').value`),'9');
 assert.equal(await js(`document.querySelector('[aria-label="Recent searches"] button').textContent`),'SG: 9');
 console.log('PASS: last 10 searches persist across reload; one click restores and runs the saved search.');
 win.destroy();app.exit(0);
}).catch(error=>{console.error(error);app.exit(1);});
