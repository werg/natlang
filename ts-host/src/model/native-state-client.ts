/** Exact native state service plumbing shared by typed writes, body init and views. */
import { fetchModel } from '../model/chat-completion.js';
import { HttpNeuraleseStore, requestNativeStateIds, restoreNativeArtifacts, restoreNativeStates } from '../model/neuralese-server.js';
import { archiveNativeTensorFrom, archiveNativeArtifactFrom, nativeStateBlockMeta, type NativeStateArtifact, type NeuraleseBlockMeta,
  type NeuralesePort, type NeuraleseStore, type NativeWriteContext, type NativeAdapterStateConsumption, type NativeAdapterBinding, validateNativeAdapterStateConsumption, nativeCanonicalJson } from '../native/neuralese-store.js';
import { hexDigest } from '../native/hash.js';
import { neuraleseServerInfo, serves, type NeuraleseServerInfo } from '../model/neuralese-info.js';
import { nativeStateConsumerFromInfo, type NeuraleseRuntimeOptions } from '../native/neuralese.js';

export type { NativeAdapterStateConsumption } from '../native/neuralese-store.js';

import type {NativeStateDerivation} from '../native/native-derivative-contract.js';
import type { NativeCapture } from '../native/operator-frames.js';

export type NativeSourceCapture = { policy: { checkpoint_sha256: string; tokenizer_fingerprint: string;
  embedding_weight_sha256: string; architecture: string };
  adapter_binding?: NativeAdapterBinding | null;
  segments: ({ kind: 'tokens'; token_ids: number[]; producing: boolean[] } |
    { kind: 'native_state'; id: string; token_count?: number; native_identity: Record<string, string>; adapter_state_consumption?: NativeAdapterStateConsumption;state_derivation?:NativeStateDerivation;stop_gradient?:true;source_occurrence?:string })[];
  payload_start: number; payload_stop: number; imports?: { id: string; mode: string; stop_gradient?:true;source_occurrence?:string; observed_native_state_id?: string;
    adapter_state_consumption?: NativeAdapterStateConsumption;state_derivation?:NativeStateDerivation;
  }[] };
export type NativeTextResult = { id: string; native_state: Record<string, unknown>; source_capture: NativeSourceCapture;
  source_text_sha256: string; source_text?: string; init?: Record<string, unknown>; gate?: null };
export type NativeClientOptions = { endpoint: string; headers?: Record<string, string>; store: NeuraleseStore;
  info?: NeuraleseServerInfo };

/** Build the complete shared-state runtime binding for a server-backed native actor. */
export async function nativeStateRuntimeOptions(options: NativeClientOptions, settings: {
  /** `required` fails during setup if the server cannot produce native state; `available` permits read-only use. */
  write?: 'required' | 'available';
} = {}): Promise<NeuraleseRuntimeOptions> {
  const info = options.info ?? await neuraleseServerInfo(options.endpoint, { headers: options.headers });
  const native = info.native_state as { enabled?: boolean } | undefined;
  if (native?.enabled !== true)
    return failure('neuralese-native-state-unavailable', 'the server does not declare its shared-state reader identity');
  const dialect = info.dialects?.[0];
  if (typeof dialect !== 'string' || !dialect)
    return failure('neuralese-native-state-unavailable', 'the server must declare its native value dialect');
  const canWrite = serves(info, 'native.text-write');
  // Servers advertising `native.text-write` / `native.capture` (Python native, SGLang, and upgraded managed
  // llama-server) use the direct endpoints. Older `native_state.production` servers without those capabilities fall
  // back to grammar-forced produce spans (`grammarWritePort` / `grammarCapture`).
  const production = (native as { production?: boolean }).production === true;
  if (settings.write !== 'available' && !canWrite && !production)
    return failure('neuralese-native-text-write-unavailable', 'the server must explicitly advertise native.text-write');
  const nativeStateConsumer = nativeStateConsumerFromInfo(info);
  if (!nativeStateConsumer)
    return failure('neuralese-native-state-unavailable', 'the server must declare native identity and consumption modes');
  const { grammarCapture, grammarWritePort } = await import('./native-operator.js');
  const port = canWrite ? await nativeStateWritePort({ ...options, info }) :
    production ? grammarWritePort({ ...options, info }) : undefined;
  const capture = serves(info, 'native.capture') ? serverCapture({ ...options, info }) :
    production ? grammarCapture({ ...options, info }) : undefined;
  const { materializeNativeStateSentinels } = await import('./neuralese-server.js');
  const prime = serves(info, 'native.init-body') ? async (call: { messages: unknown[]; tools: unknown[] }, placeholder: string,
      text: string, type: string) => (await nativeTextOperation({ ...options, info }, 'init-body', {
    messages: materializeNativeStateSentinels(call.messages), tools: call.tools, placeholder, text, type, gate: false })).meta : undefined;
  return { store: options.store, dialect, nativeStateConsumer, ...(prime ? { prime } : {}),
    nativeStateConsumerForCall: async () => nativeStateConsumerFromInfo(await neuraleseServerInfo(options.endpoint, { headers: options.headers })),
    ...(port ? { port } : {}), ...(capture ? { capture } : {}) };
}

