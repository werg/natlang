/**
 * Read-only SQLite schema inspection helpers.
 *
 * Provides deterministic, side-effect-free helpers for inspecting the real
 * schema (tables, columns, DDL) before writing a query. Never mutates the
 * database; only emits read-only SQL and structured inspection results.
 */

/** A single table's name and its DDL statement. */
export interface TableInfo {
  name: string;
  sql: string;
}

/** A single column's name and type from PRAGMA table_info. */
export interface ColumnInfo {
  cid: number;
  name: string;
  type: string;
  notnull: number;
  dflt_value: string | null;
  pk: number;
}

/** Result of a schema inspection pass. */
export interface SchemaInspection {
  tables: TableInfo[];
  columns: Record<string, ColumnInfo[]>;
}

/** Build the read-only query that lists all non-internal tables and their DDL. */
export function buildTableListSql(): string {
  return "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name;";
}

/** Build the read-only query that lists columns for a specific table. */
export function buildColumnListSql(table: string): string {
  if (!table || /[\u0000\r\n]/.test(table)) {
    throw new Error('Table name must be a non-empty single-line string');
  }
  return "PRAGMA table_info(" + JSON.stringify(table) + ");";
}

/** Parse raw sqlite_master rows into structured TableInfo entries. */
export function parseTableRows(rows: readonly (readonly unknown[])[]): TableInfo[] {
  return rows.map((row) => ({
    name: String(row[0] ?? ''),
    sql: String(row[1] ?? ''),
  }));
}

/** Parse raw PRAGMA table_info rows into structured ColumnInfo entries. */
export function parseColumnRows(rows: readonly (readonly unknown[])[]): ColumnInfo[] {
  return rows.map((row) => ({
    cid: Number(row[0] ?? 0),
    name: String(row[1] ?? ''),
    type: String(row[2] ?? ''),
    notnull: Number(row[3] ?? 0),
    dflt_value: row[4] === null || row[4] === undefined ? null : String(row[4]),
    pk: Number(row[5] ?? 0),
  }));
}

/** Validate that a candidate query references only tables present in the schema. */
export function validateQueryAgainstSchema(
  candidateSql: string,
  tables: readonly TableInfo[],
): { valid: boolean; unknownTables: string[] } {
  const known = new Set(tables.map((t) => t.name.toLowerCase()));
  const referenced = new Set<string>();
  const re = /\bFROM\s+(?:"([^"]+)"|'([^']+)'|([A-Za-z_][A-Za-z0-9_]*))/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(candidateSql)) !== null) {
    const name = m[1] ?? m[2] ?? m[3];
    if (name) referenced.add(name.toLowerCase());
  }
  const unknownTables = [...referenced].filter((t) => !known.has(t));
  return { valid: unknownTables.length === 0, unknownTables };
}
