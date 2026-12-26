/**
 * Executable SQLite schema inspector, read-only query verifier, and clean `.sql` writer.
 *
 * Composes `sqlHelper.ts` and `sqliteCommand.ts` with the caller's shell/file helpers (`sh`, `write`)
 * so agents inspect real tables, columns, foreign keys, row counts, and sample rows, verify candidate
 * queries with row/null/type diagnostics, and write verified single-statement `.sql` files cleanly.
 */
import { detectSqlTraps, quoteIdentifier, type SqlTrapWarning } from './sqlHelper.js';
import { shellQuote } from './sqliteCommand.js';

export interface ShellExecOutput {
  exitCode?: number;
  code?: number;
  stdout?: string;
  stderr?: string;
  output?: string;
}

export type ShellExecLike = (command: string) => Promise<ShellExecOutput | string>;

export type ShellEnvLike = {
  exec: ShellExecLike;
  writeFile?: (path: string, content: string) => Promise<unknown>;
};

export type ShellExecOrEnv = ShellExecLike | ShellEnvLike;

function resolveShellExec(execOrEnv: ShellExecOrEnv): ShellExecLike {
  if (typeof execOrEnv === 'function') return execOrEnv;
  if (execOrEnv && typeof execOrEnv === 'object' && typeof execOrEnv.exec === 'function') {
    return (command: string) => execOrEnv.exec(command);
  }
  throw new TypeError('Expected a shell executor function (sh) or an env object providing exec(command).');
}

export interface SqliteColumnSchema {
  cid: number;
  name: string;
  type: string;
  notnull: boolean;
  defaultValue: string | null;
  primaryKey: boolean;
}

export interface SqliteForeignKey {
  id: number;
  table: string;
  from: string;
  to: string;
}

export interface SqliteTableSummary {
  name: string;
  ddl: string;
  rowCount: number;
  columns: SqliteColumnSchema[];
  foreignKeys: SqliteForeignKey[];
  sampleRows: Record<string, unknown>[];
}

export interface SqliteDatabaseInspection {
  dbFile: string;
  tables: SqliteTableSummary[];
  summaryText: string;
}

export interface SqliteColumnDiagnostic {
  column: string;
  nonNullCount: number;
  nullCount: number;
  distinctCount: number;
  types: string[];
  sampleValues: unknown[];
}

export interface SqliteQueryVerificationResult {
  ok: boolean;
  dbFile: string;
  sql: string;
  readOnly: boolean;
  trapWarnings: SqlTrapWarning[];
  exitCode: number;
  error: string | null;
  columns: string[];
  rowCount: number;
  columnDiagnostics: SqliteColumnDiagnostic[];
  sampleRows: Record<string, unknown>[];
  sanityWarnings: string[];
}

export interface SqliteWriteVerifyResult extends SqliteQueryVerificationResult {
  writtenPath: string | null;
}

function stripSqlCommentsAndLiterals(sql: string): string {
  return sql
    .replace(/--[^\r\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/'(?:''|[^'])*'/g, "''");
}

/** Strip surrounding markdown fences, normalize trailing whitespace, and ensure a single trailing semicolon. */
export function formatCleanSql(sql: string): string {
  let cleaned = sql.trim();
  const fenceMatch = cleaned.match(/^```(?:sql|sqlite)?\s*\r?\n([\s\S]*?)\r?\n```$/i);
  if (fenceMatch && fenceMatch[1]) {
    cleaned = fenceMatch[1].trim();
  }
  const withoutTrailingSemi = cleaned.replace(/;+\s*$/, '').trim();
  return withoutTrailingSemi ? `${withoutTrailingSemi};\n` : '';
}

/** Check that SQL is a single read-only SELECT or WITH ... SELECT statement with no mutating verbs or statement smuggling. */
export function isReadOnlySql(sql: string): boolean {
  const formatted = formatCleanSql(sql);
  if (!formatted) return false;
  const stripped = stripSqlCommentsAndLiterals(formatted).trim();
  const withoutEndSemi = stripped.replace(/;+\s*$/, '').trim();
  if (!withoutEndSemi) return false;
  if (withoutEndSemi.includes(';')) return false;
  if (!/^(?:SELECT|WITH)\b/i.test(withoutEndSemi)) return false;
  if (/\b(?:INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|ATTACH|DETACH|VACUUM|REINDEX|PRAGMA)\b/i.test(withoutEndSemi)) {
    return false;
  }
  return true;
}

