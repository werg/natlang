import { hexDigest } from '../native/hash.js';

/** Canonical POSIX coordinates for compiler and in-memory runtime sources. */
export function normalizeSourcePath(path: string): string {
  const absolute = path.startsWith('/');
  const segments: string[] = [];
  for (const segment of path.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') segments.pop();
    else segments.push(segment);
  }
  return (absolute ? '/' : '') + segments.join('/');
}

export function joinSourcePath(...parts: string[]): string {
  return normalizeSourcePath(parts.filter(Boolean).join('/'));
}

/** Compute the canonical 16-char content revision of a `.nl` function source (matches `loader.ts:revisionOf`). */
export function nlSourceRevision(sourceText: string): string {
  return hexDigest(sourceText).slice(0, 16);
}

/** Normalize a `.nl` site/source path to a clean repo/program-relative POSIX path (portable, no Node built-ins). */
export function normalizeArtifactPath(raw: string, projectRoot?: string): string {
  let cleaned = raw.trim().replace(/^nl:/, '').replace(/\\/g, '/');
  if (projectRoot) {
    const rootPosix = normalizeSourcePath(projectRoot.replace(/\\/g, '/')).replace(/\/+$/, '');
    const cleanedNorm = cleaned.startsWith('/') ? normalizeSourcePath(cleaned) : cleaned;
    if (rootPosix && cleanedNorm.startsWith(`${rootPosix}/`)) {
      cleaned = cleanedNorm.slice(rootPosix.length + 1);
    }
  }
  return cleaned.replace(/^\.\//, '').replace(/^\/+/, '');
}

/** Build the canonical cache key for a compiled fast path: `<relativePath>@<targetRevision>`. */
export function compiledFastPathKey(targetPath: string, targetRevision: string): string {
  return `${normalizeArtifactPath(targetPath)}@${targetRevision}`;
}
