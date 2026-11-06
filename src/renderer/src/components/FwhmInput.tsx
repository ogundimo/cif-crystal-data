import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {validVisualizationFwhm,PXRD_FWHM_MIN,PXRD_FWHM_MAX} from '../pxrd';
const formatFwhm=(value:number)=>Number.isInteger(value*1000)?value.toFixed(3):String(value);

export default function FwhmInput({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const [draft, setDraft] = useState(formatFwhm(value));
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  useEffect(() => {
    if (!position) return;
    input.current?.focus(); input.current?.select();
    const dismiss = (event: PointerEvent) => {
      if (!panel.current?.contains(event.target as Node) && !button.current?.contains(event.target as Node)) setPosition(null);
    };
    const close = () => setPosition(null);
    document.addEventListener('pointerdown', dismiss);
    window.addEventListener('resize', close);
    return () => { document.removeEventListener('pointerdown', dismiss); window.removeEventListener('resize', close); };
  }, [position]);
  return <>
    <button ref={button} className="btn-w32 h-6 px-2 py-0" aria-haspopup="dialog" aria-expanded={!!position}
      aria-controls={position ? id : undefined} title={`fwhm: ${formatFwhm(value)}° (2θ), simulated visualization only`}
      onClick={() => {
        setDraft(formatFwhm(value));
        const bounds = button.current!.getBoundingClientRect();
        setPosition(current => current ? null : { left: Math.max(4, Math.min(bounds.left, window.innerWidth - 284)), top: Math.max(4, Math.min(bounds.bottom + 3, window.innerHeight - 144)) });
      }}>fwhm</button>
    {position && createPortal(<form ref={panel} id={id} role="dialog" aria-label="Set fwhm"
      className="fixed z-[20000] w-[280px] max-w-[calc(100vw-8px)] rounded border border-stroke bg-white p-3 text-xs text-[#2f4052] shadow-lg" style={position}
      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); setPosition(null); button.current?.focus(); } }}
      onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node)) setPosition(null); }}
      onSubmit={event => {
        event.preventDefault();
        const next = Number(draft);
        if (!validVisualizationFwhm(next)) return;
        onChange(next); setPosition(null); button.current?.focus();
      }}>
      <label htmlFor={`${id}-input`} className="mb-2 block">fwhm [° 2θ] (0.001–1)</label>
      <p className="mb-2 text-text-dim">Simulated visualization; not instrument resolution.</p>
      <div className="flex items-center gap-2">
        <input ref={input} id={`${id}-input`} data-testid="pxrd-fwhm-input" aria-label="fwhm" type="number" required min={PXRD_FWHM_MIN} max={PXRD_FWHM_MAX} step="any"
          value={draft} onChange={event => setDraft(event.target.value)} className="h-7 w-24 rounded border border-stroke px-2" />
        <button type="submit" className="btn-w32 h-7 px-2">Apply</button>
      </div>
    </form>, document.body)}
  </>;
}
