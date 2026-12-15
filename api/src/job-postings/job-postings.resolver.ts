import { Args, ID, Mutation, Query, Resolver } from '@nestjs/graphql';
import { UseGuards } from '@nestjs/common';
import type { JobStatus, User } from '@prisma/client';
import { JobPosting, JobStatusEnum } from './job-posting.model';
import { JobPostingsService } from './job-postings.service';
import { CreateJobPostingInput } from './dto/create-job-posting.input';
import { UpdateJobPostingInput } from './dto/update-job-posting.input';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';

@Resolver(() => JobPosting)
@UseGuards(AuthGuard)
export class JobPostingsResolver {
  constructor(private readonly jobPostingsService: JobPostingsService) {}

  @Query(() => [JobPosting], {
    description: 'List all job postings for the authenticated user',
  })
  jobPostings(@CurrentUser() user: User) {
    return this.jobPostingsService.findAll(user.id);
  }

  @Query(() => JobPosting, { description: 'Get a single job posting by ID' })
  jobPosting(
    @Args('id', { type: () => ID }) id: string,
    @CurrentUser() user: User,
  ) {
    return this.jobPostingsService.findOne(id, user.id);
  }

  @Mutation(() => JobPosting, { description: 'Save a new job posting' })
  createJobPosting(
    @Args('input') input: CreateJobPostingInput,
    @CurrentUser() user: User,
  ) {
    return this.jobPostingsService.create(input, user.id);
  }

  @Mutation(() => JobPosting, { description: 'Edit an existing job posting' })
  updateJobPosting(
    @Args('input') input: UpdateJobPostingInput,
    @CurrentUser() user: User,
  ) {
    return this.jobPostingsService.update(input, user.id);
  }

  @Mutation(() => JobPosting, {
    description:
      'Move a job posting to a new status. Reaching APPLIED for the first time awards its coin reward.',
  })
  updateJobStatus(
    @Args('id', { type: () => ID }) id: string,
    @Args('status', { type: () => JobStatusEnum }) status: JobStatus,
    @CurrentUser() user: User,
  ) {
    return this.jobPostingsService.updateStatus(id, status, user.id);
  }

  @Mutation(() => JobPosting, { description: 'Delete a job posting' })
  deleteJobPosting(
    @Args('id', { type: () => ID }) id: string,
    @CurrentUser() user: User,
  ) {
    return this.jobPostingsService.delete(id, user.id);
  }
}