const failure = (code: string, detail: string): never => { throw Object.assign(new Error(`${code}: ${detail}`), { code }); };

export async function archiveNativeState(options: NativeClientOptions, id: string): Promise<NativeStateArtifact> {
  if(!id.startsWith('nzs1_')) return failure('neuralese-native-source-integrity','native state archival requires an exact state ID');
  return await archiveNativeArtifactFrom(new HttpNeuraleseStore(options.endpoint,options.headers),options.store,id) as NativeStateArtifact;
}

/** Restore every native part before a contextual write, including nested tool arguments. */
export async function restoreNativeInputs(options: NativeClientOptions, value: unknown): Promise<void> {
  const remote = new HttpNeuraleseStore(options.endpoint, options.headers);
  await restoreNativeStates(remote, options.store, requestNativeStateIds([value]));
}

function validateSourceEnvelope(result: NativeTextResult, artifact: NativeStateArtifact, text: string): void {
  if (result.source_text_sha256 !== hexDigest(text) || artifact.metadata.text !== text)
    return failure('neuralese-native-source-integrity', 'native writer must preserve the exact supplied source text');
  const source = result.source_capture;
  if (!source || !Array.isArray(source.segments) || !source.policy)
    return failure('neuralese-native-source-integrity', 'native writer must return its actual source token, role and import capture');
  for (const name of ['checkpoint_sha256', 'tokenizer_fingerprint', 'embedding_weight_sha256', 'architecture'] as const)
    if (source.policy[name] !== artifact.metadata[name])
      return failure('neuralese-native-source-integrity', `source ${name} differs from the captured artifact`);
  for (const segment of source.segments) {
    if (segment.kind === 'tokens') {
      if (!Array.isArray(segment.token_ids) || !Array.isArray(segment.producing) ||
          segment.token_ids.length !== segment.producing.length ||
          segment.token_ids.some(token => !Number.isSafeInteger(token) || token < 0) ||
          segment.producing.some(role => typeof role !== 'boolean'))
        return failure('neuralese-native-source-integrity', 'source token IDs and producing flags disagree');
    } else if (segment.kind !== 'native_state' || !/^nzs1_[a-z2-7]{52}$/.test(segment.id) ||
        (segment.token_count !== undefined && (!Number.isSafeInteger(segment.token_count) || segment.token_count < 0)))
      return failure('neuralese-native-source-integrity', 'source capture contains an invalid native import');
  }
}

