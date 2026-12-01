import { isPxrdEligible, INCOMPLETE_STRUCTURE } from '../shared/structureEligibility';
import { registerRietxGui } from './rietxGui';
import { startupTiming, startupTracing } from './startupTiming';
import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron';
import { stat, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  EntryRow,
  PublicationLookupRequest,
  SearchFilter,
  SearchPageRequest,
  SearchSortColumn
} from '../shared/types';
import { validateSearchFilter } from './searchFilterValidation';
import { ImportWorkerError, runImportWorker } from './importRunner';
import { buildDatabaseInitializationMessage } from './databaseDiagnostics';
import { buildCifExportFilename, buildPxrdExportFilename, exportCifBlock, readCifDataBlock } from './exportCif';
import { resolvePublication } from './publicationResolver';
import { getExperimental, registerRefinementHandlers } from './refinement';
import { registerPlotExportHandlers } from './plotExport';
import { movableWindowBounds,recoverMovableWindow } from './windowBounds';
import type { Rectangle } from 'electron';
import { storedStructureCif } from './refinementSource';
import { XRAY_WAVELENGTHS, REFINEMENT_METHODS, METHOD_LABELS, type RefinementMethod } from '../shared/refinement';

startupTiming('main.module', { pid: process.pid, processUptimeMs: process.uptime() * 1000 });

// Keep existing databases, settings and refinement projects across the rename.
const existingUserData = app.getPath('userData');
app.setName('X-ray Suite');
app.setPath('userData', existingUserData);

const __dirname = fileURLToPath(new URL('.', import.meta.url));
type DbModule = typeof import('./db');

let dbReady: Promise<DbModule> | null = null;
let dataMutationInFlight: 'import' | 'refresh' | 'clear' | null = null;
let lastDatabaseErrorMessage: string | null = null;
const refinementWindows = new Map<string, BrowserWindow>();
let refinementBounds:Rectangle|undefined;

function databaseInitializationError(error: unknown): Error {
  const databasePath = join(app.getPath('userData'), 'cif-local.db');
  const message = buildDatabaseInitializationMessage(databasePath, error);
  if (message !== lastDatabaseErrorMessage) {
    lastDatabaseErrorMessage = message;
    dialog.showErrorBox('CIF database unavailable', message);
  }
  return new Error(message, { cause: error });
}

/**
 * Load the native SQLite module only when the renderer first needs data.
 * This lets Electron create and paint the application window before Windows
 * performs any native-module loading/security scanning.
 */
function getDbModule(): Promise<DbModule> {
  if (!dbReady) {
    startupTiming('database.module.begin');
    dbReady = import('./db')
      .then((database) => {
        startupTiming('database.open.begin');
        database.initDb(app.getPath('userData'), app.getVersion());
        startupTiming('database.open.end');
        lastDatabaseErrorMessage = null;
        return database;
      })
      .catch((error) => {
        startupTiming('database.error');
        dbReady = null;
        throw databaseInitializationError(error);
      });
  }
  return dbReady;
}

