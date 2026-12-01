import React, { useEffect, useState } from 'react';
import type { AtomSiteRow, EntryRow, PublAuthorRow } from '../../../shared/types';
import { hasValidCell, hasValidSites } from '../../../shared/structureEligibility';
import JSmolViewer from './JSmolViewer';
import PublicationReference from './PublicationReference';

interface Props {
  entry: EntryRow;
  viewerEnabled?: boolean;
}

export default function CompoundInfoPanel({ entry, viewerEnabled = true }: Props) {
  const [activeTab, setActiveTab] = useState<'data' | 'structure'>('data');
  const [structureOpened, setStructureOpened] = useState(false);
  function selectTab(tab: 'data' | 'structure') {
    if(tab === 'structure' && !canVisualize) return;
    setActiveTab(tab);
    if(tab === 'structure') setStructureOpened(true);
  }
  const [loadedEntryId,setLoadedEntryId]=useState<number|null>(null);
  const [atomSites, setAtomSites] = useState<AtomSiteRow[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const canVisualize = loadedEntryId === entry.id && status === 'ready' && hasValidCell(entry) && hasValidSites(atomSites) && !!entry.space_group;
  useEffect(() => { if(!canVisualize) {setActiveTab('data');setStructureOpened(false);} }, [canVisualize,entry.id]);
  const [authors, setAuthors] = useState<PublAuthorRow[]>([]);
  const [authorStatus, setAuthorStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    let active = true;
    setAtomSites([]);
    setStatus('loading');
    window.cifApi.getAtomSites(entry.id).then(
      (sites) => {
        if (!active) return;
        setLoadedEntryId(entry.id);
        setAtomSites(sites);
        setStatus('ready');
      },
      () => {
        if (active) setStatus('error');
      }
    );
    return () => {
      active = false;
    };
  }, [entry.id]);

  useEffect(() => {
    let active = true;
    setAuthors([]);
    setAuthorStatus('loading');
    window.cifApi.getPublAuthors(entry.id).then(
      (rows) => {
        if (!active) return;
        setAuthors(rows);
        setAuthorStatus('ready');
      },
      () => {
        if (active) setAuthorStatus('error');
      }
    );
    return () => {
      active = false;
    };
  }, [entry.id]);

  const displayNumber = (value: number | null): string =>
    value === null ? 'unk' : String(value);
  const metadata = [
    { label: 'Sample', value: entry.sample_type },
    { label: 'Color', value: entry.crystal_colour },
    {
      label: 'Unit-cell volume [Å³]',
      value: entry.cell_volume === null ? 'unk' : String(Number(entry.cell_volume.toFixed(4)))
    }
  ];
  const publication = [
    { label: 'Reference', value: entry.reference },
    { label: 'Publication link', value: <PublicationReference entry={entry} authors={authors} /> },
    { label: 'Language', value: entry.journal_language }
  ];
  const cellParameters = [
    { label: 'α [°]', value: displayNumber(entry.cell_angle_alpha) },
    { label: 'β [°]', value: displayNumber(entry.cell_angle_beta) },
    { label: 'γ [°]', value: displayNumber(entry.cell_angle_gamma) }
  ];

  return (
    <div id="compound-pane" className="flex h-full min-h-0 min-w-0 flex-col px-2">
      <div role="tablist" aria-label="CIF details and crystal structure" className="flex shrink-0 border-b border-stroke bg-[#edf3f8]"
        onKeyDown={event => {
          if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
          event.preventDefault();
          const next=event.key==='Home'?'data':event.key==='End'?'structure':activeTab==='data'?'structure':'data';
          selectTab(next);
          event.currentTarget.querySelector<HTMLButtonElement>(`#compound-tab-${next}`)?.focus();
        }}>
        {(['data','structure'] as const).map(tab => <button key={tab} id={`compound-tab-${tab}`} type="button" role="tab" disabled={tab==='structure' && !canVisualize}
          aria-selected={activeTab===tab} aria-controls={tab==='data'?'information-pane':'structure-pane'} tabIndex={activeTab===tab?0:-1}
          onClick={()=>selectTab(tab)} className={`px-5 py-1.5 text-sm border-b-2 ${activeTab===tab?'border-[#0067c0] bg-[#dcecf9] text-[#00549d]':'border-transparent hover:bg-[#e2eaf2]'}`}>
          {tab==='data'?'Data':'Structure'}
        </button>)}
      </div>
      <section
        id="information-pane"
        role="tabpanel" aria-labelledby="compound-tab-data" hidden={activeTab!=='data'}
        data-testid="compound-info-panel"
        className="min-h-0 min-w-0 flex-1 overflow-auto border border-stroke bg-[#f1f3f5]"
      >
        <table data-testid="compound-sample-metadata" className="w-full border-collapse border-b-2 border-[#b9c7d5] bg-white text-xs">
          <caption className="info-section-label">Sample details</caption>
          <tbody>
            {metadata.map((field) => (
              <tr key={field.label} data-info-field={field.label}>
                <th className="w-40 border-b border-r border-[#c8d2dc] bg-[#dfe8f1] px-2 py-1 text-left font-semibold text-[#2f4052]">
                  {field.label}
                </th>
                <td className="border-b border-[#d8dee5] bg-white px-2 py-1 font-medium text-[#202020]">{field.value || 'unk'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <table data-testid="cell-parameters-table" className="mt-1.5 w-full min-w-[15rem] border-collapse border-y-2 border-[#b9c7d5] bg-white text-xs">
          <caption className="info-section-label">Cell angles</caption>
          <thead>
            <tr>
              {cellParameters.map((field) => (
                <th
                  key={field.label}
                  className="border-b border-r border-[#c8d2dc] bg-[#dfe8f1] px-2 py-1 text-left font-semibold text-[#2f4052]"
                >
                  {field.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              {cellParameters.map((field) => (
                <td key={field.label} className="border-b border-r border-[#d8dee5] bg-[#f8fafc] px-2 py-1 font-medium text-[#202020]">
                  {field.value || 'unk'}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
        <table data-testid="atom-sites-table" className="mt-1.5 w-full min-w-[34rem] border-collapse border-y-2 border-[#b9c7d5] bg-white text-xs">
          <caption className="info-section-label">Atomic sites</caption>
          <thead>
            <tr>
              {['Elements', 'Site', 'Wyck.', 'x', 'y', 'z', 'Occ.'].map((heading) => (
                <th
                  key={heading}
                  title={{ 'Wyck.': 'Wyckoff multiplicity and letter', 'Occ.': 'Site occupancy', x: 'Fractional coordinate x', y: 'Fractional coordinate y', z: 'Fractional coordinate z' }[heading] ?? heading}
                  className={`sticky top-0 z-[1] border-b border-r border-[#b9c7d5] bg-[#d7e3ee] px-2 py-1 text-left font-semibold text-[#26384a] ${['x', 'y', 'z'].includes(heading) ? 'italic' : ''}`}
                >
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {status === 'loading' ? (
              <tr><td colSpan={7} className="px-3 py-2 text-text-dim">Loading atomic sites…</td></tr>
            ) : status === 'error' ? (
              <tr><td colSpan={7} className="px-3 py-2 text-[#c42b1c]">Could not load atomic sites.</td></tr>
            ) : atomSites.length === 0 ? (
              <tr><td colSpan={7} className="px-3 py-2 text-text-dim">unk — No atomic-site data available.</td></tr>
            ) : (
              atomSites.map((site, index) => (
                <tr key={site.id} className={index % 2 === 1 ? 'bg-[#f2f6fa]' : 'bg-white'}>
                  <td className="border-b border-r border-[#eeeeee] px-2 py-1">{site.type_symbol ?? 'unk'}</td>
                  <td className="border-b border-r border-[#eeeeee] px-2 py-1">{site.site_label ?? 'unk'}</td>
                  <td className="border-b border-r border-[#eeeeee] px-2 py-1">
                    {site.symmetry_multiplicity === null && !site.wyckoff_symbol ? 'unk' : site.symmetry_multiplicity ?? ''}<span className="italic">{site.wyckoff_symbol ?? ''}</span>
                  </td>
                  <td className="border-b border-r border-[#eeeeee] px-2 py-1">{displayNumber(site.fract_x)}</td>
                  <td className="border-b border-r border-[#eeeeee] px-2 py-1">{displayNumber(site.fract_y)}</td>
                  <td className="border-b border-r border-[#eeeeee] px-2 py-1">{displayNumber(site.fract_z)}</td>
                  <td className="border-b border-[#eeeeee] px-2 py-1">{displayNumber(site.occupancy)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        <table data-testid="publication-table" className="mt-5 w-full min-w-[34rem] border-collapse border-y-2 border-[#b9c7d5] bg-white text-xs">
          <caption className="info-section-label">Publication</caption>
          <tbody>
            {publication.map((field) => (
              <tr key={field.label} data-info-field={field.label}>
                <th className="w-40 border-b border-r border-[#c8d2dc] bg-[#dfe8f1] px-2 py-1 text-left align-top font-semibold text-[#2f4052]">
                  {field.label}
                </th>
                <td className="border-b border-[#d8dee5] bg-white px-2 py-1 font-medium text-[#202020]">{field.value || 'unk'}</td>
              </tr>
            ))}
            <tr>
              <th className="w-40 border-b border-r border-[#c8d2dc] bg-[#dfe8f1] px-2 py-1 text-left align-top font-semibold text-[#2f4052]">
                Authors
              </th>
              <td className="border-b border-[#d8dee5] bg-white p-0 text-[#202020]">
                {authorStatus === 'loading' ? (
                  <span className="block px-2 py-1 text-text-dim">Loading authors…</span>
                ) : authorStatus === 'error' ? (
                  <span className="block px-2 py-1 text-[#c42b1c]">Could not load authors.</span>
                ) : authors.length === 0 ? (
                  <span className="block px-2 py-1 text-text-dim">No author data available.</span>
                ) : (
                  <table data-testid="publication-authors" className="w-full table-fixed border-collapse">
                    <thead>
                      <tr>
                        <th className="w-2/5 border-b border-r border-[#d8dee5] bg-[#edf2f6] px-2 py-1 text-left font-semibold text-[#2f4052]">
                          Name
                        </th>
                        <th className="border-b border-[#d8dee5] bg-[#edf2f6] px-2 py-1 text-left font-semibold text-[#2f4052]">
                          Organization / City
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {authors.map((author, index) => (
                        <tr key={author.id} className={index % 2 === 1 ? 'bg-[#f8fafc]' : 'bg-white'}>
                          <td className="border-b border-r border-[#eeeeee] px-2 py-1 align-top font-medium">
                            {author.name}
                          </td>
                          <td className="border-b border-[#eeeeee] px-2 py-1 align-top text-text-dim">
                            {author.address ?? ''}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </td>
            </tr>
          </tbody>
        </table>
      </section>
      <div id="structure-pane" role="tabpanel" aria-labelledby="compound-tab-structure" hidden={activeTab!=='structure'}
        className="min-h-0 min-w-0 flex-1" style={{display:activeTab==='structure'?'grid':'none'}}>
        {viewerEnabled && structureOpened && canVisualize && <JSmolViewer entry={entry} atomSites={atomSites} />}
      </div>
    </div>
  );
}
