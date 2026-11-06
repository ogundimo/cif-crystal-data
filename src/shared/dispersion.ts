import { ELEMENT_SYMBOLS } from './periodicTableData';
export interface MeasuredDispersion {element:string;fp:number;fpp:number;wavelengths:number[];provenance:string}
export interface DispersionPolicy {mode:'table'|'measured'|'neglect'|'calculated';overrides:MeasuredDispersion[]}
export const DEFAULT_DISPERSION:DispersionPolicy={mode:'table',overrides:[]};
export const DISPERSION_WARNING='Neglecting anomalous dispersion applies to the entire source. It changes calculated intensities and may affect refined structural parameters.';
export function validateDispersionPolicy(input:unknown):DispersionPolicy {
  const p=input as DispersionPolicy;
  if(!p || typeof p!=='object' || !['table','measured','neglect','calculated'].includes(p.mode) || !Array.isArray(p.overrides) || p.overrides.length>118 || (p.mode==='measured')!==(p.overrides.length>0)) throw new Error('Select a dispersion policy and supply measured overrides only for measured mode.');
  const seen=new Set<string>();
  for(const item of p.overrides) {
    if(!item || !ELEMENT_SYMBOLS.includes(item.element as typeof ELEMENT_SYMBOLS[number]) || seen.has(item.element) ||
      typeof item.fp!=='number' || !Number.isFinite(item.fp) || typeof item.fpp!=='number' || !Number.isFinite(item.fpp) || item.fpp<0 ||
      !Array.isArray(item.wavelengths) || !item.wavelengths.length || item.wavelengths.length>32 || item.wavelengths.some(w=>typeof w!=='number'||!Number.isFinite(w)||w<=0) ||
      typeof item.provenance!=='string' || !item.provenance.trim() || item.provenance.length>2000) throw new Error('Measured overrides require distinct elements, finite fp/fpp (fpp ≥ 0), applicable wavelengths in Å, and identifiable provenance.');
    seen.add(item.element);
  }
  return {mode:p.mode,overrides:p.overrides.map(i=>({element:i.element,fp:i.fp,fpp:i.fpp,wavelengths:[...i.wavelengths],provenance:i.provenance.trim()}))};
}
export type DispersionUpdateResult={ok:true;policy?:DispersionPolicy;warnings?:string[];calculatedEligible?:boolean}|{error:import('./refinementPreparation').RefinementPreparationFailure};
