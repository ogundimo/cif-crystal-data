import { CurveLabelInput } from './CurveLabelInput';
import type { LabelScript } from '../../../shared/labelFormatting';
import React, { useEffect, useMemo, useRef, useState } from 'react';

import type { RefinementFrame } from '../../../shared/refinement';

import { PLOT_FONTS, plotCurveKeys, CURVES, CURVE_LABELS, curveLabel, clampPlotX, zoomPlotX, automaticTickInterval, defaultPlotDesign, fullPlotView, legendBox, statisticsBox, plotLayout, renderPlotSvg, type PlotDesign, type PlotView } from '../../../shared/plot';



export function InteractivePlot({frame,design,setDesign,view,setView,legendOnly=false,onEditAxis,onEditCurve}:{frame:RefinementFrame;design:PlotDesign;setDesign:(d:PlotDesign)=>void;view:PlotView;setView:(v:PlotView)=>void;legendOnly?:boolean;onEditAxis?:(axis:'x'|'y')=>void;onEditCurve?:(key:string)=>void}) {

  const root=useRef<HTMLDivElement>(null);
  const [editing,setEditing]=useState<{key:string;scripts?:LabelScript[];field?:'title'|'xLabel'|'yLabel';group?:'ticks'|'statistics';font?:string;size?:number;value:string;x:number;y:number;width:number}>();
  const labelInput=useRef<HTMLInputElement>(null);
  useEffect(()=>{if(editing){labelInput.current?.focus();labelInput.current?.select();}},[editing?.key]);
  const fontKey=editing?.group==='ticks'?'tickFont':editing?.group==='statistics'?'statisticsFont':editing?.field==='title'?'titleFont':editing?.field?'axisFont':'legendFont';
  const sizeKey=editing?.group==='ticks'?'tickFontSize':editing?.group==='statistics'?'statisticsFontSize':editing?.field==='title'?'fontSize':editing?.field?'axisFontSize':'legendFontSize';
  const saveLabel=()=>{
    if(!editing)return;
    let next={...design,[fontKey]:editing.font??design[fontKey]??'Arial',[sizeKey]:editing.size??design[sizeKey]??design.fontSize};
    if(editing.field==='title')next={...next,title:editing.value,titleScripts:editing.scripts??[],titleAutomatic:editing.value===design.title&&JSON.stringify(editing.scripts??[])===JSON.stringify(design.titleScripts??[])?design.titleAutomatic:false};
    else if(editing.field)next={...next,[editing.field]:editing.value.trim()};
    else if(!editing.group)next={...next,curves:{...design.curves,[editing.key]:{...design.curves[editing.key],label:editing.value,labelScripts:editing.scripts??[]}}};
    setDesign(next);setEditing(undefined);
  };

  const current=useRef({design,view,setView,frame});current.current={design,view,setView,frame};

  const drag=useRef<{kind:'legend'|'statistics'|'pan';x:number;y:number;legend:{x:number;y:number};view:PlotView}>();

  const svg=useMemo(()=>renderPlotSvg({frame,design,view},true),[frame,design,view]);

  const position=(event:{clientX:number;clientY:number})=>{

    const element=root.current!.querySelector('svg')!;

    const point=new DOMPoint(event.clientX,event.clientY).matrixTransform(element.getScreenCTM()!.inverse());

    return {x:point.x,y:point.y};

  };

  useEffect(()=>{

    if(legendOnly)return;

    const element=root.current!;

    const wheel=(event:WheelEvent)=>{

      event.preventDefault();

      const {design,view,setView,frame}=current.current,l=plotLayout(design),point=position(event);

      const factor=Math.exp(Math.max(-.35,Math.min(.35,event.deltaY*(event.deltaMode===1?.035:.002))));

      const fx=Math.max(0,Math.min(1,(point.x-l.left)/(l.right-l.left)));

      setView(zoomPlotX(view,frame.range,factor,fx));

    };

    element.addEventListener('wheel',wheel,{passive:false});return()=>element.removeEventListener('wheel',wheel);

  },[legendOnly]);

  return <div ref={root} className="relative select-none bg-white" data-testid="interactive-fit-plot"

    onDoubleClick={event=>{
      const curve=(event.target as Element).closest('[data-curve], [data-curve-style]');
      const curveKey=curve?.getAttribute('data-curve')??curve?.getAttribute('data-curve-style');
      if(onEditCurve&&curveKey&&design.curves[curveKey]){drag.current=undefined;setEditing(undefined);onEditCurve(curveKey);return;}
      const plotLabel=(event.target as Element).closest('[data-plot-label]');
      const field=plotLabel?.getAttribute('data-plot-label');
      if(legendOnly&&plotLabel&&(field==='title'||field==='xLabel'||field==='yLabel')){
        event.preventDefault();drag.current=undefined;
        const bounds=plotLabel.getBoundingClientRect(),container=root.current!.getBoundingClientRect();
        const width=Math.min(260,container.width);
        setEditing({key:field,field,scripts:field==='title'?design.titleScripts:undefined,value:design[field],width,x:Math.max(0,Math.min(bounds.left-container.left,container.width-width)),y:Math.max(0,Math.min(bounds.top-container.top,container.height-155))});return;
      }
      const target=event.target as Element;
      const axis=target.closest('[data-edit-axis]')?.getAttribute('data-edit-axis')??(target.closest('[data-x-tick], [data-minor-tick="x"]')?'x':target.closest('[data-y-number], [data-minor-tick="y"]')?'y':undefined);
      if(onEditAxis&&(axis==='x'||axis==='y')){event.preventDefault();drag.current=undefined;setEditing(undefined);onEditAxis(axis);return;}
      const group=target.closest('[data-statistics]')?'statistics':target.closest('[data-tick-font]')&&target.closest('text')?'ticks':undefined;
      if(legendOnly&&group){
        drag.current=undefined;const container=root.current!.getBoundingClientRect();
        setEditing({key:group,group,value:'',width:Math.min(260,container.width),x:Math.max(0,Math.min(event.clientX-container.left,container.width-260)),y:Math.max(0,Math.min(event.clientY-container.top,container.height-155))});return;
      }
      const label=(event.target as Element).closest('[data-curve-label]');
      const key=label?.getAttribute('data-curve-label');
      if(legendOnly&&label&&key&&design.curves[key]){
        event.preventDefault();drag.current=undefined;
        const bounds=label.getBoundingClientRect(),container=root.current!.getBoundingClientRect();
        const width=Math.min(Math.max(bounds.width+28,180),container.width);
        setEditing({key,scripts:design.curves[key].labelScripts,value:curveLabel(design,key),x:Math.max(0,Math.min(bounds.left-container.left,container.width-width)),y:Math.max(0,Math.min(bounds.top-container.top-4,container.height-155)),width});
        return;
      }
      if(!legendOnly)setView({...view,x:[...frame.range]});
    }}

    onPointerDown={event=>{if(event.button!==0||editing)return;const isLegend=Boolean((event.target as Element).closest('[data-legend]'));const isStatistics=Boolean((event.target as Element).closest('[data-statistics]'));if(legendOnly&&!isLegend&&!isStatistics)return;const point=position(event),legend=isStatistics?statisticsBox(design):legendBox(design);drag.current={kind:isStatistics?'statistics':isLegend?'legend':'pan',...point,legend:{x:legend.x,y:legend.y},view};}}

    onPointerMove={event=>{const start=drag.current;if(!start)return;const point=position(event),l=plotLayout(design),dx=point.x-start.x,dy=point.y-start.y;
      if(Math.abs(dx)+Math.abs(dy)<3)return;
      if(event.buttons===1&&!event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.setPointerCapture(event.pointerId);

      if(start.kind==='legend'||start.kind==='statistics')setDesign({...design,[start.kind==='statistics'?'statisticsPosition':'legend']:{x:Math.max(0,Math.min(1,(start.legend.x+dx)/l.width)),y:Math.max(0,Math.min(1,(start.legend.y+dy)/l.height))}});

      else {const v=start.view,delta=-dx/(l.right-l.left)*(v.x[1]-v.x[0]);setView({...v,x:clampPlotX([v.x[0]+delta,v.x[1]+delta],frame.range)});}}}

    onPointerUp={event=>{drag.current=undefined;if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);}}

    onPointerCancel={()=>{drag.current=undefined;}}>
      <div className="plot-svg-surface" dangerouslySetInnerHTML={{__html:svg}}/>
      {editing&&<section role="dialog" aria-label="Text and font" className="absolute z-10 rounded border border-blue-500 bg-white p-2 text-xs text-black shadow"
        style={{left:editing.x,top:editing.y,width:editing.width,maxHeight:`calc(100% - ${editing.y}px)`,overflowY:'auto'}}
        onPointerDown={event=>event.stopPropagation()} onDoubleClick={event=>event.stopPropagation()}
        onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node))saveLabel();}}
        onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();saveLabel();}else if(event.key==='Escape'){event.preventDefault();setEditing(undefined);}}}>
        {!editing.group&&editing.field&&editing.field!=='title'&&<input ref={labelInput} aria-label={editing.field?`Edit ${editing.field==='xLabel'?'X axis label':'Y axis label'}`:'Edit curve label'} className="mb-2 w-full rounded border px-1 py-1"
          maxLength={editing.field?120:500} value={editing.value} onChange={event=>setEditing({...editing,value:event.target.value})}/>}
        {!editing.group&&(!editing.field||editing.field==='title')&&<CurveLabelInput inputRef={labelInput} aria-label={editing.field==='title'?'Edit plot title':'Edit curve label'} className="mb-2 w-full rounded border px-1 py-1" maxLength={500} value={editing.value} scripts={editing.scripts} onEdit={(value,scripts)=>setEditing({...editing,value,scripts})}/>}
        <label className="block">Font<select autoFocus={!!editing.group} aria-label="Text font" className="block w-full rounded border bg-white p-1" value={editing.font??design[fontKey]??'Arial'} onChange={event=>setEditing({...editing,font:event.target.value})}>{PLOT_FONTS.map(font=><option key={font} style={{fontFamily:font}}>{font}</option>)}</select></label>
        <label className="mt-1 block">Size<input aria-label="Text font size" className="block w-full rounded border p-1" type="number" min={8} max={editing.field==='title'?24:32} value={editing.size??design[sizeKey]??design.fontSize} onChange={event=>{const size=event.target.valueAsNumber;if(Number.isFinite(size)&&size>=8&&size<=(editing.field==='title'?24:32))setEditing({...editing,size});}}/></label>
        {!editing.field&&!editing.group&&<label className="mt-2 block"><input aria-label="Show curve label in legend" type="checkbox" checked={design.curves[editing.key].legend} onChange={event=>setDesign({...design,curves:{...design.curves,[editing.key]:{...design.curves[editing.key],legend:event.target.checked}}})}/> Show in legend</label>}
        {editing.group==='statistics'&&<label className="mt-2 block"><input aria-label="Show fit statistics" type="checkbox" checked={Boolean(design.showStatistics)} onChange={event=>setDesign({...design,showStatistics:event.target.checked})}/> Show R<sub>wp</sub>, R<sub>p</sub>, R<sub>exp</sub> and GoF</label>}
        <button className="btn-w32 mt-2 px-2" onClick={saveLabel}>Done</button>
      </section>}

    </div>;

}



