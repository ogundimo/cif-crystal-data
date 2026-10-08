const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { join } = require('node:path');
const run = promisify(execFile);
const python = process.env.XYLIB_PYTHON || join(__dirname, 'runtime', 'python', 'python.exe');
async function engine(args) {
  try {
    const {stdout} = await run(python, [join(__dirname, 'bridge.py'), ...args], {windowsHide:true, timeout:60000, maxBuffer:64*1024*1024});
    return JSON.parse(stdout);
  } catch(error) {
    let message = error.message;
    try { message = JSON.parse(error.stdout).error || message; } catch {}
    throw new Error(message);
  }
app.whenReady().then(() => {
  const win = new BrowserWindow({width:1150,height:820,title:'PXRD converter — Test prototype',webPreferences:{preload:join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
  win.webContents.setWindowOpenHandler(() => ({action:'deny'}));
  win.webContents.on('will-navigate', event => event.preventDefault());
  ipcMain.handle('prototype:formats', () => engine(['--formats']));
  ipcMain.handle('prototype:open', async (_, format) => {
    const info = await engine(['--formats']);
    if (format && !info.formats.some(f=>f.name===format)) throw new Error('Unknown format');
    const file = await dialog.showOpenDialog(win, {title:'Open experimental data',properties:['openFile'],filters:[{name:'All xylib formats',extensions:['*']}]});
    if (file.canceled) return null;
    return engine([file.filePaths[0],format || '']);
  });
  win.loadFile(join(__dirname,'index.html'));
});
app.on('window-all-closed', () => app.quit());
