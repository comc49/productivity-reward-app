/** Shape the scraper produces and the popup edits. */
export interface ScrapedJob {
  title: string;
  company: string;
  location: string;
  description: string;
  url: string;
  /** Which layer produced the bulk of this result — useful for debugging. */
  source: 'json-ld' | 'selectors' | 'fallback';
}

/** Mirrors CreateJobPostingInput in schema.gql. */
export interface CreateJobPostingInput {
  title: string;
  url: string;
  company?: string;
  location?: string;
  description?: string;
  coinReward?: number;
}

/** Default coin reward for a newly saved posting. */
export const DEFAULT_COIN_REWARD = 50;

/* ------------------------------------------------------------------ */
/* Messages                                                            */
/* ------------------------------------------------------------------ */

/**
 * PINNED CONTRACT — pushed by the web app via chrome.runtime.sendMessage.
 * Do not change without changing the web app in lockstep.
 */
export interface FirebaseIdTokenMessage {
  type: 'FIREBASE_ID_TOKEN';
  token: string;
  /** Epoch milliseconds. */
  expiresAt: number;
}

/** popup -> content script */
export interface ScrapeJobMessage {
  type: 'SCRAPE_JOB';
}

/** popup -> background */
export interface SaveJobMessage {
  type: 'SAVE_JOB';
  job: CreateJobPostingInput;
}

/** popup -> background */
export interface GetAuthStateMessage {
  type: 'GET_AUTH_STATE';
}

export type InternalMessage =
  | ScrapeJobMessage
  | SaveJobMessage
  | GetAuthStateMessage;

export interface SaveJobResult {
  ok: boolean;
  /** Present when ok. */
  id?: string;
  /** Coin reward the saved posting will pay once you mark it Applied. */
  coinReward?: number;
  /** Present when !ok. */
  error?: string;
  /** True when the failure is "user needs to sign in on the web app". */
  needsAuth?: boolean;
  /** True when this posting was already saved — a soft, expected outcome. */
  duplicate?: boolean;
}

export interface AuthState {
  authenticated: boolean;
}
