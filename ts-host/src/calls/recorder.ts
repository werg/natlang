/**
 * Recording one call (§3): the kernel opens a `CallCapture` when a call starts, feeds it inputs, effects and the
 * outcome, and the capture writes one `natlang.calls/1` record to the runtime's store when the call ends. Recording
 * never fails a call: a store error is reported once per store and dropped.
 */
import { hexDigest } from '../native/hash.js';
import { aggregateDecisionUsage, decisionUsageTrace } from '../protocol/decision-usage.js';
import { graphCustodyDigest } from './graph-custody.js';
import { dataEntries, inputFeatures, snapshot } from './snapshot.js';
import { approachHash } from './normalize.js';
import { CALLS_VERSION, type CallRecord, type CallStoreSettings, type CaseStats, type CompilationRow, type DefinitionIdentity,
  type CodeRevisionRecord, type EffectRecord, type ExecutorKind, type FolderRecord, type ValueRef } from '../native/call-records.js';
import type { ItemRecord } from '../runtime/loader.js';

/** What the runtime needs of a call store. `CallStore` (Node) implements it; tests may pass their own. */
export interface CallStoreLike {
  settings(): CallStoreSettings;
  /** Exact evidence of an unfinished call; a durable store may acknowledge it asynchronously. */
  checkpointRequired?: boolean;
  checkpoint?(callId: string, state: Record<string, unknown>, blobs: ReadonlyMap<string,string>, events?: string): void | Promise<void>;
  record(record: CallRecord, blobs: ReadonlyMap<string, string>, events?: string): void;
  /** Note that a call started (shown as running until its record arrives). */
  begin?(row: Parameters<import('./store.js').CallStore['begin']>[0]): void;
  /** The trace events so far of a running call. */
  progress?(callId: string, events: string): void;
  version(): number;
  currentCompilation(definitionKey: string): (CompilationRow & { cases: CaseStats[] }) | undefined;
  caseServed(caseHash: string, callId: string, handedOff: boolean): void;
  enqueue(kind: 'audit' | 'shadow', caseHash: string, callId: string): void;
  /** Attach independent evidence to a recorded call (an evaluation score, a judge's verdict, user feedback). */
  annotate?(callId: string, kind: string, value: unknown, source?: string, pin?: boolean): void;
  /** Drop the row of a call that started and will not be recorded (a tier attempt that declined before running). */
  discard?(callId: string): void;
  /** Iteration statistics kept with the machine's records, so iterateOn sites learn across processes. */
  iterationStatistics?(): import('../runtime/iterate.js').IterationStatisticsStore;
  /** Refinement verdicts kept with the machine's records (native/refinement.ts `VerdictCache`). */
  refinementVerdicts?(): import('../native/refinement.js').VerdictCache;
}

const reported = new WeakSet<object>();
/** Report a store failure once per store; recording must not fail calls. */
export function reportStoreFailure(store: object, error: unknown): void {
  if (reported.has(store)) return;
  reported.add(store);
  console.warn(`natlang: call recording failed and is skipped for this store: ${error instanceof Error ? error.message : String(error)}`);
}

/** The revision key compilations are stored under: what ran, as run (instructions and contract). */
export function definitionKey(definition: { id: string; body: string; params: unknown; returns: string; types: unknown;
  subtype: string; readout?: string; declaredParameters?: true }): string {
  return hexDigest(JSON.stringify({ id: definition.id, body: definition.body, params: definition.params, returns: definition.returns,
    types: definition.types, subtype: definition.subtype, readout: definition.readout ?? null, ...(definition.declaredParameters ? { declaredParameters: true } : {}) })).slice(0, 32);
}