export function LegendControls({design,setDesign,expanded=false}:{design:PlotDesign;setDesign:(v:PlotDesign)=>void;expanded?:boolean}) {

  return <details open={expanded||undefined} className="text-xs"><summary className="cursor-pointer">Legend entries</summary><div className="my-2 flex flex-wrap gap-4">{plotCurveKeys(design).filter(k=>design.simulatedCurves||!design.simulatedPattern||k==='calculated'||k==='observed'&&design.curves.observed.visible).map(k=><label key={k}><input type="checkbox" checked={design.curves[k].legend} onChange={e=>setDesign({...design,curves:{...design.curves,[k]:{...design.curves[k],legend:e.target.checked}}})}/> {curveLabel(design,k)}</label>)}</div><button type="button" className="btn-w32 px-2" onClick={()=>setDesign({...design,legend:defaultPlotDesign().legend})}>Reset legend position</button></details>;

}



export default function FitPlot({frame,chemicalFormula,refinementMethod}:{frame:RefinementFrame;chemicalFormula?:string;refinementMethod?:string}) {

  const [design,setDesign]=useState(defaultPlotDesign);

  const stage=useRef<HTMLDivElement>(null);

  const [size,setSize]=useState({width:1100,height:460});

  useEffect(()=>{const observer=new ResizeObserver(([entry])=>setSize({width:entry.contentRect.width,height:entry.contentRect.height}));if(stage.current)observer.observe(stage.current);return()=>observer.disconnect();},[]);

  const [zoom,setZoom]=useState<PlotView>();

  const [error,setError]=useState('');

  const [opening,setOpening]=useState(false);

  useEffect(()=>setZoom(undefined),[frame.range[0],frame.range[1]]);

  const view=zoom??fullPlotView(frame);

  const atFullRange=view.x[0]===frame.range[0]&&view.x[1]===frame.range[1];

  const displayDesign={...design,width:Math.max(400,size.width)/96,height:Math.max(210,size.height)/96,fontSize:size.height<300?10:12,xInterval:atFullRange?10:automaticTickInterval(view.x)};

  return <section id="refinement-plot" className="refinement-fit-plot" aria-label="Refinement plot">

    <div className="refinement-plot-toolbar"><div className="text-xs">Scroll to zoom horizontally / Drag to pan / Drag legend to move</div><div className="flex gap-2"><button className="btn-w32 px-3" onClick={()=>setZoom(undefined)}>Reset view</button><button className="btn-w32 px-3" disabled={opening} onClick={async()=>{setOpening(true);setError('');try{await window.cifApi.openPlotExport({frame,design,view,chemicalFormula,refinementMethod});}catch(e){setError(String(e));}finally{setOpening(false);}}}>Export Plot</button></div></div>

    <div ref={stage} className="refinement-plot-stage"><InteractivePlot frame={frame} design={displayDesign} setDesign={next=>setDesign({...next,width:design.width,height:design.height,fontSize:design.fontSize,xInterval:10})} view={view} setView={setZoom}/></div>

    <div className="refinement-legend-options"><LegendControls design={design} setDesign={setDesign}/></div>{error&&<p role="alert" className="text-red-700">{error}</p>}

  </section>;

}

