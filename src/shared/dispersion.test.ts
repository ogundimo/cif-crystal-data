import {describe,it,expect} from 'vitest';
import {DEFAULT_DISPERSION,validateDispersionPolicy} from './dispersion';
describe('explicit anomalous dispersion policy',()=>{
 it('keeps tables enabled by default',()=>expect(validateDispersionPolicy(DEFAULT_DISPERSION)).toEqual({mode:'table',overrides:[]}));
 it('accepts an explicitly selected source-wide approximation',()=>expect(validateDispersionPolicy({mode:'neglect',overrides:[]}).mode).toBe('neglect'));
 it('requires explicit measured values, applicable lines and provenance',()=>{
  const item={element:'Eu',fp:-1,fpp:1,wavelengths:[1.5406],provenance:'Synthetic validation input, not physical Eu measurements'};
  expect(validateDispersionPolicy({mode:'measured',overrides:[item]}).overrides).toEqual([item]);
  for(const invalid of [{...item,fp:NaN},{...item,fpp:-1},{...item,provenance:''},{...item,wavelengths:[]},{...item,element:'Eu3+'}])expect(()=>validateDispersionPolicy({mode:'measured',overrides:[invalid]})).toThrow();
  expect(()=>validateDispersionPolicy({mode:'table',overrides:[item]})).toThrow();
  expect(()=>validateDispersionPolicy({mode:'measured',overrides:[]})).toThrow();
 });
});
