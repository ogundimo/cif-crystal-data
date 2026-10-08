import { describe, expect, it } from 'vitest';
import { formulaPhaseNames } from './formulaPhaseNames';

describe('refinement formula labels', () => {
  it('subscripts stoichiometry, groups and fractional occupancies', () => {
    expect(formulaPhaseNames(['Ag2 Sb2 S3', 'Ca3(PO4)2', 'Fe0.5Mn0.5O', 'CuSO4·5H2O']))
      .toEqual(['Ag₂Sb₂S₃', 'Ca₃(PO₄)₂', 'Fe₀.₅Mn₀.₅O', 'CuSO₄·5H₂O']);
  });
  it('keeps identical compositions distinct without entry numbers', () => {
    expect(formulaPhaseNames(['NaCl', 'NaCl', 'NaCl', undefined]))
      .toEqual(['NaCl', 'NaCl [2]', 'NaCl [3]', 'Phase 4']);
  });
});
