import type { CreateJobPostingInput, ScrapedJob } from './types';
import { DEFAULT_COIN_REWARD } from './types';

/**
 * Validation + clamping applied before anything reaches the API.
 *
 * Scraped DOM content is untrusted and frequently junk (whole page dumps,
 * empty strings, nav chrome). Clamp it here rather than persisting garbage.
 */

export const MAX_TITLE_LENGTH = 200;
export const MAX_COMPANY_LENGTH = 200;
export const MAX_LOCATION_LENGTH = 200;
export const MAX_DESCRIPTION_LENGTH = 5000;
export const MAX_URL_LENGTH = 2048;

export const MIN_COIN_REWARD = 0;
export const MAX_COIN_REWARD = 10_000;

/** Collapse whitespace and trim — scraped text is full of newlines/tabs. */
export function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** Normalize, then hard-truncate to `max` characters. */
export function clampText(value: string | null | undefined, max: number): string {
  if (typeof value !== 'string') return '';
  return normalizeWhitespace(value).slice(0, max);
}

/**
 * A URL is acceptable only if it parses and is http(s). This rejects
 * javascript:, data:, chrome-extension:, file:, etc.
 */
export function isValidHttpUrl(value: string | null | undefined): boolean {
  if (typeof value !== 'string' || value.length === 0) return false;
  if (value.length > MAX_URL_LENGTH) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return url.protocol === 'http:' || url.protocol === 'https:';
}

/** Clamp a coin reward to a sane integer, falling back to the default. */
export function clampCoinReward(value: unknown): number {
  const n = typeof value === 'string' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n)) return DEFAULT_COIN_REWARD;
  const rounded = Math.round(n);
  if (rounded < MIN_COIN_REWARD) return MIN_COIN_REWARD;
  if (rounded > MAX_COIN_REWARD) return MAX_COIN_REWARD;
  return rounded;
}

export type SanitizeResult =
  | { ok: true; input: CreateJobPostingInput }
  | { ok: false; error: string };

/**
 * Validate + clamp a candidate posting into a CreateJobPostingInput.
 *
 * title and url are required by the schema, so a missing one is a hard error
 * rather than something we paper over with a placeholder.
 */
export function sanitizeJobInput(
  raw: Partial<ScrapedJob> & { coinReward?: unknown },
): SanitizeResult {
  const title = clampText(raw.title, MAX_TITLE_LENGTH);
  if (!title) {
    return { ok: false, error: 'Title is required.' };
  }

  const url = typeof raw.url === 'string' ? raw.url.trim() : '';
  if (!isValidHttpUrl(url)) {
    return { ok: false, error: 'A valid http(s) URL is required.' };
  }

  const company = clampText(raw.company, MAX_COMPANY_LENGTH);
  const location = clampText(raw.location, MAX_LOCATION_LENGTH);
  const description = clampText(raw.description, MAX_DESCRIPTION_LENGTH);

  const input: CreateJobPostingInput = {
    title,
    url,
    coinReward: clampCoinReward(raw.coinReward),
  };

  // Omit empty optionals rather than sending empty strings.
  if (company) input.company = company;
  if (location) input.location = location;
  if (description) input.description = description;

  return { ok: true, input };
}
