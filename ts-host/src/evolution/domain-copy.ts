import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const HEAVY_ADAPTATION_DIRS = new Set(['weights', 'meta-bank', 'hkb']);

function isExcludedRelPath(rel: string): boolean {
  if (!rel) return false;
  if (
    rel === '.git' ||
    rel.startsWith('.git/') ||
    rel === 'node_modules' ||
    rel.startsWith('node_modules/')
  ) {
    return true;
  }
  const parts = rel.split('/');
  for (let i = 0; i < parts.length - 1; i++) {
    if (parts[i] === '.natlang' && HEAVY_ADAPTATION_DIRS.has(parts[i + 1]!)) {
      return true;
    }
  }
  return false;
}

function symlinkAdaptationDirs(srcRoot: string, dstRoot: string): void {
  const pairs: Array<[string, string]> = [[srcRoot, dstRoot]];
  const srcPackages = join(srcRoot, 'packages');
  if (existsSync(srcPackages)) {
    try {
      for (const entry of readdirSync(srcPackages, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          pairs.push([join(srcPackages, entry.name), join(dstRoot, 'packages', entry.name)]);
        }
      }
    } catch {
      // Ignore unreadable packages directory
    }
  }
  for (const [srcBase, dstBase] of pairs) {
    const srcNatlang = join(srcBase, '.natlang');
    if (!existsSync(srcNatlang)) continue;
    for (const sub of HEAVY_ADAPTATION_DIRS) {
      const srcSub = join(srcNatlang, sub);
      if (!existsSync(srcSub)) continue;
      let target: string;
      try {
        target = realpathSync(srcSub);
      } catch {
        continue;
      }
      const dstNatlang = join(dstBase, '.natlang');
      mkdirSync(dstNatlang, { recursive: true });
      const dstSub = join(dstNatlang, sub);
      try {
        lstatSync(dstSub);
        rmSync(dstSub, { recursive: true, force: true });
      } catch {
        // does not exist
      }
      symlinkSync(target, dstSub, 'dir');
    }
  }
}

/**
 * Clone a living domain directory into an isolated candidate/snapshot workspace without
 * duplicating multi-hundred-MB read-only `.natlang/{weights,meta-bank,hkb}` artifacts.
 */
export function copyDomainForCandidate(srcRoot: string, dstRoot: string): void {
  cpSync(srcRoot, dstRoot, {
    recursive: true,
    verbatimSymlinks: true,
    filter: (p) => {
      const rel = relative(srcRoot, p).split(sep).join('/');
      return !isExcludedRelPath(rel);
    },
  });
  symlinkAdaptationDirs(srcRoot, dstRoot);
}
