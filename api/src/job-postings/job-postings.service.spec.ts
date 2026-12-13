import 'reflect-metadata';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Test } from '@nestjs/testing';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { JobPostingsService } from './job-postings.service';
import { PrismaService } from '../prisma/prisma.service';

const USER_ID = 'user-1';

const mockPosting = {
  id: 'job-1',
  title: 'Senior Engineer',
  company: 'Acme',
  location: 'Remote',
  url: 'https://example.com/jobs/1',
  description: null,
  status: 'SAVED' as const,
  coinReward: 50,
  coinsAwarded: false,
  appliedAt: null,
  createdAt: new Date(),
  userId: USER_ID,
};

const makePrisma = () => {
  const tx = {
    jobPosting: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    wallet: {
      upsert: vi
        .fn()
        .mockResolvedValue({ id: 'w1', userId: USER_ID, balance: 50 }),
    },
  };
  return {
    tx,
    jobPosting: {
      findMany: vi.fn().mockResolvedValue([mockPosting]),
      findFirst: vi.fn().mockResolvedValue(mockPosting),
      create: vi.fn().mockResolvedValue(mockPosting),
      update: vi
        .fn()
        .mockResolvedValue({ ...mockPosting, status: 'INTERVIEWING' }),
      delete: vi.fn().mockResolvedValue(mockPosting),
    },
    $transaction: vi
      .fn()
      .mockImplementation((fn: (t: typeof tx) => unknown) => fn(tx)),
  };
};

