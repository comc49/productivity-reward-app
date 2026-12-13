import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateJobPostingInput } from './dto/create-job-posting.input';
import { UpdateJobPostingInput } from './dto/update-job-posting.input';
import { normalizeJobUrl } from './normalize-url';
import type { JobPosting, JobStatus } from '@prisma/client';

/** Prisma's unique-constraint violation. */
const UNIQUE_VIOLATION = 'P2002';

const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  (error as { code?: string }).code === UNIQUE_VIOLATION;

@Injectable()
export class JobPostingsService {
  constructor(private readonly prisma: PrismaService) {}

  findAll(userId: string): Promise<JobPosting[]> {
    return this.prisma.jobPosting.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(id: string, userId: string): Promise<JobPosting> {
    const posting = await this.prisma.jobPosting.findFirst({
      where: { id, userId },
    });
    if (!posting) throw new NotFoundException(`Job posting ${id} not found`);
    return posting;
  }

  /**
   * Saves a posting, rejecting one this user has already saved.
   *
   * The guard is the @@unique([userId, url]) index rather than a read-then-write
   * check, so two rapid saves of the same page can't both slip through. URLs are
   * canonicalized first — otherwise a stray ?utm_source would read as a new job.
   */
  async create(
    input: CreateJobPostingInput,
    userId: string,
  ): Promise<JobPosting> {
    const url = normalizeJobUrl(input.url);
    try {
      return await this.prisma.jobPosting.create({
        data: { ...input, url, userId },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('You have already saved this job posting');
      }
      throw error;
    }
  }

  async update(
    input: UpdateJobPostingInput,
    userId: string,
  ): Promise<JobPosting> {
    const { id, ...rest } = input;
    await this.findOne(id, userId);
    // Normalize here too, so an edited URL can't sidestep the duplicate guard.
    const data = rest.url ? { ...rest, url: normalizeJobUrl(rest.url) } : rest;
    try {
      return await this.prisma.jobPosting.update({ where: { id }, data });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('You have already saved this job posting');
      }
      throw error;
    }
  }

  async delete(id: string, userId: string): Promise<JobPosting> {
    await this.findOne(id, userId);
    return this.prisma.jobPosting.delete({ where: { id } });
  }

  /**
   * Coins are granted the first time a posting reaches APPLIED — once per
   * posting, forever. The `coinsAwarded: false` guard lives in the WHERE of an
   * atomic updateMany so concurrent calls can't both pay out: only the one that
   * flips the flag credits the wallet.
   */
  async updateStatus(
    id: string,
    status: JobStatus,
    userId: string,
  ): Promise<JobPosting> {
    const posting = await this.findOne(id, userId);

    if (status !== 'APPLIED' || posting.coinsAwarded) {
      return this.prisma.jobPosting.update({ where: { id }, data: { status } });
    }

    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.jobPosting.updateMany({
        where: { id, userId, coinsAwarded: false },
        data: { status: 'APPLIED', coinsAwarded: true, appliedAt: new Date() },
      });
      if (count === 1) {
        await tx.wallet.upsert({
          where: { userId },
          update: { balance: { increment: posting.coinReward } },
          create: { userId, balance: posting.coinReward },
        });
      }
    });

    return this.findOne(id, userId);
  }
}
