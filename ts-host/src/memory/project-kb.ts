/**
 * Persistent project-local Layer-1 Experience KB (`.natlang/kb/store.json`).
 *
 * Works with any generic local or hosted model (zero Neuralese dependency), enforces
 * per-site scoping (`natlang:global | domain:<name> | pkg:<name> | group:<domain> | repo:<sha> | fn:<siteId>`),
 * strict pre-top-k `excludeTasks` and `excludeSourceGroups` hygiene, atomic saves with
 * rollback history, copy-on-write branching for supervisor proposals, and graduation of
 * proven lessons into readable function-local `SKILL.md` files.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fingerprint } from '../adaptation/identity.js';
import { isExperienceScope, type ExperienceScope, type RetrievedExperience } from './experience-kb.js';

export const PROJECT_KB_SCHEMA = 'natlang.project-kb/1' as const;
export const PROJECT_KB_RELATIVE_PATH = '.natlang/kb/store.json' as const;
export const PROJECT_KB_BUNDLE_SCHEMA = 'natlang.kb-serving-bundle/1' as const;
export const PROJECT_KB_BUNDLE_RELATIVE_PATH = '.natlang/kb/lessons.json' as const;

export type ProjectKbKind = 'success' | 'repair' | 'doc' | 'guidance';

export type ProjectKbEntry = {
  recordId: string;
  scope: ExperienceScope;
  kind: ProjectKbKind;
  text: string;
  taskIds: string[];
  sourceGroups: string[];
  weight: number;
  uses: number;
  observedLift: number;
  createdAt: string;
  updatedAt: string;
  /** Optional caller-supplied dense embedding vector for semantic retrieval fusion. */
  embedding?: number[];
};

export type ProjectKbHistorySnapshot = {
  savedAt: string;
  reason: string;
  entries: ProjectKbEntry[];
};

export type ProjectKbFile = {
  schema: typeof PROJECT_KB_SCHEMA;
  updatedAt: string;
  entries: ProjectKbEntry[];
  history: ProjectKbHistorySnapshot[];
};

export type ProjectKbRetrieveOptions = {
  query: string;
  scopes?: readonly ExperienceScope[];
  /** Active domain for filtering `domain:<name>` entries before ranking. */
  domain?: string;
  /** Currently mounted package IDs for filtering `pkg:<name>` entries before ranking. */
  activePackages?: readonly string[];
  /** Active workspace/repo id for filtering `repo:<sha>` entries when set. */
  repoSha?: string;
  excludeTasks?: readonly string[];
  excludeSourceGroups?: readonly string[];
  topK?: number;
  /**
   * Minimum hybrid similarity required for retrieval. Defaults to `0.14` for broad scopes
   * (`natlang:global`, `domain:*`, `pkg:*`) so unrelated topic lessons are not injected into every call,
   * and `0` for narrow site/repo/group-pinned scopes (`fn:*`, `repo:*`, `group:*`).
   */
  minSimilarity?: number;
  /** Optional caller-supplied dense query embedding vector paired with `entry.embedding`. */
  queryEmbedding?: readonly number[];
};

export type ProjectKbCurateRequest = {
  action: 'SKIP' | 'ADD_NEW' | 'MERGE' | 'REPLACE';
  scope: ExperienceScope;
  kind?: ProjectKbKind;
  text: string;
  targetRecordId?: string;
  taskIds?: readonly string[];
  sourceGroups?: readonly string[];
  reason?: string;
  embedding?: readonly number[];
};

export type ProjectKbCurateResult = {
  action: 'SKIP' | 'ADD_NEW' | 'MERGE' | 'REPLACE';
  recordId: string | null;
  entryCount: number;
  digest: string;
};

export type ProjectKbMergeOptions = {
  excludeTasks?: readonly string[];
  excludeSourceGroups?: readonly string[];
  reason?: string;
};

export type ProjectKbMergeResult = {
  added: number;
  updated: number;
  skippedExcluded: number;
  entryCount: number;
  digest: string;
};

export type GraduateSkillOptions = {
  /** Target `.nl` file relative to project root (e.g., `route.nl` or `triage/classify.nl`). */
  functionFile: string;
  /** Skill slug (`a-z0-9-`), written to `<fn-dir>/skills/<skillName>/SKILL.md`. */
  skillName: string;
  /** Short discovery description for YAML frontmatter (defaults to first sentence of lesson). */
  description?: string;
  /** Remove the graduated lesson from the KB after writing `SKILL.md` (default true; set false to keep in KB). */
  removeFromKb?: boolean;
};

export type GraduateSkillResult = {
  recordId: string;
  skillPath: string;
  removedFromKb: boolean;
};

const MAX_HISTORY_SNAPSHOTS = 2;
const DEFAULT_BROAD_SCOPE_MIN_SIMILARITY = 0.14;
const SEMANTIC_SKETCH_DIM = 256;
const HYBRID_IDF_WEIGHT = 0.6;
const HYBRID_SEMANTIC_WEIGHT = 0.4;

const STEM_RULES: ReadonlyArray<readonly [string, string, number]> = [
  ['ational', 'ate', 3],
  ['tional', 'tion', 3],
  ['ization', 'ize', 3],
  ['iveness', 'ive', 3],
  ['fulness', 'ful', 3],
  ['ousness', 'ous', 3],
  ['encies', 'ency', 3],
  ['ancies', 'ancy', 3],
  ['ements', 'ement', 3],
  ['ments', 'ment', 3],
  ['ities', 'ity', 3],
  ['ables', 'able', 3],
  ['ibles', 'ible', 3],
  ['ations', 'ate', 3],
  ['izers', 'ize', 3],
  ['ators', 'ate', 3],
  ['ingly', '', 3],
  ['edly', '', 3],
  ['ally', 'al', 3],
  ['ation', 'ate', 3],
  ['ement', '', 3],
  ['ment', '', 3],
  ['ness', '', 3],
  ['ings', '', 3],
  ['sses', 'ss', 2],
  ['ches', 'ch', 2],
  ['shes', 'sh', 2],
  ['xes', 'x', 2],
  ['ies', 'y', 2],
  ['ied', 'y', 2],
  ['ing', '', 3],
  ['ers', '', 3],
  ['est', '', 3],
  ['ize', '', 3],
  ['ise', '', 3],
  ['ful', '', 3],
  ['ous', '', 3],
  ['ive', '', 3],
  ['ed', '', 3],
  ['er', '', 3],
  ['es', '', 3],
  ['ly', '', 3],
];

/** Lightweight deterministic Porter-like stemmer with zero external dependencies. */
export function stemToken(token: string): string {
  const w = String(token || '').toLowerCase().trim();
  if (w.length <= 3) return w;
  for (const [suffix, repl, minStem] of STEM_RULES) {
    if (w.endsWith(suffix) && w.length - suffix.length >= minStem) {
      let stem = w.slice(0, w.length - suffix.length) + repl;
      if ((suffix === 'ing' || suffix === 'ed' || suffix === 'er') && stem.length >= 4) {
        const last = stem[stem.length - 1]!;
        const prev = stem[stem.length - 2]!;
        if (last === prev && /[bcdfghjklmnpqrstvwxz]/.test(last) && !'lsz'.includes(last)) {
          stem = stem.slice(0, -1);
        }
      }
      return stem;
    }
  }
  if (w.length >= 4 && w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') && !w.endsWith('is')) {
    return w.slice(0, -1);
  }
  return w;
}

