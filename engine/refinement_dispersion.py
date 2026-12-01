"""Explicit source policies and preflight using the bundled RietX resolvers."""
import copy
import json
import math
from pathlib import Path
from rietx.crystallography.dispersion import resolve, dispersion, near_edge, normalize_element
from rietx.crystallography.attenuation import _HC_EV_ANGSTROM
from rietx.schemas.instrument import Dispersion

KEY = 'xraySuiteDispersion'
CALCULATED_TABLE = 'gemmi_cromer_liberman'
APPROXIMATION = 'Anomalous dispersion is neglected for the entire source (f = f0). This changes calculated intensities and may affect refined structural parameters.'

class DispersionPreparationError(ValueError):
    def __init__(self, failure):
        self.failure = failure
        super().__init__(failure['message'])

def validate_policy(policy=None):
    policy = copy.deepcopy(policy if policy is not None else {'mode':'table','overrides':[]})
    if not isinstance(policy,dict) or set(policy)-{'mode','overrides'} or policy.get('mode') not in ('table','measured','neglect','calculated'):
        raise ValueError('Select a supported anomalous dispersion policy.')
    items=policy.get('overrides',[])
    if not isinstance(items,list) or len(items)>118:
        raise ValueError('Measured dispersion overrides must be a list.')
    if policy['mode']!='measured' and items:
        raise ValueError('Measured values require the measured dispersion policy.')
    if policy['mode']=='measured' and not items:
        raise ValueError('Supply measured f-prime/f-double-prime values, wavelengths and provenance.')
    seen=set()
    for item in items:
        if not isinstance(item,dict) or set(item)!={'element','fp','fpp','wavelengths','provenance'}:
            raise ValueError('Each measured override requires element, fp, fpp, wavelengths (angstroms), and provenance.')
        element=item['element']
        if not isinstance(element,str) or normalize_element(element)!=element or element in seen:
            raise ValueError('Measured override elements must be distinct bare element symbols.')
        import gemmi
        if gemmi.Element(element).atomic_number < 1:raise ValueError('Measured overrides require real element symbols.')
        seen.add(element)
        for key in ('fp','fpp'):
            value=item[key]
            if isinstance(value,bool) or not isinstance(value,(int,float)) or not math.isfinite(value) or (key=='fpp' and value<0):
                raise ValueError('Measured fp/fpp must be finite numbers; fpp must be nonnegative.')
        waves=item['wavelengths']
        if not isinstance(waves,list) or not waves or len(waves)>32 or any(isinstance(w,bool) or not isinstance(w,(int,float)) or not math.isfinite(w) or w<=0 for w in waves):
            raise ValueError('Identify every applicable source wavelength in angstroms.')
        if not isinstance(item['provenance'],str) or not item['provenance'].strip() or len(item['provenance'])>2000:
            raise ValueError('Measured dispersion values require identifiable provenance.')
        item['provenance']=item['provenance'].strip()
    policy['overrides']=items
    return policy

def active_wavelengths(instrument):
    # The pinned forward model guards every declared line, even one whose
    # current weight is zero. Use its exact line set rather than a new filter.
    return tuple(float(line.wavelength.value) for line in instrument.source.lines)

def measured_map(policy, wavelengths):
    values={}
    for item in policy['overrides']:
        declared=item['wavelengths']
        if len(declared)!=len(wavelengths) or any(not any(math.isclose(a,b,rel_tol=0,abs_tol=1e-9) for b in declared) for a in wavelengths):
            raise ValueError(f"{item['element']} measured override does not cover every active source wavelength. Revalidate measured data after a source change.")
        values[item['element']]=(item['fp'],item['fpp'])
    return values

def configure_source(instrument, policy=None):
    policy=validate_policy(policy)
    if instrument.source.kind!='xray_cw':
        if policy['mode']!='table':raise ValueError('Anomalous dispersion options apply to X-ray sources only.')
        return policy
    if policy['mode']=='neglect':instrument.source.dispersion=None
    elif policy['mode']=='calculated':instrument.source.dispersion=Dispersion(table=CALCULATED_TABLE)
    else:
        values=measured_map(policy,active_wavelengths(instrument))
        instrument.source.dispersion=Dispersion(overrides=values)
    return policy

