import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateJobPostingInput } from './dto/create-job-posting.input';
import { UpdateJobPostingInput } from './dto/update-job-posting.input';
import type { JobPosting, JobStatus } from '@prisma/client';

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
    const posting = await this.prisma.jobPosting.findFirst({ where: { id, userId } });
    if (!posting) throw new NotFoundException(`Job posting ${id} not found`);
    return posting;
  }

  create(input: CreateJobPostingInput, userId: string): Promise<JobPosting> {
    return this.prisma.jobPosting.create({ data: { ...input, userId } });
  }

  async update(input: UpdateJobPostingInput, userId: string): Promise<JobPosting> {
    const { id, ...data } = input;
    await this.findOne(id, userId);
    return this.prisma.jobPosting.update({ where: { id }, data });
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
  async updateStatus(id: string, status: JobStatus, userId: string): Promise<JobPosting> {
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
