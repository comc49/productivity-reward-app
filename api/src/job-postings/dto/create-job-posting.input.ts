import { Field, InputType, Int } from '@nestjs/graphql';

@InputType()
export class CreateJobPostingInput {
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

  @Field(() => Int, { nullable: true })
  coinReward?: number;
}
