import { log } from '../log';
import { AnthropicGenerator, DEFAULT_AI_MODEL } from './anthropic';
import { ContentService } from './service';

export { ContentService, ContentDeck } from './service';
export type { RoundContent, ContentGenerator, ContentCandidate, GenerationRequest } from './types';

/**
 * Build the content service from environment variables:
 * - ANTHROPIC_API_KEY: enables AI generation (server-side only).
 * - AI_MODEL: model id (default claude-opus-5-5).
 * - AI_CONTENT=false: force the fallback database even when a key is set.
 * - AI_WAIT_MS / AI_TIMEOUT_MS: how long a round waits for AI content / one request may take.
 */
export function contentServiceFromEnv(env: NodeJS.ProcessEnv = process.env): ContentService {
  const enabled = env.AI_CONTENT !== 'false' && !!env.ANTHROPIC_API_KEY;
  const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);
  const timeoutMs = num(env.AI_TIMEOUT_MS, 30_000);
  const generator = enabled
    ? new AnthropicGenerator({ apiKey: env.ANTHROPIC_API_KEY, model: env.AI_MODEL || DEFAULT_AI_MODEL, timeoutMs })
    : null;
  if (generator) log.info(`content: AI generation enabled (${generator.name})`);
  else log.warn('content: ANTHROPIC_API_KEY not set — impostor mode uses the built-in question database.');
  return new ContentService({ generator, waitMs: num(env.AI_WAIT_MS, 15_000), requestTimeoutMs: timeoutMs });
}
