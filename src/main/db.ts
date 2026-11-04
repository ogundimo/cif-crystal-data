import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { join, isAbsolute } from 'node:path';
import { existsSync } from 'node:fs';
import type { CifEntry } from '../parser/cifParser';
import type {
  AtomSiteAnisotropicRow,
  AtomSiteRow,
  EntryRow,
  PublAuthorRow,
  RestraintRow,
  SearchFilter,
  SearchPageRequest,
  SearchPageResult,
  SearchSortColumn,
  SymmetryOperationRow
} from '../shared/types';
import { resolveElementSelection } from '../shared/periodicTableData';
import { migrateDatabase } from './migrations';
import { compatibleDatabasePath } from './databaseCompatibility';

let db: Database.Database | null = null;

export interface EntryWriteItem {
  sourceFilename: string;
  sourcePath?: string;
  sourceMtimeMs?: number;
  sourceSize?: number;
  dataBlockIndex?: number;
  recordFingerprint?: boolean;
  entry: CifEntry;
}

export interface FileFingerprint {
  path: string;
  mtimeMs: number;
  size: number;
}

export interface EntryWriteFailure {
  item: EntryWriteItem;
  error: unknown;
}

export interface EntryWriter {
  resolveSourceFilename?: (sourcePath:string, preferred:string, blockIndex:number) => string;
  writeBatch: (items: EntryWriteItem[]) => EntryWriteFailure[];
  isUnchanged?: (file: FileFingerprint) => boolean;
  removeStaleSourceEntries?: (sourcePath: string, activeSourceFilenames: string[]) => void;
}

export function initDb(userDataPath: string, appVersion?: string): Database.Database {
  const dbPath = compatibleDatabasePath(userDataPath);
  const databaseExisted = existsSync(dbPath);
  db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  try {
    migrateDatabase(db, dbPath, databaseExisted);
  } catch (error) {
    db.close(); db = null;
    throw error;
  }
  db.prepare(
    `INSERT INTO app_settings (key, value) VALUES ('schema_version', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(String(db.pragma('user_version', { simple: true })));
  if (appVersion) {
    db.prepare(
      `INSERT INTO app_settings (key, value) VALUES ('last_app_version', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    ).run(appVersion);
  }
  return db;
}

export function getDb(): Database.Database {
  if (!db) throw new Error('Database not initialized');
  return db;
}

