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
import { CreateTaskInput, Task } from '../models/task.model';
import { WalletStore } from '../../wallet/data-access/wallet.store';
import {
  CREATE_TASK,
  DELETE_TASK,
  GET_TASKS,
  REORDER_TASKS,
} from './tasks.graphql';

type TasksState = {
  tasks: Task[];
  isLoading: boolean;
  error: string | null;
};

const initialState: TasksState = {
  tasks: [],
  isLoading: false,
  error: null,
};

export const TasksStore = signalStore(
  { providedIn: 'root' },
  withState(initialState),
  withComputed(({ tasks }) => ({
    pendingTasks: computed(() => tasks().filter((t) => !t.isCompleted)),
    completedTasks: computed(() => tasks().filter((t) => t.isCompleted)),
  })),
  withMethods(
    (store, apollo = inject(Apollo), walletStore = inject(WalletStore)) => ({
      async loadTasks(): Promise<void> {
        patchState(store, { isLoading: true, error: null });
        try {
          const result = await firstValueFrom(
            apollo.query({
              query: GET_TASKS,
              fetchPolicy: 'network-only',
            }),
          );
          const data = result.data;
          if (!data) return;
          patchState(store, { tasks: data.tasks, isLoading: false });
          walletStore.setBalance(data.coinBalance);
        } catch {
          patchState(store, {
            isLoading: false,
            error: 'Failed to load tasks',
          });
        }
      },

      /** Called once the server has paid out a finished timed task. */
      markCompleted(id: string): void {
        patchState(store, (s) => ({
          tasks: s.tasks.map((t) =>
            t.id === id ? { ...t, isCompleted: true } : t,
          ),
        }));
      },

      async deleteTask(id: string): Promise<void> {
        const snapshot = store.tasks();
        patchState(store, (s) => ({
          tasks: s.tasks.filter((t) => t.id !== id),
        }));
        try {
          await firstValueFrom(
            apollo.mutate({ mutation: DELETE_TASK, variables: { id } }),
          );
        } catch {
          patchState(store, {
            tasks: snapshot,
            error: 'Failed to delete task',
          });
        }
      },

      async reorderTasks(fromIndex: number, toIndex: number): Promise<void> {
        if (fromIndex === toIndex) return;

        const snapshot = store.tasks();
        if (
          fromIndex < 0 ||
          toIndex < 0 ||
          fromIndex >= snapshot.length ||
          toIndex >= snapshot.length
        ) {
          return;
        }

        const reordered = [...snapshot];
        const [moved] = reordered.splice(fromIndex, 1);
        reordered.splice(toIndex, 0, moved);
        const withOrder = reordered.map((task, index) => ({
          ...task,
          order: index + 1,
        }));

        patchState(store, { tasks: withOrder });

        try {
          await firstValueFrom(
            apollo.mutate({
              mutation: REORDER_TASKS,
              variables: { orderedIds: withOrder.map((t) => t.id) },
            }),
          );
        } catch {
          patchState(store, {
            tasks: snapshot,
            error: 'Failed to reorder tasks',
          });
        }
      },

      async createTask(input: CreateTaskInput): Promise<void> {
        try {
          const result = await firstValueFrom(
            apollo.mutate({
              mutation: CREATE_TASK,
              variables: { input },
            }),
          );
          if (!result.data) return;
          patchState(store, (s) => ({
            tasks: [result.data!.createTask, ...s.tasks],
          }));
        } catch {
          patchState(store, { error: 'Failed to create task' });
        }
      },
    }),
  ),
);
