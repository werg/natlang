/**
 * Workspace-relative answer path guard.
 *
 * The env.writeFile tool rejects absolute paths and any path containing '..'.
 * Resolve the intended answer path to a workspace-relative form before writing.
 */

/** Strip a leading '/home/agent/' (or any absolute workspace prefix) to a relative path. */
export function toWorkspaceRelativePath(path: string): string {
  if (!path || typeof path !== 'string') return '';
  const trimmed = path.trim();
  const rel = trimmed.replace(/^(?:\/home\/agent\/|\.\/)+/, '');
  return rel;
}

/** Validate that a path is workspace-relative and safe to write (no traversal, no absolute prefix). */
export function isWorkspaceRelativePath(path: string): boolean {
  if (!path || /[\u0000\r\n]/.test(path)) return false;
  if (path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path)) return false;
  if (path.includes('..')) return false;
  return true;
}

/** Resolve an answer path to a safe workspace-relative path, or throw with a clear message. */
export function resolveAnswerPath(path: string): string {
  const rel = toWorkspaceRelativePath(path);
  if (!isWorkspaceRelativePath(rel)) {
    throw new Error('Answer path must be a workspace-relative path (e.g. "answer.sql"), not an absolute path.');
  }
  return rel;
}
