"""Desktop output files and reports derived from saved RietX 1.4.0 records."""
import hashlib
import json
import math
import os
import re
import stat
import sys
import tempfile
import textwrap
from collections import deque
from pathlib import Path

import rietx as rx
from rietx.crystallography.lattice import cell_volume
from rietx.gui import server
from rietx.gui.imports import _safe_name
from rietx.gui.session import GuiError, curve_window
from rietx.history.tree import RefinementTree
from rietx.schemas.results import RefinementResult

PROJECT_KEY = 'xray_suite_project'
METHODS = ('rietveld', 'pawley', 'lebail')
LISTING_TITLE = 'X-RAY SUITE · POWDER REFINEMENT LISTING'
OWNER_FOOTER = '--- X-ray Suite machine-readable metadata ---'
OWNER = 'X-ray Suite listing ownership: '
BACKGROUND_COEFFICIENT = re.compile(r'instrument\.background\.c[0-9]+')


class ListingConflict(ValueError):
    def __init__(self, status, message, owner=None):
        super().__init__(message)
        self.status = status
        self.owner = owner or {}


def log_listing_conflict(project, path, error):
    print('RietX listing conflict: ' + json.dumps({
        'reason': error.status, 'message': str(error), 'listing': str(path),
        'project': str(project.path), 'projectOwner': metadata(project).get('id'),
        'projectMode': project.doc.mode, 'originalPattern': str(source_path(project)),
        'internalPattern': project.data_ref.filename,
        'listingOwner': error.owner.get('id'), 'listingMode': error.owner.get('mode'),
    }), file=sys.stderr)


def allocate_output(source, method):
    if method not in METHODS or not source.is_absolute():
        raise ValueError('Invalid experimental source or refinement method.')
    parent = source.parent.resolve(strict=True)
    root = parent / f'ritex_{method}'
    root.mkdir(exist_ok=True)
    if root.resolve(strict=True) != root:
        raise ValueError(f'The method folder points to another directory: {root}')
    return Path(tempfile.mkdtemp(prefix=source.stem[:64] + '--', dir=root))


def metadata(project):
    value = project.doc.ui.get(PROJECT_KEY)
    return value if isinstance(value, dict) else {}


def source_path(project):
    source = metadata(project).get('source')
    return Path(source) if isinstance(source, str) and Path(source).is_absolute() else None


def read_history(project):
    return RefinementTree.load(project.path / project.doc.history_file)


def agreement(stats):
    """Native fractional agreement factors, displayed as percentages."""
    def value(name, scale=1):
        number = getattr(stats, name, None)
        return number * scale if number is not None and math.isfinite(number) and number >= 0 else None
    valid_dof = stats is not None and stats.n_points > stats.n_free_parameters
    return dict(rwp=value('rwp', 100), rp=value('rp', 100),
                rexp=value('rexp', 100) if valid_dof else None,
                gof=value('gof') if valid_dof else None)


def atomic_write(path, text, create=False):
    fd, name = tempfile.mkstemp(dir=path.parent, prefix='.xray-', suffix='.tmp')
    temporary = Path(name)
    try:
        with os.fdopen(fd, 'w', encoding='utf-8', newline='\n') as stream:
            stream.write(text)
            stream.flush()
            os.fsync(stream.fileno())
        if create:
            publish_new(temporary, path)
        else:
            os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def publish_new(temporary, path):
    # Windows rename refuses an existing destination; POSIX rename replaces.
    if os.name == 'nt':
        os.rename(temporary, path)
    else:
        os.link(temporary, path)


def number(value):
    return f'{value:.8g}' if isinstance(value, (int, float)) and math.isfinite(value) else '—'


def statistic_line(stats):
    values = agreement(stats)
    return ' | '.join(f'{key} {number(values[name])}' + ('%' if name != 'gof' and values[name] is not None else '')
                      for key, name in [('Rwp', 'rwp'), ('Rp', 'rp'), ('Rexp', 'rexp'), ('GoF', 'gof')])


def stage_signature(node):
    data = [node.id, node.created_utc, node.state.model_dump(mode='json'), node.metrics.model_dump(mode='json')]
    return hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()


def fit_path(project, node_id):
    if not isinstance(node_id, str) or not re.fullmatch(r'n[0-9]+', node_id):
        raise ValueError('Invalid saved fit identifier.')
    return export_folder(project) / f'xray-fit-{node_id}.json'


def export_folder(project):
    folder = project.path.resolve() / project.exports_dir.name
    if folder.resolve() != folder:
        raise ValueError(f'The project export directory points elsewhere: {folder}')
    return folder


def fit_scope(project):
    return dict(mode=project.doc.mode, limits=list(project.doc.two_theta_limits or ()),
                exclusions=[list(item) for item in project.doc.excluded_regions])


def saved_fit(project, node_id, node=None):
    try:
        raw = json.loads(fit_path(project, node_id).read_text(encoding='utf-8'))
        node = node or project.history.nodes.get(node_id)
        if node is None or raw['node'] != stage_signature(node):
            return None
        return raw
    except (OSError, ValueError, KeyError, TypeError):
        return None


