import { syncPlotTitle } from './plot';
import { describe,it,expect } from 'vitest';
import { simulatedPatternsSnapshot } from './plot';

it('exports five experimental patterns alongside six simulated curves',()=>{
 const points=[{twoTheta:5,intensity:0},{twoTheta:80,intensity:100}];
 const simulations=Array.from({length:6},(_,i)=>({label:`Sim ${i}`,color:'#16803c',profile:points}));
 const experiments=Array.from({length:5},(_,i)=>({name:`Scan ${i}`,color:'#dc2626',points}));
 const p=simulatedPatternsSnapshot(simulations,experiments);
 expect(()=>validatePlotSnapshot(p)).not.toThrow();
 expect(renderPlotSvg(p).match(/data-curve=/g)).toHaveLength(11);
 expect(renderPlotCsv(p)).toContain('Experimental: Scan 4');
 p.design.curves.exp2.visible=false;
 expect(renderPlotCsv(p)).not.toContain('Experimental: Scan 2');
 expect(renderPlotSvg(p)).not.toContain('data-curve="exp2"');
});

it('exports every displayed simulation and experimental curve, with independent visibility and sampling grids',()=>{
 const profiles=Array.from({length:6},(_,i)=>({label:`Formula ${i}`,color:'#16803c',profile:[{twoTheta:5+i,intensity:10+i},{twoTheta:80,intensity:100}]}));
 const p=simulatedPatternsSnapshot(profiles,{name:'scan,"A".xy',points:[{twoTheta:4,intensity:8},{twoTheta:20,intensity:30},{twoTheta:81,intensity:3}]});
 expect(()=>validatePlotSnapshot(p)).not.toThrow();
 const svg=renderPlotSvg(p);
 expect(svg.match(/data-curve=/g)).toHaveLength(7);
 profiles.forEach(profile=>expect(svg).toContain(profile.label));
 expect(legendBox(p.design).keys).toHaveLength(7);
 expect(renderPlotCsv(p)).toContain('"Experimental: scan,""A"".xy intensity"');
 expect(renderPlotCsv(p)).toContain('4,8');
 p.design.curves.sim2.visible=false;
 p.design.curves.observed.visible=false;
 expect(renderPlotSvg(p)).not.toContain('data-curve="sim2"');
 expect(renderPlotSvg(p)).not.toContain('data-curve="observed"');
 expect(renderPlotCsv(p)).not.toContain('Formula 2');
 expect(renderPlotCsv(p)).not.toContain('Experimental');
 p.frame.simulatedProfiles!.sim0[0][1]=NaN;
 expect(()=>validatePlotSnapshot(p)).toThrow('Invalid simulated profile');
});
it('supports experimental-only snapshots and rejects duplicate or unsafe custom curve keys',()=>{
 const p=simulatedPatternsSnapshot([],{name:'experiment.xy',points:[{twoTheta:10,intensity:1},{twoTheta:20,intensity:2}]});
 expect(()=>validatePlotSnapshot(p)).not.toThrow();
 expect(renderPlotSvg(p).match(/data-curve=/g)).toHaveLength(1);
 p.design.simulatedCurves!.push(p.design.simulatedCurves![0]);
 expect(()=>validatePlotSnapshot(p)).toThrow('Invalid simulated curve');
 p.design.simulatedCurves=[{key:'__proto__',label:'bad'}];
 expect(()=>validatePlotSnapshot(p)).toThrow('Invalid simulated curve');
});
import { simulatedPlotSnapshot,statisticsBox,exportPlotDesign,plotLayout,renderPlotCsv,plotCsvFilename,clampPlotX,zoomPlotX,automaticTickInterval,xTicks,defaultPlotDesign,fullPlotView,renderPlotSvg,validatePlotSnapshot,legendBox,type PlotSnapshot } from './plot';
const frame={profile:[[10,5,4,1,1],[20,30,29,2,1],[30,8,10,1,-2]],range:[10,30] as [number,number],rwp:2,ticks:{phase:[12,22]}};
const snapshot=():PlotSnapshot=>({frame,design:defaultPlotDesign(),view:fullPlotView(frame)});
describe('scientific plot export',()=>{
  it('zooms horizontally without changing either Y scale and clamps zoom and pan to original limits',()=>{
    const view=fullPlotView(frame);
    const zoom=zoomPlotX(view,frame.range,.5,.5);
    expect(zoom.x).toEqual([15,25]);expect(zoom.y).toEqual(view.y);expect(zoom.difference).toEqual(view.difference);
    for(const anchor of [0,.2,.5,1]){
      const out=zoomPlotX(zoom,frame.range,100,anchor);
      expect(out.x).toEqual(frame.range);expect(out.y).toEqual(view.y);expect(out.difference).toEqual(view.difference);
    }
    expect(clampPlotX([-100,-90],frame.range)).toEqual([10,20]);
    expect(clampPlotX([100,110],frame.range)).toEqual([20,30]);
  });
  it('aligns default ticks to tens and supports intermediate labels and adaptive zoom intervals',()=>{
    expect(xTicks([4,96]).map(t=>t.value)).toEqual([10,20,30,40,50,60,70,80,90]);
    expect(xTicks([10,30],10,1).map(t=>[t.value,t.major])).toEqual([[10,true],[15,false],[20,true],[25,false],[30,true]]);
    expect(automaticTickInterval([10,12])).toBeLessThan(10);
    expect(automaticTickInterval([0,200])).toBeGreaterThan(10);
    expect(xTicks([0,100],.000001)).toEqual([]);
  });
  it('rejects excessive raster sizes and invalid axis/style inputs at the IPC boundary',()=>{
    const p=snapshot();p.design.width=24;p.design.height=18;p.design.dpi=1200;
    expect(()=>validatePlotSnapshot(p)).toThrow(/megapixels/);
    p.design.format='svg';expect(validatePlotSnapshot(p)).toBe(p);
    p.view.x=[20,10];expect(()=>validatePlotSnapshot(p)).toThrow(/limits/);
    p.view.x=[10,30];p.design.curves.observed.color='url(https://example.com)';expect(()=>validatePlotSnapshot(p)).toThrow(/style/);
  });
  it('escapes labels, preserves vector primitives and removes only the selected legend entry',()=>{
    const p=snapshot();p.design.title='<script>alert("x")</script>';p.design.curves.background.legend=false;
    const svg=renderPlotSvg(p);expect(svg).not.toContain('<script>');expect(svg).toContain('&lt;script&gt;');expect(svg).toContain('data-curve="background"');expect(svg).not.toContain('>Background</text>');expect(svg).not.toContain('<image');
    p.design.curves.background.legend=true;expect(renderPlotSvg(p)).toContain('>Background</text>');
  });
  it('keeps the entire legend inside the canvas and supports scatter reflections',()=>{
    const p=snapshot();p.design.legend={x:1,y:1};p.design.curves.reflections.mode='scatter';
    const box=legendBox(p.design);expect(box.x+box.width).toBeLessThan(p.design.width*96);expect(box.y+box.height).toBeLessThan(p.design.height*96);
    expect(renderPlotSvg(p)).toMatch(/data-curve="reflections"[^>]*><circle/);
  });
});

