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
import {
  formatStageADemonstrationsWithApplied,
  isExperienceScope,
  type ExperienceScope,
  type RetrievedExperience,
} from './experience-kb.js';
import { isNeuraleseRef, neuraleseRef, neuraleseRefSentinel, type NeuraleseRef } from '../native/neuralese.js';
import { pluggable, suppliedNl, type PluggableSetting } from '../runtime/pluggable.js';
import {
  mergeArenaLattices,
  resolveActiveLatticeKbClient,
  type ArenaLatticeMergeReport,
  type LatticeKbConfig,
  type LatticeKbTelemetry,
  type LatticeKbWriteResult,
} from './lattice-sidecar-client.js';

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
  /** Optional caller-supplied or service-computed dense neural embedding vector. */
  embedding?: number[];
  /** Identifier of the neural embedding model that produced `embedding`. */
  embeddingModel?: string;
  /** Content digest of `text` when `embedding` was computed, so text edits invalidate stale vectors. */
  embeddingTextSha256?: string;
};

/** Configuration for real neural embeddings via any OpenAI-compatible `/v1/embeddings` service. */
export type ProjectKbEmbeddingConfig = {
  /** Base URL (e.g. `http://127.0.0.1:8080/v1`) or full `/v1/embeddings` URL. */
  endpoint: string;
  /** Embedding model identifier forwarded in the request body. */
  model?: string;
  /** Optional Bearer API key. */
  apiKey?: string;
  /** Optional extra HTTP headers. */
  headers?: Readonly<Record<string, string>>;
  /** Request timeout in milliseconds (default 15_000). */
  timeoutMs?: number;
  /** Maximum texts per batched `/v1/embeddings` call (default 32). */
  batchSize?: number;
  /** Optional custom fetch implementation (for tests or custom transports). */
  fetchImpl?: typeof fetch;
};

/** Result of async retrieval with explicit provenance on whether lattice, neural embeddings, or fallback ran. */
export type ProjectKbRetrieveAsyncResult = {
  hits: RetrievedExperience[];
  retrievalMode: 'lattice' | 'neural' | 'hybrid-fallback';
  embeddingModel?: string;
  embeddedEntries: number;
  latticeTelemetry?: LatticeKbTelemetry;
  fallbackReason?: string;
};

/** Minimal Neuralese capability surface required to prime retrieved KB lessons into latent state. */
export type ProjectKbNeuraleseBackend = {
  readonly store?: {
    hasNativeState?(id: string): Promise<boolean>;
  };
  readonly port?: {
    write(
      value: unknown,
      options: { type: string; context?: Record<string, unknown>; producer?: { kind: 'write' | 'capture' } },
    ): Promise<NeuraleseRef | { readonly id: string }>;
  };
  readonly prime?: (
    call: { messages: unknown[]; tools: unknown[] },
    placeholder: string,
    text: string,
    type: string,
  ) => Promise<{ id: string }>;
  readonly callContext?: { messages: unknown[]; tools: unknown[] };
};

export type ProjectKbInjectedLessons =
  | {
      mode: 'neuralese';
      ref: NeuraleseRef;
      sentinel: string;
      text: string;
      applied: RetrievedExperience[];
    }
  | {
      mode: 'text';
      text: string;
      applied: RetrievedExperience[];
    };

export type ProjectKbCurationCandidate = {
  scope: ExperienceScope;
  kind?: ProjectKbKind;
  text: string;
  targetRecordId?: string;
  taskIds?: readonly string[];
  sourceGroups?: readonly string[];
  reason?: string;
  excludeTasks?: readonly string[];
  excludeSourceGroups?: readonly string[];
};

export type ProjectKbCurationContext = {
  candidate: ProjectKbCurationCandidate;
  existingMatches: readonly ProjectKbEntry[];
};

export type ProjectKbCurationDecision = {
  action: 'SKIP' | 'ADD_NEW' | 'MERGE' | 'REPLACE';
  scope?: ExperienceScope;
  kind?: ProjectKbKind;
  text?: string;
  targetRecordId?: string;
  reason?: string;
};

export type ProjectKbCurationPolicy = (
  context: ProjectKbCurationContext,
) => Promise<ProjectKbCurationDecision>;

export type ProjectKbStoreOptions = {
  /** Default OpenAI-compatible neural embedding service config (falls back to env when omitted). */
  embedding?: ProjectKbEmbeddingConfig;
  /** Optional Differentiable Lattice Memory KB sidecar config (falls back to `NATLANG_LATTICE_KB_URL` / localhost probe). */
  lattice?: LatticeKbConfig;
  /** Optional default pluggable curation policy hook (crisp or natural-language Librarian). */
  curationPolicy?: ProjectKbCurationPolicy;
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
  /** Optional neural embedding endpoint override for `retrieveAsync` / `retrieveNeural`. */
  embedding?: ProjectKbEmbeddingConfig;
  /** Optional Differentiable Lattice Memory KB sidecar config override. */
  lattice?: LatticeKbConfig;
  /** Optional domain/project root path used as namespace when querying the Lattice KB sidecar. */
  projectRoot?: string;
  /** Optional explicit namespace override for the Lattice KB sidecar. */
  namespace?: string;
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
  embeddingModel?: string;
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
const NEURAL_DENSE_WEIGHT = 0.72;
const NEURAL_IDF_WEIGHT = 0.28;
const DEFAULT_EMBEDDING_MODEL = 'text-embedding-3-small';
const DEFAULT_EMBEDDING_TIMEOUT_MS = 15_000;
const DEFAULT_EMBEDDING_BATCH_SIZE = 32;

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

function l2NormalizeVector(vec: readonly number[]): number[] {
  let normSq = 0;
  for (let i = 0; i < vec.length; i++) {
    const v = vec[i]!;
    normSq += v * v;
  }
  if (normSq <= 0 || !Number.isFinite(normSq)) return [...vec];
  const inv = 1 / Math.sqrt(normSq);
  return vec.map((v) => v * inv);
}

function embeddingTextDigest(text: string): string {
  return fingerprint(String(text ?? '').trim(), 'natlang.kb-embed-text/1');
}

function resolveEmbeddingsUrl(endpoint: string): string {
  const trimmed = endpoint.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/\/embeddings$/i.test(trimmed)) return trimmed;
  if (/\/v1$/i.test(trimmed)) return `${trimmed}/embeddings`;
  return `${trimmed}/v1/embeddings`;
}

/**
 * Resolve OpenAI-compatible neural embedding endpoint configuration from explicit options or
 * standard environment variables (`NATLANG_EMBEDDING_URL`, `NATLANG_KB_EMBEDDING_URL`,
 * `OPENAI_EMBEDDING_URL`, or `OPENAI_BASE_URL` when paired with `NATLANG_EMBEDDING_MODEL`).
 */
export function resolveProjectKbEmbeddingConfig(
  explicit?: ProjectKbEmbeddingConfig,
  env: Readonly<Record<string, string | undefined>> = process.env,
): ProjectKbEmbeddingConfig | undefined {
  if (explicit?.endpoint?.trim()) {
    return {
      ...explicit,
      endpoint: explicit.endpoint.trim(),
      model: explicit.model?.trim() || env.NATLANG_EMBEDDING_MODEL?.trim() || DEFAULT_EMBEDDING_MODEL,
      apiKey: explicit.apiKey ?? env.NATLANG_EMBEDDING_API_KEY ?? env.OPENAI_API_KEY,
    };
  }
  const envEndpoint =
    env.NATLANG_EMBEDDING_URL?.trim() ||
    env.NATLANG_KB_EMBEDDING_URL?.trim() ||
    env.OPENAI_EMBEDDING_URL?.trim() ||
    (env.NATLANG_EMBEDDING_MODEL?.trim() ? env.OPENAI_BASE_URL?.trim() : undefined);
  if (!envEndpoint) return undefined;
  return {
    endpoint: envEndpoint,
    model: env.NATLANG_EMBEDDING_MODEL?.trim() || env.NATLANG_KB_EMBEDDING_MODEL?.trim() || DEFAULT_EMBEDDING_MODEL,
    apiKey: env.NATLANG_EMBEDDING_API_KEY ?? env.OPENAI_API_KEY,
    ...(explicit?.headers ? { headers: explicit.headers } : {}),
    ...(explicit?.timeoutMs !== undefined ? { timeoutMs: explicit.timeoutMs } : {}),
    ...(explicit?.batchSize !== undefined ? { batchSize: explicit.batchSize } : {}),
    ...(explicit?.fetchImpl ? { fetchImpl: explicit.fetchImpl } : {}),
  };
}

