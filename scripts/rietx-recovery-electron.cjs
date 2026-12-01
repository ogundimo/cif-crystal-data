const assert = require('node:assert/strict');
const {app, BrowserWindow} = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {createServer} = require('node:net');
const processes = require('node:child_process');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'xray-rietx-recovery-'));
const children = [];
app.setAppPath(root);
app.setPath('userData', profile);
app.commandLine.appendSwitch('disable-gpu');
require.extensions['.ts'] = (module, file) => module._compile(ts.transpileModule(
  fs.readFileSync(file, 'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022}}
).outputText, file);

const spawn = processes.spawn;
processes.spawn = (...args) => {
  const child = spawn(...args);
  if (args[1]?.some(arg => arg.endsWith('gui_bridge.py'))) {
    children.push({child, exited:new Promise(resolve => child.once('close', resolve))});
  }
  return child;
};
const cif = `data_recovery
_cell_length_a 5.64
_cell_length_b 5.64
_cell_length_c 5.64
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
_space_group_name_H-M_alt 'P 1'
_space_group_IT_number 1
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
Na1 Na 0 0 0
Cl1 Cl .5 .5 .5
`;
require('../src/main/refinement.ts').getExperimental = () => ({
  fileName:'recovery.xy',
  points:Array.from({length:401}, (_, i) => ({twoTheta:15 + i / 10, intensity:100 + i % 5})),
});
require('../src/main/rietxGui.ts').registerRietxGui(async () => ({text:cif, formula:'NaCl', warnings:[]}));

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function wait(description, test) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const result = await test();
    if (result) return result;
    await pause(50);
  }
  throw new Error(`Timed out waiting for ${description}. Test data: ${profile}`);
}
async function api(url, route, body) {
  const response = await fetch(url + route, body && {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body),
  });
  const data = await response.json();
  assert.ok(response.ok, JSON.stringify(data));
  return data;
}
async function unusedLocalUrl() {
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const {port} = server.address();
  await new Promise(resolve => server.close(resolve));
  return `http://127.0.0.1:${port}/`;
}
async function run() {
  const win = new BrowserWindow({show:false, webPreferences:{
    preload:path.join(root,'dist-electron/preload/index.cjs'), contextIsolation:true, backgroundThrottling:false,
  }});
  const js = code => win.webContents.executeJavaScript(code);
  const iframe = () => js("document.querySelector('iframe')?.src");
  const text = () => js('document.body.innerText');
  const crash = () => wait('recovery screen', async () => !await iframe() && /RietX stopped unexpectedly/.test(await text()));
  const reopen = () => js("[...document.querySelectorAll('button')].find(b => b.textContent === 'Reopen RietX').click()");
  await win.loadFile(path.join(root,'dist/index.html'), {query:{
    view:'refinement', entryIds:'1', method:'rietveld', experimentalId:'test', wavelength:'1.5406',
  }});

  const url = await wait('initial RietX URL', iframe);
  const first = children[0];
  const initial = await api(url, 'api/project');
  assert.equal(initial.n_phases, 1);
  const adoptedPath = path.join(profile, 'adopted.rex');
  fs.cpSync(initial.path, adoptedPath, {recursive:true});
  const project = await api(url, 'api/project/open', {path:adoptedPath});
  assert.equal(project.path, adoptedPath);
  const {head} = await api(url, 'api/history');
  assert.ok(head);
  await api(url, 'api/history/tag', {node_id:head, name:'saved-before-exit'});
  const history = await api(url, 'api/history');
  assert.ok(history.nodes.find(node => node.id === head).tags.includes('saved-before-exit'));
  const oldDoc = fs.readFileSync(path.join(project.path, 'project.json'));
  const oldHistory = fs.readFileSync(path.join(project.path, 'history.jsonl'));

  // A dead localhost navigation by itself must leave the process and UI running.
  const badUrl = await unusedLocalUrl();
  await js(`void (document.querySelector('iframe').src = ${JSON.stringify(badUrl)})`);
  await assert.rejects(fetch(badUrl), error => error.cause?.code === 'ECONNREFUSED');
  assert.equal(await iframe(), badUrl);
  assert.doesNotMatch(await text(), /RietX stopped unexpectedly/);
  assert.equal(first.child.exitCode, null);
  await js(`void (document.querySelector('iframe').src = ${JSON.stringify(url)})`);
  assert.equal((await api(url, 'api/history')).head, head);

  first.child.kill();
  await first.exited;
  await crash();
  assert.match(await text(), /Unsaved changes/);
  assert.equal(children.length, 1, 'no automatic restart');
  const log = path.join(path.dirname(initial.path), 'gui-startup.log');
  await wait('exit diagnostic log', () => fs.existsSync(log) && fs.readFileSync(log, 'utf8').includes(`PID: ${first.child.pid}`));
  await reopen();
  const nextUrl = await wait('reopened RietX URL', iframe);
  const second = children[1];
  assert.notEqual(second.child.pid, first.child.pid);
  const next = await api(nextUrl, 'api/project');
  assert.notEqual(next.path, project.path);
  assert.deepEqual(await api(nextUrl, 'api/history'), history);
  assert.deepEqual(fs.readFileSync(path.join(project.path, 'project.json')), oldDoc);
  assert.deepEqual(fs.readFileSync(path.join(project.path, 'history.jsonl')), oldHistory);

  second.child.kill();
  await second.exited;
  await crash();
  fs.writeFileSync(path.join(next.path, 'history.jsonl'), 'corrupt fixture history');
  await reopen();
  await wait('actionable invalid project error', async () => /Could not reopen the saved RietX project/.test(await text()));
  assert.equal(await iframe(), undefined);
  assert.deepEqual(fs.readFileSync(path.join(project.path, 'history.jsonl')), oldHistory);
  await children[2].exited;

  fs.writeFileSync(path.join(next.path, 'history.jsonl'), oldHistory);
  await reopen();
  const finalUrl = await wait('retry with restored project', iframe);
  assert.equal((await api(finalUrl, 'api/history')).head, head);
  win.destroy();
  await wait('intentional subprocess termination', () => children[3].child.exitCode !== null || children[3].child.signalCode !== null);
  await children[3].exited;
  console.log('PASS RietX startup, connection-only failure, process exit, explicit recovery, preserved history, corrupt-project retry, and intentional shutdown');
}

app.on('window-all-closed', () => {});
app.whenReady().then(run).then(() => app.quit(), error => {
  console.error(error);
  for (const {child} of children) child.kill();
  app.exit(1);
});
