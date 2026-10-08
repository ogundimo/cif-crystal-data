export function buildDatabaseInitializationMessage(databasePath: string, error: unknown): string {
  const reason = error instanceof Error && error.message ? error.message : String(error);
  if (/schema|newer than supported/i.test(reason)) return [
    'This application could not open the database because its schema is incompatible.',
    `Database location: ${databasePath}`,
    'Your database has not been reset. Open it with the newer application, or use a build that supports a compatible copy. Do not rename or delete the database to resolve a schema mismatch.',
    `Technical reason: ${reason}`
  ].join('\n\n');
  return [
    'The local CIF database could not be opened.',
    `Database location: ${databasePath}`,
    'Close any other running copies of X-ray Suite and confirm that this location is writable.',
    'If the problem persists, close the app and rename cif-local.db to cif-local.db.backup, then reopen the app to create a fresh database.',
    `Technical reason: ${reason}`
  ].join('\n\n');
}
