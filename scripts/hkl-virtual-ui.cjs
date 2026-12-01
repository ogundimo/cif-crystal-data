const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {app,BrowserWindow}=require('electron');
const artifacts=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'unified-edit-hkl-ui-'));
app.setPath('userData',artifacts);app.commandLine.appendSwitch('disable-gpu');app.on('window-all-closed',()=>{});
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
app.whenReady().then(async()=>{
 const win=new BrowserWindow({show:false,width:1440,height:960,webPreferences:{contextIsolation:true,backgroundThrottling:false}}),js=source=>win.webContents.executeJavaScript(source);
 const wait=async expression=>{for(let i=0;i<500;i++){if(await js(expression))return;await pause(40);}throw Error('Timeout: '+expression);};
 const click=async text=>{await js(`Array.from(document.querySelectorAll('button')).find(button=>button.textContent.trim()===${JSON.stringify(text)}).click()`);await pause(60);};
 const input=async(label,value,evaluate=js)=>{await evaluate(`(()=>{const element=document.querySelector('[aria-label="'+${JSON.stringify(label)}+'"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(element,${JSON.stringify(String(value))});element.dispatchEvent(new Event('input',{bubbles:true}));})()`);await pause(60);};
 const snapshot=async()=>{await click('Export Plot');return js('window.virtualUi.exports.at(-1)');};
 await win.loadURL(process.env.CIF_UI_TEST_URL+'?hkl-virtual');await wait(`!!document.querySelector('[data-role="pxrd-bragg-tick"]')`);
 await js(`document.querySelector('[role="dialog"]')?.parentElement.remove()`);win.show();win.focus();await pause(150);

 const order=await js(`Array.from(document.querySelector('[data-testid="pxrd-actions"]').children).filter(e=>e.matches('button')).map(e=>e.textContent.trim())`);
 assert.deepEqual(order,['Export Plot','λ ▾','fwhm','HKL ▾','Edit Structure','Refine ▾']);
 assert.equal(await js(`!!document.querySelector('[aria-label="HKL Family"], [aria-label="HKL Reflection"], [aria-label="Clear reflection selection"], [aria-label="Quick Match"]')`),false);

 const originalCurve=await js(`document.querySelector('[data-role="pxrd-profile"]').getAttribute('d')`),tickCount=await js(`document.querySelectorAll('[data-role="pxrd-bragg-tick"]').length`);
 await click('HKL ▾');assert.deepEqual(await js(`Array.from(document.querySelector('[aria-label="HKL families"]').querySelectorAll('button')).map(b=>b.textContent.trim().replace('›',''))`),['h00','0k0','00l','hkl','Clear']);
 const columns=await js(`(()=>{const menu=document.querySelector('[data-testid="hkl-cascade-menu"]'),a=menu.children[0].getBoundingClientRect(),b=menu.children[1].getBoundingClientRect();return {beside:b.left>=a.right-1,compact:menu.getBoundingClientRect().width<=350};})()`);assert.deepEqual(columns,{beside:true,compact:true});
 await js(`document.querySelector('[aria-label="HKL families"] button').click()`);await pause(70);
 assert.ok(await js(`document.querySelectorAll('[data-role="pxrd-hkl-family-label"]').length>0`));
 await js(`document.querySelector('[data-testid="hkl-cascade-menu"]').children[1].querySelector('button:nth-of-type(2)').click()`);await pause(70);
 assert.equal(await js(`document.querySelectorAll('[data-role="pxrd-hkl-selection"]').length`),1);assert.equal(await js(`document.querySelectorAll('[data-role="pxrd-bragg-tick"]').length`),tickCount);assert.equal(await js(`document.querySelector('[data-role="pxrd-profile"]').getAttribute('d')`),originalCurve);
 await click('HKL ▾');await js(`Array.from(document.querySelector('[aria-label="HKL families"]').querySelectorAll('button')).at(-1).click()`);await pause(70);
 assert.equal(await js(`document.querySelectorAll('[data-role="pxrd-hkl-family-label"], [data-role="pxrd-hkl-selection"]').length`),0);assert.equal(await js(`document.querySelectorAll('[data-role="pxrd-bragg-tick"]').length`),tickCount);

 await click('Keep');await js(`document.querySelector('[data-entry-id="2"]').click()`);await wait(`document.querySelectorAll('[data-role="pxrd-profile"]').length===2`);await click('Keep');
 const baseline=await snapshot();
 if(process.env.CIF_NARROW_EDITOR_OPEN==='1'){
  win.setSize(460,540);await wait('innerWidth<500');
 }
 await click('Edit Structure');await wait(`document.querySelectorAll('[aria-label="Calculated phases"] [role="tab"]').length===2`);
 await wait(`document.querySelector('[data-testid="live-structure-cell"]')?.textContent.includes('a 4.0000')`);
 const split=await js(`(()=>{const panels=[...document.querySelector('[data-testid="structure-editing-workspace"]').children].map(e=>e.getBoundingClientRect().width);return panels[0]/(panels[0]+panels[1]);})()`);
 assert.ok(Math.abs(split-.75)<.01);
 assert.ok(await js(`document.querySelector('[data-testid="pxrd-chart"]').checkVisibility()`));
 await click('Float');
 const editor='[data-testid="floating-structure-editor"]';
 const bounds=()=>js(`(()=>{const e=document.querySelector('${editor}'),r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height,innerWidth,innerHeight];})()`);
 const [initialX,initialY,initialWidth,initialHeight,initialVw,initialVh]=await bounds();
 assert.deepEqual([initialX,initialY,initialWidth,initialHeight],[
  Math.max(0,initialVw-initialWidth-10),Math.min(10,initialVh-initialHeight),
  Math.min(initialVw,Math.max(340,Math.round(initialVw*.45))),
  Math.min(initialVh,Math.max(200,Math.round(initialVh*.38)))
 ]);
 if(process.env.CIF_NARROW_EDITOR_OPEN==='1'){
  assert.ok(initialVw<500);
  console.log('PASS: narrow first-open upper-right placement and minimum width.');
  win.destroy();app.quit();return;
 }
 const pointerDrag=async(startX,startY,x,y)=>{
  for(const event of [{type:'mouseMove',x:startX,y:startY},{type:'mouseDown',x:startX,y:startY,button:'left',clickCount:1},{type:'mouseMove',x,y,modifiers:['leftButtonDown']},{type:'mouseUp',x,y,button:'left',clickCount:1}])win.webContents.sendInputEvent(event);
  await pause(120);
 };
 const drag=async(x,y)=>{
  const [left,top]=await bounds();
  await pointerDrag(Math.round(left+20),Math.round(top+14),x,y);
 };
 const handlePoint=edge=>js(`(()=>{const e=document.querySelector('[data-resize-edge="${edge}"]'),r=e.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2),cursor:getComputedStyle(e).cursor};})()`);
 assert.equal(await js(`!!document.querySelector(':modal')`),false);
 assert.equal(await js(`document.querySelectorAll('[aria-label="Quick Match"]').length`),1);assert.equal(await js(`!!(document.querySelector('[aria-label="Quick Match"]').compareDocumentPosition(document.querySelector('${editor} table'))&Node.DOCUMENT_POSITION_FOLLOWING)`),true);
 const [, ,width,height,vw,vh]=await bounds();
 for(const [x,y] of [[1,1],[vw-2,1],[1,vh-2],[vw-2,vh-2]]){
  await drag(x,y);
  const [left,top]=await bounds();
  assert.ok(Math.abs(left-(x===1?0:vw-width))<2);
  assert.ok(Math.abs(top-(y===1?0:vh-height))<2);
 }
 await drag(1,1);
 const plotPoint=await js(`(()=>{const svg=document.querySelector('[data-testid="pxrd-chart"] svg'),r=svg.getBoundingClientRect();return {x:Math.round(r.left+r.width*.8),y:Math.round(r.top+r.height*.35)};})()`);
 assert.equal(await js(`(()=>{const {x,y}=${JSON.stringify(plotPoint)},hit=document.elementFromPoint(x,y);if(!hit?.closest('[data-testid="pxrd-chart"] svg'))return false;hit.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,clientX:x,clientY:y,deltaY:-180}));return true;})()`),true);
 await wait(`Number(document.querySelector('[data-testid="pxrd-chart"] svg').dataset.xMin)>5`);
 await js(`document.querySelector('[data-testid="pxrd-chart"] svg').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
 await drag(120,110);assert.deepEqual((await bounds()).slice(0,2),[100,96]);
 const plotBounds=()=>js(`document.querySelector('[data-testid="pxrd-chart"]').getBoundingClientRect().toJSON()`);
 const plotBefore=await plotBounds();
 for(const [edge,cursor] of Object.entries({n:'ns',s:'ns',w:'ew',e:'ew',nw:'nwse',ne:'nesw',sw:'nesw',se:'nwse'})){
  const [left,top,w,h]=await bounds();
  const {x,y,cursor:actual}=await handlePoint(edge);
  assert.equal(actual,cursor+'-resize');
  const west=edge.includes('w'),east=edge.includes('e'),north=edge.includes('n'),south=edge.includes('s');
  await pointerDrag(x,y,x+(west?20:east?-20:0),y+(north?20:south?-20:0));
  assert.deepEqual((await bounds()).slice(0,4),[left+(west?20:0),top+(north?20:0),w-(west||east?20:0),h-(north||south?20:0)],edge);
 }
 const [anchoredX,anchoredY]=await bounds();
 let handle=await handlePoint('se');
 await pointerDrag(handle.x,handle.y,Math.round(anchoredX+40),Math.round(anchoredY+40));
 assert.deepEqual((await bounds()).slice(0,4),[anchoredX,anchoredY,340,200]);
 assert.ok(await js(`(()=>{const body=document.querySelector('${editor} fieldset');body.scrollTop=60;return body.scrollTop>0;})()`));
 handle=await handlePoint('se');
 await pointerDrag(handle.x,handle.y,vw-1,vh-1);
 const [clampedX,clampedY,clampedW,clampedH]=await bounds();
 assert.ok(vw-clampedX-clampedW<10&&vh-clampedY-clampedH<10);
 handle=await handlePoint('se');
 await pointerDrag(handle.x,handle.y,850,560);
 assert.deepEqual(await plotBounds(),plotBefore);
 await input('Editor opacity',60);
 const remembered=await bounds();
 await click('Close');await click('Edit Structure');await click('Float');
 assert.deepEqual(await bounds(),remembered);
 assert.equal(await js(`document.querySelector('[aria-label="Editor opacity"]').value`),'60');
 await input('Editor opacity',100);
 await js(`document.querySelectorAll('[data-testid="pxrd-pattern-row"] button[aria-pressed]')[0].click()`);
 assert.equal(await js(`document.querySelector('[aria-label="Calculated phases"] [role="tab"]').getAttribute('aria-selected')`),'true');
 assert.deepEqual(await bounds(),remembered,'phase switching preserves editor geometry');
 await js(`document.querySelectorAll('[aria-label="Calculated phases"] [role="tab"]')[0].click()`);await pause(80);assert.equal(await js(`document.querySelectorAll('[data-testid="pxrd-pattern-row"] button[aria-pressed="true"]')[0].textContent.includes('EuO')`),true);
 const togglePin=async(evaluate,label,icon)=>{
  await evaluate(`(()=>{
   const b=document.querySelector('[aria-label="${label}"]'),svg=b?.querySelector('svg.${icon}');
   if(b?.title!=='${label}'||!svg?.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))throw Error('Pin icon or tooltip is missing or hidden');
   const r=svg.getBoundingClientRect(),button=b.getBoundingClientRect(),ink=svg.getBBox();
   if(r.width<16||r.height<16||ink.width<=0||ink.height<=0||r.left<button.left||r.right>button.right)throw Error('Pin icon has no usable visible area');
   const style=getComputedStyle(svg),color=getComputedStyle(b).color;
   if(style.stroke!==color||Number(style.strokeOpacity)<=0||style.fill!==${icon==='lucide-pin'?'color':"'none'"})throw Error('Unexpected pin icon paint');
   b.click();
  })()`);
 };
 async function detach(){
  const created=new Promise(resolve=>win.webContents.once('did-create-window',resolve));
  await togglePin(js,'Unpin (Detach)','lucide-pin');
  return await created;
 }
 const detached=await detach();
 const childJs=code=>detached.webContents.executeJavaScript(code);
 assert.equal(await childJs(`!!document.querySelector('${editor}')`),true);
 assert.equal(await js(`!!document.querySelector('${editor}')`),false);
 assert.deepEqual(await plotBounds(),plotBefore);
 await js(`document.querySelectorAll('[data-testid="pxrd-pattern-row"] button[aria-pressed]')[1].click()`);
 assert.equal(await childJs(`document.querySelectorAll('[role="tab"]')[1].getAttribute('aria-selected')`),'true');
 await childJs(`document.querySelector('[role="tab"]').click()`);
 const quickBefore=await js(`document.querySelector('[data-role="pxrd-bragg-tick"]').getAttribute('data-two-theta')`);await input('Cell scale [%]',1,childJs);await pause(100);const quickAfter=await js(`document.querySelector('[data-role="pxrd-bragg-tick"]').getAttribute('data-two-theta')`);assert.notEqual(quickAfter,quickBefore);assert.equal(await js('window.virtualUi.workerStarts'),0);
 await wait(`document.querySelector('[data-testid="live-structure-cell"]')?.textContent.includes('a 4.0400')`);

 await input('Element site 1','Sr',childJs);await wait(`window.virtualUi.workerStarts===1 && !!document.querySelector('[data-testid="virtual-phase-notice"]')`);await pause(80);
 const liveTitle='document.querySelector(\'[data-testid="live-structure-view"] h2\').textContent';
 await wait(`(${liveTitle}).includes('Sr') && !!document.querySelector('[data-testid="live-structure-cell"]')`);
 const detachedProfile=(await snapshot()).frame.simulatedProfiles.sim0;
 const jsmolAtoms=`(()=>{
  const host=document.querySelector('[data-testid="live-structure-view"] [data-testid="jsmol-host"]');
  const applet=Object.entries(Jmol._applets).find(([id])=>document.getElementById(id+'_appletdiv')?.closest('[data-testid="jsmol-host"]')===host)?.[1];
  if(!applet||!document.querySelector('[data-testid="live-structure-cell"]'))return null;
  return {
   atoms:Jmol.getPropertyAsArray(applet,'atomInfo','(visible)'),
   occupancy:Number(Jmol.getPropertyAsArray(applet,'evaluate','{elemno=38}.occupancy'))
  };
 })()`;
 const liveBefore=await js(jsmolAtoms);
 assert.ok(liveBefore?.atoms.some(atom=>atom.elemno===38),'JSmol rendered the edited species');
 await input('Occupancy site 1',2,childJs);await pause(350);
 assert.match(await childJs(`document.querySelector('[role="alert"]').textContent`),/last valid simulated pattern/i);
 assert.deepEqual((await snapshot()).frame.simulatedProfiles.sim0,detachedProfile);
 assert.match(await js(liveTitle),/Sr/);
 assert.deepEqual(await js(jsmolAtoms),liveBefore,'invalid draft preserves the actual JSmol atoms');
 await togglePin(childJs,'Pin (Attach)','lucide-pin-off');
 await wait(`!!document.querySelector('${editor}')`);
 assert.deepEqual(await bounds(),remembered);
 const reopenedChild=await detach();
 reopenedChild.close();
 await wait(`!!document.querySelector('${editor}')`);
 assert.equal(await js(`document.querySelector('[aria-label="Element site 1"]').value`),'Sr');
 assert.equal(await js('window.virtualUi.workerStarts'),1);
 const validProfile=(await snapshot()).frame.simulatedProfiles.sim0;assert.ok(await js(`document.querySelectorAll('[aria-label="Calculated phases"] [role="tab"]')[0].textContent.includes('●')`));
 await input('Occupancy site 1',2);await pause(450);assert.equal(await js('window.virtualUi.workerStarts'),1);assert.deepEqual((await snapshot()).frame.simulatedProfiles.sim0,validProfile);assert.match(await js(`document.querySelector('[role="alert"]').textContent`),/last valid simulated pattern/i);
 await input('Occupancy site 1',.7);await input('x site 1',.1);await input('x site 1',.12);await wait(`window.virtualUi.workerStarts===2 && !document.querySelector('[data-testid="virtual-preview"]').textContent.includes('Updating pattern')`);
 assert.notDeepEqual((await snapshot()).frame.simulatedProfiles.sim0,validProfile,'latest debounced atomic model applied');
 await wait(`(()=>{const live=${jsmolAtoms};return live?.atoms.some(atom=>atom.elemno===38&&Math.abs(atom.fx-.12)<.001)
   && (Math.abs(live.occupancy-.7)<.001 || live.occupancy===70);})()`);

 await click('Close');await wait(`!document.querySelector('[aria-label="Element site 1"]')?.checkVisibility()`);assert.ok(await js(`!!document.querySelector('[data-testid="virtual-phase-notice"]')`));
 const afterClose=await snapshot();assert.notDeepEqual(afterClose.frame.simulatedProfiles.sim0,baseline.frame.simulatedProfiles.sim0);assert.deepEqual(afterClose.frame.simulatedProfiles.sim1,baseline.frame.simulatedProfiles.sim1);
 await click('Edit Structure');await wait(`!!document.querySelector('[aria-label="Element site 1"]')`);assert.equal(await js(`document.querySelector('[aria-label="Element site 1"]').value`),'Sr');assert.equal(await js(`document.querySelector('[aria-label="Cell scale [%]"]').value`),'1');
 await click('Reset Structure');await wait(`!document.querySelector('[data-testid="virtual-phase-notice"]')`);assert.equal(await js(`document.querySelector('[aria-label="Cell scale [%]"]').value`),'1','structure reset preserves lattice');
 await click('Reset Lattice');assert.equal(await js(`document.querySelector('[aria-label="Cell scale [%]"]').value`),'0');
 await js(`document.querySelectorAll('[aria-label="Calculated phases"] [role="tab"]')[1].click()`);await pause(80);await input('Cell scale [%]',2);await js(`document.querySelectorAll('[aria-label="Calculated phases"] [role="tab"]')[0].click()`);await pause(80);assert.equal(await js(`document.querySelector('[aria-label="Cell scale [%]"]').value`),'0','phase edits stay independent');
 await js(`document.querySelector('[aria-label^="Remove simulated pattern"]')?.click()`);await wait(`document.querySelectorAll('[aria-label="Calculated phases"] [role="tab"]').length===1`);

 win.setSize(460,820);await pause(180);assert.equal(await js('document.documentElement.scrollWidth>innerWidth'),false);
 await wait(`document.querySelector('[data-testid="live-structure-view"] canvas')?.getBoundingClientRect().width > 0`);
 await click('Float');
 const [left,top,w,h,viewportWidth,viewportHeight]=await bounds();assert.ok(left>=0&&top>=0&&left+w<=viewportWidth&&top+h<=viewportHeight);
 await drag(22,45);assert.ok(Math.abs((await bounds())[1]-31)<2);
 fs.writeFileSync(path.join(artifacts,'unified-editor-narrow.png'),(await win.webContents.capturePage()).toPNG());
 await click('Close');await wait(`!document.querySelector('[aria-label="Element site 1"]')?.checkVisibility()`);win.setSize(1440,960);await pause(100);
 await click('HKL ▾');await js(`document.querySelector('[aria-label="HKL families"] button').click()`);await pause(50);const exported=await snapshot();assert.ok(exported.design.bragg.labelHkls.length>0);assert.equal(exported.frame.simulatedProfiles.sim0.length>1,true);
 console.log('PASS: exact toolbar, cascading HKL labels/highlight/clear/export, multi-phase live editor, debounce/invalid retention, close/reopen persistence, phase-local resets/removal, and narrow layout.');
 console.log('Visual capture: '+artifacts);win.destroy();app.quit();
}).catch(error=>{console.error(error);app.exit(1);});
