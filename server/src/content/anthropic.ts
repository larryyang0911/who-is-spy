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
  answer: z.string(),
  alternatives: z.array(z.string()),
  question: z.string(),
  hint: z.string(),
});
const BatchSchema = z.object({ items: z.array(ItemSchema) });

const SYSTEM_PROMPT = `You write content for "誰是臥底" (Who Is the Spy), a social deduction party game played in Traditional Chinese (Taiwan).

How a round works:
- Most players (the crew) see a SECRET ANSWER plus a PUBLIC QUESTION.
- One or two hidden impostors see only the PUBLIC QUESTION and a CATEGORY HINT, never the secret answer.
- Everyone writes a short answer (a word or short phrase) to the public question, then everyone votes on who the impostor is.
- The crew want answers that prove they know the secret without making it obvious. The impostor bluffs from the hint.

For each requested item, produce:
- answer: the secret answer. A concrete, widely recognisable noun or concept that teenagers and adults in Taiwan all know. 1-${CONTENT_LIMITS.answerMax} characters. No real people's names, brands only if they are household words, nothing offensive, sexual, violent, political or religiously sensitive.
- alternatives: 0-${CONTENT_LIMITS.alternativesMax} other names for the same thing that should also count as correct (synonyms, common Taiwanese nicknames, the English name if commonly used). Each at most ${CONTENT_LIMITS.alternativeMax} characters.
- question: the public question, ${CONTENT_LIMITS.questionMin}-${CONTENT_LIMITS.questionMax} characters, ending with "？". It must be open-ended (never yes/no: no 嗎、是不是、會不會、有沒有), answerable with a word or short phrase by anyone who knows the secret, and specific enough that crew answers relate to the secret. Refer to the secret as 它/那裡/他/這個 instead of naming it. It must not contain the answer, any alternative, or any two consecutive characters of the answer.
- hint: the impostor's category hint, ${CONTENT_LIMITS.hintMin}-${CONTENT_LIMITS.hintMax} characters, broad enough that many answers fit (e.g. 夜市美食, 交通工具, 情緒感受). It must not contain the answer, any alternative, or any two consecutive characters of the answer.

Variety rules:
- Every answer in the batch must be different, and none may appear in the "avoid" list.
- Vary question structure: mix 時間 (什麼時候), 地點 (在哪裡), 人物 (和誰), 感受 (什麼感覺), 用途 (拿來做什麼), 描述 (用一個詞形容), 習慣, 想像情境 (如果…). Do not start two questions the same way, and do not reuse the shapes of the recent questions listed.
- Mix easy and medium difficulty; include some surprising but fair picks.

Write everything in Traditional Chinese as used in Taiwan (台灣正體中文, Taiwanese vocabulary such as 捷運、機車、便利商店). Never use Simplified Chinese characters.`;

function userPrompt(req: GenerationRequest): string {
  const slots = req.slots
    .map((c, i) => `${i + 1}. ${c} (${categoryLabel(c)}): ${CATEGORY_GUIDE[c]}`)
    .join('\n');
  const avoid = req.avoidAnswers.length ? req.avoidAnswers.join('、') : '（無）';
  const recentQ = req.avoidQuestions.length ? req.avoidQuestions.map((q) => `- ${q}`).join('\n') : '（無）';
  return `Generate exactly ${req.slots.length} items, one per line below, in this order, each with the given category id:
${slots}

Avoid these recently used answers (and their synonyms):
${avoid}

Recent public questions (use different structures):
${recentQ}`;
}

export interface AnthropicGeneratorOptions {
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  /** Injected client, used by tests. */
  client?: Anthropic;
}

/**
 * Generates round content with Claude, using structured outputs so the reply is always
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
