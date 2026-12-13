export type JobStatus =
  | 'SAVED'
  | 'APPLIED'
  | 'INTERVIEWING'
  | 'OFFER'
  | 'REJECTED';

/** Display order for the status filter — mirrors the natural pipeline progression. */
export const JOB_STATUSES: readonly JobStatus[] = [
  'SAVED',
  'APPLIED',
  'INTERVIEWING',
  'OFFER',
  'REJECTED',
] as const;

export const JOB_STATUS_LABELS: Record<JobStatus, string> = {
  SAVED: 'Saved',
  APPLIED: 'Applied',
  INTERVIEWING: 'Interviewing',
  OFFER: 'Offer',
  REJECTED: 'Rejected',
};

export interface JobPosting {
  id: string;
  title: string;
  company?: string | null;
  location?: string | null;
  url: string;
  description?: string | null;
  status: JobStatus;
  coinReward: number;
  /**
   * True once this posting has ever paid out coins. The server awards once per
   * posting forever, so a re-apply after a rejection will NOT pay again.
   */
  coinsAwarded: boolean;
  appliedAt?: string | null;
  createdAt: string;
}

export interface CreateJobPostingInput {
  title: string;
  company?: string;
  location?: string;
  url: string;
  description?: string;
  coinReward?: number;
}

/** Columns the jobs table can be sorted by. */
export type JobSortKey =
  | 'title'
  | 'company'
  | 'status'
  | 'coinReward'
  | 'createdAt';

export type SortDirection = 'asc' | 'desc';
