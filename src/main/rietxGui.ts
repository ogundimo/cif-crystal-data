import { app, ipcMain, shell } from 'electron';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, writeFile, stat } from 'node:fs/promises';
import { join, dirname, isAbsolute } from 'node:path';
import { randomUUID } from 'node:crypto';
import { refinementPythonPath } from './refinementRuntime';
import { getExperimental } from './refinement';
import type { RefinementSource } from './refinementSource';
import { loadRefinementPhases, parsePreparationFailure, RefinementPreparationError, startupFailure } from './refinementPreparation';
import type { RefinementPreparationFailure, RietxGuiStartupResult } from '../shared/refinementPreparation';
import { formulaPhaseNames } from '../shared/formulaPhaseNames';
import { validateDispersionPolicy, DEFAULT_DISPERSION, type DispersionUpdateResult } from '../shared/dispersion';
import { REFINEMENT_METHODS } from '../shared/refinement';
import { defaultPlotDesign, fullPlotView, validatePlotSnapshot, type PlotSnapshot } from '../shared/plot';

interface GuiCurves { two_theta: number[]; y_obs: number[]; y_calc: number[]; y_background: number[]; delta_raw: number[]; ticks: Record<string,number[]> }
interface GuiResult { result: {qpa?:{phases:{name:string;weight_fraction:number}[]};statistics: {rwp:number; rp:number; gof:number}} }

