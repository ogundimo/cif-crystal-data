import React, { useEffect, useRef, useState } from 'react';
import type { EntryRow, SearchSortColumn } from '../../../shared/types';
import { useLayoutPreference } from '../layoutPreferences';
import CompoundInfoPanel from './CompoundInfoPanel';
import PxrdPattern from './PxrdPattern';
import { useSimulatedPatterns } from '../useSimulatedPatterns';
import { useAutoMatch } from '../useAutoMatch';
import DataGrid, { type EmptyResultsMessage } from './DataGrid';
import LiveStructureView from './LiveStructureView';

interface Props {
  structureEditing: boolean;
  onStructureEditingChange: (editing: boolean, destination?: 'results') => void;
  searchRevision?: number;
  automaticMatch?: boolean;
  loadMatchCandidates?: (signal: AbortSignal) => Promise<EntryRow[]>;
  searchPanel?: React.ReactNode;
  searchOpen?: boolean;
  emptyMessage?: EmptyResultsMessage;
  rows: EntryRow[];
  selectedId: number | null;
  onSelect: (entry: EntryRow) => void;
  totalRows?: number;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  onSortChange?: (column?: SearchSortColumn, direction?: 'asc' | 'desc') => void;
  sortColumn?: SearchSortColumn;
  sortDirection?: 'asc' | 'desc';
}
const validPercent = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 10 && value <= 90;

