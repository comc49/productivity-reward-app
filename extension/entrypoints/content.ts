import { scrapeJob } from '../src/lib/scraper';
import type { InternalMessage, ScrapedJob } from '../src/lib/types';

/**
 * Job scraper content script.
 *
 * `registration: 'runtime'` — this script is NOT declared in the manifest and
 * does not run automatically anywhere. The popup injects it into the active
 * tab via chrome.scripting.executeScript when the user opens the popup, which
 * is what lets us ship with `activeTab` instead of host permissions for every
 * job board on the internet.
 */
export default defineContentScript({
  registration: 'runtime',
  matches: [],
  main() {
    // executeScript re-runs this file every time the popup opens, which would
    // stack duplicate listeners in the same page context (and duplicate
    // sendResponse calls). Register exactly once per page.
    const GUARD = '__jobTrackerScraperInjected';
    const scope = window as unknown as Record<string, boolean>;
    if (scope[GUARD]) return;
    scope[GUARD] = true;

    chrome.runtime.onMessage.addListener(
      (msg: InternalMessage, _sender, sendResponse) => {
        if (msg?.type !== 'SCRAPE_JOB') return false;

        let job: ScrapedJob;
        try {
          job = scrapeJob(document, window.location.href);
        } catch (error) {
          // The scraper is defensive throughout, but a page can still surprise
          // it. Never leave the popup hanging on a dead channel.
          console.error('[job-tracker] scrape failed', error);
          job = {
            title: '',
            company: '',
            location: '',
            description: '',
            url: window.location.href,
            source: 'fallback',
          };
        }

        sendResponse(job);
        return false;
      },
    );
  },
});
