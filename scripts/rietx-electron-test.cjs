const assert = require('node:assert/strict');
const {app, BrowserWindow} = require('electron');
const processes = require('node:child_process');
const {syncBuiltinESMExports} = require('node:module');
const {join} = require('node:path');

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitFor(label, check, timeout = 30000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await pause(50);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function makeFixture(root, profile, multiphase = false) {
  const {refinementPython} = await import('./refinement-runtime.mjs');
  const file = join(profile, 'fixture.json');
  const generated = processes.spawnSync(refinementPython(join(root,'.tools','rietx-runtime')),
    ['-B', '-s', join(root,'engine','test_refinement.py'), multiphase ? '--multiphase-fixture' : '--fixture', file],
    {windowsHide:true, encoding:'utf8', timeout:90000, env:{
      ...process.env, OPENBLAS_NUM_THREADS:'1', OMP_NUM_THREADS:'1', NUMBA_CACHE_DIR:join(profile,'fixture-cache'),
    }});
  assert.equal(generated.status, 0, generated.error?.message || generated.stderr);
  return JSON.parse(require('node:fs').readFileSync(file, 'utf8'));
}

function monitorRietx(profile) {
  const records = [];
  const spawn = processes.spawn;
  processes.spawn = function(command, args, ...options) {
    const child = spawn.call(this, command, args, ...options);
    if (Array.isArray(args) && args[1]?.endsWith('gui_bridge.py')) {
      const record = {child, request:args[2], stderr:'', closed:false};
      records.push(record);
      child.stderr.on('data', data => { record.stderr = (record.stderr + data).slice(-4000); });
      child.once('close', (code, signal) => Object.assign(record, {closed:true, code, signal}));
    }
    return child;
  };
  syncBuiltinESMExports();
  const diagnostics = () => JSON.stringify(records.map(({child, request, code, signal, stderr}) =>
    ({pid:child.pid, request, code, signal, stderr})), null, 2);

  return {
    records,
    async close(win, record) {
      assert.ok(!record.closed && record.child.exitCode === null && record.child.signalCode === null,
        `RietX subprocess ${record.child.pid} exited before intentional window closure`);
      win.close();
      await waitFor(`RietX subprocess ${record.child.pid} to close`, () => record.closed, 10000);
    },
    async finish(error) {
      if (error) {
        console.error(error);
        console.error(`Test profile: ${profile}\nRietX processes: ${diagnostics()}`);
      }
      // Quit after closing windows so Electron's ownership handlers can run.
      app.on('before-quit', event => event.preventDefault());
      for (const win of BrowserWindow.getAllWindows()) win.destroy();
      try {
        await waitFor('test-owned RietX subprocesses to close', () => records.every(r => r.closed), 5000);
      } catch (cleanupError) {
        console.error(cleanupError);
        error ||= cleanupError;
        for (const record of records) if (!record.closed) record.child.kill();
        await waitFor('forced test subprocess cleanup', () => records.every(r => r.closed), 5000)
          .catch(console.error);
      }
      processes.spawn = spawn;
      syncBuiltinESMExports();
      app.exit(error ? 1 : 0);
    },
  };
}

async function rietxFrame(win) {
  const url = await waitFor('RietX ready URL', () => win.webContents.executeJavaScript(`(() => {
    const url = document.querySelector('iframe')?.src;
    const alert = document.querySelector('[role="alert"]');
    if (!url && alert) throw new Error(alert.textContent);
    return url;
  })()`), 90000);
  const frame = await waitFor('embedded RietX document', () => win.webContents.mainFrame.frames.find(f => f.url === url));
  await waitFor('initialized RietX plot', () => frame.executeJavaScript(
    `Boolean(document.querySelector('[aria-label="diffraction pattern"]')?.__desktop)`));
  return {frame, url};
}

async function rietxApi(url, route, body, method = body === undefined ? 'GET' : 'POST') {
  const response = await fetch(new URL(route, url), {
    method, signal:AbortSignal.timeout(15000),
    ...(body === undefined ? {} : {headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)}),
  }).catch(error => {
    throw new Error(`${method} ${url}${route}: ${error.cause?.code ?? error.message}`, {cause:error});
  });
  const data = await response.text();
  assert.ok(response.ok, `${method} ${route} returned ${response.status}: ${data}`);
  return JSON.parse(data);
}

module.exports = {makeFixture, monitorRietx, pause, rietxApi, rietxFrame, waitFor};
