"""Reproducible, one-line compatibility patch for the pinned RietX 1.4.0 compiler.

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

def check_runtime(patch=False):
    if version('rietx') != '1.4.0':
        raise RuntimeError('The X-ray Suite compatibility patch requires pinned RietX 1.4.0.')
    target = Path(find_spec('rietx').origin).parent / 'model' / 'forward.py'
    text = target.read_text(encoding='utf-8')
    if text.count(NEW) == 1:
        return
    if text.count(OLD) != 1:
        raise RuntimeError('Unrecognized RietX compiler; refusing an unverified compatibility patch.')
    if not patch:
        raise RuntimeError('Run the refinement runtime setup/compatibility patch before using refinement.')
    target.write_text(text.replace(OLD, NEW), encoding='utf-8')

if __name__ == '__main__':
    check_runtime(patch='--patch' in sys.argv)
    print('RietX 1.4.0 profile-mode dispersion compatibility verified.')
