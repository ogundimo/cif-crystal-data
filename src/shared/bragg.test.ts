import {describe,it,expect} from 'vitest';
import {BRAGG_COLOR,BRAGG_STRIP_HEIGHT,braggStripLayout,selectedHklLabel,visibleHklLabels,type BraggStripSnapshot} from './bragg';
import {simulatedPatternsSnapshot,renderPlotSvg,renderPlotCsv,validatePlotSnapshot,plotLayout} from './plot';
const make=()=>{const s=simulatedPatternsSnapshot([{label:'K2S',color:'#0000ff',profile:[{twoTheta:5,intensity:0},{twoTheta:80,intensity:100}]}]);const bragg:BraggStripSnapshot={phase:'K2S',color:BRAGG_COLOR,reflections:[{hkl:'1 0 0',twoTheta:20,d:4,intensity:.01},{hkl:'0 1 0',twoTheta:20,d:4,intensity:100}]};s.design.bragg=bragg;return s;};
describe('selected-phase Bragg export',()=>{
 it('reserves a compact strip',()=>{const l=braggStripLayout(340);expect(l.bottom-l.top).toBe(BRAGG_STRIP_HEIGHT);expect(l.tickBottom-l.tickTop).toBe(9);});
 it('retains all overlapping weak and strong ticks without automatic annotations',()=>{const svg=renderPlotSvg(make());expect(svg.match(/data-role="pxrd-bragg-tick"/g)).toHaveLength(2);expect(svg).not.toContain('data-role="pxrd-hkl-label"');});
 it('retains exactly one selected label and all original curves/ticks in SVG, PNG and PDF source',()=>{for(const format of ['svg','png','pdf'] as const){const s=make();s.design.format=format;s.design.bragg!.selection={...s.design.bragg!.reflections[0],peakTwoTheta:20,peakIntensity:100,yOffset:0};const svg=renderPlotSvg(validatePlotSnapshot(s));expect(svg.match(/data-role="pxrd-hkl-label"/g)).toHaveLength(1);expect(svg).toContain('(1 0 0)');expect(svg.match(/data-role="pxrd-bragg-tick"/g)).toHaveLength(2);expect(svg).toContain('data-role="pxrd-hkl-selection"');}});
 it('exports requested family labels with stronger reflections winning screen collisions',()=>{const s=make();s.design.bragg!.labelHkls=['1 0 0','0 1 0'];const svg=renderPlotSvg(validatePlotSnapshot(s));expect(svg.match(/data-role="pxrd-hkl-family-label"/g)).toHaveLength(1);expect(svg).toContain('(0 1 0)');expect(svg).not.toContain('>\(1 0 0\)<');});
 it('hides an out-of-view selection without modifying profile CSV',()=>{const s=make(),csv=renderPlotCsv(s);s.design.bragg!.selection={...s.design.bragg!.reflections[0],peakTwoTheta:20,peakIntensity:100,yOffset:0};s.view.x=[30,80];expect(renderPlotSvg(s)).not.toContain('data-role="pxrd-hkl-label"');expect(renderPlotCsv(s)).toBe(csv);});
 it('keeps a selected annotation in narrow plot bounds',()=>{expect(selectedHklLabel('-10 2 3',0,34,220).x).toBeGreaterThan(34);expect(selectedHklLabel('1 0 0',1000,34,220).x).toBeLessThan(220);});
 it('rejects highlights not present in selected-phase metadata',()=>{const s=make();s.design.bragg!.selection={...s.design.bragg!.reflections[0],hkl:'9 0 0',peakTwoTheta:20,peakIntensity:1,yOffset:0};expect(()=>validatePlotSnapshot(s)).toThrow('Invalid Bragg strip');});
 it('selects family labels deterministically without overlaps',()=>{const refs=[{hkl:'1 0 0',twoTheta:20,d:4,intensity:10},{hkl:'2 0 0',twoTheta:21,d:2,intensity:100},{hkl:'3 0 0',twoTheta:40,d:1,intensity:20}],x=(a:number)=>a*4;const labels=visibleHklLabels(refs,refs.map(r=>r.hkl),x,0,200,10);expect(labels.map(l=>l.reflection.hkl)).toEqual(['2 0 0','3 0 0']);});
 it('reserves label space for the dominant individual selection',()=>{const s=make();s.design.bragg!.labelHkls=['1 0 0','0 1 0'];s.design.bragg!.selection={...s.design.bragg!.reflections[0],peakTwoTheta:20,peakIntensity:100,yOffset:0};const svg=renderPlotSvg(s);expect(svg.match(/data-role="pxrd-hkl-family-label"/g)).toBeNull();expect(svg.match(/data-role="pxrd-hkl-label"/g)).toHaveLength(1);});
});

describe('multiphase Bragg export',()=>{
 const sample=()=>{
  const profile=[{twoTheta:5,intensity:0},{twoTheta:80,intensity:100}];
  const snapshot=simulatedPatternsSnapshot([
   {label:'B2Eu6S14Si2',color:'#0000ff',profile},
   {label:'B2EuS4',color:'#16803c',profile}
  ],{name:'experiment',color:'#dc2626',points:profile});
  snapshot.design.braggPhases=[
   {curveKey:'sim0',phase:'B2Eu6S14Si2',color:'#0000ff',reflections:[{hkl:'1 0 0',twoTheta:20,d:4,intensity:100}]},
   {curveKey:'sim1',phase:'B2EuS4',color:'#16803c',reflections:[{hkl:'2 0 0',twoTheta:20,d:4,intensity:80}]}
  ];
  return snapshot;
 };
 it('draws coincident angles on separately labeled rows in original phase colors',()=>{
  const s=sample(),svg=renderPlotSvg(validatePlotSnapshot(s));
  const ticks=[...svg.matchAll(/data-role="pxrd-bragg-tick".*?<line x1="([^"]+)" y1="([^"]+)".*?stroke="([^"]+)"/g)];
  expect(ticks.map(t=>t[3])).toEqual(['#0000ff','#16803c']);
  expect(ticks[0][1]).toBe(ticks[1][1]);
  expect(ticks[0][2]).not.toBe(ticks[1][2]);
  expect(svg).toContain('B₂Eu₆S₁₄Si₂');
  expect(svg).toContain('B₂EuS₄');
  expect(svg).toContain('stroke="#dc2626"');
 });
 it('drops the hidden curve’s row while preserving plot dimensions and CSV profiles',()=>{
  const s=sample(),before=plotLayout(s.design),csv=renderPlotCsv(s);
  const bare={...s.design,braggPhases:undefined};
  expect(renderPlotCsv({...s,design:bare})).toBe(csv);
  s.design.curves.sim0.visible=false;
  const svg=renderPlotSvg(validatePlotSnapshot(s)),after=plotLayout(s.design);
  expect(svg).not.toContain('data-bragg-curve="sim0"');
  expect(svg).toContain('data-bragg-curve="sim1"');
  expect(after).toMatchObject({width:before.width,height:before.height,diffBottom:before.diffBottom});
  expect(after.bottom).toBeGreaterThan(before.bottom);
 });
 it('rejects missing or duplicate phase curve keys',()=>{
  const s=sample();
  s.design.braggPhases![1].curveKey='sim4';
  expect(()=>validatePlotSnapshot(s)).toThrow('Invalid Bragg phase curve');
  s.design.braggPhases![1].curveKey='sim0';
  expect(()=>validatePlotSnapshot(s)).toThrow('Invalid Bragg phase curve');
 });
});
