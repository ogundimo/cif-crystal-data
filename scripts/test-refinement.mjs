import { spawnSync } from 'node:child_process';
import { refinementPython } from './refinement-runtime.mjs';
for(const file of ['engine/test_gui_live.py','engine/test_refinement_outputs.py','engine/test_refinement_archive.py','engine/test_refinement_dispersion.py','engine/test_refinement_cif.py','engine/test_refinement.py']) {
  const check = spawnSync(refinementPython(), ['-s', file], { stdio: 'inherit', windowsHide: true });
  if(check.status !== 0) process.exit(check.status ?? 1);
}
