import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildCifExportFilename, buildPxrdExportFilename, exportCifBlock, sanitizeFilenamePart } from './exportCif';

vi.mock('node:fs/promises', { spy: true });

describe('CIF export filename', () => {
  it('uses Formula_SG-number.cif', () => {
    expect(buildCifExportFilename('Eu3S9Sb4', 62)).toBe('Eu3S9Sb4_62.cif');
  });

  it('uses Formula_SG-number.xy for diffraction patterns', () => {
    expect(buildPxrdExportFilename('Eu3S9Sb4', 62)).toBe('Eu3S9Sb4_62.xy');
  });

  it('sanitizes characters that are invalid in Windows filenames', () => {
    expect(sanitizeFilenamePart('Fe/O:* ')).toBe('Fe_O__');
  });
});

it('uses unk in export filenames when the imported space group is absent',()=>{expect(buildCifExportFilename('Ag1S2Sb1',null)).toBe('Ag1S2Sb1_unk.cif');});

describe('CIF export file identity', () => {
  const selected = 'data_selected\n_chemical_formula_sum "Na Cl"\n';
  const fullSource = 'data_first\n_chemical_formula_sum "Si"\n\n' + selected;
  const overwrite = 'Cannot overwrite the original CIF file. Please choose a different destination.';
  const hash = (buffer: Buffer | string) => createHash('sha256').update(buffer).digest('hex');
  let root: string;
  let source: string;

  beforeEach(async () => {
    root = await fs.mkdtemp(join(tmpdir(), 'xray-cif-export-'));
    source = join(root, 'Original.cif');
    await fs.writeFile(source, fullSource);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    try {
      expect(hash(await fs.readFile(source))).toBe(hash(fullSource));
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  const save = (destination?: string) => exportCifBlock(source, 1, async () => destination);

  async function supportedAlias(make: () => Promise<void>, skip: (note?: string) => never) {
    try {
      await make();
    } catch (error) {
      if (['EPERM', 'EACCES', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS'].includes((error as NodeJS.ErrnoException).code ?? '')) {
        skip(`Filesystem alias unavailable: ${(error as NodeJS.ErrnoException).code}`);
      }
      throw error;
    }
  }

  it('rejects the exact source path', async () => {
    await expect(save(source)).rejects.toThrow(overwrite);
  });

  it('respects the volume’s actual case behavior', async () => {
    const variant = join(root, 'original.CIF');
    const resolves = await fs.stat(variant).then(() => true, error => {
      if (error.code === 'ENOENT') return false;
      throw error;
    });
    if (resolves) await expect(save(variant)).rejects.toThrow(overwrite);
    else {
      await expect(save(variant)).resolves.toBe(variant);
      expect(await fs.readFile(variant, 'utf8')).toBe(selected);
    }
  });

  it('rejects a symlink alias', async ({ skip }) => {
    const alias = join(root, 'symlink.cif');
    await supportedAlias(() => fs.symlink(source, alias, 'file'), skip);
    await expect(save(alias)).rejects.toThrow(overwrite);
  });

  it('rejects a hardlink alias', async ({ skip }) => {
    const alias = join(root, 'hardlink.cif');
    await supportedAlias(() => fs.link(source, alias), skip);
    await expect(save(alias)).rejects.toThrow(overwrite);
  });

  it.skipIf(process.platform !== 'win32')('rejects a Windows junction alias', async ({ skip }) => {
    const directory = join(root, 'source-directory');
    const alias = join(root, 'junction');
    await fs.mkdir(directory);
    await fs.rename(source, join(directory, 'Original.cif'));
    source = join(directory, 'Original.cif');
    await supportedAlias(() => fs.symlink(directory, alias, 'junction'), skip);
    await expect(save(join(alias, 'Original.cif'))).rejects.toThrow(overwrite);
  });

  it('exports the selected block to a similarly named new file', async () => {
    const destination = join(root, 'Original-copy.cif');
    await expect(save(destination)).resolves.toBe(destination);
    expect(await fs.readFile(destination, 'utf8')).toBe(selected);
  });

  it('overwrites an unrelated file, removing all previous trailing bytes', async () => {
    const destination = join(root, 'existing.cif');
    await fs.writeFile(destination, fullSource.repeat(5));
    await expect(save(destination)).resolves.toBe(destination);
    expect(await fs.readFile(destination, 'utf8')).toBe(selected);
  });

  it('does nothing if the save dialog is cancelled', async () => {
    await expect(save()).resolves.toBeUndefined();
    expect(await fs.readdir(root)).toEqual(['Original.cif']);
  });

  it('fails closed when the destination is inaccessible', async () => {
    const destination = join(root, 'inaccessible.cif');
    const actual = await vi.importActual<typeof fs>('node:fs/promises');
    vi.mocked(fs.stat).mockImplementation((...args) => {
      if (args[0] === destination) return Promise.reject(Object.assign(new Error('Access denied'), { code: 'EACCES' }));
      return actual.stat(...args);
    });
    await expect(save(destination)).rejects.toThrow('Could not inspect the CIF export destination');
  });

  it('rejects an alias substituted between the path check and open', async ({ skip }) => {
    const destination = join(root, 'replaced.cif');
    const alias = join(root, 'hardlink.cif');
    await supportedAlias(() => fs.link(source, alias), skip);
    await fs.writeFile(destination, 'unrelated');
    const actual = await vi.importActual<typeof fs>('node:fs/promises');
    vi.mocked(fs.open).mockImplementation(async (...args) => {
      if (args[0] === destination) await actual.rename(alias, destination);
      return actual.open(...args);
    });
    await expect(save(destination)).rejects.toThrow(overwrite);
  });

  it('uses exclusive creation if an alias appears where there was no file', async ({ skip }) => {
    const destination = join(root, 'appeared.cif');
    const alias = join(root, 'hardlink.cif');
    await supportedAlias(() => fs.link(source, alias), skip);
    const actual = await vi.importActual<typeof fs>('node:fs/promises');
    vi.mocked(fs.open).mockImplementation(async (...args) => {
      if (args[0] === destination) await actual.rename(alias, destination);
      return actual.open(...args);
    });
    await expect(save(destination)).rejects.toThrow('Could not open the CIF export destination');
  });

  it('cannot redirect the write after the final source check', async ({ skip }) => {
    const destination = join(root, 'late-swap.cif');
    const moved = join(root, 'moved.cif');
    const alias = join(root, 'hardlink.cif');
    await supportedAlias(() => fs.link(source, alias), skip);
    await fs.writeFile(destination, 'unrelated');
    const actual = await vi.importActual<typeof fs>('node:fs/promises');
    vi.mocked(fs.stat).mockImplementation(async (...args) => {
      const result = await actual.stat(...args);
      if (args[0] === source) {
        await actual.rename(destination, moved);
        await actual.rename(alias, destination);
      }
      return result;
    });
    await expect(save(destination)).rejects.toThrow('The CIF export destination changed during writing');
    expect(await fs.readFile(moved, 'utf8')).toBe(selected);
  });
});
