/**
 * An explicitly configured, independent decision model over the System One HTTP API.
 * This is exact transport/schema plumbing: the model chooses among the complete allowed replies.
 * No generated answer, token likelihood, Neuralese state, or model-reported confidence is substituted for its
 * returned option probabilities. See llama.cpp tools/server/README.md, POST /v1/systemone.
 */
import type { DecisionRequest, DecisionScorer, DecisionScores } from '../protocol/model.js';
import { httpChatTransport, isStream, limitedTransport, openAIEndpointRoot, requestLimit,
  type HttpChatOptions, type RequestLimit } from './chat-completion.js';
import type { Scheduler } from './scheduler.js';
import { concurrentScoreMany } from './scoring.js';
import { hasNeuraleseSentinel } from '../native/neuralese.js';
import { hasImageSentinel, isImageValue } from '../native/image.js';

type Json = Record<string, unknown>;
export type SystemOneDecisionOptions = Pick<HttpChatOptions, 'endpoint' | 'model' | 'apiKey' | 'headers'> & {
  concurrency?: number | RequestLimit | Scheduler;
};
const QUESTION = 'return_value';
const INSTRUCTIONS = 'Which complete allowed assistant reply correctly answers the task in this conversation? Each option description is the exact allowed reply.';
const object = (value: unknown): Json | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Json : undefined;
const unsupported = (detail: string) => new Error(`systemone-decision-unsupported: ${detail}; use an instant text-only decision without native state or a scorer that supports this request`);
const invalid = (detail: string) => new Error(`systemone-decision-invalid: ${detail}`);

/** Reject opaque state or media anywhere in the conversation, including tool arguments, rather than stringify it. */
function textOnly(value: unknown): void {
  if (typeof value === 'string') {
    if (hasNeuraleseSentinel(value) || hasImageSentinel(value))
      throw unsupported('the conversation contains a native-state or image reference');
  } else if (Array.isArray(value)) {
    value.forEach(textOnly);
  } else {
    const record = object(value);
    if (!record) return;
    if (isImageValue(record) || ['native_state', 'teacher_text', 'image_url', 'input_audio', 'audio_url',
      'input_image', 'video_url', 'input_video', 'input_file'].includes(String(record.type)) ||
      '$neuralese' in record || '$nativeTensor' in record)
      throw unsupported('the conversation contains non-text content');
    Object.values(record).forEach(textOnly);
  }
}

/** Preserve message roles, text parts and tool-call metadata as JSON; never flatten a multimodal message to text. */
function requestBody(item: DecisionRequest, keys: string[]): Json {
  if (item.open_reply) throw unsupported('partial replies cannot be scored as complete choices');
  if (item.reasoning !== undefined || item.reasoning_ids !== undefined)
    throw unsupported('sampled reasoning and its token IDs are not supported');
  if (item.adapters?.length || item.native_state_modes !== undefined || item.native_recording)
    throw unsupported('adapters, native-state modes and native recording are not supported');
  if (item.split_tokenization) throw unsupported('tokenization alternatives are not decision probabilities');
  if (item.x_natlang_privileged_context !== undefined)
    throw unsupported('privileged native context cannot be rendered by this decision service');
  if (!Array.isArray(item.messages)) throw invalid('messages must be an array');
  for (const raw of item.messages) {
    const message = object(raw);
    if (!message || typeof message.role !== 'string') throw invalid('every message needs a role');
    const content = message.content;
    if (content !== undefined && content !== null && typeof content !== 'string' &&
      !(Array.isArray(content) && content.every(part => {
        const entry = object(part);
        return entry?.type === 'text' && typeof entry.text === 'string';
      }))) throw unsupported('message content must be text or text parts');
  }
  textOnly(item.messages);
  textOnly(item.options);
  return {
    state: { messages: item.messages },
    questions: { [QUESTION]: {
      type: 'choice',
      instructions: INSTRUCTIONS,
      criteria: Object.fromEntries(keys.map((key, index) => [key, item.options[index]!]))
    } }
  };
}

/** A zero-probability option stays exactly zero under the runtime's stable softmax while satisfying finite scores. */
function logProbability(probability: number): number {
  return probability === 0 ? -Number.MAX_VALUE : Math.log(probability);
}