def parameter_rows(tree, node, mode=None):
    if node is None:
        return {}
    # The listing works on a disk-loaded tree detached from its history path.
    refinement = rx.Refinement.from_node(tree, node.id)
    return {row.path: row for row in refinement.parameters(mode=mode or node.state.mode)}


def parameter_state(row):
    if row.mode_fixed:
        return 'fixed by method'
    if row.tie:
        return 'constrained' if row.tie.user else 'symmetry dependent'
    if row.locked:
        return 'symmetry locked' if row.path.startswith('phases.') else 'locked'
    return 'free' if row.vary else 'fixed'


def path_list(label, paths):
    if paths:
        yield from textwrap.wrap(', '.join(paths), width=110, initial_indent='  ' + label + ': ',
                                 subsequent_indent='    ', break_long_words=False, break_on_hyphens=False)


def angle_range(limits, default):
    return ' to '.join(map(number, limits)) if limits else default


def exclusion_ranges(exclusions):
    if exclusions is None:
        return '— (not recorded for this fit)'
    return '; '.join(angle_range(pair, '—') for pair in exclusions) or 'none'


def instrument_summary(instrument):
    source = instrument.source
    lines = ([line.wavelength.value for line in source.lines] if source.kind == 'xray_cw'
             else [source.wavelength.value])
    yield f'Radiation: {source.kind} | Wavelength(s) (Å): {", ".join(map(number, lines))}'
    yield f'Geometry: {instrument.geometry.kind}'
    radius = instrument.geometry.goniometer_radius_mm
    if radius is not None:
        yield f'Goniometer radius (mm): {number(radius)}'
    fixed_source = getattr(instrument.background, 'fixed_source', None)
    if fixed_source:
        yield f'Fixed background source: {fixed_source}'


def refinement_settings(instrument, rows, held):
    backgrounds = {'chebyshev': 'Chebyshev', 'pspline': 'P-spline',
                   'fixed_plus_chebyshev': 'Fixed pattern + Chebyshev'}
    profiles = {'tchz_pv': 'TCHZ pseudo-Voigt', 'voigt': 'Voigt'}
    background = instrument.background.kind
    profile = instrument.profile.shape
    coefficients = sum(bool(BACKGROUND_COEFFICIENT.fullmatch(path)) for path in rows)
    yield f'Background: {backgrounds.get(background, background)} ({coefficients} coefficients)'
    yield f'Peak profile: {profiles.get(profile, profile)}'
    zero_path = 'instrument.zero_shift'
    zero = rows.get(zero_path)
    state = parameter_state(zero) if zero else 'status unavailable'
    zero_status = {'free': 'refined'}.get(state, state)
    yield f'Zero shift: {number(instrument.zero_shift.value)}° ({"held by fit" if zero_path in held else zero_status})'
    phase_groups = {'cell': 'Unit cells', 'atoms': 'Atomic sites', 'scale': 'Phase scales'}
    instrument_groups = {'background': 'Background', 'profile': 'Peak profile',
                         'extra_components': 'Extra components'}
    groups = {}
    for path, row in rows.items():
        if path == zero_path:
            continue
        parts = path.split('.')
        if parts[0] == 'phases':
            group = phase_groups.get(parts[2], 'Other phase terms')
        elif parts[0] == 'instrument':
            group = instrument_groups.get(parts[1], 'Other instrument terms')
        else:
            group = 'Other parameters'
        counts = groups.setdefault(group, [0, 0, 0])
        state = parameter_state(row)
        if path not in held and state == 'free':
            counts[0] += 1
        elif state in ('constrained', 'symmetry dependent'):
            counts[2] += 1
        else:
            counts[1] += 1
    yield 'Final scalar groups (refined/fixed/dependent)'
    entries = [f'{group} {refined}/{fixed}/{dependent}'
               for group, (refined, fixed, dependent) in groups.items()]
    for i in range(0, len(entries), 3):
        yield '  ' + ' | '.join(entries[i:i + 3])
    symmetry = sum(parameter_state(row) in ('symmetry locked', 'symmetry dependent') for row in rows.values())
    if symmetry:
        yield f'  Symmetry constraints: {symmetry} locked or dependent scalar entries.'


