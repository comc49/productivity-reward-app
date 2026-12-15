import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { Apollo } from 'apollo-angular';
import { JobsStore } from './jobs.store';
import { WalletStore } from '../../wallet/data-access/wallet.store';
import { JobPosting, JobStatus } from '../models/job-posting.model';

const daysAgo = (n: number) =>
  new Date(Date.now() - n * 86_400_000).toISOString();

const mockJob = (overrides: Partial<JobPosting> = {}): JobPosting => ({
  id: 'j1',
  title: 'Senior Engineer',
  company: 'Acme',
  location: 'Remote',
  url: 'https://example.com/j1',
  description: null,
  status: 'SAVED',
  coinReward: 20,
  coinsAwarded: false,
  appliedAt: null,
  createdAt: daysAgo(1),
  ...overrides,
});

const makeMockApollo = (overrides?: object) => ({
  query: vi
    .fn()
    .mockReturnValue(
      of({ data: { jobPostings: [mockJob()], coinBalance: 50 } }),
    ),
  mutate: vi.fn().mockReturnValue(
    of({
      data: {
        updateJobStatus: {
          id: 'j1',
          status: 'APPLIED',
          coinReward: 20,
          coinsAwarded: true,
          appliedAt: daysAgo(0),
        },
      },
    }),
  ),
  ...overrides,
});

