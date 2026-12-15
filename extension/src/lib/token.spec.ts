import { describe, expect, it } from 'vitest';
import { EXPIRY_SKEW_MS, isOriginAllowed, isTokenValid, parseTokenMessage } from './token';

const ALLOWED = ['http://localhost:4200', 'https://app.example.com'];

describe('isOriginAllowed', () => {
  it('accepts an exact allowlisted origin', () => {
    expect(isOriginAllowed('http://localhost:4200', ALLOWED)).toBe(true);
    expect(isOriginAllowed('https://app.example.com', ALLOWED)).toBe(true);
  });

  it('rejects an origin that is not on the list', () => {
    expect(isOriginAllowed('https://evil.example.com', ALLOWED)).toBe(false);
  });

  it('fails closed when the origin is undefined', () => {
    expect(isOriginAllowed(undefined, ALLOWED)).toBe(false);
    expect(isOriginAllowed('', ALLOWED)).toBe(false);
  });

  it('rejects a suffix-attack lookalike domain', () => {
    // The classic bug: `origin.includes('app.example.com')` would pass these.
    expect(isOriginAllowed('https://app.example.com.evil.com', ALLOWED)).toBe(false);
    expect(isOriginAllowed('https://notapp.example.com', ALLOWED)).toBe(false);
  });

  it('rejects a prefix-attack lookalike', () => {
    // `origin.startsWith('http://localhost:4200')` would pass this.
    expect(isOriginAllowed('http://localhost:42000', ALLOWED)).toBe(false);
  });

  it('rejects a scheme downgrade', () => {
    expect(isOriginAllowed('http://app.example.com', ALLOWED)).toBe(false);
  });

  it('rejects a different port on an allowed host', () => {
    expect(isOriginAllowed('http://localhost:9999', ALLOWED)).toBe(false);
  });

  it('rejects everything when the allowlist is empty', () => {
    expect(isOriginAllowed('http://localhost:4200', [])).toBe(false);
  });
});

describe('parseTokenMessage', () => {
  const valid = { type: 'FIREBASE_ID_TOKEN', token: 'abc123', expiresAt: 1_700_000_000_000 };

  it('accepts a well-formed message', () => {
    expect(parseTokenMessage(valid)).toEqual({
      token: 'abc123',
      expiresAt: 1_700_000_000_000,
    });
  });

  it('ignores extra properties', () => {
    expect(parseTokenMessage({ ...valid, extra: 'ignored' })).toEqual({
      token: 'abc123',
      expiresAt: 1_700_000_000_000,
    });
  });

  it('rejects a different message type', () => {
    expect(parseTokenMessage({ ...valid, type: 'SOMETHING_ELSE' })).toBeNull();
  });

  it('rejects non-object payloads', () => {
    expect(parseTokenMessage(null)).toBeNull();
    expect(parseTokenMessage(undefined)).toBeNull();
    expect(parseTokenMessage('FIREBASE_ID_TOKEN')).toBeNull();
    expect(parseTokenMessage(42)).toBeNull();
  });

  it('rejects a missing or empty token', () => {
    expect(parseTokenMessage({ ...valid, token: undefined })).toBeNull();
    expect(parseTokenMessage({ ...valid, token: '' })).toBeNull();
    expect(parseTokenMessage({ ...valid, token: 12345 })).toBeNull();
  });

  it('rejects an absurdly long token rather than storing it', () => {
    expect(parseTokenMessage({ ...valid, token: 'x'.repeat(8193) })).toBeNull();
  });

  it('rejects a non-numeric or nonsensical expiresAt', () => {
    expect(parseTokenMessage({ ...valid, expiresAt: undefined })).toBeNull();
    expect(parseTokenMessage({ ...valid, expiresAt: '1700000000000' })).toBeNull();
    expect(parseTokenMessage({ ...valid, expiresAt: NaN })).toBeNull();
    expect(parseTokenMessage({ ...valid, expiresAt: Infinity })).toBeNull();
    expect(parseTokenMessage({ ...valid, expiresAt: 0 })).toBeNull();
    expect(parseTokenMessage({ ...valid, expiresAt: -1 })).toBeNull();
  });
});

describe('isTokenValid', () => {
  const now = 1_700_000_000_000;

  it('accepts a token expiring comfortably in the future', () => {
    expect(isTokenValid({ token: 'a', expiresAt: now + 3_600_000 }, now)).toBe(true);
  });

  it('rejects an already expired token', () => {
    expect(isTokenValid({ token: 'a', expiresAt: now - 1 }, now)).toBe(false);
  });

  it('rejects a token expiring exactly now', () => {
    expect(isTokenValid({ token: 'a', expiresAt: now }, now)).toBe(false);
  });

  it('rejects a token inside the expiry skew window', () => {
    // Still technically valid, but too close to expiry to risk sending.
    expect(isTokenValid({ token: 'a', expiresAt: now + EXPIRY_SKEW_MS - 1 }, now)).toBe(
      false,
    );
  });

  it('accepts a token just outside the skew window', () => {
    expect(isTokenValid({ token: 'a', expiresAt: now + EXPIRY_SKEW_MS + 1 }, now)).toBe(
      true,
    );
  });

  it('honours a custom skew', () => {
    const cached = { token: 'a', expiresAt: now + 60_000 };
    expect(isTokenValid(cached, now, 0)).toBe(true);
    expect(isTokenValid(cached, now, 120_000)).toBe(false);
  });

  it('rejects an absent cache entry', () => {
    expect(isTokenValid(null, now)).toBe(false);
    expect(isTokenValid(undefined, now)).toBe(false);
  });

  it('rejects a corrupt cache entry', () => {
    expect(isTokenValid({ token: '', expiresAt: now + 3_600_000 }, now)).toBe(false);
    expect(
      isTokenValid({ token: 'a', expiresAt: NaN } as never, now),
    ).toBe(false);
    expect(
      isTokenValid({ token: 'a' } as never, now),
    ).toBe(false);
  });
});