/** The hash of a context's interface: what a case may call, by name, kind and revision. */
export function interfaceHash(codebase: Record<string, unknown>): string {
  const entries: string[] = [];
  const visit = (level: Record<string, ItemRecord>, prefix: string) => {
    for (const [name, item] of Object.entries(level)) {
      if (!item || typeof item !== 'object' || !('kind' in item)) continue;
      if (item.kind === 'namespace') { visit(item.codebase, `${prefix}${name}.`); continue; }
      entries.push(`${prefix}${name}=${item.kind}@${item.revision}`);
      visit(item.codebase, `${prefix}${name}/`);
    }
  };
  visit(codebase as Record<string, ItemRecord>, '');
  return hexDigest(entries.sort().join('\n')).slice(0, 32);
}

/** Exclusion patterns from `recording.exclude`: a definition source glob, or `definitionName.argument`. */
export function excluded(patterns: readonly string[] | undefined, definition: { name: string; source: string | null }, argument?: string): boolean {
  if (!patterns?.length) return false;
  const glob = (pattern: string) => new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\u0000')
    .replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*').replace(/\?/g, '.')}$`);
  return patterns.some(pattern => {
    if (definition.source && glob(pattern).test(definition.source)) return true;
    if (argument === undefined) return false;
    return pattern === `${definition.name}.${argument}` || (definition.source !== null && pattern === `${definition.source}:${argument}`);
  });
}

type Pending = { service: string; method: string; args: ValueRef; by: 'agent' | 'crisp'; order: number; seq?: number; graph_order?: number };

/** The record of one running call. */
export class CallCapture {
  readonly blobs = new Map<string, string>();
  readonly effects: EffectRecord[] = [];
  private readonly pending: Pending[] = [];
  private order = 0;
  private readonly started = Date.now();
  private readonly startedAt = new Date().toISOString();
  inputs: Record<string, ValueRef> = {};
  captures: Record<string, ValueRef> = {};
  captureWrites: { name: string; after: ValueRef }[] = [];
  features: Record<string, string | number | boolean> = {};
  /** Exact host inputs by name, for features and dispatch. */
  hostInputs: Record<string, unknown> = {};
  executor: CallRecord['executor'];
  auditOf: string | null = null;
  folder: FolderRecord | null = null;

  constructor(readonly store: CallStoreLike, readonly settings: CallStoreSettings, readonly base: {
    callId: string; parentCallId: string | null; parentActionIndex: number | null; taskId: string; programId: string | null;
    /** A root run's logical name (several runs share it; each has its own call ID). */
    runLabel?: string | null;
    checkpoints?: boolean;
    buildHash: string | null; programRoot: string | null; definition: DefinitionIdentity;
    model: { id: string | null; revision: string | null }; exclude?: readonly string[] }) {
    this.executor = { kind: 'agent', model_id: base.model.id, model_revision: base.model.revision };
  }

  /** Tell the store the call is running. */
  announce(): void {
    try {
      const definition = this.base.definition;
      this.store.begin?.({ callId: this.base.callId, parentCallId: this.base.parentCallId, parentActionIndex: this.base.parentActionIndex,
        taskId: this.base.taskId, programId: this.base.programId, programRoot: this.base.programRoot,
        ...(this.base.runLabel ? { runLabel: this.base.runLabel } : {}),
        definition: { id: definition.id, name: definition.name, source: definition.source, key: definition.key, interface: definition.interface,
          site: definition.site }, modelId: this.base.model.id, startedAt: this.startedAt, auditOf: this.auditOf });
      this.announced = true;
      this.backgroundCheckpoint();
    } catch (error) { reportStoreFailure(this.store, error); }
  }

  /** The call ends without a record: its row of a running call is removed (a strict tier attempt that declined). */
  discard(): void {
    if (this.watcher) clearInterval(this.watcher);
    try { this.store.discard?.(this.base.callId); } catch (error) { reportStoreFailure(this.store, error); }
  }

