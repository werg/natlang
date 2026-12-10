import {verifyNativeDerivativeGradientOrigin} from './native-derivative-origin.js';
import { verifyNativeStateDerivation } from './native-state-derivation.js';
/**
 * Neuralese tensor store (S0 §3.4, S4 §2.4).
 *
 * Native state spans and named tensor artifacts are immutable and content addressed. The runtime's value model holds
 * opaque references (`{ $neuralese: { type, id } }` or `{ $nativeAdapter: { id } }`); exact bytes move between this
 * archive, `.nz` files and native model servers.
 */
import { sha256 } from '@noble/hashes/sha2.js';
import { digest, hexDigest } from './hash.js';
import { validateNativeStateDerivation, nativeStateDerivationDependencies, validateNativeDerivativeArtifact, validateNativeDerivativeTarget, validateNativeFunctionalActor, nativeQueryReadoutDependencies, type NativeStateDerivation } from './native-derivative-contract.js';

/** Metadata for a native state or named tensor artifact. */
export type NeuraleseBlockMeta = {
  id: string;
  dialect: string;
  /** Canonical type string of the value, when the writer knows it. The ID does not depend on it. */
  type?: string;
  length: number;
  width: number;
  /** Invocation, file, combinator call or gradient step that produced the block. */
  producer?: Record<string, unknown>;
  /** Present for exact multi-tensor state; this metadata is not a flat-vector payload. */
  native_state?: NativeStateMetadata & { embedding_dtype: NativeStateDtype };
  /** Named gradients/parameters live in their own tensor domain, never a flat value payload. */
  native_tensor_artifact?: NativeTensorArtifactMetadata;
  /** Writing hit the runtime's hard maximum instead of stopping. */
  truncated?: boolean;
};

export type NativeStateDtype = 'F16' | 'BF16' | 'F32' | 'F64' | 'I64';
export type NativeStateTensor = { dtype: NativeStateDtype; shape: number[]; data: Uint8Array };
export type NativeAdapterBinding = { schema: 'natlang.native-adapter/1'; base_native_identity: NativeModelIdentity;
  adapters: { id: string; scale_hex: string }[] };
export type NativeAdapterStateConsumption = { schema: 'natlang.native-adapter-state-consumption/1';
  mode: 'same-base-adapter-state'; source_state_id: string; source_native_identity: Record<string, string>;
  target_native_identity: Record<string, string>; base_native_identity: Record<string, string>;
  source_adapter_binding: NativeAdapterBinding | null; target_adapter_binding: NativeAdapterBinding | null; target_position_start: number; tokens: number };


export type NativeInvocationActorReceipt = { schema: 'natlang.native-invocation-actors/1'; base_native_identity: NativeModelIdentity;
  invocations: Record<string, { native_identity: NativeModelIdentity; adapter_binding: NativeAdapterBinding | null }> };

export type NativeStateMetadata = { text: string; architecture: string;
  tokenizer_fingerprint: string; checkpoint_sha256: string; embedding_weight_sha256: string; layer_kinds: string[];
  adapter_binding?: NativeAdapterBinding; derivation?: NativeStateDerivation;
  /** 'text': a text write; 'span': a produce span in its producer's call. Such a state (exact, no adapter binding or
   * derivation) is read as its token ids inline in the reader's context on every engine (`in-context-text`).
   * 'capture': a reply captured in its own context (a compaction operator's reply, a `compact_history` note), spliced
   * as stored on every engine unless `NATLANG_NEURALESE_CAPTURE_IN_CONTEXT=1` (`serve/engine.py` `reads_in_context`). */
  producer_kind?: 'text' | 'span' | 'capture' } &
  { schema: 'neuralese.native-state/1' };
export type NativeStateArtifact = { id: string; metadata: NativeStateMetadata; tensors: Record<string, NativeStateTensor> };
export type NativeTensorDtype = 'F16' | 'BF16' | 'F32' | 'F64';
export type NativeTensorValue = { dtype: NativeTensorDtype; shape: number[]; data: Uint8Array };
export type NativeModelIdentity = { checkpoint_sha256: string; tokenizer_fingerprint: string;
  embedding_weight_sha256: string; architecture: string };

/** Compare exact model identity fields independently of JSON property order. */
export function nativeModelIdentityEqual(left: NativeModelIdentity, right: NativeModelIdentity): boolean {
  const keys = ['checkpoint_sha256','tokenizer_fingerprint','embedding_weight_sha256','architecture'] as const;
  return Object.keys(left).length === keys.length && Object.keys(right).length === keys.length &&
    keys.every(key => left[key] === right[key]);
}

export type NativeTensorArtifactMetadata = { schema: 'natlang.neuralese-native-tensor-artifact/1';
  kind: 'parameter-set' | 'parameter-gradient' | 'parameter-update' | 'state-gradient' | 'optimizer-state' | 'adapter-basis' | 'adapter-coefficients' | 'adapter-gradient' | 'derivative-program';
  native_identity: NativeModelIdentity; source_artifact_id: string | null; provenance: Record<string, unknown>;
  tensors: { name: string; dtype: NativeTensorDtype; shape: number[] }[] };
export type NativeTensorArtifact = { id: string; metadata: NativeTensorArtifactMetadata;
  tensors: Record<string, NativeTensorValue>; canonicalMetadata?: string };

/** Existing typed-value metadata derived from a verified native artifact. */
export function nativeStateBlockMeta(artifact: Pick<NativeStateArtifact, 'id' | 'metadata'> &
    { tensors: Record<string, Pick<NativeStateTensor, 'dtype' | 'shape'>> }): NeuraleseBlockMeta {
  const embeddings = artifact.tensors.embeddings!;
  const dialect = `native-state/${artifact.metadata.architecture}`;
  return { id: artifact.id, dialect,
    length: artifact.tensors.token_ids!.shape[0]!, width: embeddings.shape[1]!,
    native_state: { ...structuredClone(artifact.metadata), embedding_dtype: embeddings.dtype },
    producer: { checkpoint_sha256: artifact.metadata.checkpoint_sha256,
      tokenizer_fingerprint: artifact.metadata.tokenizer_fingerprint,
      embedding_weight_sha256: artifact.metadata.embedding_weight_sha256 } };
}

export function nativeTensorArtifactBlockMeta(artifact: Pick<NativeTensorArtifact, 'id' | 'metadata'>): NeuraleseBlockMeta {
  return { id: artifact.id, dialect: `native-tensor/${artifact.metadata.kind}`, length: artifact.metadata.tensors.length,
    width: 1, native_tensor_artifact: structuredClone(artifact.metadata),
    producer: { ...artifact.metadata.native_identity, objective: artifact.metadata.provenance.objective } };
}

