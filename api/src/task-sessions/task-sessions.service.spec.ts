import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TaskKind } from './task-session.model';
import { TaskSessionsService } from './task-sessions.service';

const USER_ID = 'user-1';
const START = new Date('2026-12-13T10:00:00.000Z');
const minutes = (n: number) => n * 60_000;

type SessionRow = {
  id: string;
  userId: string;
  taskId: string | null;
  dailyTaskId: string | null;
  coins: number;
  startedAt: Date;
  endsAt: Date;
};

/**
 * Small in-memory stand-in for the Prisma calls the service makes. It keeps
 * real state so the tests exercise the actual award-once and one-active
 * rules (including the unique index on TaskSession.userId).
 */
const makeDb = () => {
  const tasks = [
    {
      id: 'task-1',
      userId: USER_ID,
      title: 'Write tests',
      coinReward: 10,
      isCompleted: false,
    },
    {
      id: 'task-2',
      userId: USER_ID,
      title: 'Read a chapter',
      coinReward: 5,
      isCompleted: false,
    },
    {
      id: 'task-other',
      userId: 'someone-else',
      title: 'Not mine',
      coinReward: 5,
      isCompleted: false,
    },
  ];
  const dailyTasks = [
    {
      id: 'daily-1',
      userId: USER_ID,
      title: 'Workout',
      coinReward: 20,
      lastCompletedDate: null as string | null,
    },
  ];
  let session: SessionRow | null = null;
  let balance = 0;
  let nextId = 1;

  const withTitles = (s: SessionRow) => ({
    ...s,
    task: s.taskId
      ? { title: tasks.find((t) => t.id === s.taskId)?.title ?? '' }
      : null,
    dailyTask: s.dailyTaskId
      ? { title: dailyTasks.find((t) => t.id === s.dailyTaskId)?.title ?? '' }
      : null,
  });

  const db = {
    tasks,
    dailyTasks,
    get session() {
      return session;
    },
    get balance() {
      return balance;
    },
    taskSession: {
      findUnique: vi.fn(
        async ({
          where,
          include,
        }: {
          where: { userId: string };
          include?: unknown;
        }) => {
          if (!session || session.userId !== where.userId) return null;
          return include ? withTitles(session) : { ...session };
        },
      ),
      create: vi.fn(
        async ({
          data,
        }: {
          data: Omit<SessionRow, 'id'> & Partial<SessionRow>;
        }) => {
          if (session && session.userId === data.userId) {
            throw new Prisma.PrismaClientKnownRequestError(
              'Unique constraint failed on the fields: (`userId`)',
              { code: 'P2002', clientVersion: 'test' },
            );
          }
          session = {
            id: `session-${nextId++}`,
            ...data,
            taskId: data.taskId ?? null,
            dailyTaskId: data.dailyTaskId ?? null,
          } as SessionRow;
          return withTitles(session);
        },
      ),
      deleteMany: vi.fn(async ({ where }: { where: { id: string } }) => {
        if (session && session.id === where.id) {
          session = null;
          return { count: 1 };
        }
        return { count: 0 };
      }),
    },
    task: {
      findFirst: vi.fn(
        async ({ where }: { where: { id: string; userId: string } }) =>
          tasks.find((t) => t.id === where.id && t.userId === where.userId) ??
          null,
      ),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string; userId: string; isCompleted: boolean };
          data: { isCompleted: boolean };
        }) => {
          const t = tasks.find(
            (x) =>
              x.id === where.id &&
              x.userId === where.userId &&
              x.isCompleted === where.isCompleted,
          );
          if (!t) return { count: 0 };
          t.isCompleted = data.isCompleted;
          return { count: 1 };
        },
      ),
    },
    dailyTask: {
      findFirst: vi.fn(
        async ({ where }: { where: { id: string; userId: string } }) =>
          dailyTasks.find(
            (t) => t.id === where.id && t.userId === where.userId,
          ) ?? null,
      ),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string; userId: string };
          data: { lastCompletedDate: string };
        }) => {
          const t = dailyTasks.find(
            (x) =>
              x.id === where.id &&
              x.userId === where.userId &&
              x.lastCompletedDate !== data.lastCompletedDate,
          );
          if (!t) return { count: 0 };
          t.lastCompletedDate = data.lastCompletedDate;
          return { count: 1 };
        },
      ),
    },
    wallet: {
      upsert: vi.fn(
        async ({ update }: { update: { balance: { increment: number } } }) => {
          balance += update.balance.increment;
          return { userId: USER_ID, balance };
        },
      ),
    },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn(db),
    ),
  };
  return db;
};

