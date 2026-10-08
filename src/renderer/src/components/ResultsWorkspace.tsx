import React, { useRef, useState } from 'react';
import type { EntryRow, SearchSortColumn } from '../../../shared/types';
import { useLayoutPreference } from '../layoutPreferences';
import CompoundInfoPanel from './CompoundInfoPanel';
import PxrdPattern from './PxrdPattern';
import { useSimulatedPatterns } from '../useSimulatedPatterns';
import DataGrid, { type EmptyResultsMessage } from './DataGrid';

interface Props {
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

export default function ResultsWorkspace({ searchPanel, searchOpen = false, emptyMessage, rows, selectedId, onSelect, totalRows, loadingMore, onLoadMore, onSortChange, sortColumn, sortDirection }: Props) {
  const workspaceRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const simulationState = useSimulatedPatterns();
  const [selectionRevision, setSelectionRevision] = useState(0);
  const [searchHeight, setSearchHeight] = useLayoutPreference('search-height-v4', 50, validPercent);
  const [resultsHeight, setResultsHeight] = useLayoutPreference('results-height-v3', 50, validPercent);
  const [tableWidth, setTableWidth] = useLayoutPreference('table-width-v3', 100 * 40 / 95, validPercent);
  const height = searchOpen ? searchHeight : resultsHeight;
  const setHeight = searchOpen ? setSearchHeight : setResultsHeight;
  const selectedEntry = rows.find(entry => entry.id === selectedId) ?? rows[0];
  const drag = useRef<{ origin: number; value: number } | null>(null);
  function divider(vertical: boolean) {
    const value = vertical ? tableWidth : height;
    const setValue = vertical ? setTableWidth : setHeight;
    const reset = () => setValue(vertical ? 100 * 40 / 95 : 50);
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
    <div ref={topRef} className="grid min-h-0 min-w-0 overflow-hidden" style={{gridTemplateColumns:searchOpen ? undefined : `minmax(0, ${tableWidth}fr) 6px minmax(0, ${100-tableWidth}fr)`}}>
      <div className={searchOpen ? 'min-h-0 min-w-0' : 'hidden'}>{searchPanel}</div>
      {!searchOpen && <>
        <div id="results-band" className="flex min-h-0 min-w-0 overflow-hidden">
          <DataGrid rows={rows} emptyMessage={emptyMessage} selectedId={selectedEntry?.id}
            onSelect={entry => {setSelectionRevision(value => value + 1); onSelect(entry);}}
            totalRows={totalRows} loadingMore={loadingMore} onLoadMore={onLoadMore}
            onSortChange={onSortChange} sortColumn={sortColumn} sortDirection={sortDirection} />
        </div>
        {divider(true)}
        {selectedEntry ? <CompoundInfoPanel entry={selectedEntry} /> : <div className="p-4 text-text-dim">Select a search result to see sample details and its crystal structure.</div>}
      </>}
    </div>
    {divider(false)}
    <div id="pxrd-band" className="grid min-h-0 min-w-0 px-2">
      <PxrdPattern entry={selectedEntry} simulationState={simulationState} selectionRevision={selectionRevision} />
    </div>
  </div>;
}

