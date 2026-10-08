import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export default function FwhmInput({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const [draft, setDraft] = useState(String(value));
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
      aria-controls={position ? id : undefined} title={`fwhm: ${value}° (2θ), applies to all simulated patterns`}
      onClick={() => {
        setDraft(String(value));
        const bounds = button.current!.getBoundingClientRect();
        setPosition(current => current ? null : { left: Math.max(4, Math.min(bounds.left, window.innerWidth - 216)), top: Math.max(4, Math.min(bounds.bottom + 3, window.innerHeight - 100)) });
      }}>fwhm</button>
    {position && createPortal(<form ref={panel} id={id} role="dialog" aria-label="Set fwhm"
      className="fixed z-[20000] rounded border border-stroke bg-white p-3 text-xs text-[#2f4052] shadow-lg" style={position}
      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); setPosition(null); button.current?.focus(); } }}
      onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node)) setPosition(null); }}
      onSubmit={event => {
        event.preventDefault();
        const next = Number(draft);
        if (!Number.isFinite(next) || next < 0.01 || next > 1) return;
        onChange(next); setPosition(null); button.current?.focus();
      }}>
      <label htmlFor={`${id}-input`} className="mb-2 block">fwhm (0.01–1)</label>
      <div className="flex items-center gap-2">
        <input ref={input} id={`${id}-input`} data-testid="pxrd-fwhm-input" aria-label="fwhm" type="number" required min="0.01" max="1" step="any"
          value={draft} onChange={event => setDraft(event.target.value)} className="h-7 w-24 rounded border border-stroke px-2" />
        <button type="submit" className="btn-w32 h-7 px-2">Apply</button>
      </div>
    </form>, document.body)}
  </>;
}
