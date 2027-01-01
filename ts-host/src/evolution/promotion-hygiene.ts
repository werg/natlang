/**
 * Crisp promotion & living-codebase hygiene gates for `natlang evolve promote`.
 *
 * Complements `validateDomainTypeScriptSource` (live author-time guard) with
 * promotion-time structural checks that prevent single-task puzzle solvers,
 * empty/exportless files, scratch/probe leaks, stripped-backslash regexes,
 * stub/wrapper-only packages, and copy-pasted duplicate modules from polluting
 * living domains.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, extname, join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';
import { validateDomainTypeScriptSource } from './agent-runner.js';
import { isStrayDomainRootFile, isStrayScratchFilename } from './domain-copy.js';

export type PromotionHygieneResult = { ok: true; errors: [] } | { ok: false; errors: string[] };

const EXPANDED_SINGLE_PUZZLE_NAME_RE =
  /^(?:count(?:Falling|NonDecreasing|Increasing|Decreasing|Circular|Overlapping|Islands|Paths|Valid|Distinct|Ways|Subarrays?|Subsequences?|Pairs|Triples|Permutations|Combinations|Inversions)[A-Z0-9_]*|find(?:Pair|Pairs|Triple|Triples|Duplicate|Peak|Median|Pivot|Cycle|Smallest|Largest|Min|Max|Kth|Nth|Shortest|Longest|All|Missing|Unique|President|Winner|Leader|King|Mayor|Hero|Champion|Target)[A-Z0-9_]*|(?:largest|smallest|next|prev)(?:Permutation|Subarray|Rectangle|Number|Palindrome)[A-Z0-9_]*|(?:max|min)(?:Width|Depth|Height|Area|Volume|Window|Path|Subarray|Subsequence|Profit|Score|Product|Length|Operations|Steps|Moves|Cost|Swaps|Deletions|Insertions|Jumps|Coins|Cuts|Flips)[A-Z0-9_]*|chess[A-Z]\w*|angleBisector\w*|trapRainWater|groupAnagrams|palPairs|parenBalance|railFence\w*|luhn\w*|romanNumerals?|factorPair|prismHelper|kPattern|parityCost|sortedHalfGap|stackPattern\w*|binaryToLetters|ipadRearrange|weekdayWorkload|captureRepeatedChars\w*|grundy\w*|islandCount\w*|misspell\w*|multiSourceBfs\w*|pathIndependentSet\w*|binsize\w*|itemCodes\w*|minOperationsTo\w*)$/i;

const SINGLE_PUZZLE_PACKAGE_ID_RE =
  /^(?:chess-[a-z0-9-]+|math-circular-[a-z0-9-]+|csv-histogram|sys-python-(?:algorithms|solution)|.*-(?:puzzle|contest|leetcode|codeforces))$/i;

const WRAPPER_STUB_PACKAGE_SUFFIX_RE = /-(?:helper|helpers)$/i;

/**
 * Domain-primitive touch detector used when judging whether a pure function is a
 * reusable domain utility vs an overfitted single-puzzle algorithmic solver.
 */
const REUSABLE_DOMAIN_PRIMITIVE_RE =
  /\b(?:from\s+['"](?:\.\.?\/|@natlang\/|node:)|askBatch|compressOutput|iterateOn|spawnInspector|readFile|writeFile|listFiles|sqlite3?|SELECT\s+|CREATE\s+TABLE|PRAGMA\s+|span_id|evidence_spans|doc_id|claim_id|clause_id|verdict|citation|shellQuote|shellArgument|exitCode|stdout|stderr|cmake|pytest|cargo|crontab|tar\b|git\s+|dockerfile|nginx|haproxy|invoice|reconcil|policy|batchRecords|parsePipeRecords|chunk|JSON\.(?:parse|stringify)|parseCsv|csvText|financial|percentage|weightedAverage|narrative|accounting|ledger|tsv|yaml|toml|xml|http|https|url|html|regex|eslint|tsconfig|semver|cron|systemd)\b/i;

const CODING_PUZZLE_PRONE_PKG_RE =
  /^packages\/(?:lang-python|lang-bash|lang-typescript|polyglot-build-test|math-verification|sys-python-[^/]+)\//;

const HARDCODED_SINGLE_TASK_REPORT_RE =
  /['"`]Package Update Report['"`]|['"`]Total packages updated:\s*['"`]/;

const BACKSLASH_ESCAPE_HINT =
  'Hint: use String.raw`...` or double backslashes (\\\\s, \\\\d, \\\\w, \\\\n) when writing TypeScript source inside JS strings.';

function listFilesUnder(rootDir: string, maxFiles = 1000): string[] {
  const root = resolve(rootDir);
  if (!existsSync(root)) return [];
  const out: string[] = [];
  const walk = (dir: string) => {
    if (out.length >= maxFiles) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (out.length >= maxFiles) return;
      if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === '.natlang' || entry.name === 'dist') {
        continue;
      }
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) out.push(relative(root, full).split(sep).join('/'));
    }
  };
  walk(root);
  return out.sort();
}