def atom_table(phase, index, rows=None, errors=None, held=()):
    if not phase.atoms:
        return
    # Coordinates and displacement values come from the saved crystallographic model.
    def values(atom_index, keys, parameters):
        prefix = f'phases.{index}.atoms.{atom_index}'
        fields = []
        states = []
        for key, parameter in zip(keys, parameters):
            path = f'{prefix}.{key}'
            value = number(parameter.value) if parameter is not None else '—'
            esd = number(errors.get(path)) if errors else '—'
            fields.append(f'{value} ± {esd}' if esd != '—' else value)
            if rows and path in rows and parameter is not None:
                state = 'held by fit' if path in held else parameter_state(rows[path])
                if state != 'fixed':
                    states.append(f'{key} {state}')
        return ' '.join(f'{field:>{width}}' for field in fields), ', '.join(states)

    width = 25 if errors else 12
    suffix = '  Status (unmarked values fixed)' if rows else ''
    yield ('  Atomic sites (fractional coordinates, Biso in Å²)'
           + (' | values ± ESD where recorded' if rows else ''))
    yield f'  {"Site":<12} {"Species":<8} ' + ' '.join(
        f'{key:>{width}}' for key in ('x', 'y', 'z', 'Occ', 'Biso')) + suffix
    for i, atom in enumerate(phase.atoms):
        cells, states = values(i, ('x', 'y', 'z', 'occ', 'biso'),
                               (atom.x, atom.y, atom.z, atom.occ, atom.biso if atom.aniso is None else None))
        yield f'  {atom.label:<12} {atom.species:<8} {cells}' + (f'  {states}' if states else '')
    anisotropic = [(i, atom) for i, atom in enumerate(phase.atoms) if atom.aniso is not None]
    if anisotropic:
        keys = ('u11', 'u22', 'u33', 'u12', 'u13', 'u23')
        yield '  Anisotropic displacement Uij (Å²)'
        yield f'  {"Site":<12} ' + ' '.join(f'{key:>{width}}' for key in keys) + suffix
        for i, atom in anisotropic:
            cells, states = values(i, keys, (getattr(atom.aniso, key) for key in keys))
            yield f'  {atom.label:<12} {cells}' + (f'  {states}' if states else '')


def phase_heading(phase, index, formulas):
    return f'Phase {index + 1}  {phase.name} | Formula: {formulas.get(phase.name) or "—"} | Space group: {phase.space_group}'


def stage_result_records(project, tree, stages):
    """Associate optional saved plan results with their verified native stage lineage."""
    records = {}
    for node in stages:
        saved = saved_fit(project, node.id, node)
        if not saved:
            continue
        result = saved['result']
        current = node
        plan = {}
        for step in reversed(result.get('stages', ())):
            if (current is None or current.action.kind != 'stage'
                    or current.action.name != step['name']
                    or current.metrics.status != step['status']
                    or current.metrics.n_iterations != step['n_iterations']
                    or current.metrics.cost_initial != step['cost_initial']
                    or current.metrics.cost_final != step['cost_final']):
                break
            plan[current.id] = dict(step=step, scope=saved['scope'], dispersion=saved.get('dispersion'))
            current = tree.nodes.get(current.parent)
        else:
            records.update(plan)
        records.setdefault(node.id, {}).update(
            scope=saved['scope'], dispersion=saved.get('dispersion'), diagnostics=result.get('diagnostics', ()),
            qpa=result.get('qpa'), identifiability=result.get('identifiability'))
    return records


def stage_changes(tree, node, before, after, step, parent_step):
    metrics = node.metrics
    parent = tree.nodes.get(node.parent)
    held = set(step.get('held', ()))
    free = [path for path, row in after.items() if parameter_state(row) == 'free' and path not in held]
    parent_held = set(parent_step.get('held', ()))
    previous = [path for path, row in before.items() if parameter_state(row) == 'free' and path not in parent_held]
    all_released = free and set(free) == set(step.get('freed', ()))
    if all_released:
        yield from path_list('Free scalar parameters (all newly released)', free)
    elif free == previous and parent and parent.action.kind == 'stage':
        yield f'  Free scalar parameters: same as {parent.id}' if free else '  Free scalar parameters: none'
    elif free:
        yield from path_list('Free scalar parameters', free)
    else:
        yield '  Free scalar parameters: none'
    if not all_released:
        yield from path_list('Released' if step else 'Release request', step.get('freed', node.action.turn_on))
    yield from path_list('Held by fit', step.get('held', ()))
    yield from path_list('Released during fit', step.get('released', ()))
    if node.state.reflections:
        for reflection in node.state.reflections:
            esds = sum(number(esd) != '—' for esd in reflection.stderr or ())
            yield (f'  Phase {reflection.phase_index + 1}: {len(reflection.intensity)} reflection intensities'
                   f' ({reflection.kind}, {"varied" if reflection.varied else "held"}; {esds} recorded ESDs)')
    eligible = set(free).intersection(previous).difference(step.get('freed', ()), step.get('released', ()))
    eligible.difference_update(path for diagnostic in node.diagnostics
                               if diagnostic.level in ('warning', 'error') for path in diagnostic.where)
    changes = []
    omitted = 0
    for path, row in after.items():
        old = before.get(path)
        if old is not None and row.value == old.value:
            continue
        esd = metrics.stderr.get(path)
        if (path in eligible and BACKGROUND_COEFFICIENT.fullmatch(path)
                and esd is not None and math.isfinite(esd) and esd > 0):
            change = abs(row.value - old.value)
            magnitude = min(abs(old.value), abs(row.value))
            if change < min(0.1 * esd, 0.01 * magnitude):
                omitted += 1
                continue
        changes.append((path, old, row))
    if changes:
        yield f'  {"Changed parameter":<49} {"Before":>13} {"After":>13} {"ESD":>13}'
        for path, old, row in changes:
            yield f'  {path:<49} {number(old.value if old else None):>13} {number(row.value):>13} {number(metrics.stderr.get(path)):>13}'
    elif not omitted:
        yield '  No recorded scalar value changes.'
    if omitted:
        yield f'  Omitted {omitted} negligible background coefficient changes.'


