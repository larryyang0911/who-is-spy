import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod/v4';
import { CATEGORY_IDS, categoryLabel } from '@shared/constants';
import type { ContentCategory } from '@shared/types';
import { CATEGORY_GUIDE } from './categories';
import type { ContentCandidate, ContentGenerator, GenerationRequest } from './types';
import { CONTENT_LIMITS } from './validate';

export const DEFAULT_AI_MODEL = 'claude-opus-5-5';

const ItemSchema = z.object({
  category: z.enum(CATEGORY_IDS as [ContentCategory, ...ContentCategory[]]),
  civilianWord: z.string(),
  spyWord: z.string(),
});
const BatchSchema = z.object({ items: z.array(ItemSchema) });

const SYSTEM_PROMPT = `You write word pairs for "誰是臥底" (Who Is the Spy), a social deduction party game played in Traditional Chinese (Taiwan).

How the game works:
- Most players (civilians) secretly receive one word; one or two spies receive a different but very similar word.
- Nobody is told which word they hold or whether they are a spy.
- Each turn, every player describes their own word in a short sentence without saying it, then everyone votes someone out.
- The spy wins by blending in, so the two words must be close enough that vague descriptions fit both, yet different enough that careful descriptions eventually expose the spy.

For each requested pair, produce:
- civilianWord and spyWord: two concrete, widely recognisable nouns or concepts from the same category that teenagers and adults in Taiwan all know, e.g. 芒果冰／雪花冰、捷運／輕軌、醫生／護理師、老虎／獅子、愛情／友情.
- Each word is ${CONTENT_LIMITS.wordMin}-${CONTENT_LIMITS.wordMax} Chinese characters, with no Latin letters, digits, spaces or punctuation.
- The words must be different, and neither may contain the other (not 冰／芒果冰).
- Similar but not synonyms: they share many traits (shape, use, place, taste…) but differ in at least one clear way.
- No real people's names, brands only if they are household words, nothing offensive, sexual, violent, political or religiously sensitive.

Variety rules:
- Every word in the batch must be different, and none may appear in the "avoid" list.
- Mix easy and medium difficulty; include some surprising but fair pairs.

Write everything in Traditional Chinese as used in Taiwan (台灣正體中文, Taiwanese vocabulary such as 捷運、機車、便利商店). Never use Simplified Chinese characters.`;

function userPrompt(req: GenerationRequest): string {
  const slots = req.slots
    .map((c, i) => `${i + 1}. ${c} (${categoryLabel(c)}): ${CATEGORY_GUIDE[c]}`)
    .join('\n');
  const avoid = req.avoidWords.length ? req.avoidWords.join('、') : '（無）';
  return `Generate exactly ${req.slots.length} word pairs, one per line below, in this order, each with the given category id:
${slots}

Avoid these recently used words (and their synonyms):
${avoid}`;
}

export interface AnthropicGeneratorOptions {
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  /** Injected client, used by tests. */
  client?: Anthropic;
}

/**
 * Generates word pairs with Claude, using structured outputs so the reply is always
 * well-formed JSON. Runs server-side only: the API key never reaches the browser.
 */
export class AnthropicGenerator implements ContentGenerator {
  readonly name: string;
  private readonly client: Anthropic;
  private readonly model: string;

  constructor(opts: AnthropicGeneratorOptions = {}) {
    this.model = opts.model || DEFAULT_AI_MODEL;
    this.name = `anthropic:${this.model}`;
    this.client =
      opts.client ??
      new Anthropic({
        apiKey: opts.apiKey,
        timeout: opts.timeoutMs ?? 30_000,
        maxRetries: 1,
      });
  }

  async generate(req: GenerationRequest, signal?: AbortSignal): Promise<ContentCandidate[]> {
    const response = await this.client.beta.messages.parse(
      {
        model: this.model,
        max_tokens: 8000,
        // Short creative items: low effort keeps latency down while players wait.
        output_config: { effort: 'low', format: betaZodOutputFormat(BatchSchema) },
        // If the model declines a request, let the API retry it on its default fallback model.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: userPrompt(req) }],
      },
      { signal },
    );
    if (response.stop_reason === 'refusal') throw new Error('AI declined to generate content');
    if (response.stop_reason === 'max_tokens') throw new Error('AI response was cut off');
    const out = response.parsed_output;
    if (!out) throw new Error('AI returned no parseable content');
    return out.items;
  }
}
