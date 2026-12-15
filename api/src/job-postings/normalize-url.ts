/**
 * Query params that identify a *visit* rather than a *posting*. Job boards
 * append these to every share/search link, so two links to the same posting
 * routinely differ only by these — which is exactly what makes a naive
 * exact-string duplicate check useless.
 *
 * Deliberately conservative: only params that are unambiguously tracking.
 * `refId`/`trackingId` are LinkedIn's per-visit tokens; bare `ref` is NOT
 * stripped because plenty of sites use it meaningfully.
 */
const TRACKING_PARAMS = new Set([
  'fbclid',
  'gclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'igshid',
  'refid',
  'trackingid',
]);

const isTrackingParam = (name: string): boolean => {
  const lower = name.toLowerCase();
  return lower.startsWith('utm_') || TRACKING_PARAMS.has(lower);
};

/**
 * Canonicalize a posting URL so the same job saved twice collides.
 *
 * Normalization is intentionally lossy — the stored URL is the canonical
 * posting, not the exact link the user happened to click. Anything unparseable
 * is returned trimmed and untouched; validity is enforced elsewhere, and this
 * function must never be the thing that rejects a save.
 */
export function normalizeJobUrl(raw: string): string {
  const trimmed = raw.trim();

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return trimmed;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return trimmed;

  // A fragment never identifies a posting.
  url.hash = '';

  for (const name of [...url.searchParams.keys()]) {
    if (isTrackingParam(name)) url.searchParams.delete(name);
  }
  // Stable order, so ?a=1&b=2 and ?b=2&a=1 are the same posting.
  url.searchParams.sort();

  // `/jobs/view/123/` and `/jobs/view/123` are the same page everywhere that
  // matters. Root is left alone so https://x.com/ keeps its slash.
  if (url.pathname.length > 1 && url.pathname.endsWith('/')) {
    url.pathname = url.pathname.replace(/\/+$/, '');
  }

  return url.toString();
}