def final_parameters(root, final, initial_rows, final_rows, held):
    errors = final.metrics.stderr
    original = root.state if root else None
    yield f'  {"Parameter":<49} {"Initial":>13} {"Final":>13} {"ESD":>13}  Status'
    for path, row in final_rows.items():
        if '.atoms.' in path and (not row.vary or not ('.dof.' in path or '.adp.' in path)):
            continue
        initial_path = path
        if path.startswith('phases.'):
            _, index, key = path.split('.', 2)
            name = final.state.structure.phases[int(index)].name
            matches = [i for i, phase in enumerate(original.structure.phases) if phase.name == name] if original else []
            initial_path = f'phases.{matches[0]}.{key}' if len(matches) == 1 else None
        elif original and path.startswith('instrument.background.') and (
                original.instrument.background.kind != final.state.instrument.background.kind):
            initial_path = None
        old = initial_rows.get(initial_path)
        state = 'held by fit' if path in held else parameter_state(row)
        yield f'  {path:<49} {number(old.value if old else None):>13} {number(row.value):>13} {number(errors.get(path)):>13}  {state}'


def diagnostic_messages(node, record):
    if node.metrics.status not in (None, 'converged'):
        yield f'Convergence status: {node.metrics.status}.'
    for diagnostic in node.diagnostics:
        if diagnostic.level in ('warning', 'error') or diagnostic.code == 'BOUND_HIT':
            yield f'{diagnostic.code}: {diagnostic.message}'
    dispersion = record.get('dispersion') or {}
    yield from dispersion.get('warnings', ())
    step = record.get('step') or {}
    probes = step.get('n_degenerate_cell_probes', 0)
    if probes:
        yield f'Solver rejected {probes} degenerate cell trials.'
    truncations = step.get('n_constraint_truncations', 0)
    if truncations:
        yield f'Solver shortened {truncations} steps against strain constraints.'


