/**
 * Progressive disclosure of bound skills (S2 §2.2), and scope injection.
 *
 * 1. A call's opening lists each bound skill by name and description.
 * 2. The model loads a skill's instructions when it judges them relevant (`read_code("skills.<name>")`), and reads
 *    supporting files on demand (`read_code("skills.<name>/references/x.md")`).
 * 3. Each bound skill's declared scope bindings are injected into the eval scope automatically and declared in the
 *    opening, so the model sees them without loading anything.
 *
 * The runtime decides where these strings go; this module only produces them.
 */
import { neuraleseRefSentinel, type NeuraleseRef } from '../native/neuralese.js';
import { formatType, parseType, TypeEnv, type Type } from '../native/types.js';
import { coerce, Reject, type Value } from '../native/values.js';
import { memorySkillSource, readSkillFile, SkillSet } from './registry.js';
import { parseMarkdownSkill, SKILL_FILE, skillRevision, splitFrontmatter, type Skill, type SkillDiagnostic } from './skill.js';

export const SKILL_READ_PREFIX = 'skills.';

/** The opening's skill listing; empty when no skills are bound. */
export function renderSkillListing(set: SkillSet, diagnostics: readonly SkillDiagnostic[] = []): string {
  if (!set.size && !diagnostics.length) return '';
  const semantic = (value: Skill['description']): string => typeof value === 'string'
    ? value.replace(/\s+/g, ' ').trim() : neuraleseRefSentinel(value);
  const lines = set.list().map(skill => `- ${skill.name}: ${semantic(skill.description)}` +
    (skill.summary !== undefined ? `\n  Summary: ${semantic(skill.summary)}` : '') +
    `\n  Read instructions: read_code("skills.${skill.name}")`);
  const notes = diagnostics.length ? ['', 'Skill diagnostics (invalid skills or scope bindings were omitted):',
    ...diagnostics.map(item => `- ${item.path} [${item.code}]`)] : [];
  return ['Skills bound to this call. Choose the skills whose descriptions fit the current task; you do not need to read every skill.',
    'Follow this call\'s instructions: a skill-selection call selects and returns a skill; an execution call applies its relevant procedure. Read another skill when it addresses a distinct need. Reuse instructions already visible; read them again when they changed or needed details are no longer available.',
    'Read selected instructions with read_code("skills.<name>") before relying on them. Reading instructions does not execute a procedure.',
    'Read supporting files only when needed with read_code("skills.<name>/<path>"). Callable helpers, when provided, are shown in the eval scope. If no skill fits, solve using the task instructions and available tools.',
    ...lines, ...notes].join('\n');
}

export type SkillDocument =
  { kind: 'text'; skill: string; path: string; text: string };

/** Whether a `read_code` target names a skill (so the runtime can route it here). */
export const isSkillTarget = (target: string): boolean => target.startsWith(SKILL_READ_PREFIX);

/**
 * Resolve `skills.<name>` (instructions plus a list of the skill's files) or `skills.<name>/<path>` (one supporting
 * file).
 */
export async function readSkillDocument(set: SkillSet, target: string): Promise<SkillDocument> {
  if (!isSkillTarget(target)) throw new Error(`not a skill target: ${target}`);
  const rest = target.slice(SKILL_READ_PREFIX.length);
  const slash = rest.indexOf('/');
  const name = slash < 0 ? rest : rest.slice(0, slash);
  const skill = set.get(name);
  if (!skill) throw new Error(`no skill named "${name}"; bound skills: ${set.names.join(', ') || 'none'}`);
  if (slash >= 0) {
    const file = rest.slice(slash + 1);
    return { kind: 'text', skill: name, path: `${skill.root}/${file}`, text: await readSkillFile(set, name, file) };
  }
  const files = skill.files.length ? `\n\nFiles of this skill (read with read_code("skills.${name}/<path>")):\n` +
    skill.files.map(file => `- ${file}: read_code("skills.${name}/${file}")`).join('\n') : '';
  return { kind: 'text', skill: name, path: `${skill.root}/SKILL.md`, text: skill.body.trimEnd() + files };
}

export type ScopeBinding = {
  name: string;
  type: Type;
  typeText: string;
  value: Value | NeuraleseRef;
  skill: string;
  description?: string;
};

