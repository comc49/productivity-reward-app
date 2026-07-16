import type { CachedToken } from './token';

/**
 * Token cache backed by chrome.storage.session.
 *
 * DELIBERATE: session (not local). session is held in memory and is wiped when
 * the browser closes, so a Firebase ID token never lands on disk. Do not
 * "fix" this by switching to chrome.storage.local.
 *
 * This also exists because MV3 service workers are ephemeral — the worker is
 * torn down between events, so the token cannot live in a module-level
 * variable and must be re-read from storage on every event.
 */

const TOKEN_KEY = 'firebaseIdToken';

export async function saveToken(cached: CachedToken): Promise<void> {
  await chrome.storage.session.set({ [TOKEN_KEY]: cached });
}

export async function readToken(): Promise<CachedToken | null> {
  const result = await chrome.storage.session.get(TOKEN_KEY);
  return (result[TOKEN_KEY] as CachedToken | undefined) ?? null;
}

export async function clearToken(): Promise<void> {
  await chrome.storage.session.remove(TOKEN_KEY);
}