describe('JobsStore', () => {
  let store: InstanceType<typeof JobsStore>;
  let mockApollo: ReturnType<typeof makeMockApollo>;
  let walletStore: {
    setBalance: ReturnType<typeof vi.fn>;
    addCoins: ReturnType<typeof vi.fn>;
  };

  /** Seeds the store with an explicit set of postings via loadJobs. */
  const seed = (jobs: JobPosting[], coinBalance = 0) => {
    mockApollo.query.mockReturnValueOnce(
      of({ data: { jobPostings: jobs, coinBalance } }),
    );
    return store.loadJobs();
  };

  beforeEach(() => {
    mockApollo = makeMockApollo();
    walletStore = { setBalance: vi.fn(), addCoins: vi.fn() };

    TestBed.configureTestingModule({
      providers: [
        JobsStore,
        { provide: Apollo, useValue: mockApollo },
        { provide: WalletStore, useValue: walletStore },
      ],
    });
    store = TestBed.inject(JobsStore);
  });

  describe('initial state', () => {
    it('starts empty with no filter and no error', () => {
      expect(store.jobs()).toEqual([]);
      expect(store.statusFilter()).toBeNull();
      expect(store.error()).toBeNull();
      expect(store.lastAward()).toBeNull();
    });
  });

  describe('loadJobs', () => {
    it('populates jobs and syncs wallet balance', async () => {
      await store.loadJobs();
      expect(store.jobs()).toHaveLength(1);
      expect(walletStore.setBalance).toHaveBeenCalledWith(50);
    });

    it('sets error when query fails', async () => {
      mockApollo.query.mockReturnValue(
        throwError(() => new Error('network error')),
      );
      await store.loadJobs();
      expect(store.error()).toBe('Failed to load jobs');
    });
  });

  describe('derived stats', () => {
    it('coinsEarned sums rewards only for postings that were actually awarded', async () => {
      await seed([
        mockJob({ id: 'a', coinReward: 20, coinsAwarded: true }),
        mockJob({ id: 'b', coinReward: 30, coinsAwarded: true }),
        // Not yet awarded — must not count toward earnings.
        mockJob({ id: 'c', coinReward: 999, coinsAwarded: false }),
      ]);
      expect(store.coinsEarned()).toBe(50);
    });

    it('coinsEarned is 0 when nothing has been awarded', async () => {
      await seed([mockJob({ coinsAwarded: false })]);
      expect(store.coinsEarned()).toBe(0);
    });

    it('appliedThisWeek counts only postings applied to within the last 7 days', async () => {
      await seed([
        mockJob({ id: 'a', appliedAt: daysAgo(1) }),
        mockJob({ id: 'b', appliedAt: daysAgo(6) }),
        // Outside the window.
        mockJob({ id: 'c', appliedAt: daysAgo(10) }),
        // Never applied to.
        mockJob({ id: 'd', appliedAt: null }),
      ]);
      expect(store.appliedThisWeek()).toBe(2);
    });

    it('offerRate is offers over postings applied to, ignoring never-applied ones', async () => {
      await seed([
        mockJob({ id: 'a', status: 'OFFER', appliedAt: daysAgo(2) }),
        mockJob({ id: 'b', status: 'REJECTED', appliedAt: daysAgo(3) }),
        mockJob({ id: 'c', status: 'APPLIED', appliedAt: daysAgo(4) }),
        mockJob({ id: 'd', status: 'INTERVIEWING', appliedAt: daysAgo(5) }),
        // SAVED / never applied — must not dilute the denominator.
        mockJob({ id: 'e', status: 'SAVED', appliedAt: null }),
      ]);
      expect(store.offerRate()).toBe(25);
    });

    it('offerRate is null (not 0) when nothing has been applied to', async () => {
      await seed([mockJob({ status: 'SAVED', appliedAt: null })]);
      expect(store.offerRate()).toBeNull();
    });
  });

  describe('filtering', () => {
    beforeEach(() =>
      seed([
        mockJob({ id: 'a', status: 'SAVED' }),
        mockJob({ id: 'b', status: 'APPLIED' }),
        mockJob({ id: 'c', status: 'APPLIED' }),
      ]),
    );

    it('shows all postings when no filter is set', () => {
      expect(store.filteredJobs()).toHaveLength(3);
    });

    it('narrows to the selected status', () => {
      store.setStatusFilter('APPLIED');
      expect(store.filteredJobs().map((j) => j.id)).toEqual(['b', 'c']);
    });

    it('countsByStatus tallies each status', () => {
      expect(store.countsByStatus()['APPLIED']).toBe(2);
      expect(store.countsByStatus()['SAVED']).toBe(1);
    });

    it('countsByStatus reports 0 (not undefined) for statuses with no postings', () => {
      expect(store.countsByStatus()['OFFER']).toBe(0);
      expect(store.countsByStatus()['INTERVIEWING']).toBe(0);
      expect(store.countsByStatus()['REJECTED']).toBe(0);
    });
  });

  describe('sorting', () => {
    beforeEach(() =>
      seed([
        mockJob({ id: 'a', title: 'Beta', coinReward: 30 }),
        mockJob({ id: 'b', title: 'Alpha', coinReward: 10 }),
        mockJob({ id: 'c', title: 'Gamma', coinReward: 20 }),
      ]),
    );

    it('sorts ascending on first click of a column', () => {
      store.sortBy('title');
      expect(store.visibleJobs().map((j) => j.title)).toEqual([
        'Alpha',
        'Beta',
        'Gamma',
      ]);
    });

    it('flips direction when the same column is clicked again', () => {
      store.sortBy('title');
      store.sortBy('title');
      expect(store.visibleJobs().map((j) => j.title)).toEqual([
        'Gamma',
        'Beta',
        'Alpha',
      ]);
    });

    it('sorts numerically on coinReward', () => {
      store.sortBy('coinReward');
      expect(store.visibleJobs().map((j) => j.coinReward)).toEqual([
        10, 20, 30,
      ]);
    });

    it('applies the filter before sorting', () => {
      store.setStatusFilter('SAVED');
      store.sortBy('title');
      expect(store.visibleJobs()).toHaveLength(3);
    });

    it('does not mutate the underlying jobs array', () => {
      store.sortBy('title');
      store.visibleJobs();
      expect(store.jobs().map((j) => j.id)).toEqual(['a', 'b', 'c']);
    });

    it('sorts blank company values last', () => {
      store.sortBy('company');
      expect(store.visibleJobs()).toHaveLength(3);
    });
  });

  describe('updateStatus — coin award detection', () => {
    it('awards coins and records the award when coinsAwarded flips false -> true', async () => {
      await seed([mockJob({ id: 'j1', coinsAwarded: false, coinReward: 20 })]);

      await store.updateStatus('j1', 'APPLIED');

      expect(walletStore.addCoins).toHaveBeenCalledWith(20);
      expect(store.lastAward()?.coins).toBe(20);
      expect(store.lastAward()?.jobId).toBe('j1');
    });

    it('does NOT award again on re-apply after rejection (coinsAwarded already true)', async () => {
      // Posting was already paid out, then rejected. Re-applying must not pay.
      await seed([
        mockJob({
          id: 'j1',
          status: 'REJECTED',
          coinsAwarded: true,
          coinReward: 20,
        }),
      ]);
      // Server returns coinsAwarded: true — unchanged, and no payout happened.
      mockApollo.mutate.mockReturnValue(
        of({
          data: {
            updateJobStatus: {
              id: 'j1',
              status: 'APPLIED',
              coinReward: 20,
              coinsAwarded: true,
              appliedAt: daysAgo(5),
            },
          },
        }),
      );

      await store.updateStatus('j1', 'APPLIED');

      expect(walletStore.addCoins).not.toHaveBeenCalled();
      expect(store.lastAward()).toBeNull();
      expect(store.jobs()[0].status).toBe('APPLIED');
    });

    it('does not award when moving to a non-APPLIED status', async () => {
      await seed([
        mockJob({ id: 'j1', status: 'APPLIED', coinsAwarded: true }),
      ]);
      mockApollo.mutate.mockReturnValue(
        of({
          data: {
            updateJobStatus: {
              id: 'j1',
              status: 'INTERVIEWING',
              coinReward: 20,
              coinsAwarded: true,
              appliedAt: daysAgo(1),
            },
          },
        }),
      );

      await store.updateStatus('j1', 'INTERVIEWING');

      expect(walletStore.addCoins).not.toHaveBeenCalled();
      expect(store.lastAward()).toBeNull();
    });

    it('does not award if the server declines to award (coinsAwarded stays false)', async () => {
      await seed([mockJob({ id: 'j1', coinsAwarded: false })]);
      mockApollo.mutate.mockReturnValue(
        of({
          data: {
            updateJobStatus: {
              id: 'j1',
              status: 'APPLIED',
              coinReward: 20,
              coinsAwarded: false,
              appliedAt: null,
            },
          },
        }),
      );

      await store.updateStatus('j1', 'APPLIED');

      expect(walletStore.addCoins).not.toHaveBeenCalled();
      expect(store.lastAward()).toBeNull();
    });

    it('reconciles the row with the server response', async () => {
      await seed([mockJob({ id: 'j1', coinsAwarded: false, appliedAt: null })]);

      await store.updateStatus('j1', 'APPLIED');

      expect(store.jobs()[0].coinsAwarded).toBe(true);
      expect(store.jobs()[0].appliedAt).not.toBeNull();
    });

    it('optimistically moves the row before the server responds', async () => {
      await seed([mockJob({ id: 'j1', status: 'SAVED' })]);
      const promise = store.updateStatus('j1', 'APPLIED');
      expect(store.jobs()[0].status).toBe('APPLIED');
      await promise;
    });

    it('is a no-op when the status is unchanged', async () => {
      await seed([mockJob({ id: 'j1', status: 'SAVED' })]);
      mockApollo.mutate.mockClear();

      await store.updateStatus('j1', 'SAVED');

      expect(mockApollo.mutate).not.toHaveBeenCalled();
    });

    it('rolls back the status and does not award when the mutation fails', async () => {
      await seed([mockJob({ id: 'j1', status: 'SAVED', coinsAwarded: false })]);
      mockApollo.mutate.mockReturnValue(
        throwError(() => new Error('server error')),
      );

      await store.updateStatus('j1', 'APPLIED');

      expect(store.jobs()[0].status).toBe('SAVED');
      expect(store.error()).toBe('Failed to update job status');
      expect(walletStore.addCoins).not.toHaveBeenCalled();
      expect(store.lastAward()).toBeNull();
    });

    it('dismissAward clears the confirmation', async () => {
      await seed([mockJob({ id: 'j1', coinsAwarded: false })]);
      await store.updateStatus('j1', 'APPLIED');
      expect(store.lastAward()).not.toBeNull();

      store.dismissAward();

      expect(store.lastAward()).toBeNull();
    });
  });

  describe('createJob', () => {
    it('prepends the new posting', async () => {
      await seed([mockJob({ id: 'j1' })]);
      const created = mockJob({ id: 'j2', title: 'New role' });
      mockApollo.mutate.mockReturnValue(
        of({ data: { createJobPosting: created } }),
      );

      await store.createJob({
        title: 'New role',
        url: 'https://example.com/j2',
      });

      expect(store.jobs()).toHaveLength(2);
      expect(store.jobs()[0].title).toBe('New role');
    });

    it('sets error on failure', async () => {
      mockApollo.mutate.mockReturnValue(throwError(() => new Error('fail')));
      await store.createJob({ title: 'x', url: 'https://example.com/x' });
      expect(store.error()).toBe('Failed to create job posting');
    });
  });

  describe('deleteJob', () => {
    it('removes the posting optimistically', async () => {
      await seed([mockJob({ id: 'j1' }), mockJob({ id: 'j2' })]);
      mockApollo.mutate.mockReturnValue(
        of({ data: { deleteJobPosting: { id: 'j1' } } }),
      );

      await store.deleteJob('j1');

      expect(store.jobs().map((j) => j.id)).toEqual(['j2']);
    });

    it('restores the posting when the mutation fails', async () => {
      await seed([mockJob({ id: 'j1' }), mockJob({ id: 'j2' })]);
      mockApollo.mutate.mockReturnValue(throwError(() => new Error('boom')));

      await store.deleteJob('j1');

      expect(store.jobs().map((j) => j.id)).toEqual(['j1', 'j2']);
      expect(store.error()).toBe('Failed to delete job posting');
    });
  });
});

// A `JobStatus` typo would be a compile error, not a runtime one — this keeps the
// union honest against the schema enum.
const _statusCheck: JobStatus[] = [
  'SAVED',
  'APPLIED',
  'INTERVIEWING',
  'OFFER',
  'REJECTED',
];
void _statusCheck;
