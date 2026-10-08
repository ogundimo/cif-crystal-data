export interface LabelScript { start:number; end:number; script?:'sub'|'super'; bold?:boolean; italic?:boolean; }
export type LabelFormat='sub'|'super'|'bold'|'italic'|'regular';

export function setLabelFormat(text:string,ranges:LabelScript[],start:number,end:number,format:LabelFormat):LabelScript[] {
  if(start===end)return ranges;
  const styles=Array.from({length:text.length},(_,i)=>{const r=ranges.find(r=>i>=r.start&&i<r.end);return {script:r?.script,bold:r?.bold||undefined,italic:r?.italic||undefined};});
  const property=format==='sub'||format==='super'?'script':format==='bold'?'bold':'italic';
  const target=property==='script'?format:true;
  const remove=styles.slice(start,end).every(style=>style[property]===target);
  for(let i=start;i<end;i++){
    if(format==='regular'){styles[i].bold=undefined;styles[i].italic=undefined;}
    else if(property==='script')styles[i].script=remove?undefined:format as 'sub'|'super';
    else styles[i][property]=remove?undefined:true;
  }
  const result:LabelScript[]=[];
  styles.forEach((style,i)=>{if(!style.script&&!style.bold&&!style.italic)return;const last=result.at(-1);if(last&&last.end===i&&last.script===style.script&&last.bold===style.bold&&last.italic===style.italic)last.end++;else result.push({start:i,end:i+1,...style});});
  return result;
}
export function setLabelScript(text:string,ranges:LabelScript[],start:number,end:number,script:'sub'|'super'):LabelScript[] {return setLabelFormat(text,ranges,start,end,script);}

export function validLabelFormatting(ranges:unknown,length:number):boolean {
  if(ranges===undefined)return true;
  return Array.isArray(ranges)&&ranges.length<=500&&ranges.every((r,i)=>r&&Number.isInteger(r.start)&&Number.isInteger(r.end)&&r.start>=0&&r.start<r.end&&r.end<=length&&(r.script===undefined||['sub','super'].includes(r.script))&&(r.bold===undefined||typeof r.bold==='boolean')&&(r.italic===undefined||typeof r.italic==='boolean')&&(i===0||r.start>=ranges[i-1].end));
}

/** Preserve unaffected formatting when text is inserted, replaced, or deleted. */
export function editLabelScripts(before:string,after:string,ranges:LabelScript[]):LabelScript[] {
  let start=0;while(start<before.length&&start<after.length&&before[start]===after[start])start++;
  let tail=0;while(tail<before.length-start&&tail<after.length-start&&before[before.length-1-tail]===after[after.length-1-tail])tail++;
  const oldEnd=before.length-tail,delta=after.length-before.length;
  return ranges.flatMap(r=>{
    const parts:LabelScript[]=[];
    if(r.start<start)parts.push({...r,end:Math.min(r.end,start)});
    if(r.end>oldEnd)parts.push({...r,start:Math.max(r.start,oldEnd)+delta,end:r.end+delta});
    return parts;
  });
}

export function labelSegments(text:string,ranges:LabelScript[]=[]) {
  const parts:{text:string;script?:LabelScript['script'];bold?:boolean;italic?:boolean}[]=[];let offset=0;
  for(const range of ranges){if(range.start>offset)parts.push({text:text.slice(offset,range.start)});parts.push({text:text.slice(range.start,range.end),script:range.script,bold:range.bold,italic:range.italic});offset=range.end;}
  if(offset<text.length)parts.push({text:text.slice(offset)});
  return parts;
}

export function renderLabelText(text:string,ranges:LabelScript[]|undefined,escape:(text:string)=>string,compactSubscripts=false):string {
 return labelSegments(text,ranges).map(part=>{
   const attrs=(part.script?` baseline-shift="${compactSubscripts&&part.script==='sub'?'-18%':part.script}" font-size="${compactSubscripts?'70%':'75%'}"`:'')+(part.bold?' font-weight="bold"':'')+(part.italic?' font-style="italic"':'');
   return attrs?`<tspan${attrs}>${escape(part.text)}</tspan>`:escape(part.text);
 }).join('');
}