  private watcher?: ReturnType<typeof setInterval>;
  private checkpointOrdinal = 0;
  private announced = false;
  private eventSource?: () => readonly Record<string,unknown>[];
  /** The last exact observation, explicitly not a completed record. */
  checkpoint(): void | Promise<void> {
    if (!this.announced || this.base.checkpoints === false || !this.store.checkpoint) return;
    const state = {version:'natlang.call-checkpoint/1',ordinal:this.checkpointOrdinal++,
      call_id:this.base.callId,parent_call_id:this.base.parentCallId,parent_action_index:this.base.parentActionIndex,
      task_id:this.base.taskId,program_id:this.base.programId,program_root:this.base.programRoot,
      definition:this.base.definition,executor:{...this.executor},started_at:this.startedAt,
      inputs:{...this.inputs},captures:{...this.captures},effects:this.completedEffects(),
      capture_writes:[...this.captureWrites],pending_effects:this.pending.map(row=>({...row}))};
    const events=this.eventSource?.();
    try {
      const persisted=this.store.checkpoint(this.base.callId,state,new Map(this.blobs),
        events?.length ? events.map(event=>JSON.stringify(event)).join('\n')+'\n' : undefined);
      if(persisted) return persisted.catch(error=>{
        if(this.store.checkpointRequired) throw error;
        reportStoreFailure(this.store,error);
      });
    } catch(error){
      if(this.store.checkpointRequired) throw error;
      reportStoreFailure(this.store,error);
    }
  }
  private backgroundCheckpoint(): void {
    try { const pending=this.checkpoint(); if(pending) void pending.catch(error=>reportStoreFailure(this.store,error)); }
    catch(error){reportStoreFailure(this.store,error);}
  }
  /** While the call runs, write its trace events so far every `intervalMs`, so a long call can be inspected live. */
  watch(events: () => readonly Record<string, unknown>[], intervalMs = 30_000): void {
    if(this.watcher)clearInterval(this.watcher);
    this.watcher=undefined;
    this.eventSource = events;
    this.backgroundCheckpoint();
    if (!this.store.progress) return;
    let written = 0;
    this.watcher = setInterval(() => {
      const current = events();
      if (current.length === written) return;
      written = current.length;
      try { this.store.progress!(this.base.callId, current.map(event => JSON.stringify(event)).join('\n') + '\n'); }
      catch (error) { reportStoreFailure(this.store, error); }
    }, intervalMs);
    (this.watcher as { unref?: () => void }).unref?.();
  }

  /** Snapshot a value into this record's blobs. */
  ref(value: unknown, excludedValue = false): ValueRef {
    const taken = snapshot(value, this.settings.maxValueBytes, excludedValue);
    if (taken.text !== undefined && taken.ref.complete) this.blobs.set(taken.ref.hash, taken.text);
    return taken.ref;
  }

  setInputs(values: Record<string, unknown>, captures: Record<string, unknown> = {}): void {
    const definition = { name: this.base.definition.name, source: this.base.definition.source };
    const observedDescriptors={...Object.getOwnPropertyDescriptors(captures),...Object.getOwnPropertyDescriptors(values)};
    this.hostInputs = Object.fromEntries(Object.entries(observedDescriptors).filter(([,item])=>item.enumerable&&Object.hasOwn(item,'value')).map(([name,item])=>[name,item.value]));
    const refs=(record:Record<string,unknown>):Record<string,ValueRef>=>Object.fromEntries(Object.entries(Object.getOwnPropertyDescriptors(record))
      .filter(([,item])=>item.enumerable).map(([name,item])=>[name,Object.hasOwn(item,'value')
        ?this.ref(item.value,excluded(this.base.exclude,definition,name))
        :{complete:false,reason:excluded(this.base.exclude,definition,name)?'excluded':'nonportable'}]));
    this.inputs=refs(values);this.captures=refs(captures);
    const visible = Object.fromEntries(dataEntries(this.hostInputs).filter(([name]) => !excluded(this.base.exclude, definition, name)));
    try { this.features = inputFeatures(visible); } catch { this.features = {}; }
    this.backgroundCheckpoint();
  }