function createWindow(): void {
  startupTiming('window.create.begin');
  const win = new BrowserWindow({
    title: 'X-ray Suite',
    width: 1200,
    height: 800,
    minWidth: 1100,
    minHeight: 650,
    backgroundColor: '#f3f3f3',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  startupTiming('window.create.end');
  if (startupTracing) {
    if (win.isVisible()) startupTiming('window.visible');
    else win.once('show', () => startupTiming('window.visible'));
    win.once('ready-to-show', () => startupTiming('window.firstFrame'));
    win.webContents.once('did-finish-load', () => startupTiming('renderer.loaded'));
    win.webContents.ipc.on('cif:startupTiming', (event, stage: unknown, timeMs: unknown) => {
      if (event.senderFrame === win.webContents.mainFrame && typeof stage === 'string' &&
          /^[a-zA-Z.]{1,64}$/.test(stage) && typeof timeMs === 'number' && Number.isFinite(timeMs)) {
        startupTiming(stage, undefined, timeMs);
      }
    });
  }

  let detachedBounds:Rectangle|undefined;
  win.webContents.setWindowOpenHandler(({url,frameName})=>{
    if(url!=='about:blank'||frameName!=='xray-structure-editor')return {action:'deny'};
    return {action:'allow',overrideBrowserWindowOptions:{
      ...movableWindowBounds(760,540,360,240,win,detachedBounds),
      title:'Edit Structure — X-ray Suite',autoHideMenuBar:true,backgroundColor:'#f3f3f3'
    }};
  });
  win.webContents.on('did-create-window',child=>{
    child.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    child.webContents.on('will-navigate',event=>event.preventDefault());
    recoverMovableWindow(child,360,240,bounds=>{detachedBounds=bounds;});
  });

  startupTiming('renderer.load.begin');
  if (process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    win.loadFile(join(__dirname, '../../dist/index.html'));
  }
}

app.on('browser-window-created', (_event, window) => {
  const iconFile = process.platform === 'win32' ? 'app-icon.ico' : 'app-icon.png';
  window.setIcon(join(app.getAppPath(), app.isPackaged ? 'dist' : 'src/renderer/public', iconFile));
});

app.whenReady().then(() => {
  startupTiming('main.ready');
  registerPlotExportHandlers(__dirname);
  [registerRefinementHandlers, registerRietxGui].forEach(register => register(async entryId => {
    const database = await getDbModule();
    const entry = database.getDb().prepare('SELECT * FROM entries WHERE id = ?').get(entryId) as EntryRow | undefined;
    if (!entry) throw new Error('The selected structure is no longer in the database.');
    return { text: storedStructureCif(entry, database.getAtomSites(entryId), database.getSymmetryOperations(entryId), database.getAtomSiteAnisotropic(entryId)),
      warnings: [], formula: entry.formula, entryId };

  }));
  ipcMain.handle('cif:openRefinementWindow', async (_event, entryId: unknown, method: RefinementMethod, experimentalId?: unknown, wavelength?: unknown, entryIds?: number[]) => {
    if (typeof entryId !== 'number' || !Number.isInteger(entryId) || entryId < 1) {
      throw new TypeError('Invalid entry id');
    }
    if (!REFINEMENT_METHODS.includes(method)) throw new Error('Invalid refinement method');
    if (entryIds && (!Array.isArray(entryIds) || entryIds.length > 6 || entryIds.some(id=>!Number.isInteger(id)||id<1))) throw new Error('Invalid phases');
    const windowKey = (entryIds || [entryId]).join(',') + ':' + method + ':' + String(experimentalId);
    if (experimentalId !== undefined) getExperimental(experimentalId);
    if (wavelength !== undefined && !XRAY_WAVELENGTHS.some(option => option.wavelength === wavelength)) throw new Error('Invalid wavelength');
    const existing = refinementWindows.get(windowKey);
    if (existing && !existing.isDestroyed()) {
      if (existing.isMinimized()) existing.restore();
      existing.focus();
      return;
    }
    const database = await getDbModule();
    const entry = database.getDb().prepare('SELECT * FROM entries WHERE id = ?').get(entryId) as EntryRow | undefined;
    if (!entry) throw new Error('The selected compound is no longer in the database.');
    for(const id of entryIds || [entryId]) {
      const phase=database.getDb().prepare('SELECT * FROM entries WHERE id = ?').get(id) as EntryRow|undefined;
      if(!phase || !isPxrdEligible(phase,{atomSites:database.getAtomSites(id),symmetryOperations:database.getSymmetryOperations(id)})) {
        throw new Error(`${phase?.formula ?? id}: ${INCOMPLETE_STRUCTURE}`);
      }
    }
    // Recheck after database initialization, which may have yielded to another request.
    const pending = refinementWindows.get(windowKey);
    if (pending && !pending.isDestroyed()) { pending.focus(); return; }
    const query = {
      view: 'refinement', entryIds: (entryIds || [entryId]).join(','), entryId: String(entryId), method, formula: entry.formula, spaceGroup: entry.space_group,
      experimentalId: typeof experimentalId === 'string' ? experimentalId : '',
      wavelength: String(wavelength ?? 1.5406),
      a: String(entry.cell_a_angstrom ?? (entry.cell_a ?? Number.NaN) * 10),
      b: String(entry.cell_b_angstrom ?? (entry.cell_b ?? Number.NaN) * 10),
      c: String(entry.cell_c_angstrom ?? (entry.cell_c ?? Number.NaN) * 10),
      alpha: String(entry.cell_angle_alpha ?? ''),
      beta: String(entry.cell_angle_beta ?? ''),
      gamma: String(entry.cell_angle_gamma ?? '')
    };
    const win = new BrowserWindow({
      title: METHOD_LABELS[method] + ' Refinement — X-ray Suite',
      ...movableWindowBounds(1400,850,700,500,BrowserWindow.fromWebContents(_event.sender),refinementBounds),
      autoHideMenuBar: true, backgroundColor: '#f3f3f3',
      webPreferences: { preload: join(__dirname, '../preload/index.cjs'), contextIsolation: true, nodeIntegration: false }
    });
    recoverMovableWindow(win,700,500,bounds=>{refinementBounds=bounds;});
    refinementWindows.set(windowKey, win);
    win.on('closed', () => refinementWindows.delete(windowKey));
    try {
      if (process.env.ELECTRON_RENDERER_URL) {
        const url = new URL(process.env.ELECTRON_RENDERER_URL);
        Object.entries(query).forEach(([key, value]) => url.searchParams.set(key, value));
        await win.loadURL(url.toString());
      } else {
        await win.loadFile(join(__dirname, '../../dist/index.html'), { query });
      }
    } catch (error) { win.destroy(); throw error; }
  });
  ipcMain.handle('cif:getAllEntries', async () => (await getDbModule()).getAllEntries());
  ipcMain.handle('cif:getEntryCount', async () => {
    const database = await getDbModule();
    startupTiming('database.count.begin');
    const count = database.getEntryCount();
    startupTiming('database.count.end');
    return count;
  });
  ipcMain.handle('cif:getAtomSites', async (_event, entryId: unknown) => {
    if (typeof entryId !== 'number' || !Number.isInteger(entryId) || entryId < 1) {
      throw new TypeError('Invalid entry id');
    }
    return (await getDbModule()).getAtomSites(entryId);
  });
  ipcMain.handle('cif:getDiffractionInput', async (_event, entryId: unknown) => {
    if (typeof entryId !== 'number' || !Number.isInteger(entryId) || entryId < 1) {
      throw new TypeError('Invalid entry id');
    }
    const database = await getDbModule();
    return {
      atomSites: database.getAtomSites(entryId),
      symmetryOperations: database.getSymmetryOperations(entryId)
    };
  });
  ipcMain.handle('cif:getPublAuthors', async (_event, entryId: unknown) => {
    if (typeof entryId !== 'number' || !Number.isInteger(entryId) || entryId < 1) {
      throw new TypeError('Invalid entry id');
    }
    return (await getDbModule()).getPublAuthors(entryId);
  });
  ipcMain.handle('cif:getViewerSource', async (_event, entryId: unknown) => {
    if (typeof entryId !== 'number' || !Number.isInteger(entryId) || entryId < 1) {
      throw new TypeError('Invalid entry id');
    }
    const source = (await getDbModule()).getCifViewerSourceRecord(entryId);
    if (!source) throw new Error('The selected compound is no longer in the database.');
    if (!source.source_path) throw new Error('The original CIF file location is unavailable.');
    try {
      if (!(await stat(source.source_path)).isFile()) throw new Error('Path is not a file');
      return {
        fileName: source.source_filename,
        text: await readCifDataBlock(source.source_path, source.data_block_index)
      };
    } catch (error) {
      if (error instanceof Error && error.message === 'Path is not a file') {
        throw new Error(`The original CIF file could not be found: ${source.source_path}`);
      }
      if (error instanceof Error && error.message.startsWith('The original CIF')) throw error;
      throw new Error(`The original CIF file could not be read: ${source.source_path}`);
    }
  });
  ipcMain.handle('cif:getImportFolder', async () => (await getDbModule()).getImportFolder());
  ipcMain.handle('cif:exportCif', async (event, entryId: unknown) => {
    if (typeof entryId !== 'number' || !Number.isInteger(entryId) || entryId < 1) {
      throw new TypeError('Invalid entry id');
    }
    const source = (await getDbModule()).getCifExportSource(entryId);
    if (!source) throw new Error('The selected compound is no longer in the database.');
    if (!source.source_path) throw new Error('The original CIF file location is unavailable.');

    const fileName = buildCifExportFilename(source.formula, source.sg_number);
    const options = {
      title: 'Export CIF',
      defaultPath: join(app.getPath('documents'), fileName),
      filters: [{ name: 'Crystallographic Information File', extensions: ['cif'] }]
    };
    const win = BrowserWindow.fromWebContents(event.sender);
    const destination = await exportCifBlock(source.source_path, source.data_block_index, async () => {
      const result = win
        ? await dialog.showSaveDialog(win, options)
        : await dialog.showSaveDialog(options);
      return result.canceled ? undefined : result.filePath;
    });
    return destination ? { exported: true, fileName: basename(destination) } : { exported: false };
  });

  ipcMain.handle('cif:exportPxrd', async (event, entryId: unknown, contents: unknown) => {
    if (typeof entryId !== 'number' || !Number.isInteger(entryId) || entryId < 1) {
      throw new TypeError('Invalid entry id');
    }
    if (typeof contents !== 'string' || contents.length === 0 || contents.length > 10_000_000) {
      throw new TypeError('Invalid PXRD export contents');
    }
    const source = (await getDbModule()).getCifExportSource(entryId);
    if (!source) throw new Error('The selected compound is no longer in the database.');
    const fileName = buildPxrdExportFilename(source.formula, source.sg_number);
    const options = {
      title: 'Export PXRD pattern',
      defaultPath: join(app.getPath('documents'), fileName),
      filters: [{ name: 'XY diffraction pattern', extensions: ['xy'] }]
    };
    const win = BrowserWindow.fromWebContents(event.sender);
    const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return { exported: false };
    await writeFile(result.filePath, contents, 'utf8');
    return { exported: true, fileName: basename(result.filePath) };
  });

  ipcMain.handle('cif:openManual', async () => {
    const manualPath = join(app.isPackaged ? process.resourcesPath : app.getAppPath(), 'docs', 'X-ray Suite User Manual.pdf');
    await stat(manualPath);
    const error = await shell.openPath(manualPath);
    if (error) throw new Error(error);
  });

  ipcMain.handle('cif:openExternal', async (_event, url: unknown) => {
    if (typeof url !== 'string') throw new TypeError('Invalid external URL');
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') throw new TypeError('Only HTTPS links are allowed');
    await shell.openExternal(parsed.toString());
  });

  ipcMain.handle('cif:resolvePublication', async (_event, request: unknown) => {
    if (!request || typeof request !== 'object') throw new TypeError('Invalid publication lookup');
    const candidate = request as Partial<PublicationLookupRequest>;
    if (typeof candidate.title !== 'string' || candidate.title.length > 1_000) {
      throw new TypeError('Invalid publication title');
    }
    if (typeof candidate.reference !== 'string' || candidate.reference.length > 2_000) {
      throw new TypeError('Invalid publication reference');
    }
    if (
      !Array.isArray(candidate.authors) ||
      candidate.authors.length > 20 ||
      candidate.authors.some((author) => typeof author !== 'string' || author.length > 500)
    ) {
      throw new TypeError('Invalid publication authors');
    }
    return resolvePublication({
      title: candidate.title,
      reference: candidate.reference,
      authors: candidate.authors as string[]
    });
  });

  ipcMain.handle('cif:search', async (_e, filter: SearchFilter) =>
    (await getDbModule()).searchEntries(validateSearchFilter(filter))
  );

  ipcMain.handle('cif:searchPage', async (_e, request: SearchPageRequest) => {
    if (!request || typeof request !== 'object') throw new TypeError('Invalid search page request');
    const offset = Number(request.offset);
    const limit = Number(request.limit);
    if (!Number.isInteger(offset) || offset < 0) throw new TypeError('Invalid search offset');
    if (!Number.isInteger(limit) || limit < 1 || limit > 1_000) throw new TypeError('Invalid search limit');
    const allowedSortColumns = new Set<SearchSortColumn>([
      'formula', 'cell_a', 'cell_b', 'cell_c', 'sg_number', 'space_group', 'reference',
      'level_struct_studies'
    ]);
    if (request.sortColumn !== undefined && !allowedSortColumns.has(request.sortColumn)) {
      throw new TypeError('Invalid search sort column');
    }
    if (request.sortDirection !== undefined && request.sortDirection !== 'asc' && request.sortDirection !== 'desc') {
      throw new TypeError('Invalid search sort direction');
    }
    return (await getDbModule()).searchEntriesPage({
      ...request,
      filter: validateSearchFilter(request.filter)
    });
  });

  ipcMain.handle('cif:restraints', async (_e, filter: SearchFilter) => {
    const database = await getDbModule();
    startupTiming('database.restraints.begin');
    const result = database.computeRestraints(validateSearchFilter(filter));
    startupTiming('database.restraints.end');
    return result;
  });
  ipcMain.handle('cif:availableElements', async (_e, filter: SearchFilter) => {
    const database = await getDbModule();
    startupTiming('database.availableElements.begin');
    const result = database.availableElements(validateSearchFilter(filter));
    startupTiming('database.availableElements.end');
    return result;
  });

  ipcMain.handle('cif:importCifFolder', async (event) => {
    if (dataMutationInFlight) throw new Error('A CIF data operation is already in progress');
    dataMutationInFlight = 'import';
    const win = BrowserWindow.fromWebContents(event.sender);
    try {
      const options = { properties: ['openDirectory'] as ['openDirectory'] };
      const result = win
        ? await dialog.showOpenDialog(win, options)
        : await dialog.showOpenDialog(options);
      if (result.canceled || result.filePaths.length === 0) return null;
      try {
        const importResult = await runImportWorker(result.filePaths[0], app.getPath('userData'), (progress) => {
          if (!event.sender.isDestroyed()) event.sender.send('cif:importProgress', progress);
        });
        (await getDbModule()).setImportFolder(result.filePaths[0]);
        lastDatabaseErrorMessage = null;
        return importResult;
      } catch (error) {
        if (error instanceof ImportWorkerError && error.phase === 'database') {
          throw databaseInitializationError(error);
        }
        throw error;
      }
    } finally {
      dataMutationInFlight = null;
    }
  });

  ipcMain.handle('cif:refreshCifFolder', async (event) => {
    if (dataMutationInFlight) throw new Error('A CIF data operation is already in progress');
    dataMutationInFlight = 'refresh';
    try {
      const folderPath = (await getDbModule()).getImportFolder();
      if (!folderPath) {
        throw new Error('No CIF folder has been selected. Use Import CIFs first.');
      }
      try {
        startupTiming('index.folderStat.begin');
        if (!(await stat(folderPath)).isDirectory()) throw new Error('Path is not a directory');
        startupTiming('index.folderStat.end');
      } catch {
        throw new Error(`The saved CIF folder is no longer available: ${folderPath}`);
      }
      try {
        const importResult = await runImportWorker(folderPath, app.getPath('userData'), (progress) => {
          if (!event.sender.isDestroyed()) event.sender.send('cif:importProgress', progress);
        });
        lastDatabaseErrorMessage = null;
        return importResult;
      } catch (error) {
        if (error instanceof ImportWorkerError && error.phase === 'database') {
          throw databaseInitializationError(error);
        }
        throw error;
      }
    } finally {
      dataMutationInFlight = null;
    }
  });

  ipcMain.handle('cif:clearCifs', async (event) => {
    if (dataMutationInFlight) throw new Error('A CIF data operation is already in progress');
    dataMutationInFlight = 'clear';
    try {
      const win = BrowserWindow.fromWebContents(event.sender);
      const options = {
        type: 'warning' as const,
        title: 'Clear imported CIFs',
        message: 'Clear all imported CIF data?',
        detail: 'This removes every imported entry from the local database. Your original CIF files will not be deleted.',
        buttons: ['Cancel', 'Clear CIFs'],
        defaultId: 0,
        cancelId: 0,
        noLink: true
      };
      const result = win
        ? await dialog.showMessageBox(win, options)
        : await dialog.showMessageBox(options);
      if (result.response !== 1) return { cleared: false, deletedCount: 0 };
      return { cleared: true, deletedCount: (await getDbModule()).clearAllEntries() };
    } finally {
      dataMutationInFlight = null;
    }
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

