/**
 * Node-only atomic JSONL-backed durable JIT verified-support & delayed-outcome store.
 *
 * Kept out of portable `runtime/jit.ts` so `@natlang/core` (workerd) and `@natlang/browser` never pull `node:fs`.
 * Wired into `nodePlatform()` (`platform/node.ts`) and configurable via `NATLANG_JIT_SUPPORT_STORE` or
 * `options.compiler.jit.supportStore` (opt-out: `NATLANG_JIT_SUPPORT_PERSIST=0`).
 */
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  statSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  DURABLE_SUPPORT_SCHEMA_VERSION,
  isValidDurableSupportRecord,
  parseDurableSupportStoreEnv,
  selectActiveVerifiedSupportRecords,
  type DurableJitSupportStore,
  type DurableSupportQuery,
  type DurableSupportRecord,
  type PendingCallTraceRecord,
} from './jit.js';

const LOCK_TIMEOUT_MS = 15_000;
const STALE_LOCK_MS = 30_000;
const SLEEP_ARRAY = new Int32Array(new SharedArrayBuffer(4));

function sleepSync(ms: number): void {
  const clamped = Math.max(1, Math.floor(ms));
  Atomics.wait(SLEEP_ARRAY, 0, 0, clamped);
}

function withFileLock<T>(lockPath: string, fn: () => T): T {
  mkdirSync(dirname(lockPath), { recursive: true });
  const deadline = Date.now() + LOCK_TIMEOUT_MS;
  let attempt = 0;
  while (true) {
    let acquired = false;
    try {
      const fd = openSync(lockPath, 'wx');
      acquired = true;
      try {
        writeSync(fd, `${process.pid}:${Date.now()}\n`);
      } finally {
        closeSync(fd);
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== 'EEXIST') {
        throw err;
      }
      try {
        const st = statSync(lockPath);
        if (Date.now() - st.mtimeMs > STALE_LOCK_MS) {
          try {
            unlinkSync(lockPath);
          } catch {
            // Another contender already cleaned up the stale lock.
          }
          continue;
        }
      } catch {
        // Lock disappeared between openSync and statSync; retry immediately.
        continue;
      }
      if (Date.now() >= deadline) {
        throw new Error(`Timed out waiting for FileDurableJitSupportStore lock: ${lockPath}`);
      }
      const baseMs = Math.min(20, 1 + Math.floor(attempt / 4));
      const jitterMs = Math.floor(Math.random() * 4);
      attempt += 1;
      sleepSync(baseMs + jitterMs);
      continue;
    }
    if (acquired) {
      try {
        return fn();
      } finally {
        try {
          unlinkSync(lockPath);
        } catch {
          // Ignore if already unlinked.
        }
      }
    }
  }
}

function isValidPendingTrace(raw: unknown): raw is PendingCallTraceRecord {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as Record<string, unknown>;
  if (r.schema_version !== DURABLE_SUPPORT_SCHEMA_VERSION) return false;
  if (typeof r.trace_id !== 'string' || !r.trace_id.trim()) return false;
  if (typeof r.site_id !== 'string' || !r.site_id.trim()) return false;
  if (typeof r.header_hash !== 'string') return false;
  if (typeof r.model_identity !== 'string') return false;
  if (typeof r.query_text !== 'string') return false;
  if (typeof r.default_summary !== 'string') return false;
  if (typeof r.outcome !== 'string') return false;
  if (typeof r.timestamp !== 'string' || !r.timestamp) return false;
  return true;
}

/**
 * Atomic file-backed JSONL store for durable cross-session verified JIT support records,
 * versioned domain rules, and pending call traces awaiting delayed verification.
 */
export class FileDurableJitSupportStore implements DurableJitSupportStore {
  readonly filePath: string;
  private records: DurableSupportRecord[] = [];
  private pendingTraces = new Map<string, PendingCallTraceRecord>();
  private lastMtimeMs = -1;
  private lastSize = -1;
  private lastIno = -1;

  constructor(filePath: string) {
    if (!filePath || !filePath.trim()) {
      throw new Error('FileDurableJitSupportStore requires a non-empty file path');
    }
    this.filePath = resolve(filePath.trim());
    this.reloadIfChanged();
  }

