import { describe, it, expect } from 'vitest';
import { normalizeJobUrl } from './normalize-url';

describe('normalizeJobUrl', () => {
  it('strips utm_* tracking params', () => {
    expect(
      normalizeJobUrl(
        'https://example.com/jobs/1?utm_source=x&utm_medium=email',
      ),
    ).toBe('https://example.com/jobs/1');
  });

  it('strips a LinkedIn share link down to the posting itself', () => {
    // The real shape of the duplicate problem: same posting, different visit.
    const a = normalizeJobUrl(
      'https://www.linkedin.com/jobs/view/123/?refId=abc&trackingId=xyz',
    );
    const b = normalizeJobUrl(
      'https://www.linkedin.com/jobs/view/123/?refId=different&trackingId=other',
    );
    expect(a).toBe(b);
    expect(a).toBe('https://www.linkedin.com/jobs/view/123');
  });

  it('strips the fragment', () => {
    expect(normalizeJobUrl('https://example.com/jobs/1#apply')).toBe(
      'https://example.com/jobs/1',
    );
  });

  it('treats query order as insignificant', () => {
    expect(normalizeJobUrl('https://example.com/j?b=2&a=1')).toBe(
      normalizeJobUrl('https://example.com/j?a=1&b=2'),
    );
  });

  it('drops a trailing slash but keeps the root one', () => {
    expect(normalizeJobUrl('https://example.com/jobs/1/')).toBe(
      'https://example.com/jobs/1',
    );
    expect(normalizeJobUrl('https://example.com/')).toBe(
      'https://example.com/',
    );
  });

  it('lowercases the host but never the path', () => {
    // Paths are case-sensitive; collapsing them would merge distinct postings.
    expect(normalizeJobUrl('https://Example.COM/Jobs/AbC')).toBe(
      'https://example.com/Jobs/AbC',
    );
  });

  it('keeps params that actually identify the posting', () => {
    expect(normalizeJobUrl('https://indeed.com/viewjob?jk=abc123')).toBe(
      'https://indeed.com/viewjob?jk=abc123',
    );
  });

  it('keeps a bare ref param, which is not unambiguously tracking', () => {
    expect(normalizeJobUrl('https://example.com/j?ref=hn')).toBe(
      'https://example.com/j?ref=hn',
    );
  });

  it('returns unparseable input untouched rather than throwing', () => {
    // Validity is enforced elsewhere; this must never be what rejects a save.
    expect(normalizeJobUrl('  not a url  ')).toBe('not a url');
  });

  it('leaves non-http(s) schemes alone', () => {
    expect(normalizeJobUrl('mailto:jobs@example.com')).toBe(
      'mailto:jobs@example.com',
    );
  });
});