/** Required executable dependencies, distinct from historical provenance references. */
export function nativeTensorArtifactDependencies(artifact: Pick<NativeTensorArtifact, 'metadata'>): string[] {
  const meta = artifact.metadata;
  const dependencies = (meta.kind === 'adapter-coefficients' || meta.kind === 'adapter-gradient' ||
      meta.kind === 'optimizer-state' && meta.provenance.scope === 'natlang.native-adapter/1') &&
      meta.source_artifact_id ? [meta.source_artifact_id] : [];
  if(meta.provenance.query_objective_json!==undefined||meta.provenance.query_objective_sha256!==undefined){
    const text=meta.provenance.query_objective_json;
    if(typeof text!=='string'||hexDigest(text)!==meta.provenance.query_objective_sha256)
      throw new RangeError('native query gradient changed its exact objective declaration');
    const query=JSON.parse(text) as {schema?:unknown;kind?:unknown};
    if(query?.schema!=='natlang.native-query-objective/1'||query.kind!=='native-query')
      throw new RangeError('native query gradient has an unsupported objective declaration');
    dependencies.push(...nativeQueryReadoutDependencies(query));
  }
  if (meta.kind === 'derivative-program') {
    validateNativeDerivativeArtifact(meta.provenance);
    dependencies.push(...meta.provenance.dependencies as string[]);
  }
  for (const key of ['derivative_program_id','derivative_execution_id'] as const) if (meta.provenance[key] !== undefined && meta.provenance[key] !== null) {
    const id=meta.provenance[key];
    if (typeof id !== 'string' || !/^nnt1_[a-z2-7]{52}$/.test(id)) throw new RangeError('native derivative artifact dependency needs its exact ID');
    dependencies.push(id);
  }
  if (meta.kind === 'state-gradient' && meta.source_artifact_id) dependencies.push(meta.source_artifact_id);
  if (meta.provenance.scope === 'natlang.native-state-derivation/1' || meta.provenance.schema === 'natlang.native-state-derivation/1' || meta.provenance.scope === 'natlang.native-derivative-program/1') {
    for (const key of ['gradient_id','parent_state_id','optimizer_state_parent_id','parent_value_id','parameter_value_id'] as const) {
      const id=meta.provenance[key];if(typeof id === 'string') dependencies.push(id);
    }
    if(meta.source_artifact_id) dependencies.push(meta.source_artifact_id);
  }
  if (meta.provenance.derivative_program_id) {
    for(const key of ['parent_value_id','parameter_value_id','gradient_id','optimizer_state_parent_id']) {
      const id=meta.provenance[key];if(typeof id==='string')dependencies.push(id);
    }
    if(meta.source_artifact_id)dependencies.push(meta.source_artifact_id);
  }
  const functional=meta.provenance.functional_actor as {parameter_values:{id:string}[];uniform_adapters:{id:string}[];invocation_adapters:Record<string,{id:string}[]>|null}|undefined;
  if(functional){
    dependencies.push(...functional.parameter_values.map(entry=>entry.id),...functional.uniform_adapters.map(entry=>entry.id));
    for(const entries of Object.values(functional.invocation_adapters??{}))dependencies.push(...entries.map(entry=>entry.id));
  }
  for(const value of Object.values((meta.provenance.evaluation_inputs??{}) as Record<string,{value_id:string}>))dependencies.push(value.value_id);
  const binding = meta.kind === 'adapter-gradient' ? meta.provenance.adapter_binding as NativeAdapterBinding | undefined : undefined;
  if (binding) {
    validateNativeAdapterBinding(binding, meta.provenance.effective_native_identity as NativeModelIdentity);
    dependencies.push(...binding.adapters.map(entry => entry.id));
  }
  const actors = meta.provenance.invocation_actors as NativeInvocationActorReceipt | undefined;
  if (actors) {
    validateNativeInvocationActorReceipt(actors,meta.native_identity);
    validateNativeInvocationSourceNames(meta,actors);
    if (meta.provenance.actor_graph_sha256 !== hexDigest(nativeCanonicalJson(actors))) throw new RangeError('native invocation actor graph digest differs from its receipt');
    for (const actor of Object.values(actors.invocations))
      dependencies.push(...(actor.adapter_binding?.adapters ?? []).map(entry => entry.id));
  }
  const behavior = validateNativeInvocationBehaviorProvenance(meta);
  if (behavior) for (const receipt of Object.values(behavior.episodes)) for (const actor of Object.values(receipt.invocations))
    dependencies.push(...(actor.adapter_binding?.adapters ?? []).map(entry => entry.id));
  const contracts = meta.provenance.external_adapter_state_contracts as Record<string, {
    source_adapter_binding?: NativeAdapterBinding; target_adapter_binding?: NativeAdapterBinding;
    source_native_identity: NativeModelIdentity; target_native_identity: NativeModelIdentity }> | undefined;
  for (const contract of Object.values(contracts ?? {})) for (const side of ['source', 'target'] as const) {
    const actor = contract[`${side}_adapter_binding`];
    if (actor) {
      validateNativeAdapterBinding(actor, contract[`${side}_native_identity`]);
      dependencies.push(...actor.adapters.map(entry => entry.id));
    }
  }
  return [...new Set(dependencies)];
}

/** Exact native state dependencies, including original producers and update DAGs. */
export function nativeStateArtifactDependencies(artifact: Pick<NativeStateArtifact,'metadata'>): string[] {
  return [...new Set([...(artifact.metadata.adapter_binding?.adapters.map(entry=>entry.id)??[]),
    ...nativeStateDerivationDependencies(artifact.metadata.derivation)])];
}

/** Archive either typed native family through one exact dependency mechanism. */
/** Where archival reads native artifacts from: another store, a server's HTTP store or the page's engine. */
export type NativeArtifactSource = Partial<Pick<NeuraleseStore, 'getNativeState' | 'getNativeStateWire' | 'getNativeTensorArtifact'>> & {
  getNativeTensorArtifactWire?(id: string): Promise<Uint8Array | undefined>;
};

export async function archiveNativeArtifactFrom(remote: NativeArtifactSource, archive: NeuraleseStore,
    id: string, active = new Set<string>(), done = new Set<string>()): Promise<NativeStateArtifact | NativeTensorArtifact> {
  if (active.has(id)) throw new Error('neuralese-native-artifact-cycle: exact native dependencies must form a DAG');
  const nested=new Set(active);nested.add(id);
  if(id.startsWith('nzs1_')) {
    if(!archive.getNativeState||!archive.putNativeState) throw new Error('neuralese-native-archive-unavailable: configure a native state archive');
    const found=await archive.getNativeState(id);
    if(found&&done.has(id))return found;
    // The wire as received: the remote verified it on fetch, the archive keeps those bytes (no decode-encode).
    const wire=found||!remote.getNativeStateWire||!archive.putNativeStateWire?undefined:await remote.getNativeStateWire(id);
    const artifact=found??(wire?decodeNativeState(wire,id):await remote.getNativeState?.(id));
    if(!artifact) throw new Error(`neuralese-unknown-native-state: restore native state ${id}`);
    for(const dependency of nativeStateArtifactDependencies(artifact)) {
      if(!done.has(dependency)) await archiveNativeArtifactFrom(remote,archive,dependency,nested,done);
    }
    done.add(id);
    if(found)return found;
    if(wire){const saved=await archive.putNativeStateWire!(wire,id);
      if(saved.id!==id)throw new Error('neuralese-block-integrity: native state changed during archival');return saved;}
    const {id:_,...input}=artifact,saved=await archive.putNativeState(input);
    if(saved.id!==id)throw new Error('neuralese-block-integrity: native state changed during archival');
    return saved;
  }
  if(!id.startsWith('nnt1_')||!archive.getNativeTensorArtifact||!archive.putNativeTensorArtifact)
    throw new Error('neuralese-native-archive-unavailable: configure a named tensor archive');
  const found=await archive.getNativeTensorArtifact(id);
  if(found&&done.has(id))return found;
  const wire=found||!remote.getNativeTensorArtifactWire||!archive.putNativeTensorArtifactWire?undefined:await remote.getNativeTensorArtifactWire(id);
  const artifact=found??(wire?decodeNativeTensorArtifact(wire,id):await remote.getNativeTensorArtifact?.(id));
  if(!artifact)throw new Error(`neuralese-unknown-native-artifact: restore native tensor ${id}`);
  for(const dependency of nativeTensorArtifactDependencies(artifact)) {
    if(!done.has(dependency)) await archiveNativeArtifactFrom(remote,archive,dependency,nested,done);
  }
  done.add(id);
  if(found)return found;
  if(wire){const saved=await archive.putNativeTensorArtifactWire!(wire,id);
    if(saved.id!==id)throw new Error('neuralese-block-integrity: native artifact changed during archival');return saved;}
  const {id:_,...input}=artifact,saved=await archive.putNativeTensorArtifact(input);
  if(saved.id!==id)throw new Error('neuralese-block-integrity: native artifact changed during archival');
  return saved;
}
export async function archiveNativeTensorFrom(remote: NativeArtifactSource, archive: NeuraleseStore,id:string):Promise<NativeTensorArtifact> {
  if(!id.startsWith('nnt1_'))throw new RangeError('native tensor archive requires a named tensor ID');
  return await archiveNativeArtifactFrom(remote,archive,id) as NativeTensorArtifact;
}