function validateSource(
  result: NativeTextResult,
  artifact: NativeStateArtifact,
  info: NeuraleseServerInfo,
  importedCounts: ReadonlyMap<string, number>,
): void {
  const source = result.source_capture;
  // payload_start / payload_stop are in logical sequence coordinates (counting both own tokens and imported
  // native_state rows, matching engine._capture_result, grammarCapture, init-body and lower_rollout_turns).
  const logicalTokens: (number | null)[] = [], logicalRoles: (boolean | null)[] = [];
  for (const segment of source.segments) {
    if (segment.kind === 'tokens') {
      for (let i = 0; i < segment.token_ids.length; i++) {
        logicalTokens.push(segment.token_ids[i]!);
        logicalRoles.push(segment.producing[i]!);
      }
    } else {
      const count = importedCounts.get(segment.id);
      if (count === undefined || (segment.token_count !== undefined && segment.token_count !== count))
        return failure('neuralese-native-source-integrity', `source import ${segment.id} token_count differs from its archived state`);
      for (let i = 0; i < count; i++) {
        logicalTokens.push(null);
        logicalRoles.push(null);
      }
    }
  }
  const start = source.payload_start, stop = source.payload_stop;
  const markers = (info.native_state as { role_marker_ids?: number[] }).role_marker_ids;
  if (!Array.isArray(markers) || markers.length !== 4 ||
      !Number.isSafeInteger(start) || !Number.isSafeInteger(stop) ||
      start < 1 || stop < start || stop >= logicalTokens.length ||
      logicalTokens[start - 1] !== markers[0] || logicalTokens[stop] !== markers[1] ||
      logicalRoles[start - 1] !== false || logicalRoles[stop] !== false)
    return failure('neuralese-native-source-integrity', 'native producer must include actual ordinary-role beginning and end markers around its payload');
  const ids = artifact.tensors.token_ids!, view = new DataView(ids.data.buffer, ids.data.byteOffset, ids.data.byteLength);
  if (stop - start !== ids.shape[0] || logicalRoles.slice(start, stop).some(role => role !== true) ||
      logicalTokens.slice(start, stop).some((token, index) => token === null || BigInt(token) !== view.getBigInt64(index * 8, true)))
    return failure('neuralese-native-source-integrity', 'captured payload tokens do not match the actual producer source span');
}

/**
 * A forced native write: `write-text` (text from position 0), `init-body` (text at its rendered position in a call) or
 * `capture` (a sampled reply's content in its own context: `prompt_token_ids`, `reply_token_ids`; the server returns
 * the captured text; OPERATORS_RESTORE_20261117.md §3.1).
 */
