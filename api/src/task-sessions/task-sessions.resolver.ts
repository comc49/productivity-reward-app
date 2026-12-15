import { Args, ID, Mutation, Query, Resolver } from '@nestjs/graphql';
import { UseGuards } from '@nestjs/common';
import type { User } from '@prisma/client';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { TaskKind, TaskSession, TaskSessionClaim } from './task-session.model';
import { TaskSessionsService } from './task-sessions.service';

@Resolver(() => TaskSession)
@UseGuards(AuthGuard)
export class TaskSessionsResolver {
  constructor(private readonly taskSessionsService: TaskSessionsService) {}

  @Query(() => TaskSession, {
    nullable: true,
    description:
      'The task currently running for the authenticated user, if any',
  })
  activeTaskSession(@CurrentUser() user: User): Promise<TaskSession | null> {
    return this.taskSessionsService.getActive(user.id);
  }

  @Mutation(() => TaskSession, {
    description:
      'Start working on a task. Only one task can run at a time; it takes 1 minute per coin.',
  })
  startTask(
    @Args('kind', { type: () => TaskKind }) kind: TaskKind,
    @Args('taskId', { type: () => ID }) taskId: string,
    @CurrentUser() user: User,
  ): Promise<TaskSession> {
    return this.taskSessionsService.start(kind, taskId, user.id);
  }

  @Mutation(() => TaskSession, {
    description: 'Stop the running task. No coins are earned.',
  })
  cancelTask(@CurrentUser() user: User): Promise<TaskSession> {
    return this.taskSessionsService.cancel(user.id);
  }

  @Mutation(() => TaskSessionClaim, {
    description:
      "Complete the running task and earn its coins. Rejected until the task's time is up.",
  })
  claimTask(@CurrentUser() user: User): Promise<TaskSessionClaim> {
    return this.taskSessionsService.claim(user.id);
  }
}
