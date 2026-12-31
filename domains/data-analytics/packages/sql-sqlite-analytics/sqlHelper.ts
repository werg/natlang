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

/** Build a read-only aggregate SELECT: ROUND(AVG(expr), decimals) AS alias FROM table [WHERE ...]. */
export function buildAverageSql(opts: {
  table: string;
  column: string;
  alias: string;
  where?: string;
  decimals?: number;
}): string {
  if (!opts.table || !opts.column || !opts.alias) {
    throw new Error('buildAverageSql requires table, column, and alias');
  }
  const decimals = opts.decimals ?? 2;
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 10) {
    throw new Error('decimals must be an integer between 0 and 10');
  }
  const t = quoteIdentifier(opts.table);
  const c = quoteIdentifier(opts.column);
  const safeAlias = quoteIdentifier(opts.alias);
  const where = opts.where ? `WHERE ${opts.where}` : '';
  return `SELECT ROUND(AVG(${c}), ${decimals}) AS ${safeAlias} FROM ${t}${where ? ' ' + where : ''};`;
}

/** Build a read-only grouped aggregate SELECT: ROUND(SUM(expr), decimals) AS alias FROM table [WHERE ...] GROUP BY groupCol [ORDER BY groupCol]. */
export function buildGroupedAggregateSql(opts: {
  table: string;
  column: string;
  groupBy: string;
  alias: string;
  where?: string;
  decimals?: number;
  orderBy?: boolean;
}): string {
  if (!opts.table || !opts.column || !opts.groupBy || !opts.alias) {
    throw new Error('buildGroupedAggregateSql requires table, column, groupBy, and alias');
  }
  const decimals = opts.decimals ?? 2;
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 10) {
    throw new Error('decimals must be an integer between 0 and 10');
  }
  const t = quoteIdentifier(opts.table);
  const c = quoteIdentifier(opts.column);
  const g = quoteIdentifier(opts.groupBy);
  const safeAlias = quoteIdentifier(opts.alias);
  const where = opts.where ? `WHERE ${opts.where}` : '';
  const order = opts.orderBy !== false ? `ORDER BY ${g}` : '';
  return `SELECT ${g} AS ${safeAlias}, ROUND(SUM(${c}), ${decimals}) AS total_${safeAlias} FROM ${t}${where ? ' ' + where : ''} GROUP BY ${g}${order ? ' ' + order : ''};`;
}

/** Build a read-only grouped-average SELECT: ROUND(AVG(expr), decimals) AS alias FROM table [WHERE ...] GROUP BY groupCol [ORDER BY groupCol]. */
export function buildGroupedAvgSql(opts: {
  table: string;
  column: string;
  groupBy: string;
  alias: string;
  where?: string;
  decimals?: number;
  orderBy?: boolean;
}): string {
  if (!opts.table || !opts.column || !opts.groupBy || !opts.alias) {
    throw new Error('buildGroupedAvgSql requires table, column, groupBy, and alias');
  }
  const decimals = opts.decimals ?? 2;
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 10) {
    throw new Error('decimals must be an integer between 0 and 10');
  }
  const t = quoteIdentifier(opts.table);
  const c = quoteIdentifier(opts.column);
  const g = quoteIdentifier(opts.groupBy);
  const safeAlias = quoteIdentifier(opts.alias);
  const where = opts.where ? `WHERE ${opts.where}` : '';
  const order = opts.orderBy !== false ? `ORDER BY ${g}` : '';
  return `SELECT ${g}, ROUND(AVG(${c}), ${decimals}) AS ${safeAlias} FROM ${t}${where ? ' ' + where : ''} GROUP BY ${g}${order ? ' ' + order : ''};`;
}

/**
 * Build a read-only query that finds the top group by MAX(valueColumn) and counts/filters rows for it.
 * Example: "How many stores belong to the station with the highest recorded heat?"
 *   buildMaxPerGroupTopCountSql({ groupTable: 'weather', groupKey: 'station_nbr', valueColumn: 'heat',
 *     countTable: 'relation', countKey: 'station_nbr', alias: 'num_stores' })
 *   -> SELECT COUNT(*) AS "num_stores" FROM "relation" WHERE "station_nbr" = (SELECT "station_nbr" FROM "weather" GROUP BY "station_nbr" ORDER BY MAX("heat") DESC LIMIT 1);
 *
 * Use this when the question asks for a count/aggregate of rows belonging to the group that maximizes a per-group aggregate.
 */
