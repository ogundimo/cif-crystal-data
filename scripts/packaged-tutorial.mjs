import assert from 'node:assert/strict';
import { cp, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

async function waitFor(label, check, timeout = 30_000) {
  const deadline = Date.now() + timeout;
  do {
    const value = await check();
    if (value) return value;
    await delay(100);
  } while (Date.now() < deadline);
  throw new Error(`Timed out waiting for ${label}`);
}

const button = label => `[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)})`;
const click = (js, label) => js(`${button(label)}.click();void 0`);

export async function packagedTutorial(run, { profile, resourcesPath, version }) {
  const work = join(profile, 'NaCl release smoke');
  const companion = join(resourcesPath, 'docs', 'manual-example');
  await mkdir(work);
  await cp(companion, work, { recursive: true });
  const xy = join(work, 'data', 'NaCl-synthetic.xy');
  const cif = join(companion, 'data', 'import', 'NaCl-9008678.cif');
  const sourceScan = await readFile(xy);
  const sourceCif = await readFile(cif);

  await waitFor('JSmol model', () => run.ui(`!!document.querySelector('[aria-label="Crystal structure viewer"] canvas')`), 60_000);
  await click(run.ui, 'Edit Structure');
  await waitFor('integrated editor sites and JSmol', () => run.ui(`
    document.querySelectorAll('[data-testid="virtual-atom-row"]').length === 2 &&
    !!document.querySelector('[data-testid="structure-editing-workspace"] canvas')
  `));
  const firstBragg = () => run.ui(`Number(document.querySelector('[data-role="pxrd-bragg-tick"]')?.dataset.twoTheta)`);
  const original = await firstBragg();
  assert.ok(original > 25 && original < 29);
  await run.ui(`(() => {
    const input = document.querySelector('[aria-label="Cell scale [%]"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'1');
    input.dispatchEvent(new Event('input',{bubbles:true}));
  })()`);
  await waitFor('Quick Match Bragg update', async () => (await firstBragg()) < original - .1);
  await click(run.ui, 'Reset');
  await waitFor('Quick Match reset', async () => Math.abs((await firstBragg()) - original) < 1e-6);
  await run.ui(`document.querySelector('[data-testid="structure-editor-titlebar"] [aria-label="Close"]').click();void 0`);

  await run.main(`__smoke.electron.dialog.showOpenDialog=async()=>({canceled:false,filePaths:[${JSON.stringify(xy)}]});true`);
  await click(run.ui, 'Import Exp.');
  await waitFor('imported NaCl scan', () => run.ui(`!!document.querySelector('[data-testid="experimental-pattern-row"]')`));
  await click(run.ui, 'Refine ▾');
  await click(run.ui, 'Rietveld');
  const windowExpr = `__smoke.electron.BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('view=refinement'))`;
  const url = await waitFor('packaged RietX', () => run.main(`
    ${windowExpr}?.webContents.executeJavaScript("document.querySelector('iframe')?.src || null")
  `), 90_000);
  assert.ok(/^http:\/\/127\.0\.0\.1:/.test(url), url);
  const frame = expression => run.main(`
    ${windowExpr}.webContents.mainFrame.frames.find(f=>f.url===${JSON.stringify(url)})?.executeJavaScript(${JSON.stringify(expression)})
  `);
  await waitFor('default Model tab', () => frame(`!!document.querySelector('[data-desktop-view="Model"].on')`));
  assert.equal(await frame(`getComputedStyle(document.querySelector('[data-desktop-run]')).backgroundColor`), 'rgb(8, 127, 112)');
  async function api(route, body) {
    const response = await fetch(new URL('api/' + route, url), {
      signal: AbortSignal.timeout(20_000),
      ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
    assert.ok(response.ok, `${route}: ${response.status} ${response.statusText}`);
    return response.json();
  }
  assert.equal((await api('version')).package_version, '1.4.0');
  for (const [name, turn_on] of [
    ['Background and scale', ['phases.*.scale', 'instrument.background.c*']],
    ['Zero and cubic cell', ['instrument.zero_shift', 'phases.*.cell.a']],
    ['Profile W and X', ['instrument.profile.w', 'instrument.profile.x']],
  ]) {
    await api('run', { kind: 'stage', stage: { name, turn_on, max_iter: 35 } });
    await waitFor(name, async () => {
      const state = await api('run/state');
      if (state.state !== 'idle') return false;
      assert.equal(state.run?.status, 'converged', JSON.stringify(state));
      return true;
    }, 120_000);
  }
  const { result } = await api('result');
  assert.ok(result.statistics.rwp < .08, JSON.stringify(result.statistics));
  const fresh = await api('project');
  assert.equal(fresh.n_nodes, 4);
  const listingPath = join(work, 'data', 'NaCl-synthetic_rietveld.lst');
  const listing = await waitFor('automatic listing', async () => {
    const text = await readFile(listingPath, 'utf8').catch(() => '');
    return text.includes('Profile W and X') && text;
  });
  assert.ok(listing.includes(`X-ray Suite ${version} | RietX 1.4.0`));
  assert.match(listing, /FINAL AGREEMENT FACTORS/);
  await click(frame, 'Open Listing');
  await waitFor('Open Listing points to the working listing', async () => (await run.main('__smoke.manualPath')) === listingPath);

  await click(frame, 'Export Plot');
  const exportWindow = `__smoke.electron.BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('view=plot-export'))`;
  const exportUi = expression => run.main(`${exportWindow}?.webContents.executeJavaScript(${JSON.stringify(expression)})`);
  const svgPath = join(work, 'fit.svg');
  await run.main(`__smoke.electron.dialog.showSaveDialog=async()=>({canceled:false,filePath:${JSON.stringify(svgPath)}});true`);
  await waitFor('refinement plot export', () => exportUi(`!!document.querySelector('[aria-label="Export format"]')`));
  await exportUi(`(() => {
    const field=document.querySelector('[aria-label="Export format"]');
    field.value='svg';field.dispatchEvent(new Event('change',{bubbles:true}));
  })()`);
  await click(exportUi, 'Save plot…');
  const svg = await waitFor('saved refinement SVG', () => readFile(svgPath, 'utf8').catch(() => ''));
  assert.match(svg, /<svg[\s>]/);
  await run.main(`${exportWindow}.close();true`);

  assert.equal((await api('project/open', { path: fresh.path })).head, fresh.head);
  const sample = await api('project/open', { path: join(work, 'NaCl-synthetic.rex') });
  assert.equal(sample.n_nodes, 4);
  assert.equal(sample.head, fresh.head);
  await run.main(`${windowExpr}.close();true`);
  await waitFor('RietX subprocess exit', async () => {
    try { await fetch(url, { signal: AbortSignal.timeout(1000) }); return false; }
    catch { return true; }
  });
  assert.deepEqual(await readFile(xy), sourceScan);
  assert.deepEqual(await readFile(cif), sourceCif);
  console.log(`Packaged editor, Quick Match, RietX Model, three NaCl stages, listing, SVG, both reopened projects and clean RietX shutdown passed. Rwp ${(result.statistics.rwp * 100).toFixed(2)}%.`);
}
