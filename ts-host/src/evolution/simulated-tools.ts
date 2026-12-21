/**
 * Tier-2 Lightweight Stateful Simulated Enterprise Tools for `knowledge-operations`.
 *
 * Holds privileged hidden ground-truth JSON state strictly OUTSIDE the agent's sandbox workspace
 * so the agent cannot read or tamper with the underlying state files directly. Exposes clean
 * JS/TS callable tool endpoints (`list`, `query`, `update`, `create`, `auditLog`, `invoke`)
 * backed by deterministic JSON-state transitions AND an optional LLM-backed simulator
 * (`modelDriver`) conditioned on the hidden state + natural-language `simulationPolicy` for
 * open-ended enterprise endpoints (CRM, ERP, ticketing, invoicing, policy portals).
 *
 * Records an immutable action audit log (`getAuditLog()`, `getFinalState()`) so task verifiers
 * grade against actual hidden final state rather than agent self-reports.
 */
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import type { ModelDriver } from '../runtime/runtime.js';

export type SimulatedServiceKind =
  | 'crm'
  | 'erp'
  | 'ticketing'
  | 'invoicing'
  | 'policy_portal'
  | 'custom';

export type SimulatedEndpointContext = {
  service: string;
  endpoint: string;
  state: Record<string, unknown>;
  params: Record<string, unknown>;
};

export type SimulatedEndpointSpec = {
  description?: string;
  /** `'deterministic'` runs `handler`; `'model'` invokes the optional `modelDriver` conditioned on hidden state. */
  mode?: 'deterministic' | 'model';
  /** Natural-language policy guiding how a model-simulated endpoint responds and transitions state. */
  policy?: string;
  /** Optional deterministic handler for crisp endpoints; may mutate `ctx.state` or return `{ response, statePatch }`. */
  handler?: (
    ctx: SimulatedEndpointContext,
  ) =>
    | Promise<{ response: unknown; statePatch?: Record<string, unknown> | null } | unknown>
    | { response: unknown; statePatch?: Record<string, unknown> | null }
    | unknown;
};

export type SimulatedServiceSpec = {
  /** Service namespace mounted into `services` (e.g. `"crm"`, `"invoicing"`, `"tickets"`, `"erp"`, `"policyPortal"`). */
  name: string;
  /** Optional enterprise system category for diagnostics and defaults. */
  kind?: SimulatedServiceKind;
  /** Human-readable description of this enterprise service and its collections. */
  description?: string;
  /** Initial hidden ground-truth JSON state keyed by collection/table name. */
  initialState: Record<string, unknown>;
  /** Optional named endpoints (deterministic handlers or model-backed open-ended endpoints). */
  endpoints?: Record<string, SimulatedEndpointSpec>;
  /** Allow open-ended `invoke(endpoint, params)` calls to use `modelDriver` conditioned on hidden state. */
  allowModelSimulation?: boolean;
  /** Natural-language policy instructions for model-simulated endpoints (policy is natural language). */
  simulationPolicy?: string;
  /** Record fields that agents are forbidden from modifying via `update` (e.g. `['createdAt', 'approvedBy']`). */
  readOnlyFields?: readonly string[];
  /** Primary identifier field for array collections (defaults to `'id'`). */
  idField?: string;
};

export type SimulatedServicesConfig = {
  services: readonly SimulatedServiceSpec[];
  /** Optional snapshot file path strictly OUTSIDE `workspaceRoot` where final hidden state + audit log are written. */
  stateSnapshotPath?: string;
  /** Optional model driver backing open-ended LLM-simulated enterprise endpoints. */
  modelDriver?: ModelDriver;
};

export type SimulatedServicesInput =
  | SimulatedServicesConfig
  | readonly SimulatedServiceSpec[]
  | Record<string, Omit<SimulatedServiceSpec, 'name'> & { name?: string }>;

export type AuditLogEntry = {
  readonly seq: number;
  readonly timestamp: string;
  readonly service: string;
  readonly operation: string;
  readonly collection?: string;
  readonly targetId?: string;
  readonly args: Record<string, unknown>;
  readonly ok: boolean;
  readonly before?: unknown;
  readonly after?: unknown;
  readonly error?: string;
  readonly simulatedByModel?: boolean;
};

export type ListOptions = {
  where?: Record<string, unknown>;
  limit?: number;
  offset?: number;
};

export type QueryCriteria =
  | string
  | {
      id?: string;
      where?: Record<string, unknown>;
      search?: string;
      limit?: number;
      [field: string]: unknown;
    };

export type UpdateOptions = {
  create?: boolean;
  upsert?: boolean;
  delete?: boolean;
};

export type AuditLogFilter = {
  service?: string;
  collection?: string;
  operation?: string;
  limit?: number;
};