/** Validate a relative database or output filename (single-line, non-empty, no traversal). */
export function assertSafeRelativePath(filePath: string, label: string = 'path'): void {
  if (!filePath || /[\u0000\r\n]/.test(filePath)) {
    throw new Error(`${label} must be a non-empty single-line path.`);
  }
  if (filePath.includes('..')) {
    throw new Error(`${label} must not contain parent traversal (..).`);
  }
}

/** Build a read-only `sqlite3 -readonly -json` command safely quoting both database path and SQL. */
export function buildSqliteJsonCommand(dbFile: string, sql: string): string {
  assertSafeRelativePath(dbFile, 'dbFile');
  return `sqlite3 -readonly -json ${shellQuote(dbFile)} ${shellQuote(sql)}`;
}

function normalizeExec(raw: ShellExecOutput | string): { exitCode: number; stdout: string; stderr: string } {
  if (typeof raw === 'string') {
    return { exitCode: 0, stdout: raw, stderr: '' };
  }
  const exitCode = typeof raw.exitCode === 'number'
    ? raw.exitCode
    : (typeof raw.code === 'number' ? raw.code : 0);
  return {
    exitCode,
    stdout: String(raw.stdout ?? raw.output ?? ''),
    stderr: String(raw.stderr ?? ''),
  };
}

/** Parse `sqlite3 -json` stdout into an array of row objects (empty stdout yields `[]`). */
export function parseSqliteJsonRows(stdout: string): Record<string, unknown>[] {
  const trimmed = stdout.trim();
  if (!trimmed) return [];
  const parsed = JSON.parse(trimmed) as unknown;
  if (!Array.isArray(parsed)) {
    throw new Error('Expected JSON array from sqlite3 -json output.');
  }
  const rows: Record<string, unknown>[] = [];
  for (const item of parsed) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      rows.push(item as Record<string, unknown>);
    }
  }
  return rows;
}

function valueTypeLabel(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 'non-finite';
    return Number.isInteger(value) ? 'integer' : 'float';
  }
  if (typeof value === 'boolean') return 'boolean';
  if (typeof value === 'string') return 'string';
  return typeof value;
}

/** Compute row-count, null-rate, distinct-count, and value-type sanity diagnostics for query result rows. */
export function analyzeQueryRows(
  rows: readonly Record<string, unknown>[],
  sampleLimit: number = 5,
): {
  columns: string[];
  rowCount: number;
  columnDiagnostics: SqliteColumnDiagnostic[];
  sampleRows: Record<string, unknown>[];
  sanityWarnings: string[];
} {
  const rowCount = rows.length;
  const sampleCap = Math.max(1, Math.floor(sampleLimit));
  const sanityWarnings: string[] = [];

  if (rowCount === 0) {
    sanityWarnings.push('empty_result: query returned 0 rows; verify filter literals, casing, and join keys.');
    return {
      columns: [],
      rowCount: 0,
      columnDiagnostics: [],
      sampleRows: [],
      sanityWarnings,
    };
  }

  const columns = Object.keys(rows[0] ?? {});
  const columnDiagnostics: SqliteColumnDiagnostic[] = [];

  for (const col of columns) {
    let nullCount = 0;
    let nonNullCount = 0;
    const distinct = new Set<string>();
    const types = new Set<string>();
    const sampleValues: unknown[] = [];

    for (const row of rows) {
      const val = row[col];
      const t = valueTypeLabel(val);
      types.add(t);
      if (val === null || val === undefined) {
        nullCount += 1;
      } else {
        nonNullCount += 1;
        distinct.add(JSON.stringify(val));
        if (sampleValues.length < 3) {
          sampleValues.push(val);
        }
      }
    }

    const sortedTypes = [...types].sort();
    columnDiagnostics.push({
      column: col,
      nonNullCount,
      nullCount,
      distinctCount: distinct.size,
      types: sortedTypes,
      sampleValues,
    });

    if (nonNullCount === 0) {
      sanityWarnings.push(`all_null_column:${col}: every returned value is NULL.`);
    } else if (nullCount > 0 && nullCount / rowCount >= 0.5) {
      sanityWarnings.push(`high_null_rate:${col}: ${nullCount}/${rowCount} rows are NULL.`);
    }
    const nonNullTypes = sortedTypes.filter((t) => t !== 'null');
    if (nonNullTypes.includes('string') && (nonNullTypes.includes('integer') || nonNullTypes.includes('float'))) {
      sanityWarnings.push(`mixed_types:${col}: mixes string and numeric values (${nonNullTypes.join(', ')}).`);
    }
    if (sortedTypes.includes('non-finite')) {
      sanityWarnings.push(`non_finite_value:${col}: contains NaN or Infinity.`);
    }
  }

  return {
    columns,
    rowCount,
    columnDiagnostics,
    sampleRows: rows.slice(0, sampleCap),
    sanityWarnings,
  };
}

