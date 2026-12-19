import { describe, expect, it } from 'vitest';
import { isMatch, normalizeAnswer, sanitizeText } from '@shared/text';

describe('normalizeAnswer', () => {
  it('trims, lower-cases and removes spaces/punctuation', () => {
    expect(normalizeAnswer('  Harry Potter!  ')).toBe('harrypotter');
    expect(normalizeAnswer('Spider-Man')).toBe('spiderman');
    expect(normalizeAnswer("McDonald's")).toBe('mcdonalds');
  });

  it('handles Chinese punctuation and full-width characters', () => {
    expect(normalizeAnswer('珍珠奶茶！')).toBe('珍珠奶茶');
    expect(normalizeAnswer('「台北101」')).toBe('台北101');
    expect(normalizeAnswer('ＡＢＣ　１２３')).toBe('abc123');
    expect(normalizeAnswer('貓、狗。')).toBe('貓狗');
  });

  it('treats common Taiwan character variants as equal', () => {
    expect(isMatch('臺灣', ['台灣'])).toBe(true);
    expect(isMatch('台北101', ['臺北 101'])).toBe(true);
  });

  it('returns empty string for punctuation-only input', () => {
    expect(normalizeAnswer(' ?!。， ')).toBe('');
  });

  it('matches against accepted answers', () => {
    expect(isMatch('  iphone ', ['iPhone', '蘋果手機'])).toBe(true);
    expect(isMatch('蘋果 手機', ['iPhone', '蘋果手機'])).toBe(true);
    expect(isMatch('android', ['iPhone'])).toBe(false);
    expect(isMatch('', [''])).toBe(false);
  });
});

describe('sanitizeText', () => {
  it('strips control and bidi characters, collapses whitespace, caps length', () => {
    expect(sanitizeText('  a\u0000b\u202Ec   d  ', 10)).toBe('abc d');
    expect(sanitizeText('一二三四五六', 3)).toBe('一二三');
    expect(sanitizeText(42, 10)).toBe('');
  });

  it('counts emoji / astral characters as one', () => {
    expect(sanitizeText('🦊🦊🦊🦊', 2)).toBe('🦊🦊');
  });
});
