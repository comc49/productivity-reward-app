import { TRACKER_URL, WEB_APP_URL } from '../../src/lib/config';
import { sanitizeJobInput } from '../../src/lib/sanitize';
import { DEFAULT_COIN_REWARD } from '../../src/lib/types';
import type {
  AuthState,
  CreateJobPostingInput,
  SaveJobResult,
  ScrapedJob,
} from '../../src/lib/types';

/** Built content-script path — see wxt build output (.output/**). */
const CONTENT_SCRIPT = 'content-scripts/content.js';

const el = <T extends HTMLElement>(id: string): T =>
  document.getElementById(id) as T;

const authPrompt = el('auth-prompt');
const formPanel = el('form-panel');
const savedPanel = el('saved-panel');
const loading = el('loading');
const sourceNote = el('source-note');
const form = el<HTMLFormElement>('job-form');
const saveButton = el<HTMLButtonElement>('save');
const formToast = el('form-toast');
const savedToast = el('saved-toast');
const savedDetail = el('saved-detail');

const titleInput = el<HTMLInputElement>('title');
const companyInput = el<HTMLInputElement>('company');
const locationInput = el<HTMLInputElement>('location');
const coinRewardInput = el<HTMLInputElement>('coinReward');

/** The active tab's URL — the source of truth for the posting URL. */
let pageUrl = '';

/**
 * Scraped description. Sent on save but not editable in the popup — it is far
 * too long for a 320px surface.
 */
let scrapedDescription = '';

function show(panel: HTMLElement): void {
  for (const p of [authPrompt, formPanel, savedPanel, loading]) {
    p.hidden = p !== panel;
  }
}

function setNote(message: string): void {
  sourceNote.textContent = message;
}

/**
 * Show an error on the form.
 *
 * Deliberately not auto-dismissed: the popup is a 320px surface the user is
 * actively looking at, and a save failure is something they need to act on.
 * A timed toast that vanishes would just lose the message.
 */
function showFormError(message: string): void {
  formToast.textContent = message;
  formToast.hidden = false;
}

function clearFormError(): void {
  formToast.textContent = '';
  formToast.hidden = true;
}

/** Terminal state after a save: newly saved, or already tracked. */
function showSaved(kind: 'success' | 'duplicate', detail: string): void {
  savedToast.className =
    kind === 'success' ? 'toast toast-success' : 'toast toast-info';
  savedToast.textContent = kind === 'success' ? 'Saved' : 'Already saved';
  savedDetail.textContent = detail;
  show(savedPanel);
}

function openTracker(): void {
  void chrome.tabs.create({ url: TRACKER_URL });
  window.close();
}

/* ------------------------------------------------------------------ */
/* Scraping the active tab                                             */
/* ------------------------------------------------------------------ */

async function getActiveTab(): Promise<chrome.tabs.Tab | null> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab ?? null;
}

/**
 * Inject the scraper into the active tab and ask it for the posting.
 *
 * Injection is what activates `activeTab`, so this is only ever possible for
 * the tab the user explicitly opened the popup on. Returns null on restricted
 * pages (chrome://, the Web Store, PDF viewer), where injection is refused.
 */
async function scrapeActiveTab(tabId: number): Promise<ScrapedJob | null> {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: [CONTENT_SCRIPT],
    });
    return await chrome.tabs.sendMessage(tabId, { type: 'SCRAPE_JOB' });
  } catch (error) {
    console.warn('[job-tracker] could not scrape tab', error);
    return null;
  }
}

function prefill(job: ScrapedJob | null): void {
  titleInput.value = job?.title ?? '';
  companyInput.value = job?.company ?? '';
  locationInput.value = job?.location ?? '';
  coinRewardInput.value = String(DEFAULT_COIN_REWARD);
  scrapedDescription = job?.description ?? '';

  if (!job) {
    setNote('Could not read this page — fill the fields in manually.');
  } else if (job.source === 'fallback') {
    setNote('Guessed from the page title — check the fields before saving.');
  } else {
    setNote(`Prefilled from ${job.source === 'json-ld' ? 'page metadata' : 'the page'}.`);
  }
}

/* ------------------------------------------------------------------ */
/* Saving                                                              */
/* ------------------------------------------------------------------ */

form.addEventListener('submit', (event) => {
  event.preventDefault();
  void save();
});

async function save(): Promise<void> {
  const candidate = {
    title: titleInput.value,
    company: companyInput.value,
    location: locationInput.value,
    description: scrapedDescription,
    url: pageUrl,
    coinReward: coinRewardInput.value,
  };

  // Validate here for immediate feedback; the background re-validates before
  // it hits the network, since the popup is not a trust boundary.
  const sanitized = sanitizeJobInput(candidate);
  if (!sanitized.ok) {
    showFormError(sanitized.error);
    return;
  }

  clearFormError();
  saveButton.disabled = true;
  saveButton.textContent = 'Saving…';

  let result: SaveJobResult;
  try {
    result = await chrome.runtime.sendMessage({
      type: 'SAVE_JOB',
      job: sanitized.input satisfies CreateJobPostingInput,
    });
  } catch {
    // The service worker can be torn down mid-message; surface it rather than
    // leaving the button stuck on "Saving…".
    result = { ok: false, error: 'The extension background stopped responding.' };
  }

  if (result?.ok) {
    const coins = result.coinReward ?? 0;
    showSaved(
      'success',
      coins > 0
        ? `You'll earn ${coins} coins when you mark it Applied.`
        : 'Added to your tracker.',
    );
    return;
  }

  saveButton.disabled = false;
  saveButton.textContent = 'Save';

  if (result?.needsAuth) {
    show(authPrompt);
    return;
  }

  // Already tracked — the end state the user wanted, so show it as a resolved
  // outcome with a way through to the tracker, not as a failure on the form.
  if (result?.duplicate) {
    showSaved('duplicate', 'This job is already in your tracker.');
    return;
  }

  showFormError(result?.error ?? 'Could not save.');
}

/* ------------------------------------------------------------------ */
/* Auth prompt                                                         */
/* ------------------------------------------------------------------ */

el('open-web-app').addEventListener('click', () => {
  void chrome.tabs.create({ url: WEB_APP_URL });
  window.close();
});

/* ------------------------------------------------------------------ */
/* Tracker links                                                       */
/* ------------------------------------------------------------------ */

el('open-tracker').addEventListener('click', openTracker);
el('open-tracker-link').addEventListener('click', openTracker);
el('done').addEventListener('click', () => window.close());

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */

async function init(): Promise<void> {
  const auth: AuthState = await chrome.runtime.sendMessage({
    type: 'GET_AUTH_STATE',
  });

  // No token (or an expired one): send the user to sign in rather than
  // letting them fill in a form that cannot possibly save.
  if (!auth?.authenticated) {
    show(authPrompt);
    return;
  }

  const tab = await getActiveTab();
  pageUrl = tab?.url ?? '';

  const job = tab?.id != null ? await scrapeActiveTab(tab.id) : null;
  prefill(job);
  show(formPanel);
  titleInput.focus();
}

void init().catch((error) => {
  console.error('[job-tracker] popup failed to start', error);
  show(formPanel);
  setNote('Something went wrong reading this page.');
});
