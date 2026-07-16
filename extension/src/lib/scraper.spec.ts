import { describe, expect, it } from 'vitest';
import { scrapeFallback, scrapeJob, scrapeJsonLd, scrapeSelectors } from './scraper';

/** Build a Document from an HTML body fragment. */
function doc(body: string, title = ''): Document {
  return new DOMParser().parseFromString(
    `<!doctype html><html><head><title>${title}</title></head><body>${body}</body></html>`,
    'text/html',
  );
}

function ldScript(json: unknown): string {
  return `<script type="application/ld+json">${JSON.stringify(json)}</script>`;
}

const JOB_POSTING = {
  '@context': 'https://schema.org/',
  '@type': 'JobPosting',
  title: 'Staff Engineer',
  hiringOrganization: { '@type': 'Organization', name: 'Acme Corp' },
  jobLocation: {
    '@type': 'Place',
    address: {
      '@type': 'PostalAddress',
      addressLocality: 'San Francisco',
      addressRegion: 'CA',
    },
  },
  description: '<p>Build <b>things</b>.</p>',
};

/* ------------------------------------------------------------------ */
/* Layer 1 — JSON-LD                                                   */
/* ------------------------------------------------------------------ */

describe('scrapeJsonLd', () => {
  it('extracts a JobPosting', () => {
    const result = scrapeJsonLd(doc(ldScript(JOB_POSTING)));
    expect(result).toEqual({
      title: 'Staff Engineer',
      company: 'Acme Corp',
      location: 'San Francisco, CA',
      description: 'Build things.',
    });
  });

  it('strips HTML out of the description', () => {
    const result = scrapeJsonLd(
      doc(ldScript({ ...JOB_POSTING, description: '<ul><li>A</li><li>B</li></ul>' })),
    );
    expect(result?.description).toBe('AB');
  });

  it('handles @type given as an array', () => {
    const result = scrapeJsonLd(
      doc(ldScript({ ...JOB_POSTING, '@type': ['JobPosting', 'Thing'] })),
    );
    expect(result?.title).toBe('Staff Engineer');
  });

  it('finds a JobPosting nested in @graph', () => {
    const result = scrapeJsonLd(
      doc(ldScript({ '@context': 'https://schema.org', '@graph': [JOB_POSTING] })),
    );
    expect(result?.title).toBe('Staff Engineer');
  });

  it('finds a JobPosting in a top-level array', () => {
    const result = scrapeJsonLd(
      doc(ldScript([{ '@type': 'WebSite', name: 'Board' }, JOB_POSTING])),
    );
    expect(result?.company).toBe('Acme Corp');
  });

  it('accepts hiringOrganization given as a bare string', () => {
    const result = scrapeJsonLd(
      doc(ldScript({ ...JOB_POSTING, hiringOrganization: 'Acme Corp' })),
    );
    expect(result?.company).toBe('Acme Corp');
  });

  it('uses the first entry when jobLocation is an array', () => {
    const result = scrapeJsonLd(
      doc(
        ldScript({
          ...JOB_POSTING,
          jobLocation: [
            { '@type': 'Place', address: { addressLocality: 'Berlin' } },
            { '@type': 'Place', address: { addressLocality: 'Paris' } },
          ],
        }),
      ),
    );
    expect(result?.location).toBe('Berlin');
  });

  it('reports Remote for a TELECOMMUTE posting with no jobLocation', () => {
    const { jobLocation, ...rest } = JOB_POSTING;
    const result = scrapeJsonLd(
      doc(ldScript({ ...rest, jobLocationType: 'TELECOMMUTE' })),
    );
    expect(result?.location).toBe('Remote');
  });

  it('returns null when there is no JSON-LD at all', () => {
    expect(scrapeJsonLd(doc('<h1>nothing</h1>'))).toBeNull();
  });

  it('returns null when the only JSON-LD is a different @type', () => {
    expect(
      scrapeJsonLd(doc(ldScript({ '@type': 'Article', headline: 'Not a job' }))),
    ).toBeNull();
  });

  it('skips malformed JSON and still finds a later valid block', () => {
    const html =
      '<script type="application/ld+json">{ not json </script>' + ldScript(JOB_POSTING);
    expect(scrapeJsonLd(doc(html))?.title).toBe('Staff Engineer');
  });

  it('skips a JobPosting with no title', () => {
    const { title, ...untitled } = JOB_POSTING;
    expect(scrapeJsonLd(doc(ldScript(untitled)))).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* Layer 2 — per-site selectors                                        */
/* ------------------------------------------------------------------ */

describe('scrapeSelectors', () => {
  const linkedInHtml = `
    <h1 class="top-card-layout__title">Backend Engineer</h1>
    <a class="topcard__org-name-link">Globex</a>
    <span class="topcard__flavor--bullet">Dublin, Ireland</span>
    <div class="show-more-less-html__markup">We need someone.</div>
  `;

  const indeedHtml = `
    <h1 data-testid="jobsearch-JobInfoHeader-title">Data Analyst</h1>
    <div data-testid="inlineHeader-companyName"><a>Initech</a></div>
    <div data-testid="inlineHeader-companyLocation">Austin, TX</div>
    <div id="jobDescriptionText">Analyse the data.</div>
  `;

  it('reads a LinkedIn page', () => {
    expect(scrapeSelectors(doc(linkedInHtml), 'www.linkedin.com')).toEqual({
      title: 'Backend Engineer',
      company: 'Globex',
      location: 'Dublin, Ireland',
      description: 'We need someone.',
    });
  });

  it('reads an Indeed page', () => {
    expect(scrapeSelectors(doc(indeedHtml), 'www.indeed.com')).toEqual({
      title: 'Data Analyst',
      company: 'Initech',
      location: 'Austin, TX',
      description: 'Analyse the data.',
    });
  });

  it('matches Indeed country domains', () => {
    expect(scrapeSelectors(doc(indeedHtml), 'uk.indeed.com')?.title).toBe(
      'Data Analyst',
    );
  });

  it('returns null for a site with no selector table', () => {
    expect(scrapeSelectors(doc(linkedInHtml), 'jobs.example.com')).toBeNull();
  });

  it('returns null when a known site matches but nothing is found', () => {
    expect(scrapeSelectors(doc('<div>redesigned</div>'), 'www.linkedin.com')).toBeNull();
  });

  it('falls through to a later selector when the first is absent', () => {
    // Only the older `.topcard__title` variant is present.
    const html = '<h1 class="topcard__title">Older Variant</h1>';
    expect(scrapeSelectors(doc(html), 'www.linkedin.com')?.title).toBe('Older Variant');
  });
});

/* ------------------------------------------------------------------ */
/* Layer 3 — title + URL                                               */
/* ------------------------------------------------------------------ */

describe('scrapeFallback', () => {
  it('takes the first segment of a delimited page title', () => {
    const result = scrapeFallback(
      doc('', 'Senior Dev - Hooli | SomeBoard'),
      'https://jobs.example.com/1',
    );
    expect(result.title).toBe('Senior Dev');
  });

  it('uses the hostname as a company hint', () => {
    const result = scrapeFallback(doc('', 'Role'), 'https://www.jobs.example.com/1');
    expect(result.company).toBe('jobs.example.com');
  });

  it('keeps an undelimited title intact', () => {
    const result = scrapeFallback(doc('', 'Just A Title'), 'https://x.example.com/1');
    expect(result.title).toBe('Just A Title');
  });
});

/* ------------------------------------------------------------------ */
/* Layering — the actual contract                                      */
/* ------------------------------------------------------------------ */

describe('scrapeJob layering', () => {
  const url = 'https://www.linkedin.com/jobs/view/123';

  it('prefers JSON-LD over selectors when both are present', () => {
    const html =
      ldScript(JOB_POSTING) +
      '<h1 class="top-card-layout__title">Selector Title</h1>' +
      '<a class="topcard__org-name-link">Selector Co</a>';

    const result = scrapeJob(doc(html, 'Page Title | LinkedIn'), url);
    expect(result.title).toBe('Staff Engineer');
    expect(result.company).toBe('Acme Corp');
    expect(result.source).toBe('json-ld');
  });

  it('falls back to selectors when there is no JSON-LD', () => {
    const html =
      '<h1 class="top-card-layout__title">Backend Engineer</h1>' +
      '<a class="topcard__org-name-link">Globex</a>' +
      '<span class="topcard__flavor--bullet">Dublin, Ireland</span>';

    const result = scrapeJob(doc(html, 'Page Title | LinkedIn'), url);
    expect(result.title).toBe('Backend Engineer');
    expect(result.company).toBe('Globex');
    expect(result.location).toBe('Dublin, Ireland');
    expect(result.source).toBe('selectors');
  });

  it('falls back to title + URL when JSON-LD and selectors both miss', () => {
    const result = scrapeJob(
      doc('<div>a redesign broke everything</div>', 'Cool Job - Hooli | LinkedIn'),
      url,
    );
    expect(result.title).toBe('Cool Job');
    expect(result.url).toBe(url);
    expect(result.source).toBe('fallback');
  });

  it('gap-fills from a lower layer when a higher layer misses a field', () => {
    // JSON-LD has the title/company but no location; the selector layer has it.
    const { jobLocation, ...noLocation } = JOB_POSTING;
    const html =
      ldScript(noLocation) + '<span class="topcard__flavor--bullet">Dublin</span>';

    const result = scrapeJob(doc(html), url);
    expect(result.title).toBe('Staff Engineer'); // from JSON-LD
    expect(result.location).toBe('Dublin'); // gap-filled from selectors
    expect(result.source).toBe('json-ld'); // title decided the source
  });

  it('always carries the URL through', () => {
    const result = scrapeJob(doc(''), url);
    expect(result.url).toBe(url);
  });

  it('never throws on an unparseable URL', () => {
    const result = scrapeJob(doc('', 'Some Job'), 'not-a-url');
    expect(result.title).toBe('Some Job');
    expect(result.source).toBe('fallback');
  });

  it('produces a result on an unknown site with no metadata', () => {
    const result = scrapeJob(
      doc('<div>hi</div>', 'Engineer at Startup'),
      'https://careers.unknown.example/job/9',
    );
    expect(result.title).toBe('Engineer at Startup');
    expect(result.source).toBe('fallback');
  });
});
