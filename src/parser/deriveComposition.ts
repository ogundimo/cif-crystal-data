import type { ElementCount, ParsedAtomSite, ParsedSymmetryOperation } from './cifParser';
import { ELEMENT_SYMBOLS } from '../shared/periodicTableData';
type Vector=[number,number,number];
interface Operation { rows:Vector[]; shift:Vector }
const wrap=(n:number)=>((n%1)+1)%1;
const key=(op:Operation)=>[...op.rows.flat(),...op.shift.map(n=>Math.round(wrap(n)*1e8)%1e8)].join(',');
/** Same linear fractional-coordinate operations used by calculated PXRD; reject unsupported syntax. */
function operation(text:string):Operation|null {
 const parts=text.toLowerCase().replace(/\s/g,'').split(',');
 if(parts.length!==3)return null;
 const rows:Vector[]=[],shift:Vector=[0,0,0];
 for(let i=0;i<3;i++){
  const terms=parts[i].match(/[+-]?[^+-]+/g);if(!terms||terms.join('')!==parts[i])return null;
  const row:Vector=[0,0,0];
  for(const term of terms){
   const variable=term.match(/^([+-]?\d*)([xyz])$/);
   if(variable){const coefficient=variable[1]===''?1:variable[1]==='-'?-1:variable[1]==='+'?1:Number(variable[1]);row['xyz'.indexOf(variable[2])]+=coefficient;}
   else if(/^[+-]?\d+(?:\.\d+)?(?:\/\d+)?$/.test(term)){
    const [n,d]=term.split('/').map(Number);const amount=n/(d??1);if(!Number.isFinite(amount))return null;shift[i]+=amount;
   }else return null;
  }
  rows.push(row);
 }
 const [a,b,c]=rows,det=a[0]*(b[1]*c[2]-b[2]*c[1])-a[1]*(b[0]*c[2]-b[2]*c[0])+a[2]*(b[0]*c[1]-b[1]*c[0]);
 return Math.abs(det)===1?{rows,shift}:null;
}
function symmetryGroup(source:ParsedSymmetryOperation[],number:number):Operation[]|null {
 const parsed=source.map(op=>operation(op.operationXyz));
 if(parsed.some(op=>!op))return null;
 const identity:Operation={rows:[[1,0,0],[0,1,0],[0,0,1]],shift:[0,0,0]};
 if(!source.length)return number===1?[identity]:null;
 const unique=new Map(parsed.map(op=>[key(op!),op!])),ops=[...unique.values()];
 if(!unique.has(key(identity))||ops.length>192||(number!==1&&ops.length<2)||(number===1&&ops.length!==1))return null;
 // A partial list of generators is not a complete CIF symmetry loop. Require group closure.
 for(const a of ops)for(const b of ops){
  const rows=a.rows.map(row=>[0,1,2].map(j=>row.reduce((sum,value,k)=>sum+value*b.rows[k][j],0)) as Vector);
  const shift=a.rows.map((row,i)=>a.shift[i]+row.reduce((sum,value,k)=>sum+value*b.shift[k],0)) as Vector;
  if(!unique.has(key({rows,shift})))return null;
 }
 return ops;
}
/** Reuse the conservative operation parser and group-closure validation for simulation eligibility. */
const symmetryEligibilityCache=new Map<string,boolean>();
export function hasCompleteSymmetry(source:ParsedSymmetryOperation[],number:number|null):boolean {
 if(number === null || !Number.isInteger(number) || number < 1 || number > 230) return false;
 const cacheKey=JSON.stringify([number,source.map(op=>op.operationXyz)]);
 const cached=symmetryEligibilityCache.get(cacheKey);if(cached!==undefined)return cached;
 const valid=symmetryGroup(source,number)!==null;
 symmetryEligibilityCache.set(cacheKey,valid);
 if(symmetryEligibilityCache.size>256)symmetryEligibilityCache.delete(symmetryEligibilityCache.keys().next().value!);
 return valid;
}
const gcd=(a:number,b:number):number=>b?gcd(b,a%b):a;
/** Composition only when every site has usable chemistry, coordinates, occupancy, and multiplicity.
 * Prefer declared crystallographic multiplicities; otherwise expand a complete explicit symmetry loop.
 * No implicit P1 assumption for non-P1 structures and no guessed element/occupancy for unknown sites.
 */
