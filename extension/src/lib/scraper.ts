import { findSiteSelectors } from './site-selectors';
import { normalizeWhitespace } from './sanitize';
import type { ScrapedJob } from './types';

/**
 * Layered job scraper.
 *
 *   1. schema.org JSON-LD (`JobPosting`)  — most stable, standardised, tried first
 *   2. per-site CSS selectors             — see site-selectors.ts
 *   3. document title + URL               — last resort, always yields something
 *
 * The layers gap-fill: whichever layer first produces a title wins `source`,
 * and any field still empty afterwards is filled from the later layers. This
 * matters in practice because e.g. LinkedIn's JSON-LD often carries title and
 * company but a useless location.
 *
 * Everything here is defensive: pages are untrusted and malformed constantly,
 * so no branch may throw. Callers get a best-effort result and the user can
 * correct any field in the popup before saving.
 */

export type PartialJob = Partial<Omit<ScrapedJob, 'source'>>;

/* ------------------------------------------------------------------ */
/* Layer 1 — schema.org JSON-LD                                        */
/* ------------------------------------------------------------------ */

/** Strip HTML into plain text using an inert document (no scripts, no loads). */
export function htmlToText(html: string): string {
  if (!html.includes('<')) return normalizeWhitespace(html);
  try {
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    return normalizeWhitespace(parsed.body?.textContent ?? '');
  } catch {
    // Fall back to a crude tag strip if DOMParser is unavailable.
    return normalizeWhitespace(html.replace(/<[^>]*>/g, ' '));
  }
}

function typeMatches(node: unknown, wanted: string): boolean {
  const type = (node as { '@type'?: unknown })?.['@type'];
  if (typeof type === 'string') return type === wanted;
  if (Array.isArray(type)) return type.includes(wanted);
  return false;
}

/** Walk a parsed JSON-LD blob (which may be an array, or use @graph). */
function collectNodes(value: unknown, out: unknown[] = []): unknown[] {
  if (Array.isArray(value)) {
    for (const item of value) collectNodes(item, out);
    return out;
  }
  if (typeof value === 'object' && value !== null) {
    out.push(value);
    const graph = (value as { '@graph'?: unknown })['@graph'];
    if (graph) collectNodes(graph, out);
  }
  return out;
}

/** `hiringOrganization` may be a string, an object, or an array of either. */
function extractOrganization(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return extractOrganization(value[0]);
  if (typeof value === 'object' && value !== null) {
    const name = (value as { name?: unknown }).name;
    if (typeof name === 'string') return name;
  }
  return '';
}

/** `jobLocation` -> "City, Region, Country" from a nested PostalAddress. */
function extractLocation(node: Record<string, unknown>): string {
  const raw = node['jobLocation'];
  const first = Array.isArray(raw) ? raw[0] : raw;

  if (typeof first === 'string') return first;

  if (typeof first === 'object' && first !== null) {
    const address = (first as { address?: unknown }).address;
    const addr = (Array.isArray(address) ? address[0] : address) as
      | Record<string, unknown>
      | undefined;

    if (typeof addr === 'string') return addr;

    if (addr && typeof addr === 'object') {
      const parts = [
        addr['addressLocality'],
        addr['addressRegion'],
        addr['addressCountry'],
      ]
        .map((p) =>
          typeof p === 'string'
            ? p
            : typeof (p as { name?: unknown })?.name === 'string'
              ? ((p as { name: string }).name)
              : '',
        )
        .filter(Boolean);
      if (parts.length > 0) return parts.join(', ');
    }

    const name = (first as { name?: unknown }).name;
    if (typeof name === 'string') return name;
  }

  // Remote-only postings often carry no jobLocation at all.
  const locationType = node['jobLocationType'];
  if (locationType === 'TELECOMMUTE') return 'Remote';

  return '';
}