export default function ResultsWorkspace({ structureEditing, onStructureEditingChange, searchRevision = 0, automaticMatch=false, loadMatchCandidates, searchPanel, searchOpen = false, emptyMessage, rows, selectedId, onSelect, totalRows, loadingMore, onLoadMore, onSortChange, sortColumn, sortDirection }: Props) {
  const workspaceRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const simulationState = useSimulatedPatterns();
  const [editorHost, setEditorHost] = useState<HTMLDivElement | null>(null);
  const editingPhase = simulationState.patterns.find(pattern => pattern.id === simulationState.activeId) ?? simulationState.patterns[0];
  const matching = useAutoMatch(rows, totalRows ?? rows.length, simulationState, searchRevision, loadMatchCandidates, automaticMatch);
  const [selectionRevision, setSelectionRevision] = useState(0);
  const [searchHeight, setSearchHeight] = useLayoutPreference('search-height-v4', 50, validPercent);
  const [resultsHeight, setResultsHeight] = useLayoutPreference('results-height-v3', 50, validPercent);
  const [tableWidth, setTableWidth] = useLayoutPreference('table-width-v4-tabs', 50, validPercent);
  const height = searchOpen ? searchHeight : resultsHeight;
  const setHeight = searchOpen ? setSearchHeight : setResultsHeight;
  const selectedEntry = matching.rows.find(entry => entry.id === selectedId) ?? matching.rows[0];
  const handledRanking=useRef<typeof matching.ranking>();
  useEffect(()=>{
    if(!automaticMatch||!matching.ranking||handledRanking.current===matching.ranking)return;
    handledRanking.current=matching.ranking;
    const best=matching.rows.find(row=>{
      const score=matching.scores.get(row.id);
      return score&&!score.ineligible&&!score.error&&simulationState.reflectionCache.peek(row,simulationState.wavelength)?.peaks.length;
    });
    if(best){onSelect(best);setSelectionRevision(value=>value+1);}
  },[automaticMatch,matching.ranking,matching.rows,matching.scores,onSelect,simulationState.reflectionCache,simulationState.wavelength]);
  const awaitingAutomaticSelection=automaticMatch && !!matching.dataset && selectedId===null;
  const drag = useRef<{ origin: number; value: number } | null>(null);
  function divider(vertical: boolean) {
    const value = vertical ? tableWidth : height;
    const setValue = vertical ? setTableWidth : setHeight;
    const reset = () => setValue(50);
    const resize = (delta: number, initial: number) => {
      const extent = vertical ? topRef.current?.clientWidth : workspaceRef.current?.clientHeight;
      if (extent) setValue(Math.max(10, Math.min(90, initial + delta / extent * 100)));
    };
    return <div role="separator" data-resize-handle="true" aria-label={vertical ? 'Resize search table and sample details' : 'Resize upper area and PXRD pattern'}
      aria-orientation={vertical ? 'vertical' : 'horizontal'} aria-valuemin={10} aria-valuemax={90} aria-valuenow={Math.round(value)} tabIndex={0}
      title="Drag or use arrow keys to resize · Enter or double-click to reset"
      className={`touch-none select-none bg-[#eeeeee] hover:bg-[#dddddd] ${vertical ? 'cursor-col-resize border-x' : 'cursor-row-resize border-y'}`}
      onDoubleClick={reset} onKeyDown={event => {
        if(event.key === 'Enter') {event.preventDefault(); reset();}
        if ([vertical ? 'ArrowLeft' : 'ArrowUp', vertical ? 'ArrowRight' : 'ArrowDown'].includes(event.key)) {
          event.preventDefault(); resize(event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 16 : -16, value);
        }
      }}
      onPointerDown={event => {drag.current = {origin: vertical ? event.clientX : event.clientY, value}; event.currentTarget.setPointerCapture(event.pointerId);}}
      onPointerMove={event => {if(drag.current) resize((vertical ? event.clientX : event.clientY)-drag.current.origin, drag.current.value);}}
      onPointerUp={event => {drag.current=null; event.currentTarget.releasePointerCapture(event.pointerId);}}
      onPointerCancel={() => {drag.current=null;}} />;
  }
  return <div ref={workspaceRef} data-testid="results-workspace" className="grid min-h-0 flex-1 pb-2"
    style={{gridTemplateRows:`minmax(0, ${height}fr) 6px minmax(0, ${100-height}fr)`}}>
    <div ref={topRef} className={structureEditing ? 'hidden' : 'grid min-h-0 min-w-0 overflow-hidden'} style={{gridTemplateColumns:searchOpen ? undefined : `minmax(0, ${tableWidth}fr) 6px minmax(0, ${100-tableWidth}fr)`}}>
      <div className={searchOpen ? 'min-h-0 min-w-0' : 'hidden'}>{searchPanel}</div>
      {!searchOpen && <>
        <div id="results-band" className="flex min-h-0 min-w-0 flex-col overflow-hidden">
          <div className="mx-2 mt-2 flex shrink-0 flex-wrap items-center gap-2 text-xs text-[#2f4052]">
            {!automaticMatch&&<button className="btn-w32 h-6 px-2 py-0" disabled={!matching.dataset || !rows.length || matching.busy || loadingMore}
              title="Compare all search candidates with the experimental pattern. Match measures similarity, not proof of phase identity."
              onClick={() => void matching.start()}>Auto Match</button>}
            {simulationState.experiments.length > 1 && <select aria-label="Auto Match experimental pattern" className="h-6 max-w-48 border border-stroke"
              value={matching.dataset?.id} onChange={e=>matching.setDatasetId(e.target.value)}>
              {simulationState.experiments.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
            </select>}
            {matching.busy && <><span role="status">{automaticMatch?'Matching…':matching.progress}</span><button className="btn-w32 h-6 px-2" onClick={matching.cancel}>Cancel</button></>}
            {matching.ranking&&!matching.ranking.results.some(result=>!result.ineligible&&!result.error)&&<span>No eligible structures with calculated reflections to match.</span>}
            {matching.ranking && <span role="status" title="Pattern similarity is not proof of phase identity.">{matching.ranking.stats.candidates} candidates ranked{matching.ranking.results.length > matching.ranking.stats.candidates ? `; ${matching.ranking.results.length-matching.ranking.stats.candidates} N/A` : ''}</span>}
            {simulationState.patterns.some(p=>p.virtual)&&<span className="text-amber-900">Database rankings exclude virtual edits.</span>}
            {matching.error && <span role="alert" className="text-red-700">{matching.error}</span>}
            {!matching.dataset && <span>Import an experimental PXRD pattern to match.</span>}
          </div>
          <DataGrid rows={matching.rows} matchScores={matching.scores} emptyMessage={emptyMessage} selectedId={selectedEntry?.id}
            onSelect={entry => {setSelectionRevision(value => value + 1); onSelect(entry);}}
            totalRows={matching.ranking ? matching.rows.length : totalRows} loadingMore={loadingMore} onLoadMore={matching.ranking ? undefined : onLoadMore}
            onSortChange={onSortChange && !(automaticMatch&&matching.dataset) ? (column, direction) => {matching.clear();onSortChange(column, direction);} : undefined} sortColumn={matching.ranking ? undefined : sortColumn} sortDirection={sortDirection} />
        </div>
        {divider(true)}
        {selectedEntry ? <CompoundInfoPanel entry={selectedEntry} viewerEnabled={!structureEditing} /> : <div className="p-4 text-text-dim">Select a search result to see sample details and its crystal structure.</div>}
      </>}
    </div>
    <div data-testid="structure-editing-workspace" aria-label="Structure Editing Mode"
      className={structureEditing ? 'grid min-h-0 grid-cols-[minmax(0,66fr)_minmax(0,34fr)] gap-2 overflow-hidden px-2 pt-2' : 'hidden'}>
      <div ref={setEditorHost} aria-label="Integrated structure editor" className="min-h-0 min-w-0 rounded-lg border border-stroke bg-white">
        <p className="p-3 text-text-dim [&:has(+*)]:hidden">The structure editor is open in a separate window.</p>
      </div>
      {structureEditing && editingPhase && <LiveStructureView phase={editingPhase} />}
    </div>
    {divider(false)}
    <div id="pxrd-band" className="grid min-h-0 min-w-0 px-2">
      <PxrdPattern entry={awaitingAutomaticSelection?undefined:selectedEntry} simulationState={simulationState} selectionRevision={selectionRevision} matchResults={matching.scores}
        structureEditing={structureEditing} onStructureEditingChange={onStructureEditingChange} editorHost={editorHost} />
    </div>
  </div>;
}