def listing_lines(project, tree, stages, owner):
    source = source_path(project)
    info = metadata(project)
    formulas = info.get('formulas') or {}
    head = tree.head
    root = tree.root
    final = next(node for node in reversed(stages) if node.state.mode == project.doc.mode)
    stats = final.metrics.statistics
    initial_rows = parameter_rows(tree, root)
    final_rows = parameter_rows(tree, final)
    records = stage_result_records(project, tree, stages)
    final_record = records.get(final.id, {})
    held = set(final_record.get('step', {}).get('held', ()))
    phases = final.state.structure.phases
    exclusions = final_record.get('scope', {}).get('exclusions')
    counts = (f'Observations: {number(stats.n_points if stats else None)}'
              f' | Refined parameters: {number(stats.n_free_parameters if stats else None)}')
    yield LISTING_TITLE
    yield '\n1. GENERAL REFINEMENT INFORMATION'
    yield f'X-ray Suite {info.get("version", "—")} | RietX {rx.__version__}'
    yield f'Experimental PXRD: {source.name}'
    yield f'Method: {final.state.mode} | Project created: {project.doc.created_utc} | Final fit: {final.created_utc or "—"}'
    yield f'Phases ({len(phases)}): {", ".join(phase.name for phase in phases)}'
    instrument = final.state.instrument
    yield from instrument_summary(instrument)
    limits = final_record.get('scope', {}).get('limits', final.state.two_theta_limits)
    if not limits and len(project.data.two_theta):
        limits = (project.data.two_theta[0], project.data.two_theta[-1])
    yield f'Fit range (° 2θ): {angle_range(limits, "full data range")}'
    yield f'Excluded regions (° 2θ): {exclusion_ranges(exclusions)}'
    yield 'Weights: 1/σ² | ' + ('σ supplied by reader' if project.data_ref.has_sigma else 'native Poisson σ estimate')
    yield f'{counts} | Status: {final.metrics.status or "—"}'

    yield '\n2. INITIAL STRUCTURAL MODEL'
    if root:
        for i, phase in enumerate(root.state.structure.phases):
            yield phase_heading(phase, i, formulas)
            a, b, c, alpha, beta, gamma = map(number, phase.cell.lengths_angles())
            yield f'  a, b, c (Å): {a}, {b}, {c} | α, β, γ (°): {alpha}, {beta}, {gamma}'
            yield f'  Volume (Å³): {number(cell_volume(*phase.cell.lengths_angles()))} | Scale: {number(phase.scale.value)}'
            if root.state.mode == 'rietveld' or final.state.mode == 'rietveld':
                yield from atom_table(phase, i)
        if root.state.mode != 'rietveld' and final.state.mode != 'rietveld':
            yield 'Atomic coordinates are outside the profile-only refinement model.'
    else:
        yield 'Initial model unavailable.'

    yield '\n3. REFINEMENT SETTINGS'
    if root:
        initial_settings = list(instrument_summary(root.state.instrument))
        if initial_settings != list(instrument_summary(instrument)):
            yield 'Initial instrument'
            yield from initial_settings
        yield from path_list('Initially free scalar parameters', [
            path for path, row in initial_rows.items() if parameter_state(row) == 'free'])
    yield from refinement_settings(instrument, final_rows, held)
    for path, row in final_rows.items():
        if row.tie and row.tie.user:
            yield f'  Constraint: {path} = {row.tie.describe()}'
    for i, phase in enumerate(phases, 1):
        if phase.restraints:
            yield f'  Phase {i}: {len(phase.restraints)} structural restraints (definitions in native history).'
        if phase.preferred_orientation:
            yield f'  Phase {i}: preferred-orientation axis {phase.preferred_orientation.axis}'
        if phase.microstrain:
            yield f'  Phase {i}: Stephens anisotropic strain'

    yield '\n4. SAVED REFINEMENT HISTORY'
    yield 'Stages appear in native append order. Changes are relative to each stage’s saved parent.'
    yield 'RietX 1.4.0 stores the solver’s function evaluation count in n_iterations. Optimizer iterations are unavailable.'
    yield ('Already-free background coefficient changes below both 0.1 ESD and 1% of the smaller value magnitude '
           'may be omitted. Full changes remain in native history.')
    yield f'{"Stage":<15} {"Method":<9} {"Evals":>5} {"Rwp (%)":>13} {"Rp (%)":>13} {"Rexp (%)":>13} {"GoF":>13}  Status / name'
    for i, node in enumerate(stages, 1):
        metrics = node.metrics
        factors = ' '.join(f'{number(value):>13}' for value in agreement(metrics.statistics).values())
        yield (f'{i:>3} {node.id:<11} {node.state.mode:<9} {number(metrics.n_iterations if metrics.status else None):>5}'
               f' {factors}  {metrics.status or "—"} / {node.action.name or node.label or "stage"}')
    before_key, before = ((root.id, root.state.mode) if root else None), initial_rows
    for i, node in enumerate(stages, 1):
        yield f'\nStage {i} changes | {node.created_utc or "—"}'
        if before_key != (node.parent, node.state.mode):
            before = parameter_rows(tree, tree.nodes.get(node.parent), node.state.mode)
        after = final_rows if node.id == final.id else parameter_rows(tree, node)
        record = records.get(node.id, {})
        step = record.get('step') or {}
        parent_record = records.get(node.parent, {})
        parent_step = parent_record.get('step') or {}
        scope = record.get('scope')
        if scope and scope != parent_record.get('scope') and scope != final_record.get('scope'):
            yield f'  Fit range (° 2θ): {angle_range(scope.get("limits"), "full data range")}'
            yield f'  Excluded regions (° 2θ): {exclusion_ranges(scope.get("exclusions"))}'
        yield from stage_changes(tree, node, before, after, step, parent_step)
        before_key, before = (node.id, node.state.mode), after

    yield '\n5. FINAL REFINED PARAMETERS'
    yield f'Final saved stage: {final.id}'
    if head != final.id:
        yield f'Working checkpoint: {head}. This report uses the last persisted {final.state.mode} stage.'
    for i, phase in enumerate(phases):
        yield phase_heading(phase, i, formulas)
        yield f'  Volume (Å³): {number(cell_volume(*phase.cell.lengths_angles()))}'
        if final.state.mode == 'rietveld':
            yield from atom_table(phase, i, final_rows, final.metrics.stderr, held)
    if final.state.mode != 'rietveld':
        yield 'Atomic coordinates and occupancies were held outside the profile-only refinement.'
    yield 'Cell lengths in Å, angles and zero shift in degrees. — denotes unavailable or inapplicable.'
    yield from final_parameters(root, final, initial_rows, final_rows, held)
    qpa = final_record.get('qpa') or {}
    if qpa.get('phases'):
        yield 'Quantitative phase analysis (weight %)'
        for phase in qpa['phases']:
            esd = phase.get('weight_fraction_stderr')
            corrected = phase.get('weight_fraction_corrected')
            suffix = f' | microabsorption corrected: {number(100 * corrected)}%' if corrected is not None else ''
            yield (f'  {phase["name"]}: {number(100 * phase["weight_fraction"])}%'
                   f' | ESD: {number(100 * esd if esd is not None else None)}{suffix}')

    yield '\n6. FINAL AGREEMENT FACTORS'
    yield statistic_line(stats)
    yield f'Reduced χ²: {number(stats.chi2 if stats and stats.n_points > stats.n_free_parameters else None)}'
    yield f'{counts} | Status: {final.metrics.status or "—"}'
    yield 'Native GoF = Rwp/Rexp = √(reduced χ²), where defined.'

    yield '\n7. SCIENTIFIC WARNINGS AND DIAGNOSTICS'
    warnings = {}
    for i, node in enumerate(stages, 1):
        for message in dict.fromkeys(diagnostic_messages(node, records.get(node.id, {}))):
            warnings.setdefault(message, []).append(str(i))
    for message, indices in warnings.items():
        yield f'  Stage(s) {", ".join(indices)} | {message}'
    for node in stages:
        for diagnostic in records.get(node.id, {}).get('diagnostics', ()):
            message = f'{diagnostic["code"]}: {diagnostic["message"]}'
            if message not in warnings and diagnostic['level'] in ('warning', 'error'):
                yield f'  Saved fit ending at {node.id} | {message}'
                warnings[message] = []
    missing = [path for path, row in final_rows.items() if parameter_state(row) == 'free'
               and path not in held and number(final.metrics.stderr.get(path)) == '—']
    yield from path_list('Final free scalar parameters without ESD', missing)
    dispersion = getattr(instrument.source, 'dispersion', None)
    if instrument.source.kind == 'xray_cw' and final.state.mode == 'rietveld':
        yield f'  Anomalous dispersion: {dispersion.table if dispersion else "omitted (approximation)"}'
        for override in ((final_record.get('dispersion') or {}).get('policy') or {}).get('overrides', ()):
            yield (f'    Measured {override["element"]}: f′ {number(override["fp"])}, f″ {number(override["fpp"])}'
                   f' | λ (Å): {", ".join(map(number, override["wavelengths"]))} | {override["provenance"]}')
    identifiability = final_record.get('identifiability')
    if identifiability is None:
        yield '  Final parameter correlations unavailable.'
    else:
        for pair in identifiability.get('top_correlations', ()):
            if abs(pair['rho']) >= 0.9:
                yield f'  Correlation ρ={number(pair["rho"])} | {pair["path_a"]} ↔ {pair["path_b"]}'
    yield 'Full checkpoints, reflection intensities, fit payloads and solver events remain in the native .rex project'
    yield f'({project.doc.history_file}, exports/, live/).'
    yield '\n' + OWNER_FOOTER
    yield OWNER + json.dumps(owner, ensure_ascii=True, separators=(',', ':'))


