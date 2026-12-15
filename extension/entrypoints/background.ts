import { ALLOWED_WEB_APP_ORIGINS } from '../src/lib/config';
import { isOriginAllowed, isTokenValid, parseTokenMessage } from '../src/lib/token';
import { clearToken, readToken, saveToken } from '../src/lib/token-store';
import { sanitizeJobInput } from '../src/lib/sanitize';
import { createJobPosting, GraphQLError } from '../src/lib/api';
import type {
  AuthState,
  InternalMessage,
  SaveJobResult,
} from '../src/lib/types';

/**
 * MV3 service worker.
 *
 * IMPORTANT: this worker is ephemeral — Chrome tears it down after ~30s idle
 * and restarts it for the next event. Nothing may be cached in a module-level
 * variable across events; all state round-trips through chrome.storage.
 */
export default defineBackground(() => {
  /* ---------------------------------------------------------------- */
  /* Token bridge — the web app PUSHES us the token.                   */
  /* ---------------------------------------------------------------- */
  /**
   * PINNED CONTRACT (do not change unilaterally; the web app matches it):
   *   msg: { type: 'FIREBASE_ID_TOKEN', token: string, expiresAt: number }
   *
   * Security: `sender.origin` is set by Chrome and cannot be spoofed by page
   * JS, so it is the value worth trusting. externally_connectable already
   * restricts who can reach this listener, but we re-check the origin here so
   * that a manifest mistake alone is not enough to hand a bearer token to an
   * arbitrary site.
   */
  chrome.runtime.onMessageExternal.addListener((msg, sender, sendResponse) => {
    if (!isOriginAllowed(sender.origin, ALLOWED_WEB_APP_ORIGINS)) {
      console.warn('[job-tracker] rejected external message from', sender.origin);
      sendResponse({ ok: false, error: 'Origin not allowed.' });
      return false;
    }

    const cached = parseTokenMessage(msg);
    if (!cached) {
      sendResponse({ ok: false, error: 'Malformed token message.' });
      return false;
    }

    saveToken(cached)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => {
        console.error('[job-tracker] failed to cache token', error);
        sendResponse({ ok: false, error: 'Could not cache token.' });
      });

    // Keep the message channel open for the async sendResponse above.
    return true;
  });

  /* ---------------------------------------------------------------- */
  /* Internal messages from the popup                                  */
  /* ---------------------------------------------------------------- */
  chrome.runtime.onMessage.addListener(
    (msg: InternalMessage, _sender, sendResponse) => {
      if (msg?.type === 'GET_AUTH_STATE') {
        void handleGetAuthState().then(sendResponse);
        return true;
      }

      if (msg?.type === 'SAVE_JOB') {
        void handleSaveJob(msg.job).then(sendResponse);
        return true;
      }

      return false;
    },
  );

  async function handleGetAuthState(): Promise<AuthState> {
    const cached = await readToken();
    return { authenticated: isTokenValid(cached) };
  }

  async function handleSaveJob(job: unknown): Promise<SaveJobResult> {
    // Re-validate on this side of the boundary. The popup validates too, but
    // the popup is not a trust boundary and this is the last stop before the
    // network, so clamping here is what actually guarantees we don't persist
    // junk.
    const sanitized = sanitizeJobInput((job ?? {}) as Record<string, never>);
    if (!sanitized.ok) {
      return { ok: false, error: sanitized.error };
    }

    const cached = await readToken();
    if (!isTokenValid(cached)) {
      // Expired/absent: drop it so we don't keep a dead token around, and tell
      // the popup to send the user to the web app rather than failing silently.
      await clearToken();
      return {
        ok: false,
        needsAuth: true,
        error: 'Sign in on the web app to connect the extension.',
      };
    }

    try {
      const created = await createJobPosting(sanitized.input, cached!.token);
      return { ok: true, id: created.id, coinReward: created.coinReward };
    } catch (error) {
      if (error instanceof GraphQLError && error.unauthenticated) {
        await clearToken();
        return { ok: false, needsAuth: true, error: error.message };
      }
      if (error instanceof GraphQLError && error.duplicate) {
        // Not a failure worth alarming anyone about — the job is already there.
        return { ok: false, duplicate: true, error: error.message };
      }
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Unknown error.',
      };
    }
  }
});
