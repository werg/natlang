/**
 * Session-scoped opaque handle table for Neuralese values crossing text boundaries
 * (Bash pipelines, files, CLI commands, and the Python/Pyodide bridge).
 *
 * A handle token (`@nlref:<n>`) contains no shell metacharacters, spaces, or newlines,
 * so it round-trips safely through pipes, `cut`, TSV, JSON/JSONL, shell variables,
 * files, and Python `str(ref)`. The live `NeuraleseRef` (with its type, block ID,
 * `source_occurrence`, `stop_gradient`, and `teacher_text` metadata) stays intact in
 * the table and is rehydrated before any model call or readout.
 */
import { isPlainObject } from '../runtime/plain-object.js';
import { isNeuraleseRef, type NeuraleseRef } from './neuralese.js';

export const NEURALESE_HANDLE_TOKEN = /^@nlref:[A-Za-z0-9_-]+$/;
const NEURALESE_HANDLE_MARKER = /@nlref:[A-Za-z0-9_-]+/;

export function isNeuraleseHandleToken(value: unknown): value is `@nlref:${string}` {
  return typeof value === 'string' && NEURALESE_HANDLE_TOKEN.test(value);
}

export function unknownNeuraleseHandleError(token: string): Error {
  return new Error(
    `Unknown Neuralese handle "${token}": it is not registered in this session; ` +
    'produce a fresh handle with `natlang ask --neuralese` or `nl[Neuralese[T]]`, or pass a handle returned earlier in the same session.',
  );
}

function refKey(ref: NeuraleseRef): string {
  const body = ref.$neuralese;
  return JSON.stringify([
    body.id,
    body.type,
    body.stop_gradient ?? false,
    body.source_occurrence ?? '',
    body.teacher_text ?? false,
  ]);
}

/** Per-session bidirectional registry mapping live `NeuraleseRef`s to shell-safe `@nlref:<n>` tokens. */
export class NeuraleseHandleTable {
  private nextId = 1;
  private readonly byToken = new Map<string, NeuraleseRef>();
  private readonly byKey = new Map<string, string>();

  register(ref: NeuraleseRef): string {
    if (!isNeuraleseRef(ref)) throw new TypeError('expected a Neuralese reference to register as a handle');
    const key = refKey(ref);
    const existing = this.byKey.get(key);
    if (existing) return existing;
    const token = `@nlref:${this.nextId++}`;
    this.byKey.set(key, token);
    this.byToken.set(token, ref);
    return token;
  }

  has(token: string): boolean {
    return this.byToken.has(token);
  }

  peek(token: string): NeuraleseRef | undefined {
    return this.byToken.get(token);
  }

  resolve(token: string): NeuraleseRef {
    const found = this.byToken.get(token);
    if (!found) throw unknownNeuraleseHandleError(token);
    return found;
  }
}

/** Replace every live `NeuraleseRef` inside `value` with its registered `@nlref:<n>` handle token. */
export function dehydrateHandles(value: unknown, table: NeuraleseHandleTable): unknown {
  if (isNeuraleseRef(value)) return table.register(value);
  if (Array.isArray(value)) return value.map(item => dehydrateHandles(item, table));
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) out[key] = dehydrateHandles(item, table);
    return out;
  }
  return value;
}

/** Replace every exact `@nlref:<n>` string inside `value` with its live `NeuraleseRef` from `table`. */
export function rehydrateHandles(value: unknown, table: NeuraleseHandleTable): unknown {
  if (typeof value === 'string') return isNeuraleseHandleToken(value) ? table.resolve(value) : value;
  if (Array.isArray(value)) return value.map(item => rehydrateHandles(item, table));
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) out[key] = rehydrateHandles(item, table);
    return out;
  }
  return value;
}

/** Resolve one `--lines` entry: a sole handle token becomes its live `NeuraleseRef`; ordinary lines stay strings. */
export function resolveLineHandle(line: string, table: NeuraleseHandleTable): unknown {
  const trimmed = line.trim();
  return isNeuraleseHandleToken(trimmed) ? table.resolve(trimmed) : line;
}

/** Parse one `--jsonl` line, accepting either a bare `@nlref:<n>` handle line or a JSON value containing handles. */
export function parseJsonlHandleLine(line: string, table: NeuraleseHandleTable): unknown {
  const trimmed = line.trim();
  if (isNeuraleseHandleToken(trimmed)) return table.resolve(trimmed);
  return rehydrateHandles(JSON.parse(line), table);
}

/**
 * Inspect whole-stdin text for Neuralese handles:
 * - one handle token -> that live `NeuraleseRef`
 * - multiple non-empty lines that are all handle tokens -> `NeuraleseRef[]` (fan-in)
 * - valid JSON object/array containing handle tokens -> rehydrated structure
 */
export function resolveWholeHandleInput(
  stdin: string,
  table: NeuraleseHandleTable,
): { matched: true; value: unknown } | { matched: false } {
  const trimmed = stdin.trim();
  if (!trimmed) return { matched: false };
  if (isNeuraleseHandleToken(trimmed)) return { matched: true, value: table.resolve(trimmed) };
  const nonEmptyLines = stdin.split(/\r?\n/).map(line => line.trim()).filter(line => line.length > 0);
  if (nonEmptyLines.length > 1 && nonEmptyLines.every(line => isNeuraleseHandleToken(line))) {
    return { matched: true, value: nonEmptyLines.map(line => table.resolve(line)) };
  }
  if ((trimmed.startsWith('{') || trimmed.startsWith('[')) && NEURALESE_HANDLE_MARKER.test(trimmed)) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed !== null && typeof parsed === 'object') {
        return { matched: true, value: rehydrateHandles(parsed, table) };
      }
    } catch { /* fall through to ordinary text handling */ }
  }
  return { matched: false };
}

/** Decode any live `NeuraleseRef` at the root or inside plain arrays/objects via `read`, leaving other values unchanged. */
export async function readDeepNeuralese(
  value: unknown,
  read: (value: unknown) => Promise<unknown>,
): Promise<unknown> {
  if (isNeuraleseRef(value)) return read(value);
  if (Array.isArray(value)) return Promise.all(value.map(item => readDeepNeuralese(item, read)));
  if (isPlainObject(value)) {
    const entries = await Promise.all(
      Object.entries(value).map(async ([key, item]) => [key, await readDeepNeuralese(item, read)] as const),
    );
    return Object.fromEntries(entries);
  }
  return value;
}
