import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import type { WebContents } from 'electron';
import { startupTiming } from './startupTiming';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, open, readFile, realpath, writeFile, stat } from 'node:fs/promises';
import { basename, join, dirname, extname, isAbsolute, relative } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { refinementPythonPath } from './refinementRuntime';
import { getExperimental } from './refinement';
import type { RefinementSource } from './refinementSource';
import { loadRefinementPhases, parsePreparationFailure, RefinementPreparationError, startupFailure } from './refinementPreparation';
import type { RefinementPreparationFailure, RietxGuiExit, RietxGuiStartupResult } from '../shared/refinementPreparation';
import { formulaPhaseNames } from '../shared/formulaPhaseNames';
import { validateDispersionPolicy, DEFAULT_DISPERSION, type DispersionUpdateResult } from '../shared/dispersion';
import { REFINEMENT_METHODS } from '../shared/refinement';
import { experimentalExtensions } from './experimentalImport';
import { defaultPlotDesign, fullPlotView, validatePlotSnapshot, type PlotSnapshot } from '../shared/plot';

interface GuiCurves { two_theta: number[]; y_obs: number[]; y_calc: number[]; y_background: number[]; delta_raw: number[]; ticks: Record<string,number[]> }
interface GuiFit {
  curves: GuiCurves;
  statistics: {rwp:number|null; rp:number|null; rexp:number|null; gof:number|null};
  phaseQuantities?: {phases:{name:string;weight_fraction:number}[]};
  mode: string;
  fileName: string;
  exportsFolder: string;
}
interface GuiContext { projectFolder: string; dataFolder?: string; originalDataFolder?: string | null; listing?: string }
interface WorkFolder { folder: string; fileName: string; method: string }
interface ReadySession extends WorkFolder { url: string; sessionId: string }
interface Attempt {
  id: string;
  pending?: Promise<ReadySession>;
  child?: ChildProcess;
  intentional: boolean;
}

async function projectFolder(source: string, method: string, id: string) {
  if (!isAbsolute(source) || !REFINEMENT_METHODS.some(value => value === method)) throw new Error('Invalid refinement output location.');
  const parent = await realpath(dirname(source));
  const methodFolder = join(parent, `ritex_${method}`);
  try {
    await mkdir(methodFolder, {recursive:true});
    if (relative(methodFolder, await realpath(methodFolder))) throw new Error('The method folder points to another directory.');
    const stem = basename(source, extname(source)).slice(0, 64);
    const folder = join(methodFolder, `${stem}--${id}`);
    await mkdir(folder);
    return folder;
  } catch (error) {
    throw new RefinementPreparationError({
      message:`Could not create a refinement project in ${methodFolder}. Check the folder permissions and availability.`,
      details:String(error),
    });
  }
}

async function recoverySource(folder: string): Promise<{source: string; method: string} | undefined> {
  try {
    const active = JSON.parse(await readFile(join(folder,'active-project.json'),'utf8'));
    if(active?.archiveSlot && typeof active.source==='string' && typeof active.outputMethod==='string') {
      return {source:active.source,method:active.outputMethod};
    }
    const doc = JSON.parse(await readFile(join(active,'project.json'),'utf8'));
    const metadata = doc.ui?.xray_suite_project;
    if (metadata?.source && metadata?.outputMethod) return {source:metadata.source, method:metadata.outputMethod};
  } catch { /* The bridge supplies the existing diagnostic for missing or invalid projects. */ }
}