/** Restore a mixed native bundle in dependency order, sharing every archive writer. */
export async function importNativeArtifactBundle(store: Pick<NeuraleseStore,'has'|'putNativeState'|'putNativeTensorArtifact'>,
    states:Map<string,NativeStateArtifact>,tensors:Map<string,NativeTensorArtifact>):Promise<void> {
  const done=new Set<string>(),active=new Set<string>();
  const restore=async(id:string):Promise<void>=>{
    if(done.has(id))return;
    if(active.has(id))throw new RangeError('native artifact dependencies must form a finite DAG');
    active.add(id);
    const state=states.get(id),tensor=tensors.get(id);
    if(!state&&!tensor){if(await store.has(id)){active.delete(id);done.add(id);return;}throw new RangeError(`native bundle lacks dependency ${id}`);}
    for(const dependency of state?nativeStateArtifactDependencies(state):nativeTensorArtifactDependencies(tensor!))await restore(dependency);
    if(!(await store.has(id))){
      if(state){if(!store.putNativeState)throw new RangeError('native bundle needs a state-capable archive');
        const {id:_,...input}=state;if((await store.putNativeState(input)).id!==id)throw new RangeError('native bundle state identity changed');}
      else {if(!store.putNativeTensorArtifact)throw new RangeError('native bundle needs a named tensor archive');
        const {id:_,...input}=tensor!;if((await store.putNativeTensorArtifact(input)).id!==id)throw new RangeError('native bundle tensor identity changed');}
    }
    active.delete(id);done.add(id);
  };
  for(const id of [...states.keys(),...tensors.keys()])await restore(id);
}

/** Exact executable dependency closure for retention and portable values. */
export async function nativeArtifactDependencyClosure(store: Pick<NeuraleseStore, 'getNativeState' | 'getNativeTensorArtifact'>,
    roots: Iterable<string>): Promise<Set<string>> {
  const keep = new Set(roots), pending = [...keep];
  for (let index = 0; index < pending.length; index++) {
    const id = pending[index]!;
    const artifact = id.startsWith('nnt1_') ? await store.getNativeTensorArtifact?.(id) : undefined;
    const state = id.startsWith('nzs1_') ? await store.getNativeState?.(id) : undefined;
    const dependencies = artifact ? nativeTensorArtifactDependencies(artifact) :
      state ? nativeStateArtifactDependencies(state) : [];
    for (const dependency of dependencies) if (!keep.has(dependency)) { keep.add(dependency); pending.push(dependency); }
  }
  return keep;
}

/** Client interface to a native artifact archive: in memory, on disk, or a model server's native artifact endpoints. */
export interface NeuraleseStore {
  meta(id: string): Promise<NeuraleseBlockMeta | undefined>;
  has(id: string): Promise<boolean>;
  /**
   * Metadata of an artifact this store holds, or was told about with `note`, without I/O (a process-local store), for
   * synchronous checks such as a value's dialect when it is coerced to a type (native/values.ts) or a state span's length
   * in a context estimate. Undefined when the store would have to ask.
   */
  peek?(id: string): NeuraleseBlockMeta | undefined;
  /**
   * Remember metadata of a native artifact held elsewhere, so `peek` can answer without I/O. It does not make the
   * artifact present: `has`, `getNativeState`, `getNativeTensorArtifact` and `meta` still answer for held artifacts only.
   */
  note?(meta: NeuraleseBlockMeta): void;
  /** Keep a native artifact through garbage collection (for example while a file or a running call refers to it). */
  pin(id: string): Promise<void>;
  unpin(id: string): Promise<void>;
  /** Drop every unpinned artifact that `referenced` does not name. Returns the IDs removed. */
  collect(referenced: ReadonlySet<string>): Promise<string[]>;
  /** Exact positional-KV/hybrid-state and named tensor artifacts share this store's ownership lifecycle. */
  putNativeState(artifact: Omit<NativeStateArtifact, 'id'>): Promise<NativeStateArtifact>;
  getNativeState(id: string): Promise<NativeStateArtifact | undefined>;
  hasNativeState(id: string): Promise<boolean>;
  /**
   * The one handoff of native state between stores and engines: its wire (the `natlang.native-state/1` safetensors
   * bytes, the Python block store's file format), kept as received. `putNativeStateWire` verifies it once (header,
   * finite values and content ID in one pass over views; `verifiedId` when the caller verified exactly these bytes)
   * and stores the bytes as they are; `getNativeStateWire` returns the stored bytes. Neither decodes into copies.
   */
  putNativeStateWire?(wire: Uint8Array, verifiedId?: string): Promise<NativeStateArtifact>;
  getNativeStateWire?(id: string): Promise<Uint8Array | undefined>;
  putNativeTensorArtifact(artifact: Omit<NativeTensorArtifact, 'id'>): Promise<NativeTensorArtifact>;
  putNativeTensorArtifactWire?(wire: Uint8Array, verifiedId?: string): Promise<NativeTensorArtifact>;
  getNativeTensorArtifact(id: string): Promise<NativeTensorArtifact | undefined>;
  hasNativeTensorArtifact(id: string): Promise<boolean>;
}

const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567';

