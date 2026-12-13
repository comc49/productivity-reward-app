import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { Apollo } from 'apollo-angular';
import { WalletStore } from '../../wallet/data-access/wallet.store';
import { TaskSession } from '../models/task-session.model';
import { DailyTasksStore } from './daily-tasks.store';
import { TasksStore } from './tasks.store';
import { CANCEL_TASK, CLAIM_TASK, START_TASK } from './task-session.graphql';
import {
  CLAIM_RETRY_MS,
  TaskSessionStore,
  formatRemaining,
} from './task-session.store';

const NOW = new Date('2026-12-13T10:00:00.000Z').getTime();
const MIN = 60_000;

const sessionFor = (
  overrides: Partial<TaskSession> = {},
  minutes = 10,
  startedAt = NOW,
): TaskSession => ({
  id: 's1',
  kind: 'TASK',
  taskId: 't1',
  title: 'Write tests',
  coins: minutes,
  startedAt: new Date(startedAt).toISOString(),
  endsAt: new Date(startedAt + minutes * MIN).toISOString(),
  ...overrides,
});

const claimResult = {
  data: {
    claimTask: {
      kind: 'TASK',
      taskId: 't1',
      coinsAwarded: 10,
      coinBalance: 60,
      completedDate: null,
    },
  },
};

