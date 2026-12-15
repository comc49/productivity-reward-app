import { computed, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Apollo } from 'apollo-angular';
import {
  patchState,
  signalStore,
  withComputed,
  withMethods,
  withState,
} from '@ngrx/signals';
import {
  CreateJobPostingInput,
  JobPosting,
  JobSortKey,
  JobStatus,
  JOB_STATUSES,
  SortDirection,
} from '../models/job-posting.model';
import { WalletStore } from '../../wallet/data-access/wallet.store';
import {
  CREATE_JOB_POSTING,
  DELETE_JOB_POSTING,
  GET_JOB_POSTINGS,
  UPDATE_JOB_STATUS,
} from './jobs.graphql';

/** Emitted only when a status change actually paid out — drives the "+N coins" toast. */
export type CoinAward = {
  jobId: string;
  coins: number;
  /** Distinguishes repeat awards on the same posting so the UI can re-animate. */
  at: number;
};

type JobsState = {
  jobs: JobPosting[];
  isLoading: boolean;
  error: string | null;
  /** `null` = show every posting. */
  statusFilter: JobStatus | null;
  sortKey: JobSortKey;
  sortDirection: SortDirection;
  lastAward: CoinAward | null;
};

const initialState: JobsState = {
  jobs: [],
  isLoading: false,
  error: null,
  statusFilter: null,
  sortKey: 'createdAt',
  sortDirection: 'desc',
  lastAward: null,
};

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** Nullish-safe comparison so blank company/appliedAt values always sort last. */
const compare = (a: unknown, b: unknown): number => {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b));
};