describe('JobPostingsService', () => {
  let service: JobPostingsService;
  let prisma: ReturnType<typeof makePrisma>;

  beforeEach(async () => {
    prisma = makePrisma();
    const module = await Test.createTestingModule({
      providers: [
        JobPostingsService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();
    service = module.get(JobPostingsService);
  });

  describe('findAll', () => {
    it('returns postings scoped to the user, newest first', async () => {
      const postings = await service.findAll(USER_ID);
      expect(prisma.jobPosting.findMany).toHaveBeenCalledWith({
        where: { userId: USER_ID },
        orderBy: { createdAt: 'desc' },
      });
      expect(postings).toHaveLength(1);
    });
  });

  describe('findOne', () => {
    it('throws NotFoundException when the posting does not belong to the user', async () => {
      prisma.jobPosting.findFirst.mockResolvedValue(null);
      await expect(service.findOne('missing', USER_ID)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('create', () => {
    it('attaches the userId', async () => {
      await service.create(
        { title: 'Dev', url: 'https://example.com/2' },
        USER_ID,
      );
      expect(prisma.jobPosting.create).toHaveBeenCalledWith({
        data: { title: 'Dev', url: 'https://example.com/2', userId: USER_ID },
      });
    });

    it('canonicalizes the url before storing it', async () => {
      await service.create(
        { title: 'Dev', url: 'https://example.com/2/?utm_source=x#apply' },
        USER_ID,
      );
      expect(prisma.jobPosting.create).toHaveBeenCalledWith({
        data: { title: 'Dev', url: 'https://example.com/2', userId: USER_ID },
      });
    });

    it('translates the unique-constraint violation into a ConflictException', async () => {
      prisma.jobPosting.create.mockRejectedValueOnce({ code: 'P2002' });
      await expect(
        service.create({ title: 'Dev', url: 'https://example.com/2' }, USER_ID),
      ).rejects.toThrow(ConflictException);
    });

    it('does not swallow unrelated database errors', async () => {
      prisma.jobPosting.create.mockRejectedValueOnce({ code: 'P1001' });
      await expect(
        service.create({ title: 'Dev', url: 'https://example.com/2' }, USER_ID),
      ).rejects.not.toThrow(ConflictException);
    });
  });

  describe('update', () => {
    it('canonicalizes an edited url so it cannot sidestep the duplicate guard', async () => {
      await service.update(
        { id: 'job-1', url: 'https://example.com/9/?utm_source=x' },
        USER_ID,
      );
      expect(prisma.jobPosting.update).toHaveBeenCalledWith({
        where: { id: 'job-1' },
        data: { url: 'https://example.com/9' },
      });
    });

    it('leaves the url absent when the edit does not touch it', async () => {
      await service.update({ id: 'job-1', title: 'Renamed' }, USER_ID);
      expect(prisma.jobPosting.update).toHaveBeenCalledWith({
        where: { id: 'job-1' },
        data: { title: 'Renamed' },
      });
    });

    it('translates a unique-constraint violation into a ConflictException', async () => {
      prisma.jobPosting.update.mockRejectedValueOnce({ code: 'P2002' });
      await expect(
        service.update(
          { id: 'job-1', url: 'https://example.com/taken' },
          USER_ID,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('rejects a posting owned by someone else before writing', async () => {
      prisma.jobPosting.findFirst.mockResolvedValue(null);
      await expect(
        service.update({ id: 'job-1', title: 'Hijacked' }, USER_ID),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.jobPosting.update).not.toHaveBeenCalled();
    });
  });

  describe('updateStatus — award once', () => {
    it('awards coins the first time the posting reaches APPLIED', async () => {
      await service.updateStatus('job-1', 'APPLIED', USER_ID);

      expect(prisma.tx.jobPosting.updateMany).toHaveBeenCalledWith({
        where: { id: 'job-1', userId: USER_ID, coinsAwarded: false },
        data: expect.objectContaining({
          status: 'APPLIED',
          coinsAwarded: true,
        }),
      });
      expect(prisma.tx.wallet.upsert).toHaveBeenCalledWith({
        where: { userId: USER_ID },
        update: { balance: { increment: 50 } },
        create: { userId: USER_ID, balance: 50 },
      });
    });

    it('stamps appliedAt on the awarding transition', async () => {
      await service.updateStatus('job-1', 'APPLIED', USER_ID);
      const { data } = prisma.tx.jobPosting.updateMany.mock.calls[0][0];
      expect(data.appliedAt).toBeInstanceOf(Date);
    });

    it('does not re-award when the posting returns to APPLIED after coins were paid', async () => {
      prisma.jobPosting.findFirst.mockResolvedValue({
        ...mockPosting,
        status: 'REJECTED',
        coinsAwarded: true,
      });

      await service.updateStatus('job-1', 'APPLIED', USER_ID);

      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.tx.wallet.upsert).not.toHaveBeenCalled();
      // the status still moves, it just doesn't pay again
      expect(prisma.jobPosting.update).toHaveBeenCalledWith({
        where: { id: 'job-1' },
        data: { status: 'APPLIED' },
      });
    });

    it('never pays twice across an APPLIED -> SAVED -> APPLIED coin-farming cycle', async () => {
      await service.updateStatus('job-1', 'APPLIED', USER_ID);

      // the posting is now awarded; subsequent reads reflect that
      prisma.jobPosting.findFirst.mockResolvedValue({
        ...mockPosting,
        status: 'APPLIED',
        coinsAwarded: true,
      });
      await service.updateStatus('job-1', 'SAVED', USER_ID);
      await service.updateStatus('job-1', 'APPLIED', USER_ID);

      expect(prisma.tx.wallet.upsert).toHaveBeenCalledTimes(1);
    });

    it('does not credit the wallet when a concurrent call already won the award race', async () => {
      prisma.tx.jobPosting.updateMany.mockResolvedValue({ count: 0 });

      await service.updateStatus('job-1', 'APPLIED', USER_ID);

      expect(prisma.tx.wallet.upsert).not.toHaveBeenCalled();
    });

    it('does not award coins for non-APPLIED transitions', async () => {
      await service.updateStatus('job-1', 'INTERVIEWING', USER_ID);

      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.tx.wallet.upsert).not.toHaveBeenCalled();
      expect(prisma.jobPosting.update).toHaveBeenCalledWith({
        where: { id: 'job-1' },
        data: { status: 'INTERVIEWING' },
      });
    });

    it('throws NotFoundException for a posting owned by another user', async () => {
      prisma.jobPosting.findFirst.mockResolvedValue(null);
      await expect(
        service.updateStatus('job-1', 'APPLIED', USER_ID),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });
});
