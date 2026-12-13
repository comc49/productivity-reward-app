import { Module } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { TaskSessionsResolver } from './task-sessions.resolver';
import { TaskSessionsService } from './task-sessions.service';

@Module({
  providers: [TaskSessionsService, TaskSessionsResolver, AuthGuard],
  exports: [TaskSessionsService],
})
export class TaskSessionsModule {}