export interface SqliteCompactTableSchema {
  name: string;
  ddl: string;
  columns: string[];
  foreignKeys: string[];
}

export interface SqliteCompactSchemaInspection {
  dbFile: string;
  tables: SqliteCompactTableSchema[];
  summaryText: string;
}

/**
 * Fast single-command SQLite schema inspection using SQLite table-valued `pragma_table_info` and
 * `pragma_foreign_key_list` in ONE `sqlite3 -readonly -json` call (with fallback to `sqlite_master` DDL).
 */
export async function inspectSqliteSchemaCompact(
  exec: ShellExecOrEnv,
  dbFile: string,
  options: { maxTables?: number; maxChars?: number } = {},
): Promise<SqliteCompactSchemaInspection> {
  const runExec = resolveShellExec(exec);
  assertSafeRelativePath(dbFile, 'dbFile');
  const maxTables = Math.max(1, Math.floor(options.maxTables ?? 60));
  const maxChars = Math.max(512, Math.floor(options.maxChars ?? 6_000));

  const compactSql =
    "SELECT m.name, m.sql, " +
    "(SELECT group_concat(p.name || ':' || COALESCE(NULLIF(p.type,''),'ANY') || CASE WHEN p.pk>0 THEN '[PK]' ELSE '' END, ', ') FROM pragma_table_info(m.name) p) AS cols, " +
    "(SELECT group_concat(f.\"from\" || '->' || f.\"table\" || '.' || f.\"to\", ', ') FROM pragma_foreign_key_list(m.name) f) AS fks " +
    "FROM sqlite_master m WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%' ORDER BY m.name;";

  let res = normalizeExec(await runExec(buildSqliteJsonCommand(dbFile, compactSql)));
  if (res.exitCode !== 0) {
    const fallbackSql = "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name;";
    res = normalizeExec(await runExec(buildSqliteJsonCommand(dbFile, fallbackSql)));
    if (res.exitCode !== 0) {
      throw new Error(`Failed to inspect SQLite schema for ${dbFile}: ${res.stderr || res.stdout}`);
    }
  }

  const rawRows = parseSqliteJsonRows(res.stdout).slice(0, maxTables);
  const tables: SqliteCompactTableSchema[] = [];
  const lines: string[] = [`Database: ${dbFile} (${rawRows.length} tables)`];

  for (const row of rawRows) {
    const name = String(row.name ?? '').trim();
    if (!name) continue;
    const ddl = String(row.sql ?? '').trim();
    const colsRaw = typeof row.cols === 'string' && row.cols.trim() ? row.cols.trim() : '';
    const fksRaw = typeof row.fks === 'string' && row.fks.trim() ? row.fks.trim() : '';
    const columns = colsRaw ? colsRaw.split(', ').map((s) => s.trim()).filter(Boolean) : [];
    const foreignKeys = fksRaw ? fksRaw.split(', ').map((s) => s.trim()).filter(Boolean) : [];
    tables.push({ name, ddl, columns, foreignKeys });
    const colSummary = columns.length ? columns.join(', ') : ddl.replace(/\s+/g, ' ').slice(0, 220);
    const fkSummary = foreignKeys.length ? ` | FKs: ${foreignKeys.join(', ')}` : '';
    lines.push(`- ${name}: ${colSummary}${fkSummary}`);
  }

  const fullSummary = lines.join('\n');
  const summaryText = fullSummary.length > maxChars
    ? `${fullSummary.slice(0, Math.max(0, maxChars - 32))}\n... [truncated]`
    : fullSummary;
  return { dbFile, tables, summaryText };
}

/**
 * Inspect a SQLite database read-only: discovers all user tables, columns (`PRAGMA table_info`),
 * foreign keys (`PRAGMA foreign_key_list`), exact row counts, and sample rows (`LIMIT N`).
 */
