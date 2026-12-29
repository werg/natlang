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

/** Build a read-only probe listing distinct non-null values and frequencies for a filter column. */
export function buildDistinctValuesProbeSql(table: string, column: string, limit: number = 15): string {
  const t = quoteIdentifier(table);
  const c = quoteIdentifier(column);
  const cap = Math.max(1, Math.min(100, Math.floor(limit)));
  return `SELECT ${c} AS value, COUNT(*) AS n FROM ${t} GROUP BY ${c} ORDER BY n DESC, value ASC LIMIT ${cap};`;
}

/** Build a read-only join-fanout probe comparing left rows, right rows, and inner-joined row count. */
export function buildJoinFanoutProbeSql(
  leftTable: string,
  leftKey: string,
  rightTable: string,
  rightKey: string,
): string {
  const lt = quoteIdentifier(leftTable);
  const lk = quoteIdentifier(leftKey);
  const rt = quoteIdentifier(rightTable);
  const rk = quoteIdentifier(rightKey);
  return (
    `SELECT (SELECT COUNT(*) FROM ${lt}) AS left_rows, ` +
    `(SELECT COUNT(*) FROM ${rt}) AS right_rows, ` +
    `(SELECT COUNT(*) FROM ${lt} l JOIN ${rt} r ON l.${lk} = r.${rk}) AS joined_rows, ` +
    `(SELECT COUNT(DISTINCT l.${lk}) FROM ${lt} l JOIN ${rt} r ON l.${lk} = r.${rk}) AS matched_keys;`
  );
}

function stripSqlCommentsAndStrings(sql: string): string {
  return sql
    .replace(/--[^\r\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/'(?:''|[^'])*'/g, "''");
}

/** Detect top-level comma-separated multi-table FROM clauses (implicit Cartesian joins). */
export function hasImplicitCrossJoin(cleanedSql: string): boolean {
  for (const match of cleanedSql.matchAll(/\bFROM\b/gi)) {
    let depth = 0;
    let sawCommaAtDepth0 = false;
    const start = (match.index ?? 0) + match[0].length;
    for (let i = start; i < cleanedSql.length; i++) {
      const ch = cleanedSql[i]!;
      if (ch === '(') {
        depth += 1;
        continue;
      }
      if (ch === ')') {
        if (depth === 0) break;
        depth -= 1;
        continue;
      }
      if (depth === 0) {
        if (ch === ';') break;
        if (ch === ',') {
          sawCommaAtDepth0 = true;
          break;
        }
        const rest = cleanedSql.slice(i);
        if (/^(?:WHERE|GROUP\s+BY|HAVING|ORDER\s+BY|LIMIT|UNION|EXCEPT|INTERSECT|WINDOW|JOIN|LEFT|RIGHT|INNER|OUTER|CROSS|NATURAL)\b/i.test(rest)) {
          break;
        }
      }
    }
    if (sawCommaAtDepth0) return true;
  }
  return false;
}

/**
 * Detect dividing two non-DISTINCT COUNT(...) expressions in the same SELECT list over a multi-table
 * query (which counts the same joined rows in numerator and denominator, typically collapsing to 1.0).
 */
export function hasCrossTableCountRatioTrap(cleanedSql: string): boolean {
  const hasMultiTable = /\bJOIN\b/i.test(cleanedSql) || hasImplicitCrossJoin(cleanedSql);
  if (!hasMultiTable) return false;
  // Match COUNT(expr) / ... COUNT(expr) where neither COUNT uses DISTINCT and neither is wrapped in a separate SELECT subquery.
  const countDivRe = /\bCOUNT\s*\(([^()]+)\)\s*(?:AS\s+REAL\s*\))?\s*(?:\*\s*1(?:\.0)?\s*)?\/\s*(?:NULLIF\s*\(\s*)?(?:CAST\s*\(\s*)?COUNT\s*\(([^()]+)\)/i;
  const m = countDivRe.exec(cleanedSql);
  if (!m) return false;
  const arg1 = m[1] ?? '';
  const arg2 = m[2] ?? '';
  if (/\bDISTINCT\b/i.test(arg1) || /\bDISTINCT\b/i.test(arg2)) return false;
  return true;
}

/** Statically scan candidate SQLite query text for common analytics traps before execution. */
export function detectSqlTraps(sql: string): SqlTrapWarning[] {
  const warnings: SqlTrapWarning[] = [];
  const trimmed = sql.trim();
  if (!trimmed) {
    warnings.push({ code: 'empty_sql', message: 'SQL query is empty.' });
    return warnings;
  }
  const cleaned = stripSqlCommentsAndStrings(trimmed);
  if (/^\s*(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|ATTACH|PRAGMA)\b/i.test(cleaned)) {
    warnings.push({ code: 'mutating_statement', message: 'Only read-only SELECT / WITH queries are permitted.' });
  }
  if (/\bSELECT\s+\*/i.test(cleaned)) {
    warnings.push({ code: 'select_star', message: 'Avoid SELECT *; project only the exact requested columns.' });
  }
  if (hasImplicitCrossJoin(cleaned)) {
    warnings.push({
      code: 'implicit_cross_join',
      message: 'Comma-separated FROM tables detected; use explicit JOIN ... ON or independent subqueries to prevent Cartesian row fanout.',
    });
  }
  if (hasCrossTableCountRatioTrap(cleaned)) {
    warnings.push({
      code: 'cross_table_count_ratio',
      message: 'COUNT(a) / COUNT(b) without DISTINCT over joined tables counts the same joined rows (often yielding 1.0); use COUNT(DISTINCT ...) or independent scalar subqueries.',
    });
  }
  if (/\/(?!\*)/.test(cleaned) && !/\b(CAST|1\.0|REAL|FLOAT)\b/i.test(cleaned)) {
    warnings.push({
      code: 'possible_integer_division',
      message: 'Division detected without CAST(... AS REAL) or 1.0 factor; SQLite truncates integer division.',
    });
  }
  if (/\/(?!\*)/.test(cleaned) && !/\bNULLIF\b/i.test(cleaned)) {
    warnings.push({
      code: 'unguarded_division',
      message: 'Division detected without NULLIF(denom, 0); verify denominator cannot be zero.',
    });
  }
  if (/\bLIMIT\b/i.test(cleaned) && !/\bORDER\s+BY\b/i.test(cleaned)) {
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
