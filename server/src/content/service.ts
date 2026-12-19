import { randomUUID } from 'node:crypto';
import type { ContentCategory, ContentSource } from '@shared/types';
import { log } from '../log';
import { planCategories, shuffle } from './categories';
import { allFallbackCandidates, fallbackCandidates } from './fallback';
import type { ContentCandidate, ContentGenerator, GenerationRequest, RoundContent } from './types';
import { answerKeys, validateContent, type ValidationFailure } from './validate';

export interface ContentServiceOptions {
  /** AI generator; null/undefined = fallback database only. */
  generator?: ContentGenerator | null;
  /** Longest a round waits for AI content before using the fallback database. */
  waitMs?: number;
  /** Hard timeout for one AI request. */
  requestTimeoutMs?: number;
  /** How many recently used answers are remembered server-wide. */
  recentLimit?: number;
  random?: () => number;
  now?: () => number;
}

export interface DeckOptions {
  rounds: number;
  categories: ContentCategory[];
}

export interface ContentStats {
  generator: string | null;
  aiAvailable: boolean;
  aiRequests: number;
  aiFailures: number;
  served: Record<ContentSource, number>;
  rejected: Partial<Record<ValidationFailure, number>>;
}

/** Answers kept per room for the questions-structure check. */
const RECENT_QUESTIONS_CHECKED = 8;
/** First AI batch is small so round 1 can start quickly; the rest of the game is generated in parallel. */
const FIRST_BATCH = 2;
const MAX_BATCH = 10;
const SPARE_ITEMS = 2;

/**
 * Server-wide content source for AI-generated rounds.
 * - Generates content in batches per game (never per player), before rounds begin.
 * - Validates every item on the server; rejects leaks, repeats and malformed items.
 * - Remembers recently used answers server-wide so rooms keep getting fresh content.
 * - Falls back to the built-in database when the AI is not configured, slow or failing.
 */
export class ContentService {
  readonly generator: ContentGenerator | null;
  readonly waitMs: number;
  private readonly requestTimeoutMs: number;
  private readonly recentLimit: number;
  readonly random: () => number;
  readonly now: () => number;
  private recent: { answer: string; keys: string[] }[] = [];
  private recentKeys = new Map<string, number>();
  private consecutiveFailures = 0;
  private pausedUntil = 0;
  readonly stats: ContentStats;

  constructor(opts: ContentServiceOptions = {}) {
    this.generator = opts.generator ?? null;
    this.waitMs = opts.waitMs ?? 15_000;
    this.requestTimeoutMs = opts.requestTimeoutMs ?? 30_000;
    this.recentLimit = opts.recentLimit ?? 400;
    this.random = opts.random ?? Math.random;
    this.now = opts.now ?? Date.now;
    this.stats = {
      generator: this.generator?.name ?? null,
      aiAvailable: !!this.generator,
      aiRequests: 0,
      aiFailures: 0,
      served: { ai: 0, fallback: 0 },
      rejected: {},
    };
  }

  createDeck(opts: DeckOptions): ContentDeck {
    return new ContentDeck(this, opts);
  }

  /** Load answers used before a restart (e.g. from the database), oldest first. */
  seedRecent(answers: string[]) {
    for (const a of answers) this.remember({ answer: a, alternatives: [] });
  }

  /** Normalized keys of recently used answers. */
  isRecent(key: string): boolean {
    return this.recentKeys.has(key);
  }

  recentKeySet(): Set<string> {
    return new Set(this.recentKeys.keys());
  }

  recentAnswers(limit: number): string[] {
    return this.recent.slice(-limit).map((r) => r.answer);
  }

  remember(c: Pick<RoundContent, 'answer' | 'alternatives'>) {
    const keys = answerKeys(c);
    this.recent.push({ answer: c.answer, keys });
    for (const k of keys) this.recentKeys.set(k, (this.recentKeys.get(k) ?? 0) + 1);
    while (this.recent.length > this.recentLimit) {
      const old = this.recent.shift()!;
      for (const k of old.keys) {
        const n = (this.recentKeys.get(k) ?? 1) - 1;
        if (n <= 0) this.recentKeys.delete(k);
        else this.recentKeys.set(k, n);
      }
    }
  }

  served(c: RoundContent) {
    this.stats.served[c.source]++;
    this.remember(c);
  }

  rejected(reason: ValidationFailure) {
    this.stats.rejected[reason] = (this.stats.rejected[reason] ?? 0) + 1;
  }

  /** AI is configured and not paused after repeated failures. */
  aiAvailable(): boolean {
    const ok = !!this.generator && this.now() >= this.pausedUntil;
    this.stats.aiAvailable = ok;
    return ok;
  }

  async generate(req: GenerationRequest, signal: AbortSignal): Promise<ContentCandidate[]> {
    if (!this.generator) return [];
    this.stats.aiRequests++;
    try {
      const timeout = AbortSignal.timeout(this.requestTimeoutMs);
      const items = await this.generator.generate(req, AbortSignal.any([signal, timeout]));
      this.consecutiveFailures = 0;
      return items;
    } catch (err) {
      if (signal.aborted) return [];
      this.stats.aiFailures++;
      this.consecutiveFailures++;
      if (this.consecutiveFailures >= 3) {
        // Circuit breaker: stop calling a failing service for a minute.
        this.pausedUntil = this.now() + 60_000;
        this.consecutiveFailures = 0;
      }
      log.warn(`content: AI generation failed (${this.generator.name}): ${(err as Error).message}`);
      throw err;
    }
  }
}

