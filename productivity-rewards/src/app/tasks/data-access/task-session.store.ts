import { computed, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Apollo } from 'apollo-angular';
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withState,
} from '@ngrx/signals';
import { WalletStore } from '../../wallet/data-access/wallet.store';
import { TaskKind, TaskSession } from '../models/task-session.model';
import { TasksStore } from './tasks.store';
import { DailyTasksStore } from './daily-tasks.store';
import {
  CANCEL_TASK,
  CLAIM_TASK,
  GET_ACTIVE_TASK_SESSION,
  START_TASK,
} from './task-session.graphql';

/** How long to wait before re-trying a claim the server turned down. */
export const CLAIM_RETRY_MS = 5_000;
const TICK_MS = 1_000;

type TaskSessionState = {
  session: TaskSession | null;
  /** Wall clock in ms, refreshed every second while a task is running. */
  now: number;
  isBusy: boolean;
  error: string | null;
  claimRetryAt: number;
};

const initialState: TaskSessionState = {
  session: null,
  now: Date.now(),
  isBusy: false,
  error: null,
  claimRetryAt: 0,
};

const messageOf = (err: unknown, fallback: string): string =>
  err instanceof Error && err.message ? err.message : fallback;

export const formatRemaining = (ms: number): string => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
};

/**
 * The running task and its countdown. The countdown is derived from the
 * server's `endsAt`, so it survives reloads; the server re-checks the time
 * when the coins are claimed, so the client clock can't be used to cheat.
 * When the time is up the coins are claimed automatically.
 */
export const TaskSessionStore = signalStore(
  { providedIn: 'root' },
  withState(initialState),
  withComputed(({ session, now }) => {
    const remainingMs = computed(() => {
      const s = session();
      return s ? Math.max(0, Date.parse(s.endsAt) - now()) : 0;
    });
    return {
      remainingMs,
      remainingLabel: computed(() => formatRemaining(remainingMs())),
      /** A task is running and its time isn't up yet: rewards are locked. */
      isRunning: computed(() => session() !== null && remainingMs() > 0),
      hasSession: computed(() => session() !== null),
      progress: computed(() => {
        const s = session();
        if (!s) return 0;
        const total = Date.parse(s.endsAt) - Date.parse(s.startedAt);
        return total > 0 ? Math.min(1, 1 - remainingMs() / total) : 1;
      }),
    };
  }),
  withMethods(
    (
      store,
      apollo = inject(Apollo),
      walletStore = inject(WalletStore),
      tasksStore = inject(TasksStore),
      dailyTasksStore = inject(DailyTasksStore),
    ) => {
      let timer: ReturnType<typeof setInterval> | undefined;

      const stopTicking = () => {
        if (timer !== undefined) clearInterval(timer);
        timer = undefined;
      };

      const setSession = (session: TaskSession | null) => {
        patchState(store, {
          session,
          now: Date.now(),
          claimRetryAt: 0,
        });
        stopTicking();
        if (session) {
          timer = setInterval(() => tick(), TICK_MS);
          tick();
        }
      };

      const claim = async (): Promise<void> => {
        if (!store.session() || store.isBusy()) return;
        patchState(store, { isBusy: true, error: null });
        try {
          const result = await firstValueFrom(
            apollo.mutate({ mutation: CLAIM_TASK }),
          );
          const claimed = result.data?.claimTask;
          if (!claimed) throw new Error('Failed to claim coins');
          setSession(null);
          walletStore.setBalance(claimed.coinBalance);
          if (claimed.kind === 'TASK') {
            tasksStore.markCompleted(claimed.taskId);
          } else if (claimed.completedDate) {
            dailyTasksStore.markCompleted(
              claimed.taskId,
              claimed.completedDate,
            );
          }
        } catch (err) {
          // Usually the server's clock says there's a little time left.
          patchState(store, {
            error: messageOf(err, 'Failed to claim coins'),
            claimRetryAt: Date.now() + CLAIM_RETRY_MS,
          });
        } finally {
          patchState(store, { isBusy: false });
        }
      };

      const tick = () => {
        patchState(store, { now: Date.now() });
        if (
          store.session() &&
          store.remainingMs() === 0 &&
          !store.isBusy() &&
          store.now() >= store.claimRetryAt()
        ) {
          void claim();
        }
      };

      return {
        async loadActive(): Promise<void> {
          try {
            const result = await firstValueFrom(
              apollo.query({
                query: GET_ACTIVE_TASK_SESSION,
                fetchPolicy: 'network-only',
              }),
            );
            setSession(result.data?.activeTaskSession ?? null);
          } catch (err) {
            patchState(store, {
              error: messageOf(err, 'Failed to load the running task'),
            });
          }
        },

        async start(kind: TaskKind, taskId: string): Promise<void> {
          if (store.session() || store.isBusy()) return;
          patchState(store, { isBusy: true, error: null });
          try {
            const result = await firstValueFrom(
              apollo.mutate({
                mutation: START_TASK,
                variables: { kind, taskId },
              }),
            );
            patchState(store, { isBusy: false });
            if (result.data) setSession(result.data.startTask);
          } catch (err) {
            patchState(store, {
              isBusy: false,
              error: messageOf(err, 'Failed to start task'),
            });
          }
        },

        /** Stops the running task. No coins are earned. */
        async cancel(): Promise<void> {
          if (!store.session() || store.isBusy()) return;
          patchState(store, { isBusy: true, error: null });
          try {
            await firstValueFrom(apollo.mutate({ mutation: CANCEL_TASK }));
            setSession(null);
          } catch (err) {
            patchState(store, {
              error: messageOf(err, 'Failed to cancel task'),
            });
          } finally {
            patchState(store, { isBusy: false });
          }
        },

        claim,
        tick,
        stopTicking,
      };
    },
  ),
  withHooks({
    onDestroy(store) {
      store.stopTicking();
    },
  }),
);