export async function inspectSqliteDatabase(
  exec: ShellExecOrEnv,
  dbFile: string,
  options: { sampleLimit?: number; maxTables?: number } = {},
): Promise<SqliteDatabaseInspection> {
  const runExec = resolveShellExec(exec);
  assertSafeRelativePath(dbFile, 'dbFile');
  const sampleLimit = Math.max(1, Math.min(20, Math.floor(options.sampleLimit ?? 3)));
  const maxTables = Math.max(1, Math.floor(options.maxTables ?? 50));

  const masterSql = "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name;";
  const masterRes = normalizeExec(await runExec(buildSqliteJsonCommand(dbFile, masterSql)));
  if (masterRes.exitCode !== 0) {
    throw new Error(`Failed to inspect SQLite schema for ${dbFile}: ${masterRes.stderr || masterRes.stdout}`);
  }

  const rawTables = parseSqliteJsonRows(masterRes.stdout).slice(0, maxTables);
  const tables: SqliteTableSummary[] = [];
  const summaryLines: string[] = [`Database: ${dbFile} (${rawTables.length} tables)`];

  for (const raw of rawTables) {
    const name = String(raw.name ?? '');
    if (!name) continue;
    const ddl = String(raw.sql ?? '');
    const qName = quoteIdentifier(name);

    const colRes = normalizeExec(await runExec(buildSqliteJsonCommand(dbFile, `PRAGMA table_info(${qName});`)));
    const colRows = colRes.exitCode === 0 ? parseSqliteJsonRows(colRes.stdout) : [];
    const columns: SqliteColumnSchema[] = colRows.map((r) => ({
      cid: Number(r.cid ?? 0),
      name: String(r.name ?? ''),
      type: String(r.type ?? ''),
      notnull: Number(r.notnull ?? 0) !== 0,
      defaultValue: r.dflt_value === null || r.dflt_value === undefined ? null : String(r.dflt_value),
      primaryKey: Number(r.pk ?? 0) !== 0,
    }));

    const fkRes = normalizeExec(await runExec(buildSqliteJsonCommand(dbFile, `PRAGMA foreign_key_list(${qName});`)));
    const fkRows = fkRes.exitCode === 0 ? parseSqliteJsonRows(fkRes.stdout) : [];
    const foreignKeys: SqliteForeignKey[] = fkRows.map((r) => ({
      id: Number(r.id ?? 0),
      table: String(r.table ?? ''),
      from: String(r.from ?? ''),
      to: String(r.to ?? ''),
    }));

    const countRes = normalizeExec(await runExec(buildSqliteJsonCommand(dbFile, `SELECT COUNT(*) AS n FROM ${qName};`)));
    const countRows = countRes.exitCode === 0 ? parseSqliteJsonRows(countRes.stdout) : [];
    const rowCount = Number(countRows[0]?.n ?? 0);

    const sampleRes = normalizeExec(await runExec(buildSqliteJsonCommand(dbFile, `SELECT * FROM ${qName} LIMIT ${sampleLimit};`)));
    const sampleRows = sampleRes.exitCode === 0 ? parseSqliteJsonRows(sampleRes.stdout) : [];

    tables.push({ name, ddl, rowCount, columns, foreignKeys, sampleRows });

    const colText = columns
      .map((c) => `${c.name}${c.type ? ':' + c.type : ''}${c.primaryKey ? '[PK]' : ''}`)
      .join(', ');
    const fkText = foreignKeys.length > 0
      ? ' | FKs: ' + foreignKeys.map((fk) => `${fk.from}->${fk.table}.${fk.to}`).join(', ')
      : '';
    summaryLines.push(`- ${name} (${rowCount} rows): ${colText}${fkText}`);
  }

  return {
    dbFile,
    tables,
    summaryText: summaryLines.join('\n'),
  };
}

/**
 * Execute a candidate read-only SQL query against SQLite and return static trap warnings,
 * execution status, column null/type diagnostics, and sample rows.
 */
