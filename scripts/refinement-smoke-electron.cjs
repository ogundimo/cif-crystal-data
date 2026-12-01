const assert = require('node:assert/strict');
const {app, BrowserWindow, dialog, shell} = require('electron');
const fs = require('node:fs');
const {tmpdir} = require('node:os');
const {join, dirname, resolve, basename, extname} = require('node:path');
const {createHash} = require('node:crypto');
const {pathToFileURL} = require('node:url');
const {makeFixture, monitorRietx, rietxApi, rietxFrame, waitFor} = require('./rietx-electron-test.cjs');

const root = resolve(__dirname, '..');
const profile = fs.mkdtempSync(join(tmpdir(), 'xray-refinement-smoke-'));
app.setAppPath(root);
app.setPath('userData', profile);
app.commandLine.appendSwitch('disable-gpu');
app.on('window-all-closed', () => {});
const monitor = monitorRietx(profile);
let selectedData, dataDialog, exportDialog, openedPath;
let listingPrompt, listingChoice;
shell.openPath = async value => {openedPath=value;return '';};
dialog.showMessageBox = async (...args) => {
  listingPrompt=args.at(-1);
  assert.equal(listingPrompt.title,'Refinement Listing');
  return {response:listingChoice};
};
dialog.showSaveDialog = async (_parent, options) => {
  exportDialog=options;
  return {canceled:false,filePath:options.defaultPath.replace(/\.[^.]+$/,'.svg')};
};

const button = name => `[...document.querySelectorAll('header button')].find(b => b.textContent.trim() === '${name}')`;
const plot = `document.querySelector('[aria-label="diffraction pattern"]')`;