export function deriveComposition(sites:ParsedAtomSite[],symmetry:ParsedSymmetryOperation[],number:number,z:number|null):ElementCount[]|null {
 if(!sites.length)return null;
 let ops:Operation[]|null|undefined;
 const totals=new Map<string,number>();
 for(const site of sites){
  const species=site.typeSymbol ?? site.siteLabel;
  const symbol=species?.match(/^([A-Z][a-z]?)(?:\d*[+-]|[+-]\d+|\d+)?$/)?.[1];
  const coordinates=[site.fractX,site.fractY,site.fractZ];
  const occupancy=site.occupancy;
  if(!symbol||!ELEMENT_SYMBOLS.includes(symbol as typeof ELEMENT_SYMBOLS[number])||
    !coordinates.every(n=>typeof n==='number'&&Number.isFinite(n))||occupancy===null||!Number.isFinite(occupancy)||occupancy<0||occupancy>1)return null;
  let multiplicity=site.symmetryMultiplicity;
  if(multiplicity===null){
   if(ops===undefined)ops=symmetryGroup(symmetry,number);
   if(!ops)return null;
   const positions=new Set(ops.map(op=>op.rows.map((row,i)=>{
    const n=op.shift[i]+row.reduce((sum,value,k)=>sum+value*coordinates[k]!,0);
    return Math.round(wrap(n)*1e5)%1e5;
   }).join(',')));
   multiplicity=positions.size;
  }
  if(!Number.isInteger(multiplicity)||multiplicity<=0)return null;
  totals.set(symbol,(totals.get(symbol)??0)+occupancy*multiplicity);
 }
 let pairs=[...totals].filter(([,count])=>count>0).map(([element,count])=>({element,count}));
 if(!pairs.length)return null;
 if(z!==null&&Number.isFinite(z)&&z>0)pairs=pairs.map(p=>({...p,count:p.count/z}));
 else {
  // Reduce simple rational compositions only; preserve measured fractional values otherwise.
  let denominator=0;
  for(let d=1;d<=24;d++)if(pairs.every(p=>Math.abs(p.count*d-Math.round(p.count*d))<1e-7)){denominator=d;break;}
  if(denominator){
   const integers=pairs.map(p=>Math.round(p.count*denominator)),divisor=integers.reduce(gcd);
   if(divisor>0&&integers.every(n=>n/divisor<=1000))pairs=pairs.map((p,i)=>({...p,count:integers[i]/divisor}));
  }
 }
 pairs=pairs.map(p=>({...p,count:Math.round(p.count*1e8)/1e8}));
 return pairs.every(p=>p.count>0&&Number.isFinite(p.count))?pairs.sort((a,b)=>a.element.localeCompare(b.element)):null;
}

/** Validated CIF symmetry orbits for non-destructive atom editing. Uses the
 * same operation parser, closure test and 1e-5 fractional tolerance as composition.
 */
const orbitGroupCache=new Map<string,Operation[]|null>();
export function siteSymmetryOrbits(sites:ParsedAtomSite[],symmetry:ParsedSymmetryOperation[],number:number|null) {
 if(number===null||!Number.isInteger(number)||number<1||number>230)return null;
 const cacheKey=JSON.stringify([number,symmetry]);
 let ops=orbitGroupCache.get(cacheKey);
 if(ops===undefined){ops=symmetryGroup(symmetry,number);orbitGroupCache.set(cacheKey,ops);if(orbitGroupCache.size>16)orbitGroupCache.delete(orbitGroupCache.keys().next().value!);}
 if(!ops)return null;
 const group=ops;
 return sites.map(site=>{
  const point=[site.fractX,site.fractY,site.fractZ];
  if(!point.every((v):v is number=>typeof v==='number'&&Number.isFinite(v)))return null;
  const positionKey=(p:number[])=>p.map(n=>Math.round(wrap(n)*1e5)%1e5).join(',');
  const source=positionKey(point),stabilizer:number[]=[];
  const positions=new Set(group.map((op,index)=>{
   const p=op.rows.map((row,i)=>op.shift[i]+row.reduce((sum,v,k)=>sum+v*point[k]!,0));
   const result=positionKey(p);if(result===source)stabilizer.push(index);return result;
  }));
  return {key:[...positions].sort().join(';'),multiplicity:positions.size,stabilizer:stabilizer.join(',')};
 });
}
