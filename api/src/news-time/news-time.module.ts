import { Module } from '@nestjs/common';
import { NewsTimeService } from './news-time.service';
import { NewsTimeResolver } from './news-time.resolver';
import { AuthGuard } from '../auth/auth.guard';
import { TaskSessionsModule } from '../task-sessions/task-sessions.module';

@Module({
  imports: [TaskSessionsModule],
  providers: [NewsTimeService, NewsTimeResolver, AuthGuard],
})
export class NewsTimeModule {}
