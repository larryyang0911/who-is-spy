import { describe, expect, it, vi } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { CATEGORY_IDS } from '@shared/constants';
import { normalizeAnswer } from '@shared/text';
import { AnthropicGenerator } from '../src/content/anthropic';
import { planCategories } from '../src/content/categories';
import { allFallbackCandidates, fallbackCandidates } from '../src/content/fallback';
import { ContentService } from '../src/content/service';
import type { ContentCandidate, ContentGenerator, GenerationRequest } from '../src/content/types';
import { leaksWord, validateContent, wordKeys } from '../src/content/validate';

const good: ContentCandidate = { category: 'animals', civilianWord: '老虎', spyWord: '獅子' };

describe('validateContent', () => {
  it('accepts a good pair and strips quotes and spaces', () => {
    const r = validateContent({ ...good, civilianWord: ' 「老虎」 ' });
    expect(r).toEqual({ ok: true, content: { category: 'animals', civilianWord: '老虎', spyWord: '獅子' } });
  });

  it.each([
    ['shape', { ...good, spyWord: 42 }],
    ['shape', { category: 'animals', answer: '老虎' }],
    ['category', { ...good, category: 'weapons' }],
    ['word_length', { ...good, spyWord: '一二三四五六七八九' }],
    ['word_length', { ...good, spyWord: '「」' }],
    ['not_traditional_chinese', { ...good, spyWord: 'lion' }],
    ['not_traditional_chinese', { ...good, spyWord: '獅子2' }],
    ['simplified_chinese', { ...good, civilianWord: '猫' }],
    ['same_word', { ...good, spyWord: '老虎' }],
    ['word_contains_other', { category: 'food', civilianWord: '芒果冰', spyWord: '冰' }],
    ['inappropriate', { ...good, spyWord: '大麻' }],
  ])('rejects %s', (reason, candidate) => {
    expect(validateContent(candidate)).toEqual({ ok: false, reason });
  });

  it('rejects recently used words on either side of the pair', () => {
    expect(validateContent(good, { recentWords: new Set(['老虎']) })).toEqual({ ok: false, reason: 'recently_used' });
    expect(validateContent(good, { recentWords: new Set(['獅子']) })).toEqual({ ok: false, reason: 'recently_used' });
    expect(validateContent(good, { recentWords: new Set(['花豹']) }).ok).toBe(true);
  });

  it('enforces the expected category', () => {
    expect(validateContent(good, { expectedCategory: 'food' })).toEqual({ ok: false, reason: 'category' });
  });

  it('detects descriptions that reveal the word (whole word or two consecutive characters)', () => {
    expect(leaksWord('我覺得是珍珠奶茶', '珍珠奶茶')).toBe(true);
    expect(leaksWord('珍珠很好吃', '珍珠奶茶')).toBe(true);
    expect(leaksWord('奶茶店都有', '珍珠奶茶')).toBe(true);
    expect(leaksWord('珍貴的茶', '珍珠奶茶')).toBe(false);
    expect(leaksWord('很大的貓科動物', '老虎')).toBe(false);
    expect(leaksWord('老 虎', '老虎')).toBe(true);
  });

  it('wordKeys returns both normalized words', () => {
    expect(wordKeys({ civilianWord: '老虎', spyWord: '獅子' })).toEqual(['老虎', '獅子']);
  });
});

describe('fallback database', () => {
  it('every pair passes validation', () => {
    const failures = allFallbackCandidates()
      .map((c) => ({ c, r: validateContent(c) }))
      .filter((x) => !x.r.ok)
      .map((x) => `${x.c.civilianWord}/${x.c.spyWord}: ${(x.r as { reason: string }).reason}`);
    expect(failures).toEqual([]);
  });

  it('covers every category and never reuses a word', () => {
    const all = allFallbackCandidates().flatMap((c) => [c.civilianWord, c.spyWord].map(normalizeAnswer));
    const dupes = all.filter((w, i) => all.indexOf(w) !== i);
    expect(dupes).toEqual([]);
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

const HAN = '甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥';
/** Unique two-character Han word for the n-th fake item. */
const fakeWord = (n: number) => HAN[n % HAN.length] + HAN[Math.floor(n / HAN.length) % HAN.length] + '號';

/** A fake AI that returns fresh valid pairs for the requested slots. */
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
        n += 2;
        if (opts.bad) return { category, civilianWord: '相同', spyWord: '相同' };
        return { category, civilianWord: `測${fakeWord(n)}`, spyWord: `試${fakeWord(n + 1)}` };
      });
    },
  };
  return { gen, calls };
}

