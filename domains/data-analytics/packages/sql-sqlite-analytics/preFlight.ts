import { profileSqliteDatabase, type ShellExecLike } from './sqliteVerifier.js';

export interface SqlPreFlightContext {
  sh: ShellExecLike;
  read: (relPath: string) => Promise<string>;
  listFiles: (relDir?: string) => Promise<string[]>;
  workspaceFiles: string[];
  taskPrompt: string;
  domainId: string;
}

function quoteIfSpecial(identifier: string): string {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(identifier)
    ? identifier
    : `"${identifier.replace(/"/g, '""')}"`;
}

/**
 * Deterministic pre-flight hook for SQLite workspaces.
 * Auto-profiles any `.sqlite` / `.sqlite3` / `.db` database before Turn 1 so the executor
 * receives exact table/column names (double-quoted whenever they contain spaces or punctuation),
 * row counts, and sample values without burning turns on ad-hoc shell exploration.
 */
export async function preFlight(ctx: SqlPreFlightContext): Promise<string | null> {
  const dbFiles = ctx.workspaceFiles.filter((f) => /\.(?:sqlite3?|db)$/i.test(f));
  if (dbFiles.length === 0) return null;

  const targetDb = dbFiles[0]!;
  try {
    const profile = await profileSqliteDatabase(ctx.sh, targetDb, {
      maxTables: 12,
      maxChars: 2400,
    });
    const lines: string[] = [
      `[sql-sqlite-analytics pre-flight] Database: ${targetDb} (${profile.tables.length} table(s))`,
    ];
    for (const tbl of profile.tables.slice(0, 12)) {
      const colSpecs = tbl.columns
        .slice(0, 18)
        .map((c: string) => quoteIfSpecial(c))
        .join(', ');
      const moreCols = tbl.columns.length > 18 ? `, ... (+${tbl.columns.length - 18} more)` : '';
      const fkPart = tbl.foreignKeys.length
        ? ` | FKs: ${tbl.foreignKeys.slice(0, 4).join('; ')}`
        : '';
      lines.push(`- ${quoteIfSpecial(tbl.name)} (${tbl.rowCount} rows): ${colSpecs}${moreCols}${fkPart}`);
    }
    const specialCols: string[] = [];
    for (const tbl of profile.tables) {
      for (const col of tbl.columns) {
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(col)) {
          specialCols.push(`${quoteIfSpecial(tbl.name)}.${quoteIfSpecial(col)}`);
          if (specialCols.length >= 10) break;
        }
      }
      if (specialCols.length >= 10) break;
    }
    if (specialCols.length > 0) {
      lines.push(
        `SQLite identifier rule: columns with spaces/punctuation MUST use double quotes ("..."), never single quotes: e.g. ${specialCols.join(', ')}`,
      );
    }
    lines.push(
      `Next step: use \`eval\` with \`sqliteVerifier.probeColumnValues(sh, ${JSON.stringify(targetDb)}, table, cols)\` for exact filter literals, then \`sqliteVerifier.writeAndVerifySqlFile(env, ${JSON.stringify(targetDb)}, outputPath, sql)\`.`,
    );
    const out = lines.join('\n');
    return out.length > 2600 ? `${out.slice(0, 2560)}\n... [truncated]` : out;
  } catch {
    return null;
  }
}