export async function nativeTextOperation(options: NativeClientOptions, operation: 'write-text' | 'init-body' | 'capture',
    body: Record<string, unknown> & { text?: string }): Promise<{ result: NativeTextResult; meta: NeuraleseBlockMeta }> {
  const info = options.info ?? await neuraleseServerInfo(options.endpoint, { headers: options.headers });
  const capability = operation === 'write-text' ? 'native.text-write' : operation === 'capture' ? 'native.capture' : 'native.init-body';
  if (!(info.native_state as { enabled?: boolean } | undefined)?.enabled || !serves(info, capability))
    return failure(`neuralese-${capability.replaceAll('.', '-')}-unavailable`, 'use a native server implementing this exact producer operation');
  if (!options.store.putNativeState || !options.store.getNativeState)
    return failure('neuralese-native-archive-unavailable', 'configure a native-capable archive before writing typed state');
  await restoreNativeInputs(options, body);
  if (Array.isArray(body.adapters)) {
    const ids = body.adapters.map(entry => typeof entry === 'string' ? entry : (entry as { id?: string }).id);
    if (ids.some(id => typeof id !== 'string')) return failure('neuralese-native-adapter-invalid', 'native adapters require exact coefficient artifact IDs');
    const missing = await restoreNativeArtifacts(new HttpNeuraleseStore(options.endpoint, options.headers), options.store, ids as string[]);
    if (missing.length) return failure('neuralese-unknown-native-artifact', `restore native adapter coefficients and bases ${missing.join(', ')}`);
  }
  // model-call-kind: native-forced-write (write-text / init-body) -- training/model-call-kinds.json
  const response = await fetchModel(`${options.endpoint.replace(/\/$/, '')}/v1/neuralese/native-states/${operation}`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...options.headers }, body: JSON.stringify(body) });
  if (!response.ok) return failure('neuralese-native-write', `${operation} failed (${response.status}): ${(await response.text()).slice(0, 1000)}`);
  const result = await response.json() as NativeTextResult;
  if (!/^nzs1_[a-z2-7]{52}$/.test(result.id)) return failure('neuralese-block-integrity', 'native writer returned no native content address');
  const artifact = await archiveNativeState(options, result.id);
  const text = operation === 'capture' ? result.source_text : body.text;
  if (typeof text !== 'string') return failure('neuralese-native-source-integrity', 'native writer must return its exact source text');
  validateSourceEnvelope(result, artifact, text);
  if (operation !== 'init-body' && nativeCanonicalJson(result.source_capture.adapter_binding ?? null) !==
      nativeCanonicalJson(artifact.metadata.adapter_binding ?? null))
    return failure('neuralese-native-source-integrity', 'text writer actor binding differs from its archived state');
  let logicalPosition = 0;
  const importedCounts = new Map<string, number>();
  const explicitSegments: { id: string; receipt: NativeAdapterStateConsumption }[] = [];
  for (const segment of result.source_capture.segments) {
    if (segment.kind === 'tokens') { logicalPosition += segment.token_ids.length; continue; }
    const imported = await archiveNativeState(options, segment.id);
    const importedTokens = imported.tensors.token_ids!.shape[0]!;
    importedCounts.set(segment.id, importedTokens);
    for (const key of ['checkpoint_sha256', 'tokenizer_fingerprint', 'embedding_weight_sha256', 'architecture'] as const)
      if (segment.native_identity?.[key] !== imported.metadata[key])
        return failure('neuralese-native-source-integrity', `source import ${segment.id} has an invalid ${key} binding`);
    const receipt = segment.adapter_state_consumption;
    if (receipt) {
      if ((body.native_state_modes as Record<string, unknown> | undefined)?.[segment.id] !== 'same-base-adapter-state')
        return failure('neuralese-native-source-integrity', 'adapter-state import was not explicitly requested');
      validateNativeAdapterStateConsumption(receipt, imported, artifact.metadata);
      if (receipt.target_position_start !== logicalPosition)
        return failure('neuralese-native-source-integrity', 'adapter-state import position differs from the actual source stream');
      explicitSegments.push({ id: segment.id, receipt });
    } else for (const key of ['checkpoint_sha256', 'tokenizer_fingerprint', 'embedding_weight_sha256', 'architecture'] as const)
      if (segment.native_identity[key] !== result.source_capture.policy[key])
        return failure('neuralese-native-source-integrity', 'source import differs from the source policy without an explicit actor receipt');
    logicalPosition += importedTokens;
  }
  validateSource(result, artifact, info, importedCounts);
  for (const imported of result.source_capture.imports ?? []) {
    const original = await archiveNativeState(options, imported.id);
    if (imported.mode === 'same-base-adapter-state') {
      const receipt = imported.adapter_state_consumption;
      const index = explicitSegments.findIndex(segment => segment.id === imported.id &&
        nativeCanonicalJson(segment.receipt) === nativeCanonicalJson(receipt));
      if (index < 0 || imported.observed_native_state_id !== imported.id || !receipt)
        return failure('neuralese-native-source-integrity', 'adapter-state import must bind its original artifact and exact source-stream receipt');
      validateNativeAdapterStateConsumption(receipt, original, artifact.metadata);
      explicitSegments.splice(index, 1);
      continue;
    }
    if (imported.adapter_state_consumption)
      return failure('neuralese-native-source-integrity', 'adapter-state receipt requires its explicit consumption mode');
    if (imported.mode === 'in-context-text') {
      // A text-written state or produce span read as its exact tokens in this producer's own context: the source
      // stream holds the tokens, and the receipt names the state they came from.
      if (imported.observed_native_state_id !== imported.id)
        return failure('neuralese-native-source-integrity', 'in-context text import must name the state whose tokens it read');
      continue;
    }
    if (imported.mode === 'best-effort-text-retokenization') {
      if (imported.observed_native_state_id)
        return failure('neuralese-native-source-integrity', 'text fallback cannot attest an imported native KV artifact');
      continue;
    }
    if (imported.mode !== 'exact-native-state' || !imported.observed_native_state_id)
      return failure('neuralese-native-source-integrity', 'native import must retain its exact observed state and actual consumption mode');
    const observed = await archiveNativeState(options, imported.observed_native_state_id);
    if (observed.metadata.schema !== 'neuralese.native-state/1' ||
        !result.source_capture.segments.some(segment => segment.kind === 'native_state' && segment.id === imported.observed_native_state_id))
      return failure('neuralese-native-source-integrity', 'native import observation is missing from the actual source stream');
    for (const key of ['checkpoint_sha256', 'tokenizer_fingerprint', 'embedding_weight_sha256', 'architecture'] as const)
      if (observed.metadata[key] !== result.source_capture.policy[key])
        return failure('neuralese-native-source-integrity', 'native import observation differs from the source policy');
    if (imported.id !== imported.observed_native_state_id)
      return failure('neuralese-native-source-integrity', 'exact native import must preserve its original artifact');
  }
  if (explicitSegments.length)
    return failure('neuralese-native-source-integrity', 'adapter-state source-stream receipt is missing its import observation');
  return { result, meta: { ...nativeStateBlockMeta(artifact), ...(typeof body.type === 'string' ? { type: body.type } : {}),
    producer: { ...(body.producer as Record<string, unknown> | undefined), native_source_capture: result.source_capture,
      source_text_sha256: result.source_text_sha256 } } };
}

