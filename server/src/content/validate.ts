import { z } from 'zod';
import { isCategory } from '@shared/constants';
import { normalizeAnswer, sanitizeText } from '@shared/text';
import type { ContentCategory } from '@shared/types';
import type { RoundContent } from './types';

export const CONTENT_LIMITS = {
  answerMax: 12,
  alternativeMax: 16,
  alternativesMax: 4,
  questionMin: 6,
  questionMax: 40,
  hintMin: 2,
  hintMax: 12,
} as const;

/** Questions this similar (character-bigram Jaccard) to a recent one are rejected as repetitive. */
export const QUESTION_SIMILARITY_LIMIT = 0.6;

const candidateShape = z.object({
  category: z.string(),
  answer: z.string(),
  alternatives: z.array(z.string()).optional(),
  question: z.string(),
  hint: z.string(),
});

export interface ValidationContext {
  /** Normalized answers that must not be reused. */
  recentAnswers?: ReadonlySet<string>;
  /** Recently used public questions (raw text). */
  recentQuestions?: readonly string[];
  /** When set, the candidate must belong to this category. */
  expectedCategory?: ContentCategory;
}

export type ValidationResult =
  | { ok: true; content: Omit<RoundContent, 'id' | 'source'> }
  | { ok: false; reason: ValidationFailure };

export type ValidationFailure =
  | 'shape'
  | 'category'
  | 'answer_length'
  | 'question_length'
  | 'hint_length'
  | 'not_traditional_chinese'
  | 'simplified_chinese'
  | 'not_a_question'
  | 'closed_question'
  | 'question_leaks_answer'
  | 'hint_leaks_answer'
  | 'inappropriate'
  | 'recently_used'
  | 'repetitive_question';

const HAN = /\p{Script=Han}/u;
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

/** Yes/no phrasing makes a poor public question: everyone answers it the same way. */
const CLOSED_QUESTION = /(嗎|是不是|會不會|有沒有|能不能|要不要|對不對|好不好)[？?]?$/u;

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

/** Does `text` reveal the answer (whole answer, an accepted alternative, or two consecutive characters of it)? */
export function leaksAnswer(text: string, answer: string, alternatives: string[]): boolean {
  const t = normalizeAnswer(text);
  for (const a of [answer, ...alternatives]) {
    const n = normalizeAnswer(a);
    if (n && t.includes(n)) return true;
  }
  return hanBigrams(answer).some((bg) => t.includes(bg));
}

function bigramSet(text: string): Set<string> {
  const chars = Array.from(normalizeAnswer(text));
  const out = new Set<string>();
  for (let i = 0; i + 1 < chars.length; i++) out.add(chars[i] + chars[i + 1]);
  return out;
}

/** Character-bigram Jaccard similarity, used to detect repetitive question structures. */
export function questionSimilarity(a: string, b: string): number {
  const A = bigramSet(a);
  const B = bigramSet(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

const len = (s: string) => Array.from(s).length;

/**
 * Server-side validation for every generated item before it can start a round.
 * Normalizes punctuation, then checks shape, language, answerability, leaks, safety and repetition.
 */
export function validateContent(raw: unknown, ctx: ValidationContext = {}): ValidationResult {
  const parsed = candidateShape.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: 'shape' };
  const c = parsed.data;

  if (!isCategory(c.category)) return { ok: false, reason: 'category' };
  if (ctx.expectedCategory && c.category !== ctx.expectedCategory) return { ok: false, reason: 'category' };

  const answer = sanitizeText(c.answer, 64);
  let question = sanitizeText(c.question, 120).replace(/\?$/, '？');
  const hint = sanitizeText(c.hint, 64).replace(/^(類別|提示)[:：]\s*/, '');
  const normAnswer = normalizeAnswer(answer);

  if (!normAnswer || len(answer) > CONTENT_LIMITS.answerMax) return { ok: false, reason: 'answer_length' };
  if (len(question) < CONTENT_LIMITS.questionMin || len(question) > CONTENT_LIMITS.questionMax) {
    return { ok: false, reason: 'question_length' };
  }
  if (len(hint) < CONTENT_LIMITS.hintMin || len(hint) > CONTENT_LIMITS.hintMax) return { ok: false, reason: 'hint_length' };

  const alternatives: string[] = [];
  const seen = new Set([normAnswer]);
  for (const rawAlt of c.alternatives ?? []) {
    const alt = sanitizeText(rawAlt, 64);
    const n = normalizeAnswer(alt);
    if (!n || seen.has(n) || len(alt) > CONTENT_LIMITS.alternativeMax) continue;
    seen.add(n);
    alternatives.push(alt);
    if (alternatives.length >= CONTENT_LIMITS.alternativesMax) break;
  }

  if (!HAN.test(answer) || !HAN.test(question) || !HAN.test(hint)) return { ok: false, reason: 'not_traditional_chinese' };
  if ([answer, question, hint, ...alternatives].some(hasSimplified)) return { ok: false, reason: 'simplified_chinese' };

  if (!question.endsWith('？')) return { ok: false, reason: 'not_a_question' };
  if (CLOSED_QUESTION.test(question)) return { ok: false, reason: 'closed_question' };
  question = question.replace(/\s+？$/, '？');

  // Never expose the secret to impostors: they see the question and the hint.
  if (leaksAnswer(question, answer, alternatives)) return { ok: false, reason: 'question_leaks_answer' };
  if (leaksAnswer(hint, answer, alternatives)) return { ok: false, reason: 'hint_leaks_answer' };

  const all = [answer, question, hint, ...alternatives].join(' ');
  if (BLOCKLIST.some((w) => all.includes(w))) return { ok: false, reason: 'inappropriate' };

  if (ctx.recentAnswers && [...seen].some((n) => ctx.recentAnswers!.has(n))) return { ok: false, reason: 'recently_used' };
  if (ctx.recentQuestions?.some((q) => questionSimilarity(q, question) >= QUESTION_SIMILARITY_LIMIT)) {
    return { ok: false, reason: 'repetitive_question' };
  }

  return { ok: true, content: { answer, alternatives, category: c.category, question, hint } };
}

/** Every normalized form that counts as "this answer" (answer + alternatives). */
export function answerKeys(c: Pick<RoundContent, 'answer' | 'alternatives'>): string[] {
  return [c.answer, ...c.alternatives].map(normalizeAnswer).filter(Boolean);
}
