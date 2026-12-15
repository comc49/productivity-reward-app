import { Field, ID, InputType, Int } from '@nestjs/graphql';

@InputType()
export class UpdateJobPostingInput {
  @Field(() => ID)
  id!: string;

  @Field({ nullable: true })
  title?: string;

  @Field({ nullable: true })
  company?: string;

  @Field({ nullable: true })
  location?: string;

  @Field({ nullable: true })
  url?: string;

  @Field({ nullable: true })
  description?: string;

  @Field(() => Int, { nullable: true })
  coinReward?: number;
}