export function registerRietxGui(getCif: (id: number) => Promise<RefinementSource>) {
  const sessions = new Map<number, Promise<{ child: ChildProcess; url: string; folder: string; fileName:string;method:string }>>();
  ipcMain.handle('cif:startRietxGui', (event, input):Promise<RietxGuiStartupResult> => {
    const owner = event.sender;
    if (sessions.has(owner.id)) return sessions.get(owner.id)!.then(({url,folder})=>({url,folder}),error=>({error:startupFailure(error)}));
    const start = async () => {
      if (!input || !Array.isArray(input.entryIds) || input.entryIds.length < 1 || input.entryIds.length > 6 || input.entryIds.some((id: unknown)=>!Number.isInteger(id) || Number(id)<1) || !REFINEMENT_METHODS.includes(input.method) || !Number.isFinite(input.wavelength) || input.wavelength < .05 || input.wavelength > 5) throw new Error('Select valid phases, method and wavelength.');
      const dispersion = validateDispersionPolicy(input.dispersion ?? DEFAULT_DISPERSION);
      const experimental = getExperimental(input.experimentalId);
      const folder = join(app.getPath('userData'), 'refinements', randomUUID());
      await mkdir(folder, {recursive:true});
      const sources = await loadRefinementPhases([...new Set<number>(input.entryIds)], getCif, folder);
      const names = formulaPhaseNames(sources.map(source=>source.formula));
      const phases = sources.map((source,i)=>({...source,name:names[i]}));
      const request = join(folder,'gui-request.json');
      await writeFile(request, JSON.stringify({folder, phases, dispersion, method:input.method, wavelength:input.wavelength, points:experimental.points.map(p=>[p.twoTheta,p.intensity])}));
      const runtime = app.isPackaged ? join(process.resourcesPath,'rietx-runtime') : join(app.getAppPath(),'.tools','rietx-runtime');
      const script = app.isPackaged ? join(process.resourcesPath,'engine','gui_bridge.py') : join(app.getAppPath(),'engine','gui_bridge.py');
      if(owner.isDestroyed()) throw new Error('Refinement window closed.');
      const child = spawn(refinementPythonPath(runtime), ['-u',script,request], {windowsHide:true, env:{...process.env,PYTHONDONTWRITEBYTECODE:'1',PYTHONIOENCODING:'utf-8',OPENBLAS_NUM_THREADS:'1',OMP_NUM_THREADS:'1',NUMBA_CACHE_DIR:join(folder,'.cache')}});
      owner.once('destroyed',()=>{child.kill();sessions.delete(owner.id);});
      return await new Promise<{child:ChildProcess;url:string;folder:string;fileName:string;method:string}>((resolve,reject)=>{
        let buffer='', errors='';
        let preparationFailure:RefinementPreparationFailure|undefined;
        const timer=setTimeout(()=>{child.kill();reject(new Error('RietX GUI startup timed out. '+errors));},120000);
        child.stderr.on('data',data=>{errors=(errors+String(data)).slice(-4000);});
        child.once('error',error=>{clearTimeout(timer);reject(error);});
        child.once('close',code=>{clearTimeout(timer);sessions.delete(owner.id);
          void writeFile(join(folder,'gui-startup.log'),errors,'utf8').catch(error=>console.error('Could not retain RietX startup log',error));
          reject(preparationFailure ? new RefinementPreparationError(preparationFailure) : new Error(`RietX GUI stopped (${code}). ${errors}`));});
        child.stdout.on('data',data=>{
          buffer+=String(data);
          const lines=buffer.split('\n');buffer=lines.pop()!;
          for(const line of lines) {const failure=parsePreparationFailure(line);if(failure){preparationFailure=failure;continue;}try {const boot=JSON.parse(line);if(/^http:\/\/127\.0\.0\.1:\d+\/$/.test(boot.url)){clearTimeout(timer);resolve({child,url:boot.url,folder,fileName:experimental.fileName,method:input.method});}}catch{ /* Other engine output. */ }}
        });
      });
    };
    const pending=start();sessions.set(owner.id,pending);pending.catch(()=>sessions.delete(owner.id));
    return pending.then(({url,folder})=>({url,folder}),error=>({error:startupFailure(error)}));
  });
  ipcMain.handle('cif:setRietxDispersion', async (event, input):Promise<DispersionUpdateResult> => {
    const pending=sessions.get(event.sender.id);
    if(!pending) throw new Error('Open the refinement first.');
    const {url}=await pending;
    const response=await fetch(url+'api/desktop/dispersion',input === undefined ? {signal:AbortSignal.timeout(10000)} : {
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(validateDispersionPolicy(input)),signal:AbortSignal.timeout(10000)});
    const result=await response.json() as DispersionUpdateResult;
    if(!response.ok) return {error:{message:'Could not update the dispersion source model.',details:JSON.stringify(result)}};
    return result;
  });
  ipcMain.handle('cif:openRietxWorkFolder' , async event => {
    const pending=sessions.get(event.sender.id);
    if(!pending)throw new Error('Open the refinement first.');
    const {url}=await pending;
    const response=await fetch(url+'api/project',{signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw new Error('Could not locate the current work folder.');
    const project=await response.json() as {path?:string};
    if(typeof project.path!=='string' || !isAbsolute(project.path))throw new Error('Invalid work folder.');
    const info=await stat(project.path);
    const error=await shell.openPath(info.isDirectory()?project.path:dirname(project.path));
    if(error)throw new Error(error);
  });
  ipcMain.handle('cif:rietxGuiPlot', async (event): Promise<PlotSnapshot> => {
    const session = sessions.get(event.sender.id);
    if(!session) throw new Error('Open the RietX refinement first.');
    const {url,fileName,method}=await session;
    const read=async<T>(path:string):Promise<T>=>{const response=await fetch(url+path,{signal:AbortSignal.timeout(30000)});const data=await response.json();if(!response.ok)throw new Error((data as {error?:{message?:string}}).error?.message || 'Run a refinement before exporting.');return data as T;};
    const [curves,result]=await Promise.all([read<GuiCurves>('api/result/window?max_points=200000'),read<GuiResult>('api/result')]);
    const profile=curves.two_theta.map((x:number,i:number)=>[x,curves.y_obs[i],curves.y_calc[i],curves.y_background[i]??0,curves.delta_raw[i]]);
    if(profile.length<2) throw new Error('No fitted pattern is available.');
    const frame={profile,range:[profile[0][0],profile.at(-1)![0]] as [number,number],ticks:curves.ticks,rwp:result.result.statistics.rwp*100,rp:result.result.statistics.rp*100,gof:result.result.statistics.gof};
    const names=Object.keys(curves.ticks),qpa=result.result.qpa?.phases;
    const ranked=qpa?.length&&qpa.every(p=>Number.isFinite(p.weight_fraction))?[...qpa].sort((a,b)=>b.weight_fraction-a.weight_fraction).map(p=>p.name):names;
    const palette=['#d62728','#1769aa','#228833','#a65c00','#6953b3','#a33a89'];
    const phaseColors=Object.fromEntries(ranked.map((name,i)=>[name,palette[i%palette.length]]));
    return validatePlotSnapshot({frame,phaseColors,refinementMethod:method,design:{...defaultPlotDesign(),experimentalFileName:fileName},view:fullPlotView(frame)});
  });
  app.on('before-quit',()=>{for(const promise of sessions.values())void promise.then(s=>s.child.kill()).catch(()=>{});});
}


