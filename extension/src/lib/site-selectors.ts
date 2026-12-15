/**
 * ---------------------------------------------------------------------------
 * PER-SITE SELECTOR TABLE — expect this to rot.
 * ---------------------------------------------------------------------------
 * These are the layer-2 fallback, used only when a page has no usable
 * schema.org JobPosting JSON-LD. They are scraped from markup we do not
 * control: LinkedIn and Indeed ship hashed/obfuscated class names and A/B
 * variants, and any of these can break without notice.
 *
 * Maintenance notes:
 *  - Each field is a LIST of selectors tried in order; add new ones to the
 *    FRONT and leave the old ones in place — different page variants (logged
 *    in vs. logged out, search pane vs. standalone job page) coexist.
 *  - Prefer `data-testid` / semantic attributes over class names; they survive
 *    longer.
 *  - Everything here is best-effort. A miss degrades to the layer-3 fallback
 *    (title + URL) and the user can still fix fields by hand in the popup.
 *    Nothing here should ever throw.
 */

export interface SiteSelectors {
  /** Human label, for debugging. */
  name: string;
  /** Matched against the page hostname. */
  matches: (hostname: string) => boolean;
  title: string[];
  company: string[];
  location: string[];
  description: string[];
}

export const SITE_SELECTORS: SiteSelectors[] = [
  {
    name: 'LinkedIn',
    matches: (hostname) =>
      hostname === 'linkedin.com' || hostname.endsWith('.linkedin.com'),
    title: [
      '.job-details-jobs-unified-top-card__job-title',
      '.jobs-unified-top-card__job-title',
      '.top-card-layout__title',
      '.topcard__title',
    ],
    company: [
      '.job-details-jobs-unified-top-card__company-name a',
      '.job-details-jobs-unified-top-card__company-name',
      '.jobs-unified-top-card__company-name',
      '.topcard__org-name-link',
      '.topcard__flavor--black-link',
    ],
    location: [
      '.job-details-jobs-unified-top-card__primary-description-container .tvm__text:first-child',
      '.job-details-jobs-unified-top-card__bullet',
      '.jobs-unified-top-card__bullet',
      '.topcard__flavor--bullet',
    ],
    description: [
      '.jobs-description__content .jobs-box__html-content',
      '.jobs-description-content__text',
      '.show-more-less-html__markup',
      '.description__text',
    ],
  },
  {
    name: 'Indeed',
    matches: (hostname) =>
      hostname === 'indeed.com' ||
      hostname.endsWith('.indeed.com') ||
      /(^|\.)indeed\.[a-z.]+$/.test(hostname),
    title: [
      '[data-testid="jobsearch-JobInfoHeader-title"]',
      '.jobsearch-JobInfoHeader-title',
      'h1.jobsearch-JobInfoHeader-title',
    ],
    company: [
      '[data-testid="inlineHeader-companyName"] a',
      '[data-testid="inlineHeader-companyName"]',
      '[data-company-name="true"]',
      '.jobsearch-InlineCompanyRating div:first-child',
    ],
    location: [
      '[data-testid="inlineHeader-companyLocation"]',
      '[data-testid="job-location"]',
      '[data-testid="jobsearch-JobInfoHeader-companyLocation"]',
      '.jobsearch-JobInfoHeader-subtitle > div:nth-child(2)',
    ],
    description: ['#jobDescriptionText', '.jobsearch-jobDescriptionText'],
  },
];

export function findSiteSelectors(hostname: string): SiteSelectors | null {
  return SITE_SELECTORS.find((site) => site.matches(hostname)) ?? null;
}