function base32(bytes: Uint8Array): string {
  let bits = 0, value = 0, out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += BASE32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

const NATIVE_DTYPE_BYTES: Record<NativeStateDtype, number> = { F16: 2, BF16: 2, F32: 4, F64: 8, I64: 8 };
const NATIVE_FLOAT_DTYPE_BYTES: Record<NativeTensorDtype, number> = { F16: 2, BF16: 2, F32: 4, F64: 8 };
const SHA256 = /^[0-9a-f]{64}$/;
function validNativeAdapterScaleHex(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  if (/^-?0x0\.0p\+0$/.test(value)) return true;
  const match = /^-?0x([01])\.([0-9a-f]{13})p([+-]\d+)$/.exec(value);
  if (!match) return false;
  const exponent = Number(match[3]);
  if (match[3] !== `${exponent >= 0 ? '+' : ''}${exponent}` || exponent < -1022 || exponent > 1023) return false;
  return match[1] === '1' || exponent === -1022 && Number.parseInt(match[2]!, 16) !== 0;
}

export function validateNativeAdapterBinding(binding: NativeAdapterBinding, metadata: NativeModelIdentity): void {
    const base = binding?.base_native_identity;
    if (!metadata || !binding || binding.schema !== 'natlang.native-adapter/1' || !base ||
        Object.keys(base).sort().join(',') !== 'architecture,checkpoint_sha256,embedding_weight_sha256,tokenizer_fingerprint' ||
        !SHA256.test(base.checkpoint_sha256) || !nativeModelIdentityEqual(base, {
          checkpoint_sha256: base.checkpoint_sha256, tokenizer_fingerprint: metadata.tokenizer_fingerprint,
          embedding_weight_sha256: metadata.embedding_weight_sha256, architecture: metadata.architecture }) ||
        !Array.isArray(binding.adapters) || !binding.adapters.length ||
        binding.adapters.some(entry => !entry || Object.keys(entry).sort().join(',') !== 'id,scale_hex' ||
          !/^nnt1_[a-z2-7]{52}$/.test(entry.id) || !validNativeAdapterScaleHex(entry.scale_hex)) ||
        Object.keys(binding).sort().join(',') !== 'adapters,base_native_identity,schema')
      throw new RangeError('invalid native adapter state binding');
    const hash = [...digest(new TextEncoder().encode(nativeCanonicalJson(binding)))].map(value => value.toString(16).padStart(2, '0')).join('');
    if (hash !== metadata.checkpoint_sha256) throw new RangeError('native state differs from its exact adapted model identity');
}

/** Exact actor receipt verifier; importing another actor is always caller-declared. */
export function validateNativeAdapterStateConsumption(receipt: NativeAdapterStateConsumption,
    source: NativeStateArtifact, target: NativeStateMetadata): void {
  const identity = (value: NativeModelIdentity): NativeModelIdentity => ({ checkpoint_sha256: value.checkpoint_sha256,
    tokenizer_fingerprint: value.tokenizer_fingerprint, embedding_weight_sha256: value.embedding_weight_sha256, architecture: value.architecture });
  const equal = (a: unknown, b: unknown): boolean => nativeCanonicalJson(a) === nativeCanonicalJson(b);
  const sourceIdentity = identity(source.metadata), targetIdentity = identity(target);
  const sourceBinding = source.metadata.adapter_binding ?? null, targetBinding = target.adapter_binding ?? null;
  if (!receipt || Object.keys(receipt).sort().join(',') !== 'base_native_identity,mode,schema,source_adapter_binding,source_native_identity,source_state_id,target_adapter_binding,target_native_identity,target_position_start,tokens' ||
      receipt.schema !== 'natlang.native-adapter-state-consumption/1' || receipt.mode !== 'same-base-adapter-state' ||
      source.metadata.schema !== 'neuralese.native-state/1' || receipt.source_state_id !== source.id ||
      !equal(receipt.source_native_identity, sourceIdentity) || !equal(receipt.target_native_identity, targetIdentity) ||
      !equal(receipt.source_adapter_binding, sourceBinding) || !equal(receipt.target_adapter_binding, targetBinding) ||
      !Number.isSafeInteger(receipt.target_position_start) || receipt.target_position_start < 0 ||
      receipt.tokens !== source.tensors.token_ids?.shape[0]) throw new RangeError('invalid exact-base adapter-state consumption receipt');
  if (sourceBinding) validateNativeAdapterBinding(sourceBinding, sourceIdentity);
  if (targetBinding) validateNativeAdapterBinding(targetBinding, targetIdentity);
  const sourceBase = sourceBinding?.base_native_identity ?? sourceIdentity;
  const targetBase = targetBinding?.base_native_identity ?? targetIdentity;
  if (!equal(sourceBase, targetBase) || !equal(receipt.base_native_identity, sourceBase))
    throw new RangeError('adapter-state consumption requires the exact same immutable base');
}

export function validateNativeInvocationActorReceipt(receipt: NativeInvocationActorReceipt, base: NativeModelIdentity): void {
  if (!receipt || Object.keys(receipt).sort().join(',') !== 'base_native_identity,invocations,schema' ||
      receipt.schema !== 'natlang.native-invocation-actors/1' || !nativeModelIdentityEqual(receipt.base_native_identity,base) ||
      !receipt.invocations || Array.isArray(receipt.invocations) || !Object.keys(receipt.invocations).length)
    throw new RangeError('native invocation actor receipt needs its exact base and complete inventory');
  for (const [name, actor] of Object.entries(receipt.invocations)) {
    if (!name || !actor || Object.keys(actor).sort().join(',') !== 'adapter_binding,native_identity' ||
        !actor.native_identity || Object.keys(actor.native_identity).sort().join(',') !== 'architecture,checkpoint_sha256,embedding_weight_sha256,tokenizer_fingerprint')
      throw new RangeError('native invocation actor identity is malformed');
    if (actor.adapter_binding === null) {
      if (!nativeModelIdentityEqual(actor.native_identity,base)) throw new RangeError('unadapted invocation differs from its base');
    } else {
      validateNativeAdapterBinding(actor.adapter_binding,actor.native_identity);
      if (!nativeModelIdentityEqual(actor.adapter_binding.base_native_identity,base))
        throw new RangeError('native invocation actor changed its immutable base');
    }
  }
}

export type NativeInvocationBehaviorPolicy = { schema: 'natlang.native-invocation-policy/1';
  base_native_identity: NativeModelIdentity; collector_policy_role: 'base-runtime-metadata';
  episodes: Record<string, NativeInvocationActorReceipt> };

export function validateNativeInvocationBehaviorPolicy(policy: NativeInvocationBehaviorPolicy, base: NativeModelIdentity): void {
  if (!policy || Object.keys(policy).sort().join(',') !== 'base_native_identity,collector_policy_role,episodes,schema' ||
      policy.schema !== 'natlang.native-invocation-policy/1' || policy.collector_policy_role !== 'base-runtime-metadata' ||
      !nativeModelIdentityEqual(policy.base_native_identity,base) || !policy.episodes || typeof policy.episodes !== 'object' ||
      Array.isArray(policy.episodes) || !Object.keys(policy.episodes).length)
    throw new RangeError('native invocation behavior policy needs its exact base and immutable episode inventory');
  for (const [episode,actors] of Object.entries(policy.episodes)) {
    if (!SHA256.test(episode)) throw new RangeError('native invocation behavior episode must bind exact original row bytes');
    validateNativeInvocationActorReceipt(actors,base);
  }
}

function validateNativeInvocationBehaviorProvenance(metadata: NativeTensorArtifactMetadata): NativeInvocationBehaviorPolicy | undefined {
  const policy = metadata.provenance.behavior_policy as NativeInvocationBehaviorPolicy | undefined;
  if (policy === undefined) {
    if (metadata.provenance.behavior_policy_sha256 !== undefined)
      throw new RangeError('native invocation behavior digest lacks its actual descriptor');
    return undefined;
  }
  validateNativeInvocationBehaviorPolicy(policy,metadata.native_identity);
  if (metadata.provenance.behavior_policy_sha256 !== hexDigest(nativeCanonicalJson(policy)))
    throw new RangeError('native invocation behavior descriptor digest changed');
  return policy;
}

function validateNativeInvocationSourceNames(metadata: NativeTensorArtifactMetadata, actors: NativeInvocationActorReceipt): void {
  const names=metadata.provenance.invocation_source_names as Record<string,string> | undefined;
  if (names !== undefined && (!names || typeof names !== 'object' || Array.isArray(names) ||
      Object.keys(names).some(key => !key) || Object.keys(names).length !== Object.keys(actors.invocations).length ||
      nativeCanonicalJson(Object.values(names).sort()) !== nativeCanonicalJson(Object.keys(actors.invocations).sort())))
    throw new RangeError('native invocation source names changed exact packed ownership');
}

function validateNativeState(metadata: NativeStateMetadata, tensors: Record<string, NativeStateTensor>): void {
  if (!metadata || metadata.schema !== 'neuralese.native-state/1' || typeof metadata.text !== 'string' ||
      typeof metadata.architecture !== 'string' || !metadata.architecture ||
      !SHA256.test(metadata.tokenizer_fingerprint) || !SHA256.test(metadata.checkpoint_sha256) ||
      !SHA256.test(metadata.embedding_weight_sha256) || !Array.isArray(metadata.layer_kinds) || !metadata.layer_kinds.length)
    throw new RangeError('invalid native-state metadata');
  if (metadata.adapter_binding !== undefined) validateNativeAdapterBinding(metadata.adapter_binding, metadata);
  validateNativeStateDerivation(metadata.derivation);
  if (metadata.producer_kind !== undefined && (!['text', 'span', 'capture'].includes(metadata.producer_kind) || metadata.derivation !== undefined))
    throw new RangeError('native state producer_kind is text, span or capture, and a derived state has none');
  const expected = new Set(['token_ids', 'positions', 'embeddings']);
  const count = (name: string, rank: number): number[] => {
    const tensor = tensors[name];
    if (!tensor || tensor.shape.length !== rank || tensor.shape.some((size, index) => !Number.isSafeInteger(size) || (index === 0 ? size < 0 : size <= 0)) ||
        !Number.isSafeInteger(tensor.shape.reduce((n, size) => n * size, 1)) ||
        tensor.data.length !== tensor.shape.reduce((n, size) => n * size, 1) * NATIVE_DTYPE_BYTES[tensor.dtype])
      throw new RangeError(`invalid native-state tensor ${name}`);
    return tensor.shape;
  };
  const ids = tensors.token_ids, positions = tensors.positions;
  const tokenShape = count('token_ids', 1), positionShape = count('positions', 1), embeddingShape = count('embeddings', 2);
  if (ids!.dtype !== 'I64' || positions!.dtype !== 'I64' || tokenShape[0] !== positionShape[0] ||
      embeddingShape[0] !== tokenShape[0])
    throw new RangeError('native-state token axes or integer tensor types differ');
  const i64 = (tensor: NativeStateTensor) => new DataView(tensor.data.buffer, tensor.data.byteOffset, tensor.data.byteLength);
  const iv = i64(ids!), pv = i64(positions!);
  for (let i = 0; i < tokenShape[0]!; i++) {
    const token = iv.getBigInt64(i * 8, true), position = pv.getBigInt64(i * 8, true);
    if (token < 0n || position < 0n || (i && position !== pv.getBigInt64((i - 1) * 8, true) + 1n))
      throw new RangeError('native-state token IDs or positions are invalid');
  }
  const finite = (name: string, tensor: NativeStateTensor) => {
    if (tensor.dtype === 'I64') throw new RangeError(`native-state ${name} must be floating point`);
    const view = new DataView(tensor.data.buffer, tensor.data.byteOffset, tensor.data.byteLength);
    for (let at = 0; at < tensor.data.length; at += NATIVE_DTYPE_BYTES[tensor.dtype]) {
      let value: number;
      if (tensor.dtype === 'F16') {
        const h = view.getUint16(at, true), sign = h & 0x8000 ? -1 : 1, exponent = (h >> 10) & 31, mantissa = h & 1023;
        value = exponent === 31 ? Number.NaN : sign * (exponent === 0 ? mantissa * 2 ** -24 : (1 + mantissa / 1024) * 2 ** (exponent - 15));
      } else if (tensor.dtype === 'BF16') {
        const bits = view.getUint16(at, true) << 16;
        const word = new ArrayBuffer(4), wordView = new DataView(word);
        wordView.setUint32(0, bits, true);
        value = wordView.getFloat32(0, true);
      } else value = tensor.dtype === 'F32' ? view.getFloat32(at, true) : view.getFloat64(at, true);
      if (!Number.isFinite(value)) throw new RangeError(`native-state ${name} contains non-finite values`);
    }
  };
  finite('embeddings', tensors.embeddings!);
  for (let index = 0; index < metadata.layer_kinds.length; index++) {
    const kind = metadata.layer_kinds[index], prefix = `layers.${index}.`;
    if (kind === 'attention') {
      const k = count(`${prefix}raw_k`, 3), v = count(`${prefix}v`, 3), kt = tensors[`${prefix}raw_k`]!, vt = tensors[`${prefix}v`]!;
      if (k[0] !== tokenShape[0] || v.some((size, axis) => size !== k[axis]) || kt.dtype !== vt.dtype)
        throw new RangeError(`invalid native-state attention layer ${index}`);
      expected.add(`${prefix}raw_k`); expected.add(`${prefix}v`); finite(`${prefix}raw_k`, kt); finite(`${prefix}v`, vt);
    } else if (kind === 'finite_convolution') {
      const name = `${prefix}gated_inputs`, shape = count(name, 2), tensor = tensors[name]!;
      if (shape[0] !== tokenShape[0]) throw new RangeError(`invalid native-state convolution layer ${index}`);
      expected.add(name); finite(name, tensor);
    } else if (kind === 'gated_delta') {
      const names = ['mixed_qkv', 'z', 'b', 'a'];
      const shapes = names.map(name => {
        const tensorName = `${prefix}${name}`, shape = count(tensorName, 2), tensor = tensors[tensorName]!;
        if (shape[0] !== tokenShape[0]) throw new RangeError(`invalid native-state gated delta layer ${index}`);
        expected.add(tensorName); finite(tensorName, tensor); return shape;
      });
      if (shapes[2]![1] !== shapes[3]![1]) throw new RangeError(`invalid native-state gated delta gates ${index}`);
    } else throw new RangeError(`unsupported native-state layer kind ${String(kind)}`);
  }
  if (Object.keys(tensors).length !== expected.size || Object.keys(tensors).some(name => !expected.has(name)))
    throw new RangeError('native-state tensor inventory differs from its layer layout');
}
function u32(value: number): Uint8Array { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, value, true); return b; }
function u64(value: number): Uint8Array { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(value), true); return b; }
function joinBytes(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0)); let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; } return out;
}
export function nativeCanonicalJson(value: unknown): string {
  const sort = (item: unknown): unknown => Array.isArray(item) ? item.map(sort) :
    item && typeof item === 'object' ? Object.fromEntries(Object.keys(item).sort().map(key =>
      [key, sort((item as Record<string, unknown>)[key])])) : item;
  return JSON.stringify(sort(value));
}

