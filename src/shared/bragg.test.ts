import {describe,it,expect} from 'vitest';
import {BRAGG_COLOR,BRAGG_STRIP_HEIGHT,BRAGG_PROFILE_GAP,HKL_LABEL_MIN_GAP,braggStripLayout,selectBraggLabels,type BraggStripSnapshot} from './bragg';
import {defaultPlotDesign,plotLayout,simulatedPatternsSnapshot,renderPlotSvg,renderPlotCsv,validatePlotSnapshot,legendBox} from './plot';
const bounds={left:40,right:800,labelY:327};
const source=[{twoTheta:20,text:'(100)',intensity:100},{twoTheta:20.1,text:'(110)',intensity:40},{twoTheta:40,text:'(200)',intensity:50},{twoTheta:60,text:'(300)',intensity:9}];
const bragg:BraggStripSnapshot={phase:'K2S',color:BRAGG_COLOR,reflections:source.map((s,i)=>({hkl:`${i+1} 0 0`,twoTheta:s.twoTheta,intensity:s.intensity,d:4/(i+1)})),labels:source.filter(p=>p.intensity>=10&&p.twoTheta!==20.1)};
const make=()=>{const s=simulatedPatternsSnapshot([{label:'K2S',color:'#0000ff',profile:[{twoTheta:5,intensity:0},{twoTheta:80,intensity:100}]}]);s.design.bragg=structuredClone(bragg);return s;};
describe('Bragg marker strip',()=>{
 it('reserves a compact fixed-height strip below the profile and above axis labels',()=>{
  const strip=braggStripLayout(340);expect(strip.bottom-strip.top).toBe(BRAGG_STRIP_HEIGHT);expect(strip.top-strip.profileBottom).toBe(BRAGG_PROFILE_GAP);
  expect(strip.tickBottom-strip.tickTop).toBe(9);expect(strip.labelY).toBeGreaterThan(strip.tickBottom);expect(strip.labelY).toBeLessThan(strip.bottom);
 });
 it('prioritizes stronger reflections regardless of input order',()=>{
  const selected=selectBraggLabels(source,[5,80],bounds);expect(selected.map(p=>p.text)).toEqual(['(100)','(200)']);
  expect(selectBraggLabels([...source].reverse(),[5,80],bounds)).toEqual(selected);
 });
 it('uses horizontal screen-space intervals and a minimum gap to hide crowded labels',()=>{
  const list=Array.from({length:1000},(_,i)=>({twoTheta:5+i*.075,text:`(${i} 0 0)`,intensity:(i%100)+1}));
  const labels=selectBraggLabels(list,[5,80],bounds);expect(labels.length).toBeLessThan(25);
  for(let i=1;i<labels.length;i++)expect(labels[i].x-labels[i-1].x).toBeGreaterThanOrEqual((labels[i].width+labels[i-1].width)/2+HKL_LABEL_MIN_GAP);
  labels.forEach(l=>{expect(l.y).toBe(bounds.labelY);expect(l.x-l.width/2).toBeGreaterThan(bounds.left);expect(l.x+l.width/2).toBeLessThan(bounds.right);});
 });
 it('filters to visible angles and uses exactly the same X transform as the profile',()=>{
  const labels=selectBraggLabels(source,[19,41],bounds);expect(labels.map(l=>l.twoTheta)).toEqual([20,40]);
  expect(labels[0].x).toBeCloseTo(40+(20-19)/22*760);
  expect(selectBraggLabels(source,[39,61],bounds).map(l=>l.text)).toEqual(['(200)']);
 });
 it('keeps every distinct tick and HKL even when several positions overlap',()=>{
  const s=make();s.design.bragg!.reflections.push({...s.design.bragg!.reflections[0],hkl:'0 1 0'});
  const svg=renderPlotSvg(s);expect(svg.match(/data-role="pxrd-bragg-tick"/g)).toHaveLength(5);expect(svg).toContain('data-hkl="0 1 0"');
 });
 it('exports correctly aligned ticks of constant height independent of intensity',()=>{
  const s=make(),l=plotLayout(s.design),strip=braggStripLayout(l.diffBottom),svg=renderPlotSvg(s);
  for(const r of bragg.reflections){const x=Number((l.left+(r.twoTheta-5)/75*(l.right-l.left)).toFixed(3));expect(svg).toContain(`x1="${x}" y1="${strip.tickTop}" x2="${x}" y2="${strip.tickBottom}"`);}
  expect(svg.match(/data-role="pxrd-bragg-tick"/g)).toHaveLength(4);
 });
 it('retains the selected visible HKL labels in export, below the profile with no rotations or long strings',()=>{
  const s=make(),svg=renderPlotSvg(s),l=plotLayout(s.design),strip=braggStripLayout(l.diffBottom);
  expect(svg.match(/data-role="pxrd-hkl-label"/g)).toHaveLength(2);expect(svg).toContain('(100)');expect(svg).toContain('(200)');
  const labels=svg.match(/<text[^>]*data-role="pxrd-hkl-label"[^>]*>[^<]*<\/text>/g)!;
  labels.forEach(text=>{expect(text).toContain(`y="${strip.labelY}"`);expect(text).not.toContain('rotate');});
  expect(l.bottom).toBeLessThan(strip.tickTop);
 });
 it('keeps all ticks when HKL is switched off in the source snapshot',()=>{
  const s=make();s.design.bragg!.labels=[];const svg=renderPlotSvg(s);
  expect(svg.match(/data-role="pxrd-bragg-tick"/g)).toHaveLength(4);expect(svg).not.toContain('data-role="pxrd-hkl-label"');
 });
 it('keeps resized export labels non-overlapping and never adds labels absent on screen',()=>{
  const s=make();s.design.width=4;s.design.bragg!.labels=source.map(p=>({...p}));
  const l=plotLayout(s.design),selected=selectBraggLabels(source,s.view.x,{left:l.left,right:l.right,labelY:braggStripLayout(l.diffBottom).labelY},0);
  expect(renderPlotSvg(s).match(/data-role="pxrd-hkl-label"/g)).toHaveLength(selected.length);
 });
 it('validates metadata and escapes HKLs for all SVG-based export formats',()=>{
  const s=make();expect(()=>validatePlotSnapshot(s)).not.toThrow();
  for(const format of ['svg','pdf','png','jpg','tiff'] as const){s.design.format=format;expect(renderPlotSvg(validatePlotSnapshot(s))).toContain('data-role="pxrd-bragg-strip"');}
  s.design.bragg!.reflections[0].hkl='<unsafe>';expect(renderPlotSvg(s)).toContain('&lt;unsafe&gt;');
  s.design.bragg!.reflections[0].twoTheta=NaN;expect(()=>validatePlotSnapshot(s)).toThrow('Invalid Bragg strip');
 });
 it('keeps the legend out of the marker row and preserves CSV profile-data behavior',()=>{
  const s=make();s.design.legend.y=1;const box=legendBox(s.design),l=plotLayout(s.design);expect(box.y+box.height).toBeLessThan(l.bottom);
  const csv=renderPlotCsv(s);delete s.design.bragg;expect(renderPlotCsv(s)).toBe(csv);
 });
 it('does not change ordinary simulated exports or refinement layouts',()=>{
  const s=make();delete s.design.bragg;expect(plotLayout(s.design).bottom).toBe(s.design.height*96-50);expect(renderPlotSvg(s)).not.toContain('pxrd-bragg-strip');
  const refinement=defaultPlotDesign(),before=plotLayout(refinement);expect(before).toEqual(plotLayout({...refinement}));
 });
});