it('exports original values in CSV column order with independent reflection angles',()=>{
 const p=snapshot();p.view.x=[15,20];p.design.curves.observed.visible=false;
 expect(renderPlotCsv(p).split('\r\n')).toEqual(['2theta,Experimental,Calculated,Difference,Background,Bragg Refelctions','10,5,4,1,1,12','20,30,29,1,2,22','30,8,10,-2,1,','']);
 p.frame={...frame,ticks:{phase:[12,22,25,28]}};
 expect(renderPlotCsv(p)).toContain(',,,,,28\r\n');
 for(const [method,label] of [['lebail','LeBail'],['pawley','Pawley'],['rietveld','Rietveld']])expect(plotCsvFilename({...p,chemicalFormula:'Na Cl',refinementMethod:method})).toBe(`NaCl_${label}_Result.csv`);
 expect(plotCsvFilename({...p,chemicalFormula:'A/B:C',refinementMethod:'pawley'})).toBe('A_B_C_Pawley_Result.csv');
 p.design={...p.design,format:'csv',width:24,height:18,dpi:1200};expect(()=>validatePlotSnapshot(p)).not.toThrow();
});

it('toggles Y numbers and encloses all panels without changing data',()=>{
 const p=snapshot();expect(p.design.yLabel).toBe('Intensity (arb. units)');
 expect(renderPlotSvg(p)).toContain('data-y-number="intensity"');
 p.design.showYNumbers=false;p.design.enclosePlot=true;
 const svg=renderPlotSvg(p);expect(svg).not.toContain('data-y-number');expect(svg).toContain('data-plot-border="true"');expect(svg).toContain('Intensity (arb. units)');expect(svg).toContain('data-curve="difference"');
 p.design.showYNumbers=true;p.design.enclosePlot=false;
 expect(renderPlotSvg(p)).toContain('data-y-number="difference"');expect(renderPlotSvg(p)).not.toContain('data-plot-border');
});