export function registerRietxGui(getCif: (id: number) => Promise<RefinementSource>) {
  const sessions = new Map<number, Attempt>();
  const recoverable = new Map<number, WorkFolder>();
  const watched = new WeakSet<WebContents>();
  let quitting = false;

  function stop(attempt: Attempt | undefined) {
    if (!attempt) return;
    attempt.intentional = true;
    attempt.child?.kill();
  }

  function launch(owner: WebContents, prepare: (folder: string) => Promise<Omit<WorkFolder, 'folder'>>, locate?: (id: string) => Promise<string | undefined>): Promise<RietxGuiStartupResult> {
    if (quitting || owner.isDestroyed()) return Promise.resolve({error:startupFailure(new Error('Refinement window closed.'))});
    const ownerId = owner.id;
    const existing = sessions.get(ownerId);
    if (existing) return reply(existing.pending!);
    if (!watched.has(owner)) {
      watched.add(owner);
      owner.once('destroyed', () => {
        stop(sessions.get(ownerId));
        sessions.delete(ownerId);
        recoverable.delete(ownerId);
      });
    }
    const attempt: Attempt = {id:randomUUID(), intentional:false};
    sessions.set(ownerId, attempt);
    const current = () => sessions.get(ownerId) === attempt;
    const release = () => { if (current()) sessions.delete(ownerId); };
    attempt.pending = (async () => {
      const output = await locate?.(attempt.id);
      const folder = output ?? join(app.getPath('userData'), 'refinements', attempt.id);
      if (!output) await mkdir(folder, {recursive:true});
      const metadata = await prepare(folder);
      if (!current() || attempt.intentional || owner.isDestroyed()) throw new Error('Refinement window closed.');
      const runtime = app.isPackaged ? join(process.resourcesPath,'rietx-runtime') : join(app.getAppPath(),'.tools','rietx-runtime');
      const script = app.isPackaged ? join(process.resourcesPath,'engine','gui_bridge.py') : join(app.getAppPath(),'engine','gui_bridge.py');
      startupTiming('rietx.spawn');
      const child = spawn(refinementPythonPath(runtime), ['-u',script,join(folder,'gui-request.json')], {windowsHide:true, env:{...process.env,PYTHONDONTWRITEBYTECODE:'1',PYTHONIOENCODING:'utf-8',OPENBLAS_NUM_THREADS:'1',OMP_NUM_THREADS:'1',NUMBA_CACHE_DIR:join(folder,'.cache')}});
      attempt.child = child;
      return await new Promise<ReadySession>((resolve, reject) => {
        let buffer = '', errors = '', ready = false, exited = false;
        let preparationFailure: RefinementPreparationFailure | undefined;
        const log = join(folder, 'gui-startup.log');
        const timer = setTimeout(() => {
          stop(attempt);
          reject(new Error(`RietX GUI startup timed out.\n${errors}\nDiagnostic log: ${log}`));
        }, 120000);
        const exitedProcess = (code: number | null, signal: NodeJS.Signals | null) => {
          if (exited) return;
          exited = true;
          clearTimeout(timer);
          if (!current()) return;
          release();
          if (ready && !attempt.intentional && !owner.isDestroyed()) {
            recoverable.set(ownerId, {folder, ...metadata});
            const notice: RietxGuiExit = {sessionId:attempt.id, pid:child.pid ?? null, code, signal, folder,
              details:errors};
            owner.send('cif:rietxGuiExit', notice);
          }
        };
        child.stderr.setEncoding('utf8');
        child.stderr.on('data', data => { errors = (errors + data).slice(-4000); });
        child.on('error', error => {
          errors = (errors + error.message).slice(-4000);
          if (!ready) {
            clearTimeout(timer);
            stop(attempt);
            reject(error);
          }
        });
        child.once('exit', exitedProcess);
        child.once('close', (code, signal) => {
          exitedProcess(code, signal);
          void writeFile(log, `PID: ${child.pid ?? 'unknown'}\nExit: ${code ?? 'none'}\nSignal: ${signal ?? 'none'}\n${errors}`, 'utf8')
            .catch(error => console.error('Could not retain RietX process log', error));
          if (!ready) reject(preparationFailure ? new RefinementPreparationError(preparationFailure)
            : new Error(`RietX GUI stopped (${code ?? signal ?? 'unknown'}).\n${errors}\nDiagnostic log: ${log}`));
        });
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', data => {
          if (ready || exited || attempt.intentional) return;
          const lines = (buffer + data).split('\n');
          buffer = lines.pop()!.slice(-65536);
          for (const line of lines) {
            const failure = parsePreparationFailure(line);
            if (failure) { preparationFailure = failure; continue; }
            let boot;
            try { boot = JSON.parse(line); } catch { continue; }
            const port = typeof boot?.url === 'string' && /^http:\/\/127\.0\.0\.1:(\d{1,5})\/$/.exec(boot.url);
            if (!port || Number(port[1]) < 1 || Number(port[1]) > 65535) continue;
            ready = true;
            clearTimeout(timer);
            recoverable.delete(ownerId);
            startupTiming('rietx.ready');
            resolve({url:boot.url, folder, ...metadata, sessionId:attempt.id});
            break;
          }
        });
      });
    })();
    // Preparation errors have no child to reap. Spawned attempts hold ownership
    // until actual exit, including a timed-out process that is still stopping.
    void attempt.pending.catch(() => { if (!attempt.child) release(); });
    return reply(attempt.pending);
  }

  function reply(pending: Promise<ReadySession>): Promise<RietxGuiStartupResult> {
    return pending.then(({url, folder, sessionId}) => ({url, folder, sessionId}), error => ({error:startupFailure(error)}));
  }

  ipcMain.handle('cif:startRietxGui', (event, input) => {
    if (recoverable.has(event.sender.id) && !sessions.has(event.sender.id)) {
      return {error:{message:'Use Reopen RietX to recover the saved project.',details:''}};
    }
    return launch(event.sender, async folder => {
      if (!input || !Array.isArray(input.entryIds) || input.entryIds.length < 1 || input.entryIds.length > 6 || input.entryIds.some((id: unknown)=>!Number.isInteger(id) || Number(id)<1) || !REFINEMENT_METHODS.includes(input.method) || !Number.isFinite(input.wavelength) || input.wavelength < .05 || input.wavelength > 5) throw new Error('Select valid phases, method and wavelength.');
      const dispersion = validateDispersionPolicy(input.dispersion ?? DEFAULT_DISPERSION);
      const experimental = getExperimental(input.experimentalId);
      const sources = await loadRefinementPhases([...new Set<number>(input.entryIds)], getCif, folder);
      const names = formulaPhaseNames(sources.map(source=>source.formula));
      const phases = sources.map((source,i)=>({...source,name:names[i]}));
      const desktop = experimental.sourcePath && {source:experimental.sourcePath, outputMethod:input.method, id:basename(folder), version:app.getVersion(),
        formulas:Object.fromEntries(phases.map(phase=>[phase.name,phase.formula]))};
      const points = experimental.points.map(p=>[p.twoTheta,p.intensity]);
      if(desktop) await writeFile(join(folder,'experimental.xy'),points.map(point=>point.join(' ')).join('\n'),{flag:'wx'});
      await writeFile(join(folder, 'gui-request.json'), JSON.stringify({folder, phases, dispersion, method:input.method, wavelength:input.wavelength,
        desktop, stateDir:desktop ? join(app.getPath('userData'),'refinements','gui-state') : undefined,
        points:desktop?undefined:points}));
      return {fileName:experimental.fileName, method:input.method};
    }, async id => {
      if (!REFINEMENT_METHODS.includes(input?.method)) return;
      const {sourcePath} = getExperimental(input.experimentalId);
      return sourcePath ? projectFolder(sourcePath,input.method,id) : undefined;
    });
  });
  ipcMain.handle('cif:reopenRietxGui', event => {
    const active = sessions.get(event.sender.id);
    if (active) return reply(active.pending!);
    const previous = recoverable.get(event.sender.id);
    if (!previous) return {error:{message:'There is no saved RietX session to reopen for this window.',details:''}};
    return launch(event.sender, async folder => {
      await writeFile(join(folder, 'gui-request.json'), JSON.stringify({folder, reopenFrom:previous.folder,
        stateDir:join(app.getPath('userData'),'refinements','gui-state')}));
      return {fileName:previous.fileName, method:previous.method};
    }, async id => {
      const metadata = await recoverySource(previous.folder);
      return metadata ? projectFolder(metadata.source,metadata.method,id) : undefined;
    });
  });
  ipcMain.handle('cif:setRietxDispersion', async (event, input):Promise<DispersionUpdateResult> => {
    const pending=sessions.get(event.sender.id)?.pending;
    if(!pending) throw new Error('Open the refinement first.');
    const {url}=await pending;
    const response=await fetch(url+'api/desktop/dispersion',input === undefined ? {signal:AbortSignal.timeout(10000)} : {
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(validateDispersionPolicy(input)),signal:AbortSignal.timeout(10000)});
    const result=await response.json() as DispersionUpdateResult;
    if(!response.ok) return {error:{message:'Could not update the dispersion source model.',details:JSON.stringify(result)}};
    return result;
  });
  ipcMain.handle('cif:rietxFileAction', async (event, action: string) => {
    const pending=sessions.get(event.sender.id)?.pending;
    if(!pending)throw new Error('Open the refinement first.');
    const {url}=await pending;
    const response=await fetch(url+'api/desktop/context',{signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw new Error('Could not locate the current RietX project.');
    const context=await response.json() as GuiContext;
    if(action==='choose-data') {
      const options: Electron.OpenDialogOptions = {title:'Choose a data file',defaultPath:context.dataFolder ?? context.projectFolder,
        properties:['openFile'],filters:[{name:'Experimental PXRD',extensions:[...experimentalExtensions,'xye','chi','cif']},{name:'All files',extensions:['*']}]};
      const parent=BrowserWindow.fromWebContents(event.sender);
      const picked=parent?await dialog.showOpenDialog(parent,options):await dialog.showOpenDialog(options);
      if(picked.canceled || !picked.filePaths[0])return null;
      const source=picked.filePaths[0], info=await stat(source);
      if(!info.isFile() || info.size>64*1024*1024)throw new Error('Choose an experimental data file no larger than 64 MiB.');
      const bytes=await readFile(source);
      const registered=await fetch(url+'api/desktop/selected-pattern',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({source,sha256:createHash('sha256').update(bytes).digest('hex')}),signal:AbortSignal.timeout(10000)});
      if(!registered.ok)throw new Error('Could not register the selected experimental data.');
      return {name:basename(source),bytes:new Uint8Array(bytes),dataFolder:dirname(source)};
    }
    if(action==='export-listing' || action==='open-listing') {
      type ListingTarget = {path:string;project:string;owner:string};
      const getListing=async (write:boolean,expected?:ListingTarget) => {
        const result=await fetch(url+'api/desktop/listing',write
          ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({expected}),signal:AbortSignal.timeout(60000)}
          : {signal:AbortSignal.timeout(10000)});
        const listing=await result.json() as {path?:string;status?:'current'|'stale'|'missing'|'foreign'|'unverified'|'different-history';expected?:ListingTarget;error?:{message?:string}};
        if(!result.ok)throw new Error(listing.error?.message || 'Could not access the refinement listing.');
        if(!listing.path || !isAbsolute(listing.path))throw new Error('The listing path is unavailable.');
        return {path:listing.path,status:listing.status,expected:listing.expected};
      };
      let listing=await getListing(action==='export-listing');
      if(action==='open-listing') {
        if(listing.status==='foreign' || listing.status==='unverified' || listing.status==='different-history') {
          const message=listing.status==='foreign'?'This listing belongs to another refinement project.'
            :listing.status==='different-history'?'This listing represents a different saved project history.'
            :'The ownership of this listing could not be verified.';
          const options: Electron.MessageBoxOptions = {
            type:'info', title:'Refinement Listing', message,
            detail:`${listing.path}\n\nInspect the existing report in a read-only preview, or reopen the matching saved project from Work Folder.`,
            buttons:['Inspect Read-only','Cancel'], defaultId:1, cancelId:1, noLink:true,
          };
          const parent=BrowserWindow.fromWebContents(event.sender);
          const {response}=parent?await dialog.showMessageBox(parent,options):await dialog.showMessageBox(options);
          if(response!==0)return null;
          await inspectListing(listing.path,message,parent??undefined);
          return null;
        }
        if(listing.status==='stale' || listing.status==='missing') {
          const stale=listing.status==='stale';
          const options: Electron.MessageBoxOptions = {
            type:'question', title:'Refinement Listing',
            message:stale?'The listing is missing newer saved stages.':'The refinement listing is missing.',
            detail:listing.path,
            buttons:stale?['Open Existing','Regenerate and Open','Cancel']:['Generate and Open','Cancel'],
            defaultId:stale?0:1,cancelId:stale?2:1,noLink:true,
          };
          const parent=BrowserWindow.fromWebContents(event.sender);
          const {response}=parent?await dialog.showMessageBox(parent,options):await dialog.showMessageBox(options);
          if(response===options.cancelId)return null;
          if(response===(stale?1:0)) {
            if(!listing.expected)throw new Error('Could not verify the listing destination.');
            listing=await getListing(true,listing.expected);
          }
        }
        const error=await shell.openPath(listing.path);
        if(error)throw new Error(error);
      }
      return {listing:listing.path};
    }
    if(action==='data-folder' && !context.originalDataFolder)throw new Error('The original experimental PXRD path is unavailable for this refinement.');
    const path=action==='data-folder'?context.originalDataFolder
      :action==='project-folder'?context.projectFolder:undefined;
    if(!path || !isAbsolute(path))throw new Error('The requested path is unavailable for this refinement.');
    const error=await shell.openPath(path);
    if(error)throw new Error(error);
    return null;
  });
  ipcMain.handle('cif:rietxGuiPlot', async (event): Promise<PlotSnapshot> => {
    const session = sessions.get(event.sender.id)?.pending;
    if(!session) throw new Error('Open the RietX refinement first.');
    const {url}=await session;
    const response=await fetch(url+'api/desktop/plot?max_points=200000',{signal:AbortSignal.timeout(30000)});
    const fit=await response.json() as GuiFit & {error?:{message?:string}};
    if(!response.ok)throw new Error(fit.error?.message || 'Run a refinement before exporting.');
    const {curves,statistics}=fit;
    const profile=curves.two_theta.map((x:number,i:number)=>[x,curves.y_obs[i],curves.y_calc[i],curves.y_background[i]??0,curves.delta_raw[i]]);
    if(profile.length<2) throw new Error('No fitted pattern is available.');
    const frame={profile,range:[profile[0][0],profile.at(-1)![0]] as [number,number],ticks:curves.ticks,...statistics};
    const names=Object.keys(curves.ticks),qpa=fit.phaseQuantities?.phases;
    const ranked=qpa?.length&&qpa.every(p=>Number.isFinite(p.weight_fraction))?[...qpa].sort((a,b)=>b.weight_fraction-a.weight_fraction).map(p=>p.name):names;
    const palette=['#d62728','#1769aa','#228833','#a65c00','#6953b3','#a33a89'];
    const phaseColors=Object.fromEntries(ranked.map((name,i)=>[name,palette[i%palette.length]]));
    return validatePlotSnapshot({frame,phaseColors,refinementMethod:fit.mode,outputFolder:fit.exportsFolder,
      design:{...defaultPlotDesign(),experimentalFileName:fit.fileName},view:fullPlotView(frame)});
  });
  app.on('before-quit', () => {
    quitting = true;
    for (const attempt of sessions.values()) stop(attempt);
    recoverable.clear();
  });
}

