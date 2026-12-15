/** A `SkillSource` over a directory on disk, plus external skill-file binding for reducers/contexts (Node only). */
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SkillSource } from './registry.js';

export const SHIPPED_AUTHORING_SKILLS = [
  'natlang-authoring',
  'natlang-integration',
  'natlang-adaptation',
] as const;

export function directorySkillSource(root: string): SkillSource {
  return {
    async list() {
      const entries = await readdir(root, { recursive: true, withFileTypes: true });
      return entries.filter(entry => entry.isFile())
        .map(entry => relative(root, join(entry.parentPath, entry.name)).split(sep).join('/')).sort();
    },
    async read(path) {
      if (path.split('/').includes('..')) throw new Error(`path escapes the context: ${path}`);
      const bytes = await readFile(join(root, ...path.split('/')));
      return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    },
  };
}

/**
 * Load external skills from a directory on disk into a `skills/<name>/<relPath>` map that
 * `Context` / `fn.in(context)` / `prepareDefinitionNode(..., { skillFiles })` bind directly via
 * `ts-host/src/skills/disclosure.ts` without copying skill files into the target workspace.
 */
export async function loadExternalSkillFiles(
  skillsRoot: string,
  skillNames?: readonly string[],
): Promise<Record<string, string | Uint8Array>> {
  const source = directorySkillSource(skillsRoot);
  const allPaths = await source.list();
  const wanted = skillNames ? new Set(skillNames) : null;
  const matched = new Set<string>();
  const out: Record<string, string | Uint8Array> = {};
  const decoder = new TextDecoder('utf-8', { fatal: true });

  for (const rel of allPaths) {
    const slash = rel.indexOf('/');
    if (slash < 0) continue;
    const name = rel.slice(0, slash);
    if (wanted && !wanted.has(name)) continue;
    matched.add(name);
    const raw = await source.read(rel);
    if (typeof raw === 'string') {
      out[`skills/${rel}`] = raw;
    } else {
      try {
        out[`skills/${rel}`] = decoder.decode(raw);
      } catch {
        out[`skills/${rel}`] = raw;
      }
    }
  }
  if (wanted) {
    const missing = [...wanted].filter(name => !matched.has(name));
    if (missing.length) {
      throw new Error(`external skills not found under ${skillsRoot}: ${missing.join(', ')}`);
    }
  }
  return out;
}

/** Resolve the checkout's or package's `skills/` root directory. */
export function resolveShippedSkillsRoot(explicitRoot?: string): string {
  if (explicitRoot) return resolve(explicitRoot);
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    process.env.NATLANG_REPO ? join(process.env.NATLANG_REPO, 'skills') : '',
    resolve(here, '../../../skills'),
    resolve(here, '../../skills'),
  ].filter(Boolean);
  for (const dir of candidates) {
    if (existsSync(join(dir, 'natlang-authoring', 'SKILL.md'))) return dir;
  }
  throw new Error('Could not locate shipped Natlang skills/ directory; pass skillsRoot explicitly or set NATLANG_REPO.');
}

/** Load the shipped Natlang authoring/integration/adaptation skills for progressive disclosure on a reducer or context. */
export async function loadShippedAuthoringSkillFiles(
  skillNames: readonly string[] = SHIPPED_AUTHORING_SKILLS,
  skillsRoot?: string,
): Promise<Record<string, string | Uint8Array>> {
  return loadExternalSkillFiles(resolveShippedSkillsRoot(skillsRoot), skillNames);
}

/** Merge external `skills/<name>/...` entries into a `Context` data record without overwriting existing keys. */
export function withBoundSkillFiles<T extends Record<string, unknown>>(
  data: T,
  skillFiles: Readonly<Record<string, string | Uint8Array>>,
): T & Record<string, string | Uint8Array> {
  return { ...skillFiles, ...data } as T & Record<string, string | Uint8Array>;
}
