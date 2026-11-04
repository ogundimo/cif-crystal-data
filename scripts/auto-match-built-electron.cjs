const assert=require('node:assert/strict');
const {app,BrowserWindow}=require('electron');
const {mkdtempSync,readdirSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
app.setPath('userData',mkdtempSync(join(tmpdir(),'auto-match-built-')));
app.commandLine.appendSwitch('disable-gpu');
app.whenReady().then(async()=>{
 const root=join(__dirname,'..');
 const file=readdirSync(join(root,'dist','assets')).find(name=>/^autoMatch\.worker-.*\.js$/.test(name));
 assert.ok(file,'production worker asset must exist');
 const window=new BrowserWindow({show:false,webPreferences:{contextIsolation:true,backgroundThrottling:false}});
 await window.loadFile(join(root,'dist','index.html'));
 const result=await window.webContents.executeJavaScript(`new Promise((resolve,reject)=>{
  const worker=new Worker(new URL('./assets/'+${JSON.stringify(file)},location.href),{type:'module'});
  const timer=setTimeout(()=>{worker.terminate();reject(new Error('Worker timeout'));},10000);
  worker.onerror=e=>{clearTimeout(timer);reject(new Error(e.message));};
  worker.onmessage=e=>{if(e.data.type==='error'){clearTimeout(timer);worker.terminate();reject(new Error(e.data.message));}if(e.data.type==='done'){clearTimeout(timer);worker.terminate();resolve(e.data);}};
  const entry={id:1,cell_a:.4,cell_b:.4,cell_c:.4,cell_a_angstrom:4,cell_b_angstrom:4,cell_c_angstrom:4,cell_angle_alpha:90,cell_angle_beta:90,cell_angle_gamma:90,sg_number:221,space_group:'P m -3 m'};
  const peaks=[20,30,40].map((twoTheta,i)=>({twoTheta,intensity:100-i*20,hkl:(i+1)+' 0 0'}));
  const points=Array.from({length:3751},(_,i)=>{const twoTheta=5+i*.02;return {twoTheta,intensity:peaks.reduce((s,p)=>s+p.intensity*Math.exp(-.5*((twoTheta-p.twoTheta)/.05)**2),0)};});
  worker.postMessage({type:'candidate',entry,peaks,wavelength:1.5406});
  worker.postMessage({type:'candidate',entry:{...entry,id:2},peaks:peaks.map(p=>({...p,twoTheta:p.twoTheta+3})),wavelength:1.5406});
  worker.postMessage({type:'rank',points,fwhm:.12});
 })`);
 assert.equal(result.results[0].id,1);assert.ok(result.results[0].match>result.results[1].match);
 window.destroy();console.log('Production Auto Match worker passed under the application file URL and CSP.');
 app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
