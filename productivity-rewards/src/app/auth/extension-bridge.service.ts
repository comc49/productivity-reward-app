import { Injectable, InjectionToken, inject } from '@angular/core';
import { Auth } from '@angular/fire/auth';
import { environment } from '../../environments/environment';

/**
 * Message pushed to the Chrome extension. PINNED CONTRACT — the extension is
 * built against this exact shape; do not rename or reshape these fields.
 */
export interface FirebaseIdTokenMessage {
  type: 'FIREBASE_ID_TOKEN';
  token: string;
  /** Epoch milliseconds. */
  expiresAt: number;
}

/**
 * The target extension's ID, sourced from environment config (never hardcoded).
 * An empty string disables the bridge. Injected rather than read inline so tests
 * can override it — the Angular unit-test system forbids `vi.mock` on relative
 * imports, so the environment module itself cannot be mocked.
 */
export const EXTENSION_ID = new InjectionToken<string>('EXTENSION_ID', {
  providedIn: 'root',
  factory: () => (environment as { extensionId?: string }).extensionId ?? '',
});

/**
 * Minimal structural type for the slice of the `chrome` API we touch. Declared
 * locally rather than pulling in @types/chrome — the web app is not an extension
 * and `chrome` is absent in every normal browser.
 */
interface ChromeLike {
  runtime?: {
    sendMessage?: (
      extensionId: string,
      message: unknown,
      callback?: (response: unknown) => void,
    ) => void;
    lastError?: { message?: string };
  };
}

const getChrome = (): ChromeLike | undefined =>
  (globalThis as { chrome?: ChromeLike }).chrome;

/**
 * Pushes the Firebase ID token to the companion Chrome extension so it can call
 * the API as the signed-in user.
 *
 * Direction matters: the web app PUSHES to the extension. The reverse (the page
 * listening on `chrome.runtime.onMessageExternal`) is impossible — that API only
 * exists inside an extension, never on a web page.
 *
 * Every path here is best-effort and silent. In a plain browser `chrome` is
 * undefined, and when `extensionId` is unset the bridge is off; neither case may
 * throw or log.
 */
@Injectable({ providedIn: 'root' })
export class ExtensionBridgeService {
  private readonly auth = inject(Auth);
  private readonly extensionId = inject(EXTENSION_ID);

  /**
   * Subscribes to Firebase token changes and pushes each new token.
   *
   * `onIdTokenChanged` fires immediately with the current user on registration,
   * so this covers the "push on app load when signed in" requirement as well as
   * sign-in and the ~1h silent refresh — no separate load-time push is needed,
   * which also avoids racing Firebase's auth-state restore.
   */
  init(): void {
    if (!this.isEnabled()) return;

    this.auth.onIdTokenChanged(async (user) => {
      if (!user) return;
      try {
        const result = await user.getIdTokenResult();
        this.push(result.token, Date.parse(result.expirationTime));
      } catch {
        // Token fetch failed (offline, revoked session). Nothing useful to do —
        // the next onIdTokenChanged tick will retry.
      }
    });
  }

  /** The bridge is inert unless an extension ID is configured AND chrome exists. */
  private isEnabled(): boolean {
    return !!this.extensionId && !!getChrome()?.runtime?.sendMessage;
  }

  private push(token: string, expiresAt: number): void {
    if (!this.isEnabled() || !Number.isFinite(expiresAt)) return;

    const message: FirebaseIdTokenMessage = {
      type: 'FIREBASE_ID_TOKEN',
      token,
      expiresAt,
    };

    try {
      // The callback is required: reading `lastError` inside it is what suppresses
      // Chrome's "Unchecked runtime.lastError" console warning when the extension
      // isn't installed or has been disabled.
      getChrome()?.runtime?.sendMessage?.(
        this.extensionId,
        message,
        () => void getChrome()?.runtime?.lastError,
      );
    } catch {
      // sendMessage throws synchronously for a malformed/unknown extension ID.
    }
  }
}
