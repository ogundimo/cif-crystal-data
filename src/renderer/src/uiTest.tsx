import React from 'react';
import App from './App';
import ReflectionStatus from './components/ReflectionStatus';
import RietxGuiWindow from './components/RietxGuiWindow';
import PlotExportWindow from './components/PlotExportWindow';
import { simulatedPatternsSnapshot } from '../../shared/plot';
import ReactDOM from 'react-dom/client';
import QuickSearchDialog from './components/QuickSearchDialog';
import ResultsWorkspace from './components/ResultsWorkspace';
import ImportProgressIndicator from './components/ImportProgressIndicator';
import type { EntryRow, SearchPageRequest, SearchPageResult } from '../../shared/types';
import syntheticCif from '../../parser/__fixtures__/synthetic-test.cif?raw';
import { DEFAULT_DISPERSION, validateDispersionPolicy } from '../../shared/dispersion';
import './index.css';

const gridRows: EntryRow[] = Array.from({ length: 10_000 }, (_, index) => ({
  id: index + 1,
  source_filename: `${index + 1}.cif`,
  formula: 'Fe1O1',
  cell_a: 0.1,
  cell_b: 0.2,
  cell_c: 0.3,
  cell_a_angstrom: 1,
  cell_b_angstrom: 2,
  cell_c_angstrom: 3,
  cell_angle_alpha: 90,
  cell_angle_beta: 90,
  cell_angle_gamma: 90,
  cell_volume: 6,
  sg_number: 1,
  space_group: 'P1',
  reference: `Reference ${index + 1}`,
  level_struct_studies: 'Complete structure determined',
  sample_type: index === 0 ? 'Sample crystal' : 'Powder',
  crystal_colour: index === 0 ? 'gray steel' : '',
  publ_title: `Synthetic structure report ${index + 1}`,
  citation_doi: '',
  database_code_ccdc: '',
  database_code_csd: '',
  database_code_icsd: '',
  journal_language: 'English',
  formula_units_z: 1,
  radiation_type: 'X-rays, Cu Ka',
  radiation_wavelength_angstrom: 1.54056,
  ...(new URLSearchParams(location.search).has('reflection-status-dense') && index === 0 ? {
    cell_a:.71,cell_b:.83,cell_c:.97,cell_a_angstrom:7.1,cell_b_angstrom:8.3,cell_c_angstrom:9.7,
    cell_angle_alpha:80,cell_angle_beta:90,cell_angle_gamma:110
  } : {})
}));

window.cifApi = {
  setRietxDispersion: async () => ({ok:true}),
  startRietxGui: async () => ({url:'',folder:''}),
  reopenRietxGui: async () => ({error:{message:'No saved test session.',details:''}}),
  onRietxGuiExit: () => () => undefined,
  rietxFileAction: async () => null,
  rietxGuiPlot: async () => {throw new Error('No GUI session');},
  openRefinementWindow: async () => undefined,
  importRefinementCheckpoint: async () => null,
  importDroppedExperimental: async () => { throw new Error('Invalid dropped file'); },
  importExperimental: async () => null,
  getExperimental: async () => { throw new Error('No experimental fixture selected'); },
  refinementEngineStatus: async () => ({ available: false }),
  runRefinement: async () => { throw new Error('No refinement engine in UI fixtures'); },
  cancelRefinement: async () => undefined,
  openRefinementOutput: async () => undefined,
  onRefinementProgress: () => () => undefined,
  getAllEntries: async () => [],
  getEntryCount: async () => 0,
  getAtomSites: async (entryId) => [{
    id: entryId,
    entry_id: entryId,
    site_order: 0,
    type_symbol: 'Sb',
    site_label: `Sb${entryId}`,
    symmetry_multiplicity: 4,
    wyckoff_symbol: 'c',
    fract_x: 0.0286,
    fract_y: 0.25,
    fract_z: 0.394,
    occupancy: 1,
    u_iso_or_equiv: 0.0063,
    b_iso_or_equiv: 0.5
  }],
  getDiffractionInput: async (entryId) => ({
    atomSites: [{
      id: entryId,
      entry_id: entryId,
      site_order: 0,
      type_symbol: 'Sb',
      site_label: `Sb${entryId}`,
      symmetry_multiplicity: 1,
      wyckoff_symbol: 'a',
      fract_x: 0,
      fract_y: 0,
      fract_z: 0,
      occupancy: 1,
      u_iso_or_equiv: 0.0063,
      b_iso_or_equiv: 0.5
    }],
    symmetryOperations: [{
      id: entryId,
      entry_id: entryId,
      operation_order: 0,
      operation_id: '1',
      operation_xyz: 'x, y, z'
    }]
  }),
  getPublAuthors: async (entryId) => [
    { id: entryId, entry_id: entryId, author_order: 0, name: 'Doe, J.', address: 'Department of Chemistry, Example University, Springfield' },
    { id: entryId + 1, entry_id: entryId, author_order: 1, name: 'Roe, A.', address: null }
  ],
  getViewerSource: async (entryId) => ({ fileName: `${entryId}.cif`, text: syntheticCif }),
  getImportFolder: async () => null,
  exportCif: async () => ({ exported: false }),
  exportPxrd: async () => ({ exported: false }),
  resolvePublication: async () => ({ status: 'not-found' }),
  openExternal: async () => undefined,
  openManual: async () => undefined,
  openPlotExport: async () => undefined,
  getPlotExport: async () => { throw new Error('No export snapshot in this harness'); },
  savePlotExport: async () => null,
  search: async () => [],
  searchPage: async () => ({ rows: [], total: 0 }),
  restraints: async () => [],
  availableElements: async () => ['Na', 'Cl', 'Fe', 'O'],
  importCifFolder: async () => null,
  refreshCifFolder: async () => ({ importedCount: 0, skippedCount: 0, failures: [], total: 0 }),
  onImportProgress: () => () => undefined,
  clearCifs: async () => ({ cleared: false, deletedCount: 0 })
};