def listing_path(project):
    source = source_path(project)
    if source is None or project.doc.mode not in METHODS:
        raise ValueError('This project has no recorded original experimental PXRD path.')
    from refinement_archive import archived_listing
    archived = archived_listing(project)
    if archived is not None:
        return archived
    return source.parent.resolve(strict=True) / f'{source.stem}_{project.doc.mode}.lst'


def read_owner(path):
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
        raise ValueError(f'The listing path is an alias or is not a regular file: {path}')
    with path.open(encoding='utf-8-sig', errors='replace') as stream:
        first = stream.readline()
        line = stream.readline()
        if first.rstrip('\n') == LISTING_TITLE and line == '\n':
            tail = deque(stream, maxlen=2)
            if len(tail) == 2 and tail[0].rstrip('\n') == OWNER_FOOTER:
                line = tail[1]
    if '\0' in first or '\0' in line or not (first.strip() or line.strip()):
        raise ValueError(f'The listing does not have a readable text header: {path}')
    if not line.startswith(OWNER):
        raise ListingConflict('unverified', f'An unrelated listing or a legacy listing without ownership metadata exists at {path}.')
    try:
        owner = json.loads(line[len(OWNER):])
    except ValueError as error:
        raise ListingConflict('unverified', f'Invalid listing ownership metadata in {path}.') from error
    if (not isinstance(owner, dict) or not isinstance(owner.get('id'), str) or not owner['id']
            or owner.get('mode') not in METHODS or not isinstance(owner.get('stages'), list)
            or not owner['stages'] or any(not isinstance(value, str) or not re.fullmatch(r'[0-9a-f]{64}', value)
                                          for value in owner['stages'])):
        raise ListingConflict('unverified', f'Invalid listing ownership metadata in {path}.')
    return owner


def owned_listing(project, path):
    old = read_owner(path)
    info = metadata(project)
    if old.get('id') != info.get('id') or old.get('mode') != project.doc.mode:
        raise ListingConflict('foreign', f'Another refinement project owns {path}. Use Work Folder to open its saved project.', old)
    return old


def listing_stages(project, tree):
    stages = [tree.nodes[node_id] for node_id in tree.order if tree.nodes[node_id].action.kind == 'stage']
    if not any(node.state.mode == project.doc.mode for node in stages):
        raise ValueError(f'No successfully persisted refinement stages are available for a {project.doc.mode} listing.')
    return stages


def verify_listing_history(owner, saved):
    recorded = owner['stages']
    if saved[:len(recorded)] != recorded:
        raise ListingConflict('different-history', 'This listing contains stages from a newer or different project copy. '
                              'Open the matching saved project.', owner)