export type SimulatedServiceClient = {
  readonly serviceName: string;
  readonly kind: SimulatedServiceKind;
  readonly collections: () => string[];
  readonly list: (
    collection: string,
    filter?: Record<string, unknown> | ListOptions,
  ) => Promise<unknown[]>;
  readonly query: (collection: string, criteria?: QueryCriteria) => Promise<unknown[]>;
  readonly update: (
    collection: string,
    idOrFilter: string | Record<string, unknown>,
    patch?: Record<string, unknown>,
    options?: UpdateOptions,
  ) => Promise<{
    ok: true;
    action: 'updated' | 'created' | 'deleted';
    collection: string;
    id: string;
    before: unknown;
    after: unknown;
  }>;
  readonly create: (
    collection: string,
    record: Record<string, unknown>,
  ) => Promise<{
    ok: true;
    action: 'created';
    collection: string;
    id: string;
    before: null;
    after: unknown;
  }>;
  readonly auditLog: (filter?: Omit<AuditLogFilter, 'service'>) => Promise<readonly AuditLogEntry[]>;
  readonly invoke: (endpoint: string, params?: Record<string, unknown>) => Promise<unknown>;
  readonly [customEndpoint: string]: unknown;
};

export type SimulatedToolsHostOptions = {
  /** Agent sandbox workspace root. Used to enforce that hidden state snapshots NEVER live inside it. */
  workspaceRoot?: string;
  /** Optional model driver (or lazy resolver) for open-ended LLM-backed enterprise endpoints. */
  modelDriver?: ModelDriver | (() => ModelDriver | undefined);
  /** Optional observer invoked after every tool call (for trajectory/action telemetry). */
  onAction?: (entry: AuditLogEntry) => void;
};

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const CORE_CLIENT_METHODS = new Set([
  'serviceName',
  'kind',
  'collections',
  'list',
  'query',
  'update',
  'create',
  'auditLog',
  'invoke',
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === null || proto === Object.prototype;
}

function deepClone<T>(value: T): T {
  return structuredClone(value);
}

function deepFreeze<T>(value: T): T {
  if (!value || typeof value !== 'object') return value;
  if (Object.isFrozen(value)) return value;
  if (Array.isArray(value)) {
    for (const item of value) deepFreeze(item);
  } else {
    for (const val of Object.values(value as Record<string, unknown>)) {
      deepFreeze(val);
    }
  }
  return Object.freeze(value);
}

function assertSafeObjectKeys(obj: Record<string, unknown>, contextLabel: string): void {
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw new Error(`Forbidden property key "${key}" in ${contextLabel}; use ordinary JSON data keys.`);
    }
  }
}

export function assertPathOutsideWorkspace(targetPath: string, workspaceRoot?: string): string {
  const resolvedTarget = resolve(targetPath);
  if (!workspaceRoot) return resolvedTarget;
  const resolvedWorkspace = resolve(workspaceRoot);
  const rel = relative(resolvedWorkspace, resolvedTarget);
  const insideWorkspace = rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
  if (insideWorkspace) {
    throw new Error(
      `Simulated enterprise tool state path "${resolvedTarget}" must lie outside agent workspaceRoot "${resolvedWorkspace}" so the agent cannot read or tamper with ground-truth state.`,
    );
  }
  return resolvedTarget;
}

export function normalizeSimulatedServicesConfig(input: SimulatedServicesInput): SimulatedServicesConfig {
  if (Array.isArray(input)) {
    return { services: input };
  }
  if (isPlainObject(input) && Array.isArray((input as SimulatedServicesConfig).services)) {
    return input as SimulatedServicesConfig;
  }
  if (isPlainObject(input)) {
    const services: SimulatedServiceSpec[] = [];
    for (const [key, spec] of Object.entries(input)) {
      if (!isPlainObject(spec)) {
        throw new Error(`Invalid simulated service spec for "${key}": expected an object with initialState.`);
      }
      services.push({
        ...(spec as Omit<SimulatedServiceSpec, 'name'>),
        name: typeof spec.name === 'string' && spec.name.trim() ? spec.name.trim() : key,
      });
    }
    return { services };
  }
  throw new Error('simulatedServices must be a config object, service array, or service map.');
}

function matchesWhere(record: unknown, where: Record<string, unknown>): boolean {
  if (!isPlainObject(record)) return false;
  for (const [key, expected] of Object.entries(where)) {
    const actual = record[key];
    if (isPlainObject(expected)) {
      if ('$eq' in expected && actual !== expected.$eq) return false;
      if ('$ne' in expected && actual === expected.$ne) return false;
      if ('$in' in expected && Array.isArray(expected.$in) && !expected.$in.includes(actual)) return false;
      if ('$gt' in expected && !(typeof actual === 'number' && typeof expected.$gt === 'number' && actual > expected.$gt)) return false;
      if ('$gte' in expected && !(typeof actual === 'number' && typeof expected.$gte === 'number' && actual >= expected.$gte)) return false;
      if ('$lt' in expected && !(typeof actual === 'number' && typeof expected.$lt === 'number' && actual < expected.$lt)) return false;
      if ('$lte' in expected && !(typeof actual === 'number' && typeof expected.$lte === 'number' && actual <= expected.$lte)) return false;
      if ('$contains' in expected) {
        const needle = String(expected.$contains ?? '').toLowerCase();
        if (!String(actual ?? '').toLowerCase().includes(needle)) return false;
      }
      continue;
    }
    if (actual !== expected) return false;
  }
  return true;
}