  /**
   * A directory reducer's folder as it was when the call started: each file's text by hash, so a replay can rebuild it.
   * A folder larger than sixteen value bounds is recorded by its listing only.
   */
  setFolderInput(folder: { listFiles(path?: string): { path: string; bytes: number }[]; readBytesSync(path: string): Uint8Array }): void {
    try {
      const listing = folder.listFiles('');
      const total = listing.reduce((sum, entry) => sum + entry.bytes, 0);
      if (total > 16 * this.settings.maxValueBytes) {
        this.inputs.folder = { complete: false, reason: 'oversize', type: 'Folder', bytes: total,
          preview: listing.slice(0, 20).map(entry => entry.path).join(', ') };
        return;
      }
      const decoder = new TextDecoder('utf-8', { fatal: true });
      const files: Record<string, ValueRef> = {};
      for (const entry of listing) {
        const bytes = folder.readBytesSync(entry.path);
        let text: string;
        try { text = decoder.decode(bytes); } catch { files[entry.path] = { complete: false, reason: 'nonportable', type: 'bytes', bytes: bytes.byteLength }; continue; }
        files[entry.path] = this.ref(text);
      }
      this.inputs.folder = this.ref({ $folder: files });
    } catch (error) {
      this.inputs.folder = { complete: false, reason: 'nonportable', type: 'Folder', preview: error instanceof Error ? error.message : String(error) };
    }
  }

  /** One recording-services event (`native/effects.ts`), with its exact arguments and result. */
  effect(event: { phase: 'requested' | 'completed' | 'failed'; service: string; method: string; exact?: { args?: unknown[]; result?: unknown; async?: boolean };
    error?: string; seq?: number; graph_order?: number }, by: 'agent' | 'crisp' = 'agent'): void | Promise<void> {
    if (event.phase === 'requested') {
      this.pending.push({ service: event.service, method: event.method, args: this.ref(event.exact?.args ?? []), by, order: this.order++, seq: event.seq, graph_order: event.graph_order });
      this.backgroundCheckpoint();
      return;
    }
    const index = event.seq !== undefined ? this.pending.findIndex(item => item.seq === event.seq) :
      this.pending.findIndex(item => item.service === event.service && item.method === event.method);
    const started = index >= 0 ? this.pending.splice(index, 1)[0]! :
      { service: event.service, method: event.method, args: this.ref([]), by, order: this.order++ };
    const { seq: _seq, ...effect } = started as Pending;
    this.effects.push({ ...effect, ...(event.phase === 'completed' ? { result: this.ref(event.exact?.result) } : { error: event.error ?? 'failed' }),
      ...(event.exact?.async !== undefined ? { async: event.exact.async } : {}) });
    if (event.exact?.async) return this.checkpoint();
    this.backgroundCheckpoint();
  }

  /** Effects that completed so far, in the order they started. */
  completedEffects(by?: 'agent' | 'crisp'): EffectRecord[] {
    return this.effects.filter(effect => !by || effect.by === by).sort((a, b) => a.order - b.order);
  }

