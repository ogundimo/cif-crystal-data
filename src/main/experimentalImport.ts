import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { parseExperimentalPxrd } from '../renderer/src/experimentalPxrd';

export const experimentalExtensions = ['xy', 'txt', 'csv', 'dat', 'xrdml', 'ras', 'rasx', 'raw'];

export async function readExperimentalPoints(path: string, python: string, converter: string) {
  const extension = extname(path).slice(1).toLowerCase();
  if (!experimentalExtensions.includes(extension)) throw new Error('Choose XY, TXT, CSV, DAT, XRDML, RAS, RASX or Bruker RAW data.');
  const text = ['xy', 'txt', 'csv', 'dat'].includes(extension) ? await readFile(path, 'utf8') : await new Promise<string>((resolve, reject) => {
    const child = spawn(python, ['-s', '-u', converter, path], {
      windowsHide: true, shell: false,
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', PYTHONIOENCODING: 'utf-8', PYTHONNOUSERSITE: '1' }
    });
    let output = '', errors = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('Instrument-file conversion timed out.')); }, 60_000);
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', (part: string) => {
      output += part;
      if (output.length > 20_000_000) { child.kill(); reject(new Error('Converted pattern is too large.')); }
    });
    child.stderr.on('data', (part: string) => { errors = (errors + part).slice(-4000); });
    child.once('error', () => { clearTimeout(timer); reject(new Error('The instrument-file converter runtime is unavailable. Restore the bundled Python runtime.')); });
    child.once('close', code => {
      clearTimeout(timer);
      if (code === 0) resolve(output);
      else reject(new Error(errors.trim() || 'Could not convert this instrument file.'));
    });
  });
  const points = parseExperimentalPxrd(text);
  if (points.length > 200_000) throw new Error('Choose a pattern with at most 200,000 points.');
  return points;
}