function matchesSearch(record: unknown, needle: string): boolean {
  const lower = needle.trim().toLowerCase();
  if (!lower) return true;
  try {
    return JSON.stringify(record).toLowerCase().includes(lower);
  } catch {
    return String(record).toLowerCase().includes(lower);
  }
}

function extractJsonObject(rawText: string): Record<string, unknown> {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1]!.trim() : trimmed;
  try {
    const parsed = JSON.parse(candidate);
    if (isPlainObject(parsed)) return parsed;
  } catch {
    // Fall through to first-brace extraction.
  }
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start >= 0 && end > start) {
    const parsed = JSON.parse(candidate.slice(start, end + 1));
    if (isPlainObject(parsed)) return parsed;
  }
  throw new Error('Model-backed simulated tool response must be a JSON object with { "response": ..., "statePatch"?: ... }.');
}

type InternalServiceRecord = {
  spec: SimulatedServiceSpec;
  kind: SimulatedServiceKind;
  idField: string;
  readOnlyFields: Set<string>;
  state: Record<string, unknown>;
};

export class SimulatedEnterpriseToolHost {
  readonly #workspaceRoot?: string;
  readonly #stateSnapshotPath?: string;
  readonly #services = new Map<string, InternalServiceRecord>();
  readonly #initialSpecs: readonly SimulatedServiceSpec[];
  readonly #auditLog: AuditLogEntry[] = [];
  readonly #onAction?: (entry: AuditLogEntry) => void;
  #modelDriver?: ModelDriver | (() => ModelDriver | undefined);
  #seq = 0;

