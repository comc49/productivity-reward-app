import { defineConfig } from 'wxt';
import { loadEnv } from 'vite';

/**
 * Public half of the extension signing key.
 *
 * Pinning `key` in the manifest fixes the extension ID across reloads, which
 * matters because the web app allowlists that ID in order to push us a token.
 * This is the PUBLIC key and is safe to commit; the matching private key
 * (extension/key.pem) is gitignored. See README.md to regenerate.
 *
 * Derived ID: aapedangcmjncpmgnljcifckemjfeeef
 */
const EXTENSION_PUBLIC_KEY =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqOkD77YyY+aSNvcJm3OW9BF6BNL0x22xrCjIlhC2iK4Jyo51bmxojRl+vDOMPM3XK0qrzz4xcCprz7AjHYH+Ku4LOeCbZt5SXVmtqpXcc1tFJ8T7VoybYp72cmp+kAd1CFnOwhr72GeZULCIm1sdNWGFaODz940SVBr3CYgs7O5uHsqSwh/v1PrXdH3HST4KacI2j69Ep2b0B6z1B+K1h96p9SBFPZhTH51xJoWwkcZ8ZVC1p8HiRtOk44dkpuNA0qAWalxI9pCqr3oerJ9yrgYSCj++vq9Y9RN1wXanjtS5KWJLDJnWu/VcTwZ2YGEdyiLBjhUTKrvtWudNGixphQIDAQAB';

/** Turn an origin (`https://foo.com`) into a match pattern (`https://foo.com/*`). */
function toMatchPattern(origin: string): string {
  const url = new URL(origin);
  return `${url.protocol}//${url.host}/*`;
}

function splitOrigins(value: string): string[] {
  return value
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

export default defineConfig({
  srcDir: '.',
  manifest: ({ mode }) => {
    // Read the same .env.<mode> files WXT exposes to entrypoints as
    // import.meta.env.WXT_*, so the manifest and the runtime agree.
    const env = loadEnv(mode, process.cwd(), 'WXT_');

    const apiUrl = env.WXT_API_URL;
    const webAppOrigins = splitOrigins(env.WXT_WEB_APP_ORIGINS ?? '');

    if (!apiUrl) {
      throw new Error(
        `WXT_API_URL is not set for mode "${mode}". Add it to extension/.env.${mode}.`,
      );
    }
    if (webAppOrigins.length === 0) {
      throw new Error(
        `WXT_WEB_APP_ORIGINS is not set for mode "${mode}". Add it to extension/.env.${mode}.`,
      );
    }

    return {
      name: 'Job Tracker',
      description: 'Save job postings to your productivity-rewards tracker.',
      key: EXTENSION_PUBLIC_KEY,

      // Minimal permission set. Deliberately NO broad host permissions for job
      // boards: the scraper is injected on demand with activeTab + scripting
      // when the user opens the popup, so we only ever touch the tab the user
      // explicitly invoked us on.
      permissions: ['activeTab', 'scripting', 'storage'],

      // Host access to the API endpoint only.
      host_permissions: [toMatchPattern(apiUrl)],

      // Only these origins may message the extension. Chrome enforces this,
      // and the background worker re-checks sender.origin on top of it.
      externally_connectable: {
        matches: webAppOrigins.map(toMatchPattern),
      },
    };
  },
});