const DOMAIN_SYNONYM_GROUPS: Readonly<Record<string, readonly string[]>> = {
  'c:pool_worker': [
    'worker', 'workers', 'pool', 'multiprocessing', 'multiprocess', 'processpool', 'threadpool',
    'concurrent', 'concurrency', 'parallel', 'parallelism', 'executor', 'subprocess', 'subproc',
    'fork', 'spawn', 'joblib', 'celery',
  ],
  'c:tuple_args': [
    'tuple', 'tuples', 'arg', 'args', 'argument', 'arguments', 'param', 'params', 'parameter',
    'parameters', 'starmap', 'unpack', 'unpacking', 'kwarg', 'kwargs', 'positional', 'varargs',
    'arity', 'signature', 'splat', 'destructure', 'map', 'imap',
  ],
  'c:hang_timeout': [
    'hang', 'hangs', 'hanging', 'hung', 'deadlock', 'stall', 'stalled', 'freeze', 'frozen',
    'block', 'blocked', 'blocking', 'timeout', 'timedout', 'unresponsive', 'starvation',
    'contention', 'mutex', 'lock', 'infinite',
  ],
  'c:type_error': [
    'typeerror', 'valueerror', 'keyerror', 'attributeerror', 'exception', 'traceback', 'mismatch',
    'incompatible', 'coerce', 'coercion', 'cast', 'invalid', 'serialize', 'deserialize', 'pickle',
    'pickling', 'unpickle', 'marshal',
  ],
  'c:http_tls': [
    'http', 'https', 'tls', 'ssl', 'cert', 'certificate', 'pem', 'x509', 'cipher', 'handshake',
    'proxy', 'nginx', 'haproxy', 'envoy', 'ingress', 'upstream', 'socket', 'port', 'listen',
    'bind', 'loopback', 'localhost', 'cors', 'header', 'curl',
  ],
  'c:docker_container': [
    'docker', 'container', 'dockerfile', 'compose', 'image', 'layer', 'volume', 'mount',
    'cgroup', 'namespace', 'entrypoint', 'cmd', 'buildkit', 'podman', 'oci', 'alpine', 'apt', 'dpkg',
  ],
  'c:sql_db': [
    'sqlite', 'sqlite3', 'postgres', 'postgresql', 'mysql', 'sql', 'query', 'pragma', 'wal',
    'journal', 'transaction', 'index', 'migration', 'schema', 'busy', 'cursor', 'orm', 'database', 'db',
  ],
  'c:git_vcs': [
    'git', 'commit', 'branch', 'merge', 'rebase', 'diff', 'patch', 'stash', 'checkout',
    'submodule', 'worktree', 'status', 'porcelain', 'detached', 'head', 'conflict', 'reflog',
  ],
  'c:python_env': [
    'python', 'python3', 'pip', 'venv', 'virtualenv', 'conda', 'poetry', 'uv', 'pytest',
    'unittest', 'wheel', 'pyproject', 'module', 'import', 'importerror', 'modulenotfounderror',
    'pythonpath', 'sitepackages',
  ],
  'c:js_ts_node': [
    'node', 'nodejs', 'npm', 'yarn', 'pnpm', 'typescript', 'tsc', 'tsx', 'esm', 'commonjs',
    'cjs', 'mjs', 'webpack', 'vite', 'bundler', 'tsconfig', 'async', 'await', 'promise',
  ],
  'c:build_native': [
    'gcc', 'clang', 'cmake', 'make', 'makefile', 'ninja', 'cargo', 'rustc', 'linker', 'ld',
    'pkgconfig', 'header', 'include', 'static', 'shared', 'library', 'symbol', 'undefined',
    'compile', 'build', 'toolchain',
  ],
  'c:sys_shell_cron': [
    'bash', 'sh', 'shell', 'zsh', 'cron', 'crontab', 'systemd', 'service', 'daemon', 'unit',
    'journalctl', 'pid', 'signal', 'sigterm', 'sigkill', 'chmod', 'chown', 'permission',
    'permissions', 'sudo', 'ulimit', 'rlimit', 'nofile', 'descriptor',
  ],
  'c:archive_compress': [
    'tar', 'gzip', 'gunzip', 'zip', 'unzip', 'zstd', 'bzip2', 'xz', 'archive', 'extract',
    'compress', 'decompress', 'deflate', 'inflate', 'checksum', 'sha256', 'md5',
  ],
  'c:memory_perf': [
    'memory', 'oom', 'leak', 'heap', 'ram', 'vram', 'cuda', 'gpu', 'cache', 'buffer',
    'alloc', 'allocation', 'gc', 'throughput', 'latency', 'profile', 'benchmark', 'batch',
    'chunk', 'stream', 'streaming',
  ],
  'c:auth_crypto': [
    'auth', 'oauth', 'jwt', 'token', 'secret', 'key', 'hmac', 'hash', 'encrypt', 'decrypt',
    'sign', 'credential', 'credentials', 'ssh', 'keygen', 'gpg',
  ],
  'c:file_encoding': [
    'utf8', 'encoding', 'unicode', 'decode', 'encode', 'newline', 'crlf', 'lf', 'bom',
    'csv', 'tsv', 'json', 'jsonl', 'yaml', 'toml', 'xml', 'regex', 'glob', 'path', 'symlink',
    'atomic', 'rename', 'tmp', 'temp',
  ],
  'c:test_ci': [
    'test', 'tests', 'testing', 'pytest', 'jest', 'mocha', 'assert', 'assertion', 'mock',
    'fixture', 'flaky', 'flake', 'regression', 'verification', 'ci', 'lint', 'format',
  ],
  'c:knowledge_ops': [
    'spreadsheet', 'excel', 'xlsx', 'pdf', 'slide', 'pptx', 'docx', 'document', 'report',
    'table', 'chart', 'formula', 'invoice', 'ledger', 'reconcile', 'audit', 'summary', 'extract',
  ],
};

const SYNONYM_TO_CONCEPTS = new Map<string, string[]>();
for (const [concept, words] of Object.entries(DOMAIN_SYNONYM_GROUPS)) {
  for (const rawWord of words) {
    for (const key of new Set([rawWord, stemToken(rawWord)])) {
      const list = SYNONYM_TO_CONCEPTS.get(key);
      if (list) {
        if (!list.includes(concept)) list.push(concept);
      } else {
        SYNONYM_TO_CONCEPTS.set(key, [concept]);
      }
    }
  }
}