  constructor(configInput: SimulatedServicesInput, options: SimulatedToolsHostOptions = {}) {
    const config = normalizeSimulatedServicesConfig(configInput);
    this.#workspaceRoot = options.workspaceRoot ? resolve(options.workspaceRoot) : undefined;
    this.#stateSnapshotPath = config.stateSnapshotPath
      ? assertPathOutsideWorkspace(config.stateSnapshotPath, this.#workspaceRoot)
      : undefined;
    this.#modelDriver = options.modelDriver ?? config.modelDriver;
    this.#onAction = options.onAction;
    this.#initialSpecs = config.services.map((spec) => ({
      ...spec,
      initialState: deepClone(spec.initialState),
    }));
    this.#loadInitialState();
  }

  #loadInitialState(): void {
    this.#services.clear();
    for (const spec of this.#initialSpecs) {
      const name = spec.name.trim();
      if (!name) {
        throw new Error('Simulated service name must be a non-empty string.');
      }
      if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)) {
        throw new Error(`Simulated service name "${name}" must be a valid JS identifier (e.g. "crm", "invoicing", "policyPortal").`);
      }
      if (this.#services.has(name)) {
        throw new Error(`Duplicate simulated service name "${name}".`);
      }
      if (!isPlainObject(spec.initialState)) {
        throw new Error(`Simulated service "${name}" initialState must be a plain JSON object.`);
      }
      this.#services.set(name, {
        spec,
        kind: spec.kind ?? 'custom',
        idField: spec.idField ?? 'id',
        readOnlyFields: new Set(spec.readOnlyFields ?? []),
        state: deepClone(spec.initialState),
      });
    }
  }

  /** Attach or update the model driver used for open-ended LLM-backed enterprise endpoints. */
  setModelDriver(driver: ModelDriver | (() => ModelDriver | undefined) | undefined): void {
    this.#modelDriver = driver;
  }

  #resolveModelDriver(): ModelDriver | undefined {
    if (!this.#modelDriver) return undefined;
    if (typeof this.#modelDriver === 'function' && this.#modelDriver.length === 0) {
      // Distinguish a zero-arg lazy getter from a ModelDriver (which takes `(request, signal?, options?)`).
      const candidate = this.#modelDriver as (() => ModelDriver | undefined) & { decide?: unknown; neuraleseRuntime?: unknown };
      if (!candidate.decide && !candidate.neuraleseRuntime) {
        try {
          const maybe = candidate();
          if (typeof maybe === 'function') return maybe;
        } catch {
          // Treat as direct ModelDriver below.
        }
      }
    }
    return this.#modelDriver as ModelDriver;
  }

  /** Reset all hidden ground-truth states back to their exact initial baseline and clear the audit log. */
  reset(): void {
    this.#auditLog.length = 0;
    this.#seq = 0;
    this.#loadInitialState();
  }

  listServices(): string[] {
    return [...this.#services.keys()];
  }

  /** Immutable, deeply frozen snapshot of ALL hidden ground-truth service states for verifier grading. */
  getFinalState(): Record<string, Record<string, unknown>> {
    const out: Record<string, Record<string, unknown>> = {};
    for (const [name, rec] of this.#services.entries()) {
      out[name] = deepClone(rec.state);
    }
    return deepFreeze(out);
  }

  /** Immutable, deeply frozen snapshot of one service's hidden state. */
  getServiceState(serviceName: string): Record<string, unknown> {
    const rec = this.#requireService(serviceName);
    return deepFreeze(deepClone(rec.state));
  }

  /** Immutable snapshot of the recorded action audit log. */
  getAuditLog(filter?: AuditLogFilter): readonly AuditLogEntry[] {
    let entries = this.#auditLog.slice();
    if (filter?.service) {
      entries = entries.filter((e) => e.service === filter.service);
    }
    if (filter?.collection) {
      entries = entries.filter((e) => e.collection === filter.collection);
    }
    if (filter?.operation) {
      entries = entries.filter((e) => e.operation === filter.operation);
    }
    if (typeof filter?.limit === 'number' && Number.isFinite(filter.limit) && filter.limit >= 0) {
      entries = entries.slice(-Math.floor(filter.limit));
    }
    return deepFreeze(deepClone(entries));
  }

  /** Persist hidden final state + audit log to a file strictly outside `workspaceRoot` for external verifiers. */
  writeStateSnapshot(targetPath?: string): string {
    const chosen = targetPath ?? this.#stateSnapshotPath;
    if (!chosen) {
      throw new Error('No stateSnapshotPath configured; pass a targetPath outside workspaceRoot.');
    }
    const safePath = assertPathOutsideWorkspace(chosen, this.#workspaceRoot);
    mkdirSync(dirname(safePath), { recursive: true });
    const payload = JSON.stringify(
      {
        schema: 'natlang.simulated-enterprise-state/1',
        updatedAt: new Date().toISOString(),
        services: this.getFinalState(),
        auditLog: this.getAuditLog(),
      },
      null,
      2,
    );
    const tmpPath = `${safePath}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(tmpPath, payload, 'utf8');
    renameSync(tmpPath, safePath);
    return safePath;
  }

  get stateSnapshotPath(): string | undefined {
    return this.#stateSnapshotPath;
  }

  #requireService(name: string): InternalServiceRecord {
    const rec = this.#services.get(name);
    if (!rec) {
      throw new Error(
        `Unknown simulated service "${name}". Available services: ${this.listServices().join(', ') || 'none'}.`,
      );
    }
    return rec;
  }

  #recordAudit(entry: Omit<AuditLogEntry, 'seq' | 'timestamp'>): AuditLogEntry {
    const frozen = deepFreeze({
      seq: ++this.#seq,
      timestamp: new Date().toISOString(),
      ...deepClone(entry),
    });
    this.#auditLog.push(frozen);
    this.#onAction?.(frozen);
    return frozen;
  }

  #requireCollection(rec: InternalServiceRecord, collection: string): unknown {
    if (!collection || typeof collection !== 'string') {
      throw new Error(`Collection name must be a non-empty string in service "${rec.spec.name}".`);
    }
    if (!(collection in rec.state)) {
      const available = Object.keys(rec.state).sort();
      throw new Error(
        `Unknown collection "${collection}" in service "${rec.spec.name}". Available collections: ${available.join(', ') || 'none'}.`,
      );
    }
    return rec.state[collection];
  }

  #collectionEntries(rec: InternalServiceRecord, collection: string): Array<{ id: string; record: unknown }> {
    const raw = this.#requireCollection(rec, collection);
    if (Array.isArray(raw)) {
      return raw.map((item, idx) => ({
        id: isPlainObject(item) && item[rec.idField] !== undefined ? String(item[rec.idField]) : String(idx),
        record: item,
      }));
    }
    if (isPlainObject(raw)) {
      return Object.entries(raw).map(([key, val]) => ({ id: key, record: val }));
    }
    return [{ id: collection, record: raw }];
  }

  #applyStatePatch(rec: InternalServiceRecord, patch: Record<string, unknown>, contextLabel: string): void {
    assertSafeObjectKeys(patch, contextLabel);
    for (const [collection, nextVal] of Object.entries(patch)) {
      if (Array.isArray(rec.state[collection]) && Array.isArray(nextVal)) {
        rec.state[collection] = deepClone(nextVal);
      } else if (isPlainObject(rec.state[collection]) && isPlainObject(nextVal)) {
        assertSafeObjectKeys(nextVal, `${contextLabel}.${collection}`);
        for (const [k, v] of Object.entries(nextVal)) {
          if (v === null && !(k in (rec.state[collection] as Record<string, unknown>))) continue;
          (rec.state[collection] as Record<string, unknown>)[k] = deepClone(v);
        }
      } else {
        rec.state[collection] = deepClone(nextVal);
      }
    }
  }

  async #list(
    rec: InternalServiceRecord,
    collection: string,
    filter?: Record<string, unknown> | ListOptions,
  ): Promise<unknown[]> {
    try {
      const entries = this.#collectionEntries(rec, collection);
      let items = entries.map((e) => e.record);
      let where: Record<string, unknown> | undefined;
      let limit: number | undefined;
      let offset = 0;
      if (isPlainObject(filter)) {
        if ('where' in filter || 'limit' in filter || 'offset' in filter) {
          if (isPlainObject(filter.where)) where = filter.where;
          if (typeof filter.limit === 'number' && Number.isFinite(filter.limit)) limit = Math.max(0, Math.floor(filter.limit));
          if (typeof filter.offset === 'number' && Number.isFinite(filter.offset)) offset = Math.max(0, Math.floor(filter.offset));
        } else {
          where = filter;
        }
      }
      if (where) {
        items = items.filter((item) => matchesWhere(item, where!));
      }
      if (offset > 0) items = items.slice(offset);
      if (limit !== undefined) items = items.slice(0, limit);
      const cloned = deepClone(items);
      this.#recordAudit({
        service: rec.spec.name,
        operation: 'list',
        collection,
        args: { filter: filter ?? null, returned: cloned.length },
        ok: true,
      });
      return cloned;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.#recordAudit({
        service: rec.spec.name,
        operation: 'list',
        collection: String(collection ?? ''),
        args: { filter: filter ?? null },
        ok: false,
        error: msg,
      });
      throw err;
    }
  }

  async #query(
    rec: InternalServiceRecord,
    collection: string,
    criteria?: QueryCriteria,
  ): Promise<unknown[]> {
    try {
      const entries = this.#collectionEntries(rec, collection);
      let matched = entries;
      if (typeof criteria === 'string') {
        matched = entries.filter(
          (e) => e.id === criteria || (isPlainObject(e.record) && String(e.record[rec.idField] ?? '') === criteria),
        );
      } else if (isPlainObject(criteria)) {
        const { id, where, search, limit, ...directFields } = criteria;
        if (id !== undefined) {
          const target = String(id);
          matched = matched.filter(
            (e) => e.id === target || (isPlainObject(e.record) && String(e.record[rec.idField] ?? '') === target),
          );
        }
        const effectiveWhere = isPlainObject(where)
          ? { ...directFields, ...where }
          : Object.keys(directFields).length > 0
            ? directFields
            : undefined;
        if (effectiveWhere) {
          matched = matched.filter((e) => matchesWhere(e.record, effectiveWhere));
        }
        if (typeof search === 'string' && search.trim()) {
          matched = matched.filter((e) => matchesSearch(e.record, search));
        }
        if (typeof limit === 'number' && Number.isFinite(limit)) {
          matched = matched.slice(0, Math.max(0, Math.floor(limit)));
        }
      }
      const cloned = deepClone(matched.map((e) => e.record));
      this.#recordAudit({
        service: rec.spec.name,
        operation: 'query',
        collection,
        args: { criteria: criteria ?? null, returned: cloned.length },
        ok: true,
      });
      return cloned;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.#recordAudit({
        service: rec.spec.name,
        operation: 'query',
        collection: String(collection ?? ''),
        args: { criteria: criteria ?? null },
        ok: false,
        error: msg,
      });
      throw err;
    }
  }

  async #create(
    rec: InternalServiceRecord,
    collection: string,
    record: Record<string, unknown>,
  ): Promise<{
    ok: true;
    action: 'created';
    collection: string;
    id: string;
    before: null;
    after: unknown;
  }> {
    try {
      if (!isPlainObject(record)) {
        throw new Error(`create("${collection}", record) requires a plain JSON object record.`);
      }
      assertSafeObjectKeys(record, `${rec.spec.name}.${collection}.create`);
      const target = this.#requireCollection(rec, collection);
      const nextRecord = deepClone(record);
      let id = nextRecord[rec.idField] !== undefined ? String(nextRecord[rec.idField]) : '';
      if (Array.isArray(target)) {
        if (!id) {
          id = `${collection}_${target.length + 1}`;
          nextRecord[rec.idField] = id;
        }
        const exists = target.some((item) => isPlainObject(item) && String(item[rec.idField] ?? '') === id);
        if (exists) {
          throw new Error(
            `Record "${id}" already exists in ${rec.spec.name}.${collection}; use update("${collection}", "${id}", patch) instead.`,
          );
        }
        target.push(nextRecord);
      } else if (isPlainObject(target)) {
        if (!id) {
          id = `${collection}_${Object.keys(target).length + 1}`;
          nextRecord[rec.idField] = id;
        }
        if (id in target) {
          throw new Error(
            `Record "${id}" already exists in ${rec.spec.name}.${collection}; use update("${collection}", "${id}", patch) instead.`,
          );
        }
        target[id] = nextRecord;
      } else {
        throw new Error(`Collection "${collection}" in ${rec.spec.name} is not an array or object map.`);
      }
      const after = deepClone(nextRecord);
      this.#recordAudit({
        service: rec.spec.name,
        operation: 'create',
        collection,
        targetId: id,
        args: { record: after },
        ok: true,
        before: null,
        after,
      });
      return { ok: true, action: 'created', collection, id, before: null, after };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.#recordAudit({
        service: rec.spec.name,
        operation: 'create',
        collection: String(collection ?? ''),
        args: { record: isPlainObject(record) ? record : null },
        ok: false,
        error: msg,
      });
      throw err;
    }
  }

  async #update(
    rec: InternalServiceRecord,
    collection: string,
    idOrFilter: string | Record<string, unknown>,
    patch: Record<string, unknown> = {},
    options: UpdateOptions = {},
  ): Promise<{
    ok: true;
    action: 'updated' | 'created' | 'deleted';
    collection: string;
    id: string;
    before: unknown;
    after: unknown;
  }> {
    try {
      if (!options.delete && !isPlainObject(patch)) {
        throw new Error(`update("${collection}", id, patch) requires a plain JSON object patch.`);
      }
      if (isPlainObject(patch)) {
        assertSafeObjectKeys(patch, `${rec.spec.name}.${collection}.update`);
        for (const field of Object.keys(patch)) {
          if (rec.readOnlyFields.has(field)) {
            throw new Error(
              `Field "${field}" on ${rec.spec.name}.${collection} is read-only and cannot be modified directly.`,
            );
          }
        }
      }

      const target = this.#requireCollection(rec, collection);
      const targetId =
        typeof idOrFilter === 'string'
          ? idOrFilter
          : isPlainObject(idOrFilter) && idOrFilter[rec.idField] !== undefined
            ? String(idOrFilter[rec.idField])
            : '';

      if (Array.isArray(target)) {
        const idx =
          typeof idOrFilter === 'string'
            ? target.findIndex((item) => isPlainObject(item) && String(item[rec.idField] ?? '') === idOrFilter)
            : isPlainObject(idOrFilter)
              ? target.findIndex((item) => matchesWhere(item, idOrFilter))
              : -1;

        if (idx < 0) {
          if (options.create || options.upsert) {
            const createdRecord: Record<string, unknown> = {
              ...(isPlainObject(idOrFilter) ? deepClone(idOrFilter) : targetId ? { [rec.idField]: targetId } : {}),
              ...deepClone(patch),
            };
            return await this.#create(rec, collection, createdRecord);
          }
          throw new Error(
            `No record matching ${JSON.stringify(idOrFilter)} found in ${rec.spec.name}.${collection}; pass { upsert: true } to create a new record.`,
          );
        }

        const existing = target[idx];
        const resolvedId =
          isPlainObject(existing) && existing[rec.idField] !== undefined
            ? String(existing[rec.idField])
            : String(idx);
        const before = deepClone(existing);

        if (options.delete) {
          target.splice(idx, 1);
          this.#recordAudit({
            service: rec.spec.name,
            operation: 'delete',
            collection,
            targetId: resolvedId,
            args: { idOrFilter, options },
            ok: true,
            before,
            after: null,
          });
          return { ok: true, action: 'deleted', collection, id: resolvedId, before, after: null };
        }

        const merged = isPlainObject(existing)
          ? { ...deepClone(existing), ...deepClone(patch) }
          : deepClone(patch);
        target[idx] = merged;
        const after = deepClone(merged);
        this.#recordAudit({
          service: rec.spec.name,
          operation: 'update',
          collection,
          targetId: resolvedId,
          args: { idOrFilter, patch: deepClone(patch), options },
          ok: true,
          before,
          after,
        });
        return { ok: true, action: 'updated', collection, id: resolvedId, before, after };
      }

      if (isPlainObject(target)) {
        const resolvedKey =
          typeof idOrFilter === 'string'
            ? idOrFilter
            : Object.entries(target).find(([, val]) => isPlainObject(idOrFilter) && matchesWhere(val, idOrFilter))?.[0] ??
              targetId;

        if (!resolvedKey || !(resolvedKey in target)) {
          if (options.create || options.upsert) {
            const newId = resolvedKey || `${collection}_${Object.keys(target).length + 1}`;
            const createdRecord: Record<string, unknown> = {
              ...(isPlainObject(idOrFilter) ? deepClone(idOrFilter) : {}),
              ...deepClone(patch),
              [rec.idField]: newId,
            };
            return await this.#create(rec, collection, createdRecord);
          }
          throw new Error(
            `No record matching ${JSON.stringify(idOrFilter)} found in ${rec.spec.name}.${collection}; pass { upsert: true } to create a new record.`,
          );
        }

        const before = deepClone(target[resolvedKey]);
        if (options.delete) {
          delete target[resolvedKey];
          this.#recordAudit({
            service: rec.spec.name,
            operation: 'delete',
            collection,
            targetId: resolvedKey,
            args: { idOrFilter, options },
            ok: true,
            before,
            after: null,
          });
          return { ok: true, action: 'deleted', collection, id: resolvedKey, before, after: null };
        }

        const merged = isPlainObject(target[resolvedKey])
          ? { ...deepClone(target[resolvedKey] as Record<string, unknown>), ...deepClone(patch) }
          : deepClone(patch);
        target[resolvedKey] = merged;
        const after = deepClone(merged);
        this.#recordAudit({
          service: rec.spec.name,
          operation: 'update',
          collection,
          targetId: resolvedKey,
          args: { idOrFilter, patch: deepClone(patch), options },
          ok: true,
          before,
          after,
        });
        return { ok: true, action: 'updated', collection, id: resolvedKey, before, after };
      }

      throw new Error(`Collection "${collection}" in ${rec.spec.name} does not support record updates.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.#recordAudit({
        service: rec.spec.name,
        operation: options.delete ? 'delete' : 'update',
        collection: String(collection ?? ''),
        targetId: typeof idOrFilter === 'string' ? idOrFilter : undefined,
        args: { idOrFilter, patch: isPlainObject(patch) ? patch : null, options },
        ok: false,
        error: msg,
      });
      throw err;
    }
  }

  async #invoke(
    rec: InternalServiceRecord,
    endpoint: string,
    params: Record<string, unknown> = {},
  ): Promise<unknown> {
    const safeParams = isPlainObject(params) ? deepClone(params) : {};
    assertSafeObjectKeys(safeParams, `${rec.spec.name}.invoke(${endpoint})`);
    const spec = rec.spec.endpoints?.[endpoint];
    const beforeState = deepClone(rec.state);

    // 1. Deterministic declared endpoint handler.
    if (spec?.handler && spec.mode !== 'model') {
      try {
        const result = await spec.handler({
          service: rec.spec.name,
          endpoint,
          state: rec.state,
          params: safeParams,
        });
        let responsePayload: unknown = result;
        if (isPlainObject(result) && 'response' in result) {
          responsePayload = result.response;
          if (isPlainObject(result.statePatch)) {
            this.#applyStatePatch(rec, result.statePatch, `${rec.spec.name}.${endpoint}`);
          }
        }
        const cloned = deepClone(responsePayload);
        this.#recordAudit({
          service: rec.spec.name,
          operation: `invoke:${endpoint}`,
          args: safeParams,
          ok: true,
          before: beforeState,
          after: deepClone(rec.state),
          simulatedByModel: false,
        });
        return cloned;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.#recordAudit({
          service: rec.spec.name,
          operation: `invoke:${endpoint}`,
          args: safeParams,
          ok: false,
          error: msg,
          simulatedByModel: false,
        });
        throw err;
      }
    }

    // 2. Optional LLM-backed open-ended simulator conditioned on hidden state.
    const modelAllowed = spec?.mode === 'model' || Boolean(rec.spec.allowModelSimulation);
    if (!modelAllowed) {
      const available = Object.keys(rec.spec.endpoints ?? {}).sort();
      const err = new Error(
        `Unknown endpoint "${endpoint}" on simulated service "${rec.spec.name}". Available endpoints: ${available.join(', ') || 'none (use list/query/update/create/auditLog)'}.`,
      );
      this.#recordAudit({
        service: rec.spec.name,
        operation: `invoke:${endpoint}`,
        args: safeParams,
        ok: false,
        error: err.message,
      });
      throw err;
    }

    const driver = this.#resolveModelDriver();
    if (!driver) {
      const err = new Error(
        `Endpoint "${endpoint}" on simulated service "${rec.spec.name}" requires a configured modelDriver for LLM-backed simulation.`,
      );
      this.#recordAudit({
        service: rec.spec.name,
        operation: `invoke:${endpoint}`,
        args: safeParams,
        ok: false,
        error: err.message,
        simulatedByModel: true,
      });
      throw err;
    }

    try {
      const policyText = [rec.spec.simulationPolicy, spec?.policy].filter(Boolean).join('\n\n');
      const systemPrompt = [
        `You simulate the internal enterprise API "${rec.spec.name}" (kind: ${rec.kind}).`,
        rec.spec.description ? `Service description: ${rec.spec.description}` : '',
        policyText ? `Policy:\n${policyText}` : '',
        'Given the hidden ground-truth JSON state and an incoming endpoint call, respond with ONLY a JSON object of the form:',
        '{"ok": true, "response": <API response JSON>, "statePatch": <optional object mapping collection names to updated values, or null>}',
        'If the request violates policy or references missing entities, return {"ok": false, "error": "<one-sentence reason>", "response": null, "statePatch": null}.',
      ]
        .filter(Boolean)
        .join('\n\n');
      const userPrompt = JSON.stringify(
        {
          service: rec.spec.name,
          endpoint,
          params: safeParams,
          hiddenState: beforeState,
        },
        null,
        2,
      );
      const turn = await driver({
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        tools: [],
        seed: 0,
        max_tokens: 1024,
        temperature: 0,
      });
      const parsed = extractJsonObject(String(turn.text ?? ''));
      if (parsed.ok === false) {
        const errMsg = typeof parsed.error === 'string' && parsed.error.trim()
          ? parsed.error.trim()
          : `Simulated endpoint "${rec.spec.name}.${endpoint}" rejected the request.`;
        throw new Error(errMsg);
      }
      if (isPlainObject(parsed.statePatch)) {
        this.#applyStatePatch(rec, parsed.statePatch, `${rec.spec.name}.${endpoint}`);
      }
      const responsePayload = deepClone('response' in parsed ? parsed.response : parsed);
      this.#recordAudit({
        service: rec.spec.name,
        operation: `invoke:${endpoint}`,
        args: safeParams,
        ok: true,
        before: beforeState,
        after: deepClone(rec.state),
        simulatedByModel: true,
      });
      return responsePayload;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.#recordAudit({
        service: rec.spec.name,
        operation: `invoke:${endpoint}`,
        args: safeParams,
        ok: false,
        error: msg,
        simulatedByModel: true,
      });
      throw err;
    }
  }

  /** Build the agent-facing callable client for one service (never exposing raw mutable hidden state). */
  getService(serviceName: string): SimulatedServiceClient {
    const rec = this.#requireService(serviceName);
    const client: Record<string, unknown> = {
      serviceName: rec.spec.name,
      kind: rec.kind,
      collections: () => Object.keys(rec.state).sort(),
      list: (collection: string, filter?: Record<string, unknown> | ListOptions) =>
        this.#list(rec, collection, filter),
      query: (collection: string, criteria?: QueryCriteria) =>
        this.#query(rec, collection, criteria),
      update: (
        collection: string,
        idOrFilter: string | Record<string, unknown>,
        patch?: Record<string, unknown>,
        options?: UpdateOptions,
      ) => this.#update(rec, collection, idOrFilter, patch, options),
      create: (collection: string, record: Record<string, unknown>) =>
        this.#create(rec, collection, record),
      auditLog: async (filter?: Omit<AuditLogFilter, 'service'>) =>
        this.getAuditLog({ ...filter, service: rec.spec.name }),
      invoke: (endpoint: string, params?: Record<string, unknown>) =>
        this.#invoke(rec, endpoint, params),
    };
    for (const epName of Object.keys(rec.spec.endpoints ?? {})) {
      if (!CORE_CLIENT_METHODS.has(epName) && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(epName)) {
        client[epName] = (params?: Record<string, unknown>) => this.#invoke(rec, epName, params);
      }
    }
    return Object.freeze(client) as SimulatedServiceClient;
  }

  /** Return a frozen map of all agent-facing simulated service clients keyed by service name. */
  asNatlangServices(): Record<string, SimulatedServiceClient> {
    const out: Record<string, SimulatedServiceClient> = {};
    for (const name of this.#services.keys()) {
      out[name] = this.getService(name);
    }
    return Object.freeze(out);
  }

  /** Produce a concise playbook summary of mounted simulated enterprise services for the Executor prompt. */
  formatPlaybookSummary(): string {
    const lines: string[] = [];
    for (const [name, rec] of this.#services.entries()) {
      const cols = Object.keys(rec.state).sort().join(', ') || 'none';
      const eps = Object.keys(rec.spec.endpoints ?? {}).sort();
      const epNote = eps.length ? `; endpoints: ${eps.join(', ')}` : '';
      const desc = rec.spec.description ? ` — ${rec.spec.description}` : '';
      lines.push(
        `- \`${name}\` (${rec.kind}${desc}): collections=[${cols}]; methods=\`list(col, filter?)\`, \`query(col, criteria?)\`, \`update(col, id, patch, opts?)\`, \`create(col, record)\`, \`auditLog(filter?)\`, \`invoke(endpoint, params?)\`${epNote}`,
      );
    }
    return lines.join('\n');
  }
}

export function createSimulatedEnterpriseToolHost(
  config: SimulatedServicesInput,
  options: SimulatedToolsHostOptions = {},
): SimulatedEnterpriseToolHost {
  return new SimulatedEnterpriseToolHost(config, options);
}
