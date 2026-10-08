import { afterAll, beforeAll, expect, test } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { readExperimentalPoints } from './experimentalImport';
import { refinementPythonPath } from './refinementRuntime';

let folder: string;
const python = refinementPythonPath(resolve('.tools/rietx-runtime'));
const converter = resolve('engine/convert_pxrd.py');
beforeAll(async () => { folder = await mkdtemp(join(tmpdir(), 'pxrd-converter-')); });
afterAll(async () => { await rm(folder, { recursive: true, force: true }); });

test('instrument conversion returns the same plot/refinement points as XY', async () => {
  const xml = join(folder, 'instrument.XRDML');
  const xy = join(folder, 'plain.xy');
  await writeFile(xml, '<xrdMeasurements><xrdMeasurement><scan><dataPoints><positions axis="2Theta"><startPosition>10</startPosition><endPosition>11</endPosition></positions><intensities>2 8 4</intensities></dataPoints></scan></xrdMeasurement></xrdMeasurements>');
  await writeFile(xy, '10 2\n10.5 8\n11 4');
  expect(await readExperimentalPoints(xml, python, converter)).toEqual(await readExperimentalPoints(xy, 'unused', 'unused'));
}, 30_000);

test('conversion errors are surfaced and unsupported files are rejected', async () => {
  const path = join(folder, 'broken.raw');
  await writeFile(path, 'not a raw scan');
  await expect(readExperimentalPoints(path, python, converter)).rejects.toThrow('RAW signatures');
  await expect(readExperimentalPoints('file.exe', python, converter)).rejects.toThrow('Choose XY');
}, 30_000);
