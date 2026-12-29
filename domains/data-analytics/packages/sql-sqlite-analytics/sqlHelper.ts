export interface SqlTrapWarning {
  code: string;
  message: string;
}

/** Double-quote a SQLite identifier safely, escaping embedded double quotes. */
export function quoteIdentifier(name: string): string {
  if (!name || /[\u0000\r\n]/.test(name)) {
    throw new Error('SQLite identifier must be a non-empty single-line string');
  }
  return '"' + name.replace(/"/g, '""') + '"';
}

/** Build a read-only SQLite query to inspect all non-internal tables and their DDL. */
export function buildSchemaProbeSql(): string {
  return "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name;";
}

/** Build a cardinality probe comparing total rows, non-null key rows, and distinct keys. */
export function buildCardinalityProbeSql(table: string, keyColumn: string): string {
  const t = quoteIdentifier(table);
  const c = quoteIdentifier(keyColumn);
  return `SELECT COUNT(*) AS total_rows, COUNT(${c}) AS non_null_keys, COUNT(DISTINCT ${c}) AS distinct_keys FROM ${t};`;
}

/** Statically scan candidate SQLite query text for common analytics traps before execution. */
export function detectSqlTraps(sql: string): SqlTrapWarning[] {
  const warnings: SqlTrapWarning[] = [];
  const trimmed = sql.trim();
  if (!trimmed) {
    warnings.push({ code: 'empty_sql', message: 'SQL query is empty.' });
    return warnings;
  }
  if (/^\s*(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|ATTACH|PRAGMA)\b/i.test(trimmed)) {
    warnings.push({ code: 'mutating_statement', message: 'Only read-only SELECT / WITH queries are permitted.' });
  }
  if (/\bSELECT\s+\*/i.test(trimmed)) {
    warnings.push({ code: 'select_star', message: 'Avoid SELECT *; project only the exact requested columns.' });
  }
  if (/\/(?!\*)/.test(trimmed) && !/\b(CAST|1\.0|REAL|FLOAT)\b/i.test(trimmed)) {
    warnings.push({
      code: 'possible_integer_division',
      message: 'Division detected without CAST(... AS REAL) or 1.0 factor; SQLite truncates integer division.',
    });
  }
  if (/\/(?!\*)/.test(trimmed) && !/\bNULLIF\b/i.test(trimmed)) {
    warnings.push({
      code: 'unguarded_division',
      message: 'Division detected without NULLIF(denom, 0); verify denominator cannot be zero.',
    });
  }
  if (/\bLIMIT\b/i.test(trimmed) && !/\bORDER\s+BY\b/i.test(trimmed)) {
    warnings.push({
      code: 'limit_without_order',
      message: 'LIMIT used without ORDER BY produces non-deterministic row selection.',
    });
  }
  return warnings;
}

/** Normalize SQLite result cells for deterministic comparison (trimming whitespace and rounding floats). */
export function normalizeResultRows(rows: readonly (readonly unknown[])[], decimals: number = 4): string[][] {
  const factor = 10 ** decimals;
  return rows.map((row) =>
    row.map((cell) => {
      if (cell === null || cell === undefined) return 'NULL';
      if (typeof cell === 'number') {
        if (!Number.isFinite(cell)) return String(cell);
        return String(Math.round(cell * factor) / factor);
      }
      const s = String(cell).trim();
      if (/^-?\d+(\.\d+)?$/.test(s)) {
        const n = Number(s);
        if (Number.isFinite(n)) return String(Math.round(n * factor) / factor);
      }
      return s;
    }),
  );
}

/** Build a percentage-ratio SELECT expression: ROUND(CAST(numerator AS REAL) / NULLIF(denominator, 0) * 100.0, decimals) AS alias. */
export function buildPercentageRatioSql(numeratorExpr: string, denominatorExpr: string, alias: string, decimals: number = 2): string {
  if (!numeratorExpr || !denominatorExpr || !alias) {
    throw new Error('buildPercentageRatioSql requires numeratorExpr, denominatorExpr, and alias');
  }
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 10) {
    throw new Error('decimals must be an integer between 0 and 10');
  }
  const safeAlias = quoteIdentifier(alias);
  return `ROUND(CAST(${numeratorExpr} AS REAL) / NULLIF(${denominatorExpr}, 0) * 100.0, ${decimals}) AS ${safeAlias}`;
}

/** Build a read-only SELECT with optional joins, WHERE filters, and column projection. */
export function buildJoinFilterProjectSql(opts: {
  from: string;
  joins?: { type: 'INNER' | 'LEFT' | 'RIGHT' | 'FULL'; table: string; on: string }[];
  where?: string;
  columns: string[];
  orderBy?: string;
  limit?: number;
}): string {
  const from = quoteIdentifier(opts.from);
  const joins = (opts.joins ?? []).map((j) => {
    const t = quoteIdentifier(j.table);
    return `${j.type} JOIN ${t} ON ${j.on}`;
  }).join(' ');
  const where = opts.where ? `WHERE ${opts.where}` : '';
  const cols = opts.columns.map((c) => quoteIdentifier(c)).join(', ');
  const order = opts.orderBy ? `ORDER BY ${opts.orderBy}` : '';
  const lim = opts.limit !== undefined ? `LIMIT ${opts.limit}` : '';
  return `SELECT ${cols} FROM ${from}${joins ? ' ' + joins : ''}${where ? ' ' + where : ''}${order ? ' ' + order : ''}${lim ? ' ' + lim : ''};`;
}