function validateNativeTensorArtifact(metadata: NativeTensorArtifactMetadata,
    tensors: Record<string, NativeTensorValue>): void {
  if (!metadata || metadata.schema !== 'natlang.neuralese-native-tensor-artifact/1' ||
      !['parameter-set', 'parameter-gradient', 'parameter-update', 'state-gradient', 'optimizer-state', 'adapter-basis', 'adapter-coefficients', 'adapter-gradient', 'derivative-program'].includes(metadata.kind) ||
      !metadata.native_identity || !SHA256.test(metadata.native_identity.checkpoint_sha256) ||
      !SHA256.test(metadata.native_identity.tokenizer_fingerprint) ||
      !SHA256.test(metadata.native_identity.embedding_weight_sha256) ||
      typeof metadata.native_identity.architecture !== 'string' || !metadata.native_identity.architecture ||
      (metadata.source_artifact_id !== null && !/^(?:nzs1_|nnt1_)[a-z2-7]{52}$/.test(metadata.source_artifact_id)) ||
      !metadata.provenance || typeof metadata.provenance !== 'object' || Array.isArray(metadata.provenance) ||
      !tensors || typeof tensors !== 'object' || (!Object.keys(tensors).length && metadata.kind !== 'derivative-program'))
    throw new RangeError('invalid native tensor artifact metadata');
  if (metadata.kind === 'derivative-program') {
    validateNativeDerivativeArtifact(metadata.provenance);
    if (Object.keys(tensors).length) throw new RangeError('native derivative program stores metadata, never fake tensor payloads');
  }
  const derivativeTarget=validateNativeDerivativeTarget(metadata,tensors);
  validateNativeFunctionalActor(metadata,nativeCanonicalJson);
  validateNativeInvocationBehaviorProvenance(metadata);
  const actors = metadata.provenance.invocation_actors as NativeInvocationActorReceipt | undefined;
  if (actors) {
    validateNativeInvocationActorReceipt(actors,metadata.native_identity);
    validateNativeInvocationSourceNames(metadata,actors);
    if (metadata.provenance.actor_graph_sha256 !== hexDigest(nativeCanonicalJson(actors))) throw new RangeError('native invocation actor graph digest differs from its receipt');
    if (metadata.kind === 'adapter-gradient' && !derivativeTarget && !Object.values(actors.invocations).some(actor =>
        actor.adapter_binding?.adapters.some(entry => entry.id === metadata.source_artifact_id)))
      throw new RangeError('native invocation gradient target is not one of its exact actors');
  }
  if (metadata.kind === 'adapter-gradient' && metadata.provenance.adapter_binding !== undefined) {
    const binding = metadata.provenance.adapter_binding as NativeAdapterBinding;
    validateNativeAdapterBinding(binding, metadata.provenance.effective_native_identity as NativeModelIdentity);
    if (!nativeModelIdentityEqual(binding.base_native_identity, metadata.native_identity))
      throw new RangeError('native adapter gradient changed its exact base identity');
  }
  const inventory = Object.keys(tensors).sort().map(name => {
    const tensor = tensors[name]!;
    if (!name || !tensor || !(tensor.dtype in NATIVE_FLOAT_DTYPE_BYTES) || !Array.isArray(tensor.shape) ||
        !tensor.shape.length || tensor.shape.some(size => !Number.isSafeInteger(size) || size <= 0) ||
        !Number.isSafeInteger(tensor.shape.reduce((n, size) => n * size, 1)) ||
        tensor.data.length !== tensor.shape.reduce((n, size) => n * size, 1) * NATIVE_FLOAT_DTYPE_BYTES[tensor.dtype])
      throw new RangeError(`invalid native artifact tensor ${name}`);
    const view = new DataView(tensor.data.buffer, tensor.data.byteOffset, tensor.data.byteLength);
    for (let at = 0; at < tensor.data.length; at += NATIVE_FLOAT_DTYPE_BYTES[tensor.dtype]) {
      let value: number;
      if (tensor.dtype === 'F16') {
        const h = view.getUint16(at, true), sign = h & 0x8000 ? -1 : 1, exponent = (h >> 10) & 31, mantissa = h & 1023;
        value = exponent === 31 ? Number.NaN : sign * (exponent === 0 ? mantissa * 2 ** -24 : (1 + mantissa / 1024) * 2 ** (exponent - 15));
      } else if (tensor.dtype === 'BF16') {
        const word = new ArrayBuffer(4), wordView = new DataView(word);
        wordView.setUint32(0, view.getUint16(at, true) << 16, true); value = wordView.getFloat32(0, true);
      } else value = tensor.dtype === 'F32' ? view.getFloat32(at, true) : view.getFloat64(at, true);
      if (!Number.isFinite(value)) throw new RangeError(`native artifact tensor ${name} contains non-finite values`);
    }
    return { name, dtype: tensor.dtype, shape: [...tensor.shape] };
  });
  if (nativeCanonicalJson(metadata.tensors) !== nativeCanonicalJson(inventory))
    throw new RangeError('native tensor metadata differs from the exact named tensor inventory');
}

