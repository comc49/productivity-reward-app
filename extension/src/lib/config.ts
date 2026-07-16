/**
 * Build-time configuration.
 *
 * Values come from extension/.env.<mode> and are inlined by WXT/Vite at build
 * time — nothing here is hardcoded per environment, and nothing here is a
 * secret. wxt.config.ts reads the same variables to build the manifest, so the
 * manifest's host_permissions / externally_connectable always agree with what
 * the runtime code below expects.
 */

function requireEnv(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(
      `Missing build-time env var ${name}. Set it in extension/.env.<mode>.`,
    );
  }
  return value;
}

/** e.g. http://localhost:3000 */
export const API_URL = requireEnv('WXT_API_URL', import.meta.env.WXT_API_URL);

/** Full GraphQL endpoint. */
export const GRAPHQL_ENDPOINT = `${API_URL.replace(/\/$/, '')}/graphql`;

/**
 * Origins permitted to push us a Firebase ID token. Chrome already gates this
 * via externally_connectable, but the background worker checks sender.origin
 * against this list too — defence in depth, and it keeps the trust boundary
 * explicit in code rather than buried in the manifest.
 */
export const ALLOWED_WEB_APP_ORIGINS: readonly string[] = requireEnv(
  'WXT_WEB_APP_ORIGINS',
  import.meta.env.WXT_WEB_APP_ORIGINS,
)
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

/** Where we send the user to sign in when we have no usable token. */
export const WEB_APP_URL = ALLOWED_WEB_APP_ORIGINS[0];

/**
 * The job tracker dashboard. Derived from the web app origin rather than
 * configured separately — a second env var could drift out of sync with the
 * origin we already trust, and the route lives in the same app.
 */
export const TRACKER_URL = `${WEB_APP_URL.replace(/\/$/, '')}/jobs`;