if(new URLSearchParams(location.search).has('hkl-virtual')){
 const fixture={workerStarts:0,refinements:[] as unknown[],exports:[] as unknown[]};Object.assign(window,{virtualUi:fixture});
 for(const row of gridRows){Object.assign(row,{formula:'EuO',cell_a:.4,cell_b:.5,cell_c:.6,cell_a_angstrom:4,cell_b_angstrom:5,cell_c_angstrom:6,formula_units_z:1});}
 const NativeWorker=window.Worker;window.Worker=class extends NativeWorker {constructor(url:string|URL,options?:WorkerOptions){super(url,options);fixture.workerStarts++;}};
 window.cifApi.getDiffractionInput=async entryId=>({atomSites:[{id:1,entry_id:entryId,site_order:0,type_symbol:'Eu',site_label:'Eu1',symmetry_multiplicity:1,wyckoff_symbol:'a',fract_x:0,fract_y:0,fract_z:0,occupancy:1,u_iso_or_equiv:0,b_iso_or_equiv:0},{id:2,entry_id:entryId,site_order:1,type_symbol:'O',site_label:'O1',symmetry_multiplicity:1,wyckoff_symbol:'a',fract_x:.35,fract_y:0,fract_z:0,occupancy:1,u_iso_or_equiv:0,b_iso_or_equiv:0}],symmetryOperations:[{id:1,entry_id:entryId,operation_order:0,operation_id:'1',operation_xyz:'x,y,z'}]});
 window.cifApi.openPlotExport=async value=>{fixture.exports.push(value);};
 window.cifApi.openRefinementWindow=async(...args)=>{fixture.refinements.push(args);};
}

function UiTestApp() {
  const [selectedId, setSelectedId] = React.useState<number | null>(gridRows[0].id);
  const [structureEditing, setStructureEditing] = React.useState(false);

  return (
    <div className="flex h-screen flex-col">
    <ResultsWorkspace
      structureEditing={structureEditing}
      onStructureEditingChange={setStructureEditing}
      rows={gridRows}
      selectedId={selectedId}
      onSelect={(entry) => setSelectedId(entry.id)}
    />
    <div className="app-status flex gap-2 border-t border-stroke px-2.5 py-1 text-text-dim"><div className="min-w-0 flex-1 px-2 py-0.5"><ReflectionStatus normal="Fixture results loaded" /></div><div className="px-2 py-0.5">Ready</div></div>
    <div className="fixed left-2 top-2">
      <ImportProgressIndicator
        progress={{ processed: 800, total: 1_000, importedCount: 90, skippedCount: 700, failureCount: 10 }}
      />
    </div>
    <QuickSearchDialog open onClose={() => undefined} onSearch={filter => window.dispatchEvent(new CustomEvent('test-search', {detail:filter}))} />
    </div>
  );
}