function hashFeature32(str: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  // Murmur3-style avalanche finalizer for uniform bucket/sign dispersion.
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

function conceptsForToken(tok: string): readonly string[] {
  const direct = SYNONYM_TO_CONCEPTS.get(tok);
  const stem = stemToken(tok);
  const stemmed = stem !== tok ? SYNONYM_TO_CONCEPTS.get(stem) : undefined;
  if (direct && stemmed) {
    const out = [...direct];
    for (const c of stemmed) {
      if (!out.includes(c)) out.push(c);
    }
    return out;
  }
  return direct ?? stemmed ?? [];
}

function conceptsForTokens(tokens: Iterable<string>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const tok of tokens) {
    for (const concept of conceptsForToken(tok)) {
      counts.set(concept, (counts.get(concept) ?? 0) + 1);
    }
  }
  return counts;
}

function computeSemanticFeatures(text: string, idf?: ReadonlyMap<string, number>): Map<string, number> {
  const features = new Map<string, number>();
  const tokens = tokenize(text);
  if (!tokens.length) return features;
  const uniqueTokens = new Set(tokens);
  const addFeat = (key: string, weight: number): void => {
    const prev = features.get(key);
    if (prev === undefined || weight > prev) features.set(key, weight);
  };

  const weightOf = (tok: string): number => {
    const base = idf?.get(tok) ?? 1;
    const techBoost = /[_.\-0-9]/.test(tok) ? 1.25 : 1;
    return base * techBoost;
  };

  for (const tok of uniqueTokens) {
    const w = weightOf(tok);
    const stem = stemToken(tok);
    addFeat(`s:${stem}`, w * 1.25);
    const clean = stem.replace(/[^a-z0-9]/g, '').slice(0, 24);
    if (clean.length >= 4) {
      const gramWeight = 0.28 * Math.sqrt(w);
      for (let i = 0; i + 4 <= clean.length; i++) {
        addFeat(`g4:${clean.slice(i, i + 4)}`, gramWeight);
      }
    }
  }

  const concepts = conceptsForTokens(uniqueTokens);
  for (const [concept, count] of concepts.entries()) {
    const cIdf = idf?.get(concept) ?? 1.25;
    addFeat(concept, cIdf * 1.65 * (1 + 0.25 * Math.log(count)));
  }

  return features;
}

function sparseSemanticSimilarity(
  qFeat: ReadonlyMap<string, number>,
  dFeat: ReadonlyMap<string, number>,
): number {
  if (qFeat.size === 0 || dFeat.size === 0) return 0;
  let dot = 0;
  let qNormSq = 0;
  let dNormSq = 0;
  for (const [k, qw] of qFeat.entries()) {
    qNormSq += qw * qw;
    const dw = dFeat.get(k);
    if (dw !== undefined) dot += qw * dw;
  }
  if (dot <= 0 || qNormSq <= 0) return 0;
  for (const dw of dFeat.values()) {
    dNormSq += dw * dw;
  }
  if (dNormSq <= 0) return 0;
  const cosine = dot / Math.sqrt(qNormSq * dNormSq);
  const docCov = dot / dNormSq;
  return Math.min(1, Math.max(cosine, 0.7 * cosine + 0.3 * docCov));
}

/**
 * Build a deterministic L2-normalized 256-dim signed random-projection sketch over
 * Porter-like stems, character 4-grams, and canonical engineering domain-synonym concepts.
 */
export function computeSemanticSketch(text: string, idf?: ReadonlyMap<string, number>): Float32Array {
  const vec = new Float32Array(SEMANTIC_SKETCH_DIM);
  const features = computeSemanticFeatures(text, idf);
  if (features.size === 0) return vec;

  for (const [feat, weight] of features.entries()) {
    const bucket = hashFeature32(feat, 0x811c9dc5) & (SEMANTIC_SKETCH_DIM - 1);
    const sign = (hashFeature32(feat, 0x9e3779b1) & 1) === 0 ? 1 : -1;
    vec[bucket] = vec[bucket]! + sign * weight;
  }

  let normSq = 0;
  for (let i = 0; i < SEMANTIC_SKETCH_DIM; i++) {
    normSq += vec[i]! * vec[i]!;
  }
  if (normSq > 0) {
    const invNorm = 1 / Math.sqrt(normSq);
    for (let i = 0; i < SEMANTIC_SKETCH_DIM; i++) {
      vec[i] = vec[i]! * invNorm;
    }
  }
  return vec;
}

function cosineSimilarityPositive(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const len = a.length;
  if (len === 0 || len !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i++) {
    const ai = a[i]!;
    const bi = b[i]!;
    dot += ai * bi;
    na += ai * ai;
    nb += bi * bi;
  }
  if (dot <= 0 || na <= 0 || nb <= 0) return 0;
  return Math.min(1, dot / Math.sqrt(na * nb));
}

function normalizeEmbedding(raw: unknown): number[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: number[] = [];
  for (const v of raw) {
    if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
    out.push(v);
  }
  return out;
}

const TASK_DIARY_NOISE_RE = /^#?\s*task\s*:.*(?:working commands|summary)\s*:/i;

export function isTaskDiaryNoise(text: string): boolean {
  const t = String(text ?? '').trim();
  if (!t) return true;
  if (TASK_DIARY_NOISE_RE.test(t)) return true;
  if (/working commands:\s*(?:ls|cat|head|tail|pwd|echo|find|uname|which)\b/i.test(t)) {
    return true;
  }
  return false;
}

const STOP_WORDS = new Set([
  'a', 'an', 'as', 'at', 'be', 'by', 'do', 'go', 'he', 'if', 'in', 'is', 'it', 'me', 'my', 'no', 'of', 'on', 'or', 'so', 'to', 'up', 'us', 'we',
  'the', 'and', 'for', 'with', 'not', 'that', 'this', 'from', 'are', 'all', 'you', 'your', 'can', 'will', 'have', 'has', 'had',
  'was', 'were', 'been', 'being', 'into', 'onto', 'over', 'under', 'after', 'before', 'between', 'through', 'about', 'than',
  'then', 'when', 'where', 'which', 'what', 'while', 'only', 'also', 'more', 'most', 'some', 'any', 'each', 'every', 'other',
  'such', 'both', 'either', 'neither', 'should', 'must', 'may', 'might', 'could', 'would', 'does', 'did', 'done', 'make', 'made',
  'using', 'used', 'use', 'uses', 'need', 'needs', 'needed', 'ensure', 'without', 'instead', 'rather', 'first', 'next', 'last',
  'one', 'two', 'three', 'four', 'five', 'its', 'their', 'they', 'them', 'our', 'out', 'off', 'per', 'via', 'etc', 'non', 'but',
  'how', 'why', 'who', 'whom', 'whose', 'there', 'here', 'very', 'just', 'still', 'even', 'well', 'back', 'same', 'new',
  'get', 'got', 'set', 'put', 'let', 'see', 'try', 'run', 'add', 'check', 'verify', 'return', 'returns', 'result', 'results',
]);

function isBroadScope(scope: ExperienceScope): boolean {
  return scope === 'natlang:global' || scope.startsWith('domain:') || scope.startsWith('pkg:');
}