def preflight(structure,instrument,mode,policy=None,folder=None):
    policy=validate_policy(policy)
    report={'mode':mode,'policy':policy,'wavelengthsAngstrom':list(active_wavelengths(instrument)),
            'issues':[],'warnings':[],'runtime':'rietx 1.4.0'}
    waves=tuple(report['wavelengthsAngstrom'])
    if not waves:raise ValueError('The X-ray source has no active emission lines.')
    if instrument.source.kind=='xray_cw' and (instrument.source.dispersion is None)!=(policy['mode']=='neglect'):
        raise ValueError('The source dispersion model and explicitly selected policy disagree.')
    source_dispersion=getattr(instrument.source,'dispersion',None)
    calculated=source_dispersion is not None and source_dispersion.table==CALCULATED_TABLE
    if calculated!=(policy['mode']=='calculated'):
        raise ValueError('The source dispersion model and explicitly selected policy disagree.')
    if policy['mode']=='neglect':report['warnings'].append(APPROXIMATION)
    if mode=='rietveld' and calculated:
        import gemmi
        from rietx.crystallography.dispersion import resolve_calculated, validate_calculated_source
        validate_calculated_source(instrument)
        energy=gemmi.hc/waves[0]
        report['calculation']={'method':'Cromer–Liberman','library':'Gemmi','version':gemmi.__version__,
                               'energyEV':energy,'factors':{}}
        report['warnings'].append('Theoretical atomic factors for a fixed single-line energy. Near-edge fine structure and source bandwidth are not modeled.')
        for index,phase in enumerate(structure.phases):
            for label in dict.fromkeys(atom.species for atom in phase.atoms):
                try:
                    value=resolve_calculated([label],waves)[label]
                    report['calculation']['factors'][normalize_element(label)]={'fp':value.real,'fpp':value.imag}
                except (ValueError,KeyError) as error:
                    report['issues'].append({'phase':index+1,'phaseName':phase.name,'element':label,
                                             'line':1,'wavelength':waves[0],'energyKeV':energy/1000,'reason':str(error)})
    elif mode=='rietveld' and instrument.source.kind=='xray_cw' and source_dispersion is not None:
        overrides=measured_map(policy,waves)
        actual=instrument.source.dispersion.overrides
        if actual!=overrides:raise ValueError('Measured source overrides require matching wavelength information and provenance.')
        for index,phase in enumerate(structure.phases):
            species=list(dict.fromkeys(atom.species for atom in phase.atoms))
            for label in species:
                element=normalize_element(label)
                # Check every line, then the same cross-line guard used by compile_model.
                faults=[]
                if element not in overrides:
                    for line,lam in enumerate(waves):
                        try:dispersion(element,lam)
                        except (ValueError,KeyError) as error:
                            faults.append({'line':line+1,'wavelength':lam,'energyKeV':_HC_EV_ANGSTROM/lam/1000,'reason':str(error)})
                        try:edge=near_edge(element,lam)
                        except KeyError:edge=None  # The authoritative lookup failure is already recorded above.
                        if edge is not None:report['warnings'].append(f"Phase {index+1} ({phase.name}), {element}: line {line+1} is within the runtime's 50 eV near-edge advisory window; prefer measured dispersion data.")
                if not faults:
                    try:resolve([label],waves,overrides)
                    except (ValueError,KeyError) as error:faults.append({'line':None,'wavelength':waves[0],'energyKeV':_HC_EV_ANGSTROM/waves[0]/1000,'reason':str(error)})
                report['issues'].extend({'phase':index+1,'phaseName':phase.name,'element':element,**fault} for fault in faults)
    if folder is not None:
        folder=Path(folder);folder.mkdir(parents=True,exist_ok=True)
        (folder/'dispersion-policy.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
        with (folder/'dispersion-preflight.log').open('a',encoding='utf-8') as log:log.write(json.dumps(report,ensure_ascii=False)+'\n')
    if report['issues']:
        elements=', '.join(dict.fromkeys(i['element'] for i in report['issues']))
        first=report['issues'][0]
        message=f"Rietveld refinement requires special treatment of {elements} anomalous scattering at the selected X-ray energy."
        details='\n\n'.join(f"Phase {i['phase']} ({i['phaseName']}), {i['element']}, line {i['line'] or 'combination'}: {i['energyKeV']:.4f} keV / {i['wavelength']:.6f} A\n{i['reason']}" for i in report['issues'])
        eligible=policy['mode']!='calculated' and calculated_eligible(structure,instrument)
        raise DispersionPreparationError({'kind':'dispersion','message':message,'details':details,'phase':first['phase'],'issues':report['issues'],
                                          'calculatedEligible':eligible})
    return report

def calculated_eligible(structure,instrument):
    if instrument.source.kind!='xray_cw' or len(active_wavelengths(instrument))!=1:
        return False
    candidate=copy.deepcopy(instrument)
    try:
        policy=configure_source(candidate,{'mode':'calculated'})
        preflight(structure,candidate,'rietveld',policy)
    except (ValueError,KeyError):
        return False
    return True

def annotate_export(path,report):
    path=Path(path)
    sidecar=path.with_name(path.name+'.dispersion.json')
    sidecar.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    text=json.dumps(report,ensure_ascii=True)
    if path.suffix.lower()=='.cif':
        with path.open('a',encoding='utf-8') as out:out.write('\n# X-ray Suite dispersion policy: '+text+'\n')
    elif path.suffix.lower() in ('.txt','.html'):
        with path.open('a',encoding='utf-8') as out:out.write(('\n<!-- '+__import__('html').escape(text)+' -->\n') if path.suffix.lower()=='.html' else '\nX-ray Suite dispersion policy: '+text+'\n')

def install_session(session,folder):
    """Guard the existing GUI verbs, preserving its fit/cancel/history implementation."""
    from rietx.gui.session import GuiError, _as_instrument, _as_structure
    from rietx.gui import server
    def project():return session._need_project()
    def registry():return project().doc.ui.setdefault(KEY,{'history':[]})
    def policy_for(instrument):
        source=instrument.source
        if getattr(source,'dispersion',None) is not None and source.dispersion.table==CALCULATED_TABLE:return validate_policy({'mode':'calculated'})
        if source.kind!='xray_cw' or (source.dispersion is not None and not source.dispersion.overrides):return validate_policy()
        if source.dispersion is None:return validate_policy({'mode':'neglect'})
        for saved in reversed(registry().get('history',[])):
            pol=saved['policy']
            if pol['mode']=='measured' and {i['element']:(i['fp'],i['fpp']) for i in pol['overrides']}==source.dispersion.overrides:
                return pol  # Applicability is checked by preflight when Rietveld actually uses these factors.
        raise ValueError('Measured overrides need provenance. Use the X-ray Suite source-policy controls.')
    def check(structure=None,instrument=None,mode=None,policy=None):
        p=project();instrument=instrument or p.refinement.instrument
        try:return preflight(structure or p.refinement.structure,instrument,mode or p.doc.mode,policy or policy_for(instrument),folder)
        except DispersionPreparationError as error:
            item=error.failure['issues'][0]
            context=f" Phase {item['phase']} ({item['phaseName']}): {item['element']}, {item['energyKeV']:.4f} keV / {item['wavelength']:.6f} A. Use the source-policy controls."
            raise GuiError(error.failure['message']+context,code='DISPERSION_PREFLIGHT',where=['instrument.source.dispersion'],details=error.failure['issues']) from error
        except ValueError as error:raise GuiError(str(error),code='DISPERSION_PREFLIGHT',where=['instrument.source.dispersion']) from error
    def remember(report):
        reg=registry();reg['current']=report
        if not reg['history'] or reg['history'][-1]!=report:reg['history'].append(report)
        project().save()
    run=session.run
    def guarded_run(body):
        session._require_idle();remember(check());return run(body)
    session.run=guarded_run
    instrument_patch=session.instrument_patch
    def guarded_instrument(body):
        session._require_idle();candidate=_as_instrument(body.get('instrument'),session.uploads)
        report=check(instrument=candidate);result=instrument_patch(body);remember(report);return result
    session.instrument_patch=guarded_instrument
    structure_patch=session.structure_patch
    def guarded_structure(body):
        session._require_idle();candidate=_as_structure(body.get('structure'),session.uploads)
        report=check(structure=candidate);result=structure_patch(body);remember(report);return result
    session.structure_patch=guarded_structure
    project_patch=session.project_patch
    def guarded_project(body):
        session._require_idle();report=check(mode=body.get('mode'))
        result=project_patch(body);remember(report);return result
    session.project_patch=guarded_project
    params_patch=session.params_patch
    def guarded_params(body):
        import re
        session._require_idle();candidate=copy.deepcopy(project().refinement.instrument)
        for path,value in (body.get('values') or {}).items():
            match=re.fullmatch(r'instrument\.source\.lines\.(\d+)\.(wavelength|weight)',path)
            if match:getattr(candidate.source.lines[int(match[1])],match[2]).value=float(value)
        report=check(instrument=candidate);result=params_patch(body);remember(report);return result
    session.params_patch=guarded_params
    export=session.export
    def guarded_export(kind,body):
        report=check()
        if hasattr(session,'export_desktop'):
            return session.export_desktop(kind,body,lambda path:annotate_export(path,report))
        result=export(kind,body);annotate_export(result['path'],report);return result
    session.export=guarded_export
    def update_policy(_session,_query,body):
        session._require_idle();candidate=copy.deepcopy(project().refinement.instrument)
        try:
            pol=configure_source(candidate,body);report=preflight(project().refinement.structure,candidate,project().doc.mode,pol,folder)
        except DispersionPreparationError as error:return {'error':error.failure}
        except (ValueError,TypeError,KeyError) as error:return {'error':{'kind':'dispersion','message':str(error),'details':str(error)}}
        instrument_patch({'instrument':candidate.model_dump(mode='json'),'label':'X-ray Suite dispersion policy: '+json.dumps(pol,ensure_ascii=True)})
        remember(report);return {'ok':True,'policy':pol,'warnings':report['warnings']}
    def get_policy(*_):
        ref=project().refinement
        return {'ok':True,'policy':policy_for(ref.instrument),
                'warnings':registry().get('current',{}).get('warnings',[]),
                'calculatedEligible':calculated_eligible(ref.structure,ref.instrument)}
    server.ROUTES[('GET','/api/desktop/dispersion')]=get_policy
    server.ROUTES[('POST','/api/desktop/dispersion')]=update_policy
    remember(check())
