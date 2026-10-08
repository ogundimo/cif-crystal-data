import { expect,it } from 'vitest';
import {emptyForm,rememberSearch,parseRecentSearches,searchHistoryKey,searchSummary,toFilter,type FormState} from './quickSearchHistory';

it('keeps ten unique searches, moving reused combinations first',()=>{
 let history:FormState[]=[];
 for(let i=1;i<=12;i++)history=rememberSearch({...emptyForm,sgQuery:String(i)},history);
 expect(history.map(f=>f.sgQuery)).toEqual(['12','11','10','9','8','7','6','5','4','3']);
 history=rememberSearch({...emptyForm,sgQuery:'7'},history);
 expect(history[0].sgQuery).toBe('7');expect(history).toHaveLength(10);
 expect(parseRecentSearches(JSON.stringify(history))).toEqual(history);
});

it('preserves all criteria and deduplicates reordered element slots',()=>{
 const form:FormState={...emptyForm,elementSelections:[{elements:['Sr','As'],groups:[2],periods:[],exclude:true},emptyForm.elementSelections[1],emptyForm.elementSelections[2],emptyForm.elementSelections[3]] as FormState['elementSelections'],aMin:'2',aMax:'8',sgQuery:'60-70',sgExclude:true,referenceQuery:'sample',referenceExclude:true,elementCountQuery:'3'};
 const restored=parseRecentSearches(JSON.stringify([form]))[0];
 expect(toFilter(restored)).toEqual(toFilter(form));expect(searchSummary(restored)).toContain('NOT(');
 const swapped={...form,elementSelections:[form.elementSelections[1],form.elementSelections[0],form.elementSelections[2],form.elementSelections[3]] as FormState['elementSelections']};
 expect(searchHistoryKey(swapped)).toBe(searchHistoryKey(form));
});

it('ignores corrupt, empty, and invalid saved searches',()=>{
 for(const text of ['bad','{}','[null]',JSON.stringify([emptyForm]),JSON.stringify([{...emptyForm,sgQuery:'999'}])])expect(parseRecentSearches(text)).toEqual([]);
});
