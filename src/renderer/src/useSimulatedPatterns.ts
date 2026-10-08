import { useRef, useState } from 'react';
import type { DiffractionInput, EntryRow } from '../../shared/types';
import { DEFAULT_WAVELENGTH, PXRD_FWHM_TWO_THETA } from './pxrd';

const PATTERN_COLORS = ['#0000ff', '#16803c', '#9333ea', '#c76b00', '#0891b2'];
interface SimulatedPattern {
  id: number;
  entry: EntryRow;
  input: DiffractionInput;
  color: string;
  kept: boolean;
}

// Owned by the workspace so an empty search does not discard retained patterns.
export function useSimulatedPatterns() {
  const [wavelength, setWavelength] = useState(DEFAULT_WAVELENGTH);
  const [fwhm, setFwhm] = useState(PXRD_FWHM_TWO_THETA);
  const [state, setState] = useState<{ patterns: SimulatedPattern[]; activeId: number | null }>({ patterns: [], activeId: null });
  const { patterns, activeId } = state;
  const setPatterns = (update: (current: SimulatedPattern[]) => SimulatedPattern[]) =>
    setState(current => ({ ...current, patterns: update(current.patterns) }));
  const setActiveId = (id: number) => setState(current => ({ ...current, activeId: id }));
  const nextId = useRef(1);
  function previewPattern(entry: EntryRow, input: DiffractionInput) {
    const id = nextId.current++;
    setState(current => {
      const kept = current.patterns.filter(pattern => pattern.kept);
      const existing = kept.find(pattern => pattern.entry.id === entry.id);
      if (existing) return { patterns: kept, activeId: existing.id };
      return {
        activeId: id,
        patterns: [...kept, {
          id, entry, input, kept: false,
          color: PATTERN_COLORS.find(color => !kept.some(pattern => pattern.color === color)) ?? '#64748b'
        }]
      };
    });
  }
  function keepPattern(id: number) {
    setState(current => {
      const kept = current.patterns.filter(pattern => pattern.kept);
      if (kept.length >= 5) return current;
      return { ...current, patterns: current.patterns.map(pattern => pattern.id === id ? {
        ...pattern, kept: true,
        color: PATTERN_COLORS.find(color => !kept.some(item => item.color === color)) ?? pattern.color
      } : pattern) };
    });
  }
  return { patterns, setPatterns, activeId, setActiveId, previewPattern, keepPattern, wavelength, setWavelength, fwhm, setFwhm };
}

export type SimulatedPatternsState = ReturnType<typeof useSimulatedPatterns>;