describe('ContentService / ContentDeck', () => {
  it('fallback-only service still gives a different pair every game', async () => {
    const deck = new ContentService().createDeck({ rounds: 12, categories: [] });
    const words: string[] = [];
    for (let i = 0; i < 12; i++) {
      const c = await deck.next();
      expect(c.source).toBe('fallback');
      expect(c.civilianWord).not.toBe(c.spyWord);
      words.push(c.civilianWord, c.spyWord);
    }
    expect(new Set(words).size).toBe(24);
  });

  it('respects the selected categories', async () => {
    const deck = new ContentService().createDeck({ rounds: 6, categories: ['food', 'aviation'] });
    for (let i = 0; i < 6; i++) expect(['food', 'aviation']).toContain((await deck.next()).category);
  });

  it('avoids words used recently by other rooms', async () => {
    const svc = new ContentService();
    const first = svc.createDeck({ rounds: 8, categories: ['food'] });
    const used = new Set<string>();
    for (let i = 0; i < 8; i++) {
      const c = await first.next();
      used.add(c.civilianWord).add(c.spyWord);
    }
    // All food pairs are used; the next deck still avoids them by drawing other categories.
    const second = svc.createDeck({ rounds: 3, categories: ['food'] });
    for (let i = 0; i < 3; i++) {
      const c = await second.next();
      expect(used.has(c.civilianWord) || used.has(c.spyWord)).toBe(false);
    }
  });

  it('uses AI pairs, generated in batches per room (not per game or player)', async () => {
    const { gen, calls } = fakeGenerator();
    const svc = new ContentService({ generator: gen });
    const deck = svc.createDeck({ rounds: 5, categories: [] });
    const items = [];
    for (let i = 0; i < 5; i++) items.push(await deck.next());
    expect(items.every((c) => c.source === 'ai')).toBe(true);
    expect(new Set(items.map((c) => c.civilianWord)).size).toBe(5);
    expect(calls.length).toBeLessThanOrEqual(2);
    expect(svc.stats.served.ai).toBe(5);
  });

  it('passes recently used words to the AI', async () => {
    const { gen, calls } = fakeGenerator();
    const svc = new ContentService({ generator: gen });
    svc.seedRecent(['珍珠奶茶', '捷運']);
    expect(svc.recentWords(5)).toEqual(['珍珠奶茶', '捷運']);
    expect(svc.isRecent('捷運')).toBe(true);
    await svc.createDeck({ rounds: 3, categories: [] }).next();
    expect(calls[0].avoidWords).toEqual(expect.arrayContaining(['珍珠奶茶', '捷運']));
  });

  it('rejects invalid AI pairs and falls back to the database', async () => {
    const { gen } = fakeGenerator({ bad: true });
    const svc = new ContentService({ generator: gen });
    const c = await svc.createDeck({ rounds: 2, categories: [] }).next();
    expect(c.source).toBe('fallback');
    expect(svc.stats.rejected.same_word).toBeGreaterThan(0);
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

  it('requests structured word pairs from Claude and returns them', async () => {
    const items = [{ category: 'animals', civilianWord: '企鵝', spyWord: '海豹' }];
    const { client, parse } = mockClient({ stop_reason: 'end_turn', parsed_output: { items } });
    const gen = new AnthropicGenerator({ client });
    const out = await gen.generate({ slots: ['animals'], avoidWords: ['長頸鹿'] });
    expect(out).toEqual(items);
    const params = parse.mock.calls[0][0] as Record<string, any>;
    expect(params.model).toBe('claude-opus-5-5');
    expect(params.output_config.format).toBeTruthy();
    expect(params.fallbacks).toBe('default');
    expect(params.messages[0].content).toContain('長頸鹿');
    expect(params.messages[0].content).toContain('animals');
    expect(params.system).toContain('Traditional Chinese');
    expect(params.system).toContain('誰是臥底');
  });

  it('throws on refusal so the deck falls back', async () => {
    const { client } = mockClient({ stop_reason: 'refusal', parsed_output: null });
    const gen = new AnthropicGenerator({ client });
    await expect(gen.generate({ slots: ['food'], avoidWords: [] })).rejects.toThrow();
    const svc = new ContentService({ generator: gen });
    expect((await svc.createDeck({ rounds: 1, categories: [] }).next()).source).toBe('fallback');
  });
});