/**
 * Content for one game. Created at game start; each round calls next().
 * Answers never repeat within a deck, and questions avoid recently used structures.
 */
export class ContentDeck {
  private readonly plan: ContentCategory[];
  private readonly rounds: number;
  private index = 0;
  private queue: RoundContent[] = [];
  private readonly inflight = new Set<Promise<void>>();
  private readonly usedKeys = new Set<string>();
  private readonly questions: string[] = [];
  private aiFailures = 0;
  private requested = 0;
  private closed = false;
  private readonly abort = new AbortController();

  constructor(
    private readonly svc: ContentService,
    opts: DeckOptions,
  ) {
    this.rounds = Math.max(1, opts.rounds);
    this.plan = planCategories(opts.categories, this.rounds + SPARE_ITEMS + 8, svc.random);
    if (svc.aiAvailable()) {
      const first = Math.min(FIRST_BATCH, this.rounds);
      this.request(first);
      const rest = Math.min(MAX_BATCH, this.rounds - first + SPARE_ITEMS);
      if (rest > 0) this.request(rest);
    }
  }

  /** Content for the next round: AI content when ready, otherwise the fallback database. */
  async next(): Promise<RoundContent> {
    const want = this.plan[this.index % this.plan.length];
    this.index++;
    const deadline = this.svc.now() + this.svc.waitMs;
    let item = this.take(want);
    while (!item && this.inflight.size > 0 && !this.closed) {
      const left = deadline - this.svc.now();
      if (left <= 0) break;
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([
        ...this.inflight,
        new Promise<void>((r) => {
          timer = setTimeout(r, left);
        }),
      ]);
      clearTimeout(timer);
      item = this.take(want);
    }
    if (!item) item = this.fallback(want);
    this.topUp();
    this.svc.served(item);
    return item;
  }

  close() {
    this.closed = true;
    this.abort.abort();
    this.queue = [];
  }

  get pendingRequests() {
    return this.inflight.size;
  }

  private request(count: number) {
    const start = this.requested;
    this.requested += count;
    const slots = Array.from({ length: count }, (_, i) => this.plan[(start + i) % this.plan.length]);
    const req: GenerationRequest = {
      slots,
      avoidAnswers: [...new Set([...this.svc.recentAnswers(150), ...this.queue.map((q) => q.answer)])],
      avoidQuestions: this.questions.slice(-10),
    };
    const p: Promise<void> = this.svc
      .generate(req, this.abort.signal)
      .then((items) => this.ingest(items, 'ai'))
      .catch(() => {
        this.aiFailures++;
      })
      .finally(() => this.inflight.delete(p));
    this.inflight.add(p);
  }

  private ingest(candidates: ContentCandidate[], source: ContentSource) {
    if (this.closed) return;
    for (const c of candidates) {
      const res = validateContent(c, {
        recentAnswers: this.blockedKeys(),
        recentQuestions: this.questions.slice(-RECENT_QUESTIONS_CHECKED),
      });
      if (!res.ok) {
        this.svc.rejected(res.reason);
        continue;
      }
      const content: RoundContent = { ...res.content, id: randomUUID(), source };
      this.accept(content);
      this.queue.push(content);
    }
  }

  private accept(c: Pick<RoundContent, 'answer' | 'alternatives' | 'question'>) {
    for (const k of answerKeys(c)) this.usedKeys.add(k);
    this.questions.push(c.question);
  }

  private blockedKeys(): Set<string> {
    const s = this.svc.recentKeySet();
    for (const k of this.usedKeys) s.add(k);
    return s;
  }

  /** Prefer the planned category, otherwise any queued item. Re-checks server-wide recency (other rooms). */
  private take(want: ContentCategory): RoundContent | undefined {
    this.queue = this.queue.filter((q) => !answerKeys(q).some((k) => this.svc.isRecent(k)));
    const i = this.queue.findIndex((q) => q.category === want);
    const idx = i >= 0 ? i : this.queue.length ? 0 : -1;
    if (idx < 0) return undefined;
    return this.queue.splice(idx, 1)[0];
  }

  /** Keep a small buffer of AI content for the rounds that remain. */
  private topUp() {
    if (this.closed || this.inflight.size > 0 || this.aiFailures >= 2 || !this.svc.aiAvailable()) return;
    const remaining = this.rounds - this.index;
    if (remaining <= 0 || this.queue.length >= Math.min(2, remaining)) return;
    this.request(Math.min(MAX_BATCH, remaining - this.queue.length + 1));
  }

  private fallback(want: ContentCategory): RoundContent {
    const rand = this.svc.random;
    const preferred = shuffle(fallbackCandidates(want), rand);
    const others = shuffle(allFallbackCandidates().filter((c) => c.category !== want), rand);
    const pool = [...preferred, ...others];
    const attempts: Parameters<typeof validateContent>[1][] = [
      { recentAnswers: this.blockedKeys(), recentQuestions: this.questions.slice(-RECENT_QUESTIONS_CHECKED) },
      { recentAnswers: this.blockedKeys() },
      { recentAnswers: this.usedKeys }, // server-wide memory exhausted: only avoid repeats within this game
      {},
    ];
    for (const ctx of attempts) {
      for (const c of pool) {
        const res = validateContent(c, ctx);
        if (res.ok) {
          this.accept(res.content);
          return { ...res.content, id: randomUUID(), source: 'fallback' };
        }
      }
    }
    throw new Error('fallback content database is empty');
  }
}
