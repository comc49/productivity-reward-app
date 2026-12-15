import type { FirebaseIdTokenMessage } from './types';

/**
 * Pure token validation logic — no chrome APIs in here, so it is unit
 * testable. Storage lives in token-store.ts.
 */

export interface CachedToken {
  token: string;
  /** Epoch milliseconds. */
  expiresAt: number;
}

/**
 * Treat a token as expired slightly early so we don't send one that dies
 * in flight.
 */
export const EXPIRY_SKEW_MS = 30_000;

/**
 * Check a message sender's origin against the allowlist.
 *
 * Exact string comparison against a fixed list — no prefix/suffix/`includes`
 * matching, which is how origin checks usually get broken (e.g. an attacker
 * registering `http://localhost:4200.evil.com`).
 *
 * `sender.origin` is undefined on older Chrome; we do NOT fall back to
 * `sender.url` because that is the URL of the *page*, which is fine, but the
 * distinction is subtle enough that failing closed is the right call.
 */
export function isOriginAllowed(
  origin: string | undefined,
  allowedOrigins: readonly string[],
): boolean {
  if (!origin) return false;
  return allowedOrigins.includes(origin);
}

/**
 * Validate an untrusted inbound message and narrow it to the pinned contract.
 * Returns null if it isn't a well-formed FIREBASE_ID_TOKEN message.
 */
export function parseTokenMessage(msg: unknown): CachedToken | null {
  if (typeof msg !== 'object' || msg === null) return null;

  const m = msg as Partial<FirebaseIdTokenMessage>;
  if (m.type !== 'FIREBASE_ID_TOKEN') return null;

  if (typeof m.token !== 'string' || m.token.length === 0) return null;
  // Guard against absurd payloads being written into storage.
  if (m.token.length > 8192) return null;

  if (typeof m.expiresAt !== 'number' || !Number.isFinite(m.expiresAt)) {
    return null;
  }
  if (m.expiresAt <= 0) return null;

  return { token: m.token, expiresAt: m.expiresAt };
}

/** True when the cached token exists and has not (nearly) expired. */
export function isTokenValid(
  cached: CachedToken | null | undefined,
  now: number = Date.now(),
  skewMs: number = EXPIRY_SKEW_MS,
): boolean {
  if (!cached) return false;
  if (typeof cached.token !== 'string' || cached.token.length === 0) {
    return false;
  }
  if (typeof cached.expiresAt !== 'number' || !Number.isFinite(cached.expiresAt)) {
    return false;
  }
  return cached.expiresAt - skewMs > now;
}