export const JobsStore = signalStore(
  { providedIn: 'root' },
  withState(initialState),
  withComputed(({ jobs, statusFilter }) => ({
    /** Postings after the segmented-control filter, before sorting. */
    filteredJobs: computed(() => {
      const filter = statusFilter();
      return filter ? jobs().filter((j) => j.status === filter) : jobs();
    }),

    /**
     * Counts for every segment, so the control can show badges without
     * re-filtering. Seeded with every status at 0 so the record is total —
     * callers never need a `?? 0` fallback for an absent key.
     */
    countsByStatus: computed(() => {
      const counts = Object.fromEntries(
        JOB_STATUSES.map((status) => [status, 0]),
      ) as Record<JobStatus, number>;
      for (const job of jobs()) counts[job.status]++;
      return counts;
    }),

    /** Stat tile: coins this user has actually banked from job applications. */
    coinsEarned: computed(() =>
      jobs()
        .filter((j) => j.coinsAwarded)
        .reduce((sum, j) => sum + j.coinReward, 0),
    ),

    /** Stat tile: postings whose appliedAt falls inside the trailing 7 days. */
    appliedThisWeek: computed(() => {
      const cutoff = Date.now() - WEEK_MS;
      return jobs().filter((j) => {
        if (!j.appliedAt) return false;
        const applied = Date.parse(j.appliedAt);
        return !Number.isNaN(applied) && applied >= cutoff;
      }).length;
    }),

    /**
     * Stat tile: offers as a percentage of postings actually applied to.
     * `appliedAt` (not status) is the denominator — a posting now sitting in
     * REJECTED was still an application. Postings never applied to are excluded
     * so a pile of SAVED rows can't dilute the rate. Returns null when there is
     * nothing to divide by, which the UI renders as "—" rather than 0%.
     */
    offerRate: computed(() => {
      const appliedTo = jobs().filter((j) => j.appliedAt != null);
      if (appliedTo.length === 0) return null;
      const offers = appliedTo.filter((j) => j.status === 'OFFER').length;
      return Math.round((offers / appliedTo.length) * 100);
    }),
  })),
  // A second withComputed block so `visibleJobs` can build on `filteredJobs` —
  // sibling computeds within one block can't reference each other.
  withComputed(({ filteredJobs, sortKey, sortDirection }) => ({
    /** The rows the table actually renders: filtered, then sorted. */
    visibleJobs: computed(() => {
      const key = sortKey();
      const factor = sortDirection() === 'asc' ? 1 : -1;
      // Copy first — Array.prototype.sort mutates, and `jobs` is store state.
      return [...filteredJobs()].sort(
        (a, b) => compare(a[key], b[key]) * factor,
      );
    }),
  })),
  withMethods(
    (store, apollo = inject(Apollo), walletStore = inject(WalletStore)) => ({
      async loadJobs(): Promise<void> {
        patchState(store, { isLoading: true, error: null });
        try {
          const result = await firstValueFrom(
            apollo.query({
              query: GET_JOB_POSTINGS,
              fetchPolicy: 'network-only',
            }),
          );
          const data = result.data;
          if (!data) return;
          patchState(store, { jobs: data.jobPostings, isLoading: false });
          walletStore.setBalance(data.coinBalance);
        } catch {
          patchState(store, { isLoading: false, error: 'Failed to load jobs' });
        }
      },

      setStatusFilter(statusFilter: JobStatus | null): void {
        patchState(store, { statusFilter });
      },

      /** Re-selecting the active column flips direction, like a typical data grid. */
      sortBy(key: JobSortKey): void {
        patchState(store, (s) => {
          const sortDirection: SortDirection =
            s.sortKey === key && s.sortDirection === 'asc' ? 'desc' : 'asc';
          return { sortKey: key, sortDirection };
        });
      },

      dismissAward(): void {
        patchState(store, { lastAward: null });
      },

      /**
       * Moves a posting to a new status.
       *
       * Coins are awarded server-side exactly once per posting, the first time it
       * reaches APPLIED. We therefore credit the wallet only when `coinsAwarded`
       * flips false -> true across this call — never on a re-apply after a
       * rejection, where the server returns coinsAwarded: true unchanged and pays
       * nothing. Trusting the response's flag alone would double-count.
       */
      async updateStatus(id: string, status: JobStatus): Promise<void> {
        const previous = store.jobs().find((j) => j.id === id);
        if (!previous || previous.status === status) return;

        const wasAwarded = previous.coinsAwarded;

        // Optimistically move the row so the segmented control reacts instantly.
        patchState(store, (s) => ({
          jobs: s.jobs.map((j) => (j.id === id ? { ...j, status } : j)),
          error: null,
        }));

        try {
          const result = await firstValueFrom(
            apollo.mutate({
              mutation: UPDATE_JOB_STATUS,
              variables: { id, status },
            }),
          );

          if (!result.data) return;
          const updated = result.data.updateJobStatus;

          // Reconcile with the server's authoritative row (coinsAwarded, appliedAt).
          patchState(store, (s) => ({
            jobs: s.jobs.map((j) => (j.id === id ? { ...j, ...updated } : j)),
          }));

          const justAwarded = !wasAwarded && updated.coinsAwarded;
          if (justAwarded) {
            walletStore.addCoins(updated.coinReward);
            patchState(store, {
              lastAward: {
                jobId: id,
                coins: updated.coinReward,
                at: Date.now(),
              },
            });
          }
        } catch {
          // Roll back to the pre-mutation status on failure.
          patchState(store, (s) => ({
            jobs: s.jobs.map((j) =>
              j.id === id ? { ...j, status: previous.status } : j,
            ),
            error: 'Failed to update job status',
          }));
        }
      },

      async createJob(input: CreateJobPostingInput): Promise<void> {
        try {
          const result = await firstValueFrom(
            apollo.mutate({
              mutation: CREATE_JOB_POSTING,
              variables: { input },
            }),
          );
          if (!result.data) return;
          // Bound to a local so the null-narrowing survives into the callback —
          // avoids a non-null assertion.
          const created = result.data.createJobPosting;
          patchState(store, (s) => ({ jobs: [created, ...s.jobs] }));
        } catch {
          patchState(store, { error: 'Failed to create job posting' });
        }
      },

      async deleteJob(id: string): Promise<void> {
        const snapshot = store.jobs();
        patchState(store, (s) => ({ jobs: s.jobs.filter((j) => j.id !== id) }));
        try {
          await firstValueFrom(
            apollo.mutate({ mutation: DELETE_JOB_POSTING, variables: { id } }),
          );
        } catch {
          patchState(store, {
            jobs: snapshot,
            error: 'Failed to delete job posting',
          });
        }
      },
    }),
  ),
);