def listing_status(project, path):
    try:
        owner = owned_listing(project, path)
    except FileNotFoundError:
        if not metadata(project).get('id'):
            raise ValueError('The saved project has no X-ray Suite listing ownership identifier.')
        listing_stages(project, read_history(project))
        return 'missing'
    saved = [stage_signature(node) for node in listing_stages(project, read_history(project))]
    verify_listing_history(owner, saved)
    return 'current' if owner['stages'] == saved else 'stale'


def write_listing(project, tree=None, *, automatic=False):
    path = listing_path(project)
    info = metadata(project)
    if not info.get('id'):
        raise ValueError('The saved project has no X-ray Suite listing ownership identifier.')
    from refinement_archive import ProjectSlot, document
    slot = ProjectSlot(source_path(project), project.doc.mode)
    if automatic and path != slot.listing:
        return path if listing_status(project, path) != 'missing' else None
    tree = tree or read_history(project)
    stages = listing_stages(project, tree)
    owner = dict(id=info['id'], mode=project.doc.mode, stages=[stage_signature(node) for node in stages])
    tree.path = None  # native checkout for parameter tables is in-memory only
    report = '\n'.join(listing_lines(project, tree, stages, owner)) + '\n'
    lock = path.with_name('.' + path.name + '.xray-lock')
    try:
        fd = os.open(lock, os.O_WRONLY | os.O_CREAT | os.O_EXCL)
    except FileExistsError as error:
        raise ValueError(f'Another writer is using {path}. Check that it is closed before clearing {lock.name}.') from error
    try:
        os.close(fd)
        if path == slot.listing:
            if slot.journal.exists():
                raise ValueError(f'A project archive transaction is pending. Inspect {slot.journal}.')
            if slot.path.is_dir():
                current = document(slot.path).get('ui', {}).get(PROJECT_KEY, {})
                if current.get('archiveSlot') and current.get('id') != info['id']:
                    raise ListingConflict('foreign', 'The current listing belongs to another refinement project.',
                                          current | {'mode':project.doc.mode})
        try:
            previous = owned_listing(project, path)
        except FileNotFoundError:
            atomic_write(path, report, create=True)
        else:
            verify_listing_history(previous, owner['stages'])
            atomic_write(path, report)
    finally:
        lock.unlink(missing_ok=True)
    return path