async function verifyMethod(main, entry, experimental, method) {
  const before = new Set(BrowserWindow.getAllWindows());
  const processIndex = monitor.records.length;
  await main.webContents.executeJavaScript(`window.cifApi.openRefinementWindow(${entry.id}, ${JSON.stringify(method)},
    ${JSON.stringify(experimental.id)}, 1.5406)`);
  const win = await waitFor(`${method} refinement window`, () => BrowserWindow.getAllWindows().find(w => !before.has(w)));
  const {frame, url} = await rietxFrame(win);
  const js = async code => {
    try { return await frame.executeJavaScript(code); }
    catch(error) { throw new Error(`RietX iframe check failed: ${code}`,{cause:error}); }
  };
  const api = (route, body, verb) => rietxApi(url, route, body, verb);
  const project = await api('api/project');
  assert.equal(dirname(dirname(project.path)),dirname(experimental.sourcePath));
  assert.equal(basename(dirname(project.path)),`ritex_${method}`);
  assert.equal(basename(project.path),basename(experimental.sourcePath,extname(experimental.sourcePath))+'.rex');
  assert.equal((await api('api/desktop/context')).dataFolder,dirname(experimental.sourcePath));
  assert.equal(project.doc.mode, method);
  assert.equal(project.n_phases, 1);
  assert.equal(project.data.n_points, experimental.points.length);
  await waitFor('observed pattern and enabled Run button', () => js(
    `Boolean(${button('Run')} && !(${button('Run')}).disabled && ${plot}.data?.some(trace => trace.name === 'observed' && trace.x.length > 100))`));
  const history = await api('api/history');
  const stage = {name:'Smoke profile fit', turn_on:[method === 'rietveld' ? 'phases.*.scale' : 'instrument.profile.*'], max_iter:3};

  if (method === 'rietveld') {
    // Block only the optional cycle snapshot write in this disposable project.
    fs.mkdirSync(join(project.path, 'desktop-cycles.tmp'));
    // Give the GUI time to send Cancel even on a warm, fast solver.
    const stages = Array.from({length:12}, (_, index) => ({...stage, name:`Cancellation stage ${index + 1}`}));
    await api('api/plan', {plan:{stages}}, 'PUT');
    // Click Cancel as soon as the native run acknowledgement enables it.
    await js(`(() => {
      const cancel = ${button('Cancel')};
      const observer = new MutationObserver(() => {
        if (!cancel.disabled) { observer.disconnect(); cancel.click(); }
      });
      observer.observe(cancel, {attributes:true, attributeFilter:['disabled']});
      (${button('Run')}).click();
    })()`);
    await waitFor('native Cancel to finish', async () => {
      const state = await api('api/run/state');
      if (state.state !== 'idle' || !state.run.status) return false;
      assert.equal(state.run.status, 'cancelled', JSON.stringify(state.run));
      return true;
    });
    await waitFor('Run enabled again after cancellation', () => js(`!(${button('Run')}).disabled && (${button('Cancel')}).disabled`));
  }

  await api('api/plan', {plan:{stages:[stage]}}, 'PUT');
  const previousCycleCount = (await api('api/desktop/cycles')).cycles.length;
  await js(`(${button('Run')}).click()`);
  const completed = await waitFor(`${method} fit completion`, async () => {
    const state = await api('api/run/state');
    if (state.state !== 'idle') return false;
    const {cycles} = await api('api/desktop/cycles');
    if (cycles.length <= previousCycleCount) return false;
    assert.ok(!state.run.error && state.run.node_id, JSON.stringify(state.run));
    assert.deepEqual(state.run.completed_stages, [stage.name]);
    return state.run;
  }, 90000);
  const result = await api('api/result');
  assert.ok(Number.isFinite(result.result.statistics.rwp), JSON.stringify(completed));
  const curves = await api('api/result/window?max_points=20000');
  assert.ok(curves.two_theta.length > 100);
  for (const values of [curves.y_obs, curves.y_calc, curves.delta_raw]) {
    assert.equal(values.length, curves.two_theta.length);
    assert.ok(values.every(Number.isFinite));
  }
  assert.ok(curves.y_calc.some(value => value > 0));
  assert.ok(curves.delta_raw.some(value => value !== 0));
  const context = await api('api/desktop/context');
  const native = result.result.statistics;
  assert.deepEqual(context.statistics,{rwp:100*native.rwp,rp:100*native.rp,rexp:100*native.rexp,gof:native.gof});
  const fit = await api('api/desktop/plot?max_points=20000');
  assert.deepEqual(fit.statistics,context.statistics);
  const outerJs = async code => {
    const result = await win.webContents.executeJavaScript(`(async()=>{
      try {return {value:await eval(${JSON.stringify(code)})};}
      catch(error) {return {error:String(error)};}
    })()`).catch(error=>{throw new Error(`Refinement window check failed: ${code}`,{cause:error});});
    assert.ok(!result.error, `${code}: ${result.error}`);
    return result.value;
  };
  const plotSnapshot = await outerJs('window.cifApi.rietxGuiPlot()');
  for (const [key,value] of Object.entries(context.statistics)) assert.equal(plotSnapshot.frame[key],value);
  const listing = join(dirname(experimental.sourcePath),`${basename(experimental.sourcePath,extname(experimental.sourcePath))}_${method}.lst`);
  const reportText = fs.readFileSync(listing,'utf8');
  assert.ok(reportText.includes(`Final saved stage: ${completed.node_id}`));
  assert.ok(reportText.includes('4. SAVED REFINEMENT HISTORY'));
  assert.ok(reportText.includes('Optimizer iterations are unavailable.'));
  assert.ok(!reportText.includes('PERSISTED RUN TELEMETRY'));
  const listingFactors=reportText.match(/^Rwp (\S+)% \| Rp (\S+)% \| Rexp (\S+)% \| GoF (\S+)$/m);
  assert.ok(listingFactors,'listing contains all four agreement factors');
  for(const [index,key] of ['rwp','rp','rexp','gof'].entries()){
    assert.ok(Math.abs(Number(listingFactors[index+1])-context.statistics[key])<1e-5,`listing ${key} agrees with RietX`);
  }
  const formatted = `Rwp ${context.statistics.rwp.toFixed(2)}% | Rp ${context.statistics.rp.toFixed(2)}% | Rexp ${context.statistics.rexp.toFixed(2)}% | GoF ${context.statistics.gof.toFixed(2)}`;
  try {
    await waitFor('four native statistics in the header',()=>js(
      `document.querySelector('[data-desktop-statistics]')?.textContent === ${JSON.stringify(formatted)}`),10000);
  } catch(error) {
    throw new Error(`${error.message}; expected ${formatted}; header: ${await js("document.querySelector('header').outerHTML")}`);
  }
  assert.notEqual((await api('api/history')).head, history.head);
  await waitFor('calculated and difference curves in the embedded plot', () => js(`(() => {
    const traces = ${plot}.data ?? [];
    return traces.some(t => t.name === 'calculated' && t.x.length > 100)
      && traces.some(t => t.yaxis === 'y2' && t.x.length > 100);
  })()`));
  await waitFor('Run enabled and Cancel disabled after completion', () => js(`!(${button('Run')}).disabled && (${button('Cancel')}).disabled`));

  if (method === 'rietveld') {
    await waitFor('M01 warning visible in the parameter panel', () => js(
      `/Parameter history could not be saved/.test(document.querySelector('[aria-label="Refinement parameter changes"] [role="status"]')?.textContent)`));
    const {report} = await api('api/report');
    assert.ok(report && Object.keys(report).length > 0);
    await js(`document.querySelector('[aria-label="Show plot controls"]').click()`);
    await waitFor('plot controls expanded', () => js(`document.querySelector('[aria-label="Hide plot controls"]')?.getAttribute('aria-expanded') === 'true'`));
    await js(`document.querySelector('[aria-label="Hide plot controls"]').click()`);
    await waitFor('plot controls collapsed', () => js(`document.querySelector('[aria-label="Show plot controls"]')?.getAttribute('aria-expanded') === 'false'`));
    await js(`document.querySelector('[data-desktop-export]').click()`);
    const exporter = await waitFor('plot export window', () => BrowserWindow.getAllWindows().find(w => w !== win && !before.has(w)));
    const snapshot = await waitFor('export snapshot', () => exporter.webContents.executeJavaScript(
      `window.cifApi?.getPlotExport()`));
    assert.equal(snapshot.refinementMethod, method);
    assert.ok(snapshot.frame.profile.length > 100 && Object.keys(snapshot.frame.ticks).length === 1);
    const svgPath = await exporter.webContents.executeJavaScript(`(async()=> {
      const s=await window.cifApi.getPlotExport();
      return window.cifApi.savePlotExport({...s.design,format:'svg'},s.view);
    })()`);
    assert.equal(dirname(exportDialog.defaultPath),join(project.path,'exports'));
    const svg=fs.readFileSync(svgPath,'utf8');
    for (const [label,key] of [['wp','rwp'],['p','rp'],['exp','rexp']]) {
      assert.ok(svg.includes(`>${label}</tspan> = ${context.statistics[key].toFixed(1)}%</text>`));
    }
    assert.ok(svg.includes(`GoF = ${context.statistics.gof.toFixed(1)}</text>`));
    exporter.close();
    const firstNativeExport=await api('api/export/result_json',{});
    const secondNativeExport=await api('api/export/result_json',{});
    assert.notEqual(firstNativeExport.path,secondNativeExport.path);
    assert.equal(dirname(secondNativeExport.path),join(project.path,'exports'));
    assert.deepEqual(fs.readFileSync(firstNativeExport.path),fs.readFileSync(secondNativeExport.path));
    const occupiedSidecar=join(project.path,'exports','occupied.json.dispersion.json');
    fs.writeFileSync(occupiedSidecar,'existing provenance');
    await assert.rejects(api('api/export/result_json',{filename:'occupied.json'}),/already exists/);
    assert.equal(fs.readFileSync(occupiedSidecar,'utf8'),'existing provenance');
    assert.equal(fs.existsSync(join(project.path,'exports','occupied.json')),false);

    const toolbarLabels=await js(`[...document.querySelectorAll('header button')].filter(button=>button.getClientRects().length).map(button=>button.textContent.trim())`);
    assert.equal(toolbarLabels.filter(label=>label==='Work Folder').length,1);
    for (const label of ['Experimental Data Folder','Project Output Folder','Export Listing (.lst)','Open…']) {
      assert.ok(!toolbarLabels.includes(label),`${label} is absent`);
    }
    assert.ok(toolbarLabels.includes('Open Listing'));
    const workMenu = () => js(`document.querySelector('[data-desktop-folder]').click()`);
    async function checkWorkFolder() {
      openedPath=undefined;
      await workMenu();
      await js(`document.querySelector('[data-desktop-open-data-folder]').click()`);
      await waitFor('original experimental data folder',()=>openedPath===dirname(experimental.sourcePath));
      await waitFor('Work Folder action to finish',()=>js(`!document.querySelector('[data-desktop-open-data-folder]').disabled`));
    }
    await checkWorkFolder();
    const namedButton=name=>`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(name)})`;
    await workMenu();
    await js(`document.querySelector('[data-desktop-open-project]').click()`);
    await waitFor('desktop data picker on the native wizard',()=>js(`Boolean(document.querySelector('[data-desktop-data-picker]'))`));
    await js(`document.querySelector('[data-desktop-data-picker]').click()`);
    try {
      await waitFor('selected file in the native wizard',()=>js(
        `Boolean(document.querySelector('.wizard .steps li:first-child.done') &&
          document.querySelector('[data-desktop-output-default]')?.textContent.includes(${JSON.stringify(dirname(selectedData))}))`),10000);
    } catch(error) {
      const alert=await outerJs(`document.querySelector('[role="alert"]')?.textContent`);
      throw new Error(`${error.message}; dialog=${Boolean(dataDialog)}; alert=${alert}; wizard=${await js("document.querySelector('.wizard')?.innerText")}`);
    }
    assert.equal(dataDialog.defaultPath,dirname(experimental.sourcePath));
    assert.equal((await api('api/desktop/context')).dataFolder,dirname(selectedData));
    assert.equal((await api('api/project')).path,project.path,'choosing another file does not adopt a new project');
    await js(`(${namedButton('Back to the project')}).click()`);
    await checkWorkFolder();
    await workMenu();
    await js(`document.querySelector('[data-desktop-open-project]').click()`);
    const recentProject=`[...document.querySelectorAll('.wizard .recent li')].find(li=>li.querySelector('.mono')?.textContent.trim()===${JSON.stringify(project.path)})?.querySelector('button')`;
    await waitFor('existing project in the native picker',()=>js(`Boolean(${recentProject})`));
    await js(`(${recentProject}).click()`);
    await waitFor('existing project reopened',()=>js(`!document.querySelector('.wizard')`));
    assert.equal((await api('api/history')).head,completed.node_id);
    assert.equal((await api('api/project')).doc.ui.xray_suite_project.id,project.doc.ui.xray_suite_project.id);

    await api('api/history/checkout',{node_id:history.head});
    assert.equal((await api('api/desktop/context')).statistics.rwp,null);
    await api('api/history/checkout',{node_id:completed.node_id});
    const restored=await outerJs('window.cifApi.rietxGuiPlot()');
    assert.deepEqual(restored.frame,plotSnapshot.frame);
    await waitFor('historical statistics in the header',()=>js(
      `document.querySelector('[data-desktop-statistics]')?.title.includes('restored')`));
    console.log('PASS historical snapshot statistics and curves');
    const nativeHistory=fs.readFileSync(join(project.path,'history.jsonl'));
    const mtime=fs.statSync(listing).mtimeMs;
    await js(`document.querySelector('[data-desktop-open-listing]').click()`);
    await waitFor('automatically generated listing to open',()=>openedPath===listing);
    assert.deepEqual(fs.readFileSync(join(project.path,'history.jsonl')),nativeHistory);
    assert.equal(fs.readFileSync(listing,'utf8'),reportText);
    assert.equal(fs.statSync(listing).mtimeMs,mtime);
    assert.equal(listingPrompt,undefined);
    console.log('PASS Work Folder, automatic listing and Open Listing');

    await waitFor('Open Listing action to finish',()=>js(`!document.querySelector('[data-desktop-open-listing]').disabled`));
    fs.renameSync(listing,listing+'.original');
    openedPath=undefined;
    listingChoice=1;
    await js(`document.querySelector('[data-desktop-open-listing]').click()`);
    await waitFor('missing listing confirmation',()=>listingPrompt?.message.includes('missing'));
    await waitFor('cancelled listing action to finish',()=>js(`!document.querySelector('[data-desktop-open-listing]').disabled`));
    assert.equal(fs.existsSync(listing),false);
    assert.equal(openedPath,undefined);
    listingChoice=0;
    await js(`document.querySelector('[data-desktop-open-listing]').click()`);
    await waitFor('explicitly regenerated listing to open',()=>openedPath===listing);
    const regenerated=fs.readFileSync(listing);
    assert.deepEqual(fs.readFileSync(join(project.path,'history.jsonl')),nativeHistory);

    const previous=monitor.records[processIndex];
    previous.child.kill();
    await waitFor('managed RietX crash notice',()=>outerJs(`!document.querySelector('iframe') && document.body.innerText.includes('RietX stopped unexpectedly')`));
    await outerJs(`[...document.querySelectorAll('button')].find(button=>button.textContent==='Reopen RietX').click()`);
    await waitFor('managed recovery iframe',()=>outerJs(`(() => {
      const error = document.querySelectorAll('[role="alert"]')[1];
      if (error) throw new Error(error.textContent);
      return document.querySelector('iframe')?.src;
    })()`),90000);
    const recovered=await rietxFrame(win);
    const recoveredApi=(route,body)=>rietxApi(recovered.url,route,body);
    const recoveredProject=await rietxApi(recovered.url,'api/project');
    assert.notEqual(recoveredProject.path,project.path);
    assert.equal(dirname(dirname(recoveredProject.path)),dirname(project.path));
    assert.equal(recoveredProject.doc.ui.xray_suite_project.id,project.doc.ui.xray_suite_project.id);
    assert.equal((await rietxApi(recovered.url,'api/desktop/context')).dataFolder,dirname(experimental.sourcePath));
    assert.deepEqual((await outerJs('window.cifApi.rietxGuiPlot()')).frame,plotSnapshot.frame);
    assert.deepEqual(fs.readFileSync(join(project.path,'history.jsonl')),nativeHistory);
    const regeneratedMtime=fs.statSync(listing).mtimeMs;
    listingPrompt=undefined;
    openedPath=undefined;
    await recovered.frame.executeJavaScript(`document.querySelector('[data-desktop-open-listing]').click()`);
    await waitFor('original listing opens after crash recovery',()=>openedPath===listing);
    assert.equal(listingPrompt,undefined);
    assert.deepEqual(fs.readFileSync(listing),regenerated);
    assert.equal(fs.statSync(listing).mtimeMs,regeneratedMtime);

    assert.equal(recoveredProject.data.filename,'experimental.xy');
    assert.notEqual(basename(experimental.sourcePath),recoveredProject.data.filename);
    await assert.rejects(recoveredApi('api/project/new',{pattern:experimental.sourcePath,mode:method}),/project is open/i);
    const archiveRoot=join(dirname(project.path),'archived_projects');
    assert.equal(fs.existsSync(archiveRoot),false,'opening, recovery and repeated fits do not archive');
    const hashes=root=>Object.fromEntries(fs.readdirSync(root,{recursive:true})
      .filter(name=>fs.statSync(join(root,name)).isFile())
      .map(name=>[name,createHash('sha256').update(fs.readFileSync(join(root,name))).digest('hex')]));
    const originalHashes=hashes(project.path), recoveredHashes=hashes(recoveredProject.path);
    await monitor.close(win,monitor.records[processIndex+1]);
    await main.webContents.executeJavaScript(`window.cifApi.openRefinementWindow(${entry.id}, ${JSON.stringify(method)},
      ${JSON.stringify(experimental.id)}, 1.5406)`);
    const replacement=await waitFor('replacement refinement window',()=>BrowserWindow.getAllWindows().find(w=>!before.has(w)));
    const next=await rietxFrame(replacement);
    const nextApi=(route,body)=>rietxApi(next.url,route,body);
    const independent=await nextApi('api/project');
    assert.equal(independent.path,project.path);
    assert.notEqual(independent.doc.ui.xray_suite_project.id,project.doc.ui.xray_suite_project.id);
    assert.equal(independent.doc.ui.xray_suite_project.source,experimental.sourcePath);
    const [archiveName]=fs.readdirSync(archiveRoot);
    assert.match(archiveName,/^\d{8}_\d{6}(?:-\d+)?$/);
    const archive=join(archiveRoot,archiveName), archivedProject=join(archive,basename(project.path));
    assert.deepEqual(hashes(archivedProject),originalHashes);
    assert.deepEqual(hashes(join(archive,basename(dirname(recoveredProject.path))+'.rex')),recoveredHashes);
    const archivedReport=join(archive,basename(listing));
    assert.deepEqual(fs.readFileSync(archivedReport),regenerated);
    assert.equal(fs.statSync(archivedReport).mtimeMs,regeneratedMtime);
    assert.equal(fs.existsSync(listing),false);
    await nextApi('api/run',{kind:'stage',stage:{name:'Independent fit',turn_on:['phases.*.scale'],max_iter:3}});
    await waitFor('independent fit saved',async()=>{
      const state=await nextApi('api/run/state');
      if(state.state!=='idle')return false;
      assert.ok(state.run.node_id && !state.run.error,JSON.stringify(state.run));
      return true;
    });
    assert.deepEqual(await nextApi('api/desktop/listing'),{path:listing,status:'current'});
    const newReport=fs.readFileSync(listing);
    openedPath=undefined;
    await next.frame.executeJavaScript(`document.querySelector('[data-desktop-open-listing]').click()`);
    await waitFor('new project listing opens',()=>openedPath===listing);
    const opened=await nextApi('api/project/open',{path:archivedProject});
    assert.equal(opened.doc.ui.xray_suite_project.id,project.doc.ui.xray_suite_project.id);
    assert.equal((await nextApi('api/history')).head,completed.node_id);
    assert.deepEqual(await nextApi('api/desktop/listing'),{path:archivedReport,status:'current'});
    assert.deepEqual(fs.readFileSync(listing),newReport);
    assert.equal(fs.readdirSync(archiveRoot).length,1);
    console.log('PASS closed project and recovery copy archived byte-for-byte, new listing opens, archived history reopens');
    await monitor.close(replacement,monitor.records[processIndex+2]);
  } else {
    assert.equal(monitor.records.length, processIndex + 1);
    await monitor.close(win, monitor.records[processIndex]);
  }
  console.log(`PASS ${method}: production launch, real fit, result curves and subprocess shutdown`);
  if (method === 'rietveld') console.log('PASS Rietveld Cancel/restart, visible M01 warning, plot controls, report and export');
}