async function inspectListing(path: string, notice: string, parent?: BrowserWindow) {
  const limit=2*1024*1024;
  const file=await open(path,'r');
  let content: string;
  try {
    const info=await file.stat();
    if(!info.isFile() || info.nlink!==1)throw new Error('The listing is no longer a regular file.');
    const buffer=Buffer.alloc(Math.min(info.size,limit));
    const {bytesRead}=await file.read(buffer);
    content=buffer.toString('utf8',0,bytesRead)+(info.size>limit?'\n\n[Preview limited to the first 2 MiB.]':'');
  } finally { await file.close(); }
  const preview=new BrowserWindow({parent,width:900,height:700,show:false,autoHideMenuBar:true,
    title:'Existing Refinement Listing — Read-only',webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
  try {
    await preview.loadURL('about:blank');
    await preview.webContents.executeJavaScript(`(() => {
      const heading=document.createElement('h2'), location=document.createElement('p'), report=document.createElement('pre');
      heading.textContent=${JSON.stringify(notice)};
      location.textContent=${JSON.stringify(path)};
      report.id='listing-preview';
      report.textContent=${JSON.stringify(content)};
      document.body.append(heading,location,report);
    })()`);
    preview.show();
  } catch(error) {
    preview.destroy();
    throw error;
  }
}