/** ID algorithm shared byte-for-byte with model.native_artifact.native_tensor_artifact_id. */
export function nativeTensorArtifactContentId(metadata: NativeTensorArtifactMetadata,
    tensors: Record<string, NativeTensorValue>, canonicalMetadata?: string): string {
  validateNativeTensorArtifact(metadata, tensors);
  const exact = canonicalMetadata ?? nativeCanonicalJson(metadata);
  if (nativeCanonicalJson(JSON.parse(exact)) !== nativeCanonicalJson(metadata))
    throw new RangeError('native artifact preserved metadata bytes differ from its actual fields');
  const metaBytes = new TextEncoder().encode(exact);
  const parts: Uint8Array[] = [new TextEncoder().encode('natlang.neuralese-native-tensor-artifact/1\0'),
    u64(metaBytes.length), metaBytes];
  for (const name of Object.keys(tensors).sort()) {
    const tensor = tensors[name]!, nameBytes = new TextEncoder().encode(name);
    const descriptor = new TextEncoder().encode(nativeCanonicalJson({ dtype: tensor.dtype, shape: tensor.shape }));
    parts.push(u32(nameBytes.length), nameBytes, u32(descriptor.length), descriptor,
      u64(tensor.data.length), tensor.data);
  }
  return `nnt1_${base32(digest(joinBytes(parts)))}`;
}

/** Versioned native gradient/parameter safetensors body matching Python exactly. */
export function encodeNativeTensorArtifact(artifact: Omit<NativeTensorArtifact, 'id'>): Uint8Array {
  const id = nativeTensorArtifactContentId(artifact.metadata, artifact.tensors, artifact.canonicalMetadata);
  const entries: Record<string, unknown> = {}, payloads: Uint8Array[] = [];
  let offset = 0;
  for (const name of Object.keys(artifact.tensors).sort()) {
    const tensor = artifact.tensors[name]!;
    entries[name] = { dtype: tensor.dtype, shape: tensor.shape, data_offsets: [offset, offset + tensor.data.length] };
    payloads.push(tensor.data); offset += tensor.data.length;
  }
  const exact = artifact.canonicalMetadata ?? nativeCanonicalJson(artifact.metadata);
  entries.__metadata__ = { 'natlang.native_tensor_artifact': `{"id":${JSON.stringify(id)},${exact.slice(1)}` };
  const raw = new TextEncoder().encode(nativeCanonicalJson(entries));
  const header = new Uint8Array(Math.ceil(raw.length / 8) * 8).fill(0x20); header.set(raw);
  return joinBytes([u64(header.length), header, ...payloads]);
}

export function decodeNativeTensorArtifact(bytes: Uint8Array, verifiedId?: string): NativeTensorArtifact {
  if (bytes.length < 8) throw new RangeError('not a native tensor artifact safetensors file');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), headerSize = Number(view.getBigUint64(0, true));
  if (!Number.isSafeInteger(headerSize) || 8 + headerSize > bytes.length) throw new RangeError('native tensor artifact header exceeds body');
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + headerSize))) as Record<string, unknown>;
  const metadataText = (header.__metadata__ as Record<string, unknown> | undefined)?.['natlang.native_tensor_artifact'];
  if (typeof metadataText !== 'string') throw new RangeError('missing canonical native tensor artifact metadata');
  const stored = JSON.parse(metadataText) as NativeTensorArtifactMetadata & { id?: string };
  const { id, ...metadata } = stored;
  const payload = bytes.subarray(8 + headerSize), tensors: Record<string, NativeTensorValue> = {}, spans: [number, number][] = [];
  for (const [name, raw] of Object.entries(header)) {
    if (name === '__metadata__') continue;
    const entry = raw as { dtype?: NativeTensorDtype; shape?: number[]; data_offsets?: [number, number] };
    if (!entry || !entry.dtype || !(entry.dtype in NATIVE_FLOAT_DTYPE_BYTES) || !Array.isArray(entry.shape) ||
        !Array.isArray(entry.data_offsets) || entry.data_offsets.length !== 2)
      throw new RangeError(`invalid native artifact descriptor ${name}`);
    const [start, end] = entry.data_offsets, count = entry.shape.reduce((n, size) => n * size, 1);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end - start !== count * NATIVE_FLOAT_DTYPE_BYTES[entry.dtype] || end > payload.length)
      throw new RangeError(`invalid native artifact byte range ${name}`);
    spans.push([start, end]); tensors[name] = { dtype: entry.dtype, shape: [...entry.shape], data: payload.subarray(start, end) };
  }
  spans.sort((a, b) => a[0] - b[0]);
  if (!spans.length ? metadata.kind !== 'derivative-program' || payload.length !== 0 :
      spans[0]![0] !== 0 || spans.at(-1)![1] !== payload.length ||
      spans.some((span, index) => index > 0 && spans[index - 1]![1] !== span[0]))
    throw new RangeError('native tensor artifact payload has gaps or overlaps');
  const prefix = `{"id":${JSON.stringify(id)},`;
  const canonicalMetadata = metadataText.startsWith(prefix) ? '{' + metadataText.slice(prefix.length) : undefined;
  if (verifiedId !== undefined) {
    if (id !== verifiedId) throw new RangeError(`native tensor artifact ID mismatch: ${String(id)}`);
    return { id: verifiedId, metadata, tensors, canonicalMetadata };
  }
  const actual = nativeTensorArtifactContentId(metadata, tensors, canonicalMetadata);
  if (actual !== id) throw new RangeError(`native tensor artifact ID mismatch: ${actual}`);
  return { id: actual, metadata, tensors, canonicalMetadata };
}

