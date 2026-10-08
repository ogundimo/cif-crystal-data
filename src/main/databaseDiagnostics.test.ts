import { describe, expect, it } from 'vitest';
import { buildDatabaseInitializationMessage } from './databaseDiagnostics';

describe('buildDatabaseInitializationMessage', () => {
  it('does not recommend resetting a newer database', () => {
    const message = buildDatabaseInitializationMessage('cif-local.db', new Error('Database schema version 10 is newer than supported version 8'));
    expect(message).toContain('has not been reset');
    expect(message).not.toContain('rename cif-local.db to');
  });
  it('includes the database location, recovery steps, and underlying reason', () => {
    const message = buildDatabaseInitializationMessage(
      'C:\\Users\\Example\\AppData\\cif-local.db',
      new Error('database is locked')
    );

    expect(message).toContain('C:\\Users\\Example\\AppData\\cif-local.db');
    expect(message).toContain('Close any other running copies');
    expect(message).toContain('rename cif-local.db to cif-local.db.backup');
    expect(message).toContain('database is locked');
  });

  it('formats non-Error causes without losing their value', () => {
    expect(buildDatabaseInitializationMessage('cif-local.db', 'permission denied')).toContain(
      'Technical reason: permission denied'
    );
  });
});
