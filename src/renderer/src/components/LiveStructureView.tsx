import React, { useMemo } from 'react';
import { storedStructureCif } from '../../../main/refinementSource';
import { cellEntry, displayedCell } from '../quickMatch';
import type { SimulatedPattern } from '../useSimulatedPatterns';
import JSmolViewer from './JSmolViewer';

export default function LiveStructureView({ phase }: { phase: SimulatedPattern }) {
  const input = phase.virtual?.input ?? phase.input;
  const { a, b, c, alpha, beta, gamma } = displayedCell(phase.quickMatch);
  const source = useMemo(() => {
    try {
      const entry = cellEntry(phase.entry, { a, b, c, alpha, beta, gamma });
      // Limit inline CIF data to single-line model values. Database labels can contain arbitrary text.
      entry.formula = '';
      if (typeof entry.space_group !== 'string' || !/^[A-Za-z0-9 /:_()+-]+$/.test(entry.space_group) ||
          /^(unk|unknown)$/i.test(entry.space_group.trim())) {
        entry.space_group = entry.sg_number === 1 ? 'P 1' : String(entry.sg_number);
      }
      const sites = input.atomSites.map((site, i) => ({
        ...site,
        site_label: /^[A-Za-z0-9_.+-]+$/.test(site.site_label ?? '') ? site.site_label : `Site${i + 1}`,
        type_symbol: (site.type_symbol ?? site.site_label)?.match(/^[A-Z][a-z]?/)?.[0] ?? null,
        u_iso_or_equiv: site.u_iso_or_equiv !== null && site.u_iso_or_equiv >= 0 ? site.u_iso_or_equiv : null,
        b_iso_or_equiv: site.b_iso_or_equiv !== null && site.b_iso_or_equiv >= 0 ? site.b_iso_or_equiv : null
      }));
      const symmetry = input.symmetryOperations.map((operation, index) => ({
        ...operation, operation_id: String(index + 1), operation_xyz: operation.operation_xyz.replace(/[\s()'"]/g, '')
      }));
      return { fileName: phase.entry.source_filename, text: storedStructureCif(entry, sites, symmetry, []) };
    } catch {
      return null;
    }
  }, [phase.entry, input, a, b, c, alpha, beta, gamma]);
  return <section aria-label="Live 3D structure" data-testid="live-structure-view"
    className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border border-stroke bg-white">
    <h2 className="shrink-0 truncate border-b border-stroke bg-[#eaf0f8] px-2 py-1.5 font-semibold"
      title={phase.virtual?.formula ?? phase.entry.formula}>3D · {phase.virtual?.formula ?? phase.entry.formula}</h2>
    <div className="grid min-h-0 flex-1">
      {source ? <JSmolViewer entry={phase.entry} atomSites={input.atomSites} source={source} />
        : <p role="status" className="p-2 text-text-dim">This phase could not be displayed as an inline structure.</p>}
    </div>
  </section>;
}
