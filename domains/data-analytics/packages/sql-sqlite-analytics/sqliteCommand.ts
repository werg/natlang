/**
 * Safe sqlite3 command builder for filenames with shell-special characters.
 *
 * The database file may contain characters like '?' that break an unquoted
 * shell argument (bash globbing / unexpected EOF). This helper wraps the
 * filename in single quotes so the command survives the shell verbatim.
 */

/** Single-quote a shell argument, escaping any embedded single quotes. */
export function shellQuote(arg: string): string {
  return "'" + arg.replace(/'/g, "'\\''") + "'";
}

/** Build a single-quoted sqlite3 command line for a read-only query. */
export function buildSqlite3Command(dbFile: string, sql: string): string {
  return "sqlite3 " + shellQuote(dbFile) + " " + shellQuote(sql);
}
