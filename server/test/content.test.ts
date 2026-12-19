import { describe, expect, it, vi } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { CATEGORY_IDS } from '@shared/constants';
import { normalizeAnswer } from '@shared/text';
import { AnthropicGenerator } from '../src/content/anthropic';
import { planCategories } from '../src/content/categories';
import { allFallbackCandidates, fallbackCandidates } from '../src/content/fallback';
import { ContentService } from '../src/content/service';
import type { ContentCandidate, ContentGenerator, GenerationRequest } from '../src/content/types';
import { leaksAnswer, questionSimilarity, validateContent } from '../src/content/validate';

const good: ContentCandidate = {
  category: 'animals',
  answer: '長頸鹿',
  alternatives: ['Giraffe'],
  question: '如果它來你家作客，哪裡最不方便?',
  hint: '哺乳動物',
};

describe('validateContent', () => {
  it('accepts good content and normalizes punctuation', () => {
    const r = validateContent(good);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.content.question.endsWith('？')).toBe(true);
      expect(r.content.alternatives).toEqual(['Giraffe']);
    }
  });

  it.each([
    ['shape', { ...good, question: 42 }],
    ['category', { ...good, category: 'weapons' }],
    ['answer_length', { ...good, answer: '一二三四五六七八九十一二三' }],
    ['question_length', { ...good, question: '是什麼？' }],
    ['hint_length', { ...good, hint: '動' }],
    ['not_traditional_chinese', { ...good, hint: 'animal' }],
    ['simplified_chinese', { ...good, question: '你会在哪里看到它？' }],
    ['not_a_question', { ...good, question: '請描述它最大的特徵' }],
    ['closed_question', { ...good, question: '你喜歡它這種動物嗎？' }],
    ['closed_question', { ...good, question: '你家附近有沒有？' }],
    ['question_leaks_answer', { ...good, question: '你在哪裡看過長頸鹿？' }],
    ['question_leaks_answer', { ...good, question: '說到頸鹿你會想到什麼？' }],
    ['question_leaks_answer', { ...good, question: '說英文 giraffe 時你想到什麼？' }],
    ['hint_leaks_answer', { ...good, hint: '頸鹿科' }],
    ['inappropriate', { ...good, hint: '毒品相關' }],
  ])('rejects %s', (reason, candidate) => {
    const r = validateContent(candidate);
    expect(r).toEqual({ ok: false, reason });
  });

  it('rejects recently used answers, including alternatives', () => {
    expect(validateContent(good, { recentAnswers: new Set(['長頸鹿']) })).toEqual({ ok: false, reason: 'recently_used' });
    expect(validateContent(good, { recentAnswers: new Set(['giraffe']) })).toEqual({ ok: false, reason: 'recently_used' });
  });

  it('rejects repetitive question structures', () => {
    const r = validateContent(good, { recentQuestions: ['如果它來你家作客，哪裡最麻煩？'] });
    expect(r).toEqual({ ok: false, reason: 'repetitive_question' });
    expect(validateContent(good, { recentQuestions: ['你通常在什麼時候用到它？'] }).ok).toBe(true);
  });

  it('enforces the expected category', () => {
    expect(validateContent(good, { expectedCategory: 'food' })).toEqual({ ok: false, reason: 'category' });
  });

  it('detects leaks by whole answer, alternative, or two consecutive characters', () => {
    expect(leaksAnswer('珍珠很好吃', '珍珠奶茶', [])).toBe(true);
    expect(leaksAnswer('好喝的飲料', '珍珠奶茶', ['珍奶'])).toBe(false);
    expect(leaksAnswer('我愛珍奶', '珍珠奶茶', ['珍奶'])).toBe(true);
    expect(leaksAnswer('Ｂｏｂａ', '珍珠奶茶', ['boba'])).toBe(true);
  });

  it('scores question similarity', () => {
    expect(questionSimilarity('你通常在哪裡用它？', '你通常在哪裡用它？')).toBe(1);
    expect(questionSimilarity('你通常在哪裡用它？', '它讓你想到什麼顏色？')).toBeLessThan(0.2);
  });
});

