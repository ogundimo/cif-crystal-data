import { useRef, useState } from 'react';
import type { DiffractionInput, EntryRow } from '../../shared/types';
import { isPxrdEligible } from '../../shared/structureEligibility';
import { DEFAULT_WAVELENGTH, PXRD_FWHM_TWO_THETA } from './pxrd';

import { resetQuickMatch, type QuickMatch } from './quickMatch';
import type { MatchResult } from './autoMatch';
import { ReflectionCache } from './reflectionCache';
import type { PxrdProfilePoint } from './pxrd';

const PATTERN_COLORS = ['#0000ff', '#16803c', '#9333ea', '#c76b00', '#0891b2'];
export interface SimulatedPattern {
  id: number;
  entry: EntryRow;
  input: DiffractionInput;
  color: string;
  kept: boolean;
  edited?: boolean;
  quickMatch: QuickMatch;
  matchResult?: MatchResult;
  hklFamily?: import('./reflectionNavigator').HklFamily;
  showHklFamily?: boolean;
  selectedHkl?: string;
  virtual?: import('./virtualStructure').VirtualStructure;
}

// Owned by the workspace so an empty search does not discard retained patterns.
export function useSimulatedPatterns() {
  const reflectionCache = useRef(new ReflectionCache()).current;
  const [experiments, setExperiments] = useState<{ id: string; name: string; color: string; points: PxrdProfilePoint[] }[]>([]);
  const [wavelength, setWavelength] = useState(DEFAULT_WAVELENGTH);
  const [fwhm, setFwhm] = useState(PXRD_FWHM_TWO_THETA);
  const [state, setState] = useState<{ patterns: SimulatedPattern[]; activeId: number | null; incompleteSelection:boolean; previewLimit?:boolean }>({ patterns: [], activeId: null, incompleteSelection:false });
  const { patterns, activeId, incompleteSelection } = state;
  const setPatterns = (update: (current: SimulatedPattern[]) => SimulatedPattern[]) =>
    setState(current => ({ ...current, patterns: update(current.patterns) }));
  const setActiveId = (id: number) => setState(current => ({ ...current, activeId: id, incompleteSelection:false }));
  const nextId = useRef(1);
  function previewPattern(entry: EntryRow, input: DiffractionInput, matchResult?: MatchResult) {
    const id = nextId.current++;
    setState(current => {
      const kept = current.patterns.filter(pattern => pattern.kept||pattern.edited||pattern.virtual);
      if (!isPxrdEligible(entry,input)) return {patterns:kept,activeId:null,incompleteSelection:true};
      const existing = kept.find(pattern => pattern.entry.id === entry.id && !pattern.virtual);
      const quickMatch = { ...resetQuickMatch(entry), scalePercent: matchResult?.scalePercent ?? 0, offset: matchResult?.offset ?? 0 };
      if (existing) return { patterns: kept, activeId: existing.id, incompleteSelection:false };
      if(kept.length>=6)return {...current,previewLimit:true};
      return {
        activeId: id, incompleteSelection:false,
        patterns: [...kept, {
          id, entry, input, kept: false, quickMatch, matchResult,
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
  return { incompleteSelection, previewLimit:state.previewLimit, reflectionCache, experiments, setExperiments, patterns, setPatterns, activeId, setActiveId, previewPattern, keepPattern, wavelength, setWavelength, fwhm, setFwhm };
}

export type SimulatedPatternsState = ReturnType<typeof useSimulatedPatterns>;
