import type { EntryRow } from '../../shared/types';
import { createPxrdProfile, mergePxrdPeaks, reciprocalBasis, type PxrdPeak } from './pxrd';

export const CELL_KEYS = ['a', 'b', 'c', 'alpha', 'beta', 'gamma'] as const;
export type CellKey = typeof CELL_KEYS[number];
export type Cell = Record<CellKey, number>;
export interface QuickMatch { cell: Cell; scalePercent: number; offset: number; preserveSymmetry: boolean }
export function originalCell(entry: EntryRow): Cell {
  return { a: entry.cell_a_angstrom ?? (entry.cell_a ?? Number.NaN) * 10, b: entry.cell_b_angstrom ?? (entry.cell_b ?? Number.NaN) * 10,
    c: entry.cell_c_angstrom ?? (entry.cell_c ?? Number.NaN) * 10, alpha: entry.cell_angle_alpha ?? 90,
    beta: entry.cell_angle_beta ?? 90, gamma: entry.cell_angle_gamma ?? 90 };
}
export function resetQuickMatch(entry: EntryRow): QuickMatch {
  return { cell: originalCell(entry), scalePercent: 0, offset: 0, preserveSymmetry: true };
}

/** International Tables crystal-system ranges; use stored cell angles to identify the setting. */
export function cellGroups(entry: EntryRow): CellKey[][] {
  const n = entry.sg_number ?? Number.NaN, cell = originalCell(entry);
  if (n >= 195 && n <= 230) return [['a', 'b', 'c']];
  if (n >= 75 && n <= 142) return [['a', 'b'], ['c']];
  if (n >= 143 && n <= 194) {
    const rhombohedral = n <= 167 && Math.abs(cell.alpha - cell.beta) < .01 &&
      Math.abs(cell.beta - cell.gamma) < .01 && Math.abs(cell.gamma - 90) > .01;
    return rhombohedral ? [['a', 'b', 'c'], ['alpha', 'beta', 'gamma']] : [['a', 'b'], ['c']];
  }
  if (n >= 16 && n <= 74) return [['a'], ['b'], ['c']];
  if (n >= 3 && n <= 15) {
    const angles = ['alpha', 'beta', 'gamma'] as const;
    const symbol = (entry.space_group ?? '').trim();
    const explicitAxis = symbol.match(/:([abc])/i)?.[1]?.toLowerCase();
    const tokens = symbol.split(/\s+/).slice(1, 4);
    const symbolAxis = tokens.length === 3 ? tokens.findIndex(token => token !== '1') : -1;
    const angle = angles.find(key => Math.abs(cell[key] - 90) > .01) ??
      (explicitAxis ? angles['abc'.indexOf(explicitAxis)] : symbolAxis >= 0 ? angles[symbolAxis] : 'beta');
    return [['a'], ['b'], ['c'], [angle]];
  }
  // Unknown symmetry is kept unconstrained rather than guessed from accidental metric equality.
  return CELL_KEYS.map(key => [key]);
}
export function displayedCell(value: QuickMatch): Cell {
  const factor = 1 + value.scalePercent / 100;
  return { ...value.cell, a: value.cell.a * factor, b: value.cell.b * factor, c: value.cell.c * factor };
}
export function cellEntry(entry: EntryRow, cell: Cell): EntryRow {
  return { ...entry, cell_a_angstrom: cell.a, cell_b_angstrom: cell.b, cell_c_angstrom: cell.c,
    cell_angle_alpha: cell.alpha, cell_angle_beta: cell.beta, cell_angle_gamma: cell.gamma };
}
export function validQuickMatch(entry: EntryRow, value: QuickMatch): boolean {
  const cell = displayedCell(value);
  return Number.isFinite(value.offset) && Number.isFinite(value.scalePercent) && value.scalePercent > -100 &&
    CELL_KEYS.every(key => Number.isFinite(cell[key]) && cell[key] > 0 && (!['alpha','beta','gamma'].includes(key) || cell[key] < 180)) &&
    reciprocalBasis(cellEntry(entry, cell)) !== null;
}
export function editQuickMatch(entry: EntryRow, value: QuickMatch, key: CellKey, amount: number): QuickMatch {
  const cell = { ...value.cell };
  const group = value.preserveSymmetry ? cellGroups(entry).find(group => group.includes(key)) ?? [] : [key];
  for (const member of group) cell[member] = amount / (CELL_KEYS.indexOf(member) < 3 ? 1 + value.scalePercent / 100 : 1);
  return { ...value, cell };
}
export function preserveQuickMatch(entry: EntryRow, value: QuickMatch, preserveSymmetry: boolean): QuickMatch {
  const cell = { ...value.cell };
  if (preserveSymmetry) {
    const original = originalCell(entry), groups = cellGroups(entry);
    for (const group of groups) for (const key of group) cell[key] = cell[group[0]];
    for (const key of CELL_KEYS) if (!groups.some(group => group.includes(key))) cell[key] = original[key];
  }
  return { ...value, cell, preserveSymmetry };
}
/** Reposition each constituent reflection using reciprocal metrics and Bragg's law.
 * Intensity and extinction remain those of the original CIF; no structure-factor recalculation.
 * Zero offset is applied later to both the broadened profile and hover positions.
 */
export function adjustedPeaks(entry: EntryRow, peaks: PxrdPeak[], value: QuickMatch): PxrdPeak[] {
  const cell = displayedCell(value), original = originalCell(entry);
  if (CELL_KEYS.every(key => cell[key] === original[key])) return peaks;
  const before = reciprocalBasis(entry), after = reciprocalBasis(cellEntry(entry, cell));
  if (!before || !after) return [];
  const norm = (basis: NonNullable<typeof before>, hkl: number[]) => Math.hypot(...[0,1,2].map(axis =>
    hkl.reduce((sum, index, i) => sum + index * basis[i][axis], 0)));
  const moved = peaks.flatMap(peak => peak.components ?? [peak]).flatMap(peak => {
    const hkl = peak.hkl.split(/\s+/).map(Number);
    const sinTheta = Math.sin(peak.twoTheta * Math.PI / 360) * norm(after, hkl) / norm(before, hkl);
    return sinTheta > 0 && sinTheta < 1 ? [{ ...peak, twoTheta: Math.asin(sinTheta) * 360 / Math.PI }] : [];
  });
  return mergePxrdPeaks(moved);
}
/** Update only the selected phase; used by the workspace-owned pattern state. */
export function updatePhaseQuickMatch<T extends { id: number; quickMatch: QuickMatch }>(patterns: T[], id: number, value: QuickMatch): T[] {
  return patterns.map(pattern => pattern.id === id ? { ...pattern, quickMatch: value } : pattern);
}

export function quickMatchPattern(entry: EntryRow, original: PxrdPeak[], value: QuickMatch, fwhm: number, adaptiveProfile = true) {
  const lattice = adjustedPeaks(entry, original, value);
  return { peaks: lattice.map(peak => ({ ...peak, twoTheta: peak.twoTheta + value.offset })),
    profile: createPxrdProfile(lattice, fwhm, .02, adaptiveProfile).map(point => ({ ...point, twoTheta: point.twoTheta + value.offset })) };
}