export function buildMaxPerGroupTopCountSql(opts: {
  groupTable: string;
  groupKey: string;
  valueColumn: string;
  countTable: string;
  countKey: string;
  alias: string;
  where?: string;
  orderBy?: string;
}): string {
  if (!opts.groupTable || !opts.groupKey || !opts.valueColumn || !opts.countTable || !opts.countKey || !opts.alias) {
    throw new Error('buildMaxPerGroupTopCountSql requires groupTable, groupKey, valueColumn, countTable, countKey, and alias');
  }
  const gt = quoteIdentifier(opts.groupTable);
  const gk = quoteIdentifier(opts.groupKey);
  const vc = quoteIdentifier(opts.valueColumn);
  const ct = quoteIdentifier(opts.countTable);
  const ck = quoteIdentifier(opts.countKey);
  const safeAlias = quoteIdentifier(opts.alias);
  const order = opts.orderBy ?? `MAX(${vc}) DESC`;
  const whereClause = opts.where ? `WHERE ${opts.where} AND ${ck} = (SELECT ${gk} FROM ${gt} GROUP BY ${gk} ORDER BY ${order} LIMIT 1)` : `WHERE ${ck} = (SELECT ${gk} FROM ${gt} GROUP BY ${gk} ORDER BY ${order} LIMIT 1)`;
  return `SELECT COUNT(*) AS ${safeAlias} FROM ${ct} ${whereClause};`;
}

/**
 * Build a read-only query computing the average of a related-table count per group,
 * filtered to a single group value.
 *
 * Example: "What is the average number of shipments per Kenworth truck?"
 *   buildAvgPerGroupCountSql({ groupTable: 'truck', groupKey: 'truck_id', valueTable: 'shipment',
 *     valueKey: 'truck_id', filterColumn: 'make', filterValue: 'Kenworth', alias: 'avg_shipments_per_kenworth_truck' })
 *   -> SELECT ROUND(CAST((SELECT COUNT(s.truck_id) FROM "shipment" s JOIN "truck" t ON s.truck_id = t.truck_id WHERE t.make = 'Kenworth') AS REAL) / NULLIF((SELECT COUNT(*) FROM "truck" WHERE make = 'Kenworth'), 0), 2) AS "avg_shipments_per_kenworth_truck";
 *
 * Use this when the question asks for the average of a related-table count (or any related-row count)
 * per group over a filtered subset of groups.
 */
export function buildAvgPerGroupCountSql(opts: {
  groupTable: string;
  groupKey: string;
  valueTable: string;
  valueKey: string;
  filterColumn: string;
  filterValue: string;
  alias: string;
  decimals?: number;
}): string {
  if (!opts.groupTable || !opts.groupKey || !opts.valueTable || !opts.valueKey || !opts.filterColumn || !opts.alias) {
    throw new Error('buildAvgPerGroupCountSql requires groupTable, groupKey, valueTable, valueKey, filterColumn, and alias');
  }
  if (!opts.filterValue) {
    throw new Error('buildAvgPerGroupCountSql requires filterValue');
  }
  const decimals = opts.decimals ?? 2;
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 10) {
    throw new Error('decimals must be an integer between 0 and 10');
  }
  const gt = quoteIdentifier(opts.groupTable);
  const gk = quoteIdentifier(opts.groupKey);
  const vt = quoteIdentifier(opts.valueTable);
  const vk = quoteIdentifier(opts.valueKey);
  const fc = quoteIdentifier(opts.filterColumn);
  const safeAlias = quoteIdentifier(opts.alias);
  const safeFilterValue = opts.filterValue.replace(/'/g, "''");
  return "SELECT ROUND(CAST((SELECT COUNT(v." + vk + ") FROM " + vt + " v JOIN " + gt + " g ON v." + vk + " = g." + gk + " WHERE g." + fc + " = '" + safeFilterValue + "') AS REAL) / NULLIF((SELECT COUNT(*) FROM " + gt + " WHERE " + fc + " = '" + safeFilterValue + "'), 0), " + decimals + ") AS " + safeAlias + ";";
}

/**
 * Build a read-only grouped-count SELECT: COUNT(*) AS alias FROM table [WHERE ...] GROUP BY groupCol
 * [ORDER BY count DESC/ASC].
 *
 * Example: "Show the number of podcasts in the media_content table by genre, ordered by the number of
 * podcasts in descending order."
 *   buildGroupedCountSql({ table: 'media_content', groupBy: 'genre', alias: 'podcast_count',
 *     where: "type = 'Podcast'", orderBy: 'count_desc' })
 *   -> SELECT "genre", COUNT(*) AS "podcast_count" FROM "media_content" WHERE type = 'Podcast' GROUP BY "genre" ORDER BY COUNT(*) DESC;
 *
 * Use this for "count by group" questions (e.g. number of X per category) with an optional WHERE filter
 * and an optional count-based ordering.
 */
export function buildGroupedCountSql(opts: {
  table: string;
  groupBy: string;
  alias: string;
  where?: string;
  orderBy?: 'count_desc' | 'count_asc' | 'group_asc' | 'group_desc' | false;
}): string {
  if (!opts.table || !opts.groupBy || !opts.alias) {
    throw new Error('buildGroupedCountSql requires table, groupBy, and alias');
  }
  const t = quoteIdentifier(opts.table);
  const g = quoteIdentifier(opts.groupBy);
  const safeAlias = quoteIdentifier(opts.alias);
  const where = opts.where ? ' WHERE ' + opts.where : '';
  let order = '';
  if (opts.orderBy === 'count_desc') order = ' ORDER BY COUNT(*) DESC';
  else if (opts.orderBy === 'count_asc') order = ' ORDER BY COUNT(*) ASC';
  else if (opts.orderBy === 'group_asc') order = ' ORDER BY ' + g + ' ASC';
  else if (opts.orderBy === 'group_desc') order = ' ORDER BY ' + g + ' DESC';
  return 'SELECT ' + g + ', COUNT(*) AS ' + safeAlias + ' FROM ' + t + where + ' GROUP BY ' + g + order + ';';
}

