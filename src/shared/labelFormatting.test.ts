import { expect,it } from 'vitest';
import { editLabelScripts,setLabelScript,setLabelFormat } from './labelFormatting';
import { simulatedPatternsSnapshot,renderPlotSvg,validatePlotSnapshot } from './plot';

it('formats selected spans, toggles them off, and preserves formatting across edits',()=>{
 const sub=setLabelScript('Fe2 O3',[],2,3,'sub');
 expect(sub).toEqual([{start:2,end:3,script:'sub'}]);
 expect(setLabelScript('Fe2 O3',sub,2,3,'sub')).toEqual([]);
 expect(editLabelScripts('Fe2 O3','XFe2 O3',sub)).toEqual([{start:3,end:4,script:'sub'}]);
 expect(editLabelScripts('Fe2 O3','Fe O3',sub)).toEqual([]);
});

it('exports escaped formatted labels and rejects invalid ranges',()=>{
 const p=simulatedPatternsSnapshot([{label:'Fe2+',color:'#16803c',profile:[{twoTheta:5,intensity:1},{twoTheta:80,intensity:2}]}]);
 p.design.curves.sim0.labelScripts=[{start:2,end:3,script:'sub'},{start:3,end:4,script:'super'}];
 expect(()=>validatePlotSnapshot(p)).not.toThrow();
 expect(renderPlotSvg(p)).toContain('baseline-shift="sub" font-size="75%">2</tspan>');
 expect(renderPlotSvg(p)).toContain('baseline-shift="super" font-size="75%">+</tspan>');
 p.design.curves.sim0.labelScripts[1].end=9;
 expect(()=>validatePlotSnapshot(p)).toThrow('Invalid curve label formatting');
});

it('combines emphasis with scripts and regular clears only emphasis',()=>{
 let ranges=setLabelScript('Fe2',[],2,3,'sub');
 ranges=setLabelFormat('Fe2',ranges,2,3,'bold');
 ranges=setLabelFormat('Fe2',ranges,2,3,'italic');
 expect(ranges[0]).toMatchObject({start:2,end:3,script:'sub',bold:true,italic:true});
 ranges=setLabelFormat('Fe2',ranges,2,3,'regular');
 expect(ranges[0].script).toBe('sub');expect(ranges[0].bold).toBeUndefined();expect(ranges[0].italic).toBeUndefined();
});
