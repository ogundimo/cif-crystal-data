import React, { useEffect, useState } from 'react';
import type { EntryRow } from '../../../shared/types';
import { CELL_KEYS, cellGroups, displayedCell, editQuickMatch, preserveQuickMatch, resetQuickMatch, validQuickMatch, type QuickMatch } from '../quickMatch';

export default function QuickMatchControls({ entry, value, onChange }: { entry: EntryRow; value: QuickMatch; onChange: (value: QuickMatch) => void }) {
  const cell = displayedCell(value);
  const keys = value.preserveSymmetry ? cellGroups(entry).map(group => group[0]) : CELL_KEYS;
  const change = (next: QuickMatch) => { if (validQuickMatch(entry, next)) onChange(next); };
  const numberInput = (label: string, amount: number, update: (n: number) => void, min?: number, max?: number, step = .001) =>
    <QuickNumber label={label} value={amount} onChange={update} min={min} max={max} step={step} />;
  return <div role="group" aria-label="Quick Match" title={`Quick Match: ${entry.formula} — ${entry.source_filename}. Display adjustments only; CIF and refinement inputs are unchanged.`}
    className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 border-t border-stroke pt-1">
    <span className="font-semibold">Quick Match</span>
    {numberInput('Cell scale [%]', value.scalePercent, scalePercent => change({ ...value, scalePercent }), -50, 100, .1)}
    {keys.map(key => <React.Fragment key={key}>{numberInput(`${key} [${['a','b','c'].includes(key) ? 'Å' : '°'}]`, cell[key], n => change(editQuickMatch(entry, value, key, n)), .000001, ['a','b','c'].includes(key) ? undefined : 179.999999)}</React.Fragment>)}
    <span title="Constant plot/zero offset; does not change the lattice.">{numberInput('2θ offset [°]', value.offset, offset => change({ ...value, offset }), -10, 10, .01)}</span>
    <label className="flex items-center gap-1 whitespace-nowrap"><input type="checkbox" checked={value.preserveSymmetry}
      onChange={event => change(preserveQuickMatch(entry, value, event.target.checked))} />Preserve symmetry</label>
    <button className="btn-w32 h-6 px-2 py-0" onClick={() => onChange(resetQuickMatch(entry))}>Reset</button>
  </div>;
}

function QuickNumber({ label, value, onChange, min, max, step }: { label: string; value: number; onChange: (n: number) => void; min?: number; max?: number; step: number }) {
  const text = String(Number(value.toFixed(6)));
  const [draft, setDraft] = useState(text);
  useEffect(() => setDraft(text), [text]);
  return <label className="flex items-center gap-1 whitespace-nowrap">{label}<input aria-label={label} type="number" min={min} max={max} step={step}
    className="h-6 w-20 rounded border border-stroke bg-white px-1" value={draft}
    onBlur={() => setDraft(text)} onChange={event => {
      setDraft(event.currentTarget.value);
      const n = event.currentTarget.valueAsNumber;
      if (Number.isFinite(n) && (min === undefined || n >= min) && (max === undefined || n <= max)) onChange(n);
    }} /></label>;
}
