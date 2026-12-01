import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { startupTiming } from '../startupTiming';
import WavelengthMenu from './WavelengthMenu';
import FwhmInput from './FwhmInput';
import HklMenu from './HklMenu';
import VirtualStructureEditor, {type EditorGeometry} from './VirtualStructureEditor';
import { applyVirtualToPhase,refinementPhaseIds,virtualWithPeaks,type PreparedVirtualStructure } from '../virtualStructure';
import { quickMatchPattern, resetQuickMatch,updatePhaseQuickMatch } from '../quickMatch';
import { BRAGG_COLOR,BRAGG_STRIP_HEIGHT,BRAGG_PROFILE_GAP,braggStripLayout,HKL_HIGHLIGHT_COLOR,selectedHklLabel,visibleHklLabels,formatHkl } from '../../../shared/bragg';
import { annotatePeaks } from '../hklAnnotations';
import { reflectionOptions,selectedReflection } from '../reflectionNavigator';
import { simulatedPatternsSnapshot } from '../../../shared/plot';
import { findReflectionHit,indexReflections,reflectionStatusStore,REFLECTION_HOVER_TOLERANCE_PX } from '../reflectionStatus';
import { normalizeExperimentalPxrd } from '../experimentalPxrd';
import { INCOMPLETE_STRUCTURE } from '../../../shared/structureEligibility';
import { METHOD_LABELS, type RefinementMethod } from '../../../shared/refinement';
import type { MatchResult } from '../autoMatch';
import type { EntryRow } from '../../../shared/types';
import type { SimulatedPatternsState } from '../useSimulatedPatterns';
import {
  PXRD_RANGE,
  type PxrdProfilePoint
} from '../pxrd';

interface Props {
  entry?: EntryRow;
  simulationState: SimulatedPatternsState;
  selectionRevision: number;
  matchResults?: Map<number, MatchResult>;
  structureEditing: boolean;
  onStructureEditingChange: (editing: boolean, destination?: 'results') => void;
  editorHost: HTMLElement | null;
}

const MIN_CHART_WIDTH = 220;
const MIN_CHART_HEIGHT = 180;
const INACTIVE_EDIT_PHASE_COLOR = '#8b8b8b';
const MARGIN = { left: 34, right: 14, top: 12, bottom: 48 };
const DEFAULT_VIEW: { xMin: number; xMax: number; yMin: number; yMax: number } = { xMin: PXRD_RANGE.min, xMax: PXRD_RANGE.max, yMin: 0, yMax: 110 };
function axisTicks(min: number, max: number, count: number): number[] {
  const raw = (max - min) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].find(n => n * power >= raw)! * power;
  const ticks: number[] = [];
  for (let n = Math.ceil(min / step) * step; n <= max + step * 1e-8; n += step) ticks.push(Number(n.toPrecision(10)));
  return ticks;
}

