import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { XRAY_WAVELENGTHS } from '../../../shared/refinement';

export default function WavelengthMenu({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const selected = XRAY_WAVELENGTHS.find(option => option.wavelength === value);
  useEffect(() => {
    if (!position) return;
    (menu.current?.querySelector('[aria-checked="true"]') as HTMLButtonElement | null)?.focus();
    const dismiss = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node) && !button.current?.contains(event.target as Node)) setPosition(null);
    };
    const close = () => setPosition(null);
    document.addEventListener('pointerdown', dismiss);
    window.addEventListener('resize', close);
    return () => { document.removeEventListener('pointerdown', dismiss); window.removeEventListener('resize', close); };
  }, [position]);
  return <>
    <button ref={button} className="btn-w32 h-6 px-2 py-0" aria-label="PXRD wavelength" aria-haspopup="menu"
      aria-expanded={!!position} aria-controls={position ? id : undefined}
      title={`${selected?.symbol ?? ''} (${value.toFixed(4)} Å) — applies to all simulated patterns`}
      onClick={() => {
        const bounds = button.current!.getBoundingClientRect();
        setPosition(current => current ? null : { left: Math.max(4, Math.min(bounds.left, window.innerWidth - 196)), top: Math.max(4, Math.min(bounds.bottom + 3, window.innerHeight - XRAY_WAVELENGTHS.length * 32 - 16)) });
      }}>λ ▾</button>
    {position && createPortal(<div ref={menu} id={id} role="menu" aria-label="Wavelength options"
      className="fixed z-[20000] w-48 max-h-[80vh] overflow-y-auto rounded border border-stroke bg-white py-1 text-xs text-[#2f4052] shadow-lg"
      style={position} onKeyDown={event => {
        const items = Array.from(event.currentTarget.querySelectorAll('button'));
        const index = items.indexOf(document.activeElement as HTMLButtonElement);
        if (event.key === 'Escape') { event.preventDefault(); setPosition(null); button.current?.focus(); }
        if (event.key === 'Tab') setPosition(null);
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); items[(index + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus(); }
      }}>
      {XRAY_WAVELENGTHS.map(option => <button key={option.symbol} role="menuitemradio" aria-checked={option.wavelength === value}
        className="block w-full px-3 py-2 text-left hover:bg-blue-50 focus:bg-blue-50 focus:outline-none"
        onClick={() => { onChange(option.wavelength); setPosition(null); button.current?.focus(); }}>
        <span className="inline-block w-4">{option.wavelength === value ? '✓' : ''}</span>{option.symbol} ({option.wavelength.toFixed(4)} Å)
      </button>)}
    </div>, document.body)}
  </>;
}