/** Versioned ID shared byte-for-byte with `serve.store.native_state_id` (Python). */
export function nativeStateContentId(metadata: NativeStateMetadata, tensors: Record<string, NativeStateTensor>): string {
  validateNativeState(metadata, tensors);
  const metaBytes = new TextEncoder().encode(nativeCanonicalJson(metadata));
  // Hashed incrementally: the tensors are never joined into one more copy of the state.
  const hash = sha256.create();
  for (const part of [new TextEncoder().encode('natlang.native-state/1\0'), u64(metaBytes.length), metaBytes]) hash.update(part);
  for (const name of Object.keys(tensors).sort()) {
    const tensor = tensors[name]!;
    const elements = tensor.shape.reduce((product, size) => product * size, 1);
    if (!tensor.shape.length || tensor.shape.some((size, index) => !Number.isSafeInteger(size) || (index === 0 ? size < 0 : size <= 0)) ||
        tensor.data.length !== elements * NATIVE_DTYPE_BYTES[tensor.dtype]) throw new RangeError(`invalid native tensor ${name}`);
    const nameBytes = new TextEncoder().encode(name);
    const descriptor = new TextEncoder().encode(nativeCanonicalJson({ dtype: tensor.dtype, shape: tensor.shape }));
    for (const part of [u32(nameBytes.length), nameBytes, u32(descriptor.length), descriptor, u64(tensor.data.length), tensor.data])
      hash.update(part);
  }
  return `nzs1_${base32(hash.digest())}`;
}

/** Multi-tensor safetensors body matching Python `encode_native_state`. */
export function encodeNativeState(artifact: Omit<NativeStateArtifact, 'id'>): Uint8Array {
  return encodeNativeStateWire(artifact).wire;
}

/** The content ID and wire of a native state (one hash pass, one copy into the wire). */
export function encodeNativeStateWire(artifact: Omit<NativeStateArtifact, 'id'>): { id: string; wire: Uint8Array } {
  const id = nativeStateContentId(artifact.metadata, artifact.tensors);
  const entries: Record<string, unknown> = {};
  const payloads: Uint8Array[] = [];
  let offset = 0;
  for (const name of Object.keys(artifact.tensors).sort()) {
    const tensor = artifact.tensors[name]!;
    entries[name] = { dtype: tensor.dtype, shape: tensor.shape, data_offsets: [offset, offset + tensor.data.length] };
    payloads.push(tensor.data); offset += tensor.data.length;
  }
  entries.__metadata__ = { 'natlang.native_state': nativeCanonicalJson({ id, ...artifact.metadata }) };
  let header = new TextEncoder().encode(nativeCanonicalJson(entries));
  const aligned = new Uint8Array(Math.ceil(header.length / 8) * 8).fill(0x20); aligned.set(header); header = aligned;
  const body = joinBytes([u64(header.length), header, ...payloads]);
  return { id, wire: body };
}

/** Exponent masks: a float is non-finite iff all its exponent bits are set (Python `serve/store.py` `_NONFINITE`). */
function checkNativeStateFinite(tensors: Record<string, NativeStateTensor>): void {
  for (const [name, tensor] of Object.entries(tensors)) {
    const { data } = tensor;
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let bad = false;
    if (tensor.dtype === 'F32') for (let at = 0; at < data.length && !bad; at += 4) bad = (view.getUint32(at, true) & 0x7f800000) === 0x7f800000;
    else if (tensor.dtype === 'BF16') for (let at = 0; at < data.length && !bad; at += 2) bad = (view.getUint16(at, true) & 0x7f80) === 0x7f80;
    else if (tensor.dtype === 'F16') for (let at = 0; at < data.length && !bad; at += 2) bad = (view.getUint16(at, true) & 0x7c00) === 0x7c00;
    else if (tensor.dtype === 'F64') for (let at = 0; at < data.length && !bad; at += 8) bad = (view.getUint32(at + 4, true) & 0x7ff00000) === 0x7ff00000;
    if (bad) throw new RangeError(`native state ${name} contains non-finite values`);
  }
}

/**
 * Decode and verify an immutable native state safetensors artifact. Tensors are views of `bytes` (no copy). With
 * `verifiedId` (these exact bytes were verified before, e.g. by the store that holds them) only the header and layout
 * are checked; otherwise every float is checked finite and the content ID recomputed in one pass.
 */
export function decodeNativeState(bytes: Uint8Array, verifiedId?: string): NativeStateArtifact {
  if (bytes.length < 8) throw new RangeError('not a native state safetensors file');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerSize = Number(view.getBigUint64(0, true));
  if (!Number.isSafeInteger(headerSize) || 8 + headerSize > bytes.length) throw new RangeError('native state header exceeds the body');
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + headerSize))) as Record<string, unknown>;
  const metaField = (header.__metadata__ as Record<string, unknown> | undefined)?.natlang_native_state;
  // Safetensors metadata keys cannot contain dots in some consumers, so the
  // wire uses the dotted key as the canonical spelling and this fallback only
  // makes malformed third-party rewrites fail with a clear error.
  const metadataText = (header.__metadata__ as Record<string, unknown> | undefined)?.['natlang.native_state'];
  if (typeof metadataText !== 'string' || metaField !== undefined) throw new RangeError('missing canonical native-state metadata');
  const stored = JSON.parse(metadataText) as NativeStateMetadata & { id?: string };
  const { id, ...metadata } = stored;
  if (metadata.schema !== 'neuralese.native-state/1' || typeof metadata.text !== 'string' ||
      typeof metadata.architecture !== 'string' || !Array.isArray(metadata.layer_kinds))
    throw new RangeError('unsupported native state metadata');
  const payload = bytes.subarray(8 + headerSize);
  const tensors: Record<string, NativeStateTensor> = {};
  const spans: Array<[number, number]> = [];
  for (const [name, raw] of Object.entries(header)) {
    if (name === '__metadata__') continue;
    const entry = raw as { dtype?: NativeStateDtype; shape?: number[]; data_offsets?: [number, number] };
    if (!entry || !entry.dtype || !(entry.dtype in NATIVE_DTYPE_BYTES) || !Array.isArray(entry.shape) ||
        !entry.shape.length || entry.shape.some((size, index) => !Number.isSafeInteger(size) || (index === 0 ? size < 0 : size <= 0)) ||
        !Array.isArray(entry.data_offsets) || entry.data_offsets.length !== 2)
      throw new RangeError(`invalid native tensor descriptor ${name}`);
    const [start, end] = entry.data_offsets;
    const count = entry.shape.reduce((n, size) => n * size, 1);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end - start !== count * NATIVE_DTYPE_BYTES[entry.dtype] || end > payload.length)
      throw new RangeError(`invalid native tensor byte range ${name}`);
    spans.push([start, end]);
    tensors[name] = { dtype: entry.dtype, shape: [...entry.shape], data: payload.subarray(start, end) };  // views of the immutable body, no copy
  }
  spans.sort((a, b) => a[0] - b[0]);
  if (!spans.length || spans[0]![0] !== 0 || spans.at(-1)![1] !== payload.length ||
      spans.some((span, index) => index > 0 && spans[index - 1]![1] !== span[0]))
    throw new RangeError('native state tensor payload has gaps or overlaps');
  if (verifiedId !== undefined) {
    if (id !== verifiedId) throw new RangeError(`native state content ID mismatch: ${String(id)}`);
    validateNativeState(metadata, tensors);
    return { id: verifiedId, metadata, tensors };
  }
  checkNativeStateFinite(tensors);
  const actual = nativeStateContentId(metadata, tensors);
  if (actual !== id) throw new RangeError(`native state content ID mismatch: ${actual}`);
  return { id: actual, metadata, tensors };
}

/** A caller's handle on a stored native state: its own metadata, tensors as views of the stored (immutable) bytes. */
export function nativeStateView(artifact: NativeStateArtifact): NativeStateArtifact {
  return { id: artifact.id, metadata: structuredClone(artifact.metadata), tensors: Object.fromEntries(
    Object.entries(artifact.tensors).map(([name, tensor]) => [name, { ...tensor, shape: [...tensor.shape] }])) };
}

