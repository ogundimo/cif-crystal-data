"""Gemmi preflight in the same interpreter used by RietX; retain failed inputs."""
import json
import math
import re
from pathlib import Path
import gemmi


class CifPreparationError(Exception):
    def __init__(self, failure):
        self.failure = failure
        super().__init__(failure['message'])


def failure_for(index, item, path, error):
    detail = str(error)
    location = re.search(r':(\d+):(\d+)(?=[:(\s]|$)', detail) or re.search(r'line\s+(\d+).*?column\s+(\d+)', detail, re.I)
    failure = dict(phase=index + 1, entryId=item.get('entryId'), path=str(path),
                   message=f'Unable to prepare Phase {index + 1} for refinement. The generated CIF could not be read by the refinement engine.',
                   details=detail)
    if location:
        failure.update(line=int(location[1]), column=int(location[2]))
        failure['message'] += f" Location: line {location[1]}, column {location[2]}."
    return failure


def validate_phase(path):
    small = gemmi.read_small_structure(str(path))
    block = gemmi.cif.read(str(path)).sole_block()
    values = (small.cell.a, small.cell.b, small.cell.c, small.cell.alpha, small.cell.beta, small.cell.gamma)
    if not all(math.isfinite(v) and v > 0 for v in values) or any(v >= 180 for v in values[3:]) or not math.isfinite(small.cell.volume) or small.cell.volume <= 0:
        raise ValueError('Missing or invalid unit cell.')
    hm = block.find_value('_space_group_name_H-M_alt') or block.find_value('_symmetry_space_group_name_H-M')
    group = gemmi.find_spacegroup_by_name(gemmi.cif.as_string(hm)) if hm else None
    if group is None:
        raise ValueError('Unresolved space group.')
    number = block.find_value('_space_group_IT_number')
    if number and int(number) != group.number:
        raise ValueError('Space group symbol and number disagree; no symmetry was changed.')
    for operation in block.find_values('_space_group_symop_operation_xyz'):
        gemmi.Op(gemmi.cif.as_string(operation))
    if not small.sites:
        raise ValueError('Missing atomic sites.')
    for site in small.sites:
        if not all(math.isfinite(v) for v in (site.fract.x, site.fract.y, site.fract.z)):
            raise ValueError(f'Invalid fractional coordinate at atom {site.label}.')
        if not math.isfinite(site.occ) or not 0 <= site.occ <= 1.5:
            raise ValueError(f'Invalid occupancy at atom {site.label}.')
    return small


def prepare_phase_files(folder, items, validator=None):
    """Write every phase, then validate every phase before any RietX structure is loaded."""
    validator = validator or validate_phase
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    paths = [folder / f'phase-{i+1}.cif' for i in range(len(items))]
    failures = []
    written = []
    for i, (item, path) in enumerate(zip(items, paths)):
        try:
            path.write_text(item['text'], encoding='utf-8', newline='\n')
            written.append((i, item, path))
        except Exception as error:
            failures.append(failure_for(i, item, path, error))
    for i, item, path in written:
        try:
            validator(path)
        except Exception as error:
            failures.append(failure_for(i, item, path, error))
    if failures:
        log = folder / 'cif-preflight.log'
        with log.open('a', encoding='utf-8') as stream:
            for failure in failures:
                stream.write(json.dumps(failure, ensure_ascii=False) + '\n')
        failure = dict(failures[0])
        failure['details'] = '\n\n'.join(f"Phase {f['phase']} (entry {f['entryId']})\nCIF: {f['path']}\n{f['details']}" for f in failures) + f'\nDiagnostic log: {log}'
        raise CifPreparationError(failure)
    return paths
