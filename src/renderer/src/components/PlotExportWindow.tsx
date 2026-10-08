import { CurveLabelInput } from './CurveLabelInput';
import React,{useEffect,useState} from 'react';

import { syncPlotTitle,plotCurveKeys,curveLabel,PLOT_FONTS,CURVES,fullPlotView,validatePlotSnapshot,type PlotSnapshot,type PlotDesign,type CurveStyle } from '../../../shared/plot';

import { InteractivePlot } from './RefinementPlot';



const input='block w-full rounded border border-[#aeb8c2] bg-white px-2 py-1';

export default function PlotExportWindow(){

  const [curveEditor,setCurveEditor]=useState(false);
  const [axisEditor,setAxisEditor]=useState<'x'|'y'>();

  const [xLimits,setXLimits]=useState<[string,string]>(['','']);

  const [yLimits,setYLimits]=useState<[string,string]>(['','']);

  const [rangeErrors,setRangeErrors]=useState({x:'',y:''});

  const [sourceY,setSourceY]=useState<[number,number]>([0,110]);

  const [selectedCurve,setSelectedCurve]=useState<string>('observed');

  const [snapshot,setSnapshot]=useState<PlotSnapshot>();

  const [error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);

  useEffect(()=>{window.cifApi.getPlotExport().then(value=>{setSnapshot({...value,design:syncPlotTitle(value.design,value.refinementMethod)});setSourceY([...value.view.y]);setYLimits(value.view.y.map(String) as [string,string]);setXLimits(value.view.x.map(String) as [string,string]);if(value.design.simulatedPattern)setSelectedCurve(value.design.simulatedCurves?.[0]?.key??'calculated');}).catch(e=>setError(String(e)));document.title='Export Plot — X-ray Suite';},[]);

  if(!snapshot)return <main className="p-5">{error||'Loading plot…'}</main>;

  const {frame,design,view}=snapshot;

  const availableCurves=design.simulatedCurves?plotCurveKeys(design):design.simulatedPattern?CURVES.filter(k=>k==='calculated'||k==='observed'&&!!frame.experimentalProfile?.length):plotCurveKeys(design);

  const change=(next:PlotDesign)=>setSnapshot({...snapshot,design:syncPlotTitle(next,snapshot.refinementMethod)});

  const updateRange=(axis:'x'|'y',limits:[string,string])=>{

    (axis==='x'?setXLimits:setYLimits)(limits);

    const values=limits.map(Number) as [number,number];

    let problem='';

    if(!limits.every(s=>s.trim())||!values.every(Number.isFinite)||values[0]>=values[1])problem=`${axis.toUpperCase()}-axis minimum must be smaller than maximum.`;

    else {

      const next={...snapshot,view:{...view,[axis]:values}};

      try{validatePlotSnapshot(next);setSnapshot(next);}catch(e){problem=String(e);}

    }

    setRangeErrors(previous=>({...previous,[axis]:problem}));

  };

  const number=(label:string,key:'width'|'height'|'dpi'|'fontSize'|'xInterval'|'xIntermediateLabels'|'axisFontSize'|'tickFontSize'|'legendFontSize'|'xMinorTicks'|'yMinorTicks'|'statisticsFontSize',min:number,max:number)=><label>{label}<input aria-label={label} className={input} type="number" min={min} max={max} step={key==='dpi'||key==='xIntermediateLabels'?1:'any'} value={Number.isNaN(design[key])?'':design[key]??(key==='xInterval'?10:key.endsWith('FontSize')?design.fontSize:0)} onChange={e=>change({...design,[key]:e.target.valueAsNumber})}/></label>;



  const safePreview=Number.isFinite(design.width)&&design.width>=4&&Number.isFinite(design.height)&&design.height>=3&&Number.isFinite(design.fontSize)&&design.fontSize>=8;

  const curve=(k:string,patch:Partial<CurveStyle>)=>change({...design,curves:{...design.curves,[k]:{...design.curves[k],...patch}}});

  return <main className="plot-export-window bg-mica p-2 text-sm text-[#33475b]">

    <div className="plot-export-layout"><aside className="plot-export-controls rounded border border-stroke bg-white"><div className="export-settings-tabs" role="tablist" aria-label="Export settings"><button type="button" role="tab" aria-selected="true" aria-controls="export-controls" id="export-plot-tab">Export Plot</button></div><div className="export-settings-body" role="tabpanel" id="export-controls" aria-labelledby="export-plot-tab"><section aria-label="Plot size and file settings"><div className="export-size-row"><div className="export-size-fields text-xs">{number('Width (inches)','width',4,24)}{number('Height (inches)','height',3,18)}{number('Resolution (dpi)','dpi',72,1200)}<label>Format<select aria-label="Export format" className={input} value={design.format} onChange={e=>change({...design,format:e.target.value as PlotDesign['format']})}><option value="png">PNG</option><option value="jpg">JPG</option><option value="tiff">TIFF</option><option value="svg">SVG (vector)</option><option value="pdf">PDF (vector)</option><option value="csv">CSV (data)</option></select></label></div>

    

    <div className="export-size-toggles text-xs"><label><input aria-label="Enclose plot area" type="checkbox" checked={Boolean(design.enclosePlot)} onChange={e=>change({...design,enclosePlot:e.target.checked})}/> Enclose plot area</label></div><button className="btn-w32 px-2" onClick={()=>{setAxisEditor(undefined);setCurveEditor(true);}}>Curve appearance…</button><button className="btn-w32 px-3" onClick={()=>{setSnapshot({...snapshot,view:design.simulatedPattern?{x:[...frame.range],y:[...sourceY],difference:[-1,1]}:{...fullPlotView(frame),y:[...sourceY]}});setYLimits(sourceY.map(String) as [string,string]);setXLimits(frame.range.map(String) as [string,string]);setRangeErrors({x:'',y:''});setError('');}}>Full pattern</button><button className="btn-w32 btn-primary px-4 py-1" disabled={busy||!!rangeErrors.x||!!rangeErrors.y} onClick={async()=>{setError('');setMessage('');try{validatePlotSnapshot(snapshot);setBusy(true);const result=await window.cifApi.savePlotExport(design,view);if(result)setMessage('Saved: '+result);}catch(e){setError(String(e));}finally{setBusy(false);}}}>{busy?'Exporting…':'Save plot…'}</button></div><p className="text-xs">{design.format==='csv'?(design.simulatedCurves?'Exports visible curves, with separate 2θ/intensity columns on their original sampling grids.':'Exports all snapshot data at its original intensity scale. Bragg Refelctions contains an independent list of exact reflection angles; blank cells pad the shorter list. Plot styling and zoom do not affect CSV.'):['svg','pdf'].includes(design.format)?'Vector output remains sharp at any scale; dpi does not change vector detail.':`${Math.round(design.width*design.dpi)} × ${Math.round(design.height*design.dpi)} pixels. Maximum 40 megapixels.`}</p></section></div></aside>

    <section className="plot-export-preview"><div className="flex flex-wrap gap-3 text-xs"><span>Double-click curves for appearance, axis lines or tick numbers for range and font; double-click titles or legend labels to edit. Drag legend or statistics to reposition.</span></div><div className="plot-export-stage relative">{safePreview?<InteractivePlot legendOnly onEditAxis={axis=>{setCurveEditor(false);setAxisEditor(axis);}} onEditCurve={key=>{setAxisEditor(undefined);setSelectedCurve(key);setCurveEditor(true);}} frame={frame} design={design} setDesign={change} view={view} setView={()=>undefined}/>:<p>Enter valid dimensions to preview.</p>}{curveEditor&&<section role="dialog" aria-label="Curve appearance" className="absolute left-2 top-2 z-20 max-h-full w-72 max-w-full overflow-y-auto rounded border border-blue-400 bg-white p-3 text-xs shadow-lg" onKeyDown={event=>{if(event.key==='Escape')setCurveEditor(false);}}><div className="mb-2 flex justify-between"><strong>Curve appearance</strong><button aria-label="Close curve editor" className="btn-w32 px-2" onClick={()=>setCurveEditor(false)}>Close</button></div><label className="block text-xs">Curve<select aria-label="Curve to customize" className={input} value={selectedCurve} onChange={e=>setSelectedCurve(e.target.value as typeof selectedCurve)}>{availableCurves.map(k=><option key={k} value={k}>{curveLabel(design,k)}</option>)}</select></label>{availableCurves.map(k=><fieldset hidden={selectedCurve!==k} className="rounded border p-2 text-xs" key={k}><legend className="px-1 font-semibold">{curveLabel(design,k)}</legend><label className="mb-2 block">Curve label<CurveLabelInput aria-label={`${k} label`} className={input} maxLength={500} value={curveLabel(design,k)} scripts={design.curves[k].labelScripts} onEdit={(label,labelScripts)=>curve(k,{label,labelScripts})}/></label><div className="grid grid-cols-2 gap-2"><label>Color<input aria-label={`${k} color`} type="color" className="block h-8 w-full" value={design.curves[k].color} onChange={e=>curve(k,{color:e.target.value})}/></label><label>Style<select aria-label={`${k} style`} className={input} value={design.curves[k].mode} onChange={e=>curve(k,{mode:e.target.value as CurveStyle['mode']})}><option value="line">Line</option><option value="scatter">Scatter (circles)</option>{(k==='reflections'||design.reflectionPhases?.some(p=>p.key===k))&&<option value="ticks">Reflection ticks</option>}</select></label><label>{design.curves[k].mode==='scatter'?'Circle thickness':'Line thickness'}<input aria-label={`${k} thickness`} className={input} type="number" min="0.1" max="8" step="0.1" value={design.curves[k].width} onChange={e=>{if(Number.isFinite(e.target.valueAsNumber)&&e.target.valueAsNumber>=.1&&e.target.valueAsNumber<=8)curve(k,{width:e.target.valueAsNumber});}}/></label>{design.curves[k].mode==='scatter'&&<label>Circle diameter<input aria-label={`${k} diameter`} className={input} type="number" min="1" max="20" step="0.1" value={design.curves[k].size} onChange={e=>{if(Number.isFinite(e.target.valueAsNumber)&&e.target.valueAsNumber>=1&&e.target.valueAsNumber<=20)curve(k,{size:e.target.valueAsNumber});}}/></label>}</div><label className="mt-2 block"><input aria-label={`${k} show curve`} type="checkbox" checked={design.curves[k].visible} onChange={e=>curve(k,{visible:e.target.checked})}/> Show curve</label><label className="mt-2 block"><input aria-label={`${k} show legend`} type="checkbox" checked={design.curves[k].legend} onChange={e=>curve(k,{legend:e.target.checked})}/> Show in legend</label></fieldset>)}

    </section>}{axisEditor&&<section role="dialog" aria-label={`${axisEditor.toUpperCase()} axis settings`} className="absolute left-2 top-2 z-20 max-h-full overflow-y-auto max-w-full rounded border border-blue-400 bg-white p-3 text-xs shadow-lg" onKeyDown={event=>{if(event.key==='Escape')setAxisEditor(undefined);}}>
      <div className="mb-2 flex items-center justify-between gap-6"><strong>{axisEditor.toUpperCase()} axis settings</strong><button aria-label="Close axis range editor" className="btn-w32 px-2" onClick={()=>setAxisEditor(undefined)}>Close</button></div>
      <div className="flex gap-2">{(['minimum','maximum'] as const).map((bound,index)=>{
        const limits=axisEditor==='x'?xLimits:yLimits;
        return <label key={`${axisEditor}-${bound}`}>{bound==='minimum'?'Minimum':'Maximum'}<input autoFocus={index===0} aria-label={`Plot ${axisEditor.toUpperCase()} ${bound}`} aria-invalid={!!rangeErrors[axisEditor]} className={input+' w-28'} type="number" step="any" value={limits[index]} onChange={event=>{const next=[...limits] as [string,string];next[index]=event.target.value;updateRange(axisEditor,next);}}/></label>;
      })}</div><div className="mt-2 grid grid-cols-2 gap-2"><label>Tick font<select aria-label="Axis tick font" className={input} value={design.tickFont??'Arial'} onChange={event=>change({...design,tickFont:event.target.value})}>{PLOT_FONTS.map(font=><option key={font} style={{fontFamily:font}}>{font}</option>)}</select></label><label>Tick font size<input aria-label="Axis tick font size" className={input} type="number" min={8} max={32} value={design.tickFontSize??design.fontSize} onChange={event=>{const size=event.target.valueAsNumber;if(Number.isFinite(size)&&size>=8&&size<=32)change({...design,tickFontSize:size});}}/></label></div><p className="mt-1 text-gray-500">Tick font settings apply to both axes.</p><div className="mt-2 grid grid-cols-2 gap-2">{axisEditor==='x'?<>{number('Major interval (°)','xInterval',.000001,1000000)}{number('Labels between majors','xIntermediateLabels',0,20)}{number('X minor ticks','xMinorTicks',0,9)}</>:number('Y minor ticks','yMinorTicks',0,9)}</div><p className="mt-1 text-gray-500">Minor ticks are unlabelled marks between numbers. Zero removes them.</p>{axisEditor==='y'&&<div className="mt-2"><label><input aria-label="Show Y-axis numbers" type="checkbox" checked={design.showYNumbers!==false} onChange={e=>change({...design,showYNumbers:e.target.checked})}/> Show Y-axis numbers</label></div>}{axisEditor==='y'&&<button className="btn-w32 mt-2 px-2" onClick={()=>updateRange('y',sourceY.map(String) as [string,string])}>Source Y range</button>}{rangeErrors[axisEditor]&&<p className="mt-2 text-red-700">{rangeErrors[axisEditor]}</p>}
    </section>}</div><p className="text-xs">Preview fits this area. Export uses your chosen dimensions and resolution.</p>{(rangeErrors.x||rangeErrors.y)&&<p role="alert" className="text-red-700">{rangeErrors.x||rangeErrors.y}</p>}{error&&<p role="alert" className="break-all text-red-700">{error}</p>}{message&&<p role="status" className="break-all">{message}</p>}</section></div>

  </main>;

}

