// Exercise the real Manual button, preload and main handler without launching
// an external PDF viewer or using the user's existing library/profile.
const assert = require('node:assert/strict');
const { app, BrowserWindow, shell } = require('electron');
const { readFileSync, mkdirSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const root = resolve(__dirname, '..');
const profile = join(root, 'tmp', 'manual-smoke', String(Date.now()));
mkdirSync(profile, { recursive: true });
app.setAppPath(root);
app.setPath('userData', profile);
app.commandLine.appendSwitch('disable-gpu');
app.on('browser-window-created', (_, win) => win.hide());
let opened;
shell.openPath = async path => { opened = path; return ''; };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const timeout = setTimeout(() => { console.error('Manual smoke timed out'); app.exit(1); }, 30000);
(async () => {
  const resources = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).build.extraResources;
  const pdf = resources.find(item => item.to === 'docs/X-ray Suite User Manual.pdf');
  assert.ok(pdf, 'Manual is included in packaged resources');
  assert.equal(readFileSync(join(root, pdf.from)).subarray(0, 5).toString(), '%PDF-');
  await import(pathToFileURL(join(root, 'dist-electron/main/index.js')).href);
  await app.whenReady();
  let win;
  for (let i = 0; i < 200; i++) {
    win = BrowserWindow.getAllWindows()[0];
    if (win && await win.webContents.executeJavaScript(`!!document.querySelector('button[title="Open the user manual PDF"]')`).catch(() => false)) break;
    await pause(50);
  }
  assert.ok(win, 'Main window loaded');
  await win.webContents.executeJavaScript(`document.querySelector('button[title="Open the user manual PDF"]').click()`);
  for (let i = 0; i < 100 && !opened; i++) await pause(25);
  assert.equal(opened, join(root, 'docs', 'X-ray Suite User Manual.pdf'));
  console.log('PASS: Manual button -> preload -> IPC -> system PDF openPath; packaged resource exists.');
  clearTimeout(timeout);
  app.exit(0);
})().catch(error => { console.error(error); clearTimeout(timeout); app.exit(1); });
