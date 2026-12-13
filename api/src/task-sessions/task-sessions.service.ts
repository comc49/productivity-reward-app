import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  DailyTask,
  Task,
  TaskSession as TaskSessionRow,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TaskKind, TaskSession, TaskSessionClaim } from './task-session.model';

const MS_PER_COIN = 60_000; // 1 coin = 1 minute

type SessionWithTask = TaskSessionRow & {
  task: Pick<Task, 'title'> | null;
  dailyTask: Pick<DailyTask, 'title'> | null;
};

const withTitles = {
  task: { select: { title: true } },
  dailyTask: { select: { title: true } },
} as const;

export const utcToday = (now: Date): string => now.toISOString().slice(0, 10);

/**
 * Timed, accountable task completion. A task can only pay out after it has
 * been started and `coins` minutes have passed on the server's clock. The
 * client's countdown is only a display: every check here uses server time.
 */
@Injectable()
export class TaskSessionsService {
  constructor(private readonly prisma: PrismaService) {}

  async getActive(userId: string): Promise<TaskSession | null> {
    const session = await this.prisma.taskSession.findUnique({
      where: { userId },
      include: withTitles,
    });
    return session ? this.toModel(session) : null;
  }

  async start(
    kind: TaskKind,
    taskId: string,
    userId: string,
  ): Promise<TaskSession> {
    const existing = await this.prisma.taskSession.findUnique({
      where: { userId },
    });
    if (existing) {
      throw new BadRequestException(
        'You already have a task running. Finish or cancel it first.',
      );
    }

    const coins = await this.startableCoins(kind, taskId, userId);
    const startedAt = new Date();
    const endsAt = new Date(startedAt.getTime() + coins * MS_PER_COIN);

    try {
      const session = await this.prisma.taskSession.create({
        data: {
          userId,
          coins,
          startedAt,
          endsAt,
          ...(kind === TaskKind.TASK ? { taskId } : { dailyTaskId: taskId }),
        },
        include: withTitles,
      });
      return this.toModel(session);
    } catch (err) {
      // Two starts racing: the unique index on userId lets only one through.
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new BadRequestException(
          'You already have a task running. Finish or cancel it first.',
        );
      }
      throw err;
    }
  }

  /** Stops the running task. No coins are paid for unfinished work. */
  async cancel(userId: string): Promise<TaskSession> {
    const session = await this.prisma.taskSession.findUnique({
      where: { userId },
      include: withTitles,
    });
    if (!session) throw new NotFoundException('No task is running');
    await this.prisma.taskSession.deleteMany({ where: { id: session.id } });
    return this.toModel(session);
  }

  /**
   * Pays out the running task once its time is up, and marks it done.
   * Deleting the session row is the award-once guard: if two claims race,
   * only the one whose deleteMany removes the row goes on to pay.
   */
  async claim(userId: string): Promise<TaskSessionClaim> {
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const session = await tx.taskSession.findUnique({ where: { userId } });
      if (!session) throw new NotFoundException('No task is running');

      const msLeft = session.endsAt.getTime() - now.getTime();
      if (msLeft > 0) {
        const minutes = Math.ceil(msLeft / MS_PER_COIN);
        throw new BadRequestException(
          `Keep going: ${minutes} minute${minutes === 1 ? '' : 's'} left on this task`,
        );
      }

      const { count: removed } = await tx.taskSession.deleteMany({
        where: { id: session.id },
      });
      if (removed !== 1) {
        throw new ConflictException('This task was already claimed');
      }

      const kind = session.taskId ? TaskKind.TASK : TaskKind.DAILY_TASK;
      const taskId = (session.taskId ?? session.dailyTaskId) as string;
      const today = utcToday(now);

      const { count: completed } =
        kind === TaskKind.TASK
          ? await tx.task.updateMany({
              where: { id: taskId, userId, isCompleted: false },
              data: { isCompleted: true },
            })
          : await tx.dailyTask.updateMany({
              where: {
                id: taskId,
                userId,
                OR: [
                  { lastCompletedDate: null },
                  { lastCompletedDate: { not: today } },
                ],
              },
              data: { lastCompletedDate: today },
            });

      const coinsAwarded = completed === 1 ? session.coins : 0;
      const wallet = await tx.wallet.upsert({
        where: { userId },
        update: { balance: { increment: coinsAwarded } },
        create: { userId, balance: coinsAwarded },
      });

      return {
        kind,
        taskId,
        coinsAwarded,
        coinBalance: wallet.balance,
        completedDate: kind === TaskKind.DAILY_TASK ? today : undefined,
      };
    });
  }

  /**
   * Throws while a task timer is still counting down. Used to lock the
   * YouTube and news rewards so they can't be used during work time.
   */
  async assertNoTaskRunning(userId: string): Promise<void> {
    const session = await this.prisma.taskSession.findUnique({
      where: { userId },
      select: { endsAt: true },
    });
    if (session && session.endsAt.getTime() > new Date().getTime()) {
      throw new BadRequestException(
        'Rewards are locked while a task is running. Finish your task first.',
      );
    }
  }

  private async startableCoins(
    kind: TaskKind,
    taskId: string,
    userId: string,
  ): Promise<number> {
    if (kind === TaskKind.TASK) {
      const task = await this.prisma.task.findFirst({
        where: { id: taskId, userId },
      });
      if (!task) throw new NotFoundException(`Task ${taskId} not found`);
      if (task.isCompleted) {
        throw new BadRequestException(
          `Task "${task.title}" is already completed`,
        );
      }
      return this.validCoins(task.coinReward);
    }

    const daily = await this.prisma.dailyTask.findFirst({
      where: { id: taskId, userId },
    });
    if (!daily) throw new NotFoundException(`Daily task ${taskId} not found`);
    if (daily.lastCompletedDate === utcToday(new Date())) {
      throw new BadRequestException('Task already completed today');
    }
    return this.validCoins(daily.coinReward);
  }

  private validCoins(coins: number): number {
    if (!Number.isInteger(coins) || coins < 1) {
      throw new BadRequestException(
        'A task needs a reward of at least 1 coin (1 minute) to be started',
      );
    }
    return coins;
  }

  private toModel(session: SessionWithTask): TaskSession {
    const isTask = session.taskId !== null;
    return {
      id: session.id,
      kind: isTask ? TaskKind.TASK : TaskKind.DAILY_TASK,
      taskId: (session.taskId ?? session.dailyTaskId) as string,
      title: (isTask ? session.task?.title : session.dailyTask?.title) ?? '',
      coins: session.coins,
      startedAt: session.startedAt,
      endsAt: session.endsAt,
    };
  }
}