it('renders independent typography and unlabelled minor ticks',()=>{
 const p=snapshot();p.design={...p.design,axisFont:'Cambria',axisFontSize:20,tickFont:'Calibri',tickFontSize:10,legendFont:'Verdana',legendFontSize:16,xMinorTicks:2,yMinorTicks:1};
 const svg=renderPlotSvg(p);
 expect(svg).toContain('data-axis-font="true" font-family="Cambria" font-size="20"');
 expect(svg).toContain('data-tick-font="true" font-family="Calibri" font-size="10"');
 expect(svg).toContain('data-legend="true" font-family="Verdana" font-size="16"');
 expect((svg.match(/data-minor-tick="x"/g)||[]).length).toBe(4);
 expect((svg.match(/data-minor-tick="y"/g)||[]).length).toBe(6);
 expect(()=>validatePlotSnapshot(p)).not.toThrow();
 p.design.xMinorTicks=1.5;expect(()=>validatePlotSnapshot(p)).toThrow(/minor ticks/);
});

it('compacts the left margin and removes all Y ticks when numbers are hidden',()=>{
 const p=snapshot();p.design.yMinorTicks=2;
 const original=plotLayout(p.design).left;
 p.design.showYNumbers=false;
 expect(plotLayout(p.design).left).toBeLessThan(original);
 const svg=renderPlotSvg(p);
 expect(svg).not.toContain('data-y-number');expect(svg).not.toContain('data-minor-tick="y"');
 const left=plotLayout(p.design).left;
 expect(svg).not.toContain(`x1="${left-4}"`);
 expect(svg).toContain('Intensity (arb. units)');expect(svg).toContain('Difference');
 p.design.showYNumbers=true;
 expect(plotLayout(p.design).left).toBe(original);
 expect(renderPlotSvg(p)).toContain('data-minor-tick="y"');expect(renderPlotSvg(p)).toContain('data-y-number');
});

it('halves export residual height and reallocates space without resizing the figure',()=>{
 for(const height of [3,4.8,10,18]){
  const design={...defaultPlotDesign(),height};const before=plotLayout(design),after=plotLayout({...design,compactDifference:true});
  expect(after.diffBottom-after.diffTop).toBeCloseTo((before.diffBottom-before.diffTop)/2);
  expect(after.width).toBe(before.width);expect(after.height).toBe(before.height);
  expect(after.bottom-before.bottom).toBeCloseTo(after.diffTop-before.diffTop);
  expect(after.diffTop-after.ticks).toBeCloseTo(before.diffTop-before.ticks);
 }
});

