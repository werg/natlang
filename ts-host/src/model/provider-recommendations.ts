/**
 * The model a Pi provider profile defaults to: the newest Luna (OpenAI `gpt-N[.M]-luna`) or Haiku (Anthropic
 * `claude-haiku-N-M`) model in the provider's catalog. Versions are read from the catalog's own IDs, so a newer Pi
 * catalog moves the default without a code change; dated snapshots, `-pro`, `:batch` and `~…-latest` aliases are not
 * defaults because a profile should name a stable model. Anthropic's own providers default to Haiku, every other
 * provider to Luna when it serves one.
 */
export type ProviderRecommendation = { luna?: string; haiku?: string; model?: string };

const LUNA = /(?:^|\/)gpt-(\d+)(?:\.(\d+))?-luna$/;
const HAIKU = /(?:^|\/)claude-haiku-(\d+)[-.](\d+)$/;

function newest(ids: readonly string[], pattern: RegExp): string | undefined {
  let best: { id: string; major: number; minor: number } | undefined;
  for (const id of ids) {
    const match = pattern.exec(id);
    if (!match) continue;
    const major = Number(match[1]), minor = Number(match[2] ?? 0);
    if (!best || major > best.major || major === best.major && (minor > best.minor || minor === best.minor && id.length < best.id.length))
      best = { id, major, minor };
  }
  return best?.id;
}

export function recommendedProviderModel(provider: string, ids: readonly string[]): ProviderRecommendation {
  const luna = newest(ids, LUNA), haiku = newest(ids, HAIKU);
  const anthropicFirst = provider === 'anthropic' || provider.startsWith('anthropic-');
  const model = anthropicFirst ? haiku ?? luna : luna ?? haiku;
  return { ...(luna ? { luna } : {}), ...(haiku ? { haiku } : {}), ...(model ? { model } : {}) };
}

/** Stable default model IDs for standard hosted providers when `--provider <name>` is passed without `--model`. */
export const DEFAULT_PROVIDER_MODELS: Readonly<Record<string, string>> = Object.freeze({
  anthropic: 'claude-haiku-4-5',
  openai: 'gpt-4o-mini',
  openrouter: 'openai/gpt-4o-mini',
  google: 'gemini-2.5-flash',
  groq: 'llama-3.3-70b-versatile',
  deepseek: 'deepseek-flash',
  xai: 'grok-4.7',
});

/** Default model ID for a known hosted provider, or undefined when the provider requires an explicit `--model`. */
export function defaultProviderModel(provider: string): string | undefined {
  return Object.hasOwn(DEFAULT_PROVIDER_MODELS, provider) ? DEFAULT_PROVIDER_MODELS[provider] : undefined;
}

export type DetectedHostedProvider = {
  provider: string;
  model: string;
  apiKeyEnv?: string;
  apiKey?: string;
  baseUrl?: string;
};

const HOSTED_KEY_ORDER: readonly { envVar: string; provider: string }[] = [
  { envVar: 'ANTHROPIC_API_KEY', provider: 'anthropic' },
  { envVar: 'OPENAI_API_KEY', provider: 'openai' },
  { envVar: 'OPENROUTER_API_KEY', provider: 'openrouter' },
  { envVar: 'GEMINI_API_KEY', provider: 'google' },
  { envVar: 'GROQ_API_KEY', provider: 'groq' },
];

const nonEmptyEnv = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
};

/**
 * Inspect `environment` for a hosted API key (or explicit `OPENAI_BASE_URL`).
 * Returns the detected provider and its default model, or `undefined` if none is set.
 */
export function detectHostedApiKey(environment: NodeJS.ProcessEnv = process.env): DetectedHostedProvider | undefined {
  const baseUrl = nonEmptyEnv(environment.OPENAI_BASE_URL);
  if (baseUrl) {
    const apiKey = nonEmptyEnv(environment.OPENAI_API_KEY);
    return {
      provider: 'openai',
      model: nonEmptyEnv(environment.OPENAI_MODEL) ?? DEFAULT_PROVIDER_MODELS.openai!,
      baseUrl,
      ...(apiKey ? { apiKeyEnv: 'OPENAI_API_KEY', apiKey } : {}),
    };
  }
  for (const { envVar, provider } of HOSTED_KEY_ORDER) {
    const apiKey = nonEmptyEnv(environment[envVar]);
    if (apiKey) return { provider, model: DEFAULT_PROVIDER_MODELS[provider]!, apiKeyEnv: envVar, apiKey };
  }
  return undefined;
}
