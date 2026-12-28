export function repoRelativePath(path: string): string {
  const trimmed = path.trim();
  if (!trimmed) return trimmed;
  const normalized = trimmed.replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "");
  const withoutPrefix = normalized.startsWith("repo/") ? normalized.slice("repo/".length) : normalized;
  return withoutPrefix;
}

export function repoRelativePaths(paths: string[]): string[] {
  return paths.map(repoRelativePath).filter((p) => p.length > 0);
}

export function sortedRepoRelativePaths(paths: string[]): string[] {
  return [...new Set(repoRelativePaths(paths))].sort();
}