function tokenize(text: string): string[] {
  return String(text || '')
    .toLowerCase()
    .split(/[^a-z0-9_.-]+/)
    .flatMap((raw) => {
      const cleaned = raw.replace(/^[._-]+|[._-]+$/g, '');
      if (cleaned.length < 2) return [];
      const parts = cleaned.split(/[._-]+/).filter((p) => p.length >= 2 && !STOP_WORDS.has(p));
      if (parts.length > 1 && !STOP_WORDS.has(cleaned)) return [cleaned, ...parts];
      return STOP_WORDS.has(cleaned) ? [] : [cleaned];
    });
}

function buildIdfMap(entries: readonly ProjectKbEntry[]): Map<string, number> {
  const df = new Map<string, number>();
  const n = Math.max(1, entries.length);
  for (const entry of entries) {
    const uniq = new Set(tokenize(entry.text));
    for (const tok of uniq) {
      df.set(tok, (df.get(tok) ?? 0) + 1);
    }
    for (const concept of conceptsForTokens(uniq).keys()) {
      df.set(concept, (df.get(concept) ?? 0) + 1);
    }
  }
  const idf = new Map<string, number>();
  for (const [tok, count] of df.entries()) {
    // Smooth BM25-style IDF: rare technical identifiers and concepts get ~2.5-4x the weight of generic domain terms.
    idf.set(tok, 1 + Math.log((n + 1) / (count + 0.5)));
  }
  return idf;
}

function lexicalSimilarity(query: string, doc: string, idf?: ReadonlyMap<string, number>): number {
  const qTokens = tokenize(query);
  const dTokens = tokenize(doc);
  if (!qTokens.length || !dTokens.length) return 0;
  const qSet = new Set(qTokens);
  const dSet = new Set(dTokens);
  const weightOf = (tok: string): number => {
    const base = idf?.get(tok) ?? 1;
    // Technical tokens with underscores/dots (snake_case config keys, dotted APIs) or hyphens/digits carry strong specificity.
    const techBoost = /[_.]/.test(tok) ? 2.4 : /[\-0-9]/.test(tok) ? 1.45 : 1;
    return base * techBoost;
  };
  let overlapW = 0;
  let qNormW = 0;
  let dNormW = 0;
  for (const tok of qSet) {
    const w = weightOf(tok);
    qNormW += w * w;
    if (dSet.has(tok)) overlapW += w * w;
  }
  for (const tok of dSet) {
    const w = weightOf(tok);
    dNormW += w * w;
  }
  if (overlapW <= 0 || qNormW <= 0 || dNormW <= 0) return 0;
  const idfCosine = overlapW / Math.sqrt(qNormW * dNormW);
  // Document-coverage blend prevents long 4-8 KB task prompts from drowning out short, laser-focused KB lessons.
  const docCoverage = overlapW / dNormW;
  return Math.min(1, Math.max(idfCosine, 0.55 * idfCosine + 0.45 * docCoverage));
}

function cloneEntries(entries: readonly ProjectKbEntry[]): ProjectKbEntry[] {
  return entries.map((entry) => ({
    ...entry,
    taskIds: [...entry.taskIds],
    sourceGroups: [...entry.sourceGroups],
    ...(entry.embedding ? { embedding: [...entry.embedding] } : {}),
  }));
}

function isValidScope(scope: unknown): scope is ExperienceScope {
  return isExperienceScope(scope);
}

function normalizeEntry(raw: unknown): ProjectKbEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.recordId !== 'string' || !obj.recordId.trim()) return null;
  if (!isValidScope(obj.scope)) return null;
  if (typeof obj.text !== 'string' || !obj.text.trim()) return null;
  const kind: ProjectKbKind =
    obj.kind === 'success' || obj.kind === 'repair' || obj.kind === 'doc' || obj.kind === 'guidance'
      ? obj.kind
      : 'repair';
  const taskIds = Array.isArray(obj.taskIds) ? obj.taskIds.map(String).filter(Boolean) : [];
  const sourceGroups = Array.isArray(obj.sourceGroups) ? obj.sourceGroups.map(String).filter(Boolean) : [];
  const weight = typeof obj.weight === 'number' && Number.isFinite(obj.weight) && obj.weight > 0 ? obj.weight : 1;
  const uses = typeof obj.uses === 'number' && Number.isFinite(obj.uses) && obj.uses >= 0 ? Math.floor(obj.uses) : 0;
  const observedLift = typeof obj.observedLift === 'number' && Number.isFinite(obj.observedLift) ? obj.observedLift : 0;
  const embedding = normalizeEmbedding(obj.embedding);
  const now = new Date().toISOString();
  return {
    recordId: obj.recordId.trim(),
    scope: obj.scope,
    kind,
    text: obj.text.trim(),
    taskIds: [...new Set(taskIds)],
    sourceGroups: [...new Set(sourceGroups)],
    weight,
    uses,
    observedLift,
    createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : now,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : now,
    ...(embedding ? { embedding } : {}),
  };
}

/** Pure hybrid (IDF lexical + deterministic semantic sketch / optional dense embedding) retrieval over Layer-1 entries. */
export function retrieveFromProjectKbEntries(
  entries: readonly ProjectKbEntry[],
  options: ProjectKbRetrieveOptions,
): RetrievedExperience[] {
  const scopeSet = options.scopes?.length ? new Set(options.scopes) : null;
  const excludeTasks = new Set((options.excludeTasks ?? []).map(String));
  const excludeGroups = new Set((options.excludeSourceGroups ?? []).map(String));
  const topK = Math.max(1, Math.min(32, Math.floor(options.topK ?? 6)));

  const eligible: ProjectKbEntry[] = [];
  for (const entry of entries) {
    if (scopeSet) {
      if (!scopeSet.has(entry.scope)) continue;
    } else {
      // Without an explicit scope allowlist, strictly enforce mounted domain/package/repo context
      // so irrelevant package or domain lessons can never leak into ranking or IDF statistics.
      if (!entryMatchesMountedContext(entry, { domain: options.domain, packages: options.activePackages })) continue;
      if (options.repoSha && entry.scope.startsWith('repo:') && entry.scope !== `repo:${options.repoSha}`) continue;
    }
    if (excludeTasks.size && entry.taskIds.some((id) => excludeTasks.has(id))) continue;
    if (excludeGroups.size && entry.sourceGroups.some((g) => excludeGroups.has(g))) continue;
    eligible.push(entry);
  }

  const idf = eligible.length > 1 ? buildIdfMap(eligible) : undefined;
  const queryFeatures = computeSemanticFeatures(options.query, idf);
  const queryEmbedding = normalizeEmbedding(options.queryEmbedding);
  const scored: RetrievedExperience[] = [];
  for (const entry of eligible) {
    const idfSim = lexicalSimilarity(options.query, entry.text, idf);
    const entryFeatures = computeSemanticFeatures(entry.text, idf);
    const sparseSim = sparseSemanticSimilarity(queryFeatures, entryFeatures);
    const denseSim =
      queryEmbedding && entry.embedding && queryEmbedding.length === entry.embedding.length
        ? cosineSimilarityPositive(queryEmbedding, entry.embedding)
        : null;
    const semanticSim = denseSim !== null ? denseSim : sparseSim;
    const blendedSim = HYBRID_IDF_WEIGHT * idfSim + HYBRID_SEMANTIC_WEIGHT * semanticSim;
    const sim = Math.min(1, Math.max(idfSim, blendedSim));
    const minSim =
      typeof options.minSimilarity === 'number' && Number.isFinite(options.minSimilarity)
        ? Math.max(0, options.minSimilarity)
        : isBroadScope(entry.scope)
          ? DEFAULT_BROAD_SCOPE_MIN_SIMILARITY
          : 0;
    if (sim < minSim) continue;
    const scopeBoost =
      entry.scope.startsWith('fn:') ? 1.15
        : entry.scope.startsWith('repo:') ? 1.1
          : entry.scope.startsWith('pkg:') ? 1.08
            : entry.scope.startsWith('domain:') ? 1.04
              : 1.0;
    const liftBoost = entry.uses > 0 ? Math.max(0.5, 1 + entry.observedLift * 0.25) : 1.0;
    const weight = Math.max(0.05, entry.weight * scopeBoost * liftBoost);
    scored.push({
      recordId: entry.recordId,
      scope: entry.scope,
      kind: entry.kind,
      text: entry.text,
      taskIds: [...entry.taskIds],
      similarity: Math.round(sim * 10_000) / 10_000,
      weight: Math.round(weight * 10_000) / 10_000,
    });
  }

  scored.sort((a, b) => (b.similarity * b.weight) - (a.similarity * a.weight) || a.recordId.localeCompare(b.recordId));
  return scored.slice(0, topK);
}