  /** Write the record. Never throws. */
  finish(result: { outcome: string; detail: string; output?: unknown; hasOutput: boolean; events: readonly Record<string, unknown>[]; graphChildren?: string[] }): CallRecord | undefined {
    if (this.watcher) clearInterval(this.watcher);
    try {
      const events = result.events;
      const actions = events.filter(event => event.kind === 'action' && event.name === 'eval').map(event => {
        const code = (event.arguments as Record<string, unknown> | undefined)?.code;
        return { code: typeof code === 'string' ? code : JSON.stringify(code ?? null), ok: !['error', 'rejected'].includes(String(event.outcome)) };
      });
      const evals = actions.map(action => action.code);
      // The final decision may aggregate or reuse scores; only actual scorer operations count as requests.
      // Keep reading older traces whose only evidence was the final decision summary.
      const scoringEvents = events.filter(event => event.kind === 'decision_request' && ['end', 'error'].includes(String(event.phase)));
      const hasScoringEvents = events.some(event => event.kind === 'decision_request');
      const decisions = hasScoringEvents ? scoringEvents :
        events.filter(event => event.kind === 'decision_readout' && event.phase === 'scored');
      const requests = [...events.filter(event => event.kind === 'model_request' && event.phase === 'end'), ...decisions];
      const scoring = decisionUsageTrace(aggregateDecisionUsage(decisions.map(event => ({
        prompt_tokens: typeof event.prompt_tokens === 'number' ? event.prompt_tokens : undefined,
        work: { requests: typeof event.physical_requests === 'number' ? event.physical_requests : undefined,
          completion_tokens: typeof event.completion_tokens === 'number' ? event.completion_tokens : undefined }
      }))));
      const definition = this.base.definition;
      const output = result.hasOutput ? this.ref(result.output,
        excluded(this.base.exclude, { name: definition.name, source: definition.source }, 'return')) : null;
      const effects = [...this.effects, ...this.pending.map(({ seq: _seq, ...item }) => ({ ...item, error: 'did not finish' }))].sort((a, b) => a.order - b.order);
      const record: CallRecord = {
        version: CALLS_VERSION, call_id: this.base.callId, parent_call_id: this.base.parentCallId,
        parent_action_index: this.base.parentActionIndex, task_id: this.base.taskId, program_id: this.base.programId,
        ...(this.base.runLabel ? { run_label: this.base.runLabel } : {}),
        build_hash: this.base.buildHash, program_root: this.base.programRoot, definition, executor: this.executor,
        inputs: this.inputs, captures: this.captures, capture_writes: this.captureWrites, output,
        outcome: result.outcome, detail: result.detail.slice(0, 4000), started_at: this.startedAt, ended_at: new Date().toISOString(),
        ...(result.graphChildren ? { graph_custody: { schema: 'natlang.call-graph-chronology/1' as const,
          task_id: this.base.taskId, child_call_ids: result.graphChildren,
          sha256: graphCustodyDigest(this.base.taskId, this.base.callId, this.base.parentCallId, result.graphChildren, effects) } } : {}),
        effects,
        folder: this.folder,
        ...(result.outcome === 'done' ? codeRevisions(events, text => this.ref(text)) : {}),
        approach: { evals, hash: this.executor.kind === 'agent' && result.outcome === 'done' ? approachHash(actions.filter(action => action.ok).map(action => action.code), this.hostInputs) : null },
        cost: { model_requests: requests.length, turns: requests.length, evals: evals.length, wall_ms: Date.now() - this.started,
          tokens_in: requests.reduce((sum, event) => sum + (Number(event.prompt_tokens) || 0), 0),
          tokens_out: requests.reduce((sum, event) => sum + (Number(event.completion_tokens) || 0), 0),
          ...(decisions.length ? { scoring: { requests: scoring.physical_requests, tokens_in: scoring.prompt_tokens,
            tokens_out: scoring.completion_tokens } } : {}) },
        features: this.features, audit_of: this.auditOf, events: null };
      this.store.record(record, this.blobs, events.length ? events.map(event => JSON.stringify(event)).join('\n') + '\n' : undefined);
      return record;
    } catch (error) { reportStoreFailure(this.store, error); return undefined; }
  }
}

/** The `code_revision` trace events of a call (native/runtime.ts functionTool), as its record's `code_revisions`. */
function codeRevisions(events: readonly Record<string, unknown>[], ref: (text: string) => ValueRef): { code_revisions?: CodeRevisionRecord[] } {
  const revisions = events.filter(event => event.kind === 'code_revision' && typeof event.text === 'string').map(event => ({
    function: String(event.function), source: String(event.source), revision: Number(event.revision),
    originalHash: String(event.originalHash), effectiveHash: String(event.effectiveHash), patchedHash: String(event.patchedHash),
    patch: event.patch as CodeRevisionRecord['patch'], after: ref(event.text as string) }));
  return revisions.length ? { code_revisions: revisions } : {};
}

export type { ExecutorKind };