export interface MovingAvgWindowOpts {
  table: string;
  valueColumn: string;
  partitionBy: string;
  orderBy: string;
  precedingRows?: number;
  alias?: string;
  decimals?: number;
  orderByColumns?: string[];
}

/**
 * Build a read-only SELECT computing a rolling/moving average of a numeric column using a window
 * function (AVG(...) OVER (PARTITION BY ... ORDER BY ... ROWS BETWEEN N PRECEDING AND CURRENT ROW)).
 *
 * Use for "moving average" / "rolling average" questions (e.g. 3-month moving average of savings
 * balance per customer). Emits a single read-only SELECT with the requested partition/order columns
 * and the rounded moving-average alias.
 *
 * Example:
 *   buildMovingAvgWindowSql({ table: 'financial_capability', valueColumn: 'savings_balance',
 *     partitionBy: 'customer_id', orderBy: 'month', precedingRows: 2, alias: 'moving_average' })
 *   -> SELECT "customer_id", ROUND(AVG("savings_balance") OVER (PARTITION BY "customer_id" ORDER BY "month" ROWS BETWEEN 2 PRECEDING AND CURRENT ROW), 2) AS "moving_average" FROM "financial_capability" ORDER BY "customer_id";
 */
export function buildMovingAvgWindowSql(opts: MovingAvgWindowOpts): string {
  if (!opts.table || !opts.valueColumn || !opts.partitionBy || !opts.orderBy) {
    throw new Error('buildMovingAvgWindowSql requires table, valueColumn, partitionBy, and orderBy');
  }
  const preceding = opts.precedingRows === undefined ? 2 : opts.precedingRows;
  if (!Number.isInteger(preceding) || preceding < 0 || preceding > 100) {
    throw new Error('precedingRows must be an integer between 0 and 100');
  }
  const decimals = opts.decimals === undefined ? 2 : opts.decimals;
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 10) {
    throw new Error('decimals must be an integer between 0 and 10');
  }
  const t = quoteIdentifier(opts.table);
  const vc = quoteIdentifier(opts.valueColumn);
  const pb = quoteIdentifier(opts.partitionBy);
  const ob = quoteIdentifier(opts.orderBy);
  const alias = quoteIdentifier(opts.alias || 'moving_average');
  const orderCols = (opts.orderByColumns && opts.orderByColumns.length > 0) ? opts.orderByColumns : [opts.partitionBy];
  const orderByClause = ' ORDER BY ' + orderCols.map((c) => quoteIdentifier(c)).join(', ');
  return 'SELECT ' + pb + ', ROUND(AVG(' + vc + ') OVER (PARTITION BY ' + pb + ' ORDER BY ' + ob + ' ROWS BETWEEN ' + preceding + ' PRECEDING AND CURRENT ROW), ' + decimals + ') AS ' + alias + ' FROM ' + t + orderByClause + ';';
}
/**
 * Build a read-only SELECT listing groups whose per-group AVG(valueColumn) is strictly above the
 * overall average of valueColumn (the "above-average" / "above the mean" filter).
 *
 * The threshold is computed as SUM(valueColumn) / NULLIF(COUNT(DISTINCT groupColumn), 0) — the
 * average of per-group averages — NOT SUM(valueColumn) / COUNT(*) (the plain row average). Use this
 * when the question asks for groups (e.g. states) with an above-average value; do NOT use
 * SUM(valueColumn) > threshold, which compares a per-group total against a per-group average.
 *
 * Example:
 *   buildAboveAvgGroupedSql({ table: 'zip_data', valueColumn: 'female_population', groupColumn: 'state', alias: 'state' })
 *   -> SELECT "state" FROM "zip_data" GROUP BY "state" HAVING AVG("female_population") > (SELECT SUM("female_population") / NULLIF(COUNT(DISTINCT "state"), 0) FROM "zip_data") ORDER BY "state";
 */
export function buildAboveAvgGroupedSql(opts: {
  table: string;
  valueColumn: string;
  groupColumn: string;
  alias?: string;
  orderBy?: boolean;
}): string {
  if (!opts.table || !opts.valueColumn || !opts.groupColumn) {
    throw new Error('buildAboveAvgGroupedSql requires table, valueColumn, and groupColumn');
  }
  const t = quoteIdentifier(opts.table);
  const vc = quoteIdentifier(opts.valueColumn);
  const gc = quoteIdentifier(opts.groupColumn);
  const alias = quoteIdentifier(opts.alias || opts.groupColumn);
  const order = opts.orderBy !== false ? ' ORDER BY ' + gc : '';
  const threshold = '(SELECT SUM(' + vc + ') / NULLIF(COUNT(DISTINCT ' + gc + '), 0) FROM ' + t + ')';
  return 'SELECT ' + alias + ' FROM ' + t + ' GROUP BY ' + gc + ' HAVING AVG(' + vc + ') > ' + threshold + order + ';';
}
