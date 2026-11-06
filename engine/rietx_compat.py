"""Version-checked integration patches for the pinned RietX 1.4.0 runtime.

Empirical Le Bail/Pawley intensities never use f_anom. Preserve the source model
and every Rietveld calculation; skip only the unused profile-mode table lookup.
Run this module with --patch after runtime installation, before packaging.
"""
from importlib.util import find_spec
from importlib.metadata import version
from pathlib import Path
import sys
OLD = '    disp = instrument.source.dispersion\n'
NEW = '    disp = instrument.source.dispersion if mode == "rietveld" else None  # X-ray Suite: empirical intensities need no dispersion\n'
TABLE = '    table: Literal["cromer_liberman"] = "cromer_liberman"'
TABLE_NEW = '    table: Literal["cromer_liberman", "gemmi_cromer_liberman"] = "cromer_liberman"'
RESOLVE = '''                f_anom = resolve_dispersion([a.species for a in phase.atoms],
                                            lams, disp.overrides)'''
RESOLVE_NEW = '''                species = [a.species for a in phase.atoms]
                if disp.table == "gemmi_cromer_liberman":
                    from ..crystallography.dispersion import resolve_calculated
                    f_anom = resolve_calculated(species, lams)
                else:
                    f_anom = resolve_dispersion(species, lams, disp.overrides)'''
GUARD = '''    phases: list[CompiledPhase] = []
    restraint_items: list = []'''
GUARD_NEW = '''    if disp is not None and disp.table == "gemmi_cromer_liberman":
        from ..crystallography.dispersion import validate_calculated_source
        validate_calculated_source(instrument, moving_paths)

''' + GUARD
CALCULATED = '''

def validate_calculated_source(instrument, moving_paths=None):
    """The compiler freezes anomalous factors at a fixed single-line energy."""
    lines = instrument.source.lines
    if instrument.source.kind != "xray_cw" or len(lines) != 1:
        raise ValueError("Calculated Cromer–Liberman requires exactly one X-ray emission line. "
                         "RietX cannot calculate separate structure factors for a multi-line source.")
    if instrument.source.dispersion.overrides:
        raise ValueError("Calculated Cromer–Liberman cannot be combined with measured overrides.")
    if lines[0].wavelength.vary or "instrument.source.lines.0.wavelength" in (moving_paths or ()):
        raise ValueError("Fix the wavelength before using calculated Cromer–Liberman dispersion.")


def resolve_calculated(species, wavelengths):
    """Gemmi atomic corrections in electrons, with RietX's positive-i convention."""
    import math
    import gemmi

    if len(wavelengths) != 1:
        raise ValueError("Calculated Cromer–Liberman requires exactly one X-ray emission line.")
    wavelength = wavelengths[0]
    if not math.isfinite(wavelength) or wavelength <= 0:
        raise ValueError("Calculated dispersion requires a finite positive wavelength.")
    energy = gemmi.hc / wavelength
    if not math.isfinite(energy) or energy <= 0:
        raise ValueError("Calculated dispersion requires a finite positive energy.")
    by_element = {}
    result = {}
    for label in dict.fromkeys(species):
        element = normalize_element(label)
        z = gemmi.Element(element).atomic_number
        if not 3 <= z <= 92:
            raise ValueError(f"Gemmi Cromer–Liberman does not support {element} (requires Z=3–92).")
        if element not in by_element:
            fp, fpp = gemmi.cromer_liberman(z, energy)
            if not (math.isfinite(fp) and math.isfinite(fpp) and fpp >= 0):
                raise ValueError(f"Invalid calculated anomalous factors for {element}.")
            by_element[element] = complex(fp, fpp)
        result[label] = by_element[element]
    return result
'''

def check_runtime(patch=False):
    if version('rietx') != '1.4.0':
        raise RuntimeError('The X-ray Suite compatibility patch requires pinned RietX 1.4.0.')
    if version('gemmi') != '0.7.5':
        raise RuntimeError('Calculated dispersion requires the validated Gemmi 0.7.5 runtime.')
    root = Path(find_spec('rietx').origin).parent
    changes = {}
    for path, replacements in (
        ('model/forward.py', [(OLD, NEW), (RESOLVE, RESOLVE_NEW), (GUARD, GUARD_NEW)]),
        ('schemas/instrument.py', [(TABLE, TABLE_NEW)]),
        ('crystallography/dispersion.py', []),
    ):
        target = root / path
        original = text = target.read_text(encoding='utf-8')
        for old, new in replacements:
            if text.count(new) == 1:
                continue
            if text.count(old) != 1:
                raise RuntimeError(f'Unrecognized RietX source in {path}.')
            text = text.replace(old, new, 1)
        if not replacements and CALCULATED not in text:
            if 'def resolve_calculated(' in text or 'def validate_calculated_source(' in text:
                raise RuntimeError(f'Unrecognized calculated dispersion patch in {path}.')
            text += CALCULATED
        if text != original:
            changes[target] = text
    if changes and not patch:
        raise RuntimeError('Run the refinement runtime setup/compatibility patch before using refinement.')
    for target, text in changes.items():
        target.write_text(text, encoding='utf-8')

if __name__ == '__main__':
    check_runtime(patch='--patch' in sys.argv)
    print('RietX 1.4.0 profile-mode dispersion compatibility verified.')