/** Match whether a `domain:<d>` or `pkg:<p>` entry applies to the currently mounted domain & packages. */
export function entryMatchesMountedContext(
  entry: Pick<ProjectKbEntry, 'scope'>,
  mounted: { domain?: string; packages?: readonly string[] },
): boolean {
  if (entry.scope.startsWith('domain:')) {
    if (!mounted.domain) return false;
    return entry.scope.slice('domain:'.length).trim() === mounted.domain.trim();
  }
  if (entry.scope.startsWith('pkg:')) {
    if (!mounted.packages?.length) return false;
    const pkg = entry.scope.slice('pkg:'.length).trim();
    return mounted.packages.includes(pkg);
  }
  return true;
}

/** Match whether a `fn:<target>` entry applies to a call site's identifiers. */
export function entryMatchesSite(
  entry: Pick<ProjectKbEntry, 'scope'>,
  site: { siteId?: string; name?: string; source?: string },
): boolean {
  if (!entry.scope.startsWith('fn:')) return true;
  const target = entry.scope.slice(3).trim();
  if (!target) return false;
  const candidates = new Set<string>();
  const add = (value: string | undefined) => {
    if (!value) return;
    const trimmed = value.trim();
    if (!trimmed) return;
    candidates.add(trimmed);
    const noExt = trimmed.replace(/\.nl$/, '');
    candidates.add(noExt);
    const base = noExt.split('/').pop();
    if (base) candidates.add(base);
  };
  add(site.siteId);
  add(site.name);
  add(site.source);
  const normTarget = target.replace(/\.nl$/, '');
  const baseTarget = normTarget.split('/').pop() ?? normTarget;
  return candidates.has(target) || candidates.has(normTarget) || candidates.has(baseTarget);
}

export function projectKbPath(projectRoot: string): string {
  return join(resolve(projectRoot), PROJECT_KB_RELATIVE_PATH);
}

function parseServingBundle(raw: unknown): ProjectKbEntry[] | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as { schema?: unknown; entries?: unknown };
  if (obj.schema !== PROJECT_KB_BUNDLE_SCHEMA || !Array.isArray(obj.entries)) return null;
  return obj.entries.map(normalizeEntry).filter((item): item is ProjectKbEntry => item !== null);
}

/** Load parsed KB data from `<projectRoot>/.natlang/kb/store.json` (or fallback serving bundle `.natlang/kb/lessons.json`), or undefined if absent. */
export function loadProjectKb(projectRoot: string): ProjectKbFile | undefined {
  const filePath = projectKbPath(projectRoot);
  if (existsSync(filePath)) {
    const raw = JSON.parse(readFileSync(filePath, 'utf8')) as Partial<ProjectKbFile>;
    if (raw.schema !== PROJECT_KB_SCHEMA || !Array.isArray(raw.entries)) {
      throw new Error(`Invalid project KB at ${filePath}: expected schema "${PROJECT_KB_SCHEMA}" with an entries array.`);
    }
    const entries = raw.entries.map(normalizeEntry).filter((item): item is ProjectKbEntry => item !== null);
    const history: ProjectKbHistorySnapshot[] = Array.isArray(raw.history)
      ? raw.history
          .filter((h): h is ProjectKbHistorySnapshot => !!h && typeof h === 'object' && Array.isArray((h as ProjectKbHistorySnapshot).entries))
          .map((h) => ({
            savedAt: typeof h.savedAt === 'string' ? h.savedAt : new Date().toISOString(),
            reason: typeof h.reason === 'string' ? h.reason : 'snapshot',
            entries: h.entries.map(normalizeEntry).filter((item): item is ProjectKbEntry => item !== null),
          }))
      : [];
    return {
      schema: PROJECT_KB_SCHEMA,
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
      entries,
      history,
    };
  }
  const bundlePath = join(resolve(projectRoot), PROJECT_KB_BUNDLE_RELATIVE_PATH);
  if (existsSync(bundlePath)) {
    const raw = JSON.parse(readFileSync(bundlePath, 'utf8'));
    const entries = parseServingBundle(raw);
    if (entries) {
      return {
        schema: PROJECT_KB_SCHEMA,
        updatedAt: new Date().toISOString(),
        entries,
        history: [],
      };
    }
  }
  return undefined;
}

/** Parse a project KB file (or serving bundle `.natlang/kb/lessons.json`) from an in-memory map of project files. */
export function loadProjectKbFromFiles(files: Readonly<Record<string, string>>): ProjectKbFile | undefined {
  const rawText = files[PROJECT_KB_RELATIVE_PATH];
  if (typeof rawText === 'string') {
    const raw = JSON.parse(rawText) as Partial<ProjectKbFile>;
    if (raw.schema === PROJECT_KB_SCHEMA && Array.isArray(raw.entries)) {
      const entries = raw.entries.map(normalizeEntry).filter((item): item is ProjectKbEntry => item !== null);
      return {
        schema: PROJECT_KB_SCHEMA,
        updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
        entries,
        history: [],
      };
    }
  }
  const bundleText = files[PROJECT_KB_BUNDLE_RELATIVE_PATH];
  if (typeof bundleText === 'string') {
    const entries = parseServingBundle(JSON.parse(bundleText));
    if (entries) {
      return {
        schema: PROJECT_KB_SCHEMA,
        updatedAt: new Date().toISOString(),
        entries,
        history: [],
      };
    }
  }
  return undefined;
}

let atomicWriteSeq = 0;

