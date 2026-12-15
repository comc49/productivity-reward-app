import { Module } from '@nestjs/common';
import { WatchTimeService } from './watch-time.service';
import { WatchTimeResolver } from './watch-time.resolver';
import { AuthGuard } from '../auth/auth.guard';
import { TaskSessionsModule } from '../task-sessions/task-sessions.module';

@Module({
  imports: [TaskSessionsModule],
  providers: [WatchTimeService, WatchTimeResolver, AuthGuard],
})
export class WatchTimeModule {}
