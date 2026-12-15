import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { join } from 'path';
import { Request } from 'express';
import { PrismaModule } from '../prisma/prisma.module';
import { TasksModule } from '../tasks/tasks.module';
import { RewardsModule } from '../rewards/rewards.module';
import { FirebaseModule } from '../firebase/firebase.module';
import { WatchTimeModule } from '../watch-time/watch-time.module';
import { NewsTimeModule } from '../news-time/news-time.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { DailyTasksModule } from '../daily-tasks/daily-tasks.module';
import { TaskSessionsModule } from '../task-sessions/task-sessions.module';
import { JobPostingsModule } from '../job-postings/job-postings.module';

@Module({
  imports: [
    PrismaModule,
    FirebaseModule,
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
      autoSchemaFile: join(process.cwd(), 'schema.gql'),
      sortSchema: true,
      context: ({ req }: { req: Request }) => ({ req }),
    }),
    TasksModule,
    RewardsModule,
    WatchTimeModule,
    NewsTimeModule,
    SubscriptionsModule,
    DailyTasksModule,
    TaskSessionsModule,
    JobPostingsModule,
  ],
})
export class AppModule {}