export async function verifySqliteQuery(
  exec: ShellExecOrEnv,
  dbFile: string,
  candidateSql: string,
  options: { sampleLimit?: number } = {},
): Promise<SqliteQueryVerificationResult> {
  const runExec = resolveShellExec(exec);
  assertSafeRelativePath(dbFile, 'dbFile');
  const cleanSql = formatCleanSql(candidateSql);
  const trapWarnings = detectSqlTraps(cleanSql);
  const readOnly = isReadOnlySql(cleanSql);

  if (!readOnly) {
    return {
      ok: false,
      dbFile,
      sql: cleanSql,
      readOnly: false,
      trapWarnings,
      exitCode: 1,
      error: 'Refused non-read-only or multi-statement SQL; only a single SELECT or WITH ... SELECT statement is allowed.',
      columns: [],
      rowCount: 0,
      columnDiagnostics: [],
      sampleRows: [],
      sanityWarnings: ['non_read_only_sql'],
    };
  }

  const execRes = normalizeExec(await runExec(buildSqliteJsonCommand(dbFile, cleanSql)));
  if (execRes.exitCode !== 0) {
    return {
      ok: false,
      dbFile,
      sql: cleanSql,
      readOnly: true,
      trapWarnings,
      exitCode: execRes.exitCode,
      error: (execRes.stderr || execRes.stdout || 'sqlite3 exited with non-zero status').trim(),
      columns: [],
      rowCount: 0,
      columnDiagnostics: [],
      sampleRows: [],
      sanityWarnings: ['sqlite_execution_error'],
    };
  }

  let rows: Record<string, unknown>[];
  try {
    rows = parseSqliteJsonRows(execRes.stdout);
  } catch (err) {
    return {
      ok: false,
      dbFile,
      sql: cleanSql,
      readOnly: true,
      trapWarnings,
      exitCode: 1,
      error: `Failed to parse sqlite3 JSON output: ${err instanceof Error ? err.message : String(err)}`,
      columns: [],
      rowCount: 0,
      columnDiagnostics: [],
      sampleRows: [],
      sanityWarnings: ['json_parse_error'],
    };
  }

  const analyzed = analyzeQueryRows(rows, options.sampleLimit ?? 5);
  return {
    ok: true,
    dbFile,
    sql: cleanSql,
    readOnly: true,
    trapWarnings,
    exitCode: 0,
    error: null,
    columns: analyzed.columns,
    rowCount: analyzed.rowCount,
    columnDiagnostics: analyzed.columnDiagnostics,
    sampleRows: analyzed.sampleRows,
    sanityWarnings: analyzed.sanityWarnings,
  };
}

/**
 * Verify a read-only SQL query against SQLite, write the formatted single-statement `.sql` file
 * when verification passes, and execute the written file back to confirm clean end-to-end execution.
 */
export async function writeAndVerifySqlFile(
  envLike: ShellExecOrEnv,
  dbFile: string,
  outputPath: string,
  candidateSql: string,
  options: { sampleLimit?: number; allowEmpty?: boolean; writeFile?: (path: string, content: string) => Promise<unknown> } = {},
): Promise<SqliteWriteVerifyResult> {
  const runExec = resolveShellExec(envLike);
  assertSafeRelativePath(dbFile, 'dbFile');
  assertSafeRelativePath(outputPath, 'outputPath');
  const verified = await verifySqliteQuery(runExec, dbFile, candidateSql, {
    sampleLimit: options.sampleLimit,
  });
  if (!verified.ok) {
    return { ...verified, writtenPath: null };
  }
  if (verified.rowCount === 0 && !options.allowEmpty) {
    return {
      ...verified,
      ok: false,
      error: 'Query returned 0 rows and allowEmpty is false; inspect filters/joins before writing the .sql file.',
      writtenPath: null,
    };
  }

  const writeFn =
    options.writeFile ??
    (typeof envLike === 'object' && envLike && typeof envLike.writeFile === 'function'
      ? (p: string, c: string) => envLike.writeFile!(p, c)
      : undefined);
  if (writeFn) {
    await writeFn(outputPath, verified.sql);
  } else {
    const writeRes = normalizeExec(await runExec(`printf '%s' ${shellQuote(verified.sql)} > ${shellQuote(outputPath)}`));
    if (writeRes.exitCode !== 0) {
      return {
        ...verified,
        ok: false,
        exitCode: writeRes.exitCode,
        error: `Failed to write ${outputPath}: ${(writeRes.stderr || writeRes.stdout).trim()}`,
        writtenPath: null,
      };
    }
  }
  const runBackCmd = `sqlite3 -readonly -json ${shellQuote(dbFile)} < ${shellQuote(outputPath)}`;
  const runBack = normalizeExec(await runExec(runBackCmd));
  if (runBack.exitCode !== 0) {
    return {
      ...verified,
      ok: false,
      exitCode: runBack.exitCode,
      error: `Written file ${outputPath} failed read-back execution: ${(runBack.stderr || runBack.stdout).trim()}`,
      writtenPath: outputPath,
    };
  }
  return { ...verified, writtenPath: outputPath };
}