it('applies screenshot export defaults and renders a separate statistics group',()=>{
 const p=snapshot();p.design=exportPlotDesign(p.design);p.frame={...frame,rp:9.3,rexp:1.6,gof:1.25};
 expect(p.design).toMatchObject({width:5,height:5,dpi:600,axisFontSize:16,tickFontSize:14,legendFontSize:14,showYNumbers:false,enclosePlot:true,xMinorTicks:1});
 expect(p.design.curves.background.visible).toBe(false);
 p.design.showStatistics=true;p.design.statisticsFont='Cambria';p.design.statisticsFontSize=18;
 const svg=renderPlotSvg(p);expect(svg).toContain('data-statistics="true"');expect(svg).toContain('GoF = 1.3</text>');expect(svg).toContain('R<tspan baseline-shift="sub" font-size="75%">wp</tspan> = 2.0%</text>');expect(svg).toContain('R<tspan baseline-shift="sub" font-size="75%">p</tspan> = 9.3%</text>');expect(svg).toContain('R<tspan baseline-shift="sub" font-size="75%">exp</tspan> = 1.6%</text>');
 expect(p.frame.gof).toBe(1.25);
 p.frame={...frame,rwp:null,rp:null,rexp:Infinity,gof:NaN};
 const unavailable=renderPlotSvg(p);
 for(const factor of ['wp','p','exp'])expect(unavailable).toContain(`>${factor}</tspan> = —</text>`);
 expect(unavailable).toContain('GoF = —</text>');
});

it('uses transparent draggable groups and omits the export residual axis title',()=>{
 const p=snapshot();p.design=exportPlotDesign(p.design);p.design.showStatistics=true;
 expect(p.design.statisticsFontSize).toBe(12);
 const svg=renderPlotSvg(p);
 expect(svg).not.toContain('fill-opacity="0.9"');
 expect((svg.match(/fill="none" pointer-events="all"/g)||[]).length).toBe(2);
 expect(svg).not.toContain(`rotate(-90 19 ${(plotLayout(p.design).diffTop+plotLayout(p.design).diffBottom)/2})`);
 expect(svg).toContain('>Difference</text>');
});

it('shows statistics below the legend by default and permits a custom position',()=>{
 const design=exportPlotDesign(defaultPlotDesign()),legend=legendBox(design),stats=statisticsBox(design);
 expect(design.showStatistics).toBe(true);expect(stats.x+5).toBeCloseTo(legend.x+34);expect(stats.y).toBeCloseTo(legend.y+legend.height+6);
 expect(statisticsBox({...design,statisticsPosition:{x:0,y:0}}).y).toBe(0);
});

it('exports simulated and experimental profiles on their original separate sampling grids',()=>{
 const p=simulatedPlotSnapshot([{twoTheta:5,intensity:0},{twoTheta:20,intensity:100},{twoTheta:80,intensity:0}],[{twoTheta:4,intensity:2},{twoTheta:19.9,intensity:77},{twoTheta:81,intensity:5}],'NaCl');
 expect(p.design.showYNumbers).toBe(false);
 expect(p.design.yLabel).toBe('Normalized Intensity');
 expect(p.design.enclosePlot).toBe(true);
 expect(renderPlotSvg(p)).toContain('data-plot-border="true"');
 expect(exportPlotDesign({...p.design,yLabel:'Source intensity label'}).yLabel).toBe('Source intensity label');
 expect(renderPlotSvg(p)).not.toContain('data-y-number=');
 expect(plotLayout(p.design).left).toBeLessThan(plotLayout({...p.design,showYNumbers:true}).left);
 expect(p.frame.experimentalProfile?.[1]).toEqual([19.9,77]);expect(p.view.y).toEqual([0,100]);
 const svg=renderPlotSvg(p);expect(svg).toContain('>Simulated</text>');expect(svg).toContain('>Experimental</text>');expect(svg).toContain('#0000ff');expect(svg).toContain('#dc2626');expect(svg).not.toContain('data-curve="difference"');expect(svg).not.toContain('data-statistics');expect(svg).not.toContain('data-y-number="difference"');
 expect(plotLayout(p.design).bottom).toBe(plotLayout(p.design).diffBottom);
 expect(renderPlotCsv(p)).toContain('5,0,19.9,77');expect(()=>validatePlotSnapshot(p)).not.toThrow();
 const solo=simulatedPlotSnapshot([{twoTheta:5,intensity:0},{twoTheta:80,intensity:100}],undefined,'NaCl');expect(renderPlotSvg(solo)).not.toContain('data-curve="observed"');
});