/** Prepare one reusable writer whose batches commit once while each file remains atomic. */
export function createEntryWriter(database: Database.Database = getDb()): EntryWriter {
  const selectEntry = database.prepare('SELECT id FROM entries WHERE source_filename = ?');
  const sourceBlock = database.prepare('SELECT source_filename FROM imported_files WHERE source_path = ? AND data_block_index = ?');
  const sourceOwner = database.prepare('SELECT source_path FROM imported_files WHERE source_filename = ?');
  const reserved = new Map<string,string>();
  const updateEntry = database.prepare(
    `UPDATE entries SET formula = ?, cell_a = ?, cell_b = ?, cell_c = ?, cell_angle_alpha = ?,
     cell_angle_beta = ?, cell_angle_gamma = ?, cell_volume = ?, sg_number = ?,
     space_group = ?, reference = ?, level_struct_studies = ?, sample_type = ?,
     crystal_colour = ?, publ_title = ?, citation_doi = ?, database_code_ccdc = ?,
     database_code_csd = ?, database_code_icsd = ?, journal_language = ?, cell_a_angstrom = ?,
     cell_b_angstrom = ?, cell_c_angstrom = ?, formula_units_z = ?, radiation_type = ?,
     radiation_wavelength_angstrom = ? WHERE id = ?`
  );
  const deleteElements = database.prepare('DELETE FROM entry_elements WHERE entry_id = ?');
  const insertEntry = database.prepare(
    `INSERT INTO entries
     (source_filename, formula, cell_a, cell_b, cell_c, cell_angle_alpha, cell_angle_beta,
      cell_angle_gamma, cell_volume, sg_number, space_group, reference,
      level_struct_studies, sample_type, crystal_colour, publ_title, citation_doi,
      database_code_ccdc, database_code_csd, database_code_icsd, journal_language,
      cell_a_angstrom, cell_b_angstrom, cell_c_angstrom, formula_units_z, radiation_type,
      radiation_wavelength_angstrom)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertElement = database.prepare(
    'INSERT INTO entry_elements (entry_id, element, count) VALUES (?, ?, ?)'
  );
  const deleteAtomSites = database.prepare('DELETE FROM atom_sites WHERE entry_id = ?');
  const deletePublAuthors = database.prepare('DELETE FROM publ_authors WHERE entry_id = ?');
  const deleteSymmetryOperations = database.prepare(
    'DELETE FROM symmetry_operations WHERE entry_id = ?'
  );
  const deleteAtomSiteAnisotropic = database.prepare(
    'DELETE FROM atom_site_anisotropic WHERE entry_id = ?'
  );
  const insertPublAuthor = database.prepare(
    'INSERT INTO publ_authors (entry_id, author_order, name, address) VALUES (?, ?, ?, ?)'
  );
  const insertAtomSite = database.prepare(
    `INSERT INTO atom_sites
     (entry_id, site_order, type_symbol, site_label, symmetry_multiplicity, wyckoff_symbol,
      fract_x, fract_y, fract_z, occupancy, u_iso_or_equiv, b_iso_or_equiv)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertSymmetryOperation = database.prepare(
    `INSERT INTO symmetry_operations
     (entry_id, operation_order, operation_id, operation_xyz)
     VALUES (?, ?, ?, ?)`
  );
  const insertAtomSiteAnisotropic = database.prepare(
    `INSERT INTO atom_site_anisotropic
     (entry_id, site_order, site_label, u_11, u_22, u_33, u_12, u_13, u_23,
      b_11, b_22, b_33, b_12, b_13, b_23)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const selectFingerprint = database.prepare(
    `SELECT 1 FROM imported_files
     WHERE source_path = ? AND source_mtime_ms = ? AND source_size = ?`
  );
  const invalidateSource = database.prepare(
    'UPDATE imported_files SET source_mtime_ms = -1 WHERE source_path = ?'
  );
  const upsertFingerprint = database.prepare(
    `INSERT INTO imported_files (source_filename, source_path, source_mtime_ms, source_size, data_block_index)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(source_filename) DO UPDATE SET source_path = excluded.source_path,
       source_mtime_ms = excluded.source_mtime_ms, source_size = excluded.source_size,
       data_block_index = excluded.data_block_index`
  );
  const selectSourceEntries = database.prepare(
    'SELECT source_filename FROM imported_files WHERE source_path = ?'
  );
  const deleteEntry = database.prepare('DELETE FROM entries WHERE source_filename = ?');

  const writeOne = database.transaction((item: EntryWriteItem) => {
    const { sourceFilename, entry } = item;
    const existing = selectEntry.get(sourceFilename) as { id: number } | undefined;
    let entryId: number;
    if (existing) {
      entryId = existing.id;
      updateEntry.run(
        entry.formula,
        entry.cell_a,
        entry.cell_b,
        entry.cell_c,
        entry.cellAlpha,
        entry.cellBeta,
        entry.cellGamma,
        entry.cellVolume,
        entry.sg_number,
        entry.space_group,
        entry.reference,
        entry.level,
        entry.sampleType,
        entry.crystalColour,
        entry.publTitle,
        entry.citationDoi,
        entry.databaseCodeCcdc,
        entry.databaseCodeCsd,
        entry.databaseCodeIcsd,
        entry.journalLanguage,
        entry.cellAAngstrom,
        entry.cellBAngstrom,
        entry.cellCAngstrom,
        entry.formulaUnitsZ,
        entry.radiationType,
        entry.radiationWavelengthAngstrom,
        entryId
      );
    } else {
      const info = insertEntry.run(
        sourceFilename,
        entry.formula,
        entry.cell_a,
        entry.cell_b,
        entry.cell_c,
        entry.cellAlpha,
        entry.cellBeta,
        entry.cellGamma,
        entry.cellVolume,
        entry.sg_number,
        entry.space_group,
        entry.reference,
        entry.level,
        entry.sampleType,
        entry.crystalColour,
        entry.publTitle,
        entry.citationDoi,
        entry.databaseCodeCcdc,
        entry.databaseCodeCsd,
        entry.databaseCodeIcsd,
        entry.journalLanguage,
        entry.cellAAngstrom,
        entry.cellBAngstrom,
        entry.cellCAngstrom,
        entry.formulaUnitsZ,
        entry.radiationType,
        entry.radiationWavelengthAngstrom
      );
      entryId = Number(info.lastInsertRowid);
    }
    deleteElements.run(entryId);
    deleteAtomSites.run(entryId);
    deletePublAuthors.run(entryId);
    deleteSymmetryOperations.run(entryId);
    deleteAtomSiteAnisotropic.run(entryId);
    for (const el of entry.elements) {
      insertElement.run(entryId, el.element, el.count);
    }
    entry.atomSites.forEach((site, index) => {
      insertAtomSite.run(
        entryId,
        index,
        site.typeSymbol,
        site.siteLabel,
        site.symmetryMultiplicity,
        site.wyckoffSymbol,
        site.fractX,
        site.fractY,
        site.fractZ,
        site.occupancy,
        site.uIsoOrEquiv,
        site.bIsoOrEquiv
      );
    });
    entry.publAuthors.forEach((author, index) => {
      insertPublAuthor.run(entryId, index, author.name, author.address);
    });
    entry.symmetryOperations.forEach((operation, index) => {
      insertSymmetryOperation.run(entryId, index, operation.operationId, operation.operationXyz);
    });
    entry.atomSiteAnisotropic.forEach((site, index) => {
      insertAtomSiteAnisotropic.run(
        entryId,
        index,
        site.siteLabel,
        site.u11,
        site.u22,
        site.u33,
        site.u12,
        site.u13,
        site.u23,
        site.b11,
        site.b22,
        site.b33,
        site.b12,
        site.b13,
        site.b23
      );
    });
    if (
      item.sourcePath !== undefined &&
      item.sourceMtimeMs !== undefined &&
      item.sourceSize !== undefined
    ) {
      upsertFingerprint.run(
        sourceFilename,
        item.sourcePath,
        item.recordFingerprint === false ? -1 : item.sourceMtimeMs,
        item.sourceSize,
        item.dataBlockIndex ?? 0
      );
    }
  });

  const writeBatchTransaction = database.transaction((items: EntryWriteItem[]) => {
    const failures: EntryWriteFailure[] = [];
    for (const item of items) {
      try {
        // Nested better-sqlite3 transactions use savepoints, preserving per-file atomicity.
        writeOne(item);
      } catch (error) {
        failures.push({ item, error });
      }
    }
    // A physical file is complete only if every block was written successfully.
    for (const failure of failures) {
      if (failure.item.sourcePath !== undefined) invalidateSource.run(failure.item.sourcePath);
    }
    return failures;
  });

  return {
    writeBatch: writeBatchTransaction,
    resolveSourceFilename: (sourcePath,preferred,blockIndex) => {
      const existing = sourceBlock.get(sourcePath,blockIndex) as {source_filename:string}|undefined;
      if(existing) return existing.source_filename;
      const owner = reserved.get(preferred) ?? (sourceOwner.get(preferred) as {source_path:string}|undefined)?.source_path;
      // Older writers stored a relative filename/placeholder instead of an absolute source path.
      // Reattach those legacy rows by name, retaining their ID; distinct real paths remain separate.
      const name = owner && isAbsolute(owner) && owner !== sourcePath ? `${preferred} [${createHash('sha256').update(sourcePath).digest('hex').slice(0,12)}]` : preferred;
      reserved.set(name,sourcePath);
      return name;
    },
    isUnchanged: (file) => Boolean(selectFingerprint.get(file.path, file.mtimeMs, file.size)),
    removeStaleSourceEntries: database.transaction((sourcePath: string, activeSourceFilenames: string[]) => {
      const active = new Set(activeSourceFilenames);
      const rows = selectSourceEntries.all(sourcePath) as { source_filename: string }[];
      for (const row of rows) {
        if (!active.has(row.source_filename)) deleteEntry.run(row.source_filename);
      }
    })
  };
}

export function getAllEntries(): EntryRow[] {
  return getDb().prepare('SELECT * FROM entries ORDER BY id').all() as EntryRow[];
}

export function getEntryCount(database: Database.Database = getDb()): number {
  const row = database.prepare('SELECT COUNT(*) AS count FROM entries').get() as { count: number };
  return row.count;
}

export function getAtomSites(
  entryId: number,
  database: Database.Database = getDb()
): AtomSiteRow[] {
  return database
    .prepare('SELECT * FROM atom_sites WHERE entry_id = ? ORDER BY site_order')
    .all(entryId) as AtomSiteRow[];
}

export function getSymmetryOperations(
  entryId: number,
  database: Database.Database = getDb()
): SymmetryOperationRow[] {
  return database
    .prepare('SELECT * FROM symmetry_operations WHERE entry_id = ? ORDER BY operation_order')
    .all(entryId) as SymmetryOperationRow[];
}

export function getAtomSiteAnisotropic(
  entryId: number,
  database: Database.Database = getDb()
): AtomSiteAnisotropicRow[] {
  return database
    .prepare('SELECT * FROM atom_site_anisotropic WHERE entry_id = ? ORDER BY site_order')
    .all(entryId) as AtomSiteAnisotropicRow[];
}

export function getPublAuthors(
  entryId: number,
  database: Database.Database = getDb()
): PublAuthorRow[] {
  return database
    .prepare('SELECT * FROM publ_authors WHERE entry_id = ? ORDER BY author_order')
    .all(entryId) as PublAuthorRow[];
}

export interface CifExportSource {
  formula: string;
  sg_number: number | null;
  source_path: string | null;
  data_block_index: number;
}

export interface CifViewerSourceRecord {
  source_filename: string;
  source_path: string | null;
  data_block_index: number;
}

export function getCifViewerSourceRecord(
  entryId: number,
  database: Database.Database = getDb()
): CifViewerSourceRecord | null {
  return (database.prepare(
    `SELECT entries.source_filename, imported_files.source_path, imported_files.data_block_index
     FROM entries
     LEFT JOIN imported_files ON imported_files.source_filename = entries.source_filename
     WHERE entries.id = ?`
  ).get(entryId) as CifViewerSourceRecord | undefined) ?? null;
}

export function getCifExportSource(
  entryId: number,
  database: Database.Database = getDb()
): CifExportSource | null {
  return (database.prepare(
    `SELECT entries.formula, entries.sg_number, imported_files.source_path, imported_files.data_block_index
     FROM entries
     LEFT JOIN imported_files ON imported_files.source_filename = entries.source_filename
     WHERE entries.id = ?`
  ).get(entryId) as CifExportSource | undefined) ?? null;
}

/** Delete all imported CIF data in one transaction. Cascades remove entry_elements rows. */
export function clearAllEntries(database: Database.Database = getDb()): number {
  return database.transaction(() => database.prepare('DELETE FROM entries').run().changes)();
}

const IMPORT_FOLDER_SETTING = 'import_folder';

export function getExperimentalImportFolder(database: Database.Database = getDb()): string | null {
  const row = database.prepare('SELECT value FROM app_settings WHERE key = ?')
    .get('experimental_import_folder') as { value: string } | undefined;
  return row?.value ?? null;
}

export function setExperimentalImportFolder(folderPath: string, database: Database.Database = getDb()): void {
  database.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run('experimental_import_folder', folderPath);
}

export function getImportFolder(database: Database.Database = getDb()): string | null {
  const row = database
    .prepare('SELECT value FROM app_settings WHERE key = ?')
    .get(IMPORT_FOLDER_SETTING) as { value: string } | undefined;
  return row?.value ?? null;
}

export function setImportFolder(folderPath: string, database: Database.Database = getDb()): void {
  database
    .prepare(
      `INSERT INTO app_settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    )
    .run(IMPORT_FOLDER_SETTING, folderPath);
}

function buildElementCondition(
  elements: string[],
  exclude = false
): { sql: string; params: string[] } {
  if (elements.length === 0) return { sql: '1=1', params: [] };
  const placeholders = elements.map(() => '?').join(',');
  return {
    sql: `id ${exclude ? 'NOT IN' : 'IN'} (SELECT entry_id FROM entry_elements WHERE element IN (${placeholders}))`,
    params: elements
  };
}

function parseSgQuery(sgQuery: string | undefined): { sql: string; params: (string | number)[] } {
  if (!sgQuery || sgQuery.trim() === '') return { sql: '1=1', params: [] };
  const trimmed = sgQuery.trim();
  const rangeMatch = trimmed.match(/^(\d+)\s*-\s*(\d+)$/);
  if (rangeMatch) {
    return { sql: 'sg_number BETWEEN ? AND ?', params: [Number(rangeMatch[1]), Number(rangeMatch[2])] };
  }
  const n = Number(trimmed);
  if (Number.isFinite(n)) {
    return { sql: 'sg_number = ?', params: [n] };
  }
  return { sql: '1=1', params: [] };
}

function parseElementCountQuery(query: string | undefined): { sql: string; params: number[] } {
  if (!query || query.trim() === '') return { sql: '1=1', params: [] };
  const trimmed = query.trim();
  const rangeMatch = trimmed.match(/^(\d+)\s*-\s*(\d+)$/);
  if (rangeMatch) {
    return {
      sql: 'id IN (SELECT entry_id FROM entry_elements GROUP BY entry_id HAVING COUNT(DISTINCT element) BETWEEN ? AND ?)',
      params: [Number(rangeMatch[1]), Number(rangeMatch[2])]
    };
  }
  const n = Number(trimmed);
  if (Number.isFinite(n)) {
    return {
      sql: 'id IN (SELECT entry_id FROM entry_elements GROUP BY entry_id HAVING COUNT(DISTINCT element) = ?)',
      params: [n]
    };
  }
  return { sql: '1=1', params: [] };
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

interface ResolvedElementGroup {
  elements: string[];
  exclude: boolean;
}

function resolveFilterElementGroups(filter: SearchFilter): ResolvedElementGroup[] {
  if (filter.elementSelections) {
    return filter.elementSelections
      .map((selection) => ({
        elements: resolveElementSelection(selection),
        exclude: Boolean(selection.exclude)
      }))
      .filter((group) => group.elements.length > 0);
  }

  const legacyResolved = filter.elementSelection ? resolveElementSelection(filter.elementSelection) : [];
  const firstElementGroup = [...new Set([...(filter.slot1 ?? []), ...legacyResolved])];
  return [
    { elements: firstElementGroup, exclude: Boolean(filter.elementSelection?.exclude) },
    { elements: filter.slot2 ?? [], exclude: false },
    { elements: filter.slot3 ?? [], exclude: false },
    { elements: filter.slot4 ?? [], exclude: false }
  ].filter((group) => group.elements.length > 0);
}

export function buildWhereClause(filter: SearchFilter): { sql: string; params: (string | number)[] } {
  const clauses: string[] = [];
  const params: (string | number)[] = [];

  const elementGroups = resolveFilterElementGroups(filter);
  if (elementGroups.length > 0) {
    const groupClauses: string[] = [];
    for (const group of elementGroups) {
      const c = buildElementCondition(group.elements, group.exclude);
      groupClauses.push(c.sql);
      params.push(...c.params);
    }
    if (groupClauses.length > 1) {
      const joiner = filter.elementSelections ? ' AND ' : filter.mode === 'OR' ? ' OR ' : ' AND ';
      clauses.push(`(${groupClauses.join(joiner)})`);
    } else {
      clauses.push(groupClauses[0]);
    }
  }

  if (filter.aMin !== undefined) {
    clauses.push('cell_a >= ?');
    params.push(filter.aMin / 10);
  }
  if (filter.aMax !== undefined) {
    clauses.push('cell_a <= ?');
    params.push(filter.aMax / 10);
  }
  if (filter.bMin !== undefined) {
    clauses.push('cell_b >= ?');
    params.push(filter.bMin / 10);
  }
  if (filter.bMax !== undefined) {
    clauses.push('cell_b <= ?');
    params.push(filter.bMax / 10);
  }
  if (filter.cMin !== undefined) {
    clauses.push('cell_c >= ?');
    params.push(filter.cMin / 10);
  }
  if (filter.cMax !== undefined) {
    clauses.push('cell_c <= ?');
    params.push(filter.cMax / 10);
  }

  const sg = parseSgQuery(filter.sgQuery);
  if (sg.sql !== '1=1') {
    clauses.push(filter.sgExclude ? `NOT (${sg.sql})` : sg.sql);
    params.push(...sg.params);
  }

  if (filter.spaceGroupQuery && filter.spaceGroupQuery.trim() !== '') {
    clauses.push(`LOWER(space_group) ${filter.spaceGroupExclude ? 'NOT LIKE' : 'LIKE'} ? ESCAPE '\\'`);
    params.push(`%${escapeLike(filter.spaceGroupQuery.trim().toLowerCase())}%`);
  }

  if (filter.referenceQuery && filter.referenceQuery.trim() !== '') {
    clauses.push(`LOWER(reference) ${filter.referenceExclude ? 'NOT LIKE' : 'LIKE'} ? ESCAPE '\\'`);
    params.push(`%${escapeLike(filter.referenceQuery.trim().toLowerCase())}%`);
  }

  if (filter.level && filter.level.trim() !== '') {
    clauses.push('level_struct_studies = ?');
    params.push(filter.level);
  }

  const ec = parseElementCountQuery(filter.elementCountQuery);
  if (ec.sql !== '1=1') {
    clauses.push(filter.elementCountExclude ? `NOT (${ec.sql})` : ec.sql);
    params.push(...ec.params);
  }

  return { sql: clauses.length ? clauses.join(' AND ') : '1=1', params };
}

export function searchEntries(filter: SearchFilter): EntryRow[] {
  const { sql, params } = buildWhereClause(filter);
  return getDb()
    .prepare(`SELECT * FROM entries WHERE ${sql} ORDER BY id`)
    .all(...params) as EntryRow[];
}

const SEARCH_SORT_COLUMNS: ReadonlySet<SearchSortColumn> = new Set([
  'formula', 'cell_a', 'cell_b', 'cell_c', 'sg_number', 'space_group', 'reference',
  'level_struct_studies'
]);

export function searchEntriesPage(
  request: SearchPageRequest,
  database: Database.Database = getDb()
): SearchPageResult {
  const { sql, params } = buildWhereClause(request.filter);
  const limit = Math.min(1_000, Math.max(1, Math.trunc(request.limit)));
  const offset = Math.max(0, Math.trunc(request.offset));
  const sortColumn = request.sortColumn && SEARCH_SORT_COLUMNS.has(request.sortColumn)
    ? request.sortColumn
    : 'id';
  const sortDirection = request.sortDirection === 'desc' ? 'DESC' : 'ASC';
  const total = (database.prepare(`SELECT COUNT(*) AS count FROM entries WHERE ${sql}`)
    .get(...params) as { count: number }).count;
  const rows = database.prepare(
    `SELECT * FROM entries WHERE ${sql} ORDER BY ${sortColumn} ${sortDirection}, id ASC LIMIT ? OFFSET ?`
  ).all(...params, limit, offset) as EntryRow[];
  return { rows, total };
}

export function availableElements(filter: SearchFilter, database: Database.Database = getDb()): string[] {
  const { sql, params } = buildWhereClause(filter);
  return (database.prepare(`SELECT DISTINCT element FROM entry_elements WHERE entry_id IN (SELECT id FROM entries WHERE ${sql}) ORDER BY element`)
    .all(...params) as { element: string }[]).map(row => row.element);
}

export function countForFilter(filter: SearchFilter): number {
  const { sql, params } = buildWhereClause(filter);
  const row = getDb()
    .prepare(`SELECT COUNT(*) as c FROM entries WHERE ${sql}`)
    .get(...params) as { c: number };
  return row.c;
}

/** Compute live "restraints" rows: one per active filter field, plus a combined total. */
export function computeRestraints(filter: SearchFilter): RestraintRow[] {
  const rows: RestraintRow[] = [];

  const slot1 = filter.slot1 ?? [];
  const slot2 = filter.slot2 ?? [];
  const slot3 = filter.slot3 ?? [];
  const slot4 = filter.slot4 ?? [];
  const elementGroups = resolveFilterElementGroups(filter);
  if (elementGroups.length) {
    const content = elementGroups
      .map((group) => `${group.exclude ? 'NOT ' : ''}(${group.elements.join(' OR ')})`)
      .join(filter.elementSelections ? ' AND ' : ` ${filter.mode} `);
    const n = countForFilter({
      slot1,
      slot2,
      slot3,
      slot4,
      mode: filter.mode,
      elementSelections: filter.elementSelections,
      elementSelection: filter.elementSelection
    });
    rows.push({ field: 'Elements', content, entries: n });
  }

  if (filter.aMin !== undefined || filter.aMax !== undefined) {
    const n = countForFilter({ slot1: [], slot2: [], mode: 'AND', aMin: filter.aMin, aMax: filter.aMax });
    rows.push({
      field: 'Cell length a',
      content: `${filter.aMin ?? '...'} - ${filter.aMax ?? '...'} Å`,
      entries: n
    });
  }
  if (filter.bMin !== undefined || filter.bMax !== undefined) {
    const n = countForFilter({ slot1: [], slot2: [], mode: 'AND', bMin: filter.bMin, bMax: filter.bMax });
    rows.push({
      field: 'Cell length b',
      content: `${filter.bMin ?? '...'} - ${filter.bMax ?? '...'} Å`,
      entries: n
    });
  }
  if (filter.cMin !== undefined || filter.cMax !== undefined) {
    const n = countForFilter({ slot1: [], slot2: [], mode: 'AND', cMin: filter.cMin, cMax: filter.cMax });
    rows.push({
      field: 'Cell length c',
      content: `${filter.cMin ?? '...'} - ${filter.cMax ?? '...'} Å`,
      entries: n
    });
  }

  if (filter.sgQuery && filter.sgQuery.trim() !== '') {
    const n = countForFilter({ slot1: [], slot2: [], mode: 'AND', sgQuery: filter.sgQuery, sgExclude: filter.sgExclude });
    rows.push({ field: 'Space group number', content: filter.sgExclude ? `NOT('${filter.sgQuery}')` : filter.sgQuery, entries: n });
  }

  if (filter.spaceGroupQuery && filter.spaceGroupQuery.trim() !== '') {
    const n = countForFilter({ slot1: [], slot2: [], mode: 'AND', spaceGroupQuery: filter.spaceGroupQuery, spaceGroupExclude: filter.spaceGroupExclude });
    rows.push({ field: 'Space group', content: filter.spaceGroupExclude ? `NOT('${filter.spaceGroupQuery}')` : filter.spaceGroupQuery, entries: n });
  }

  if (filter.referenceQuery && filter.referenceQuery.trim() !== '') {
    const n = countForFilter({ slot1: [], slot2: [], mode: 'AND', referenceQuery: filter.referenceQuery, referenceExclude: filter.referenceExclude });
    rows.push({ field: 'Reference', content: filter.referenceExclude ? `NOT('${filter.referenceQuery}')` : filter.referenceQuery, entries: n });
  }

  if (filter.level && filter.level.trim() !== '') {
    const n = countForFilter({ slot1: [], slot2: [], mode: 'AND', level: filter.level });
    rows.push({ field: 'Level struct. studies', content: filter.level, entries: n });
  }

  if (filter.elementCountQuery && filter.elementCountQuery.trim() !== '') {
    const n = countForFilter({ slot1: [], slot2: [], mode: 'AND', elementCountQuery: filter.elementCountQuery, elementCountExclude: filter.elementCountExclude });
    rows.push({ field: 'Number of elements', content: filter.elementCountExclude ? `NOT('${filter.elementCountQuery}')` : filter.elementCountQuery, entries: n });
  }

  if (rows.length > 0) {
    const total = countForFilter(filter);
    rows.push({ field: 'Total', content: `(${rows.map((r) => r.field).join(' AND ')})`, entries: total });
  }

  return rows;
}
