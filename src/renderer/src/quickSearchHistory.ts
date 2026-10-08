import type { ElementSelections,SearchFilter } from '../../shared/types';
import { createEmptyElementSelection,formatElementSelection,ELEMENT_SYMBOLS,GROUP_TO_ELEMENTS,PERIOD_TO_ELEMENTS } from '../../shared/periodicTableData';
import { validateSearchInput } from '../../shared/searchValidation';

export const RECENT_SEARCHES_KEY='cif.quick-search.history.v1';

function validForm(value:unknown):value is FormState {
  if(!value||typeof value!=='object')return false;
  const f=value as FormState;
  for(const key of Object.keys(emptyForm) as (keyof FormState)[]){
    if(key==='elementSelections')continue;
    if(typeof f[key]!==typeof emptyForm[key]||(typeof f[key]==='string'&&(f[key] as string).length>2000))return false;
  }
  if(!Array.isArray(f.elementSelections)||f.elementSelections.length!==4||f.elementSelections.some(s=>!s||!Array.isArray(s.elements)||s.elements.length>118||s.elements.some(e=>!(ELEMENT_SYMBOLS as readonly string[]).includes(e))||!Array.isArray(s.groups)||s.groups.some(g=>!Number.isInteger(g)||!GROUP_TO_ELEMENTS[g])||!Array.isArray(s.periods)||s.periods.some(p=>!Number.isInteger(p)||!PERIOD_TO_ELEMENTS[p])||(s.exclude!==undefined&&typeof s.exclude!=='boolean')))return false;
  return hasSearchCriteria(f)&&Object.keys(validateSearchInput(f)).length===0;
}

export function searchHistoryKey(form:FormState):string {
  const fields=Object.fromEntries(Object.keys(emptyForm).filter(k=>k!=='elementSelections').map(k=>{const value=form[k as keyof FormState];return [k,typeof value==='string'?value.trim():value];}));
  const selections=form.elementSelections.map(s=>({elements:[...new Set(s.elements)].sort(),groups:[...new Set(s.groups)].sort(),periods:[...new Set(s.periods)].sort(),exclude:!!s.exclude})).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return JSON.stringify({...fields,selections});
}

export function parseRecentSearches(text:string|null):FormState[] {
  try{
    if(!text||text.length>250000)return [];
    const values:unknown=JSON.parse(text);if(!Array.isArray(values))return [];
    const keys=new Set<string>();
    return values.filter(validForm).filter(f=>{const key=searchHistoryKey(f);if(keys.has(key))return false;keys.add(key);return true;}).slice(0,10);
  }catch{return [];}
}

export function loadRecentSearches():FormState[] {
  try{return parseRecentSearches(localStorage.getItem(RECENT_SEARCHES_KEY));}catch{return [];}
}

export function rememberSearch(form:FormState,previous:FormState[]):FormState[] {
  if(!validForm(form))return previous;
  const key=searchHistoryKey(form);
  const next=JSON.parse(JSON.stringify([form,...previous.filter(f=>searchHistoryKey(f)!==key)].slice(0,10))) as FormState[];
  try{localStorage.setItem(RECENT_SEARCHES_KEY,JSON.stringify(next));}catch{/* Searching still works if storage is unavailable. */}
  return next;
}

export function searchSummary(form:FormState):string {
  const parts=form.elementSelections.filter(s=>s.elements.length||s.groups.length||s.periods.length).map(formatElementSelection);
  for(const [name,field,exclude] of [['Elements','elementCountQuery','elementCountExclude'],['SG','sgQuery','sgExclude'],['Space group','spaceGroupQuery','spaceGroupExclude'],['Reference','referenceQuery','referenceExclude']] as const){if(form[field].trim())parts.push(`${form[exclude]?'NOT ':''}${name}: ${form[field]}`);}
  if(form.level)parts.push(`Study: ${form.level}`);
  for(const axis of ['a','b','c'] as const){const min=form[`${axis}Min`],max=form[`${axis}Max`];if(min||max)parts.push(`${axis}: ${min||'…'}–${max||'…'} Å`);}
  return parts.join(' · ');
}

export interface FormState {
  elementSelections: ElementSelections;
  aMin: string;
  aMax: string;
  bMin: string;
  bMax: string;
  cMin: string;
  cMax: string;
  sgQuery: string;
  sgExclude: boolean;
  spaceGroupQuery: string;
  spaceGroupExclude: boolean;
  referenceQuery: string;
  referenceExclude: boolean;
  level: string;
  elementCountQuery: string;
  elementCountExclude: boolean;
}

export const emptyForm: FormState = {
  elementSelections: [
    createEmptyElementSelection(),
    createEmptyElementSelection(),
    createEmptyElementSelection(),
    createEmptyElementSelection()
  ],
  aMin: '',
  aMax: '',
  bMin: '',
  bMax: '',
  cMin: '',
  cMax: '',
  sgQuery: '',
  sgExclude: false,
  spaceGroupQuery: '',
  spaceGroupExclude: false,
  referenceQuery: '',
  referenceExclude: false,
  level: '',
  elementCountQuery: '',
  elementCountExclude: false
};

export function toFilter(form: FormState): SearchFilter {
  const num = (s: string): number | undefined => (s.trim() === '' ? undefined : Number(s));
  return {
    slot1: form.elementSelections[0].elements,
    slot2: form.elementSelections[1].elements,
    slot3: form.elementSelections[2].elements,
    slot4: form.elementSelections[3].elements,
    mode: 'AND',
    elementSelections: form.elementSelections,
    aMin: num(form.aMin),
    aMax: num(form.aMax),
    bMin: num(form.bMin),
    bMax: num(form.bMax),
    cMin: num(form.cMin),
    cMax: num(form.cMax),
    sgQuery: form.sgQuery,
    sgExclude: form.sgExclude,
    spaceGroupQuery: form.spaceGroupQuery,
    spaceGroupExclude: form.spaceGroupExclude,
    referenceQuery: form.referenceQuery,
    referenceExclude: form.referenceExclude,
    level: form.level,
    elementCountQuery: form.elementCountQuery,
    elementCountExclude: form.elementCountExclude
  };
}

export function hasSearchCriteria(form: FormState): boolean {
  return (
    form.elementSelections.some(
      (selection) => selection.elements.length || selection.groups.length || selection.periods.length
    ) ||
    [
      form.aMin,
      form.aMax,
      form.bMin,
      form.bMax,
      form.cMin,
      form.cMax,
      form.sgQuery,
      form.spaceGroupQuery,
      form.referenceQuery,
      form.level,
      form.elementCountQuery
    ].some((value) => value.trim().length > 0)
  );
}