/** A caller's handle on a stored native tensor artifact: its own metadata, tensors as views of the stored bytes. */
export function nativeTensorView(artifact: NativeTensorArtifact): NativeTensorArtifact {
  return {
    id: artifact.id,
    metadata: structuredClone(artifact.metadata),
    tensors: Object.fromEntries(
      Object.entries(artifact.tensors).map(([name, tensor]) => [name, { ...tensor, shape: [...tensor.shape] }]),
    ),
    ...(artifact.canonicalMetadata !== undefined ? { canonicalMetadata: artifact.canonicalMetadata } : {}),
  };
}

/** Process-local store; the default for runtimes without a model-side store, and for tests. */
export class MemoryNeuraleseStore implements NeuraleseStore {
  /** Native states as their wires (kept as received) and the decoded views of them. */
  private readonly nativeStates = new Map<string, NativeStateArtifact>();
  private readonly nativeWires = new Map<string, Uint8Array>();
  private readonly nativeTensorArtifacts = new Map<string, NativeTensorArtifact>();
  /** Metadata of blocks held elsewhere (`note`). */
  private readonly noted = new Map<string, NeuraleseBlockMeta>();
  private readonly pins = new Map<string, number>();
  async meta(id: string): Promise<NeuraleseBlockMeta | undefined> {
    const found = this.peek(id);
    return found && { ...found };
  }
  async has(id: string): Promise<boolean> { return this.nativeStates.has(id) || this.nativeTensorArtifacts.has(id); }
  async putNativeState(artifact: Omit<NativeStateArtifact, 'id'>): Promise<NativeStateArtifact> {
    const { id, wire } = encodeNativeStateWire(artifact);
    return this.putNativeStateWire(wire, id);
  }
  async putNativeStateWire(wire: Uint8Array, verifiedId?: string): Promise<NativeStateArtifact> {
    const found = verifiedId !== undefined ? this.nativeStates.get(verifiedId) : undefined;
    if (found) return nativeStateView(found);
    const stored = decodeNativeState(wire, verifiedId);
    if (stored.metadata.derivation) await verifyNativeStateDerivation(this, stored, new Set(), false);
    if (!this.nativeStates.has(stored.id)) {
      this.nativeStates.set(stored.id, stored); this.nativeWires.set(stored.id, wire); this.noted.delete(stored.id);
    }
    return nativeStateView(this.nativeStates.get(stored.id)!);
  }
  async getNativeState(id: string): Promise<NativeStateArtifact | undefined> {
    const found = this.nativeStates.get(id);
    return found && nativeStateView(found);
  }
  async getNativeStateWire(id: string): Promise<Uint8Array | undefined> { return this.nativeWires.get(id); }
  async hasNativeState(id: string): Promise<boolean> { return this.nativeStates.has(id); }
  async putNativeTensorArtifact(artifact: Omit<NativeTensorArtifact, 'id'>): Promise<NativeTensorArtifact> {
    await verifyNativeDerivativeGradientOrigin(this,artifact);
    const wire = encodeNativeTensorArtifact(artifact), stored = decodeNativeTensorArtifact(wire);
    const found = this.nativeTensorArtifacts.get(stored.id);
    if (found) return nativeTensorView(found);
    this.nativeTensorArtifacts.set(stored.id, stored); this.noted.delete(stored.id);
    return nativeTensorView(stored);
  }
  async putNativeTensorArtifactWire(wire: Uint8Array, verifiedId?: string): Promise<NativeTensorArtifact> {
    const found = verifiedId !== undefined ? this.nativeTensorArtifacts.get(verifiedId) : undefined;
    if (found) return nativeTensorView(found);
    const stored = decodeNativeTensorArtifact(wire, verifiedId);
    await verifyNativeDerivativeGradientOrigin(this, stored);
    if (!this.nativeTensorArtifacts.has(stored.id)) {
      this.nativeTensorArtifacts.set(stored.id, stored); this.noted.delete(stored.id);
    }
    return nativeTensorView(this.nativeTensorArtifacts.get(stored.id)!);
  }
  async getNativeTensorArtifact(id: string): Promise<NativeTensorArtifact | undefined> {
    const found = this.nativeTensorArtifacts.get(id); return found && nativeTensorView(found);
  }
  async hasNativeTensorArtifact(id: string): Promise<boolean> { return this.nativeTensorArtifacts.has(id); }
  peek(id: string): NeuraleseBlockMeta | undefined {
    const native = this.nativeStates.get(id);
    const tensor = this.nativeTensorArtifacts.get(id);
    const found = (native && nativeStateBlockMeta(native)) ??
      (tensor && nativeTensorArtifactBlockMeta(tensor)) ?? this.noted.get(id);
    return found && { ...found };
  }
  note(meta: NeuraleseBlockMeta): void {
    if (!this.nativeStates.has(meta.id) && !this.nativeTensorArtifacts.has(meta.id)) this.noted.set(meta.id, { ...meta });
  }
  async pin(id: string): Promise<void> {
    if (!this.nativeStates.has(id) && !this.nativeTensorArtifacts.has(id)) throw new Error(`neuralese-unknown-native-artifact: ${id}`);
    this.pins.set(id, (this.pins.get(id) ?? 0) + 1);
  }
  async unpin(id: string): Promise<void> {
    const count = (this.pins.get(id) ?? 0) - 1;
    if (count > 0) this.pins.set(id, count); else this.pins.delete(id);
  }
  async collect(referenced: ReadonlySet<string>): Promise<string[]> {
    referenced = await nativeArtifactDependencyClosure(this, [...referenced, ...this.pins.keys()]);
    const removed: string[] = [];
    for (const id of [...this.nativeStates.keys(), ...this.nativeTensorArtifacts.keys()])
      if (!referenced.has(id) && !this.pins.has(id)) {
        this.nativeStates.delete(id); this.nativeWires.delete(id); this.nativeTensorArtifacts.delete(id); removed.push(id);
      }
    for (const id of [...this.noted.keys()]) if (!referenced.has(id)) this.noted.delete(id);
    return removed;
  }
  get size(): number { return this.nativeStates.size + this.nativeTensorArtifacts.size; }
}

/** Write port: records a model's native-state output as a stored artifact.
 * Returned type/producer/truncation describe this write occurrence. The content
 * store may retain an earlier producer for an identical payload; occurrence receipts
 * remain separate from the content-addressed artifact.
 */
export interface NeuralesePort {
  readonly dialect: string;
  /** The writer forces the supplied source text and does not sample completion tokens. */
  readonly forcedText?: true;
  /**
   * Write `text` as a state. `context` is the producing call it is written at the end of (its request, and its exact
   * prompt and sampled reply ids when the server reported them); without one the writer uses its own producer call
   * for a value with none (`serve/engine.py` `text_producer_messages`). A state is never written from the text alone.
   */
  write(text: string, options?: { type?: string; producer?: Record<string, unknown>; truncated?: boolean;
    context?: NativeWriteContext }): Promise<NeuraleseBlockMeta>;
}

/**
 * The producing call of a Neuralese text write (DECISIONS 2026-11-25): its messages and tools as sent and, when the
 * server reported them, its exact prompt (`prompt`, or `promptSegments` with the states it imported) and sampled reply
 * ids. The state is the span written after that reply; the consumer receives only the span's rows.
 */
export type NativeWriteContext = { messages: unknown[]; tools: unknown[]; prompt?: number[];
  promptSegments?: ({ kind: 'tokens'; token_ids: number[] } | { kind: 'native_state'; id: string })[]; reply?: number[];
  /** The chat-template switches the call was rendered with (an operator's `{enable_thinking: false}`). */
  chat_template_kwargs?: Record<string, unknown> };