function responseScores(raw: unknown, keys: string[]): DecisionScores {
  const body = object(raw), answers = object(body?.answers), answer = object(answers?.[QUESTION]);
  if (!answers || Object.keys(answers).length !== 1 || answer?.type !== 'choice')
    throw invalid('the service must return the requested choice answer');
  const probabilities = object(answer.probabilities);
  if (!probabilities || Object.keys(probabilities).length !== keys.length ||
      keys.some(key => !Object.hasOwn(probabilities, key)))
    throw invalid('the service must return exactly one probability for every offered option');
  const values = keys.map(key => probabilities[key]);
  if (!values.every((value): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1))
    throw invalid('option probabilities must be finite numbers between zero and one');
  const total = values.reduce((sum, value) => sum + value, 0);
  // Allow floating-point serialization noise, not omitted choices or arbitrary unnormalized scores.
  if (Math.abs(total - 1) > 1e-5) throw invalid('option probabilities must sum to one');
  if (typeof answer.choice !== 'string' || !keys.includes(answer.choice) ||
      (probabilities[answer.choice] as number) < Math.max(...values) - 1e-7)
    throw invalid('the returned choice must name a most probable offered option');
  const usage = object(body?.usage);
  if (body?.usage !== undefined && !usage) throw invalid('usage must be an object');
  if (usage?.input_tokens !== undefined && (!Number.isSafeInteger(usage.input_tokens) || (usage.input_tokens as number) < 0))
    throw invalid('input_tokens must be a nonnegative integer');
  if (usage?.output_tokens !== undefined && usage.output_tokens !== 0)
    throw invalid('a decision service must not generate output tokens');
  return {
    log_probs: values.map(logProbability), work: { requests: 1, completion_tokens: 0 },
    ...(usage?.input_tokens !== undefined ? { prompt_tokens: usage.input_tokens as number } : {})
  };
}

/**
 * Use an explicitly configured /v1/systemone service (server root or /v1 base).
 * Each request keeps its complete option set; model-specific limits are enforced by the service, never by dropping
 * options. scoreMany sends independent requests with the configured shared concurrency. No endpoint discovery or
 * generative fallback occurs. Upstream capabilities may be inspected separately through /v1/models.
 */
export function systemOneDecisionScorer(options: SystemOneDecisionOptions): DecisionScorer {
  const url = openAIEndpointRoot(options.endpoint) + '/v1/systemone';
  // Reuse the common JSON HTTP transport for authentication, aborts, connection policy and provider error metadata.
  const plain = httpChatTransport({ ...options, chatCompletionsUrl: url, stream: false });
  const concurrency = options.concurrency;
  const scheduler = typeof (concurrency as Scheduler | undefined)?.transport === 'function' ? concurrency as Scheduler : undefined;
  const limit = typeof concurrency === 'number' ? requestLimit(concurrency) : scheduler ? undefined : concurrency as RequestLimit | undefined;
  const transport = scheduler ? scheduler.transport(plain) : limit ? limitedTransport(plain, limit) : plain;
  const score: DecisionScorer = async (item, signal) => {
    signal?.throwIfAborted();
    if (!Array.isArray(item.options) || !item.options.length || item.options.some(option => typeof option !== 'string'))
      throw invalid('a decision needs at least one string option');
    const width = Math.max(3, String(item.options.length - 1).length);
    const keys = item.options.map((_, index) => `option_${String(index).padStart(width, '0')}`);
    const body = requestBody(item, keys);
    let response: Awaited<ReturnType<typeof transport>>;
    try {
      response = await transport(body, signal, { invocation_id: item.invocation_id });
    } catch (error) {
      if (error instanceof Error && [404, 405, 501].includes((error as Error & { status?: number }).status ?? 0))
        error.message = `decision-model-required: the configured endpoint must serve a decision model at /v1/systemone; ${error.message}`;
      throw error;
    }
    if (isStream(response)) throw invalid('streaming responses are not supported');
    return responseScores(response, keys);
  };
  return Object.assign(score, { scoreMany: concurrentScoreMany(score) });
}
