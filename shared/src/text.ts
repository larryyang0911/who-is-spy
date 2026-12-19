// Text helpers shared by client and server.

const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

/** Remove control / bidi-override characters, collapse whitespace, trim, cap length. */
export function sanitizeText(input: unknown, maxLen: number): string {
  if (typeof input !== 'string') return '';
  const cleaned = input.normalize('NFC').replace(CONTROL_CHARS, '').replace(/\s+/g, ' ').trim();
  return Array.from(cleaned).slice(0, maxLen).join('');
}

// Common interchangeable character variants in Taiwan (e.g. 臺灣 / 台灣).
const VARIANTS: Record<string, string> = { 臺: '台', 裏: '裡', 着: '著', 綫: '線', 峯: '峰', 羣: '群' };
const VARIANT_RE = new RegExp(`[${Object.keys(VARIANTS).join('')}]`, 'g');

/**
 * Normalize a guess or answer for comparison:
 *  - NFKC (full-width ＡＢＣ / １２３ → ABC / 123, compatibility forms)
 *  - lower-case (English)
 *  - fold common Taiwan character variants (臺 → 台 …)
 *  - remove all whitespace, punctuation and symbols (Chinese and Western)
 */
export function normalizeAnswer(input: string): string {
  return input
    .normalize('NFKC')
    .toLowerCase()
    .replace(CONTROL_CHARS, '')
    .replace(VARIANT_RE, (c) => VARIANTS[c])
    .replace(/[\s\p{P}\p{S}]+/gu, '');
}

export function isMatch(guess: string, accepted: Iterable<string>): boolean {
  const g = normalizeAnswer(guess);
  if (!g) return false;
  for (const a of accepted) {
    if (normalizeAnswer(a) === g) return true;
  }
  return false;
}