const appRegressionMode = new URLSearchParams(location.search).has('app-regression');
if (appRegressionMode) {
  const regression = {
    requests: [] as SearchPageRequest[],
    pending: [] as Array<() => void>
  };
  Object.assign(window, { appRegression: regression });
  window.cifApi.searchPage = async (request) => {
    regression.requests.push(request);
    const result = { rows: gridRows.slice(request.offset, request.offset + request.limit), total: 1000 };
    if (request.offset === 0) return result;
    return new Promise<SearchPageResult>((resolve) => regression.pending.push(() => resolve(result)));
  };
}
const refinementPreparationMode = new URLSearchParams(location.search).has('refinement-preparation-error');
if (refinementPreparationMode) {
  window.cifApi.startRietxGui = async () => ({error:{message:'Unable to prepare Phase 2 for refinement. The generated CIF could not be read by the refinement engine. Location: line 89, column 40.',
    details:'Phase 2 (entry 12)\nCIF: temporary/phase-2.cif\nValueError: temporary/phase-2.cif:89:40: parse error\nDiagnostic log: temporary/cif-preflight.log',phase:2,entryId:12,line:89,column:40}});
}
// UI-only recovery fixtures. Scientific validation remains covered by the bundled-runtime tests.
const absorptionRecoveryMode = new URLSearchParams(location.search).has('dispersion-recovery');
if(absorptionRecoveryMode) {
  const params=new URLSearchParams(location.search);
  const fixture={
    requests:[] as Parameters<typeof window.cifApi.startRietxGui>[0][],
    policyUpdates:[] as Parameters<typeof window.cifApi.setRietxDispersion>[0][],
    currentPolicy:structuredClone(DEFAULT_DISPERSION),
    nextFailure:null as import('../../shared/refinementPreparation').RefinementPreparationFailure|null,
    savedData:{entryIds:[11,12],experimentalId:'test',points:[[10,1],[20,2]],history:['existing history'],checkpoint:'existing checkpoint'}
  };
  Object.assign(window,{dispersionRecoveryFixture:fixture});
  window.cifApi.startRietxGui=async input=>{
    fixture.requests.push(structuredClone(input));
    if(fixture.nextFailure){const failure=fixture.nextFailure;fixture.nextFailure=null;return {error:failure};}
    if(params.get('case')==='software-error')return {error:{message:'Unable to open refinement.',details:'Traceback: retained technical software-error fixture'}};
    const policy=validateDispersionPolicy(input.dispersion??DEFAULT_DISPERSION);
    if(params.get('case')!=='unaffected' && input.method==='rietveld' && policy.mode==='table')return {error:{
      kind:'dispersion',message:'Rietveld refinement requires special treatment of anomalous scattering at the selected X-ray energy.',
      calculatedEligible:params.get('case')!=='multi-line',
      details:'Retained dispersion-preflight.log: the atomic-table interval crosses an absorption edge. Original CIF and refinement inputs are unchanged.',
      issues:[{phase:2,phaseName:params.get('edge-phase')||'B₂Eu₆S₁₄Si₂',element:params.get('edge-element')||'Eu',line:1,
        wavelength:input.wavelength,energyKeV:Number(params.get('edge-energy'))||8.0478,reason:'The tabulated interval contains an absorption edge; interpolation is unsafe.'}]
    }};
    fixture.currentPolicy=structuredClone(policy);
    return {url:location.origin+'/ui-test.html',folder:'temporary/valid'};
  };
  window.cifApi.setRietxDispersion=async policy=>{
    if(policy){fixture.currentPolicy=validateDispersionPolicy(policy);fixture.policyUpdates.push(structuredClone(policy));}
    return {ok:true,policy:fixture.currentPolicy,warnings:[]};
  };
}
const exportRegressionMode = new URLSearchParams(location.search).has('export-regression');
if (exportRegressionMode) {
  window.cifApi.getPlotExport = async () => simulatedPatternsSnapshot(Array.from({length:5},(_,i)=>({label:`Formula ${i+1}`,color:['#0000ff','#16803c','#9333ea','#c76b00','#0891b2'][i],profile:[{twoTheta:5,intensity:0},{twoTheta:20+i*10,intensity:100},{twoTheta:80,intensity:0}]})),{name:'experiment.xy',points:[{twoTheta:5,intensity:10},{twoTheta:45,intensity:70},{twoTheta:80,intensity:20}]});
  window.cifApi.savePlotExport = async (design) => { Object.assign(window,{savedExportDesign:design}); return 'test.svg'; };
}
ReactDOM.createRoot(document.getElementById('root')!).render(refinementPreparationMode || absorptionRecoveryMode ? <RietxGuiWindow /> : exportRegressionMode ? <PlotExportWindow /> : appRegressionMode ? <App /> : <UiTestApp />);


