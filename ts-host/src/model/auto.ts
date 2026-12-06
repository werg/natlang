/**
 * Zero-config hosted model auto-detection: pick a ready-to-use ModelDriver from standard API-key
 * environment variables (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `OPENROUTER_API_KEY`,
 * `GEMINI_API_KEY`, `GROQ_API_KEY`, or `OPENAI_BASE_URL`).
 */
import type { ModelDriver } from '../runtime/runtime.js';
import { resolveModelChoice } from './config.js';
import { sessionDriver } from './driver.js';
import { createResolvedModelSession } from './local-server.js';
import { openAICompatibleModelTurn } from './openai-compatible.js';
import { defaultProviderModel, detectHostedApiKey } from './provider-recommendations.js';

export type AutoModelTurnOptions = {
  /** Environment variables to inspect (defaults to `process.env`). */
  env?: NodeJS.ProcessEnv;
  /** Override the model ID instead of the provider's default model. */
  model?: string;
  /** Force a specific provider (`openai`, `anthropic`, `openrouter`, `google`, `groq`, etc.). */
  provider?: string;
  /** Override the OpenAI-compatible base URL (defaults to `OPENAI_BASE_URL` or the provider's standard endpoint). */
  baseUrl?: string;
  /** Override the API key instead of reading from `env`. */
  apiKey?: string;
  /** Optional extra HTTP headers. */
  headers?: Record<string, string>;
};

export type AutoModelDriver = ModelDriver & {
  readonly provider: string;
  readonly model: string;
  readonly endpoint?: string;
  close?: () => Promise<void>;
};

const OPENAI_COMPATIBLE_ENDPOINTS: Readonly<Record<string, { endpoint: string; envVar: string }>> = {
  openai: { endpoint: 'https://api.openai.com/v1', envVar: 'OPENAI_API_KEY' },
  openrouter: { endpoint: 'https://openrouter.ai/api/v1', envVar: 'OPENROUTER_API_KEY' },
  groq: { endpoint: 'https://api.groq.com/openai/v1', envVar: 'GROQ_API_KEY' },
};

const PI_PROVIDER_ENV_VARS: Readonly<Record<string, readonly string[]>> = {
  anthropic: ['ANTHROPIC_API_KEY'],
  google: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
  deepseek: ['DEEPSEEK_API_KEY'],
  xai: ['XAI_API_KEY'],
};

const NO_KEY_MESSAGE =
  'No model API key found. Set ANTHROPIC_API_KEY, OPENAI_API_KEY, OPENROUTER_API_KEY, GEMINI_API_KEY, GROQ_API_KEY, or OPENAI_BASE_URL (or pass a model driver explicitly).';

const nonEmpty = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
};

/**
 * Create a ready-to-use `ModelDriver` by auto-detecting a hosted API key (or `OPENAI_BASE_URL`)
 * from `options.env` (default `process.env`). Throws a one-line setup message if none is set.
 */
export function autoModelTurn(options: AutoModelTurnOptions = {}): AutoModelDriver {
  const env = options.env ?? process.env;
  const explicitProvider = nonEmpty(options.provider);
  const explicitModel = nonEmpty(options.model);
  const explicitBaseUrl = nonEmpty(options.baseUrl);
  const explicitApiKey = nonEmpty(options.apiKey);

  let provider: string;
  let model: string;
  let apiKey: string | undefined = explicitApiKey;
  let apiKeyEnv: string | undefined;
  let baseUrl: string | undefined = explicitBaseUrl;

  if (explicitProvider) {
    provider = explicitProvider;
    const resolvedModel = explicitModel ?? defaultProviderModel(provider);
    if (!resolvedModel) {
      throw new Error(`No default model for provider ${JSON.stringify(provider)}; pass { provider: ${JSON.stringify(provider)}, model: '<model-id>' }.`);
    }
    model = resolvedModel;
    const compat = OPENAI_COMPATIBLE_ENDPOINTS[provider];
    if (compat) {
      apiKeyEnv = compat.envVar;
      apiKey ??= nonEmpty(env[compat.envVar]);
      if (provider === 'openai') baseUrl ??= nonEmpty(env.OPENAI_BASE_URL);
      if (!apiKey && !baseUrl) {
        throw new Error(`No API key found for provider ${JSON.stringify(provider)}. Set ${compat.envVar}${provider === 'openai' ? ' or OPENAI_BASE_URL' : ''}.`);
      }
    } else {
      const candidates = PI_PROVIDER_ENV_VARS[provider] ?? [];
      for (const keyName of candidates) {
        const found = nonEmpty(env[keyName]);
        if (found) { apiKeyEnv = keyName; apiKey ??= found; break; }
      }
      if (!apiKeyEnv && candidates.length) apiKeyEnv = candidates[0];
    }
  } else if (explicitBaseUrl) {
    provider = 'openai';
    model = explicitModel ?? nonEmpty(env.OPENAI_MODEL) ?? defaultProviderModel('openai')!;
    apiKey ??= nonEmpty(env.OPENAI_API_KEY);
    apiKeyEnv = 'OPENAI_API_KEY';
  } else {
    const detected = detectHostedApiKey(env);
    if (!detected) throw new Error(NO_KEY_MESSAGE);
    provider = detected.provider;
    model = explicitModel ?? detected.model;
    apiKey ??= detected.apiKey;
    apiKeyEnv = detected.apiKeyEnv;
    baseUrl ??= detected.baseUrl;
  }

  const compat = OPENAI_COMPATIBLE_ENDPOINTS[provider];
  if (compat || baseUrl) {
    const endpoint = baseUrl ?? compat!.endpoint;
    const driver = openAICompatibleModelTurn({
      endpoint,
      model,
      ...(apiKey ? { apiKey } : {}),
      ...(options.headers ? { headers: options.headers } : {}),
    });
    return Object.assign(driver, { provider, model, endpoint });
  }

  const sessionEnv: NodeJS.ProcessEnv = apiKey && apiKeyEnv && !nonEmpty(env[apiKeyEnv])
    ? { ...env, [apiKeyEnv]: apiKey }
    : env;
  const choice = resolveModelChoice({
    provider,
    model,
    ...(apiKeyEnv ? { apiKeyEnv } : {}),
    ...(options.headers ? { headers: options.headers } : {}),
  });
  const session = createResolvedModelSession(choice, sessionEnv);
  return Object.assign(sessionDriver(session), { provider, model, close: () => session.close() });
}
