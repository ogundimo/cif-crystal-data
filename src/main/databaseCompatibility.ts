import Database from 'better-sqlite3';
import { existsSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { CURRENT_SCHEMA_VERSION, migrateDatabase } from './migrations';

/** Keep older builds from modifying the newer application's database. */
export function compatibleDatabasePath(userDataPath: string): string {
  const original = join(userDataPath, 'cif-local.db');
  const compatible = join(userDataPath, `cif-local.schema${CURRENT_SCHEMA_VERSION}.db`);
  // Once separated, this build keeps using its own database across restarts.
  if (existsSync(compatible)) return compatible;
  if (!existsSync(original)) return original;
  const source = new Database(original, { readonly: true, fileMustExist: true });
  let temporary: string | undefined;
  let target: Database.Database | undefined;
  try {
    const version = source.pragma('user_version', { simple: true }) as number;
    if (version <= CURRENT_SCHEMA_VERSION) return original;
    if (version !== 10) throw new Error(`Database schema version ${version} is newer than supported version ${CURRENT_SCHEMA_VERSION}. Open it with the newer application; the database has not been changed.`);
    const columns = (table: string, db: Database.Database) => (db.prepare(`PRAGMA table_info("${table}")`).all() as { name: string }[]).map(c => c.name);
    if (!columns('imported_files', source).includes('entry_id') || !columns('entries', source).includes('source_key')) throw new Error('Unrecognized schema 10 layout. The original database has not been changed.');
    temporary = join(userDataPath, `cif-local.compatibility-${randomUUID()}.db`);
    target = new Database(temporary);
    target.pragma('foreign_keys = ON');
    migrateDatabase(target, temporary, false);
    const output = target;
    const names = new Map<number, string>();
    const used = new Set<string>();
    // Hold a read transaction so all copied tables describe the same snapshot.
    source.transaction(() => output.transaction(() => {
      for (const table of ['entries', 'entry_elements', 'atom_sites', 'publ_authors', 'symmetry_operations', 'atom_site_anisotropic', 'app_settings']) {
        const fields = columns(table, output);
        const available = columns(table, source);
        if (fields.some(field => !available.includes(field))) throw new Error(`Schema 10 is missing required ${table} columns. The original database has not been changed.`);
        const quoted = fields.map(field => `"${field}"`).join(',');
        const insert = output.prepare(`INSERT INTO "${table}" (${quoted}) VALUES (${fields.map(() => '?').join(',')})`);
        for (const row of source.prepare(`SELECT ${quoted} FROM "${table}"`).iterate() as Iterable<Record<string, unknown>>) {
          if (table === 'entries') {
            const id = Number(row.id);
            const base = String(row.source_filename ?? `entry-${id}.cif`);
            let name = base;
            let suffix = 0;
            while (used.has(name)) name = `${base} [entry ${id}${suffix++ ? '-'+suffix : ''}]`;
            used.add(name); names.set(id, name); row.source_filename = name;
          }
          insert.run(...fields.map(field => row[field]));
        }
      }
      const insertFile = output.prepare('INSERT INTO imported_files (source_filename, source_path, source_mtime_ms, source_size, data_block_index) VALUES (?, ?, ?, ?, ?)');
      for (const row of source.prepare('SELECT entry_id, source_path, source_mtime_ms, source_size, data_block_index FROM imported_files').iterate() as Iterable<{ entry_id: number; source_path: string; source_mtime_ms: number; source_size: number; data_block_index: number }>) {
        const name = names.get(row.entry_id);
        if (!name) throw new Error('Imported file references a missing entry. The original database has not been changed.');
        insertFile.run(name, row.source_path, row.source_mtime_ms, row.source_size, row.data_block_index);
      }
      output.prepare("INSERT INTO app_settings(key,value) VALUES('compatibility_source',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(original);
      output.prepare("INSERT INTO app_settings(key,value) VALUES('schema_version',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(String(CURRENT_SCHEMA_VERSION));
      if ((output.pragma('foreign_key_check') as unknown[]).length) throw new Error('Compatibility copy failed foreign-key validation.');
    })())();
    target.close(); target = undefined;
    if (existsSync(compatible)) {
      rmSync(temporary); temporary = undefined;
      return compatible;
    }
    renameSync(temporary, compatible); temporary = undefined;
    return compatible;
  } finally {
    source.close();
    if (target?.open) target.close();
    if (temporary) rmSync(temporary, { force: true });
  }
}