describe('TaskSessionsService', () => {
  let service: TaskSessionsService;
  let db: ReturnType<typeof makeDb>;

  const at = (offsetMs: number) =>
    vi.setSystemTime(new Date(START.getTime() + offsetMs));

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(START);
    db = makeDb();
    const module = await Test.createTestingModule({
      providers: [
        TaskSessionsService,
        { provide: PrismaService, useValue: db },
      ],
    }).compile();
    service = module.get(TaskSessionsService);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('start', () => {
    it('starts a timer of 1 minute per coin, measured by the server', async () => {
      const session = await service.start(TaskKind.TASK, 'task-1', USER_ID);

      expect(session).toMatchObject({
        kind: TaskKind.TASK,
        taskId: 'task-1',
        title: 'Write tests',
        coins: 10,
        startedAt: START,
        endsAt: new Date(START.getTime() + minutes(10)),
      });
      expect(await service.getActive(USER_ID)).toEqual(session);
    });

    it('starts daily tasks too', async () => {
      const session = await service.start(
        TaskKind.DAILY_TASK,
        'daily-1',
        USER_ID,
      );
      expect(session.kind).toBe(TaskKind.DAILY_TASK);
      expect(session.endsAt).toEqual(new Date(START.getTime() + minutes(20)));
    });

    it('allows only one running task per user', async () => {
      await service.start(TaskKind.TASK, 'task-1', USER_ID);

      await expect(
        service.start(TaskKind.TASK, 'task-2', USER_ID),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.start(TaskKind.DAILY_TASK, 'daily-1', USER_ID),
      ).rejects.toThrow(BadRequestException);
      expect((await service.getActive(USER_ID))?.taskId).toBe('task-1');
    });

    it('lets the database unique index settle two starts that race', async () => {
      const results = await Promise.allSettled([
        service.start(TaskKind.TASK, 'task-1', USER_ID),
        service.start(TaskKind.TASK, 'task-2', USER_ID),
      ]);

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.find((r) => r.status === 'rejected');
      expect((rejected as PromiseRejectedResult).reason).toBeInstanceOf(
        BadRequestException,
      );
    });

    it("rejects someone else's task", async () => {
      await expect(
        service.start(TaskKind.TASK, 'task-other', USER_ID),
      ).rejects.toThrow(NotFoundException);
    });

    it('rejects a task that is already completed', async () => {
      db.tasks[0].isCompleted = true;
      await expect(
        service.start(TaskKind.TASK, 'task-1', USER_ID),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects a daily task already done today', async () => {
      db.dailyTasks[0].lastCompletedDate = '2026-12-13';
      await expect(
        service.start(TaskKind.DAILY_TASK, 'daily-1', USER_ID),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects a task worth less than 1 coin', async () => {
      db.tasks[0].coinReward = 0;
      await expect(
        service.start(TaskKind.TASK, 'task-1', USER_ID),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('claim', () => {
    it('rejects an early claim and pays nothing', async () => {
      await service.start(TaskKind.TASK, 'task-1', USER_ID);
      at(minutes(9) + 59_000);

      await expect(service.claim(USER_ID)).rejects.toThrow(
        /1 minute left on this task/,
      );
      expect(db.balance).toBe(0);
      expect(db.tasks[0].isCompleted).toBe(false);
      expect(db.session).not.toBeNull();
    });

    it('pays the coins and completes the task once the time is up', async () => {
      await service.start(TaskKind.TASK, 'task-1', USER_ID);
      at(minutes(10));

      const claim = await service.claim(USER_ID);

      expect(claim).toEqual({
        kind: TaskKind.TASK,
        taskId: 'task-1',
        coinsAwarded: 10,
        coinBalance: 10,
        completedDate: undefined,
      });
      expect(db.tasks[0].isCompleted).toBe(true);
      expect(db.session).toBeNull();
    });

    it('awards coins only once, even when two claims race', async () => {
      await service.start(TaskKind.TASK, 'task-1', USER_ID);
      at(minutes(15));

      const results = await Promise.allSettled([
        service.claim(USER_ID),
        service.claim(USER_ID),
      ]);

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.find((r) => r.status === 'rejected');
      expect((rejected as PromiseRejectedResult).reason).toBeInstanceOf(
        ConflictException,
      );
      expect(db.balance).toBe(10);
      await expect(service.claim(USER_ID)).rejects.toThrow(NotFoundException);
      expect(db.balance).toBe(10);
    });

    it('marks a daily task done for today', async () => {
      await service.start(TaskKind.DAILY_TASK, 'daily-1', USER_ID);
      at(minutes(20));

      const claim = await service.claim(USER_ID);

      expect(claim.coinsAwarded).toBe(20);
      expect(claim.completedDate).toBe('2026-12-13');
      expect(db.dailyTasks[0].lastCompletedDate).toBe('2026-12-13');
    });

    it('throws when nothing is running', async () => {
      await expect(service.claim(USER_ID)).rejects.toThrow(NotFoundException);
    });

    it('frees the slot so the next task can start', async () => {
      await service.start(TaskKind.TASK, 'task-1', USER_ID);
      at(minutes(10));
      await service.claim(USER_ID);

      await expect(
        service.start(TaskKind.TASK, 'task-2', USER_ID),
      ).resolves.toMatchObject({ taskId: 'task-2' });
    });
  });

  describe('cancel', () => {
    it('stops the timer without paying anything', async () => {
      await service.start(TaskKind.TASK, 'task-1', USER_ID);
      at(minutes(9));

      const cancelled = await service.cancel(USER_ID);

      expect(cancelled.taskId).toBe('task-1');
      expect(db.session).toBeNull();
      expect(db.balance).toBe(0);
      expect(db.tasks[0].isCompleted).toBe(false);
      expect(db.wallet.upsert).not.toHaveBeenCalled();
    });

    it('throws when nothing is running', async () => {
      await expect(service.cancel(USER_ID)).rejects.toThrow(NotFoundException);
    });
  });

  describe('assertNoTaskRunning', () => {
    it('passes when no task is running', async () => {
      await expect(
        service.assertNoTaskRunning(USER_ID),
      ).resolves.toBeUndefined();
    });

    it('throws while the timer is counting down', async () => {
      await service.start(TaskKind.TASK, 'task-1', USER_ID);
      at(minutes(5));
      await expect(service.assertNoTaskRunning(USER_ID)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('passes once the time is up, even before the coins are claimed', async () => {
      await service.start(TaskKind.TASK, 'task-1', USER_ID);
      at(minutes(10));
      await expect(
        service.assertNoTaskRunning(USER_ID),
      ).resolves.toBeUndefined();
    });
  });
});