/**
 * Normalize TypeScript source (strip comments and collapse whitespace) for exact duplicate detection
 * across packages in a living domain.
 */
export function normalizedTsContentHash(content: string): string {
  const stripped = content
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\r\n]*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return createHash('sha256').update(stripped).digest('hex');
}

function detectBroaderStrippedBackslashRegex(regexText: string): string | null {
  // Strip outer `/.../<flags>`
  const lastSlash = regexText.lastIndexOf('/');
  if (lastSlash <= 0) return null;
  const body = regexText.slice(1, lastSlash);

  // 1. Punctuation character class ending with unescaped `s` (e.g. `[$,%s]`, `[,.s]`, `[$,%s-]`)
  if (/\[[^\]]*[$,%@#;:,][^\]]*(?<!\\)s\]/.test(body)) {
    return `suspicious punctuation character class with unescaped 's' (${regexText}; likely intended \\s)`;
  }
  // 2. Literal English preposition / token immediately followed by `s+(` or `s+[` (e.g. `/ins+(thousands?|millions?)/i`)
  if (/(?:^|[^\\a-zA-Z])(?:in|on|at|to|by|of|for|from|per|as|is|or|and)s\+(?=[\(\[])/i.test(body)) {
    return `suspicious stripped-backslash quantifier 's+' (${regexText}; likely intended \\s+)`;
  }
  // 3. Malformed unescaped `]` inside a character class (e.g. `/[\\]^\-]/g` from JS eating `\\`)
  if (/^\[\\\]/.test(body) || /\[[^\]]*\\\]\^/.test(body)) {
    return `malformed character class with unescaped closing bracket (${regexText})`;
  }
  return null;
}

/**
 * Strengthened promotion-time TypeScript validator.
 * Runs `validateDomainTypeScriptSource` plus checks for:
 *  - empty / whitespace-only or zero-export `.ts` files,
 *  - scratch/probe filenames (`_probe.ts`, `tmp_*.ts`),
 *  - broader stripped-backslash regex bugs (e.g. `/[$,%s]/g`, `/ins+(thousands?)/i`),
 *  - expanded single-puzzle / LeetCode / AMC solver names & pure-puzzle functions touching zero domain primitives,
 *  - hardcoded single-task report templates.
 */
export function validatePromotedDomainTypeScript(
  relPath: string,
  content: string,
  options: { provenSourceGroups?: readonly string[] } = {},
): PromotionHygieneResult {
  const normRel = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const leaf = basename(normRel);
  const errors: string[] = [];

  if (isStrayScratchFilename(leaf) || isStrayDomainRootFile(normRel)) {
    errors.push(`"${normRel}" is a scratch/probe file and cannot be promoted into a living domain.`);
    return { ok: false, errors };
  }

  const trimmed = content.trim();
  if (!trimmed) {
    errors.push(`Helper file "${normRel}" is empty; remove empty placeholder files before promoting.`);
    return { ok: false, errors };
  }

  const base = validateDomainTypeScriptSource(normRel, content, options);
  if (!base.ok) {
    errors.push(...base.errors);
  }

  const hasMultiGroupProof = new Set((options.provenSourceGroups ?? []).filter(Boolean)).size >= 2;
  const touchesDomainPrimitives = REUSABLE_DOMAIN_PRIMITIVE_RE.test(content);
  const fileStem = basename(normRel, extname(normRel));

  if (!hasMultiGroupProof && !touchesDomainPrimitives && EXPANDED_SINGLE_PUZZLE_NAME_RE.test(fileStem)) {
    errors.push(
      `Helper file "${normRel}" looks like a single-task puzzle solver ("${fileStem}") touching zero domain primitives; write a reusable domain utility or prove transfer across >=2 distinct sourceGroups.`,
    );
  }

  if (!hasMultiGroupProof && HARDCODED_SINGLE_TASK_REPORT_RE.test(content)) {
    errors.push(
      `Helper file "${normRel}" hardcodes a single-task report template; parameterize report headers/sections or keep task formatting in the task solution.`,
    );
  }

  const sf = ts.createSourceFile(normRel, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let exportCount = 0;
  let exportedFunctionCount = 0;
  let purePrimitiveAlgoFunctions = 0;
  let hasRegexEscapeBug = false;

  const visit = (node: ts.Node) => {
    if (node.kind === ts.SyntaxKind.RegularExpressionLiteral) {
      const regexText = node.getText(sf);
      const regexIssue = detectBroaderStrippedBackslashRegex(regexText);
      if (regexIssue) {
        const pos = sf.getLineAndCharacterOfPosition(node.getStart(sf));
        errors.push(`Regex bug in "${normRel}" (line ${pos.line + 1}): ${regexIssue}.`);
        hasRegexEscapeBug = true;
      }
    }

    const isExported =
      ts.canHaveModifiers(node) &&
      Boolean(ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));

    if (
      ts.isExportDeclaration(node) ||
      ts.isExportAssignment(node) ||
      (isExported &&
        (ts.isFunctionDeclaration(node) ||
          ts.isVariableStatement(node) ||
          ts.isClassDeclaration(node) ||
          ts.isInterfaceDeclaration(node) ||
          ts.isTypeAliasDeclaration(node) ||
          ts.isEnumDeclaration(node)))
    ) {
      exportCount += 1;
    }

    if (ts.isFunctionDeclaration(node) && isExported) {
      exportedFunctionCount += 1;
      const fnName = node.name?.getText(sf) || '';
      if (fnName && !hasMultiGroupProof && !touchesDomainPrimitives && EXPANDED_SINGLE_PUZZLE_NAME_RE.test(fnName)) {
        errors.push(
          `Exported helper "${fnName}" in "${normRel}" looks like a single-task puzzle solver touching zero domain primitives; write a reusable domain utility or prove transfer across >=2 distinct sourceGroups.`,
        );
      }
      if (node.parameters.length > 0 && node.parameters.length <= 4) {
        const paramTypesText = node.parameters.map((p) => p.type?.getText(sf) ?? '').join(' ');
        const retTypeText = node.type?.getText(sf) ?? '';
        const onlyPrimitiveSignatures =
          /^(?:\s*(?:readonly\s+)?(?:number|string|boolean)(?:\[\])?\s*)+$/.test(paramTypesText) &&
          /^(?:number|boolean|number\[\]|\[number,\s*number\]\s*\|\s*\[\])$/.test(retTypeText.trim());
        if (onlyPrimitiveSignatures) {
          purePrimitiveAlgoFunctions += 1;
        }
      }
    }

    if (ts.isVariableStatement(node) && isExported) {
      for (const decl of node.declarationList.declarations) {
        const varName = ts.isIdentifier(decl.name) ? decl.name.text : '';
        if (varName && !hasMultiGroupProof && !touchesDomainPrimitives && EXPANDED_SINGLE_PUZZLE_NAME_RE.test(varName)) {
          errors.push(
            `Exported helper "${varName}" in "${normRel}" looks like a single-task puzzle solver touching zero domain primitives; write a reusable domain utility or prove transfer across >=2 distinct sourceGroups.`,
          );
        }
      }
    }

    ts.forEachChild(node, visit);
  };
  visit(sf);

  if (exportCount === 0) {
    errors.push(`Helper file "${normRel}" has zero exports; export reusable helpers or remove dead code before promoting.`);
  }

  // Reject pure single-puzzle numeric/array functions in coding/math packages that touch zero domain primitives
  // and lack >=2-source-group transfer proof.
  if (
    !hasMultiGroupProof &&
    !touchesDomainPrimitives &&
    CODING_PUZZLE_PRONE_PKG_RE.test(normRel) &&
    exportedFunctionCount > 0 &&
    purePrimitiveAlgoFunctions === exportedFunctionCount &&
    errors.length === 0
  ) {
    errors.push(
      `Helper file "${normRel}" exports only pure primitive-signature algorithmic functions with zero domain primitives (files, paths, SQL, JSON, CLI, or NatLang imports); prove cross-group reuse (>=2 sourceGroups) or extract a domain-level utility.`,
    );
  }

  if (errors.length > 0) {
    if (hasRegexEscapeBug && !errors.some((e) => e.includes('String.raw'))) {
      errors.push(BACKSLASH_ESCAPE_HINT);
    }
    return { ok: false, errors: [...new Set(errors)] };
  }
  return { ok: true, errors: [] };
}

/**
 * Validate staged packages and changed `.ts` files in `stageDir` against `targetRoot`:
 *  - rejects orphan package dirs (no `natlang.json`),
 *  - rejects empty stub packages (0 `.ts`/`.nl` modules and `< 250`-char `SKILL.md`),
 *  - rejects newly introduced single-puzzle package names (e.g. `chess-equal-score`),
 *  - rejects newly introduced zero-module wrapper packages whose `SKILL.md` merely re-documents
 *    exports already provided by an existing package in the same domain,
 *  - rejects scratch/probe files anywhere in `changedCodeFiles`,
 *  - rejects newly promoted `.ts` files that duplicate an existing `.ts` file's normalized code body.
 */
export function validatePromotedDomainPackages(options: {
  stageDir: string;
  targetRoot: string;
  changedCodeFiles: readonly string[];
  existingExportedHelpersByPkg?: ReadonlyMap<string, ReadonlySet<string>>;
}): PromotionHygieneResult {
  const { stageDir, targetRoot, changedCodeFiles, existingExportedHelpersByPkg } = options;
  const errors: string[] = [];

  const targetPackagesDir = join(targetRoot, 'packages');
  const existingPkgIds = new Set<string>();
  if (existsSync(targetPackagesDir)) {
    for (const entry of readdirSync(targetPackagesDir, { withFileTypes: true })) {
      if (entry.isDirectory() && !entry.name.startsWith('.')) {
        existingPkgIds.add(entry.name);
      }
    }
  }

  // 1. Reject stray scratch/probe files in changedCodeFiles
  for (const rel of changedCodeFiles) {
    const norm = rel.replace(/\\/g, '/').replace(/^\/+/, '');
    const leaf = basename(norm);
    if (isStrayDomainRootFile(norm) || isStrayScratchFilename(leaf)) {
      errors.push(`${norm}: scratch or task-workspace output file cannot be promoted into a living domain`);
    }
  }

  // 2. Check staged packages structure, stub packages, puzzle packages, and wrapper duplicates
  const stagedPackagesDir = join(stageDir, 'packages');
  if (existsSync(stagedPackagesDir)) {
    for (const entry of readdirSync(stagedPackagesDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const pkgId = entry.name;
      const isNewPkg = !existingPkgIds.has(pkgId);
      const pkgDir = join(stagedPackagesDir, pkgId);
      const manifestPath = join(pkgDir, 'natlang.json');
      if (!existsSync(manifestPath)) {
        errors.push(`packages/${pkgId}: orphan package directory missing valid natlang.json manifest`);
        continue;
      }
      const pkgFiles = listFilesUnder(pkgDir, 200);
      const moduleFiles = pkgFiles.filter(
        (f) => f.endsWith('.nl') || (f.endsWith('.ts') && !f.endsWith('.d.ts') && !f.endsWith('.d.nl.ts')),
      );
      const skillPath = join(pkgDir, 'SKILL.md');
      const skillText = existsSync(skillPath) ? readFileSync(skillPath, 'utf8').trim() : '';
      if (moduleFiles.length === 0 && skillText.length < 250) {
        errors.push(
          `packages/${pkgId}: empty stub package (0 .ts/.nl modules and ${skillText.length}-char SKILL.md < 250 chars)`,
        );
      }

      if (isNewPkg) {
        if (SINGLE_PUZZLE_PACKAGE_ID_RE.test(pkgId)) {
          errors.push(
            `packages/${pkgId}: single-task puzzle package name; put reusable utilities inside an existing domain package instead of creating a per-problem package`,
          );
        }
        if (moduleFiles.length === 0 && WRAPPER_STUB_PACKAGE_SUFFIX_RE.test(pkgId)) {
          errors.push(
            `packages/${pkgId}: zero-module "*-helper(s)" wrapper package; add helpers directly to the owning package instead`,
          );
        }
        if (moduleFiles.length === 0 && existingExportedHelpersByPkg && existingExportedHelpersByPkg.size > 0) {
          let manifestProvides: string[] = [];
          try {
            const parsed = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
              domainPackage?: { provides?: unknown };
            };
            if (Array.isArray(parsed.domainPackage?.provides)) {
              manifestProvides = parsed.domainPackage!.provides.map(String);
            }
          } catch {
            // handled by checkDomainAndPackages
          }
          // If a zero-module new package lists >=2 `provides` names that are already exported by
          // existing packages (or points directly to `packages/<other>/...ts` in SKILL.md), reject wrapper duplication.
          const allExistingExports = new Set<string>();
          for (const [otherId, exportsSet] of existingExportedHelpersByPkg.entries()) {
            if (otherId === pkgId) continue;
            for (const fn of exportsSet) allExistingExports.add(fn);
          }
          const duplicatedProvides = manifestProvides.filter((p) => allExistingExports.has(p));
          const pointsAtOtherPkgTs = /packages\/([a-z0-9_-]+)\/[A-Za-z0-9_.-]+\.ts\b/.exec(skillText);
          if (
            duplicatedProvides.length >= 2 ||
            (pointsAtOtherPkgTs && pointsAtOtherPkgTs[1] !== pkgId && existingPkgIds.has(pointsAtOtherPkgTs[1]!))
          ) {
            errors.push(
              `packages/${pkgId}: zero-module wrapper package duplicating existing package helpers; update the owning package's SKILL.md instead`,
            );
          }
        }
      }
    }
  }

  // 3. Reject copy-pasted duplicate `.ts` modules among newly promoted / changed files
  const changedSet = new Set(changedCodeFiles.map((f) => f.replace(/\\/g, '/').replace(/^\/+/, '')));
  const allStagedTs = listFilesUnder(stageDir, 2000).filter(
    (rel) =>
      rel.startsWith('packages/') &&
      rel.endsWith('.ts') &&
      !rel.endsWith('.d.ts') &&
      !rel.endsWith('.d.nl.ts'),
  );
  // Seed hash table with pre-existing unchanged files first so unchanged files are canonical owners.
  const hashToOwner = new Map<string, string>();
  for (const rel of allStagedTs) {
    if (changedSet.has(rel)) continue;
    const raw = readFileSync(join(stageDir, rel), 'utf8');
    if (raw.trim().length < 120) continue;
    const h = normalizedTsContentHash(raw);
    if (!hashToOwner.has(h)) hashToOwner.set(h, rel);
  }
  for (const rel of allStagedTs) {
    if (!changedSet.has(rel)) continue;
    const raw = readFileSync(join(stageDir, rel), 'utf8');
    if (raw.trim().length < 120) continue;
    const h = normalizedTsContentHash(raw);
    const existingOwner = hashToOwner.get(h);
    if (existingOwner && existingOwner !== rel) {
      errors.push(
        `Duplicate helper module "${rel}" has identical implementation to "${existingOwner}"; import from the existing module instead of copy-pasting`,
      );
    } else {
      hashToOwner.set(h, rel);
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors: [...new Set(errors)] };
  }
  return { ok: true, errors: [] };
}
