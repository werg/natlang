/**
 * Read-only query execution helpers.
 *
 * Builds safe sqlite3 command lines and validates that a candidate query
 * is read-only before execution. Never executes mutating statements.
 */

/** Single-quote a shell argument, escaping any embedded single quotes. */
export function shellQuote(arg: string): string {
  return "'" + arg.replace(/'/g, "'\\''") + "'";
}

/** Build a single-quoted sqlite3 command line for a read-only query. */
export function buildSqlite3Command(dbFile: string, sql: string): string {
  return "sqlite3 " + shellQuote(dbFile) + " " + shellQuote(sql);
}

/** Check that a query is read-only (SELECT/WITH only, no mutating keywords). */
export function isReadOnlyQuery(sql: string): boolean {
  const trimmed = sql.trim();
  if (!trimmed) return false;
  if (/^\s*(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|ATTACH|PRAGMA|VACUUM|REINDEX|ANALYZE)\b/i.test(trimmed)) {
    return false;
  }
  return /^\s*(SELECT|WITH)\b/i.test(trimmed);
}

/** Validate that a database filename is safe (non-empty, single-line, no path traversal). */
export function isSafeDbFile(dbFile: string): boolean {
  if (!dbFile || /[\u0000\r\n]/.test(dbFile)) return false;
  if (dbFile.startsWith('/') || /^[A-Za-z]:[\\/]/.test(dbFile)) return false;
  if (dbFile.includes('..')) return false;
  return true;
}