describe('fallback database', () => {
  it('every entry passes validation', () => {
    const failures = allFallbackCandidates()
      .map((c) => ({ c, r: validateContent(c) }))
      .filter((x) => !x.r.ok)
      .map((x) => `${x.c.answer}: ${(x.r as { reason: string }).reason}`);
    expect(failures).toEqual([]);
  });

  it('covers every category with enough unique answers', () => {
    const all = allFallbackCandidates().map((c) => normalizeAnswer(c.answer));
    expect(new Set(all).size).toBe(all.length);
    for (const cat of CATEGORY_IDS) expect(fallbackCandidates(cat).length).toBeGreaterThanOrEqual(6);
  });
});

describe('planCategories', () => {
  it('uses every selected category before repeating and never repeats back-to-back', () => {
    for (let t = 0; t < 30; t++) {
      const plan = planCategories([], 40);
      expect(new Set(plan.slice(0, CATEGORY_IDS.length)).size).toBe(CATEGORY_IDS.length);
      for (let i = 1; i < plan.length; i++) expect(plan[i]).not.toBe(plan[i - 1]);
    }
    expect(new Set(planCategories(['food', 'animals'], 10))).toEqual(new Set(['food', 'animals']));
  });
});

const QUESTIONS = [
  '你通常在什麼時候用到它？',
  '它讓你聯想到哪一種顏色？',
  '你最想和誰一起分享它？',
  '如果它會說話，第一句會說什麼？',
  '它最常出現在哪個地方？',
  '小朋友第一次看到它會有什麼反應？',
  '你覺得它的價格大概多少？',
  '哪一個季節最適合它？',
  '它的聲音聽起來像什麼？',
  '你會怎麼向外國朋友介紹它？',
];

/** A fake AI that returns fresh valid items for the requested slots. */
function fakeGenerator(opts: { fail?: boolean; delayMs?: number; bad?: boolean } = {}) {
  let n = 0;
  const calls: GenerationRequest[] = [];
  const gen: ContentGenerator = {
    name: 'fake',
    async generate(req, signal) {
      calls.push(req);
      if (opts.delayMs) {
        await new Promise((resolve, reject) => {
          const t = setTimeout(resolve, opts.delayMs);
          signal?.addEventListener('abort', () => {
            clearTimeout(t);
            reject(new Error('aborted'));
          });
        });
      }
      if (opts.fail) throw new Error('boom');
      return req.slots.map((category) => {
        n++;
        if (opts.bad) return { category, answer: `答案${n}`, question: `答案${n}是什麼？`, hint: '提示文字' };
        // AI-like unique items with varied question structures.
        return { category, answer: `測試物品${n}號`, question: QUESTIONS[n % QUESTIONS.length], hint: '測驗類別' };
      });
    },
  };
  return { gen, calls };
}

