export type TaskKind = 'TASK' | 'DAILY_TASK';

/** The task currently being worked on. 1 coin = 1 minute. */
export interface TaskSession {
  id: string;
  kind: TaskKind;
  taskId: string;
  title: string;
  coins: number;
  /** ISO timestamps set by the server; the server decides when time is up. */
  startedAt: string;
  endsAt: string;
}

export interface TaskSessionClaim {
  kind: TaskKind;
  taskId: string;
  coinsAwarded: number;
  coinBalance: number;
  completedDate?: string | null;
}
