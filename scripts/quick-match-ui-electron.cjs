const assert = require('node:assert/strict');
const { app, BrowserWindow } = require('electron');
const { mkdtempSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
app.setPath('userData', mkdtempSync(join(tmpdir(), 'quick-match-ui-')));
app.commandLine.appendSwitch('disable-gpu');
async function run() {
  const window = new BrowserWindow({ width: 1200, height: 800, show: false, webPreferences: { contextIsolation: true, backgroundThrottling: false } });
  const errors = [];
  window.webContents.on('console-message', details => { if (details.level === 'error') errors.push(details.message); });
  const js = expression => window.webContents.executeJavaScript(expression);
  const wait = async expression => {
    const until = Date.now() + 10000;
    while (Date.now() < until) {
      if (await js(expression)) return;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw new Error('Timed out: ' + expression);
  };
  const edit = (label, value) => js(`(() => {
    const input = document.querySelector('[aria-label="Quick Match"] input[aria-label="${label}"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '${value}');
    input.dispatchEvent(new Event('input', {bubbles:true}));
  })()`);
  const paths = () => js(`Array.from(document.querySelectorAll('[data-role="pxrd-profile"]')).map(p=>({id:p.dataset.patternId,path:p.getAttribute('d')}))`);
  await window.loadURL(process.env.CIF_UI_TEST_URL);
  await wait(`!!document.querySelector('[aria-label="Quick Match"]') && !!document.querySelector('[data-role="pxrd-profile"]')`);
  // Close the search overlay so screenshots show the tested workspace.
  await js(`document.querySelector('[role="dialog"]')?.remove()`);
  assert.equal(await js(`document.querySelector('[aria-label="Quick Match"] input[type="checkbox"]').checked`), true);
  assert.equal(await js(`document.querySelectorAll('[aria-label="Quick Match"] input[type="number"]').length`), 8, 'triclinic has six cell fields, scale and offset');
  await js(`document.querySelector('[data-testid="pxrd-keep-pattern"]').click()`);
  const initial = await paths();
  await edit('Cell scale [%]', 1);
  await wait(`document.querySelector('[aria-label="Cell scale [%]"]').value === '1'`);
  const shifted = await paths();
  assert.notEqual(shifted[0].path, initial[0].path, 'live scale must redraw curve');
  await js(`document.querySelector('tr[data-entry-id="2"]').click()`);
  await wait(`document.querySelectorAll('[data-testid="pxrd-pattern-row"]').length === 2`);
  await wait(`document.querySelector('[aria-label="Cell scale [%]"]').value === '0'`);
  const second = await paths();
  assert.equal(second[0].path, shifted[0].path, 'adding a phase preserves adjusted first phase');
  await edit('2θ offset [°]', .2);
  const offset = await paths();
  assert.equal(offset[0].path, second[0].path, 'second phase adjustment must leave first curve unchanged');
  assert.notEqual(offset[1].path, second[1].path);
  await js(`document.querySelector('[data-testid="pxrd-pattern-row"] button').click()`);
  assert.equal(await js(`document.querySelector('[aria-label="Cell scale [%]"]').value`), '1', 'tab selection restores its own controls');
  await js(`Array.from(document.querySelector('[aria-label="Quick Match"]').querySelectorAll('button')).find(b=>b.textContent==='Reset').click()`);
  const reset = await paths();
  assert.equal(reset[0].path, initial[0].path, 'reset restores original profile');
  assert.equal(reset[1].path, offset[1].path, 'reset must leave other phase untouched');
  for (const width of [1100, 800]) {
    await window.setSize(width, 800);
    await new Promise(resolve => setTimeout(resolve, 100));
    const layout = await js(`(() => {const group=document.querySelector('[aria-label="Quick Match"]'), g=group.getBoundingClientRect();return {inside:Array.from(group.querySelectorAll('input,button')).every(e=>{const r=e.getBoundingClientRect();return r.left>=g.left && r.right<=g.right+1;}), height:document.querySelector('[data-testid="pxrd-chart"]').getBoundingClientRect().height};})()`);
    assert.ok(layout.inside && layout.height >= 180, 'controls wrap within toolbar and leave usable plot');
  }
  assert.deepEqual(errors, [], 'renderer errors');
  window.destroy();
  console.log('Quick Match UI passed: live updates, per-phase retention, reset, and responsive layout.');
}
app.whenReady().then(run).then(()=>app.exit(0)).catch(error=>{console.error(error);app.exit(1);});
