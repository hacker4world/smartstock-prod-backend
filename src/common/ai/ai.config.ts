import { ConfigService } from '@nestjs/config';

/**
 * Environment variable names used to configure the AI client.
 *
 * The client speaks the OpenAI-compatible API, so `AI_BASE_URL` can point to
 * OpenAI or any other provider exposing the same contract.
 */
export const AI_ENV = {
  baseUrl: 'AI_BASE_URL',
  apiKey: 'AI_API_KEY',
  model: 'AI_MODEL',
  timeoutMs: 'AI_TIMEOUT_MS',
  maxRetries: 'AI_MAX_RETRIES',
} as const;

export const DEFAULT_AI_BASE_URL = 'https://api.openai.com/v1';
export const DEFAULT_AI_MODEL = 'gpt-4o-mini';
export const DEFAULT_AI_TIMEOUT_MS = 60_000;
export const DEFAULT_AI_MAX_RETRIES = 2;

export interface AiConfig {
  /** Base URL of the OpenAI-compatible endpoint, e.g. `https://api.openai.com/v1`. */
  baseUrl: string;
  /** API key used to authenticate requests. */
  apiKey: string;
  /** Default model used when a request does not specify one. */
  model: string;
  /** Per-request timeout in milliseconds. */
  timeoutMs: number;
  /** Number of automatic retries performed by the SDK. */
  maxRetries: number;
}

/** Injection token for the resolved {@link AiConfig}. */
export const AI_CONFIG = Symbol('AI_CONFIG');

function toInt(
  value: string | undefined,
  fallback: number,
  min: number,
): number {
  // Empty env vars (e.g. `AI_TIMEOUT_MS=` in .env) must fall back to the
  // default instead of being coerced to 0 by `Number('')`.
  if (value === undefined || value.trim() === '') {
    return fallback;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= min ? parsed : fallback;
}

/**
 * Reads the AI configuration from `ConfigService`.
 *
 * No validation is performed here so that the application can boot without AI
 * credentials configured. The client raises a descriptive error the first time
 * it is used without an API key.
 */
/**
 * Ensures a provider base URL includes the API version path.
 *
 * A bare origin such as `http://127.0.0.1:1234` (common for local servers
 * like LM Studio, Ollama or vLLM) must be called as `/v1/...`; without the
 * prefix the server answers with an unexpected endpoint payload. URLs that
 * already carry a path (e.g. `https://api.openai.com/v1`, `.../api/v1`) are
 * left untouched.
 */
export function normalizeAiBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  try {
    const url = new URL(trimmed);
    if (url.pathname === '' || url.pathname === '/') {
      url.pathname = '/v1';
      return url.toString().replace(/\/+$/, '');
    }
  } catch {
    // Fall through and return the configured value unchanged.
  }
  return trimmed;
}

export function loadAiConfig(configService: ConfigService): AiConfig {
  const rawBaseUrl =
    configService.get<string>(AI_ENV.baseUrl)?.trim() || DEFAULT_AI_BASE_URL;
  return {
    baseUrl: normalizeAiBaseUrl(rawBaseUrl),
    apiKey: configService.get<string>(AI_ENV.apiKey)?.trim() ?? '',
    model: configService.get<string>(AI_ENV.model)?.trim() || DEFAULT_AI_MODEL,
    timeoutMs: toInt(
      configService.get<string>(AI_ENV.timeoutMs),
      DEFAULT_AI_TIMEOUT_MS,
      1,
    ),
    maxRetries: toInt(
      configService.get<string>(AI_ENV.maxRetries),
      DEFAULT_AI_MAX_RETRIES,
      0,
    ),
  };
}