function pointerGet(value: unknown, pointer: string): unknown {
  if (!pointer || pointer === '/') return value;
  if (!pointer.startsWith('/')) throw new Error(`JSON pointer must start with "/": ${pointer}`);
  let current: unknown = value;
  for (const raw of pointer.slice(1).split('/')) {
    const key = raw.replace(/~1/g, '/').replace(/~0/g, '~');
    if (current === null || typeof current !== 'object' || !(key in (current as Record<string, unknown>)))
      throw new Error(`JSON pointer ${pointer} does not resolve`);
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

/**
 * Compute the scope bindings that bound skills inject. Values are type-checked against their declared types; a name
 * declared by two skills, or a binding that fails to load or check, is reported and left out.
 */
export async function scopeBindings(set: SkillSet, options: { env?: TypeEnv; reserved?: readonly string[] } = {}):
  Promise<{ bindings: ScopeBinding[]; diagnostics: SkillDiagnostic[] }> {
  const env = options.env ?? new TypeEnv();
  const diagnostics: SkillDiagnostic[] = [];
  const bindings: ScopeBinding[] = [];
  const owner = new Map<string, string>();
  const reserved = new Set(options.reserved ?? []);
  for (const skill of set.list()) for (const [name, source] of Object.entries(skill.natlang.scope)) {
    const path = `${skill.root}#natlang.scope.${name}`;
    const report = (code: string, message: string) => diagnostics.push({ path, code, message, severity: 'error' });
    if (reserved.has(name)) { report('skill-scope-reserved', `"${name}" is already a name in this call's scope`); continue; }
    if (owner.has(name)) { report('skill-scope-conflict', `"${name}" is also injected by skill "${owner.get(name)}"`); continue; }
    let type: Type;
    try { type = parseType(source.type); } catch (cause) { report('skill-type', (cause as Error).message); continue; }
    try {
      let value: Value | NeuraleseRef;
      const raw = source.file !== undefined
        ? pointerGet(JSON.parse(await readSkillFile(set, skill.name, source.file)), source.pointer ?? '')
        : source.value;
      value = coerce(raw, type, env, name);
      owner.set(name, skill.name);
      bindings.push({ name, type, typeText: formatType(type), value, skill: skill.name,
        ...(source.description ? { description: source.description } : {}) });
    } catch (cause) {
      report(cause instanceof Reject ? 'skill-scope-type' : 'skill-scope-load', (cause as Error).message);
    }
  }
  return { bindings, diagnostics };
}

/** Declarations for the opening, in the style of the runtime's own `declare` lines. */
export function renderScopeDeclarations(bindings: readonly ScopeBinding[]): string {
  return bindings.map(binding => `declare const ${binding.name}: ${binding.typeText};  // from skill ${binding.skill}` +
    (binding.description ? `: ${binding.description}` : '')).join('\n');
}

export type PlaybookSkillInput = {
  /** Stable identifier (package ID or skill slug). */
  id: string;
  /** Optional concise description (falls back to frontmatter or first meaningful line of markdown). */
  description?: string;
  /** Full `SKILL.md` text (with or without YAML frontmatter). */
  skillText: string;
  /** Optional per-package inline char cap. */
  budgetChars?: number;
};

export type BudgetedSkillDisclosureOptions = {
  /** Hard upper bound on the returned opening playbook text (default 12000). */
  maxTotalChars?: number;
  /** Soft budget for inlined playbooks before switching overflow packages to progressive listings (default 6000 or maxTotalChars). */
  inlineBudgetChars?: number;
  /** When `'listing-only'`, never inline full bodies—emit only the progressive disclosure listing. */
  mode?: 'budgeted' | 'listing-only';
  /** How deferred playbooks tell the model to load them on demand (default `'readSkill'` for domain/evolve sandboxes; `'read_code'` when skills are bound on the lambda). */
  readHint?: 'readSkill' | 'read_code';
};

export type BudgetedSkillDisclosureResult = {
  /** Bounded opening text combining inlined high-priority playbooks and progressive listings for deferred ones. */
  text: string;
  /** Package/skill IDs whose full (or per-package capped) playbook was inlined in `text`. */
  inlined: string[];
  /** Package/skill IDs deferred to progressive disclosure (retrievable on demand via `documents` / `skillSet`). */
  disclosed: string[];
  /** Full `SkillSet` covering every provided playbook (compatible with `readSkillDocument`). */
  skillSet: SkillSet;
  /** Direct lookup map keyed by both `skills.<id>` and `<id>` -> full playbook body. */
  documents: Record<string, string>;
  warnings: string[];
};

function normalizeSkillSlug(raw: string): string {
  const slug = raw.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
  return slug || 'skill';
}

function summarizePlaybookMarkdown(text: string, fallback: string): string {
  const parsed = splitFrontmatter(text);
  const body = parsed ? parsed.body : text;
  const lines = body
    .split(/\r?\n/)
    .map(line => line.replace(/^#+\s*/, '').replace(/^[-*]\s+/, '').trim())
    .filter(line => line.length >= 10 && !line.startsWith('<!--') && !line.startsWith('```'));
  const candidate = lines[0] ?? fallback;
  return candidate.replace(/\s+/g, ' ').slice(0, 220);
}

function buildSkillFromPlaybook(item: PlaybookSkillInput): Skill {
  const slug = normalizeSkillSlug(item.id);
  const root = `skills/${slug}`;
  const diagnostics: SkillDiagnostic[] = [];
  const parsed = parseMarkdownSkill(root, { [SKILL_FILE]: item.skillText }, diagnostics);
  if (parsed && !diagnostics.some(d => d.severity === 'error')) {
    return parsed;
  }
  const split = splitFrontmatter(item.skillText);
  const body = (split ? split.body : item.skillText).trim();
  const description = (item.description?.trim() || summarizePlaybookMarkdown(item.skillText, `Playbook for ${item.id}`)).slice(0, 240);
  const revision = skillRevision({ [SKILL_FILE]: item.skillText });
  return {
    name: slug,
    description,
    format: 'markdown',
    root,
    body,
    frontmatter: Object.freeze({ name: slug, description }),
    natlang: { scope: {}, exports: {}, requires: { skills: [], services: [] }, tests: [] },
    files: [],
    revision,
  };
}

/**
 * Budgeted progressive skill disclosure for mounted domain packages.
 *
 * High-priority packages whose playbooks fit within `inlineBudgetChars` are inlined; remaining packages
 * are progressively disclosed via `renderSkillListing` (name, concise description, on-demand read hint)
 * rather than blindly dumping unbounded concatenated strings or silently dropping packages.
 * Every mounted playbook remains readable on demand via `documents` / `readSkillDocument(skillSet, ...)`.
 */
export function discloseSkillPlaybooks(
  items: readonly PlaybookSkillInput[],
  options: BudgetedSkillDisclosureOptions = {},
): BudgetedSkillDisclosureResult {
  const maxTotalChars = Math.max(400, Math.floor(options.maxTotalChars ?? 12_000));
  const inlineBudgetChars =
    options.mode === 'listing-only'
      ? 0
      : Math.max(0, Math.min(maxTotalChars, Math.floor(options.inlineBudgetChars ?? maxTotalChars)));

  const valid = items.filter(item => typeof item.skillText === 'string' && item.skillText.trim().length > 0);
  if (!valid.length) {
    return {
      text: '',
      inlined: [],
      disclosed: [],
      skillSet: new SkillSet([]),
      documents: {},
      warnings: [],
    };
  }

  const allSkills: Skill[] = [];
  const sourceFiles: Record<string, string> = {};
  const documents: Record<string, string> = {};
  const skillById = new Map<string, Skill>();
  for (const item of valid) {
    const skill = buildSkillFromPlaybook(item);
    allSkills.push(skill);
    skillById.set(item.id, skill);
    sourceFiles[`${skill.root}/${SKILL_FILE}`] = item.skillText;
    documents[item.id] = skill.body;
    documents[skill.name] = skill.body;
    documents[`${SKILL_READ_PREFIX}${skill.name}`] = skill.body;
    if (item.id !== skill.name) {
      documents[`${SKILL_READ_PREFIX}${item.id}`] = skill.body;
    }
  }
  const skillSet = new SkillSet(allSkills, memorySkillSource(sourceFiles));

  const inlinedBlocks: string[] = [];
  const inlined: string[] = [];
  const deferredItems: PlaybookSkillInput[] = [];
  const warnings: string[] = [];
  let usedChars = 0;

  for (const item of valid) {
    const skill = skillById.get(item.id)!;
    const header = `## Package: ${item.id}\n`;
    const body = skill.body.trim();
    const pkgLimit = Math.max(120, Math.min(item.budgetChars ?? inlineBudgetChars, maxTotalChars));
    const cappedBody = body.length > pkgLimit ? `${body.slice(0, Math.max(60, pkgLimit - 2)).trimEnd()}\n…` : body;
    const block = `${header}${cappedBody}`;
    const separatorLen = inlinedBlocks.length > 0 ? 2 : 0;

    if (inlineBudgetChars > 0 && usedChars + separatorLen + block.length <= inlineBudgetChars) {
      inlinedBlocks.push(block);
      inlined.push(item.id);
      usedChars += separatorLen + block.length;
    } else if (inlineBudgetChars > 0 && inlinedBlocks.length === 0 && options.mode !== 'listing-only') {
      // First package alone exceeded inlineBudgetChars: clamp it cleanly so progressive listing still has room.
      const avail = Math.max(120, inlineBudgetChars - header.length - 4);
      const clipped = `${header}${body.slice(0, avail).trimEnd()}\n…`;
      inlinedBlocks.push(clipped);
      inlined.push(item.id);
      usedChars = clipped.length;
      warnings.push(`Truncated SKILL.md for package "${item.id}" to progressive disclosure budget (${inlineBudgetChars} chars).`);
    } else {
      deferredItems.push(item);
    }
  }

  const disclosed: string[] = [];
  let listingBlock = '';
  const readHint = options.readHint ?? 'readSkill';
  if (deferredItems.length > 0) {
    const deferredSkills = deferredItems.map(item => skillById.get(item.id)!);
    const deferredSet = new SkillSet(deferredSkills, memorySkillSource(sourceFiles));
    const semanticDesc = (value: Skill['description']): string =>
      typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : neuraleseRefSentinel(value);
    const rawListing =
      readHint === 'read_code'
        ? renderSkillListing(deferredSet)
        : [
            '## Additional Mounted Skills (progressive disclosure — load on demand)',
            'Choose the skills whose descriptions fit the current task; you do not need to read every skill.',
            'Load selected skill instructions inside `eval` with `await readSkill("<name>")` before relying on them.',
            ...deferredSkills.map(
              s =>
                `- ${s.name}: ${semanticDesc(s.description)}` +
                (s.summary !== undefined ? `\n  Summary: ${semanticDesc(s.summary)}` : '') +
                `\n  Read instructions: await readSkill("${s.name}")`,
            ),
          ].join('\n');
    const compactLines = deferredSkills.map(s =>
      readHint === 'read_code'
        ? `- ${s.name}: ${typeof s.description === 'string' ? s.description.slice(0, 120) : 'native'} (read_code("skills.${s.name}"))`
        : `- ${s.name}: ${typeof s.description === 'string' ? s.description.slice(0, 120) : 'native'} (await readSkill("${s.name}"))`,
    );
    const compactListing = `## Additional Mounted Skills (progressive disclosure — load on demand)\n${compactLines.join('\n')}`;
    const remainingBudget = maxTotalChars - usedChars - (inlinedBlocks.length ? 2 : 0);
    if (rawListing.length <= remainingBudget) {
      listingBlock = rawListing;
    } else if (remainingBudget >= 140) {
      listingBlock =
        compactListing.length <= remainingBudget
          ? compactListing
          : `${compactListing.slice(0, Math.max(80, remainingBudget - 2)).trimEnd()}\n…`;
    } else {
      listingBlock = compactListing.slice(0, Math.min(compactListing.length, Math.max(180, Math.floor(maxTotalChars * 0.35))));
      if (usedChars + listingBlock.length + 2 > maxTotalChars && inlinedBlocks.length > 0) {
        const excess = usedChars + listingBlock.length + 2 - maxTotalChars;
        const last = inlinedBlocks[inlinedBlocks.length - 1]!;
        if (last.length > excess + 60) {
          inlinedBlocks[inlinedBlocks.length - 1] = `${last.slice(0, last.length - excess - 2).trimEnd()}\n…`;
        }
      }
    }
    for (const item of deferredItems) {
      disclosed.push(item.id);
    }
    const hintNote = readHint === 'read_code' ? 'read_code("skills.<name>")' : 'await readSkill("<name>")';
    warnings.push(
      `Progressively disclosed ${deferredItems.length} package SKILL.md playbook(s) (${deferredItems.map(d => d.id).join(', ')}) within ${maxTotalChars}-char budget; load on demand via ${hintNote}.`,
    );
  }

  const parts = [...inlinedBlocks, ...(listingBlock ? [listingBlock] : [])];
  const combined = parts.join('\n\n');
  const boundedText = combined.length <= maxTotalChars ? combined : `${combined.slice(0, maxTotalChars - 2).trimEnd()}\n…`;

  return {
    text: boundedText,
    inlined,
    disclosed,
    skillSet,
    documents,
    warnings,
  };
}