function writeAtomicJson(filePath: string, data: unknown): void {
  mkdirSync(dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.${++atomicWriteSeq}.tmp`;
  writeFileSync(tempPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  renameSync(tempPath, filePath);
}

/** Persistent file-backed project KB with atomic saves, history rollback, and skill graduation. */
export class ProjectKbStore {
  readonly root: string;
  readonly path: string;
  private state: ProjectKbFile;

  constructor(projectRoot: string) {
    this.root = resolve(projectRoot);
    this.path = projectKbPath(this.root);
    this.state = loadProjectKb(this.root) ?? {
      schema: PROJECT_KB_SCHEMA,
      updatedAt: new Date().toISOString(),
      entries: [],
      history: [],
    };
  }

  digest(): string {
    return fingerprint(this.state.entries);
  }

  entries(): ProjectKbEntry[] {
    return cloneEntries(this.state.entries);
  }

  historyDepth(): number {
    return this.state.history.length;
  }

  list(filter: { scope?: ExperienceScope; siteId?: string } = {}): ProjectKbEntry[] {
    return this.entries().filter((entry) => {
      if (filter.scope && entry.scope !== filter.scope) return false;
      if (filter.siteId && !entryMatchesSite(entry, { siteId: filter.siteId })) return false;
      return true;
    });
  }

  retrieve(options: ProjectKbRetrieveOptions): RetrievedExperience[] {
    return retrieveFromProjectKbEntries(this.state.entries, options);
  }

  private pushHistory(reason: string): void {
    this.state.history.push({
      savedAt: new Date().toISOString(),
      reason,
      entries: cloneEntries(this.state.entries),
    });
    if (this.state.history.length > MAX_HISTORY_SNAPSHOTS) {
      this.state.history.splice(0, this.state.history.length - MAX_HISTORY_SNAPSHOTS);
    }
  }

  private save(): void {
    this.state.updatedAt = new Date().toISOString();
    writeAtomicJson(this.path, this.state);
  }

  curate(request: ProjectKbCurateRequest): ProjectKbCurateResult {
    if (!isValidScope(request.scope)) {
      throw new Error(
        `Invalid KB scope "${String(request.scope)}"; use natlang:global, domain:<name>, pkg:<name>, group:<name>, repo:<name>, or fn:<site>.`,
      );
    }
    const text = String(request.text ?? '').trim();
    if (request.action === 'SKIP') {
      return { action: 'SKIP', recordId: null, entryCount: this.state.entries.length, digest: this.digest() };
    }
    if (!text) throw new Error(`KB action ${request.action} requires non-empty lesson text.`);

    const now = new Date().toISOString();
    const kind: ProjectKbKind = request.kind ?? 'repair';
    const taskIds = [...new Set((request.taskIds ?? []).map(String).filter(Boolean))];
    const sourceGroups = [...new Set((request.sourceGroups ?? []).map(String).filter(Boolean))];
    const embedding = normalizeEmbedding(request.embedding);

    this.pushHistory(request.reason ?? `curate:${request.action}`);

    if (request.action === 'MERGE' || request.action === 'REPLACE') {
      const targetId = request.targetRecordId?.trim();
      const idx = targetId
        ? this.state.entries.findIndex((e) => e.recordId === targetId)
        : this.state.entries.findIndex((e) => e.scope === request.scope && lexicalSimilarity(e.text, text) >= 0.6);
      if (idx >= 0) {
        const prev = this.state.entries[idx]!;
        const mergedText = request.action === 'MERGE' && !prev.text.includes(text) ? `${prev.text}\n${text}` : text;
        const nextEmbedding = embedding ?? prev.embedding;
        this.state.entries[idx] = {
          ...prev,
          scope: request.scope,
          kind,
          text: mergedText,
          taskIds: [...new Set([...prev.taskIds, ...taskIds])],
          sourceGroups: [...new Set([...prev.sourceGroups, ...sourceGroups])],
          weight: request.action === 'MERGE' ? Math.min(4, prev.weight + 0.5) : prev.weight,
          updatedAt: now,
          ...(nextEmbedding ? { embedding: [...nextEmbedding] } : {}),
        };
        this.save();
        return {
          action: request.action,
          recordId: prev.recordId,
          entryCount: this.state.entries.length,
          digest: this.digest(),
        };
      }
      if (targetId) {
        this.state.history.pop();
        throw new Error(`KB record "${targetId}" not found; list records with \`natlang kb list\`.`);
      }
    }

    const normText = text.replace(/\s+/g, ' ').trim().toLowerCase();
    const recordId = `kb_${fingerprint({ scope: request.scope, kind, text: normText }).slice(0, 12)}`;
    let existingIdx = this.state.entries.findIndex(
      (e) =>
        e.recordId === recordId ||
        (e.scope === request.scope && e.text.replace(/\s+/g, ' ').trim().toLowerCase() === normText),
    );
    if (existingIdx < 0) {
      existingIdx = this.state.entries.findIndex(
        (e) => e.scope === request.scope && lexicalSimilarity(e.text, text) >= 0.82,
      );
    }
    if (existingIdx >= 0) {
      const prev = this.state.entries[existingIdx]!;
      const nextEmbedding = embedding ?? prev.embedding;
      this.state.entries[existingIdx] = {
        ...prev,
        text: text.length > prev.text.length && kind === 'repair' ? text : prev.text,
        kind: prev.kind === 'repair' || kind === 'repair' ? 'repair' : kind,
        taskIds: [...new Set([...prev.taskIds, ...taskIds])],
        sourceGroups: [...new Set([...prev.sourceGroups, ...sourceGroups])],
        updatedAt: now,
        ...(nextEmbedding ? { embedding: [...nextEmbedding] } : {}),
      };
      this.save();
      return {
        action: request.action,
        recordId: prev.recordId,
        entryCount: this.state.entries.length,
        digest: this.digest(),
      };
    } else {
      this.state.entries.push({
        recordId,
        scope: request.scope,
        kind,
        text,
        taskIds,
        sourceGroups,
        weight: 1,
        uses: 0,
        observedLift: 0,
        createdAt: now,
        updatedAt: now,
        ...(embedding ? { embedding } : {}),
      });
    }
    this.save();
    return {
      action: request.action,
      recordId,
      entryCount: this.state.entries.length,
      digest: this.digest(),
    };
  }

  remove(recordId: string): { removed: boolean; entryCount: number; digest: string } {
    const idx = this.state.entries.findIndex((e) => e.recordId === recordId);
    if (idx < 0) return { removed: false, entryCount: this.state.entries.length, digest: this.digest() };
    this.pushHistory(`remove:${recordId}`);
    this.state.entries.splice(idx, 1);
    this.save();
    return { removed: true, entryCount: this.state.entries.length, digest: this.digest() };
  }

  recordOutcome(recordId: string, lift: number): boolean {
    return this.recordOutcomesBatch([{ recordId, lift }]) > 0;
  }

  /** Atomically record usage & running-average observedLift for one or more KB records in a single save. */
  recordOutcomesBatch(updates: ReadonlyArray<{ recordId: string; lift: number }>): number {
    if (!updates.length) return 0;
    let updated = 0;
    const now = new Date().toISOString();
    for (const item of updates) {
      if (!Number.isFinite(item.lift)) continue;
      const entry = this.state.entries.find((e) => e.recordId === item.recordId);
      if (!entry) continue;
      const prevUses = entry.uses;
      entry.uses = prevUses + 1;
      entry.observedLift = (entry.observedLift * prevUses + item.lift) / entry.uses;
      entry.updatedAt = now;
      updated += 1;
    }
    if (updated > 0) this.save();
    return updated;
  }

  /**
   * Merge entries from one or more external ProjectKb stores into this store atomically.
   * Deduplicates by `recordId` or normalized `(scope, text)`, unions `taskIds`/`sourceGroups`,
   * preserves held-out exclusion hygiene, and records a single rollback snapshot.
   */
  mergeFrom(entries: readonly ProjectKbEntry[], options: ProjectKbMergeOptions = {}): ProjectKbMergeResult {
    const excludedTasks = new Set((options.excludeTasks ?? []).map(String).filter(Boolean));
    const excludedGroups = new Set((options.excludeSourceGroups ?? []).map(String).filter(Boolean));
    const normKey = (scope: string, text: string): string =>
      `${scope}\u0000${String(text || '').replace(/\s+/g, ' ').trim().toLowerCase()}`;

    const byId = new Map<string, number>();
    const byNorm = new Map<string, number>();
    this.state.entries.forEach((e, i) => {
      byId.set(e.recordId, i);
      byNorm.set(normKey(e.scope, e.text), i);
    });

    let added = 0;
    let updated = 0;
    let skippedExcluded = 0;
    let snapshotTaken = false;
    const ensureSnapshot = (): void => {
      if (!snapshotTaken) {
        this.pushHistory(options.reason ?? 'mergeFrom');
        snapshotTaken = true;
      }
    };

    for (const raw of entries) {
      if (!raw || !isValidScope(raw.scope)) continue;
      const text = String(raw.text ?? '').trim();
      if (!text) continue;
      const taskIds = [...new Set((raw.taskIds ?? []).map(String).filter(Boolean))];
      const sourceGroups = [...new Set((raw.sourceGroups ?? []).map(String).filter(Boolean))];
      if (
        taskIds.some((id) => excludedTasks.has(id)) ||
        sourceGroups.some((grp) => excludedGroups.has(grp))
      ) {
        skippedExcluded += 1;
        continue;
      }

      const rawKind: ProjectKbKind =
        raw.kind === 'success' || raw.kind === 'repair' || raw.kind === 'doc' || raw.kind === 'guidance'
          ? raw.kind
          : 'repair';
      const rawWeight = typeof raw.weight === 'number' && Number.isFinite(raw.weight) && raw.weight > 0 ? raw.weight : 1;
      const rawUses = typeof raw.uses === 'number' && Number.isFinite(raw.uses) && raw.uses >= 0 ? Math.floor(raw.uses) : 0;
      const rawLift = typeof raw.observedLift === 'number' && Number.isFinite(raw.observedLift) ? raw.observedLift : 0;
      const rawEmbedding = normalizeEmbedding(raw.embedding);

      const key = normKey(raw.scope, text);
      const idIdx = raw.recordId ? byId.get(raw.recordId) : undefined;
      const matchedIdIdx = idIdx !== undefined && this.state.entries[idIdx]?.scope === raw.scope ? idIdx : undefined;
      let existingIdx = matchedIdIdx ?? byNorm.get(key);
      if (existingIdx === undefined) {
        const nearIdx = this.state.entries.findIndex(
          (e) => e.scope === raw.scope && lexicalSimilarity(e.text, text) >= 0.82,
        );
        if (nearIdx >= 0) existingIdx = nearIdx;
      }
      if (existingIdx !== undefined) {
        const prev = this.state.entries[existingIdx]!;
        const mergedTasks = [...new Set([...prev.taskIds, ...taskIds])];
        const mergedGroups = [...new Set([...prev.sourceGroups, ...sourceGroups])];
        const nextWeight = Math.max(prev.weight, rawWeight);
        const nextUses = Math.max(prev.uses, rawUses);
        const rawNewer = (raw.updatedAt ?? '') > (prev.updatedAt ?? '');
        const nextLift = rawUses > prev.uses || (rawUses === prev.uses && rawNewer)
          ? rawLift
          : prev.observedLift;
        const nextText = text.length > prev.text.length && rawNewer ? text : prev.text;
        const nextEmbedding = (rawEmbedding && (!prev.embedding || rawNewer)) ? rawEmbedding : prev.embedding;
        const changed =
          mergedTasks.length !== prev.taskIds.length ||
          mergedGroups.length !== prev.sourceGroups.length ||
          nextWeight !== prev.weight ||
          nextUses !== prev.uses ||
          nextLift !== prev.observedLift ||
          nextText !== prev.text ||
          (!!rawEmbedding && !prev.embedding);
        if (changed) {
          ensureSnapshot();
          this.state.entries[existingIdx] = {
            ...prev,
            text: nextText,
            taskIds: mergedTasks,
            sourceGroups: mergedGroups,
            weight: nextWeight,
            uses: nextUses,
            observedLift: nextLift,
            updatedAt: rawNewer ? raw.updatedAt : prev.updatedAt,
            ...(nextEmbedding ? { embedding: [...nextEmbedding] } : {}),
          };
          byNorm.set(normKey(prev.scope, nextText), existingIdx);
          updated += 1;
        }
        continue;
      }

      ensureSnapshot();
      const now = new Date().toISOString();
      const idx = this.state.entries.length;
      const candidateId = raw.recordId && !byId.has(raw.recordId)
        ? raw.recordId
        : `kb_${fingerprint({ scope: raw.scope, kind: rawKind, text, idx }).slice(0, 12)}`;
      const entry: ProjectKbEntry = {
        recordId: candidateId,
        scope: raw.scope,
        kind: rawKind,
        text,
        taskIds,
        sourceGroups,
        weight: rawWeight,
        uses: rawUses,
        observedLift: rawLift,
        createdAt: raw.createdAt || now,
        updatedAt: raw.updatedAt || now,
        ...(rawEmbedding ? { embedding: rawEmbedding } : {}),
      };
      this.state.entries.push(entry);
      byId.set(entry.recordId, idx);
      byNorm.set(key, idx);
      added += 1;
    }

    if (added > 0 || updated > 0) this.save();
    return {
      added,
      updated,
      skippedExcluded,
      entryCount: this.state.entries.length,
      digest: this.digest(),
    };
  }

  /**
   * Compact the store in place: deduplicate exact & near-duplicate entries (unioning `taskIds`,
   * `sourceGroups`, and usage/lift stats), optionally drop raw task-diary noise and proven
   * negative-lift entries, re-home phantom `pkg:*` scopes, and bound rollback history.
   */
  compact(
    options: {
      dropTaskDiaries?: boolean;
      pruneNegativeLift?: boolean;
      minUsesToPrune?: number;
      maxLiftToPrune?: number;
      validPackages?: readonly string[];
      domainFallbackScope?: ExperienceScope;
      similarityThreshold?: number;
      reason?: string;
    } = {},
  ): {
    beforeCount: number;
    afterCount: number;
    deduped: number;
    droppedDiaries: number;
    prunedNegative: number;
    rehomedPhantomScopes: number;
    trimmedHistory: number;
    digest: string;
  } {
    const beforeCount = this.state.entries.length;
    const simThreshold = options.similarityThreshold ?? 0.82;
    const minUses = options.minUsesToPrune ?? 2;
    const maxLift = options.maxLiftToPrune ?? -0.05;
    const validPkgSet = options.validPackages ? new Set(options.validPackages) : null;
    const fallbackScope = options.domainFallbackScope;

    let deduped = 0;
    let droppedDiaries = 0;
    let prunedNegative = 0;
    let rehomedPhantomScopes = 0;
    const kept: ProjectKbEntry[] = [];
    const byNorm = new Map<string, number>();
    const normKey = (scope: string, text: string): string =>
      `${scope}\u0000${String(text || '').replace(/\s+/g, ' ').trim().toLowerCase()}`;

    for (const raw of this.state.entries) {
      if (options.dropTaskDiaries && isTaskDiaryNoise(raw.text)) {
        droppedDiaries += 1;
        continue;
      }
      if (options.pruneNegativeLift && raw.uses >= minUses && raw.observedLift <= maxLift) {
        prunedNegative += 1;
        continue;
      }
      let scope = raw.scope;
      if (validPkgSet && fallbackScope && scope.startsWith('pkg:')) {
        const pkgId = scope.slice('pkg:'.length);
        if (!validPkgSet.has(pkgId)) {
          scope = fallbackScope;
          rehomedPhantomScopes += 1;
        }
      }
      const entry: ProjectKbEntry = { ...raw, scope };
      const key = normKey(entry.scope, entry.text);
      let idx = byNorm.get(key);
      if (idx === undefined) {
        const nearIdx = kept.findIndex(
          (k) => k.scope === entry.scope && lexicalSimilarity(k.text, entry.text) >= simThreshold,
        );
        if (nearIdx >= 0) idx = nearIdx;
      }
      if (idx !== undefined) {
        const prev = kept[idx]!;
        const totalUses = prev.uses + entry.uses;
        const mergedLift =
          totalUses > 0
            ? (prev.observedLift * prev.uses + entry.observedLift * entry.uses) / totalUses
            : Math.max(prev.observedLift, entry.observedLift);
        const preferEntryText =
          (entry.kind === 'repair' && prev.kind !== 'repair') ||
          (entry.kind === prev.kind && entry.text.length > prev.text.length);
        kept[idx] = {
          ...prev,
          kind: prev.kind === 'repair' || entry.kind === 'repair' ? 'repair' : prev.kind,
          text: preferEntryText ? entry.text : prev.text,
          taskIds: [...new Set([...prev.taskIds, ...entry.taskIds])],
          sourceGroups: [...new Set([...prev.sourceGroups, ...entry.sourceGroups])],
          weight: Math.max(prev.weight, entry.weight),
          uses: totalUses,
          observedLift: mergedLift,
          updatedAt: entry.updatedAt > prev.updatedAt ? entry.updatedAt : prev.updatedAt,
        };
        byNorm.set(normKey(kept[idx]!.scope, kept[idx]!.text), idx);
        deduped += 1;
      } else {
        byNorm.set(key, kept.length);
        kept.push(entry);
      }
    }

    const histBefore = this.state.history.length;
    if (this.state.history.length > MAX_HISTORY_SNAPSHOTS) {
      this.state.history.splice(0, this.state.history.length - MAX_HISTORY_SNAPSHOTS);
    }
    const trimmedHistory = histBefore - this.state.history.length;
    const changed =
      kept.length !== beforeCount ||
      deduped > 0 ||
      droppedDiaries > 0 ||
      prunedNegative > 0 ||
      rehomedPhantomScopes > 0 ||
      trimmedHistory > 0;
    if (changed) {
      this.state.entries = kept;
      if (this.state.history.length > MAX_HISTORY_SNAPSHOTS) {
        this.state.history.splice(0, this.state.history.length - MAX_HISTORY_SNAPSHOTS);
      }
      this.save();
    }
    return {
      beforeCount,
      afterCount: this.state.entries.length,
      deduped,
      droppedDiaries,
      prunedNegative,
      rehomedPhantomScopes,
      trimmedHistory,
      digest: this.digest(),
    };
  }

  rollback(): { rolledBack: boolean; reason?: string; entryCount: number; digest: string } {
    const prev = this.state.history.pop();
    if (!prev) return { rolledBack: false, entryCount: this.state.entries.length, digest: this.digest() };
    this.state.entries = cloneEntries(prev.entries);
    this.save();
    return {
      rolledBack: true,
      reason: prev.reason,
      entryCount: this.state.entries.length,
      digest: this.digest(),
    };
  }

  /**
   * Graduate a proven KB lesson into a readable function-local Markdown skill
   * (`<fn>/skills/<skillName>/SKILL.md`), which the runtime auto-loads beside the `.nl` function.
   */
  graduateToSkill(recordId: string, options: GraduateSkillOptions): GraduateSkillResult {
    const entry = this.state.entries.find((e) => e.recordId === recordId);
    if (!entry) throw new Error(`KB record "${recordId}" not found; list records with \`natlang kb list\`.`);
    if (!/^[a-z0-9][a-z0-9-]*$/.test(options.skillName)) {
      throw new Error(`Skill name "${options.skillName}" must use lowercase letters, digits, and hyphens (e.g., refund-edge-cases).`);
    }
    const fnRel = options.functionFile.replace(/^\/+/, '');
    if (!fnRel.endsWith('.nl')) {
      throw new Error(`functionFile "${options.functionFile}" must point to a named .nl function (e.g., route.nl).`);
    }
    const fnAbs = resolve(this.root, fnRel);
    if (!fnAbs.startsWith(`${this.root}/`) && fnAbs !== this.root) {
      throw new Error(`functionFile "${options.functionFile}" must stay inside the project root.`);
    }
    const fnFolder = join(dirname(fnAbs), basename(fnAbs, '.nl'));
    const skillDir = join(fnFolder, 'skills', options.skillName);
    const skillPath = join(skillDir, 'SKILL.md');
    const firstSentence = entry.text.split(/[\n.!?]/).map((s) => s.trim()).find(Boolean) ?? 'Domain procedure graduated from experience KB';
    const description = (options.description?.trim() || firstSentence).slice(0, 160).replace(/"/g, '\\"');
    const body = [
      '---',
      `name: ${options.skillName}`,
      `description: "${description}"`,
      '---',
      '',
      `# ${options.skillName}`,
      '',
      entry.text.trim(),
      '',
    ].join('\n');
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(skillPath, body, 'utf8');
    let removedFromKb = false;
    if (options.removeFromKb !== false) {
      removedFromKb = this.remove(recordId).removed;
    }
    return { recordId, skillPath, removedFromKb };
  }
}

export function openProjectKb(projectRoot: string): ProjectKbStore {
  return new ProjectKbStore(projectRoot);
}
