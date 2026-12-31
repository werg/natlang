/**
 * Deterministic verified-answer writer for SQLite analytics tasks.
 *
 * Wraps the existing crisp helpers (formatCleanSql, isReadOnlySql) into a single executable step:
 * format the verified read-only query, validate it, and resolve the workspace-relative answer path.
 * The caller (env.writeFile) performs the actual write; this helper guarantees the content is clean,
 * read-only, and path-safe before that write.
 */
import { formatCleanSql, isReadOnlySql } from './sqliteVerifier.js';

export interface VerifiedAnswerSql {
  path: string;
  content: string;
}

function toWorkspaceRelativePath(path: string): string {
  if (!path || typeof path !== 'string') return '';
  return path.trim().replace(/^(?:\/home\/agent\/|\.\/)+/, '');
}

function isWorkspaceRelativePath(path: string): boolean {
  if (!path || /[\u0000\r\n]/.test(path)) return false;
  if (path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path)) return false;
  if (path.includes('..')) return false;
  return true;
}

function resolveAnswerPath(path: string): string {
  const rel = toWorkspaceRelativePath(path);
  if (!isWorkspaceRelativePath(rel)) {
    throw new Error('Answer path must be a workspace-relative path (e.g. "answer.sql"), not an absolute path.');
  }
  return rel;
}

/**
 * Build the verified answer.sql content for a read-only SQLite query.
 *
 * @param sql - The verified read-only SELECT/WITH query (may include markdown fences or trailing semicolons).
 * @param answerPath - Workspace-relative answer path (default "answer.sql").
 * @returns The resolved relative path and the normalized single-statement SQL content to write.
 * @throws If the query is not a single read-only SELECT/WITH statement or the path is unsafe.
 */
export function buildVerifiedAnswerSql(sql: string, answerPath: string = 'answer.sql'): VerifiedAnswerSql {
  const content = formatCleanSql(sql);
  if (!isReadOnlySql(content)) {
    throw new Error('Verified answer must be a single read-only SELECT/WITH statement.');
  }
  const path = resolveAnswerPath(answerPath);
  return { path, content };
}