describe('ContentService / ContentDeck', () => {
  it('fallback-only service still gives a different answer every round', async () => {
    const svc = new ContentService();
    const deck = svc.createDeck({ rounds: 12, categories: [] });
    const answers: string[] = [];
    for (let i = 0; i < 12; i++) {
      const c = await deck.next();
      expect(c.source).toBe('fallback');
      answers.push(c.answer);
    }
    expect(new Set(answers).size).toBe(12);
  });

  it('respects the selected categories', async () => {
    const deck = new ContentService().createDeck({ rounds: 6, categories: ['food', 'aviation'] });
    for (let i = 0; i < 6; i++) expect(['food', 'aviation']).toContain((await deck.next()).category);
  });

  it('avoids answers used recently by other rooms', async () => {
    const svc = new ContentService();
    const first = svc.createDeck({ rounds: 8, categories: ['food'] });
    const a = new Set<string>();
    for (let i = 0; i < 8; i++) a.add((await first.next()).answer);
    // Only 8 food entries exist; the next deck still avoids them by drawing other categories.
    const second = svc.createDeck({ rounds: 3, categories: ['food'] });
    for (let i = 0; i < 3; i++) expect(a.has((await second.next()).answer)).toBe(false);
  });

  it('uses AI content, generated in batches per game (not per round or player)', async () => {
    const { gen, calls } = fakeGenerator();
    const svc = new ContentService({ generator: gen });
    const deck = svc.createDeck({ rounds: 5, categories: [] });
    const items = [];
    for (let i = 0; i < 5; i++) items.push(await deck.next());
    expect(items.every((c) => c.source === 'ai')).toBe(true);
    expect(new Set(items.map((c) => c.answer)).size).toBe(5);
    expect(calls.length).toBeLessThanOrEqual(2);
    expect(svc.stats.served.ai).toBe(5);
  });

  it('passes recently used answers and questions to the AI', async () => {
    const svc = new ContentService();
    svc.seedRecent(['珍珠奶茶', '捷運']);
    const { gen, calls } = fakeGenerator();
    const svc2 = new ContentService({ generator: gen });
    svc2.seedRecent(['珍珠奶茶', '捷運']);
    await svc2.createDeck({ rounds: 3, categories: [] }).next();
    expect(calls[0].avoidAnswers).toEqual(expect.arrayContaining(['珍珠奶茶', '捷運']));
    expect(svc.recentAnswers(5)).toEqual(['珍珠奶茶', '捷運']);
  });

  it('rejects invalid AI items and falls back to the database', async () => {
    const { gen } = fakeGenerator({ bad: true });
    const svc = new ContentService({ generator: gen });
    const c = await svc.createDeck({ rounds: 2, categories: [] }).next();
    expect(c.source).toBe('fallback');
    expect(svc.stats.rejected.question_leaks_answer).toBeGreaterThan(0);
  });

  it('falls back when the AI service fails', async () => {
    const { gen } = fakeGenerator({ fail: true });
    const svc = new ContentService({ generator: gen });
    const deck = svc.createDeck({ rounds: 3, categories: [] });
    for (let i = 0; i < 3; i++) expect((await deck.next()).source).toBe('fallback');
    expect(svc.stats.aiFailures).toBeGreaterThan(0);
  });

  it('pauses the AI after repeated failures (circuit breaker)', async () => {
    const { gen, calls } = fakeGenerator({ fail: true });
    const svc = new ContentService({ generator: gen });
    for (let i = 0; i < 3; i++) await svc.createDeck({ rounds: 1, categories: [] }).next();
    const before = calls.length;
    expect(svc.aiAvailable()).toBe(false);
    await svc.createDeck({ rounds: 1, categories: [] }).next();
    expect(calls.length).toBe(before);
  });

  it('does not keep players waiting for a slow AI', async () => {
    const { gen } = fakeGenerator({ delayMs: 2000 });
    const svc = new ContentService({ generator: gen, waitMs: 50 });
    const deck = svc.createDeck({ rounds: 2, categories: [] });
    const t0 = Date.now();
    const c = await deck.next();
    expect(c.source).toBe('fallback');
    expect(Date.now() - t0).toBeLessThan(1000);
    deck.close();
  });
});

describe('AnthropicGenerator', () => {
  function mockClient(response: object) {
    const parse = vi.fn(async (_params: unknown, _opts?: unknown) => response);
    return { client: { beta: { messages: { parse } } } as unknown as Anthropic, parse };
  }

  it('requests structured output from Claude and returns the items', async () => {
    const items = [{ category: 'animals', answer: '企鵝', alternatives: [], question: '你會在什麼地方看到它？', hint: '鳥類' }];
    const { client, parse } = mockClient({ stop_reason: 'end_turn', parsed_output: { items } });
    const gen = new AnthropicGenerator({ client });
    const out = await gen.generate({ slots: ['animals'], avoidAnswers: ['長頸鹿'], avoidQuestions: [] });
    expect(out).toEqual(items);
    const params = parse.mock.calls[0][0] as Record<string, any>;
    expect(params.model).toBe('claude-opus-5-5');
    expect(params.output_config.format).toBeTruthy();
    expect(params.messages[0].content).toContain('長頸鹿');
    expect(params.messages[0].content).toContain('animals');
    expect(params.system).toContain('Traditional Chinese');
  });

  it('throws on refusal so the deck falls back', async () => {
    const { client } = mockClient({ stop_reason: 'refusal', parsed_output: null });
    const gen = new AnthropicGenerator({ client });
    await expect(gen.generate({ slots: ['food'], avoidAnswers: [], avoidQuestions: [] })).rejects.toThrow();
    const svc = new ContentService({ generator: gen });
    expect((await svc.createDeck({ rounds: 1, categories: [] }).next()).source).toBe('fallback');
  });
});
