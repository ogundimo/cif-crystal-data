const assert = require('node:assert/strict');
const { mkdtempSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { app, BrowserWindow } = require('electron');

app.setPath('userData', mkdtempSync(join(tmpdir(), 'structure-editor-phases-')));
app.commandLine.appendSwitch('disable-gpu');
const timeout = setTimeout(() => { console.error('Structure editor test timed out'); app.exit(1); }, 45000);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const evaluate = (window, source) => window.webContents.executeJavaScript(source).catch(error => {
  throw new Error(source, { cause: error });
});
async function wait(window, expression) {
  for (let i = 0; i < 240; i++) {
    if (await evaluate(window, expression)) return;
    await pause(40);
  }
  throw new Error('Timed out: ' + expression);
}
function click(window, text) {
  return evaluate(window, `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(text)}).click()`);
}
function type(window, selector, value) {
  return evaluate(window, `(() => {
    const input = document.querySelector(${JSON.stringify(selector)});
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)});
    input.dispatchEvent(new Event('input', {bubbles:true}));
  })()`);
}
async function edit(window, label, value) {
  const selector = JSON.stringify(`[aria-label="${label}"]`);
  await evaluate(window, `document.querySelector('[aria-label^="Edit ${label}:"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
  if(label.startsWith('x ')||label.startsWith('Occupancy ')){
    assert.equal(await evaluate(window,`getComputedStyle(document.querySelector(${selector})).appearance`),'textfield');
  }
  await type(window, `input[aria-label="${label}"]`, value);
  await evaluate(window, `document.querySelector(${selector}).dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))`);
}
const cell = (window, label) => evaluate(window, `document.querySelector('[aria-label^="Edit ${label}:"]').textContent.trim()`);
const chart = `[...document.querySelectorAll('[data-role="pxrd-profile"], [data-role="pxrd-experimental-profile"]')].map(curve=>({
  id:curve.dataset.patternId ?? curve.dataset.experimentalId, stroke:curve.getAttribute('stroke')
}))`;
const overview = '[aria-label="Phase Overview"] button';
const selectOverview = (window, index) => evaluate(window, `document.querySelectorAll(${JSON.stringify(overview)})[${index}].click()`);
const quickMatch = '[aria-label="Quick Match"]';
const titlebar = '[data-testid="structure-editor-titlebar"]';
const closeEditor = window => evaluate(window,`document.querySelector('${titlebar} [aria-label="Close"]').click()`);
async function checkIcon(window,label,icon) {
  assert.ok(await evaluate(window,`(() => {
    const button=document.querySelector('${titlebar} [aria-label="${label}"]');
    const svg=button.querySelector('svg.${icon}'), bounds=svg?.getBoundingClientRect();
    return button.title==='${label}' && !button.textContent.trim() && svg.checkVisibility()
      && bounds.width===16 && bounds.height===16;
  })()`));
}
async function checkSplit(window) {
  const ratio=await evaluate(window,`(() => {
    const [editor,viewer]=document.querySelector('[data-testid="structure-editing-workspace"]').children;
    return editor.offsetWidth/(editor.offsetWidth+viewer.offsetWidth);
  })()`);
  assert.ok(Math.abs(ratio-.66)<.005, `Unexpected editor width ratio ${ratio}`);
}
async function checkSpinners(editor, plot=editor) {
  const fields=await evaluate(editor,`[...document.querySelectorAll('${quickMatch} input[type=number]')].map(input=>({
    label:input.getAttribute('aria-label'),spinner:getComputedStyle(input).appearance!=='textfield'
  }))`);
  assert.deepEqual(fields.filter(field=>field.spinner).map(field=>field.label),['Cell scale [%]','2θ offset [°]']);
  editor.show();
  editor.focus();
  await wait(editor,'document.hasFocus()');
  const angle=`document.querySelector('[data-role="pxrd-bragg-tick"]').dataset.twoTheta`;
  for(const label of ['Cell scale [%]','2θ offset [°]']){
    const selector=JSON.stringify(`${quickMatch} input[aria-label="${label}"]`);
    const field=await evaluate(editor,`(() => {
      const input=document.querySelector(${selector});
      input.scrollIntoView({block:'nearest'});
      const r=input.getBoundingClientRect();
      return {value:input.valueAsNumber,step:Number(input.step),x:Math.round(r.right-10),up:Math.round(r.top+6),down:Math.round(r.bottom-6)};
    })()`);
    const previousAngle=await evaluate(plot,angle);
    const press=y=>{
      editor.webContents.sendInputEvent({type:'mouseMove',x:field.x,y});
      editor.webContents.sendInputEvent({type:'mouseDown',x:field.x,y,button:'left',clickCount:1});
      editor.webContents.sendInputEvent({type:'mouseUp',x:field.x,y,button:'left',clickCount:1});
    };
    press(field.up);
    await wait(editor,`document.querySelector(${selector}).valueAsNumber===${field.value+field.step}`);
    await wait(plot,`${angle}!==${JSON.stringify(previousAngle)}`);
    press(field.down);
    await wait(editor,`document.querySelector(${selector}).valueAsNumber===${field.value}`);
    await wait(plot,`${angle}===${JSON.stringify(previousAngle)}`);
  }
}
async function checkQuickMatch(window, original) {
  const fields = await evaluate(window,`[...document.querySelectorAll('${quickMatch} input[type=number]')].map(input=>[input.getAttribute('aria-label'),input.valueAsNumber])`);
  assert.deepEqual(fields.map(([label])=>label),['a [Å]','b [Å]','c [Å]','alpha [°]','beta [°]','gamma [°]','Cell scale [%]','2θ offset [°]']);
  const placement=await evaluate(window,`[...document.querySelectorAll('${quickMatch} .quick-match-row')].map(row=>{
    const controls=[...row.querySelectorAll('input[type=number], button, label:has(input[type=checkbox])')];
    const bottoms=controls.map(control=>control.getBoundingClientRect().bottom);
    return {count:controls.length,aligned:Math.max(...bottoms)-Math.min(...bottoms)<1};
  })`);
  assert.deepEqual(placement,[{count:6,aligned:true},{count:4,aligned:true}]);
  const symmetry = `${quickMatch} input[type=checkbox]`;
  await evaluate(window,`document.querySelector('${symmetry}').click()`);
  assert.equal(await evaluate(window,`document.querySelector('${symmetry}').checked`),false);
  for(const [label,value] of fields){
    const selector=`${quickMatch} input[aria-label="${label}"]`;
    const adjusted=Number((value+0.015).toFixed(6));
    await type(window,selector,String(adjusted));
    assert.equal(await evaluate(window,`document.querySelector(${JSON.stringify(selector)}).valueAsNumber`),adjusted);
  }
  const changed = await exportData(window);
  assert.notDeepEqual(changed.profiles.sim0,original.profiles.sim0);
  assert.deepEqual(changed.profiles.sim1,original.profiles.sim1);
  assert.deepEqual(changed.profiles.observed,original.profiles.observed);
  await evaluate(window,`document.querySelector('${quickMatch} button').click()`);
  assert.equal(await evaluate(window,`document.querySelector('${symmetry}').checked`),true);
  assert.deepEqual(await exportData(window),original);
}
async function exportData(window) {
  await click(window,'Export Plot');
  return evaluate(window,`(() => {
    const {design,frame}=window.virtualUi.exports.at(-1);
    return {curves:design.curves,profiles:frame.simulatedProfiles,
      bragg:design.braggPhases.map(({curveKey,phase,color,reflections})=>({curveKey,phase,color,reflections}))};
  })()`);
}
async function checkColors(window, normal, index) {
  const curves = await evaluate(window, chart);
  assert.deepEqual(Object.fromEntries(curves.map(curve=>[curve.id,curve.stroke])),
    Object.fromEntries(normal.map((curve,i)=>[curve.id,i===index||i===normal.length-1?curve.stroke:'#8b8b8b'])));
  const active = normal[index].id;
  assert.equal(curves.at(-2).id,active,'the active curve must be above gray curves');
  assert.deepEqual(await evaluate(window,`[...new Set([...document.querySelectorAll('[data-role="pxrd-bragg-tick"]')].map(tick=>tick.dataset.patternId))]`),[active]);
}

async function run() {
  const window = new BrowserWindow({ show:false, width:1440, height:960, webPreferences:{ backgroundThrottling:false } });
  await window.loadURL(process.env.CIF_UI_TEST_URL + '?app-regression&hkl-virtual');
  await wait(window, '!!document.querySelector("#quick-search-space-group-number")');
  await evaluate(window, `(() => {
    const search = window.cifApi.searchPage;
    window.cifApi.searchPage = async request => {
      const result=await search(request);
      return {...result,rows:result.rows.map(row=>({...row,formula:['EuO','NaCl','SiO2'][row.id-1] ?? row.formula}))};
    };
    const original = window.cifApi.getDiffractionInput;
    window.cifApi.getDiffractionInput = async id => {
      const model=await original(id);
      model.atomSites.forEach(site=>{site.site_label += '_'+id;});
      if(id===2)model.atomSites.push({...model.atomSites[1],id:3,site_label:'O2_2',fract_y:0.4});
      return model;
    };
    window.cifApi.importExperimental=async()=>({id:'phase-test',fileName:'phase-test.xy',
      points:[{twoTheta:10,intensity:1},{twoTheta:20,intensity:5},{twoTheta:40,intensity:2}]});
  })()`);
  await type(window, '#quick-search-space-group-number', '1');
  await click(window, 'Search!');
  for(let i=1;i<=2;i++){
    if(i>1)await evaluate(window, `document.querySelector('[data-entry-id="${i}"]').click()`);
    await wait(window, `document.querySelectorAll('[data-role="pxrd-profile"]').length===${i}`);
    await click(window, 'Keep');
  }
  await click(window, 'Import Exp.');
  await wait(window, '!!document.querySelector("[data-experimental-id=phase-test]")');
  const normal = await evaluate(window, chart);
  const normalExport = await exportData(window);
  assert.deepEqual(normalExport.bragg.map(row=>row.color),normal.slice(0,2).map(curve=>curve.stroke));
  assert.ok(normalExport.bragg.every(row=>row.reflections.length>0));
  await click(window, 'Edit Structure');
  await wait(window, '!!document.querySelector("[data-testid=live-structure-cell]")');
  await checkSplit(window);
  await checkIcon(window,'Pop Out','lucide-external-link');
  await checkIcon(window,'Close','lucide-x');
  await checkColors(window,normal,1);
  await selectOverview(window,0);
  await checkColors(window,normal,0);
  assert.deepEqual(await exportData(window),normalExport,'view-only colors changed export settings or numerical data');
  const sections = await evaluate(window,`[...document.querySelector('.structure-phase-panel').children].map(element=>element.getAttribute('aria-label'))`);
  assert.deepEqual(sections,['Phase Overview','Quick Match','Editor Actions']);
  assert.equal(await evaluate(window,`document.querySelectorAll('[data-testid="structure-editor-titlebar"] [role="tablist"]').length`),0);
  assert.equal(await evaluate(window,`document.querySelectorAll('${quickMatch}').length`),1);
  assert.ok(await evaluate(window,`(() => {
    const formula=document.querySelector('[data-testid="virtual-preview"]');
    const identity=formula.parentElement.querySelector('.structure-phase-identity');
    return formula.getBoundingClientRect().left>=identity.getBoundingClientRect().right;
  })()`));
  await checkSpinners(window);
  await checkQuickMatch(window,normalExport);
  await edit(window,'Occupancy site 1','0.65');
  await wait(window,`document.querySelector('[data-testid="virtual-preview"] sub')?.textContent === '0.65'`);
  await selectOverview(window,1);
  assert.ok(await evaluate(window,`(() => {
    const summaries=document.querySelectorAll('[data-testid="virtual-preview"]');
    return summaries.length===1 && summaries[0].closest('button')?.getAttribute('aria-pressed')==='true'
      && !summaries[0].textContent.includes('0.65');
  })()`));
  await edit(window,'x site 1','0.123456789');
  await wait(window,'!!document.querySelector("[data-testid=virtual-phase-notice]")');
  const validPhase = await exportData(window);
  await edit(window,'Label site 1','invalid label');
  assert.deepEqual((await exportData(window)).profiles,validPhase.profiles,'invalid draft changed the last valid profile');
  window.setSize(740,650);
  await wait(window,'innerWidth<760');
  await checkSplit(window);
  await wait(window,`document.querySelector('[data-testid="live-structure-view"] canvas')?.clientWidth>0`);
  await evaluate(window, `(() => {
    const divider=document.querySelector('[aria-label="Resize upper area and PXRD pattern"]');
    for(let i=0;i<7;i++)divider.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',bubbles:true}));
  })()`);
  for (let repeat=0; repeat<3; repeat++) {
    for (const index of [0,1]) {
      await selectOverview(window,index);
      const layout = await evaluate(window, `(() => {
        const table=document.querySelector('.structure-site-table');
        return {visible:table.parentElement.clientHeight, header:table.tHead.offsetHeight,
          rowHeight:table.tBodies[0].rows[0].offsetHeight, rows:table.tBodies[0].rows.length};
      })()`);
      assert.equal(layout.rows,index+2);
      assert.ok(layout.visible>=layout.header+layout.rowHeight, 'Sticky header leaves no room for a site row: '+JSON.stringify(layout));
      assert.equal(await cell(window,index===0?'Occupancy site 1':'x site 1'),index===0?'0.65':'0.123456789');
      assert.equal(await evaluate(window, `[...document.querySelectorAll('fieldset [role="alert"]')].some(el=>el.textContent.includes('last valid simulated pattern'))`),index===1);
    }
  }
  await closeEditor(window);
  await wait(window,'document.querySelector("#results-band")?.checkVisibility() && document.querySelector("#compound-pane")?.checkVisibility()');
  assert.deepEqual(await evaluate(window,chart),normal,'leaving Edit Mode did not restore phase colors');
  window.setSize(1440,960);
  await wait(window,'innerWidth>1350');
  await evaluate(window,`document.querySelector('[aria-label="Resize upper area and PXRD pattern"]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))`);
  await evaluate(window,`document.querySelector('[data-entry-id="3"]').click()`);
  await wait(window,`document.querySelectorAll('[data-role="pxrd-profile"]').length===3`);
  await click(window,'Keep');
  const three = await evaluate(window,chart);
  await click(window,'Edit Structure');
  await wait(window,'document.querySelectorAll(\'[aria-label="Phase Overview"] button\').length===3');
  assert.ok(await evaluate(window,`document.querySelector('[aria-label="Phase Overview"]').getBoundingClientRect().left >=
    document.querySelector('.structure-site-scroll').getBoundingClientRect().right`));
  const overviewDetails = await evaluate(window,`[...document.querySelectorAll(${JSON.stringify(overview)})].map(card=>({
    text:card.textContent,sub:card.querySelector('sub')?.textContent,
    color:card.querySelector('[aria-hidden=true]').style.backgroundColor,
    selected:card.getAttribute('aria-pressed')
  }))`);
  assert.equal(overviewDetails[2].sub,'2');
  assert.equal(overviewDetails[2].selected,'true');
  assert.match(overviewDetails[2].text,/P1 · 2 independent sites/);
  assert.match(overviewDetails[1].text,/3 independent sites/);
  assert.equal(overviewDetails[2].color,'rgb(147, 51, 234)');
  assert.equal(await evaluate(window,`document.querySelectorAll('[aria-label="Editor Actions"] button').length`),4);
  for(const index of [0,2,1,0,1,2]){
    await selectOverview(window,index);
    await checkColors(window,three,index);
    assert.equal(await cell(window,'Label site 1'),index===1?'invalid label':`Eu1_${index+1}`);
  }
  const created = new Promise(resolve=>window.webContents.once('did-create-window',resolve));
  await evaluate(window,`document.querySelector('[aria-label="Pop Out"]').click()`);
  const child = await created;
  await wait(child,`document.querySelectorAll(${JSON.stringify(overview)}).length===3`);
  await checkIcon(child,'Embed Back','lucide-panel-top');
  await checkIcon(child,'Close','lucide-x');
  assert.deepEqual(await evaluate(window,chart),three);
  const detached = await evaluate(child,`(() => {
    const table=document.querySelector('.structure-site-scroll');
    const overview=document.querySelector('[aria-label="Phase Overview"]');
    return {fits:table.scrollWidth<=table.clientWidth, below:overview.getBoundingClientRect().top>=table.getBoundingClientRect().bottom};
  })()`);
  assert.deepEqual(detached,{fits:true,below:true});
  assert.ok(await evaluate(child,`(() => {
    const actions=document.querySelector('[aria-label="Editor Actions"]');
    actions.scrollIntoView({block:'end'});
    const reset=actions.querySelector('button:last-child').getBoundingClientRect();
    const layout=actions.closest('.structure-site-layout').getBoundingClientRect();
    return reset.width>0 && reset.bottom<=layout.bottom+1;
  })()`));
  await selectOverview(child,0);
  await checkSpinners(child,window);
  assert.equal(await cell(child,'Occupancy site 1'),'0.65');
  await edit(child,'Element site 1','Sr');
  await wait(window,`document.querySelector('[data-testid="virtual-phase-notice"]')?.textContent.includes('Sr')`);
  const closed = new Promise(resolve=>child.once('closed',resolve));
  await evaluate(child,`document.querySelector('[aria-label="Embed Back"]').click()`).catch(error=>{if(!child.isDestroyed())throw error;});
  await closed;
  await wait(window,`document.querySelector('[data-testid="integrated-structure-editor"]')?.checkVisibility()`);
  assert.equal(await cell(window,'Element site 1'),'Sr');
  await checkColors(window,three,0);
  await wait(window,`Object.entries(window.Jmol?._applets??{}).some(([id,applet])=>
    document.getElementById(id+'_appletdiv')?.closest('[data-testid="live-structure-view"]') &&
    Jmol.getPropertyAsArray(applet,'atomInfo','(visible)')?.some(atom=>atom.elemno===38))`);
  for(const useNativeClose of [false,true]){
    const created=new Promise(resolve=>window.webContents.once('did-create-window',resolve));
    await evaluate(window,`document.querySelector('[aria-label="Pop Out"]').click()`);
    const popup=await created;
    await wait(popup,`!!document.querySelector('${titlebar} [aria-label="Close"]')`);
    const closed=new Promise(resolve=>popup.once('closed',resolve));
    if(useNativeClose)popup.close();
    else await closeEditor(popup).catch(error=>{if(!popup.isDestroyed())throw error;});
    await closed;
    await wait(window,'document.querySelector("#results-band")?.checkVisibility() && document.querySelector("#compound-pane")?.checkVisibility()');
    assert.ok(await evaluate(window,`!document.querySelector('#quick-search-space-group-number') && !!document.querySelector('[data-experimental-id="phase-test"]')`));
    await click(window,'Edit Structure');
    assert.equal(await cell(window,'Element site 1'),'Sr');
  }
  console.log('PASS: phase formula placement, native spinners, 66:34 split, icon and OS close, independent drafts, overlays, and live PXRD/JSmol.');
  window.destroy();
}

app.whenReady().then(run).then(() => { clearTimeout(timeout); app.exit(0); },
  error => { console.error(error); app.exit(1); });
