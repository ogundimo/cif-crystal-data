import React, { useEffect, useState } from 'react';
import type { EntryRow } from '../../../shared/types';
import { CELL_KEYS, cellGroups, displayedCell, editQuickMatch, preserveQuickMatch, resetQuickMatch, validQuickMatch, type QuickMatch } from '../quickMatch';

const angleLabels: Record<string, string> = { alpha: 'α', beta: 'β', gamma: 'γ' };

export default function QuickMatchControls({ entry, value, onChange }: {
  entry: EntryRow; value: QuickMatch; onChange: (value: QuickMatch) => void;
}) {
  const cell = displayedCell(value);
  const keys = value.preserveSymmetry ? cellGroups(entry).map(group => group[0]) : CELL_KEYS;
  const change = (next: QuickMatch) => { if (validQuickMatch(entry, next)) onChange(next); };
  const numberInput = (label: string, amount: number, update: (n: number) => void, min?: number, max?: number, step = .001, showSpinner = false) =>
    <QuickNumber label={label} value={amount} onChange={update} min={min} max={max} step={step} showSpinner={showSpinner} />;
  return <div role="group" aria-label="Quick Match" title={`Quick Match: ${entry.formula} — ${entry.source_filename}. Display adjustments only; CIF and refinement inputs are unchanged.`}
    className="w-full border-t border-stroke pt-1">
    <span className="font-semibold">Quick Match</span>
    <div className="quick-match-row" role="group" aria-label="Unit-cell parameters">
      {keys.map(key => <React.Fragment key={key}>{numberInput(`${key} [${angleLabels[key] ? '°' : 'Å'}]`, cell[key], n => change(editQuickMatch(entry, value, key, n)), .000001, angleLabels[key] ? 179.999999 : undefined)}</React.Fragment>)}
    </div>
    <div className="quick-match-row quick-match-alignment" role="group" aria-label="Alignment controls">
      {numberInput('Cell scale [%]', value.scalePercent, scalePercent => change({ ...value, scalePercent }), -50, 100, .1, true)}
      <span className="quick-match-offset" title="Constant plot/zero offset; does not change the lattice.">{numberInput('2θ offset [°]', value.offset, offset => change({ ...value, offset }), -10, 10, .01, true)}</span>
      <label className="flex h-6 items-center gap-1 whitespace-nowrap"><input type="checkbox" checked={value.preserveSymmetry}
        onChange={event => change(preserveQuickMatch(entry, value, event.target.checked))} />Preserve symmetry</label>
      <button className="btn-w32 h-6 px-2 py-0" onClick={() => onChange(resetQuickMatch(entry))}>Reset</button>
    </div>
  </div>;
}

function QuickNumber({ label, value, onChange, min, max, step, showSpinner }: { label: string; value: number; onChange: (n: number) => void; min?: number; max?: number; step: number; showSpinner: boolean }) {
  const text = String(Number(value.toFixed(6)));
  const [draft, setDraft] = useState(text);
  useEffect(() => setDraft(text), [text]);
  const displayLabel = label.replace(/^(alpha|beta|gamma)\b/, angle => angleLabels[angle]);
  return <label className="quick-match-number">{displayLabel}<input aria-label={label} type="number" min={min} max={max} step={step}
    className={`h-6 w-full rounded border border-stroke bg-white px-1${showSpinner?' quick-match-spinner':''}`} value={draft}
    onBlur={() => setDraft(text)} onChange={event => {
      setDraft(event.currentTarget.value);
      const n = event.currentTarget.valueAsNumber;
      if (Number.isFinite(n) && (min === undefined || n >= min) && (max === undefined || n <= max)) onChange(n);
    }} /></label>;
}