  private reloadIfChanged(): void {
    if (!existsSync(this.filePath)) {
      this.records = [];
      this.pendingTraces.clear();
      this.lastMtimeMs = -1;
      this.lastSize = -1;
      this.lastIno = -1;
      return;
    }
    let st: { mtimeMs: number; size: number; ino: number };
    try {
      st = statSync(this.filePath);
    } catch {
      return;
    }
    if (st.mtimeMs === this.lastMtimeMs && st.size === this.lastSize && st.ino === this.lastIno) {
      return;
    }
    let text = '';
    try {
      text = readFileSync(this.filePath, 'utf8');
    } catch {
      return;
    }
    const nextRecords: DurableSupportRecord[] = [];
    const nextPending = new Map<string, PendingCallTraceRecord>();
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        // Ignore any trailing/corrupt line cleanly rather than bricking startup.
        continue;
      }
      if (!parsed || typeof parsed !== 'object') continue;
      const obj = parsed as Record<string, unknown>;
      if (obj.entry_kind === 'pending_trace') {
        if (isValidPendingTrace(obj)) {
          const { entry_kind: _ignored, ...trace } = obj as Record<string, unknown>;
          nextPending.set(trace.trace_id as string, trace as unknown as PendingCallTraceRecord);
        }
        continue;
      }
      if (isValidDurableSupportRecord(obj)) {
        const { entry_kind: _ignored, ...rec } = obj as Record<string, unknown>;
        nextRecords.push(rec as unknown as DurableSupportRecord);
      }
    }
    this.records = nextRecords;
    this.pendingTraces = nextPending;
    this.lastMtimeMs = st.mtimeMs;
    this.lastSize = st.size;
    this.lastIno = st.ino;
  }

  private appendLineAtomic(payload: Record<string, unknown>, onCommitted?: () => void): void {
    const dir = dirname(this.filePath);
    mkdirSync(dir, { recursive: true });
    const lockPath = `${this.filePath}.lock`;
    withFileLock(lockPath, () => {
      this.reloadIfChanged();
      let prefix = '';
      try {
        const stBefore = statSync(this.filePath);
        if (stBefore.size > 0) {
          const fd = openSync(this.filePath, 'r');
          try {
            const tail = Buffer.allocUnsafe(1);
            const bytesRead = readSync(fd, tail, 0, 1, stBefore.size - 1);
            if (bytesRead === 1 && tail[0] !== 0x0a) {
              prefix = '\n';
            }
          } finally {
            closeSync(fd);
          }
        }
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
          throw err;
        }
      }
      const line = `${prefix}${JSON.stringify(payload)}\n`;
      appendFileSync(this.filePath, line, { encoding: 'utf8', flag: 'a' });
      onCommitted?.();
      try {
        const st = statSync(this.filePath);
        this.lastMtimeMs = st.mtimeMs;
        this.lastSize = st.size;
        this.lastIno = st.ino;
      } catch {
        this.lastMtimeMs = -1;
        this.lastSize = -1;
        this.lastIno = -1;
      }
    });
  }

  append(record: DurableSupportRecord): void {
    const copy: DurableSupportRecord = { ...record };
    this.appendLineAtomic({ entry_kind: 'support_record', ...copy }, () => {
      this.records.push(copy);
    });
  }

  loadVerified(query: DurableSupportQuery): DurableSupportRecord[] {
    this.reloadIfChanged();
    return selectActiveVerifiedSupportRecords(this.records, query);
  }

  allRecords(): DurableSupportRecord[] {
    this.reloadIfChanged();
    return this.records.map(r => ({ ...r }));
  }

  recordPendingTrace(trace: PendingCallTraceRecord): void {
    const copy: PendingCallTraceRecord = { ...trace };
    this.appendLineAtomic({ entry_kind: 'pending_trace', ...copy }, () => {
      this.pendingTraces.set(copy.trace_id, copy);
    });
  }

  getPendingTrace(traceId: string): PendingCallTraceRecord | undefined {
    this.reloadIfChanged();
    const hit = this.pendingTraces.get(traceId);
    return hit ? { ...hit } : undefined;
  }

  resolveRuleRevision(siteId: string, ruleId: string, modelIdentity?: string): DurableSupportRecord | undefined {
    this.reloadIfChanged();
    let best: { idx: number; rev: number; rec: DurableSupportRecord } | undefined;
    for (let idx = 0; idx < this.records.length; idx += 1) {
      const rec = this.records[idx]!;
      if (rec.rule_id !== ruleId) continue;
      if (rec.site_id !== siteId && rec.site_id !== '*') continue;
      if (modelIdentity && rec.model_identity !== modelIdentity) continue;
      const rev = rec.revision ?? 0;
      if (!best || rev > best.rev || (rev === best.rev && idx > best.idx)) {
        best = { idx, rev, rec };
      }
    }
    return best ? { ...best.rec } : undefined;
  }
}

/** Open an atomic JSONL durable JIT support store at `filePath`. */
export function openFileDurableJitSupportStore(filePath: string): FileDurableJitSupportStore {
  return new FileDurableJitSupportStore(filePath);
}

/**
 * Resolve the Node file-backed durable JIT support store from an explicit path or `NATLANG_JIT_SUPPORT_STORE`,
 * honoring opt-out `NATLANG_JIT_SUPPORT_PERSIST=0`.
 */
export function resolveNodeJitSupportStore(
  explicitPath?: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): FileDurableJitSupportStore | undefined {
  const cfg = parseDurableSupportStoreEnv(env);
  if (!cfg.persist) return undefined;
  const target = explicitPath?.trim() || cfg.storePath;
  if (!target) return undefined;
  return openFileDurableJitSupportStore(target);
}
