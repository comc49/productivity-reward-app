import { describe, expect, it } from 'vitest';
import {
  MAX_DESCRIPTION_LENGTH,
  MAX_TITLE_LENGTH,
  clampCoinReward,
  clampText,
  isValidHttpUrl,
  sanitizeJobInput,
} from './sanitize';

const URL = 'https://jobs.example.com/1';

describe('clampText', () => {
  it('collapses whitespace and trims', () => {
    expect(clampText('  Senior\n\t  Engineer  ', 100)).toBe('Senior Engineer');
  });

  it('truncates to the max length', () => {
    expect(clampText('x'.repeat(500), 10)).toBe('x'.repeat(10));
  });

  it('returns empty string for non-strings', () => {
    expect(clampText(null, 10)).toBe('');
    expect(clampText(undefined, 10)).toBe('');
  });
});

describe('isValidHttpUrl', () => {
  it('accepts http and https', () => {
    expect(isValidHttpUrl('http://example.com')).toBe(true);
    expect(isValidHttpUrl('https://example.com/jobs/1?x=2')).toBe(true);
  });

  it('rejects dangerous or non-web schemes', () => {
    expect(isValidHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isValidHttpUrl('data:text/html,<h1>hi')).toBe(false);
    expect(isValidHttpUrl('file:///etc/passwd')).toBe(false);
    expect(isValidHttpUrl('chrome-extension://abc/popup.html')).toBe(false);
  });

  it('rejects junk', () => {
    expect(isValidHttpUrl('')).toBe(false);
    expect(isValidHttpUrl('not a url')).toBe(false);
    expect(isValidHttpUrl(null)).toBe(false);
  });

  it('rejects an over-long URL', () => {
    expect(isValidHttpUrl('https://e.com/' + 'a'.repeat(3000))).toBe(false);
  });
});

describe('clampCoinReward', () => {
  it('defaults to 50 for junk', () => {
    expect(clampCoinReward(undefined)).toBe(50);
    expect(clampCoinReward(NaN)).toBe(50);
    expect(clampCoinReward('abc')).toBe(50);
  });

  it('accepts numeric strings from the number input', () => {
    expect(clampCoinReward('120')).toBe(120);
  });

  it('clamps to range and rounds', () => {
    expect(clampCoinReward(-5)).toBe(0);
    expect(clampCoinReward(999_999)).toBe(10_000);
    expect(clampCoinReward(12.7)).toBe(13);
  });
});

describe('sanitizeJobInput', () => {
  it('builds a valid input', () => {
    const result = sanitizeJobInput({
      title: '  Staff Engineer ',
      company: 'Acme',
      location: 'SF',
      description: 'Do things.',
      url: URL,
      coinReward: 80,
    });
    expect(result).toEqual({
      ok: true,
      input: {
        title: 'Staff Engineer',
        url: URL,
        company: 'Acme',
        location: 'SF',
        description: 'Do things.',
        coinReward: 80,
      },
    });
  });

  it('defaults the coin reward to 50', () => {
    const result = sanitizeJobInput({ title: 'Dev', url: URL });
    expect(result.ok && result.input.coinReward).toBe(50);
  });

  it('omits empty optionals rather than sending empty strings', () => {
    const result = sanitizeJobInput({ title: 'Dev', url: URL, company: '   ' });
    expect(result.ok && result.input).not.toHaveProperty('company');
    expect(result.ok && result.input).not.toHaveProperty('location');
    expect(result.ok && result.input).not.toHaveProperty('description');
  });

  it('rejects a missing title', () => {
    expect(sanitizeJobInput({ title: '  ', url: URL })).toEqual({
      ok: false,
      error: 'Title is required.',
    });
  });

  it('rejects a bad URL', () => {
    expect(sanitizeJobInput({ title: 'Dev', url: 'javascript:alert(1)' })).toEqual({
      ok: false,
      error: 'A valid http(s) URL is required.',
    });
  });

  it('clamps an over-long title and description instead of rejecting', () => {
    const result = sanitizeJobInput({
      title: 'x'.repeat(1000),
      description: 'y'.repeat(50_000),
      url: URL,
    });
    expect(result.ok && result.input.title.length).toBe(MAX_TITLE_LENGTH);
    expect(result.ok && result.input.description?.length).toBe(MAX_DESCRIPTION_LENGTH);
  });
});