export function scrapeJsonLd(doc: Document): PartialJob | null {
  let scripts: ArrayLike<Element>;
  try {
    scripts = doc.querySelectorAll('script[type="application/ld+json"]');
  } catch {
    return null;
  }

  for (const script of Array.from(scripts)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(script.textContent ?? '');
    } catch {
      // Malformed JSON-LD is common; just try the next block.
      continue;
    }

    for (const node of collectNodes(parsed)) {
      if (!typeMatches(node, 'JobPosting')) continue;

      const n = node as Record<string, unknown>;
      const title = typeof n['title'] === 'string' ? n['title'] : '';
      const company = extractOrganization(n['hiringOrganization']);
      const location = extractLocation(n);
      const description =
        typeof n['description'] === 'string' ? htmlToText(n['description']) : '';

      // A JobPosting node with no title is not useful — keep looking.
      if (!normalizeWhitespace(title)) continue;

      return {
        title: normalizeWhitespace(title),
        company: normalizeWhitespace(company),
        location: normalizeWhitespace(location),
        description,
      };
    }
  }

  return null;
}

/* ------------------------------------------------------------------ */
/* Layer 2 — per-site selectors                                        */
/* ------------------------------------------------------------------ */

function querySelectorText(doc: Document, selectors: string[]): string {
  for (const selector of selectors) {
    try {
      const el = doc.querySelector(selector);
      const text = normalizeWhitespace(el?.textContent ?? '');
      if (text) return text;
    } catch {
      // Invalid selector (or a site shipping something exotic) — skip it.
      continue;
    }
  }
  return '';
}

export function scrapeSelectors(doc: Document, hostname: string): PartialJob | null {
  const site = findSiteSelectors(hostname);
  if (!site) return null;

  const result: PartialJob = {
    title: querySelectorText(doc, site.title),
    company: querySelectorText(doc, site.company),
    location: querySelectorText(doc, site.location),
    description: querySelectorText(doc, site.description),
  };

  const hasAnything = Object.values(result).some((v) => v);
  return hasAnything ? result : null;
}

/* ------------------------------------------------------------------ */
/* Layer 3 — title + URL                                               */
/* ------------------------------------------------------------------ */

export function scrapeFallback(doc: Document, url: string): PartialJob {
  // Page titles are usually "Job Title - Company | Site". Take the first
  // segment; guessing further does more harm than good, and the user can edit.
  const raw = normalizeWhitespace(doc.title ?? '');
  const title = raw.split(/\s+[|–—-]\s+/)[0] || raw;

  let company = '';
  try {
    // Last-ditch: the hostname is at least a hint of where this came from.
    company = new URL(url).hostname.replace(/^www\./, '');
  } catch {
    company = '';
  }

  return { title, company, location: '', description: '' };
}

/* ------------------------------------------------------------------ */
/* Layering                                                            */
/* ------------------------------------------------------------------ */

const FIELDS = ['title', 'company', 'location', 'description'] as const;

export function scrapeJob(doc: Document, url: string): ScrapedJob {
  let hostname = '';
  try {
    hostname = new URL(url).hostname;
  } catch {
    hostname = '';
  }

  const jsonLd = scrapeJsonLd(doc);
  const selectors = hostname ? scrapeSelectors(doc, hostname) : null;
  const fallback = scrapeFallback(doc, url);

  // Ordered best -> worst. `source` is attributed to whichever layer supplied
  // the title, since that is the field that decides whether a layer "worked".
  const layers: Array<{ source: ScrapedJob['source']; data: PartialJob | null }> = [
    { source: 'json-ld', data: jsonLd },
    { source: 'selectors', data: selectors },
    { source: 'fallback', data: fallback },
  ];

  const result: ScrapedJob = {
    title: '',
    company: '',
    location: '',
    description: '',
    url,
    source: 'fallback',
  };

  let titleSource: ScrapedJob['source'] | null = null;

  for (const layer of layers) {
    if (!layer.data) continue;
    for (const field of FIELDS) {
      const value = layer.data[field];
      if (!result[field] && value) {
        result[field] = value;
        if (field === 'title' && titleSource === null) {
          titleSource = layer.source;
        }
      }
    }
  }

  result.source = titleSource ?? 'fallback';
  return result;
}