export default function PxrdPattern({ entry: selectedEntry, simulationState, selectionRevision, matchResults, structureEditing, onStructureEditingChange, editorHost }: Props) {
  const { patterns, setPatterns, activeId, setActiveId, previewPattern, keepPattern, wavelength, setWavelength, fwhm, setFwhm } = simulationState;
  const keptCount = patterns.filter(pattern => pattern.kept).length;
  const activePattern = simulationState.incompleteSelection ? undefined : patterns.find(pattern => pattern.id === activeId) ?? patterns[0];
  const entry = activePattern?.entry ?? selectedEntry;
  const [editorStarted,setEditorStarted]=useState(false);
  const editorGeometry=useRef<EditorGeometry>();
  const editingPattern=activePattern??patterns[0];
  useEffect(()=>{if(!patterns.length){setEditorStarted(false);onStructureEditingChange(false);}},[patterns.length,onStructureEditingChange]);
  const braggBand = activePattern ? BRAGG_STRIP_HEIGHT+BRAGG_PROFILE_GAP : 0;
  const clipId = useId();
  const { experiments, setExperiments, reflectionCache } = simulationState;
  const experimental = experiments.length > 0;
  const importLock = useRef(false);
  const [dragging, setDragging] = useState(false);
  const showDropPrompt = !experimental && patterns.length === 0 && !simulationState.incompleteSelection;
  const [importingExperimental, setImportingExperimental] = useState(false);
  const [experimentalError, setExperimentalError] = useState<string | null>(null);
  const [refineMenu, setRefineMenu] = useState<{ top: number; left: number } | null>(null);
  const refineButtonRef = useRef<HTMLButtonElement>(null);
  const refineMenuRef = useRef<HTMLDivElement>(null);
  const refineMenuId = useId();
  useEffect(() => {
    if (!refineMenu) return;
    refineMenuRef.current?.querySelector('button')?.focus();
    const dismiss = (event: PointerEvent) => {
      if (!refineMenuRef.current?.contains(event.target as Node) && !refineButtonRef.current?.contains(event.target as Node)) setRefineMenu(null);
    };
    const close = () => setRefineMenu(null);
    document.addEventListener('pointerdown', dismiss);
    window.addEventListener('resize', close);
    return () => { document.removeEventListener('pointerdown', dismiss); window.removeEventListener('resize', close); };
  }, [refineMenu]);
  const [refinementError, setRefinementError] = useState<string | null>(null);
  const [pendingRefinement, setPendingRefinement] = useState<RefinementMethod | null>(null);
  const [chosenExperiment, setChosenExperiment] = useState('');
  const experimentDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (pendingRefinement) experimentDialog.current?.showModal();
  }, [pendingRefinement]);
  function launchRefinement(method: RefinementMethod, experimentalId?: string) {
    if (!entry || activePattern?.virtual) {setRefinementError('Virtual structures cannot enter refinement. Preview the original database phase first.');return;}
    setPendingRefinement(null);
    setRefinementError(null);
    void window.cifApi.openRefinementWindow(entry.id, method, experimentalId, wavelength, refinementPhaseIds(patterns))
      .catch(error => setRefinementError(error instanceof Error ? error.message : 'Could not open refinement.'));
  }
  const chartRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: MIN_CHART_WIDTH, height: MIN_CHART_HEIGHT });
  const [viewRange, setViewRange] = useState(DEFAULT_VIEW);
  const [offsets, setOffsets] = useState<Record<string, number>>({});

  const [selection, setSelection] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const gesture = useRef<{ x: number; y: number; mode: 'zoom' | 'offset'; id?: number; offset: number } | null>(null);
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const observer = new ResizeObserver(([entry]) => {
      const width = Math.max(MIN_CHART_WIDTH, entry.contentRect.width);
      const height = Math.max(MIN_CHART_HEIGHT, entry.contentRect.height);
      setSize(current => current.width === width && current.height === height ? current : { width, height });
    });
    observer.observe(chart);
  return () => observer.disconnect();
  }, [showDropPrompt]);
  const { width: WIDTH, height: HEIGHT } = size;
  const braggArea=braggStripLayout(HEIGHT-MARGIN.bottom);
  const profileBottom=HEIGHT-MARGIN.bottom-braggBand;
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const wheel = (event: WheelEvent) => {
      const svg = chart.querySelector('svg');
      if (!svg || gesture.current) return;
      const rect = svg.getBoundingClientRect();
      const px = (event.clientX - rect.left) * size.width / rect.width;
      const py = (event.clientY - rect.top) * size.height / rect.height;
      const fx = (px - MARGIN.left) / (size.width - MARGIN.left - MARGIN.right);
      const fy = 1 - (py - MARGIN.top) / (size.height - MARGIN.top - MARGIN.bottom - braggBand);
      if (fx < 0 || fx > 1 || fy < 0 || fy > 1) return;
      event.preventDefault();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.height : 1);
      const factor = Math.exp(Math.max(-1, Math.min(1, delta * 0.002)));
      setViewRange(current => {
        const zoomAxis = (min: number, max: number, fraction: number, fullMin: number, fullMax: number) => {
          const span = Math.max((fullMax - fullMin) * 1e-6, Math.min(fullMax - fullMin, (max - min) * factor));
          const anchor = min + fraction * (max - min);
          const lower = Math.max(fullMin, Math.min(fullMax - span, anchor - fraction * span));
          return [lower, lower + span];
        };
        const [xMin, xMax] = zoomAxis(current.xMin, current.xMax, fx, DEFAULT_VIEW.xMin, DEFAULT_VIEW.xMax);
        const [yMin, yMax] = zoomAxis(current.yMin, current.yMax, fy, DEFAULT_VIEW.yMin, DEFAULT_VIEW.yMax);
        return { xMin, xMax, yMin, yMax };
      });
      reflectionStatusStore.clear();
    };
    chart.addEventListener('wheel', wheel, { passive: false });
    return () => chart.removeEventListener('wheel', wheel);
  }, [showDropPrompt, size, braggBand]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [openingPlot,setOpeningPlot]=useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedEntry) { setStatus("ready"); return; }
    let active = true;
    setStatus('loading');
    const cached = reflectionCache.peek(selectedEntry, wavelength);
    (cached ? Promise.resolve(cached.input) : window.cifApi.getDiffractionInput(selectedEntry.id)).then(
      (value) => { if (active) {
        setStatus('ready');
        previewPattern(selectedEntry, value, matchResults?.get(selectedEntry.id));
      } },
      () => { if (active) setStatus('error'); }
    );
    return () => { active = false; };
    // Apply ranking adjustments on explicit selection; invalidating scores must preserve manual edits.
  }, [selectedEntry?.id, selectionRevision]);

  useEffect(() => {
    reflectionStatusStore.clear();
    setExportMessage(null);
  }, [activePattern?.id, patterns, wavelength, fwhm]);

  const projectionCache=useRef(new Map<number,{entry:EntryRow;input:unknown;quickMatch:unknown;wavelength:number;fwhm:number;result:ReturnType<typeof quickMatchPattern>}>());
  const simulated = useMemo(() => {
    const ids=new Set(patterns.map(p=>p.id));for(const id of projectionCache.current.keys())if(!ids.has(id))projectionCache.current.delete(id);
    return patterns.map(pattern=>{
      const input=pattern.virtual?.input??pattern.input;
      let cached=projectionCache.current.get(pattern.id);
      if(!cached||cached.entry!==pattern.entry||cached.input!==input||cached.quickMatch!==pattern.quickMatch||cached.wavelength!==wavelength||cached.fwhm!==fwhm){
        const cache=pattern.virtual?.cache??reflectionCache;
        cached={entry:pattern.entry,input,quickMatch:pattern.quickMatch,wavelength,fwhm,result:quickMatchPattern(pattern.entry,cache.get(pattern.entry,input,wavelength),pattern.quickMatch,fwhm)};
        projectionCache.current.set(pattern.id,cached);
      }
      return {...pattern,...cached.result};
    });
  },[patterns,wavelength,fwhm,reflectionCache]);
  async function applyVirtual(id:number,value:PreparedVirtualStructure,signal:AbortSignal){
    const pattern=patterns.find(p=>p.id===id);if(!pattern||signal.aborted)return;
    const peaks=await new Promise<import('../pxrd').PxrdPeak[]>((resolve,reject)=>{
      startupTiming('worker.virtualStructure.begin');
      const worker=new Worker(new URL('../virtualStructure.worker.ts',import.meta.url),{type:'module'});
      const finish=()=>{worker.terminate();signal.removeEventListener('abort',cancel);};
      const cancel=()=>{finish();reject(new DOMException('Cancelled','AbortError'));};
      signal.addEventListener('abort',cancel,{once:true});
      worker.onmessage=event=>{startupTiming('worker.virtualStructure.result');finish();event.data.error?reject(new Error(event.data.error)):resolve(event.data.peaks);};
      worker.onerror=event=>{finish();reject(new Error(event.message||'Virtual structure calculation failed.'));};
      worker.postMessage({entry:pattern.entry,input:value.input,wavelength});
    });
    if(!signal.aborted)setPatterns(current=>!signal.aborted&&current.some(p=>p.id===id)?applyVirtualToPhase(current,id,virtualWithPeaks(value,pattern.entry,wavelength,peaks)):current);
  }
  const activeSimulation = simulated.find(pattern => pattern.id === activePattern?.id);
  const plottedSimulations = structureEditing && activeSimulation
    ? [...simulated.filter(pattern => pattern.id !== activeSimulation.id), activeSimulation]
    : simulated;
  const selectedAnnotations = useMemo(() => activeSimulation ? annotatePeaks(activeSimulation.peaks, wavelength, activeSimulation.quickMatch.offset) : [], [activeSimulation, wavelength]);
  const hoverReflections=useMemo(()=>indexReflections(selectedAnnotations.flatMap(peak=>peak.reflections)),[selectedAnnotations]);
  useEffect(()=>{reflectionStatusStore.clear();return ()=>reflectionStatusStore.clear();},[hoverReflections,viewRange,size]);
  const hklFamily=activePattern?.hklFamily??'h00';
  const hklOptions=useMemo(()=>reflectionOptions(selectedAnnotations.flatMap(p=>p.reflections),hklFamily),[selectedAnnotations,hklFamily]);
  const familyLabelHkls=activePattern?.showHklFamily?hklOptions.map(r=>r.hkl):[];
  const highlighted=selectedReflection(selectedAnnotations,activePattern?.selectedHkl,offsets[activePattern?.id??'']??0);
  useEffect(()=>{if(activePattern?.selectedHkl&&!selectedAnnotations.some(p=>p.reflections.some(r=>r.hkl===activePattern.selectedHkl)))setPatterns(current=>current.map(p=>p.id===activePattern.id?{...p,selectedHkl:undefined}:p));},[activePattern?.id,activePattern?.selectedHkl,selectedAnnotations]);
  if(highlighted&&fwhm<.02){
    highlighted.peakTwoTheta=highlighted.twoTheta;
    highlighted.peakIntensity=activeSimulation?.profile.find(p=>Math.abs(p.twoTheta-highlighted.twoTheta)<1e-9)?.intensity??highlighted.intensity;
  }
  useEffect(()=>{if(highlighted)setViewRange(current=>highlighted.twoTheta<current.xMin||highlighted.twoTheta>current.xMax?{...current,xMin:Math.min(DEFAULT_VIEW.xMin,highlighted.twoTheta-1),xMax:Math.max(DEFAULT_VIEW.xMax,highlighted.twoTheta+1)}:current);},[highlighted?.hkl,highlighted?.twoTheta]);
  const peaks = simulated.flatMap(pattern => pattern.peaks);
  const plotWidth = WIDTH - MARGIN.left - MARGIN.right;
  const plotHeight = profileBottom-MARGIN.top;
  const x = (angle: number) => MARGIN.left + (angle - viewRange.xMin) / (viewRange.xMax - viewRange.xMin) * plotWidth;
  const y = (intensity: number) => MARGIN.top + plotHeight * (1 - (intensity - viewRange.yMin) / (viewRange.yMax - viewRange.yMin));
  const angleAt = (px: number) => viewRange.xMin + (px - MARGIN.left) / plotWidth * (viewRange.xMax - viewRange.xMin);
  const intensityAt = (py: number) => viewRange.yMax - (py - MARGIN.top) / plotHeight * (viewRange.yMax - viewRange.yMin);
  const familyLabels=visibleHklLabels(selectedAnnotations.flatMap(p=>p.reflections).filter(r=>r.twoTheta>=viewRange.xMin&&r.twoTheta<=viewRange.xMax),familyLabelHkls,x,MARGIN.left,WIDTH-MARGIN.right,42,highlighted?[x(highlighted.twoTheta)]:[]);
  async function openPlotExport(){
    setOpeningPlot(true);
    setExportMessage(null);
    try{
      // Use the canonical curve order and colors, independent of editor highlighting.
      const phases=simulated.filter(pattern=>pattern.profile.length>=2);
      const snapshot=simulatedPatternsSnapshot(phases.map(pattern=>({
        label:pattern.virtual?`${pattern.virtual.formula} (Virtual · ${pattern.entry.formula} prototype)`:pattern.entry.formula,
        color:pattern.color,
        profile:pattern.profile.map(point=>({...point,intensity:point.intensity+(offsets[pattern.id]??0)}))
      })),experiments);
      snapshot.view={...snapshot.view,x:[viewRange.xMin,viewRange.xMax],y:[viewRange.yMin,viewRange.yMax]};
      snapshot.design.braggPhases=phases.map((pattern,index)=>{
        const active=pattern.id===activeSimulation?.id;
        const annotations=active?selectedAnnotations:annotatePeaks(pattern.peaks,wavelength,pattern.quickMatch.offset);
        return {
          curveKey:`sim${index}`,
          phase:pattern.virtual?.formula??pattern.entry.formula,
          color:pattern.color,
          reflections:annotations.flatMap(peak=>peak.reflections),
          ...(active?{labelHkls:familyLabels.map(label=>label.reflection.hkl),selection:highlighted}:{})
        };
      });
      await window.cifApi.openPlotExport(snapshot);
    }catch(error){
      setExportMessage(String(error));
    }finally{
      setOpeningPlot(false);
    }
  }
  const ticks = axisTicks(viewRange.xMin, viewRange.xMax, Math.max(2, Math.floor(plotWidth / 90)));
  const profilePath = (points: PxrdProfilePoint[], offset = 0) => points.map((point, index) =>
    `${index === 0 ? 'M' : 'L'}${x(point.twoTheta).toFixed(2)},${y(point.intensity + offset).toFixed(2)}`
  ).join(' ');

  function updateReflectionStatus(event:React.PointerEvent<SVGSVGElement>){
    const target=(event.target as Element).closest('[data-role="pxrd-peak-hit-target"], [data-role="pxrd-bragg-hit-target"], [data-role="pxrd-bragg-tick"]');
    if(gesture.current||!target){reflectionStatusStore.clear();return;}
    const rect=event.currentTarget.getBoundingClientRect();
    const px=(event.clientX-rect.left)*WIDTH/rect.width;
    if(px<MARGIN.left||px>WIDTH-MARGIN.right){reflectionStatusStore.clear();return;}
    const tolerance=REFLECTION_HOVER_TOLERANCE_PX*WIDTH/rect.width/plotWidth*(viewRange.xMax-viewRange.xMin);
    reflectionStatusStore.publish(findReflectionHit(hoverReflections,angleAt(px),tolerance));
  }

  function pointerPosition(event: React.PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: Math.max(MARGIN.left, Math.min(WIDTH - MARGIN.right, (event.clientX - rect.left) * WIDTH / rect.width)),
      y: Math.max(MARGIN.top, Math.min(profileBottom, (event.clientY - rect.top) * HEIGHT / rect.height)) };
  }
  function updateGesture(event: React.PointerEvent<SVGSVGElement>) {
    const start = gesture.current;
    if (!start) return;
    const point = pointerPosition(event);
    if (start.mode === 'zoom') setSelection({ x0: start.x, y0: start.y, x1: point.x, y1: point.y });
    else if (start.id !== undefined) setOffsets(current => ({ ...current, [start.id!]: start.offset + (start.y - point.y) / plotHeight * (viewRange.yMax - viewRange.yMin) }));
  }

  async function importExperimental(droppedFile?: File): Promise<void> {
    if (importLock.current) return;
    if (experiments.length >= 5) { setExperimentalError('You can import up to five experimental patterns. Remove one to import another.'); return; }
    importLock.current = true;
    setImportingExperimental(true);
    setExperimentalError(null);
    try {
      const file = droppedFile ? await window.cifApi.importDroppedExperimental(droppedFile) : await window.cifApi.importExperimental();
      if (!file) return;
      const points = normalizeExperimentalPxrd(file.points);
      if (points[points.length - 1].twoTheta < PXRD_RANGE.min || points[0].twoTheta > PXRD_RANGE.max) {
        throw new Error(`The experimental data does not overlap the ${PXRD_RANGE.min}–${PXRD_RANGE.max}° plot range.`);
      }
      setExperiments(current => [...current, { id: file.id, name: file.fileName, points, color: ['#dc2626','#be185d','#92400e','#475569','#0f766e'].find(color => !current.some(p => p.color === color)) ?? '#dc2626' }]);
    } catch (error) {
      setExperimentalError(error instanceof Error ? error.message : 'Could not import experimental data.');
    } finally {
      importLock.current = false;
      setImportingExperimental(false);
    }
  }

    const dropHandlers = {
    onDragOver: (event: React.DragEvent<HTMLElement>) => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; setDragging(true); },
    onDragLeave: (event: React.DragEvent<HTMLElement>) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false); },
    onDrop: (event: React.DragEvent<HTMLElement>) => {
      event.preventDefault(); setDragging(false);
      if (importLock.current) return;
      if (event.dataTransfer.files.length !== 1) { setExperimentalError('Drop one PXRD file at a time.'); return; }
      void importExperimental(event.dataTransfer.files[0]);
    }
  };
  if (showDropPrompt) return <section {...dropHandlers} data-testid="pxrd-drop-zone" aria-label="Import PXRD pattern"
    className={`flex min-h-0 flex-col items-center justify-center border bg-white p-6 ${dragging ? 'border-blue-500 bg-blue-50' : 'border-stroke'}`}>
    <button className="rounded px-6 py-4 text-base text-text-dim hover:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"
      title="Import XY, TXT, CSV, DAT, XRDML, RAS, RASX or Bruker RAW" disabled={importingExperimental} onClick={() => void importExperimental()}>
      {importingExperimental ? 'Importing PXRD pattern…' : 'Drag and drop a PXRD pattern here'}
    </button>
    {experimentalError && <p role="alert" className="mt-3 text-sm text-red-700">{experimentalError}</p>}
  </section>;
  return (
    <section {...dropHandlers} aria-label="Simulated PXRD pattern" data-testid="pxrd-pattern" className="flex min-h-0 flex-col overflow-auto border border-stroke bg-white">
      <div data-testid="pxrd-toolbar" className="z-[1] flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-stroke bg-[#f7f9fb] px-2 py-1 text-xs text-[#2f4052]">
        <div aria-label="Simulated patterns" className="flex min-w-0 flex-1 max-h-24 flex-wrap items-center gap-1 overflow-y-auto text-xs">
          <button className="btn-w32 h-6 shrink-0 px-2 py-0" title="Import XY, TXT, CSV, DAT, XRDML, RAS, RASX or Bruker RAW" disabled={importingExperimental} onClick={() => void importExperimental()}>
            {importingExperimental ? 'Importing…' : 'Import Exp.'}
          </button>
          <span className="mr-1 shrink-0 whitespace-nowrap" title="Keep up to five simulated patterns.">{keptCount}/5</span>
        {patterns.map(pattern => (
          <div key={pattern.id} data-testid="pxrd-pattern-row" data-kept={pattern.kept} className={`flex min-w-0 max-w-full items-center gap-1 rounded border px-1 ${pattern.id === activePattern?.id ? 'border-blue-300 bg-blue-50' : 'border-stroke bg-[#f7f9fb]'}`}>
            <button className={`min-w-0 max-w-64 truncate py-1 text-left ${pattern.id === activePattern?.id ? 'font-semibold' : ''}`}
              aria-pressed={pattern.id === activePattern?.id} title={`Entry number: ${pattern.entry.source_filename.replace(/\.cif$/i, '')}`}
              onClick={() => setActiveId(pattern.id)}>
              <span style={{ color: pattern.color }}>━━ </span>{pattern.virtual?.formula??pattern.entry.formula}{pattern.virtual&&<span className="ml-1 rounded bg-amber-100 px-1 text-[10px] text-amber-900">Virtual</span>}
            </button>
            {!pattern.kept && <button data-testid="pxrd-keep-pattern" className="btn-w32 h-6 px-2 py-0" disabled={keptCount >= 5 || status === 'loading'} onClick={() => keepPattern(pattern.id)}>Keep</button>}
            <button className="h-6 w-6 shrink-0 rounded text-base text-text-dim hover:bg-red-50 hover:text-red-700" title={`Remove ${pattern.entry.formula}`} aria-label={`Remove simulated pattern ${pattern.entry.formula} ${pattern.id}`}
              onClick={() => setPatterns(current => current.filter(item => item.id !== pattern.id))}>×</button>
          </div>
        ))}
        {keptCount >= 5 && patterns.some(pattern => !pattern.kept) && <span role="status" className="text-[10px] text-text-dim">Remove a kept pattern to keep this preview.</span>}
        {status === 'loading' && patterns.length > 0 && <span role="status">Loading selected structure…</span>}
        {status === 'error' && <span role="alert">Could not load the selected structure’s diffraction data.</span>}
        {simulationState.previewLimit && <span role="status">Remove a retained phase to preview another structure.</span>}
        {activeSimulation && activeSimulation.peaks.length === 0 && <span role="status">The selected pattern has no reflections. Check its cell and atomic-position data.</span>}
      {experiments.map(pattern => (
        <div key={pattern.id} className="flex min-w-0 max-w-full items-center gap-1 rounded border border-stroke px-1 text-xs" data-testid="experimental-pattern-row">
          <span className="max-w-64 truncate" style={{color:pattern.color}} title={`Experimental: ${pattern.name}`}>— Experimental: {pattern.name}</span>
          <button className="h-6 w-6 shrink-0 rounded text-base hover:bg-red-100" title={`Remove ${pattern.name}`} aria-label={`Remove experimental ${pattern.name}`} disabled={importingExperimental}
            onClick={() => { setExperiments(current => current.filter(p => p.id !== pattern.id)); setExperimentalError(null); }}>×</button>
        </div>
      ))}      </div>
        <div data-testid="pxrd-actions" className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-x-1 gap-y-1">
          <button className="btn-w32 h-6 px-2 py-0" disabled={openingPlot||(!simulated.some(pattern=>pattern.profile.length)&&!experimental)} onClick={()=>void openPlotExport()}>{openingPlot?'Opening…':'Export Plot'}</button>
          <WavelengthMenu value={wavelength} onChange={value => { setWavelength(value); reflectionStatusStore.clear(); setExportMessage(null); }} />
          <FwhmInput value={fwhm} onChange={setFwhm} />
          <HklMenu disabled={!activePattern} family={hklFamily} reflections={selectedAnnotations.flatMap(p=>p.reflections)} selectedHkl={highlighted?.hkl} showFamily={!!activePattern?.showHklFamily}
            onFamily={family=>setPatterns(current=>current.map(p=>p.id===activePattern?.id?{...p,hklFamily:family,showHklFamily:true,selectedHkl:undefined}:p))}
            onSelect={selectedHkl=>setPatterns(current=>current.map(p=>p.id===activePattern?.id?{...p,showHklFamily:true,selectedHkl}:p))}
            onClear={()=>setPatterns(current=>current.map(p=>p.id===activePattern?.id?{...p,showHklFamily:false,selectedHkl:undefined}:p))}/>
          <button className={`btn-w32 h-6 px-2 py-0 ${structureEditing?'btn-on':''}`} aria-pressed={structureEditing} disabled={!activePattern}
            onClick={()=>{setEditorStarted(true);onStructureEditingChange(true);}}>Edit Structure</button>
          <button ref={refineButtonRef} className="btn-w32 h-6 px-2 py-0" disabled={!activePattern||!!activePattern.virtual} title={activePattern?.virtual?'Virtual structures cannot enter refinement. Preview the prototype to refine.':'Refine original database phases; virtual simulations are excluded.'}
            aria-haspopup="menu" aria-expanded={!!refineMenu} aria-controls={refineMenu ? refineMenuId : undefined}
            onClick={() => {
              const bounds = refineButtonRef.current!.getBoundingClientRect();
              setRefineMenu(current => current ? null : { top: Math.max(4, Math.min(bounds.bottom + 3, window.innerHeight - 110)), left: Math.max(4, Math.min(bounds.right - 144, window.innerWidth - 148)) });
            }}>Refine ▾</button>
          {refineMenu && createPortal(<div ref={refineMenuRef} id={refineMenuId} role="menu" aria-label="Refinement method"
            className="fixed z-[20000] w-36 rounded border border-stroke bg-white py-1 text-xs text-[#2f4052] shadow-lg"
            style={refineMenu} onKeyDown={event => {
              const items = Array.from(event.currentTarget.querySelectorAll('button'));
              const index = items.indexOf(document.activeElement as HTMLButtonElement);
              if (event.key === 'Escape') { event.preventDefault(); setRefineMenu(null); refineButtonRef.current?.focus(); }
              if (event.key === 'Tab') setRefineMenu(null);
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); items[(index + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus(); }
            }}>
            {Object.entries(METHOD_LABELS).map(([method, label]) => <button key={method} role="menuitem"
              className="block w-full px-3 py-2 text-left hover:bg-blue-50 focus:bg-blue-50 focus:outline-none"
              onClick={() => {
                setRefineMenu(null); refineButtonRef.current?.focus();
                if (!entry) return;
                setRefinementError(null);
                if (experiments.length > 1) { setChosenExperiment(''); setPendingRefinement(method as RefinementMethod); } else launchRefinement(method as RefinementMethod, experiments[0]?.id);
              }}>{label}</button>)}
          </div>, document.body)}
          {exportMessage && <span className="max-w-40 truncate text-[10px] text-[#2f6f3e]" title={exportMessage}>{exportMessage}</span>}
        </div>
        {activePattern?.virtual&&<div data-testid="virtual-phase-notice" className="w-full text-[11px] text-amber-900">{activePattern.virtual.formula} (Virtual · {activePattern.entry.formula} prototype). Database ranking applies to the original only; refinement is disabled for this virtual simulation. <button className="underline" onClick={()=>previewPattern(activePattern.entry,activePattern.input)}>Preview prototype</button></div>}
      </div>
      {editorStarted&&editingPattern&&editorHost&&<VirtualStructureEditor geometry={editorGeometry} embeddedHost={editorHost}
        onEmbed={()=>onStructureEditingChange(true)}
        onDetach={()=>onStructureEditingChange(false, 'results')}
        patterns={patterns} activeId={editingPattern.id} onSelect={setActiveId}
        onDraftEdit={id=>setPatterns(current=>current.some(p=>p.id===id&&!p.edited)?current.map(p=>p.id===id?{...p,edited:true}:p):current)}
        onQuickMatch={(id,value)=>setPatterns(current=>updatePhaseQuickMatch(current,id,value).map(p=>p.id===id?{...p,edited:true}:p))} onSimulate={applyVirtual}
        onResetLattice={id=>setPatterns(current=>updatePhaseQuickMatch(current,id,resetQuickMatch(current.find(p=>p.id===id)!.entry)))}
        onResetStructure={id=>setPatterns(current=>applyVirtualToPhase(current,id))}
        onResetEntire={id=>setPatterns(current=>updatePhaseQuickMatch(applyVirtualToPhase(current,id),id,resetQuickMatch(current.find(p=>p.id===id)!.entry)))}
        onClose={()=>onStructureEditingChange(false, 'results')} />}
      {experimentalError && <p role="alert" className="shrink-0 px-2 py-1 text-xs text-[#c42b1c]">{experimentalError}</p>}
      {refinementError && <p role="alert" className="shrink-0 px-2 py-1 text-xs text-[#c42b1c]">{refinementError}</p>}
      {pendingRefinement && createPortal(<dialog ref={experimentDialog} aria-label="Select experimental pattern" className="w-[440px] max-w-[90vw] rounded border border-stroke bg-white p-5 text-sm shadow-xl backdrop:bg-black/30"
        onCancel={() => setPendingRefinement(null)}>
        <form onSubmit={event => { event.preventDefault(); if (experiments.some(p => p.id === chosenExperiment)) launchRefinement(pendingRefinement, chosenExperiment); }}>
          <h2 className="mb-2 font-semibold">Select experimental pattern</h2>
          <p className="mb-3">Choose one experimental pattern for {METHOD_LABELS[pendingRefinement]} refinement.</p>
          {experiments.map((pattern,index) => <label key={pattern.id} className="mb-2 flex items-center gap-2">
            <input type="radio" name="experimental-pattern" value={pattern.id} required checked={chosenExperiment === pattern.id} onChange={() => setChosenExperiment(pattern.id)} />
            <span style={{color:pattern.color}}>{index+1}. {pattern.name}</span>
          </label>)}
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className="btn-w32 px-3 py-1" onClick={() => setPendingRefinement(null)}>Cancel</button>
            <button type="submit" className="btn-w32 btn-primary px-3 py-1" disabled={!chosenExperiment}>Refine</button>
          </div>
        </form>
      </dialog>, document.body)}
      {simulationState.incompleteSelection && <p data-testid="pxrd-unavailable" className="shrink-0 px-3 py-1 text-xs text-text-dim">{INCOMPLETE_STRUCTURE}</p>}
      <div ref={chartRef} data-testid="pxrd-chart" style={{ minHeight: MIN_CHART_HEIGHT }} className="relative min-w-0 flex-1 overflow-auto" onPointerLeave={() => reflectionStatusStore.clear()}>
        {status === 'loading' && !patterns.length && !experimental ? (
          <div className="flex h-full items-center justify-center text-xs text-text-dim">Calculating diffraction pattern…</div>
        ) : status === 'error' && !patterns.length && !experimental ? (
          <div className="flex h-full items-center justify-center text-xs text-[#c42b1c]">Could not load diffraction data.</div>
        ) : peaks.length === 0 && !experimental && !activeSimulation ? (
          <div className="flex h-full items-center justify-center px-5 text-center text-xs text-text-dim">{simulationState.incompleteSelection ? '' : patterns.length ? 'A pattern cannot be calculated because cell or atomic-position data is unavailable.' : 'Click a table entry to preview its simulated pattern.'}</div>
        ) : (
          <div className="relative" style={{ width: WIDTH, height: HEIGHT }}>
          <svg
          width={WIDTH}
          height={HEIGHT}
          className="block touch-none select-none"
          style={{ cursor: 'crosshair' }}
          data-x-min={viewRange.xMin} data-x-max={viewRange.xMax} data-y-min={viewRange.yMin} data-y-max={viewRange.yMax}
          role="img"
          aria-label={`Simulated PXRD pattern with ${peaks.length} reflections${experimental ? ' and experimental patterns' : ''}`}
          onPointerLeave={() => reflectionStatusStore.clear()}
          onDoubleClick={event => {
            if (event.button !== 0) return;
            setViewRange(DEFAULT_VIEW); setSelection(null); reflectionStatusStore.clear(); gesture.current = null;
          }}
          onPointerDown={event => {
            if (event.button !== 0 || (event.target as Element).closest('[data-role="pxrd-bragg-strip"]')) return;
            const point = pointerPosition(event);
            if (point.x <= MARGIN.left || point.x >= WIDTH - MARGIN.right || point.y <= MARGIN.top || point.y >= profileBottom) return;
            event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId);
            const target = (event.target as Element).closest('[data-movable-pattern]');
            const clickedId = target ? Number(target.getAttribute('data-movable-pattern')) : undefined;
            const movingId = clickedId ?? (event.shiftKey ? activePattern?.id : undefined);
            if (movingId !== undefined) setActiveId(movingId);
            gesture.current = { ...point, mode: movingId !== undefined ? 'offset' : 'zoom', id: movingId, offset: offsets[movingId ?? ''] ?? 0 };
            reflectionStatusStore.clear();
          }}
          onPointerMove={event=>{updateGesture(event);updateReflectionStatus(event);}}
          onPointerUp={event => {
            const start = gesture.current;
            if (!start) return;
            const point = pointerPosition(event);
            if (start.mode === 'zoom' && Math.abs(point.x - start.x) >= 6 && Math.abs(point.y - start.y) >= 6) {
              setViewRange({ xMin: angleAt(Math.min(start.x, point.x)), xMax: angleAt(Math.max(start.x, point.x)),
                yMin: intensityAt(Math.max(start.y, point.y)), yMax: intensityAt(Math.min(start.y, point.y)) });
            } else if (start.mode === 'offset') {
              updateGesture(event);
              if(start.y!==point.y)setPatterns(current=>current.map(p=>p.id===start.id?{...p,edited:true}:p));
            }
            gesture.current = null; setSelection(null);
            if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
          }}
          onPointerCancel={() => { gesture.current = null; setSelection(null); }}
          onLostPointerCapture={() => { gesture.current = null; setSelection(null); }}
        >
          <title>Drag a simulated curve up/down to move it. Drag empty plot space to zoom; scroll to zoom in/out; double-click to reset zoom.</title>
          <rect x={MARGIN.left} y={MARGIN.top} width={plotWidth} height={plotHeight} fill="#fbfcfd" />
          <defs><clipPath id={clipId}><rect x={MARGIN.left} y={MARGIN.top} width={plotWidth} height={plotHeight} /></clipPath></defs>
          {ticks.map((value) => (
            <g key={value}>
              <text x={x(value)} y={HEIGHT - 22} textAnchor="middle" fontSize="14" fill="#5d6772">{value}</text>
            </g>
          ))}
          <line x1={MARGIN.left} x2={WIDTH - MARGIN.right} y1={MARGIN.top + plotHeight} y2={MARGIN.top + plotHeight} stroke="#687786" vectorEffect="non-scaling-stroke" />
          <line x1={MARGIN.left} x2={MARGIN.left} y1={MARGIN.top} y2={MARGIN.top + plotHeight} stroke="#687786" vectorEffect="non-scaling-stroke" />
          {plottedSimulations.map(pattern => <path key={pattern.id} data-role="pxrd-profile" data-pattern-id={pattern.id} data-y-offset={offsets[pattern.id] ?? 0} d={profilePath(pattern.profile, offsets[pattern.id] ?? 0)} clipPath={`url(#${clipId})`} fill="none" stroke={structureEditing && pattern.id !== editingPattern?.id ? INACTIVE_EDIT_PHASE_COLOR : pattern.color} strokeWidth="1.0" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
          {experiments.map(pattern => <path key={pattern.id} data-role="pxrd-experimental-profile" data-experimental-id={pattern.id} d={profilePath(pattern.points)} clipPath={`url(#${clipId})`} fill="none" stroke={pattern.color} strokeWidth="1.2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
          {simulated.map(pattern => <path key={`drag-${pattern.id}`} data-role="pxrd-curve-hit-target" data-movable-pattern={pattern.id}
            d={profilePath(pattern.profile, offsets[pattern.id] ?? 0)} clipPath={`url(#${clipId})`} fill="none" stroke="transparent" strokeWidth="10"
            pointerEvents="stroke" style={{ cursor: 'ns-resize' }} vectorEffect="non-scaling-stroke" />)}
          {activeSimulation && selectedAnnotations.filter(peak=>peak.twoTheta>=viewRange.xMin && peak.twoTheta<=viewRange.xMax).map((peak,index) => (
            <line key={`${activeSimulation.id}-${index}`} x1={x(peak.twoTheta)} x2={x(peak.twoTheta)}
              y1={Math.min(y(peak.intensity+(offsets[activeSimulation.id]??0)),y(offsets[activeSimulation.id]??0)-8)}
              y2={y(offsets[activeSimulation.id]??0)} clipPath={`url(#${clipId})`} stroke="transparent" strokeWidth="10"
              vectorEffect="non-scaling-stroke" data-role="pxrd-peak-hit-target" data-pattern-id={activeSimulation.id}
              data-movable-pattern={activeSimulation.id} data-two-theta={peak.twoTheta} data-intensity={peak.intensity}
              style={{cursor:'ns-resize'}} />
          ))}
          {activeSimulation && <g data-role="pxrd-bragg-strip" data-pattern-id={activeSimulation.id}>
            <rect x={MARGIN.left} y={braggArea.top} width={plotWidth} height={BRAGG_STRIP_HEIGHT} fill="#f4f7f9" />
            <text x={MARGIN.left-5} y={braggArea.tickBottom} textAnchor="end" fontSize="9" fill={BRAGG_COLOR}>Bragg</text>
            {selectedAnnotations.map((peak,groupIndex)=><g key={groupIndex}>
              {peak.reflections.filter(r=>r.twoTheta>=viewRange.xMin&&r.twoTheta<=viewRange.xMax).map((reflection,index)=><g key={index}>
                <line data-role="pxrd-bragg-tick" data-pattern-id={activeSimulation.id} data-hkl={reflection.hkl} data-two-theta={reflection.twoTheta}
                  x1={x(reflection.twoTheta)} x2={x(reflection.twoTheta)} y1={braggArea.tickTop} y2={braggArea.tickBottom} stroke={BRAGG_COLOR} strokeWidth="1" />
                <line data-role="pxrd-bragg-hit-target" data-pattern-id={activeSimulation.id} data-hkl={reflection.hkl} data-two-theta={reflection.twoTheta}
                  x1={x(reflection.twoTheta)} x2={x(reflection.twoTheta)} y1={braggArea.top} y2={braggArea.tickBottom+3} stroke="transparent" strokeWidth="10" />
              </g>)}
            </g>)}
            {familyLabels.map(label=><text key={label.reflection.hkl} data-role="pxrd-hkl-family-label" data-hkl={label.reflection.hkl} x={label.x} y={braggArea.labelY} textAnchor="middle" fontSize="11" fill={BRAGG_COLOR}>{formatHkl(label.reflection.hkl)}</text>)}
            {highlighted && highlighted.twoTheta>=viewRange.xMin && highlighted.twoTheta<=viewRange.xMax && <g data-role="pxrd-hkl-selection" data-hkl={highlighted.hkl} pointerEvents="none">
              <line data-role="pxrd-selected-bragg" x1={x(highlighted.twoTheta)} x2={x(highlighted.twoTheta)} y1={braggArea.tickTop} y2={braggArea.tickBottom} stroke={HKL_HIGHLIGHT_COLOR} strokeWidth="3" />
              <text data-role="pxrd-hkl-label" x={selectedHklLabel(highlighted.hkl,x(highlighted.twoTheta),MARGIN.left,WIDTH-MARGIN.right).x} y={braggArea.labelY} textAnchor="middle" fontSize="11" fill={HKL_HIGHLIGHT_COLOR}>{formatHkl(highlighted.hkl)}</text>
            </g>}
          </g>}
          {highlighted && <g data-role="pxrd-selected-peak" data-hkl={highlighted.hkl} data-two-theta={highlighted.twoTheta} pointerEvents="none" clipPath={`url(#${clipId})`}>
            <line x1={x(highlighted.twoTheta)} x2={x(highlighted.twoTheta)} y1={MARGIN.top} y2={profileBottom} stroke={HKL_HIGHLIGHT_COLOR} strokeOpacity=".4" strokeDasharray="3 4" />
            <line x1={x(highlighted.peakTwoTheta)} x2={x(highlighted.peakTwoTheta)} y1={y(highlighted.yOffset)} y2={y(highlighted.peakIntensity+highlighted.yOffset)} stroke={HKL_HIGHLIGHT_COLOR} strokeWidth="3" />
          </g>}
          <text x={MARGIN.left + plotWidth / 2} y={HEIGHT - 5} textAnchor="middle" fontSize="16" fill="#34495e">2θ (degrees)</text>
          <text x="14" y={MARGIN.top + plotHeight / 2} textAnchor="middle" fontSize="16" fill="#34495e" transform={`rotate(-90 14 ${MARGIN.top + plotHeight / 2})`}>Normalized Intensity</text>
          {selection && <rect data-testid="pxrd-zoom-selection" x={Math.min(selection.x0, selection.x1)} y={Math.min(selection.y0, selection.y1)} width={Math.abs(selection.x1 - selection.x0)} height={Math.abs(selection.y1 - selection.y0)} fill="#3b82f6" fillOpacity="0.15" stroke="#2563eb" strokeDasharray="4 3" pointerEvents="none" />}
          </svg>
          </div>
        )}
      </div>
    </section>
  );
}