/**
 * Compute L2-normalized dense neural embeddings for one or more texts via an OpenAI-compatible
 * `/v1/embeddings` endpoint (local llama-server / vLLM / SGLang / Ollama / hosted provider).
 */
export async function embedTextsWithEndpoint(
  texts: readonly string[],
  config: ProjectKbEmbeddingConfig,
): Promise<{ vectors: number[][]; model: string }> {
  if (!texts.length) return { vectors: [], model: config.model?.trim() || DEFAULT_EMBEDDING_MODEL };
  const url = resolveEmbeddingsUrl(config.endpoint);
  if (!url) throw new Error('ProjectKb embedding endpoint URL is empty.');
  const model = config.model?.trim() || DEFAULT_EMBEDDING_MODEL;
  const fetchFn = config.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new Error('fetch is unavailable in this runtime for neural KB embeddings.');
  }
  const batchSize = Math.max(1, Math.min(256, Math.floor(config.batchSize ?? DEFAULT_EMBEDDING_BATCH_SIZE)));
  const timeoutMs = Math.max(500, Math.floor(config.timeoutMs ?? DEFAULT_EMBEDDING_TIMEOUT_MS));
  const out: number[][] = [];
  let resolvedModel = model;

  for (let start = 0; start < texts.length; start += batchSize) {
    const chunk = texts.slice(start, start + batchSize).map((t) => String(t ?? '').trim() || ' ');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error(`embedding request timed out after ${timeoutMs}ms`)), timeoutMs);
    try {
      const headers: Record<string, string> = {
        'content-type': 'application/json',
        ...(config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {}),
        ...(config.headers ?? {}),
      };
      const resp = await fetchFn(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ model, input: chunk }),
        signal: controller.signal,
      });
      if (!resp.ok) {
        const body = await resp.text().catch(() => '');
        throw new Error(`Embedding endpoint ${url} returned HTTP ${resp.status}: ${body.slice(0, 240)}`);
      }
      const parsed = (await resp.json()) as {
        model?: unknown;
        data?: Array<{ index?: unknown; embedding?: unknown }>;
      };
      if (typeof parsed.model === 'string' && parsed.model.trim()) {
        resolvedModel = parsed.model.trim();
      }
      if (!Array.isArray(parsed.data) || parsed.data.length !== chunk.length) {
        throw new Error(`Embedding endpoint ${url} returned ${Array.isArray(parsed.data) ? parsed.data.length : 0} vectors for ${chunk.length} inputs.`);
      }
      const sorted = [...parsed.data].sort((a, b) => Number(a.index ?? 0) - Number(b.index ?? 0));
      for (const item of sorted) {
        const vec = normalizeEmbedding(item.embedding);
        if (!vec) throw new Error(`Embedding endpoint ${url} returned a non-finite or empty embedding vector.`);
        out.push(l2NormalizeVector(vec));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  return { vectors: out, model: resolvedModel };
}

/**
 * Prime retrieved verified KB lessons into a Neuralese latent state when the active backend
 * supports Neuralese (`port.write` and/or in-context `prime`), falling back cleanly to formatted
 * Stage-A text on text-only backends.
 */
export async function primeRetrievedLessonsAsNeuralese(
  items: readonly RetrievedExperience[],
  options: {
    backend?: ProjectKbNeuraleseBackend;
    maxChars?: number;
    cache?: Map<string, NeuraleseRef>;
    type?: string;
  } = {},
): Promise<ProjectKbInjectedLessons> {
  const maxChars = options.maxChars ?? 2400;
  const formatted = formatStageADemonstrationsWithApplied(items, maxChars);
  if (!formatted.text || !formatted.applied.length) {
    return { mode: 'text', text: formatted.text, applied: formatted.applied };
  }
  const backend = options.backend;
  if (!backend || (!backend.port && !backend.prime)) {
    return { mode: 'text', text: formatted.text, applied: formatted.applied };
  }
  const type = options.type ?? 'Neuralese<string>';
  const cacheKey = fingerprint(
    { type, text: formatted.text, ids: formatted.applied.map((a) => a.recordId) },
    'natlang.kb-neuralese-prime/1',
  );
  let ref = options.cache?.get(cacheKey);
  if (ref && backend.store?.hasNativeState) {
    const alive = await backend.store.hasNativeState(ref.$neuralese.id).catch(() => false);
    if (!alive) {
      options.cache?.delete(cacheKey);
      ref = undefined;
    }
  }
  if (!ref) {
    try {
      if (backend.port) {
        const written = await backend.port.write(formatted.text, {
          type,
          ...(backend.callContext ? { context: backend.callContext } : {}),
          producer: { kind: 'write' },
        });
        const writtenRef = isNeuraleseRef(written) ? written : neuraleseRef(type, written.id);
        if (backend.prime && backend.callContext) {
          const primed = await backend.prime(backend.callContext, writtenRef.$neuralese.id, formatted.text, type);
          ref = neuraleseRef(type, primed.id);
        } else {
          ref = writtenRef;
        }
      } else if (backend.prime && backend.callContext) {
        const primed = await backend.prime(backend.callContext, '', formatted.text, type);
        ref = neuraleseRef(type, primed.id);
      }
      if (ref) options.cache?.set(cacheKey, ref);
    } catch {
      return { mode: 'text', text: formatted.text, applied: formatted.applied };
    }
  }
  if (!ref) {
    return { mode: 'text', text: formatted.text, applied: formatted.applied };
  }
  const stateId = ref.$neuralese.id;
  const applied = formatted.applied.map((entry) => ({
    ...entry,
    compactedStateId: stateId,
  }));
  return {
    mode: 'neuralese',
    ref,
    sentinel: neuraleseRefSentinel(ref),
    text: formatted.text,
    applied,
  };
}

/** Deterministic crisp curation policy: enforces held-out hygiene, noise filtering, and near-duplicate merging. */
export function curateProjectKbCrisp(context: ProjectKbCurationContext): ProjectKbCurationDecision {
  const { candidate, existingMatches } = context;
  const text = String(candidate.text ?? '').trim();
  const hygiene = checkKbLessonHygiene(text);
  if (!hygiene.ok) {
    return { action: 'SKIP', reason: hygiene.reason };
  }
  const excludedTasks = new Set((candidate.excludeTasks ?? []).map(String).filter(Boolean));
  const excludedGroups = new Set((candidate.excludeSourceGroups ?? []).map(String).filter(Boolean));
  if (
    (candidate.taskIds ?? []).some((id) => excludedTasks.has(String(id))) ||
    (candidate.sourceGroups ?? []).some((grp) => excludedGroups.has(String(grp)))
  ) {
    return { action: 'SKIP', reason: 'held-out excluded task or source group' };
  }
  if (candidate.targetRecordId?.trim()) {
    return {
      action: 'REPLACE',
      scope: candidate.scope,
      kind: candidate.kind ?? 'repair',
      text,
      targetRecordId: candidate.targetRecordId.trim(),
      reason: candidate.reason ?? 'explicit target replacement',
    };
  }
  let bestMatch: ProjectKbEntry | null = null;
  let bestSim = 0;
  for (const existing of existingMatches) {
    if (existing.scope !== candidate.scope) continue;
    const sim = lexicalSimilarity(existing.text, text);
    if (sim > bestSim) {
      bestSim = sim;
      bestMatch = existing;
    }
  }
  if (bestMatch && bestSim >= 0.78) {
    return {
      action: 'MERGE',
      scope: candidate.scope,
      kind: candidate.kind ?? bestMatch.kind,
      text,
      targetRecordId: bestMatch.recordId,
      reason: candidate.reason ?? `merged near-duplicate (sim=${bestSim.toFixed(2)})`,
    };
  }
  return {
    action: 'ADD_NEW',
    scope: candidate.scope,
    kind: candidate.kind ?? 'repair',
    text,
    reason: candidate.reason ?? 'novel verified lesson',
  };
}

/**
 * Pluggable Layer-1 KB curation policy hook (`runtime/pluggable.ts`): supports crisp default
 * curation and natural-language Librarian curation (`mode: 'nl' | 'shadow'`).
 */