describe('TaskSessionStore', () => {
  let store: InstanceType<typeof TaskSessionStore>;
  let apollo: {
    query: ReturnType<typeof vi.fn>;
    mutate: ReturnType<typeof vi.fn>;
  };
  let walletStore: { setBalance: ReturnType<typeof vi.fn> };
  let tasksStore: { markCompleted: ReturnType<typeof vi.fn> };
  let dailyTasksStore: { markCompleted: ReturnType<typeof vi.fn> };

  const claimCalls = () =>
    apollo.mutate.mock.calls.filter(([opts]) => opts.mutation === CLAIM_TASK);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    apollo = {
      query: vi.fn().mockReturnValue(of({ data: { activeTaskSession: null } })),
      mutate: vi.fn(),
    };
    walletStore = { setBalance: vi.fn() };
    tasksStore = { markCompleted: vi.fn() };
    dailyTasksStore = { markCompleted: vi.fn() };

    TestBed.configureTestingModule({
      providers: [
        TaskSessionStore,
        { provide: Apollo, useValue: apollo },
        { provide: WalletStore, useValue: walletStore },
        { provide: TasksStore, useValue: tasksStore },
        { provide: DailyTasksStore, useValue: dailyTasksStore },
      ],
    });
    store = TestBed.inject(TaskSessionStore);
  });

  afterEach(() => {
    store.stopTicking();
    vi.useRealTimers();
  });

  it('formats the countdown', () => {
    expect(formatRemaining(10 * MIN)).toBe('10:00');
    expect(formatRemaining(61_500)).toBe('01:02');
    expect(formatRemaining(90 * MIN)).toBe('1:30:00');
    expect(formatRemaining(-5)).toBe('00:00');
  });

  describe('start', () => {
    it('starts the task on the server and counts down from its endsAt', async () => {
      apollo.mutate.mockReturnValue(of({ data: { startTask: sessionFor() } }));

      await store.start('TASK', 't1');

      expect(apollo.mutate).toHaveBeenCalledWith({
        mutation: START_TASK,
        variables: { kind: 'TASK', taskId: 't1' },
      });
      expect(store.isRunning()).toBe(true);
      expect(store.remainingLabel()).toBe('10:00');

      await vi.advanceTimersByTimeAsync(3 * MIN + 15_000);
      expect(store.remainingLabel()).toBe('06:45');
      expect(store.progress()).toBeCloseTo(0.325);
    });

    it('only lets one task run at a time', async () => {
      apollo.mutate.mockReturnValue(of({ data: { startTask: sessionFor() } }));
      await store.start('TASK', 't1');
      apollo.mutate.mockClear();

      await store.start('DAILY_TASK', 'd1');

      expect(apollo.mutate).not.toHaveBeenCalled();
      expect(store.session()?.taskId).toBe('t1');
    });

    it('shows the server error when the server refuses to start', async () => {
      apollo.mutate.mockReturnValue(
        throwError(() => new Error('You already have a task running.')),
      );
      await store.start('TASK', 't2');
      expect(store.session()).toBeNull();
      expect(store.error()).toBe('You already have a task running.');
    });
  });

  describe('after a reload', () => {
    it('restores the countdown from the server', async () => {
      apollo.query.mockReturnValue(
        of({ data: { activeTaskSession: sessionFor({}, 10, NOW - 4 * MIN) } }),
      );
      await store.loadActive();
      expect(store.isRunning()).toBe(true);
      expect(store.remainingLabel()).toBe('06:00');
    });

    it('claims straight away if the time ran out while the app was closed', async () => {
      apollo.query.mockReturnValue(
        of({ data: { activeTaskSession: sessionFor({}, 10, NOW - 30 * MIN) } }),
      );
      apollo.mutate.mockReturnValue(of(claimResult));

      await store.loadActive();
      await vi.advanceTimersByTimeAsync(0);

      expect(claimCalls()).toHaveLength(1);
      expect(walletStore.setBalance).toHaveBeenCalledWith(60);
      expect(store.session()).toBeNull();
    });
  });

  describe('when the time is up', () => {
    beforeEach(async () => {
      apollo.mutate.mockReturnValue(of({ data: { startTask: sessionFor() } }));
      await store.start('TASK', 't1');
    });

    it('does not claim before the time is up', async () => {
      await vi.advanceTimersByTimeAsync(10 * MIN - 1_000);
      expect(claimCalls()).toHaveLength(0);
      expect(store.isRunning()).toBe(true);
    });

    it('claims the coins automatically, exactly once', async () => {
      apollo.mutate.mockReturnValue(of(claimResult));

      await vi.advanceTimersByTimeAsync(10 * MIN + 5_000);

      expect(claimCalls()).toHaveLength(1);
      expect(walletStore.setBalance).toHaveBeenCalledWith(60);
      expect(tasksStore.markCompleted).toHaveBeenCalledWith('t1');
      expect(store.session()).toBeNull();
      expect(store.isRunning()).toBe(false);
    });

    it('backs off and retries when the server says it is too early', async () => {
      apollo.mutate.mockReturnValue(
        throwError(() => new Error('Keep going: 1 minute left on this task')),
      );

      await vi.advanceTimersByTimeAsync(10 * MIN);
      expect(claimCalls()).toHaveLength(1);
      expect(store.session()).not.toBeNull();

      await vi.advanceTimersByTimeAsync(CLAIM_RETRY_MS - 1_000);
      expect(claimCalls()).toHaveLength(1);

      apollo.mutate.mockReturnValue(of(claimResult));
      await vi.advanceTimersByTimeAsync(1_000);
      expect(claimCalls()).toHaveLength(2);
      expect(store.session()).toBeNull();
    });
  });

  it('marks a daily task done for the date the server reports', async () => {
    apollo.mutate.mockReturnValue(
      of({
        data: {
          startTask: sessionFor({ kind: 'DAILY_TASK', taskId: 'd1' }, 1),
        },
      }),
    );
    await store.start('DAILY_TASK', 'd1');
    apollo.mutate.mockReturnValue(
      of({
        data: {
          claimTask: {
            kind: 'DAILY_TASK',
            taskId: 'd1',
            coinsAwarded: 1,
            coinBalance: 1,
            completedDate: '2026-12-13',
          },
        },
      }),
    );

    await vi.advanceTimersByTimeAsync(MIN);

    expect(dailyTasksStore.markCompleted).toHaveBeenCalledWith(
      'd1',
      '2026-12-13',
    );
    expect(tasksStore.markCompleted).not.toHaveBeenCalled();
  });

  it('cancelling stops the timer and pays nothing', async () => {
    apollo.mutate.mockReturnValue(of({ data: { startTask: sessionFor() } }));
    await store.start('TASK', 't1');
    apollo.mutate.mockReturnValue(of({ data: { cancelTask: { id: 's1' } } }));

    await store.cancel();
    await vi.advanceTimersByTimeAsync(20 * MIN);

    expect(apollo.mutate).toHaveBeenLastCalledWith({ mutation: CANCEL_TASK });
    expect(store.session()).toBeNull();
    expect(claimCalls()).toHaveLength(0);
    expect(walletStore.setBalance).not.toHaveBeenCalled();
  });
});
