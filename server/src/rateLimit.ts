/** Simple token bucket. capacity tokens, refilled continuously over windowMs. */
export class TokenBucket {
  private tokens: number;
  private last: number;

  constructor(
    private readonly capacity: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {
    this.tokens = capacity;
    this.last = now();
  }

  take(): boolean {
    const t = this.now();
    const refill = ((t - this.last) / this.windowMs) * this.capacity;
    this.tokens = Math.min(this.capacity, this.tokens + refill);
    this.last = t;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }

  get idleFull(): boolean {
    return this.tokens >= this.capacity;
  }
}

export interface Limit {
  capacity: number;
  windowMs: number;
}

/** Per-socket event limits. */
export const SOCKET_LIMITS: Record<string, Limit> = {
  'guess:submit': { capacity: 8, windowMs: 10_000 },
  'question:submit': { capacity: 6, windowMs: 10_000 },
  'question:reply': { capacity: 20, windowMs: 10_000 },
  'player:profile': { capacity: 10, windowMs: 10_000 },
  'player:ready': { capacity: 15, windowMs: 10_000 },
  'room:settings': { capacity: 20, windowMs: 10_000 },
  'impostor:answer': { capacity: 8, windowMs: 10_000 },
  'impostor:vote': { capacity: 10, windowMs: 10_000 },
  'impostor:guess': { capacity: 3, windowMs: 10_000 },
  default: { capacity: 20, windowMs: 10_000 },
};

/** Per-IP limits for room entry (brute-forcing codes, room spam). */
export const IP_LIMITS: Record<string, Limit> = {
  'room:create': { capacity: 10, windowMs: 10 * 60_000 },
  'room:join': { capacity: 30, windowMs: 60_000 },
  'player:reconnect': { capacity: 30, windowMs: 60_000 },
  // Starting an impostor game triggers AI generation: cap it per IP to bound API cost.
  'game:start': { capacity: 20, windowMs: 10 * 60_000 },
};

export class KeyedLimiter {
  private buckets = new Map<string, TokenBucket>();
  private sweepTimer: NodeJS.Timeout;

  constructor(
    private readonly limits: Record<string, Limit>,
    private readonly enabled = true,
  ) {
    this.sweepTimer = setInterval(() => this.sweep(), 60_000);
    this.sweepTimer.unref();
  }

  allow(key: string, event: string): boolean {
    if (!this.enabled) return true;
    const limit = this.limits[event] ?? this.limits.default;
    if (!limit) return true;
    const k = `${key}|${event}`;
    let b = this.buckets.get(k);
    if (!b) {
      b = new TokenBucket(limit.capacity, limit.windowMs);
      this.buckets.set(k, b);
    }
    return b.take();
  }

  forget(key: string) {
    for (const k of this.buckets.keys()) if (k.startsWith(`${key}|`)) this.buckets.delete(k);
  }

  private sweep() {
    for (const [k, b] of this.buckets) {
      b.take(); // refresh
      if (b.idleFull) this.buckets.delete(k);
    }
  }

  stop() {
    clearInterval(this.sweepTimer);
  }
}