export function createProjectKbCurationPolicy(
  options: {
    mode?: PluggableSetting;
    nl?: (context: ProjectKbCurationContext) => Promise<ProjectKbCurationDecision> | ProjectKbCurationDecision;
  } = {},
): ProjectKbCurationPolicy {
  return pluggable(
    {
      crisp: curateProjectKbCrisp,
      nl: suppliedNl(options.nl, options.mode, 'crisp', 'kb:curateProjectKb'),
    },
    options.mode,
    {
      default: 'crisp',
      name: 'kb:curateProjectKb',
    },
  );
}

const TASK_DIARY_NOISE_RE = /^#?\s*task\s*:.*(?:working commands|summary)\s*:/i;
const BENCHMARK_TASK_HEADER_RE =
  /\b(?:AllenAI\s+Dolci-Instruct-RL\s+coding\s+task|BigCodeBench\s+Python\s+Engineering|se_dolci_code_[0-9a-f]+|BigCodeBench\/\d+|SQLite\s+analytics\s+task\s+on|BIRD-SQL\s+analytics\s+task|Multi-document\s+evidence\s+synthesis\s+task|Multi-constraint\s+compliance\s+task|ContractNLI\s+(?:NDA|legal|entailment)\s+(?:task|clause\s+audit)|\bdoc_id\s*=\s*\d+|northstar_cloud|strict_multidoc_fanin_[a-z0-9_]+|amazon-google|(?:da|le|ko|cf|se)_[a-z0-9]+_(?:train|dev|test|val)_[0-9a-f]+|da_(?:bird|dolci)_[a-z0-9_]+|le_(?:evid|cnli|sf|nda)_[a-z0-9_]+|ko_(?:invoice|triage|policy|catalog|research|ifmulti|multidoc|syn_lc)(?:_[a-z0-9_]+)?|cf_(?:em|oolong)_[a-z0-9_]+|support_tickets|service_telemetry|deployment_audit|transaction_ledger|cross_file_callers)\b|Long-context\s+structured\s+aggregation\s*\(|Deep-research\s+multi-document\s+task\s*\(|Hard-negative\s+entity\s+matching\s+task\s*\(/i;
const TASK_SOLUTION_DIARY_RE =
  /\bRead\s+[`'"]?\/app\/prompt\b|\bRead\s+[`'"](?:BRIEF|question|INSTRUCTIONS)(?:[`'"]|\s*(?:—|--|\u2014))|\bInspect\s+[`'"]pairs\b|\b(?:Filtered|Parsed|Computed)\s+all\s+\d+\s+records\s+in\b|\bImplemented\s+[A-Za-z_]\w*(?:\s*\([^)]*\))?\s+in\s+[`'"]?\/app\/solution\.\w+|\bWrote\s+(?:verified\s+read-only\s+query\.sql\s+for|verdicts\.json\s+with|decision\.json\s+for|matches\.json\s+with|predictions\.json\s+with\s+\d+|audit\.json\s+(?:for|with))\b|\bCompleted\s+the\s+NDA\s+clause\s+audit\b|\bspan\s+\d+\s+['"]|\bexecutor\s+error:\s*evolveDomainExecutor:|\bquiesced:\s*model_incomplete:|\brepeated_failed_action\s*\(/i;

export function isTaskDiaryNoise(text: string): boolean {
  const t = String(text ?? '').trim();
  if (!t) return true;
  if (TASK_DIARY_NOISE_RE.test(t)) return true;
  if (BENCHMARK_TASK_HEADER_RE.test(t)) return true;
  if (TASK_SOLUTION_DIARY_RE.test(t)) return true;
  if (/working commands:\s*(?:ls|cat|head|tail|pwd|echo|find|uname|which)\b/i.test(t)) {
    return true;
  }
  return false;
}

/**
 * Core text hygiene check shared by `curateProjectKbCrisp`, `extractSuccessKbLesson`, and
 * `checkLessonGraduationHygiene`. Blocks single-task diaries, raw solution code, hardcoded
 * `/app/` or task-fixture paths, and single-task spoilers.
 */
export function checkKbLessonHygiene(text: string): { ok: true } | { ok: false; reason: string } {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return { ok: false, reason: 'empty lesson text' };
  if (isTaskDiaryNoise(trimmed)) {
    return { ok: false, reason: 'contains single-task diary or benchmark prompt header' };
  }
  if (/```/.test(trimmed)) {
    return { ok: false, reason: 'contains fenced code block' };
  }
  if (/\bdef\s+__init__\s*\(|\bdef\s+[A-Za-z_]\w*\s*\([^)]*\)\s*:|\bclass\s+[A-Za-z_]\w*\s*(?:\([^)]*\))?\s*:|\bfunction\s+[A-Za-z_]\w*\s*\([^)]*\)\s*\{/.test(trimmed)) {
    return { ok: false, reason: 'contains raw task solution function/class definition' };
  }
  if (/(?:;\s*){4,}/.test(trimmed) || /\bfor\s+[\w_]+\s+in\s+range\s*\(/.test(trimmed) || /\bself\.[A-Za-z_]\w*\s*=/.test(trimmed)) {
    return { ok: false, reason: 'contains inline task solution code snippet' };
  }
  if (
    /(?:^|[\s`'"(,=])\/app\/|\/task_file\/|\/verifier\/|\/tmp\/natlang-|\/workspace\/[A-Za-z0-9._-]+/.test(trimmed)
  ) {
    return { ok: false, reason: 'contains hardcoded task-specific path' };
  }
  if (
    /\bengineering\s+task\s*\([`'"]?[A-Za-z0-9._-]+[`'"]?\)/i.test(trimmed) ||
    /\bImplemented\s+the\s+[A-Za-z0-9._-]+(?:\s+(?:ESM|JS|JavaScript|TypeScript|C\+\+|Python|SQL))?\s+solution\b/i.test(trimmed) ||
    /\bRead\s+[`'"]?INSTRUCTIONS\b.*\bImplemented\b/i.test(trimmed) ||
    /\bPattern:\s*rm\s+-f\s+<tmp>/i.test(trimmed)
  ) {
    return { ok: false, reason: 'contains single-task episode summary' };
  }
  if (
    /\bOpenThoughts-Agent\b|\btask_\d{3,}\b|\bNo other files modified\b/i.test(trimmed) ||
    /\bprint\s+"[^"]+"\s+and\s+"[^"]+"/i.test(trimmed) ||
    /\bTest\s*1\b[\s\S]{0,160}\bTest\s*2\b/i.test(trimmed) ||
    /\b[a-z0-9_]+\.py\b[\s\S]{0,160}\btime\.sleep\s*\(/i.test(trimmed) ||
    /\bimplement\s+[A-Za-z_]\w*\s*\([^)]*\)\s*:/i.test(trimmed) ||
    /\binclude\s+both\s+exact\s+phrases\b/i.test(trimmed) ||
    /\bgive\s+at\s+least\s+(?:three|four|five|six|seven|eight|nine|ten|\d+)\s+distinct\s+differences\b/i.test(trimmed) ||
    /\bdo\s+NOT\s+(?:run\s+ls\s+or\s+read|spend\s+(?:the\s+)?turns?\s+reading)\b/i.test(trimmed) ||
    /\bAvoid\s+spending\s+the\s+turn\s+reading\s+(?:instruction\.md|README)\b/i.test(trimmed)
  ) {
    return { ok: false, reason: 'contains single-task hardcoded print contract, function walkthrough spoiler, task ID, or rubric fixture' };
  }
  if (
    /\b(?:tmp_probe\.sql|_probe\.ts|chessEqualScore|chess-equal-score|countFallingPositions|angleBisectorBE|countCircularArrangements|trapRainWater|largestPermutation|countNonDecreasingSubarrays)\b/i.test(
      trimmed,
    )
  ) {
    return { ok: false, reason: 'references single-task puzzle helper or scratch probe file' };
  }
  if (
    /\bimmediately\s+write\b[\s\S]{0,90}\band\s+return\b/i.test(trimmed) ||
    /\b(?:skip|avoid)\s+(?:running\s+)?(?:tests?|verification|checks?|testing)\b/i.test(trimmed) ||
    /\bavoid\s+running\s+ls\s+or\s+other\s+commands\b/i.test(trimmed)
  ) {
    return { ok: false, reason: 'contains anti-verification shortcut advising the model to skip checks' };
  }
  if (
    /\bFinQA\s+[A-Z0-9_-]+\/\d{4}\/page_\d+/i.test(trimmed) ||
    /\b[A-Z]{2,6}\/\d{4}\/page_\d+\.pdf\b/i.test(trimmed)
  ) {
    return { ok: false, reason: 'contains single-document FinQA/SEC page reference overfit to one task' };
  }
  return { ok: true };
}

const LANG_SIGNAL_PATTERNS: ReadonlyArray<readonly [string, RegExp]> = [
  ['ruby', /\b(?:ruby|rspec|gemfile|rubyEnsureDemo|rubySafeWriter)\b|\.rb\b/i],
  ['cpp', /\b(?:c\+\+|cmake|ctest|g\+\+|clang\+\+|catch2|robot_name\.cpp)\b|\.(?:cpp|cc|cxx|hpp)\b/i],
  ['rust', /\b(?:rust|rustc|cargo)\b|\.rs\b/i],
  ['go', /\b(?:golang|go\s+test|go\.mod)\b|\.go\b/i],
  ['java', /\b(?:javac|maven|gradle|junit)\b|\.java\b/i],
  ['python', /\b(?:python|python3|pytest|unittest|pip|def\s+task_func)\b|\.py\b/i],
  ['javascript', /\b(?:javascript|typescript|nodejs|npm\s+test|jest|vitest|package\.json)\b|\.(?:js|mjs|cjs|ts|tsx)\b/i],
];

function detectExplicitLanguages(text: string): Set<string> {
  const langs = new Set<string>();
  for (const [lang, re] of LANG_SIGNAL_PATTERNS) {
    if (re.test(text)) langs.add(lang);
  }
  return langs;
}

/**
 * Return true when both query and KB lesson explicitly signal distinct programming languages
 * with zero overlap (e.g., a Ruby helper lesson retrieved on a C++ task).
 */
export function hasCrossLanguageMismatch(queryText: string, entryText: string): boolean {
  const qLangs = detectExplicitLanguages(queryText);
  if (qLangs.size === 0 || qLangs.size > 2) return false;
  const eLangs = detectExplicitLanguages(entryText);
  if (eLangs.size === 0 || eLangs.size > 2) return false;
  for (const lang of eLangs) {
    if (qLangs.has(lang)) return false;
  }
  return true;
}

export const NEGATIVE_LIFT_SUPPRESS_MIN_USES = 6;
export const NEGATIVE_LIFT_SUPPRESS_THRESHOLD = -0.15;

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
    ...(entry.embeddingModel ? { embeddingModel: entry.embeddingModel } : {}),
    ...(entry.embeddingTextSha256 ? { embeddingTextSha256: entry.embeddingTextSha256 } : {}),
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
  const embeddingModel = typeof obj.embeddingModel === 'string' && obj.embeddingModel.trim() ? obj.embeddingModel.trim() : undefined;
  const embeddingTextSha256 = typeof obj.embeddingTextSha256 === 'string' && obj.embeddingTextSha256.trim()
    ? obj.embeddingTextSha256.trim()
    : undefined;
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
    ...(embedding && embeddingModel ? { embeddingModel } : {}),
    ...(embedding && embeddingTextSha256 ? { embeddingTextSha256 } : {}),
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
    if (entry.uses >= NEGATIVE_LIFT_SUPPRESS_MIN_USES && entry.observedLift <= NEGATIVE_LIFT_SUPPRESS_THRESHOLD) continue;
    if (hasCrossLanguageMismatch(options.query, entry.text)) continue;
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
    const blendedSim =
      denseSim !== null
        ? NEURAL_DENSE_WEIGHT * denseSim + NEURAL_IDF_WEIGHT * idfSim
        : HYBRID_IDF_WEIGHT * idfSim + HYBRID_SEMANTIC_WEIGHT * sparseSim;
    const sim = denseSim !== null ? Math.min(1, Math.max(blendedSim, 0.85 * denseSim)) : Math.min(1, Math.max(idfSim, blendedSim));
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
    const liftBoost = entry.uses > 0
      ? (entry.observedLift < 0
          ? Math.max(0.2, 1 + entry.observedLift * 4)
          : Math.max(0.5, 1 + entry.observedLift * 0.25))
      : 1.0;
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

const EPHEMERAL_EMBEDDING_CACHE = new Map<string, { vector: number[]; model: string }>();
const MAX_EPHEMERAL_EMBEDDING_CACHE = 4096;
const LATTICE_SYNCED_DIGESTS = new Set<string>();
const MAX_LATTICE_SYNCED_DIGESTS = 512;

function markLatticeDigestSynced(key: string): void {
  if (LATTICE_SYNCED_DIGESTS.size >= MAX_LATTICE_SYNCED_DIGESTS) {
    LATTICE_SYNCED_DIGESTS.clear();
  }
  LATTICE_SYNCED_DIGESTS.add(key);
}

/**
 * Lattice-first / neural-second async retrieval over an in-memory array of `ProjectKbEntry` items.
 * When the local Differentiable Lattice Memory KB sidecar is configured (`NATLANG_LATTICE_KB_URL`) or
 * reachable, queries the live `DifferentiableLatticeMemory` first; otherwise uses an OpenAI-compatible
 * `/v1/embeddings` endpoint when configured, falling back cleanly to hybrid lexical + semantic sketch.
 */
export async function retrieveFromProjectKbEntriesAsync(
  entries: readonly ProjectKbEntry[],
  options: ProjectKbRetrieveOptions,
): Promise<ProjectKbRetrieveAsyncResult> {
  if (options.queryEmbedding?.length) {
    return {
      hits: retrieveFromProjectKbEntries(entries, options),
      retrievalMode: 'neural',
      embeddedEntries: 0,
    };
  }

  const latticeClient = await resolveActiveLatticeKbClient(options.lattice);
  if (latticeClient && entries.length > 0) {
    const ns = options.namespace?.trim() || (options.projectRoot ? resolve(options.projectRoot) : `ephemeral:${fingerprint(entries.map((e) => e.recordId)).slice(0, 12)}`);
    const entriesDigest = fingerprint(entries);
    const syncKey = `${latticeClient.baseUrl}\0${ns}\0${entriesDigest}`;
    try {
      const alreadySynced = LATTICE_SYNCED_DIGESTS.has(syncKey);
      let res = await latticeClient.query({
        namespace: ns,
        ...(options.projectRoot ? { domainRoot: options.projectRoot } : {}),
        query: options.query,
        scopes: options.scopes,
        domain: options.domain,
        activePackages: options.activePackages,
        repoSha: options.repoSha,
        excludeTasks: options.excludeTasks,
        excludeSourceGroups: options.excludeSourceGroups,
        topK: options.topK,
        minSimilarity: options.minSimilarity,
        entriesDigest,
        ...(alreadySynced ? {} : { entries }),
      });
      if (alreadySynced && res.telemetry.entryCount === 0 && entries.length > 0) {
        LATTICE_SYNCED_DIGESTS.delete(syncKey);
        res = await latticeClient.query({
          namespace: ns,
          ...(options.projectRoot ? { domainRoot: options.projectRoot } : {}),
          query: options.query,
          scopes: options.scopes,
          domain: options.domain,
          activePackages: options.activePackages,
          repoSha: options.repoSha,
          excludeTasks: options.excludeTasks,
          excludeSourceGroups: options.excludeSourceGroups,
          topK: options.topK,
          minSimilarity: options.minSimilarity,
          entriesDigest,
          entries,
        });
      }
      markLatticeDigestSynced(syncKey);
      return {
        hits: res.hits,
        retrievalMode: 'lattice',
        embeddedEntries: 0,
        latticeTelemetry: res.telemetry,
      };
    } catch {
      // Fail open cleanly to neural / hybrid fallback when sidecar is unreachable or errors.
    }
  }

  const cfg = resolveProjectKbEmbeddingConfig(options.embedding);
  if (!cfg) {
    return {
      hits: retrieveFromProjectKbEntries(entries, options),
      retrievalMode: 'hybrid-fallback',
      embeddedEntries: 0,
      fallbackReason: 'no embedding endpoint configured',
    };
  }

  const scopeSet = options.scopes?.length ? new Set(options.scopes) : null;
  const excludeTasks = new Set((options.excludeTasks ?? []).map(String));
  const excludeGroups = new Set((options.excludeSourceGroups ?? []).map(String));
  const targetModel = cfg.model?.trim() || DEFAULT_EMBEDDING_MODEL;
  const endpointKey = resolveEmbeddingsUrl(cfg.endpoint);

  const hydrated: ProjectKbEntry[] = [];
  const missingIndices: number[] = [];
  for (const entry of entries) {
    if (scopeSet) {
      if (!scopeSet.has(entry.scope)) continue;
    } else {
      if (!entryMatchesMountedContext(entry, { domain: options.domain, packages: options.activePackages })) continue;
      if (options.repoSha && entry.scope.startsWith('repo:') && entry.scope !== `repo:${options.repoSha}`) continue;
    }
    if (excludeTasks.size && entry.taskIds.some((id) => excludeTasks.has(id))) continue;
    if (excludeGroups.size && entry.sourceGroups.some((g) => excludeGroups.has(g))) continue;

    const digest = embeddingTextDigest(entry.text);
    const fresh =
      Array.isArray(entry.embedding) &&
      entry.embedding.length > 0 &&
      (!entry.embeddingModel || entry.embeddingModel === targetModel) &&
      (!entry.embeddingTextSha256 || entry.embeddingTextSha256 === digest);
    if (fresh) {
      hydrated.push(entry);
      continue;
    }
    const cacheKey = `${endpointKey}\0${targetModel}\0${digest}`;
    const cached = EPHEMERAL_EMBEDDING_CACHE.get(cacheKey);
    if (cached) {
      hydrated.push({
        ...entry,
        embedding: cached.vector,
        embeddingModel: cached.model,
        embeddingTextSha256: digest,
      });
      continue;
    }
    missingIndices.push(hydrated.length);
    hydrated.push(entry);
  }

  if (!hydrated.length) {
    return { hits: [], retrievalMode: 'neural', embeddingModel: targetModel, embeddedEntries: 0 };
  }

  try {
    const textsToEmbed = [options.query, ...missingIndices.map((idx) => hydrated[idx]!.text)];
    const { vectors, model } = await embedTextsWithEndpoint(textsToEmbed, cfg);
    const queryVec = vectors[0]!;
    for (let j = 0; j < missingIndices.length; j++) {
      const idx = missingIndices[j]!;
      const entry = hydrated[idx]!;
      const vec = vectors[j + 1]!;
      const digest = embeddingTextDigest(entry.text);
      hydrated[idx] = {
        ...entry,
        embedding: vec,
        embeddingModel: model,
        embeddingTextSha256: digest,
      };
      if (EPHEMERAL_EMBEDDING_CACHE.size >= MAX_EPHEMERAL_EMBEDDING_CACHE) {
        const oldestKey = EPHEMERAL_EMBEDDING_CACHE.keys().next().value;
        if (oldestKey !== undefined) EPHEMERAL_EMBEDDING_CACHE.delete(oldestKey);
      }
      EPHEMERAL_EMBEDDING_CACHE.set(`${endpointKey}\0${targetModel}\0${digest}`, { vector: vec, model });
    }
    const hits = retrieveFromProjectKbEntries(hydrated, { ...options, queryEmbedding: queryVec });
    return {
      hits,
      retrievalMode: 'neural',
      embeddingModel: model,
      embeddedEntries: missingIndices.length,
    };
  } catch (err) {
    return {
      hits: retrieveFromProjectKbEntries(entries, options),
      retrievalMode: 'hybrid-fallback',
      embeddedEntries: 0,
      fallbackReason: err instanceof Error ? err.message : String(err),
    };
  }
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

/** Persistent file-backed project KB with neural embeddings, atomic saves, rollback history, Neuralese priming, and skill graduation. */
export class ProjectKbStore {
  readonly root: string;
  readonly path: string;
  private state: ProjectKbFile;
  private readonly embeddingConfig?: ProjectKbEmbeddingConfig;
  private readonly latticeConfig?: LatticeKbConfig;
  private readonly curationPolicy?: ProjectKbCurationPolicy;
  private readonly neuralesePrimeCache = new Map<string, NeuraleseRef>();

  constructor(projectRoot: string, options: ProjectKbStoreOptions = {}) {
    this.root = resolve(projectRoot);
    this.path = projectKbPath(this.root);
    this.embeddingConfig = options.embedding;
    this.latticeConfig = options.lattice;
    this.curationPolicy = options.curationPolicy;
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

  /**
   * Lazily compute and persist neural embeddings for entries missing a fresh vector for the
   * configured `/v1/embeddings` endpoint. Returns how many entries were embedded and persisted.
   */
  async ensureEmbeddings(
    explicitConfig?: ProjectKbEmbeddingConfig,
    filterRecordIds?: ReadonlySet<string>,
  ): Promise<{ embedded: number; model?: string; skipped: boolean; reason?: string }> {
    const cfg = resolveProjectKbEmbeddingConfig(explicitConfig ?? this.embeddingConfig);
    if (!cfg) return { embedded: 0, skipped: true, reason: 'no embedding endpoint configured' };
    const targetModel = cfg.model?.trim() || DEFAULT_EMBEDDING_MODEL;
    const pendingIndices: number[] = [];
    for (let i = 0; i < this.state.entries.length; i++) {
      const entry = this.state.entries[i]!;
      if (filterRecordIds && !filterRecordIds.has(entry.recordId)) continue;
      const digest = embeddingTextDigest(entry.text);
      const fresh =
        Array.isArray(entry.embedding) &&
        entry.embedding.length > 0 &&
        (!entry.embeddingModel || entry.embeddingModel === targetModel) &&
        (!entry.embeddingTextSha256 || entry.embeddingTextSha256 === digest);
      if (!fresh) pendingIndices.push(i);
    }
    if (!pendingIndices.length) return { embedded: 0, model: targetModel, skipped: false };
    try {
      const texts = pendingIndices.map((idx) => this.state.entries[idx]!.text);
      const { vectors, model } = await embedTextsWithEndpoint(texts, cfg);
      for (let j = 0; j < pendingIndices.length; j++) {
        const entry = this.state.entries[pendingIndices[j]!]!;
        this.state.entries[pendingIndices[j]!] = {
          ...entry,
          embedding: vectors[j]!,
          embeddingModel: model,
          embeddingTextSha256: embeddingTextDigest(entry.text),
        };
      }
      this.save();
      return { embedded: pendingIndices.length, model, skipped: false };
    } catch (err) {
      return {
        embedded: 0,
        skipped: true,
        reason: err instanceof Error ? err.message : String(err),
      };
    }
  }

  /**
   * Lattice-first / neural-second semantic retrieval:
   *  1. When the local Differentiable Lattice Memory KB sidecar is active (`NATLANG_LATTICE_KB_URL`
   *     or reachable on localhost outside tests), queries the domain's live `DifferentiableLatticeMemory`.
   *  2. Otherwise embeds the query and any uncached KB entries via `/v1/embeddings` when configured.
   *  3. Falls back cleanly to lexical IDF + hash sketch when neither service is reachable.
   */
  async retrieveAsync(options: ProjectKbRetrieveOptions): Promise<ProjectKbRetrieveAsyncResult> {
    if (options.queryEmbedding?.length) {
      return {
        hits: this.retrieve(options),
        retrievalMode: 'neural',
        embeddedEntries: 0,
      };
    }
    const latticeClient = await resolveActiveLatticeKbClient(options.lattice ?? this.latticeConfig);
    if (latticeClient && this.state.entries.length > 0) {
      const entriesDigest = this.digest();
      const syncKey = `${latticeClient.baseUrl}\0${this.root}\0${entriesDigest}`;
      try {
        const alreadySynced = LATTICE_SYNCED_DIGESTS.has(syncKey);
        const needPayload = !alreadySynced && !existsSync(this.path);
        let res = await latticeClient.query({
          namespace: options.namespace?.trim() || this.root,
          domainRoot: this.root,
          query: options.query,
          scopes: options.scopes,
          domain: options.domain,
          activePackages: options.activePackages,
          repoSha: options.repoSha,
          excludeTasks: options.excludeTasks,
          excludeSourceGroups: options.excludeSourceGroups,
          topK: options.topK,
          minSimilarity: options.minSimilarity,
          entriesDigest,
          ...(needPayload ? { entries: this.state.entries } : {}),
        });
        if (res.telemetry.entryCount === 0 && this.state.entries.length > 0) {
          res = await latticeClient.query({
            namespace: options.namespace?.trim() || this.root,
            domainRoot: this.root,
            query: options.query,
            scopes: options.scopes,
            domain: options.domain,
            activePackages: options.activePackages,
            repoSha: options.repoSha,
            excludeTasks: options.excludeTasks,
            excludeSourceGroups: options.excludeSourceGroups,
            topK: options.topK,
            minSimilarity: options.minSimilarity,
            entriesDigest,
            entries: this.state.entries,
          });
        }
        markLatticeDigestSynced(syncKey);
        return {
          hits: res.hits,
          retrievalMode: 'lattice',
          embeddedEntries: 0,
          latticeTelemetry: res.telemetry,
        };
      } catch {
        // Fall through cleanly to neural / hybrid fallback when sidecar is unreachable.
      }
    }
    const cfg = resolveProjectKbEmbeddingConfig(options.embedding ?? this.embeddingConfig);
    if (!cfg) {
      return {
        hits: this.retrieve(options),
        retrievalMode: 'hybrid-fallback',
        embeddedEntries: 0,
        fallbackReason: 'no embedding endpoint configured',
      };
    }
    const scopeSet = options.scopes?.length ? new Set(options.scopes) : null;
    const excludeTasks = new Set((options.excludeTasks ?? []).map(String));
    const excludeGroups = new Set((options.excludeSourceGroups ?? []).map(String));
    const eligibleIds = new Set<string>();
    for (const entry of this.state.entries) {
      if (scopeSet) {
        if (!scopeSet.has(entry.scope)) continue;
      } else {
        if (!entryMatchesMountedContext(entry, { domain: options.domain, packages: options.activePackages })) continue;
        if (options.repoSha && entry.scope.startsWith('repo:') && entry.scope !== `repo:${options.repoSha}`) continue;
      }
      if (excludeTasks.size && entry.taskIds.some((id) => excludeTasks.has(id))) continue;
      if (excludeGroups.size && entry.sourceGroups.some((g) => excludeGroups.has(g))) continue;
      eligibleIds.add(entry.recordId);
    }
    const sync = await this.ensureEmbeddings(cfg, eligibleIds);
    if (sync.skipped) {
      return {
        hits: this.retrieve(options),
        retrievalMode: 'hybrid-fallback',
        embeddedEntries: 0,
        fallbackReason: sync.reason,
      };
    }
    try {
      const { vectors, model } = await embedTextsWithEndpoint([options.query], cfg);
      const hits = this.retrieve({ ...options, queryEmbedding: vectors[0] });
      return {
        hits,
        retrievalMode: 'neural',
        embeddingModel: model,
        embeddedEntries: sync.embedded,
      };
    } catch (err) {
      return {
        hits: this.retrieve(options),
        retrievalMode: 'hybrid-fallback',
        embeddedEntries: sync.embedded,
        fallbackReason: err instanceof Error ? err.message : String(err),
      };
    }
  }

  /** Retrieve neural-ranked hits and prime them into a Neuralese latent state when `backend` supports Neuralese. */
  async retrieveAndPrime(
    options: ProjectKbRetrieveOptions & {
      neuralese?: ProjectKbNeuraleseBackend;
      maxChars?: number;
    },
  ): Promise<ProjectKbRetrieveAsyncResult & { injected: ProjectKbInjectedLessons }> {
    const retrieved = await this.retrieveAsync(options);
    const injected = await primeRetrievedLessonsAsNeuralese(retrieved.hits, {
      backend: options.neuralese,
      maxChars: options.maxChars,
      cache: this.neuralesePrimeCache,
    });
    return { ...retrieved, injected };
  }

  /**
   * Async curation helper that computes and caches a neural embedding from `/v1/embeddings`
   * when configured and reachable before committing atomically to `.natlang/kb/store.json`,
   * and mirrors the committed record into the live Differentiable Lattice KB sidecar when active.
   */
  async curateAsync(
    request: ProjectKbCurateRequest,
    explicitConfig?: ProjectKbEmbeddingConfig,
    explicitLattice?: LatticeKbConfig,
  ): Promise<ProjectKbCurateResult & { embedded: boolean; embeddingModel?: string; latticeSynced?: boolean }> {
    let base: ProjectKbCurateResult & { embedded: boolean; embeddingModel?: string };
    if (request.action === 'SKIP' || request.embedding?.length) {
      base = { ...this.curate(request), embedded: Boolean(request.embedding?.length), embeddingModel: request.embeddingModel };
    } else {
      const cfg = resolveProjectKbEmbeddingConfig(explicitConfig ?? this.embeddingConfig);
      if (!cfg) {
        base = { ...this.curate(request), embedded: false };
      } else {
        try {
          const { vectors, model } = await embedTextsWithEndpoint([request.text], cfg);
          const res = this.curate({ ...request, embedding: vectors[0], embeddingModel: model });
          base = { ...res, embedded: true, embeddingModel: model };
        } catch {
          base = { ...this.curate(request), embedded: false };
        }
      }
    }
    if (base.action !== 'SKIP' && base.recordId) {
      const savedEntry = this.state.entries.find((e) => e.recordId === base.recordId);
      const latticeClient = await resolveActiveLatticeKbClient(explicitLattice ?? this.latticeConfig);
      if (latticeClient && savedEntry) {
        try {
          await latticeClient.write({
            namespace: this.root,
            domainRoot: this.root,
            entries: [savedEntry],
            persist: true,
          });
          markLatticeDigestSynced(`${latticeClient.baseUrl}\0${this.root}\0${this.digest()}`);
          return { ...base, latticeSynced: true };
        } catch {
          return { ...base, latticeSynced: false };
        }
      }
    }
    return base;
  }

  /** Push the full current KB store into the live Differentiable Lattice KB sidecar and persist `lattice_state.pt`. */
  async syncToLattice(
    options: { config?: LatticeKbConfig; persist?: boolean } = {},
  ): Promise<({ skipped: false } & LatticeKbWriteResult) | { skipped: true; reason: string }> {
    const client = await resolveActiveLatticeKbClient(options.config ?? this.latticeConfig);
    if (!client) return { skipped: true, reason: 'lattice KB sidecar not configured or unreachable' };
    try {
      const res = await client.write({
        namespace: this.root,
        domainRoot: this.root,
        entries: this.state.entries,
        replaceAll: true,
        compact: true,
        persist: options.persist ?? true,
      });
      markLatticeDigestSynced(`${client.baseUrl}\0${this.root}\0${this.digest()}`);
      return { skipped: false, ...res };
    } catch (err) {
      return { skipped: true, reason: err instanceof Error ? err.message : String(err) };
    }
  }

  /** Merge one or more parallel arena lattice memories into this store's domain lattice via analytical dyadic pushdown. */
  async mergeLatticeFrom(
    sourceRoots: readonly string[],
    options: {
      excludeTasks?: readonly string[];
      excludeSourceGroups?: readonly string[];
      mergeMode?: 'pushdown' | 'residual' | 'mass_weighted';
      persist?: boolean;
      config?: LatticeKbConfig;
    } = {},
  ): Promise<ArenaLatticeMergeReport> {
    return mergeArenaLattices({
      targetRoot: this.root,
      sourceRoots,
      excludeTasks: options.excludeTasks,
      excludeSourceGroups: options.excludeSourceGroups,
      mergeMode: options.mergeMode,
      persist: options.persist ?? true,
      config: options.config ?? this.latticeConfig,
    });
  }

  /**
   * Run the pluggable curation policy hook (crisp default or natural-language Librarian `.nl` policy),
   * enforce fail-closed held-out & schema invariants, optionally embed via `/v1/embeddings`, and commit.
   */
  async curateWithPolicy(
    candidate: ProjectKbCurationCandidate,
    options: {
      policy?: ProjectKbCurationPolicy;
      embedding?: ProjectKbEmbeddingConfig;
    } = {},
  ): Promise<{
    decision: ProjectKbCurationDecision;
    result: ProjectKbCurateResult;
    embedded: boolean;
    embeddingModel?: string;
  }> {
    const policy = options.policy ?? this.curationPolicy ?? createProjectKbCurationPolicy();
    const existingMatches = this.state.entries.filter((entry) => entry.scope === candidate.scope);
    const decision = await policy({ candidate, existingMatches });

    // Fail-closed crisp safety invariants regardless of whether crisp or NL policy decided.
    const excludedTasks = new Set((candidate.excludeTasks ?? []).map(String).filter(Boolean));
    const excludedGroups = new Set((candidate.excludeSourceGroups ?? []).map(String).filter(Boolean));
    const hitsExcluded =
      (candidate.taskIds ?? []).some((id) => excludedTasks.has(String(id))) ||
      (candidate.sourceGroups ?? []).some((grp) => excludedGroups.has(String(grp)));
    const nextScope = decision.scope ?? candidate.scope;
    const nextText = String(decision.text ?? candidate.text ?? '').trim();
    if (decision.action === 'SKIP' || hitsExcluded || !isValidScope(nextScope) || !nextText) {
      const safeDecision: ProjectKbCurationDecision = {
        action: 'SKIP',
        reason: hitsExcluded ? 'blocked by fail-closed held-out guard' : decision.reason,
      };
      return {
        decision: safeDecision,
        result: { action: 'SKIP', recordId: null, entryCount: this.state.entries.length, digest: this.digest() },
        embedded: false,
      };
    }

    const res = await this.curateAsync(
      {
        action: decision.action,
        scope: nextScope,
        kind: decision.kind ?? candidate.kind ?? 'repair',
        text: nextText,
        targetRecordId: decision.targetRecordId ?? candidate.targetRecordId,
        taskIds: candidate.taskIds,
        sourceGroups: candidate.sourceGroups,
        reason: decision.reason ?? candidate.reason,
      },
      options.embedding,
    );
    return {
      decision,
      result: {
        action: res.action,
        recordId: res.recordId,
        entryCount: res.entryCount,
        digest: res.digest,
      },
      embedded: res.embedded,
      embeddingModel: res.embeddingModel,
    };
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
    const embeddingModel = request.embeddingModel?.trim() || undefined;

    this.pushHistory(request.reason ?? `curate:${request.action}`);

    if (request.action === 'MERGE' || request.action === 'REPLACE') {
      const targetId = request.targetRecordId?.trim();
      const idx = targetId
        ? this.state.entries.findIndex((e) => e.recordId === targetId)
        : this.state.entries.findIndex((e) => e.scope === request.scope && lexicalSimilarity(e.text, text) >= 0.6);
      if (idx >= 0) {
        const prev = this.state.entries[idx]!;
        const mergedText = request.action === 'MERGE' && !prev.text.includes(text) ? `${prev.text}\n${text}` : text;
        const textChanged = mergedText !== prev.text;
        const nextEmbedding = embedding ?? (textChanged ? undefined : prev.embedding);
        const nextEmbeddingModel = embedding ? embeddingModel : (textChanged ? undefined : prev.embeddingModel);
        const nextEmbeddingSha = nextEmbedding ? embeddingTextDigest(mergedText) : undefined;
        const {
          embedding: _prevEmb,
          embeddingModel: _prevEmbModel,
          embeddingTextSha256: _prevEmbSha,
          ...prevClean
        } = prev;
        this.state.entries[idx] = {
          ...prevClean,
          scope: request.scope,
          kind,
          text: mergedText,
          taskIds: [...new Set([...prev.taskIds, ...taskIds])],
          sourceGroups: [...new Set([...prev.sourceGroups, ...sourceGroups])],
          weight: request.action === 'MERGE' ? Math.min(4, prev.weight + 0.5) : prev.weight,
          updatedAt: now,
          ...(nextEmbedding ? { embedding: [...nextEmbedding] } : {}),
          ...(nextEmbedding && nextEmbeddingModel ? { embeddingModel: nextEmbeddingModel } : {}),
          ...(nextEmbeddingSha ? { embeddingTextSha256: nextEmbeddingSha } : {}),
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
      const nextText = text.length > prev.text.length && kind === 'repair' ? text : prev.text;
      const textChanged = nextText !== prev.text;
      const nextEmbedding = embedding ?? (textChanged ? undefined : prev.embedding);
      const nextEmbeddingModel = embedding ? embeddingModel : (textChanged ? undefined : prev.embeddingModel);
      const nextEmbeddingSha = nextEmbedding ? embeddingTextDigest(nextText) : undefined;
      const {
        embedding: _prevEmb,
        embeddingModel: _prevEmbModel,
        embeddingTextSha256: _prevEmbSha,
        ...prevClean
      } = prev;
      this.state.entries[existingIdx] = {
        ...prevClean,
        text: nextText,
        kind: prev.kind === 'repair' || kind === 'repair' ? 'repair' : kind,
        taskIds: [...new Set([...prev.taskIds, ...taskIds])],
        sourceGroups: [...new Set([...prev.sourceGroups, ...sourceGroups])],
        updatedAt: now,
        ...(nextEmbedding ? { embedding: [...nextEmbedding] } : {}),
        ...(nextEmbedding && nextEmbeddingModel ? { embeddingModel: nextEmbeddingModel } : {}),
        ...(nextEmbeddingSha ? { embeddingTextSha256: nextEmbeddingSha } : {}),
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
        ...(embedding && embeddingModel ? { embeddingModel } : {}),
        ...(embedding ? { embeddingTextSha256: embeddingTextDigest(text) } : {}),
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
      const rawEmbeddingModel = typeof raw.embeddingModel === 'string' && raw.embeddingModel.trim()
        ? raw.embeddingModel.trim()
        : undefined;
      const rawTextDigest = embeddingTextDigest(text);
      const rawEmbeddingSha = typeof raw.embeddingTextSha256 === 'string' && raw.embeddingTextSha256.trim()
        ? raw.embeddingTextSha256.trim()
        : undefined;
      const rawEmbeddingValid = Boolean(rawEmbedding && (!rawEmbeddingSha || rawEmbeddingSha === rawTextDigest));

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
        const textChanged = nextText !== prev.text;
        const nextTextDigest = embeddingTextDigest(nextText);
        const prevEmbeddingValid = Boolean(
          prev.embedding && (!prev.embeddingTextSha256 || prev.embeddingTextSha256 === embeddingTextDigest(prev.text)),
        );
        let nextEmbedding: number[] | undefined;
        let nextEmbeddingModel: string | undefined;
        let nextEmbeddingSha: string | undefined;
        if (textChanged) {
          // Text switched to `raw.text`: strip `prev`'s stale embedding; only keep `raw`'s if fresh for `nextText`.
          if (rawEmbeddingValid && rawEmbedding) {
            nextEmbedding = [...rawEmbedding];
            nextEmbeddingModel = rawEmbeddingModel;
            nextEmbeddingSha = nextTextDigest;
          }
        } else if (rawEmbeddingValid && rawEmbedding && (!prevEmbeddingValid || rawNewer)) {
          nextEmbedding = [...rawEmbedding];
          nextEmbeddingModel = rawEmbeddingModel;
          nextEmbeddingSha = nextTextDigest;
        } else if (prevEmbeddingValid && prev.embedding) {
          nextEmbedding = [...prev.embedding];
          nextEmbeddingModel = prev.embeddingModel;
          nextEmbeddingSha = prev.embeddingTextSha256 ?? nextTextDigest;
        }
        const embeddingChanged =
          Boolean(nextEmbedding) !== Boolean(prev.embedding) ||
          nextEmbeddingModel !== prev.embeddingModel ||
          nextEmbeddingSha !== prev.embeddingTextSha256 ||
          (Boolean(nextEmbedding) && Boolean(rawEmbeddingValid) && rawNewer);
        const changed =
          mergedTasks.length !== prev.taskIds.length ||
          mergedGroups.length !== prev.sourceGroups.length ||
          nextWeight !== prev.weight ||
          nextUses !== prev.uses ||
          nextLift !== prev.observedLift ||
          textChanged ||
          embeddingChanged;
        if (changed) {
          ensureSnapshot();
          const {
            embedding: _prevEmb,
            embeddingModel: _prevEmbModel,
            embeddingTextSha256: _prevEmbSha,
            ...prevClean
          } = prev;
          this.state.entries[existingIdx] = {
            ...prevClean,
            text: nextText,
            taskIds: mergedTasks,
            sourceGroups: mergedGroups,
            weight: nextWeight,
            uses: nextUses,
            observedLift: nextLift,
            updatedAt: rawNewer ? raw.updatedAt : prev.updatedAt,
            ...(nextEmbedding ? { embedding: nextEmbedding } : {}),
            ...(nextEmbedding && nextEmbeddingModel ? { embeddingModel: nextEmbeddingModel } : {}),
            ...(nextEmbedding && nextEmbeddingSha ? { embeddingTextSha256: nextEmbeddingSha } : {}),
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
        ...(rawEmbeddingValid && rawEmbedding ? { embedding: [...rawEmbedding] } : {}),
        ...(rawEmbeddingValid && rawEmbedding && rawEmbeddingModel ? { embeddingModel: rawEmbeddingModel } : {}),
        ...(rawEmbeddingValid && rawEmbedding ? { embeddingTextSha256: rawTextDigest } : {}),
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
      maxUnusedPerScope?: number;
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
    prunedStaleUnused: number;
    rehomedPhantomScopes: number;
    trimmedHistory: number;
    digest: string;
  } {
    const beforeCount = this.state.entries.length;
    const simThreshold = options.similarityThreshold ?? 0.82;
    const minUses = options.minUsesToPrune ?? 2;
    const maxLift = options.maxLiftToPrune ?? -0.05;
    const maxUnusedPerScope =
      typeof options.maxUnusedPerScope === 'number' && Number.isFinite(options.maxUnusedPerScope) && options.maxUnusedPerScope > 0
        ? Math.floor(options.maxUnusedPerScope)
        : undefined;
    const validPkgSet = options.validPackages ? new Set(options.validPackages) : null;
    const fallbackScope = options.domainFallbackScope;

    let deduped = 0;
    let droppedDiaries = 0;
    let prunedNegative = 0;
    let prunedStaleUnused = 0;
    let rehomedPhantomScopes = 0;
    let kept: ProjectKbEntry[] = [];
    const byNorm = new Map<string, number>();
    const normKey = (scope: string, text: string): string =>
      `${scope}\u0000${String(text || '').replace(/\s+/g, ' ').trim().toLowerCase()}`;

    for (const raw of this.state.entries) {
      if (options.dropTaskDiaries && isTaskDiaryNoise(raw.text)) {
        droppedDiaries += 1;
        continue;
      }
      if (
        options.pruneNegativeLift &&
        ((raw.uses >= minUses && raw.observedLift <= maxLift) || (raw.uses >= 4 && raw.observedLift < 0))
      ) {
        prunedNegative += 1;
        continue;
      }
      let scope = raw.scope;
      if (scope.startsWith('domain:domain-')) {
        scope = `domain:${scope.slice('domain:domain-'.length)}` as ExperienceScope;
        rehomedPhantomScopes += 1;
      }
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
        const nextText = preferEntryText ? entry.text : prev.text;
        const chosenSource = preferEntryText ? entry : prev;
        const nextDigest = embeddingTextDigest(nextText);
        const chosenValid = Boolean(
          chosenSource.embedding &&
          (!chosenSource.embeddingTextSha256 || chosenSource.embeddingTextSha256 === nextDigest),
        );
        const {
          embedding: _prevEmb,
          embeddingModel: _prevEmbModel,
          embeddingTextSha256: _prevEmbSha,
          ...prevClean
        } = prev;
        kept[idx] = {
          ...prevClean,
          kind: prev.kind === 'repair' || entry.kind === 'repair' ? 'repair' : prev.kind,
          text: nextText,
          taskIds: [...new Set([...prev.taskIds, ...entry.taskIds])],
          sourceGroups: [...new Set([...prev.sourceGroups, ...entry.sourceGroups])],
          weight: Math.max(prev.weight, entry.weight),
          uses: totalUses,
          observedLift: mergedLift,
          updatedAt: entry.updatedAt > prev.updatedAt ? entry.updatedAt : prev.updatedAt,
          ...(chosenValid && chosenSource.embedding ? { embedding: [...chosenSource.embedding] } : {}),
          ...(chosenValid && chosenSource.embedding && chosenSource.embeddingModel ? { embeddingModel: chosenSource.embeddingModel } : {}),
          ...(chosenValid && chosenSource.embedding ? { embeddingTextSha256: nextDigest } : {}),
        };
        byNorm.set(normKey(kept[idx]!.scope, kept[idx]!.text), idx);
        deduped += 1;
      } else {
        byNorm.set(key, kept.length);
        kept.push(entry);
      }
    }

    if (maxUnusedPerScope !== undefined) {
      const unusedByScope = new Map<string, ProjectKbEntry[]>();
      for (const entry of kept) {
        if (entry.uses !== 0) continue;
        const list = unusedByScope.get(entry.scope);
        if (list) list.push(entry);
        else unusedByScope.set(entry.scope, [entry]);
      }
      const dropIds = new Set<string>();
      for (const list of unusedByScope.values()) {
        if (list.length <= maxUnusedPerScope) continue;
        const ranked = [...list].sort(
          (a, b) =>
            b.updatedAt.localeCompare(a.updatedAt) ||
            b.weight - a.weight ||
            a.recordId.localeCompare(b.recordId),
        );
        for (const stale of ranked.slice(maxUnusedPerScope)) {
          dropIds.add(stale.recordId);
        }
      }
      if (dropIds.size > 0) {
        kept = kept.filter((e) => !dropIds.has(e.recordId));
        prunedStaleUnused = dropIds.size;
      }
    }

    const histBefore = this.state.history.length;
    if (this.state.history.length > MAX_HISTORY_SNAPSHOTS) {
      this.state.history.splice(0, this.state.history.length - MAX_HISTORY_SNAPSHOTS);
    }
    const trimmedHistory = histBefore - this.state.history.length;
    const entriesChanged =
      kept.length !== beforeCount ||
      deduped > 0 ||
      droppedDiaries > 0 ||
      prunedNegative > 0 ||
      prunedStaleUnused > 0 ||
      rehomedPhantomScopes > 0;
    if (entriesChanged) {
      this.pushHistory(options.reason ?? 'compact');
      this.state.entries = kept;
      this.save();
    } else if (trimmedHistory > 0) {
      this.save();
    }
    return {
      beforeCount,
      afterCount: this.state.entries.length,
      deduped,
      droppedDiaries,
      prunedNegative,
      prunedStaleUnused,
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

export const DEFAULT_MAX_UNUSED_PER_SCOPE = 64;

/**
 * Sync dense neural embeddings across one or more project/package KB roots when an embedding
 * endpoint is configured, persisting freshly computed vectors back into each `.natlang/kb/store.json`.
 */
export async function syncProjectKbEmbeddings(
  projectRoots: readonly string[],
  explicitConfig?: ProjectKbEmbeddingConfig,
): Promise<{
  embedded: number;
  rootsUpdated: number;
  model?: string;
  skipped: boolean;
  reason?: string;
}> {
  const cfg = resolveProjectKbEmbeddingConfig(explicitConfig);
  if (!cfg) {
    return { embedded: 0, rootsUpdated: 0, skipped: true, reason: 'no embedding endpoint configured' };
  }
  let embedded = 0;
  let rootsUpdated = 0;
  let resolvedModel: string | undefined = cfg.model;
  let lastError: string | undefined;
  const seenRoots = new Set<string>();
  for (const rawRoot of projectRoots) {
    const absRoot = resolve(rawRoot);
    if (seenRoots.has(absRoot)) continue;
    seenRoots.add(absRoot);
    if (!existsSync(projectKbPath(absRoot))) continue;
    const store = openProjectKb(absRoot, { embedding: cfg });
    if (store.entries().length === 0) continue;
    const res = await store.ensureEmbeddings(cfg);
    if (res.skipped) {
      lastError = res.reason ?? lastError;
      continue;
    }
    if (res.model) resolvedModel = res.model;
    if (res.embedded > 0) {
      embedded += res.embedded;
      rootsUpdated += 1;
    }
  }
  return {
    embedded,
    rootsUpdated,
    ...(resolvedModel ? { model: resolvedModel } : {}),
    skipped: Boolean(lastError && embedded === 0),
    ...(lastError && embedded === 0 ? { reason: lastError } : {}),
  };
}

export function openProjectKb(projectRoot: string, options?: ProjectKbStoreOptions): ProjectKbStore {
  return new ProjectKbStore(projectRoot, options);
}
