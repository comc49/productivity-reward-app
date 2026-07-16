import { Module } from '@nestjs/common';
import { JobPostingsService } from './job-postings.service';
import { JobPostingsResolver } from './job-postings.resolver';
import { AuthGuard } from '../auth/auth.guard';

@Module({
  providers: [JobPostingsService, JobPostingsResolver, AuthGuard],
  exports: [JobPostingsService],
})
export class JobPostingsModule {}