async function run() {
  const fixture = await makeFixture(root, profile);
  const cifFolder = join(profile, 'cifs');
  fs.mkdirSync(cifFolder);
  const cif = join(cifFolder, 'nacl.cif');
  fs.writeFileSync(cif, fixture.cifText);
  const pattern = join(profile, 'NaCl μ scan.xy');
  const original = fixture.points.map(point => point.join(' ')).join('\n');
  fs.writeFileSync(pattern, original);
  const hash = value => createHash('sha256').update(value).digest('hex');
  const patternHash=hash(fs.readFileSync(pattern)), cifHash=hash(fs.readFileSync(cif));
  const secondFolder=join(profile,'Different dataset folder');
  fs.mkdirSync(secondFolder);
  selectedData=join(secondFolder,'second.xy');
  fs.writeFileSync(selectedData,original);
  let selection = cifFolder;
  dialog.showOpenDialog = async (...args) => {
    const options=args.at(-1);
    if(options.title==='Choose a data file') {
      dataDialog=options;
      return {canceled:false,filePaths:[selectedData]};
    }
    return {canceled:false, filePaths:[selection]};
  };

  await import(pathToFileURL(join(root,'dist-electron/main/index.js')).href);
  const main = await waitFor('production main window', () => BrowserWindow.getAllWindows()[0]);
  const js = code => main.webContents.executeJavaScript(code);
  await waitFor('main window preload', () => js('Boolean(window.cifApi)'));
  assert.equal((await js('window.cifApi.importCifFolder()')).importedCount, 1);
  const entries = await js('window.cifApi.getAllEntries()');
  assert.equal(entries.length, 1);
  selection = pattern;
  const experimental = await js('window.cifApi.importExperimental()');
  assert.equal(experimental.points.length, fixture.points.length);
  for (const method of ['rietveld', 'lebail', 'pawley']) await verifyMethod(main, entries[0], experimental, method);
  assert.equal(hash(fs.readFileSync(pattern)),patternHash);
  assert.equal(hash(fs.readFileSync(cif)),cifHash);
}

run().then(() => monitor.finish(), error => monitor.finish(error));