/** `native.capture` on a server that implements it: the exact prompt and sampled reply ids, captured server-side. */
export function serverCapture(options: NativeClientOptions): NativeCapture {
  return async (call, extra = {}) => {
    if (!(call.prompt?.length || call.promptSegments?.length) || !call.reply?.length)
      return failure('neuralese-native-capture', 'native.capture needs the call\'s exact prompt and sampled reply ids');
    return (await nativeTextOperation(options, 'capture', { ...(call.promptSegments?.length ?
      { prompt_segments: call.promptSegments } : { prompt_token_ids: call.prompt }), reply_token_ids: call.reply,
      ...(call.select !== undefined ? { select: call.select } : {}), ...extra })).meta;
  };
}

/** The existing write-port interface, backed by actual native producer execution. */
export async function nativeStateWritePort(options: NativeClientOptions): Promise<NeuralesePort> {
  const info = options.info ?? await neuraleseServerInfo(options.endpoint, { headers: options.headers });
  const native = info.native_state as { enabled?: boolean; architecture?: string } | undefined;
  if (!native?.enabled || !native.architecture || !serves(info, 'native.text-write'))
    return failure('neuralese-native-text-write-unavailable', 'configure a native server with forced text producer support');
  const dialect = `native-state/${native.architecture}`;
  return { dialect, forcedText: true, async write(text, extra = {}) {
    const { context, ...rest } = extra;
    const rawProducerKind = typeof (rest as { producer_kind?: unknown }).producer_kind === 'string'
      ? (rest as { producer_kind: string }).producer_kind
      : (typeof rest.producer?.kind === 'string' ? rest.producer.kind : undefined);
    const producerKind = rawProducerKind === 'text' || rawProducerKind === 'span' || rawProducerKind === 'capture'
      ? rawProducerKind
      : undefined;
    return (await nativeTextOperation({ ...options, info }, 'write-text', {
      text,
      ...rest,
      ...(producerKind ? { producer_kind: producerKind } : {}),
      ...await writeContextBody(context),
    })).meta;
  } };
}

/**
 * The write-text request fields of a text write's producing call (`serve/engine.py` `write_context`): its exact prompt
 * and sampled reply ids, else its messages and tools for the server to render; none: the server's own producer call.
 */
export async function writeContextBody(context: NativeWriteContext | undefined): Promise<Record<string, unknown>> {
  if (!context) return {};
  if (context.promptSegments?.length) return { prompt_segments: context.promptSegments, reply_token_ids: context.reply ?? [] };
  if (context.prompt?.length) return { prompt_token_ids: context.prompt, reply_token_ids: context.reply ?? [] };
  const { materializeNativeStateSentinels } = await import('./neuralese-server.js');
  return { messages: materializeNativeStateSentinels(context.messages), tools: context.tools,
    ...(context.chat_template_kwargs ? { chat_template_kwargs: context.chat_template_kwargs } : {}) };
}
