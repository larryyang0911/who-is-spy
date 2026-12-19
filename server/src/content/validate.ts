import { z } from 'zod';
import { isCategory } from '@shared/constants';
import { normalizeAnswer, sanitizeText } from '@shared/text';
import type { ContentCategory } from '@shared/types';
import type { RoundContent } from './types';

export const CONTENT_LIMITS = {
  wordMin: 1,
  wordMax: 8,
} as const;

const candidateShape = z.object({
  category: z.string(),
  civilianWord: z.string(),
  spyWord: z.string(),
});

export interface ValidationContext {
  /** Normalized words that must not be reused. */
  recentWords?: ReadonlySet<string>;
  /** When set, the candidate must belong to this category. */
  expectedCategory?: ContentCategory;
}

export type ValidationResult =
  | { ok: true; content: Omit<RoundContent, 'id' | 'source'> }
  | { ok: false; reason: ValidationFailure };

export type ValidationFailure =
  | 'shape'
  | 'category'
  | 'word_length'
  | 'not_traditional_chinese'
  | 'simplified_chinese'
  | 'same_word'
  | 'word_contains_other'
  | 'inappropriate'
  | 'recently_used';

const HAN_ONLY = /^\p{Script=Han}+$/u;
const HAN_G = /\p{Script=Han}/gu;

/**
 * Common Simplified-only characters. Generated content must be Traditional Chinese (Taiwan);
 * any of these means the model drifted into Simplified Chinese.
 */
const SIMPLIFIED = new Set(
  Array.from(
    '这们说时会对过还没发国为么点样岛机车门东龙鸟马鱼书长开关问间现实学见观亲语认让谁请读调谢边运进远选话该给经结绿红图团场块坏声处备复头买卖乐习乱产从优传伤儿兴养冲决净刚创别动劳势区医华单历县变号吗听员响园围圆圣宝宠层岁师帮应庙广张弹强归录忆总恋惊战扫护报担择挂损换摆敌数断无旧显晒晓杀杂权条来极枪标树桥档梦检楼欢气汉汤沟泪洁浅测济湾湿满灭灯灵热爱猪猫环电画疗盘码础礼离种积稳穷笔简粮紧级纪纸线练组细织终绍绘络统继续网罗职联脑脚舰艺节苏苹药获蓝虽补装规视览觉计讨训议记讲论设访证评识诗课谈贝负财败货质购贵费资赛赢赶跃轨轮软轻较辆输达迁迟递遗邮邻郑酱针钟钢钱铁铅链销锁锅错键镜闪闭闯闹闻阅队阳阴阵阶际陆陈险随难雾页顶项顺须顾预领频题颜风飞饭饮饱饼馆驾验骑鲜鸡鸭鹅麦黄齐齿龟',
  ),
);

/** Party-game safety net on top of the generation prompt. */
const BLOCKLIST = [
  '色情', '裸體', '性交', '做愛', '毒品', '吸毒', '大麻', '自殺', '自殘', '殺人', '屍體', '強姦', '性侵',
  '恐怖攻擊', '炸彈', '槍擊', '屠殺', '納粹', '種族歧視', '賭博', '血腥', '虐待', '幹你', '去死',
];

export function hasSimplified(text: string): boolean {
  for (const ch of text) if (SIMPLIFIED.has(ch)) return true;
  return false;
}

function hanBigrams(text: string): string[] {
  const chars = text.match(HAN_G) ?? [];
  const out: string[] = [];
  for (let i = 0; i + 1 < chars.length; i++) out.push(chars[i] + chars[i + 1]);
  return out;
}

/**
 * Does `text` reveal `word` (the whole word, or two consecutive characters of it)?
 * Used to stop players from simply writing their own word as a description.
 */
export function leaksWord(text: string, word: string): boolean {
  const t = normalizeAnswer(text);
  const n = normalizeAnswer(word);
  if (n && t.includes(n)) return true;
  return hanBigrams(word).some((bg) => t.includes(bg));
}

const len = (s: string) => Array.from(s).length;
const cleanWord = (s: string) => sanitizeText(s, 32).replace(/[\s「」『』"'“”]/g, '');

/** Server-side validation for every word pair before it can start a game. */
export function validateContent(raw: unknown, ctx: ValidationContext = {}): ValidationResult {
  const parsed = candidateShape.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: 'shape' };
  const c = parsed.data;

  if (!isCategory(c.category)) return { ok: false, reason: 'category' };
  if (ctx.expectedCategory && c.category !== ctx.expectedCategory) return { ok: false, reason: 'category' };

  const civilianWord = cleanWord(c.civilianWord);
  const spyWord = cleanWord(c.spyWord);
  for (const w of [civilianWord, spyWord]) {
    if (len(w) < CONTENT_LIMITS.wordMin || len(w) > CONTENT_LIMITS.wordMax) return { ok: false, reason: 'word_length' };
  }
  if (!HAN_ONLY.test(civilianWord) || !HAN_ONLY.test(spyWord)) return { ok: false, reason: 'not_traditional_chinese' };
  if (hasSimplified(civilianWord) || hasSimplified(spyWord)) return { ok: false, reason: 'simplified_chinese' };

  const a = normalizeAnswer(civilianWord);
  const b = normalizeAnswer(spyWord);
  if (a === b) return { ok: false, reason: 'same_word' };
  // "冰" vs "芒果冰" would give the game away: one word must not contain the other.
  if (a.includes(b) || b.includes(a)) return { ok: false, reason: 'word_contains_other' };

  if (BLOCKLIST.some((w) => civilianWord.includes(w) || spyWord.includes(w))) return { ok: false, reason: 'inappropriate' };
  if (ctx.recentWords && (ctx.recentWords.has(a) || ctx.recentWords.has(b))) return { ok: false, reason: 'recently_used' };

  return { ok: true, content: { category: c.category, civilianWord, spyWord } };
}

/** Normalized forms of both words in a pair. */
export function wordKeys(c: Pick<RoundContent, 'civilianWord' | 'spyWord'>): string[] {
  return [c.civilianWord, c.spyWord].map(normalizeAnswer).filter(Boolean);
}
