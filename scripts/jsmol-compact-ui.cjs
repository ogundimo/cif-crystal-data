const {app,BrowserWindow}=require('electron');
const assert=require('node:assert/strict');
app.commandLine.appendSwitch('disable-gpu');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
 const win=new BrowserWindow({show:false,width:1400,height:900,webPreferences:{contextIsolation:false}});
 const js=code=>win.webContents.executeJavaScript(code);
 await win.loadURL(process.env.CIF_UI_TEST_URL);
 await js(`document.querySelector('[role="dialog"]').parentElement.style.display='none';void 0`);
 let ready=false;
 for(let i=0;i<900;i++){ready=await js(`!!document.querySelector('[data-testid="jsmol-host"] canvas')&&!document.querySelector('[aria-label="Crystal structure viewer"]').textContent.includes('Preparing')`);if(ready)break;await pause(100);}
 assert.ok(ready,'JSmol loaded');
 assert.equal(await js(`!!document.querySelector('[data-testid="crystal-legend-safe-area"]')`),true);
 const orientation=()=>js(`JSON.stringify(Jmol.getPropertyAsArray(Object.values(Jmol._applets)[0],'orientationInfo').rotationMatrix)`);
 const before=await orientation();
 const axes=()=>js(`document.querySelector('[data-testid="crystal-axes"]')?.innerHTML`);
 const axesBefore=await axes();
 assert.ok(axesBefore,'rotating axis indicator rendered');
 await js(`Jmol.script(Object.values(Jmol._applets)[0],'rotate y 35;rotate x 20');void 0`);
 await pause(800);
 assert.notEqual(await orientation(),before,'crystal rotates');
 assert.notEqual(await axes(),axesBefore,'axis indicator follows rotation');
 const state=await js(`Jmol.getPropertyAsString(Object.values(Jmol._applets)[0],'stateInfo')`);
 assert.match(state,/axes\s+unitcell/i);assert.doesNotMatch(state,/axes\s+off/i);
 assert.equal(await js(`Object.values(Jmol._applets)[0]._applet.viewer.getShowFrank()`),false,'JSmol logo hidden');
 console.log('PASS: element legend, rotating axis indicator, unit-cell axes, and hidden JSmol logo.');
 win.destroy();app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});

