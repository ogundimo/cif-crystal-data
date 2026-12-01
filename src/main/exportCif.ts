import { constants, type BigIntStats } from 'node:fs';
import { open, readFile, stat, type FileHandle } from 'node:fs/promises';
import { splitCifDataBlocks } from '../parser/cifParser';

const WINDOWS_RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

export function sanitizeFilenamePart(value: string): string {
  const sanitized = value
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/g, '')
    .trim();
  if (!sanitized) return 'compound';
  return WINDOWS_RESERVED_NAME.test(sanitized) ? `_${sanitized}` : sanitized;
}

export function buildCifExportFilename(formula: string, spaceGroupNumber: number | null): string {
  return `${sanitizeFilenamePart(formula)}_${spaceGroupNumber ?? 'unk'}.cif`;
}

export function buildPxrdExportFilename(formula: string, spaceGroupNumber: number | null): string {
  return `${sanitizeFilenamePart(formula)}_${spaceGroupNumber ?? 'unk'}.xy`;
}

export async function readCifDataBlock(source: string | FileHandle, blockIndex: number): Promise<string> {
  const text = typeof source === 'string' ? await readFile(source, 'utf8') : await source.readFile('utf8');
  const block = splitCifDataBlocks(text)[blockIndex];
  if (!block) throw new Error(`CIF data block ${blockIndex + 1} is no longer available.`);
  return block.text;
}

const ORIGINAL_CIF = 'Cannot overwrite the original CIF file. Please choose a different destination.';
const NONBLOCK = constants.O_NONBLOCK ?? 0;
const sameFile = (a: BigIntStats, b: BigIntStats) => a.dev === b.dev && a.ino === b.ino;

function requireFileIdentity(info: BigIntStats, label: string): void {
  if (!info.isFile() || info.ino === 0n) {
    throw new Error(`Cannot verify the ${label} as a regular file. CIF export stopped.`);
  }
}

async function destinationInfo(path: string): Promise<BigIntStats | undefined> {
  try {
    return await stat(path, { bigint: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw new Error('Could not inspect the CIF export destination. Check its permissions and choose a different destination if needed.', { cause: error });
  }
}

export async function exportCifBlock(
  sourcePath: string, blockIndex: number, chooseDestination: () => Promise<string | undefined>
): Promise<string | undefined> {
  const source = await open(sourcePath, constants.O_RDONLY | NONBLOCK).catch(error => {
    throw new Error(`Could not open the original CIF file: ${sourcePath}`, { cause: error });
  });
  try {
    const original = await source.stat({ bigint: true });
    requireFileIdentity(original, 'original CIF');
    const destination = await chooseDestination();
    if (!destination) return;

    const existing = await destinationInfo(destination);
    if (existing) {
      requireFileIdentity(existing, 'CIF export destination');
      if (sameFile(original, existing)) throw new Error(ORIGINAL_CIF);
    }
    const contents = await readCifDataBlock(source, blockIndex);
    // Open without truncating. If the path was absent, exclusive creation refuses
    // a competing file or a dangling symlink instead of following it.
    const flags = constants.O_WRONLY | NONBLOCK | (existing ? 0 : constants.O_CREAT | constants.O_EXCL);
    const target = await open(destination, flags).catch(error => {
      throw new Error('Could not open the CIF export destination. It may have changed or be inaccessible. Please choose a different destination.', { cause: error });
    });
    try {
      const opened = await target.stat({ bigint: true });
      requireFileIdentity(opened, 'CIF export destination');
      if (sameFile(original, opened)) throw new Error(ORIGINAL_CIF);
      const currentDestination = await destinationInfo(destination);
      if (currentDestination && sameFile(original, currentDestination)) throw new Error(ORIGINAL_CIF);
      if ((existing && !sameFile(existing, opened)) || !currentDestination || !sameFile(opened, currentDestination)) {
        throw new Error('The CIF export destination changed. Please choose the destination again.');
      }
      const currentSource = await stat(sourcePath, { bigint: true }).catch(error => {
        throw new Error('Could not recheck the original CIF file. CIF export stopped.', { cause: error });
      });
      if (!sameFile(original, currentSource)) throw new Error('The original CIF file changed. CIF export stopped.');

      // Write and resize only the verified open file. No path-based write or
      // rename can follow a replacement link after the last identity check.
      await target.writeFile(contents, 'utf8');
      await target.truncate(Buffer.byteLength(contents, 'utf8'));
      const finalDestination = await destinationInfo(destination);
      if (!finalDestination || !sameFile(opened, finalDestination)) {
        throw new Error('The CIF export destination changed during writing. Check the destination and export again.');
      }
    } finally {
      await target.close();
    }
    return destination;
  } finally {
    await source.close();
  }
}
