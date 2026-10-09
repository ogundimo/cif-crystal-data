const {app,BrowserWindow}=require('electron');
const assert=require('node:assert/strict');
const {mkdirSync,writeFileSync}=require('node:fs');

app.commandLine.appendSwitch('disable-gpu');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{await app.whenReady();const win=new BrowserWindow({width:1600,height:950,show:false,webPreferences:{contextIsolation:false,nodeIntegration:false,backgroundThrottling:false,offscreen:true}});
await win.loadURL(process.env.CIF_UI_TEST_URL);const run=s=>win.webContents.executeJavaScript(s);
for(let i=0;i<200&&!await run('!!document.querySelector("#compound-tab-data")');i++)await pause(100);
await run(`const style=document.createElement('style');style.textContent='body > div:has(> [role=dialog]), [role=dialog], .fixed.inset-0 {display:none!important}';document.head.appendChild(style);document.querySelector('.fixed.left-2')?.remove();`);
const measure=()=>run(`(()=>{const left=document.querySelector('#results-band').getBoundingClientRect(),right=document.querySelector('#compound-pane').getBoundingClientRect(),data=document.querySelector('#information-pane'),structure=document.querySelector('#structure-pane');return {left:left.width,right:right.width,data:data.getBoundingClientRect().width,dataVisible:!data.hidden,structureVisible:!structure.hidden};})()`);
let m=await measure();assert.ok(Math.abs(m.left-m.right)<2);assert.ok(m.dataVisible&&!m.structureVisible);assert.ok(m.data>m.right-20);
await run(`document.querySelector('#compound-tab-structure').click()`);
for(let i=0;i<600&&!await run('!!document.querySelector("[data-testid=crystal-legend-safe-area]")');i++)await pause(100);
assert.ok(await run('!!document.querySelector("[data-testid=crystal-legend-safe-area]")'), "Structure must finish loading");
await pause(500);
m=await measure();assert.ok(!m.dataVisible&&m.structureVisible);assert.ok(await run('!!document.querySelector("#structure-pane canvas")'));
mkdirSync('.tools/tab-layout',{recursive:true});writeFileSync('.tools/tab-layout/structure.png',(await win.webContents.capturePage()).toPNG());
await run(`document.querySelector('#compound-tab-data').click()`);m=await measure();assert.ok(m.dataVisible&&!m.structureVisible);
await pause(500);writeFileSync('.tools/tab-layout/data.png',(await win.webContents.capturePage()).toPNG());
await run(`document.querySelector('#compound-tab-data').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))`);assert.equal(await run('document.activeElement.id'),'compound-tab-structure');
win.setContentSize(1000,700);await pause(300);m=await measure();assert.ok(Math.abs(m.left-m.right)<2);
await run(`document.querySelector('#structure-pane canvas').dispatchEvent(new MouseEvent('dblclick',{bubbles:true,button:0}))`);
await pause(300);
assert.ok(await run(`!!document.querySelector('[aria-label="Back to quick search results"]')`));
const blocked = await run(`(() => {
  const canvas=document.querySelector('#structure-pane canvas');
  return ['contextmenu','mousedown','mouseup','pointerdown','pointerup','auxclick'].every(type=>{
    const event=new MouseEvent(type,{bubbles:true,cancelable:true,button:2});
    let reached=false; const listener=()=>{reached=true};
    canvas.addEventListener(type,listener);
    canvas.dispatchEvent(event); canvas.removeEventListener(type,listener);
    return event.defaultPrevented&&!reached;
  });
})()`);
assert.ok(blocked,'Expanded viewer must intercept right-click before JSmol receives it');
await run(`document.querySelector('[aria-label="Back to quick search results"]').click()`);
await pause(200);
assert.ok(await run(`!document.querySelector('[aria-label="Back to quick search results"]')`));
console.log('Passed: layout, viewer rendering, tab switching, keyboard navigation, resize, expanded viewer right-click blocking and Back button.');app.exit(0);
})().catch(e=>{console.error(e);app.exit(1)});