class DesktopOutputs:
    def __init__(self, session):
        self.session = session
        self.selected_patterns = {}
        self.warning = ''
        self.listing = None
        self.listing_project = None
        self.current_fit = None
        self.cached_fit = None
        self.pending_source = None

    def finish(self, project, result):
        """Run after native persistence. Reporting failures stay outside the solver."""
        if result is not None and not isinstance(result, RefinementResult):
            return
        self.warning = ''
        self.cached_fit = None
        tree = read_history(project)
        if result is not None and result.node_id in tree.nodes and result.stages:
            node = tree.nodes[result.node_id]
            from refinement_dispersion import KEY
            payload = dict(node=stage_signature(node), scope=fit_scope(project),
                           dispersion=project.doc.ui.get(KEY, {}).get('current'),
                           result=result.model_dump(mode='json'))
            self.current_fit = (project, result, payload['scope'])
            try:
                export_folder(project).mkdir(exist_ok=True)
                path = fit_path(project, result.node_id)
                try:
                    atomic_write(path, json.dumps(payload, ensure_ascii=False), create=True)
                except FileExistsError:
                    if saved_fit(project, result.node_id, node) is None:
                        raise ValueError(f'An unrelated file occupies the saved fit path: {path}') from None
            except (OSError, ValueError) as error:
                self.warning = f'Could not retain curves for this checkpoint: {error}'
        if source_path(project) is not None and any(node.action.kind == 'stage' and node.state.mode == project.doc.mode
                                                    for node in tree.nodes.values()):
            try:
                self.listing = write_listing(project, tree, automatic=True)
                self.listing_project = project
            except ListingConflict as error:
                log_listing_conflict(project, listing_path(project), error)
                self.warning = f'{self.warning} Listing was left intact. Use Open Listing to inspect it.'.strip()
            except (OSError, ValueError, KeyError, TypeError) as error:
                self.warning = f'{self.warning} Could not save refinement listing: {error}'.strip()

    def register_pattern(self, body):
        source = body.get('source')
        digest = body.get('sha256')
        if not isinstance(source, str) or not Path(source).is_absolute() or not re.fullmatch(r'[a-f0-9]{64}', str(digest)):
            raise GuiError('Invalid experimental-data selection.', code='DATA_PATH')
        path = Path(source)
        self.selected_patterns[(_safe_name(path.name), digest)] = path
        self.pending_source = path
        return {'ok': True}

    def resolve_pattern(self, body):
        pattern = body.get('pattern')
        if isinstance(pattern, str) and Path(pattern).is_absolute():
            return Path(pattern)
        if isinstance(pattern, dict) and self.selected_patterns:
            staged = self.session._as_pattern_path(pattern)
            path = Path(staged)
            upload = self.session.uploads.get(str(pattern['upload']), 'pattern')
            key = (path.name, upload.sha256)
            return self.selected_patterns.get(key)
        return None

    def selected_fit(self, project):
        ref = project.refinement
        head = ref._head_id
        node = project.history.nodes.get(head)
        if node is None or node.metrics.statistics is None:
            return None, None
        run = self.session.run_state()
        if run['state'] != 'idle' or (ref.result_ is not None and
                                      (run['run'].get('error') or run['run'].get('status') == 'cancelled')):
            return None, None
        scope = fit_scope(project)
        historical = ref.result_ is None
        if self.current_fit and self.current_fit[0] is project and self.current_fit[1].node_id == head:
            _, result, recorded_scope = self.current_fit
            if not historical and scope != recorded_scope:
                return None, None
            return result.statistics, result
        key = (project, head)
        if self.cached_fit is None or self.cached_fit[0] != key:
            try:
                persisted = read_history(project).nodes.get(head)
            except (OSError, ValueError, KeyError):
                persisted = None
            raw = saved_fit(project, head, persisted) if persisted else None
            try:
                cached = (raw['scope'], RefinementResult.model_validate(raw['result'])) if raw else None
            except (ValueError, KeyError, TypeError):
                cached = None
            self.cached_fit = (key, persisted, cached)
        _, persisted, cached = self.cached_fit
        if cached:
            recorded_scope, result = cached
            if not historical and recorded_scope != scope:
                return None, None
            return result.statistics, result
        if not historical and (list(node.state.two_theta_limits or ()) != scope['limits']
                               or node.state.mode != scope['mode'] or scope['exclusions']):
            return None, None
        return (persisted.metrics.statistics, None) if persisted else (None, None)

    def context(self):
        project = self.session._need_project()
        original = source_path(project)
        source = self.pending_source or original
        stats, result = self.selected_fit(project)
        output_method = metadata(project).get('outputMethod')
        location_note = (f'This project remains in its original {output_method} folder. '
                         f'Start a new {project.doc.mode} project to use ritex_{project.doc.mode}.'
                         if output_method in METHODS and output_method != project.doc.mode else '')
        return dict(projectFolder=str(project.path.absolute()), dataFolder=str(source.parent) if source else None,
                    originalDataFolder=str(original.parent) if original else None,
                    listing=str(self.listing) if self.listing_project is project and self.listing else None,
                    warning=' '.join(filter(None, (location_note, self.warning))),
                    statistics=agreement(stats), historical=stats is not None and project.refinement.result_ is None,
                    restoredFit=(f'{project.path}:{result.node_id}' if result is not None
                                 and project.refinement.result_ is None else None))

    def plot(self, query):
        project = self.session._need_project()
        stats, result = self.selected_fit(project)
        if result is None or not result.two_theta:
            raise GuiError('This checkpoint has no matching saved fit curves. Run a refinement before exporting.', code='NO_RESULT', status=409)
        limit = max(200, min(200000, int(query.get('max_points', ['6000'])[0])))
        source = source_path(project)
        try:
            folder = export_folder(project)
        except (OSError, ValueError) as error:
            raise GuiError(str(error), code='PROJECT_PATH') from error
        return dict(curves=curve_window(result, None, None, limit, weighted=project.data_ref.has_sigma),
                    statistics=agreement(stats), mode=result.mode, fileName=source.name if source else project.data_ref.filename,
                    phaseQuantities=result.qpa.model_dump(mode='json') if result.qpa else None,
                    exportsFolder=str(folder))

    def listing_action(self, write, expected=None):
        self.session._require_idle()
        project = self.session._need_project()
        try:
            path = listing_path(project)
            identity = dict(path=str(path), project=str(project.path.absolute()), owner=metadata(project).get('id'))
            if write:
                if expected is not None and identity != expected:
                    raise ValueError('The active project changed. Open Listing again to confirm the current destination.')
                self.listing = write_listing(project)
                self.listing_project = project
                self.warning = ''
                return {'path': str(self.listing), 'status': 'current'}
            status = listing_status(project, path)
            return {'path': str(path), 'status': status, **({'expected': identity} if status != 'current' else {})}
        except ListingConflict as error:
            log_listing_conflict(project, path, error)
            if not write:
                return {'path': str(path), 'status': error.status}
            raise GuiError(f'Could not save the refinement listing: {error}', code='LISTING_ERROR') from error
        except (OSError, ValueError, KeyError, TypeError) as error:
            raise GuiError(f'Could not {"save" if write else "open"} the refinement listing: {error}', code='LISTING_ERROR') from error

    def install(self):
        server.ROUTES.update({
            ('GET', '/api/desktop/context'): lambda *_: self.context(),
            ('GET', '/api/desktop/plot'): lambda _, query, __: self.plot(query),
            ('POST', '/api/desktop/selected-pattern'): lambda _, __, body: self.register_pattern(body),
            ('GET', '/api/desktop/listing'): lambda *_: self.listing_action(False),
            ('POST', '/api/desktop/listing'): lambda _, __, body: self.listing_action(True, body.get('expected')),
        })