it('custom curve labels appear escaped in legends and in multi-pattern CSV exports',()=>{
 const p=simulatedPatternsSnapshot([{label:'Original',color:'#16803c',profile:[{twoTheta:5,intensity:1},{twoTheta:80,intensity:2}]}]);
 p.design.curves.sim0.label='Phase <A> & "sample"';
 expect(()=>validatePlotSnapshot(p)).not.toThrow();
 expect(renderPlotSvg(p)).toContain('Phase &lt;A&gt; &amp; &quot;sample&quot;');
 expect(renderPlotCsv(p)).toContain('"Phase <A> & ""sample"" intensity"');
 p.design.curves.sim0.label='x'.repeat(501);
 expect(()=>validatePlotSnapshot(p)).toThrow('Invalid curve style');
});

it('shows an optional gray title only in preview until a title is entered',()=>{
 const p=simulatedPatternsSnapshot([{label:'Sample',color:'#16803c',profile:[{twoTheta:5,intensity:1},{twoTheta:80,intensity:2}]}]);
 expect(renderPlotSvg(p,true)).toContain('data-plot-label="title" fill="#9ca3af"');
 expect(renderPlotSvg(p)).not.toContain('data-plot-label="title"');
 p.design.title='My title';
 expect(renderPlotSvg(p)).toContain('My title');
 expect(renderPlotSvg(p,true)).not.toContain('data-plot-label="title" fill="#9ca3af"');
});

it('links automatic titles to the experimental label and preserves independent titles',()=>{
 const points=[{twoTheta:5,intensity:1},{twoTheta:80,intensity:2}];
 const p=simulatedPatternsSnapshot([],{name:'scan.xrdml',points});
 p.design=syncPlotTitle(p.design);
 expect(p.design.title).toBe('PXRD Pattern of scan');
 p.design.curves.observed.label='Fe2O3';p.design.curves.observed.labelScripts=[{start:2,end:3,script:'sub'}];
 p.design=syncPlotTitle(p.design);
 expect(p.design.title).toBe('PXRD Pattern of Fe2O3');
 expect(renderPlotSvg(p)).toContain('baseline-shift="sub" font-size="75%">2</tspan>');
 p.design.title='My custom title';p.design.titleAutomatic=false;p.design.titleScripts=[];
 p.design.curves.observed.label='Renamed again';
 expect(syncPlotTitle(p.design).title).toBe('My custom title');
});

it('uses the selected refinement type in automatic titles and PXRD otherwise',()=>{
 const points=[{twoTheta:5,intensity:1},{twoTheta:80,intensity:2}];
 const p=simulatedPatternsSnapshot([],{name:'scan.xrdml',points});
 for(const [method,name] of [['lebail','Le Bail Fit'],['pawley','Pawley Fit'],['rietveld','Rietveld Refinement'],['Simulated','PXRD Pattern'],['','PXRD Pattern']]){
   expect(syncPlotTitle(p.design,method).title).toBe(`${name} of scan`);
 }
 const custom={...p.design,title:'My title',titleAutomatic:false};
 expect(syncPlotTitle(custom,'rietveld').title).toBe('My title');
});


it('insets default legend from the axes border and left-aligns all labels',()=>{
 const p=snapshot();p.design=exportPlotDesign(p.design);p.design.experimentalFileName='DPL_01_017_SbS_23_01.xrdml';p.design=syncPlotTitle(p.design,'pawley');
 const l=plotLayout(p.design),box=legendBox(p.design);
 expect(p.design.title).toBe('Pawley Fit of DPL_01_017_SbS_23_01');
 expect(box.y).toBeGreaterThanOrEqual(l.top+6);
 expect(box.x+box.width).toBeLessThanOrEqual(l.right-6);
 const svg=renderPlotSvg(p);
 const labels=[...svg.matchAll(/<text x="34"[^>]*text-anchor="start"[^>]*data-curve-label=/g)];
 expect(labels).toHaveLength(box.keys.length);
});


