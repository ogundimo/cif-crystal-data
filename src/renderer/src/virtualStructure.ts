import type {AtomSiteRow,DiffractionInput,EntryRow} from '../../shared/types';
import {ELEMENT_SYMBOLS} from '../../shared/periodicTableData';
import {deriveComposition,siteSymmetryOrbits} from '../../parser/deriveComposition';
import {formatFormula,type ParsedAtomSite} from '../../parser/cifParser';
import {isPxrdEligible} from '../../shared/structureEligibility';
import {ReflectionCache} from './reflectionCache';
export interface PreparedVirtualStructure {input:DiffractionInput;formula:string;groups:{labels:string[];total:number;multiplicity:number}[]}
export interface VirtualStructure extends PreparedVirtualStructure {cache:ReflectionCache}
export const copySites=(sites:AtomSiteRow[])=>sites.map(s=>({...s}));
const parsed=(site:AtomSiteRow):ParsedAtomSite=>({siteLabel:site.site_label,typeSymbol:site.type_symbol,symmetryMultiplicity:site.symmetry_multiplicity,wyckoffSymbol:site.wyckoff_symbol,fractX:site.fract_x,fractY:site.fract_y,fractZ:site.fract_z,occupancy:site.occupancy,uIsoOrEquiv:site.u_iso_or_equiv,bIsoOrEquiv:site.b_iso_or_equiv});
const coordinates=(s:AtomSiteRow)=>[s.fract_x,s.fract_y,s.fract_z];
export function prepareVirtualStructure(entry:EntryRow,prototype:DiffractionInput,draft:AtomSiteRow[]):PreparedVirtualStructure {
 if(!draft.length||draft.length>2000)throw new Error('Provide 1–2000 atomic rows for this simulation.');
 const labels=new Set<string>();
 for(const [i,site] of draft.entries()){
  if(!site.site_label?.trim()||site.site_label.length>80||!/^[A-Za-z0-9_.+-]+$/.test(site.site_label)||labels.has(site.site_label))throw new Error(`Row ${i+1}: use a unique, nonempty atom label without spaces.`);
  labels.add(site.site_label);
  if(!ELEMENT_SYMBOLS.includes(site.type_symbol as typeof ELEMENT_SYMBOLS[number]))throw new Error(`${site.site_label}: choose a valid chemical element.`);
  if(!coordinates(site).every(n=>typeof n==='number'&&Number.isFinite(n)))throw new Error(`${site.site_label}: fractional x, y and z must be finite numbers.`);
  if(typeof site.occupancy!=='number'||!Number.isFinite(site.occupancy)||site.occupancy<0||site.occupancy>1)throw new Error(`${site.site_label}: occupancy must be between 0 and 1.`);
 }
 const symmetry=prototype.symmetryOperations.map(s=>({operationId:s.operation_id,operationXyz:s.operation_xyz}));
 const orbits=siteSymmetryOrbits(draft.map(parsed),symmetry,entry.sg_number);
 const original=siteSymmetryOrbits(prototype.atomSites.map(parsed),symmetry,entry.sg_number);
 if(!orbits||!original)throw new Error('A complete, valid symmetry operation group is required. The space group will not be changed.');
 const groups=new Map<string,{labels:string[];total:number;multiplicity:number;species:Set<string>}>();
 const sites=draft.map((site,i)=>{
  const orbit=orbits[i];if(!orbit)throw new Error(`${site.site_label}: invalid fractional coordinates.`);
  const index=prototype.atomSites.findIndex(s=>s.id===site.id);
  const source=prototype.atomSites[index],changed=source&&coordinates(source).some((n,j)=>n!==coordinates(site)[j]);
  if(changed&&original[index]&&(original[index]!.multiplicity!==orbit.multiplicity||original[index]!.stabilizer!==orbit.stabilizer))throw new Error(`${site.site_label}: edit leaves the original site's symmetry constraints. Keep its special-position constraints, or explicitly remove/add a new site.`);
  let group=groups.get(orbit.key);
  if(!group){group={labels:[],total:0,multiplicity:orbit.multiplicity,species:new Set()};groups.set(orbit.key,group);}
  if(group.species.has(site.type_symbol!))throw new Error(`${site.site_label}: ${site.type_symbol} is repeated on a symmetry-equivalent site. Combine its occupancy or choose a different element.`);
  group.species.add(site.type_symbol!);group.labels.push(site.site_label!);group.total+=site.occupancy!;
  if(group.total>1+1e-8)throw new Error(`${group.labels.join(' / ')}: shared-site occupancy exceeds 1 (${group.total.toFixed(6)}).`);
  return {...site,site_order:i,symmetry_multiplicity:orbit.multiplicity,wyckoff_symbol:changed||!source?null:source.wyckoff_symbol};
 });
 const input={atomSites:sites,symmetryOperations:prototype.symmetryOperations.map(s=>({...s}))};
 if(!isPxrdEligible(entry,input))throw new Error('This virtual structure has no usable occupied sites or a valid unit cell.');
 const composition=deriveComposition(sites.map(parsed),symmetry,entry.sg_number!,entry.formula_units_z);
 if(!composition)throw new Error('Composition could not be derived reliably from this structure.');
 return {input,formula:formatFormula(composition),groups:[...groups.values()].map(({labels,total,multiplicity})=>({labels,total,multiplicity}))};
}
export function duplicateVirtualSite(sites:AtomSiteRow[],index:number):AtomSiteRow[] {
 const result=copySites(sites),source=result[index],occupancy=source.occupancy===null?null:source.occupancy/2;
 const id=Math.min(0,...result.map(s=>s.id))-1;
 let label=`${source.site_label??'Site'}_mix`,suffix=2;while(result.some(s=>s.site_label===label))label=`${source.site_label??'Site'}_mix${suffix++}`;
 source.occupancy=occupancy;
 result.splice(index+1,0,{...source,id,site_label:label,occupancy});return result;
}
export function addVirtualSite(sites:AtomSiteRow[],entryId:number):AtomSiteRow[] {
 let label='Site1',n=1;while(sites.some(s=>s.site_label===label))label=`Site${++n}`;
 return [...copySites(sites),{id:Math.min(0,...sites.map(s=>s.id))-1,entry_id:entryId,site_order:sites.length,type_symbol:null,site_label:label,symmetry_multiplicity:null,wyckoff_symbol:null,fract_x:null,fract_y:null,fract_z:null,occupancy:null,u_iso_or_equiv:null,b_iso_or_equiv:null}];
}
export function applyVirtualToPhase<T extends {id:number;matchResult?:unknown;virtual?:VirtualStructure}>(patterns:T[],id:number,virtual?:VirtualStructure):T[] {
 return patterns.map(p=>p.id===id?{...p,virtual,matchResult:undefined}:p);
}
export const refinementPhaseIds=(patterns:{entry:EntryRow;virtual?:VirtualStructure}[])=>[...new Set(patterns.filter(p=>!p.virtual).map(p=>p.entry.id))];
/** A distinct cache per virtual phase can never contaminate database Auto Match. */
export function virtualWithPeaks(prepared:PreparedVirtualStructure,entry:EntryRow,wavelength:number,peaks:import('./pxrd').PxrdPeak[]):VirtualStructure {
 const cache=new ReflectionCache();cache.remember(entry,prepared.input,wavelength,peaks);return {...prepared,cache};
}
