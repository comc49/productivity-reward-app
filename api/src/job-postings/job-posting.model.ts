import { Field, ID, Int, ObjectType, registerEnumType } from '@nestjs/graphql';
import type { JobStatus } from '@prisma/client';

export const JobStatusEnum = {
  SAVED: 'SAVED',
  APPLIED: 'APPLIED',
  INTERVIEWING: 'INTERVIEWING',
  OFFER: 'OFFER',
  REJECTED: 'REJECTED',
} as const;

registerEnumType(JobStatusEnum, { name: 'JobStatus' });

@ObjectType()
export class JobPosting {
  @Field(() => ID)
  id!: string;

  @Field()
  title!: string;

  @Field({ nullable: true })
  company?: string;

  @Field({ nullable: true })
  location?: string;

  @Field()
  url!: string;

  @Field({ nullable: true })
  description?: string;

  @Field(() => JobStatusEnum)
  status!: JobStatus;

  @Field(() => Int)
  coinReward!: number;

  @Field()
  coinsAwarded!: boolean;

  @Field({ nullable: true })
  appliedAt?: Date;

  @Field()
  createdAt!: Date;
}