it('labels exported Bragg reflections with subscripted phase formulas and preserves custom labels',()=>{
 const p=snapshot();
 p.design=exportPlotDesign(p.design,['Sb2 S3']);
 expect(p.design.curves.reflections.label).toBe('Sb₂S₃');
 expect(renderPlotSvg(p)).toContain('>Sb₂S₃</text>');
 expect(renderPlotSvg(p)).not.toContain('>Reflections</text>');
 expect(exportPlotDesign(defaultPlotDesign(),['Fe2O3','SiO2']).curves.reflections.label).toBe('Fe₂O₃ / SiO₂');
 p.design.curves.reflections.label='Custom phase';
 expect(exportPlotDesign(p.design,['Sb2S3']).curves.reflections.label).toBe('Custom phase');
});


it('exports separate colored reflection rows with inherited-font subscripts',async()=>{
 const {phaseReflectionDesign,plotCurveKeys}=await import('./plot');
 const p=snapshot();p.frame={...p.frame,ticks:{'O₂Se₁Sm₂':[12,22],'Ga₁O₁Se₅Sm₃':[15,25]}};
 p.design=phaseReflectionDesign(exportPlotDesign(p.design),Object.keys(p.frame.ticks),{'O₂Se₁Sm₂':'#1769aa','Ga₁O₁Se₅Sm₃':'#d62728'});
 expect(()=>validatePlotSnapshot(p)).not.toThrow();
 expect(plotCurveKeys(p.design)).toContain('reflection1');
 expect(plotCurveKeys(p.design)).not.toContain('reflections');
 const svg=renderPlotSvg(p);
 for(const [key,color] of [['reflection0','#1769aa'],['reflection1','#d62728']]){
   const row=svg.match(new RegExp('<g data-curve="'+key+'"[^>]*>(.*?)</g>'))![1];
   expect(row.match(/<line /g)).toHaveLength(2);expect(row).toContain('stroke="'+color+'"');
   expect(svg).toContain('fill="'+color+'" data-curve-label="'+key+'"');
 }
 const ys=['reflection0','reflection1'].map(key=>svg.match(new RegExp('<g data-curve="'+key+'"[^>]*><line[^>]*y1="([^"]+)"'))![1]);
 expect(ys[0]).not.toBe(ys[1]);
 expect(svg).toContain('<tspan baseline-shift="-18%" font-size="70%">2</tspan>');
 expect(svg).toContain('fill="#ff7f0e" data-curve-label="calculated"');
 expect(svg).toContain('fill="#737373" data-curve-label="difference"');
 const layout=plotLayout(p.design);
 expect(Number(ys[0])-layout.bottom).toBeCloseTo(8);
 expect(Number(ys[1])-Number(ys[0])-9).toBeCloseTo(3);
 expect(layout.diffTop-Number(ys[1])-9).toBeCloseTo(8);
 expect(svg).not.toContain('₂');
});


it('names saved plots after the current title for every format',async()=>{
 const {plotExportFilename}=await import('./plot');const p=snapshot();
 p.design.title='Rietveld Refinement of sample';
 for(const format of ['png','jpg','tiff','svg','pdf','csv'] as const){p.design.format=format;expect(plotExportFilename(p)).toBe(`Rietveld Refinement of sample.${format}`);}
 p.design.format='png';p.design.title='Custom: sample/one?';expect(plotExportFilename(p)).toBe('Custom_ sample_one_.png');
 p.design.title=' ';expect(plotExportFilename(p)).toBe('PXRD Pattern.png');
 p.design.title='CON';expect(plotExportFilename(p)).toBe('_CON.png');
});
