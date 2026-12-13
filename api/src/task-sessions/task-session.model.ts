import { Field, ID, Int, ObjectType, registerEnumType } from '@nestjs/graphql';

export enum TaskKind {
  TASK = 'TASK',
  DAILY_TASK = 'DAILY_TASK',
}

registerEnumType(TaskKind, {
  name: 'TaskKind',
  description: 'Which list a timed task comes from',
});

@ObjectType({
  description:
    'The task the user is currently working on. 1 coin = 1 minute of work.',
})
export class TaskSession {
  @Field(() => ID)
  id!: string;

  @Field(() => TaskKind)
  kind!: TaskKind;

  @Field(() => ID, {
    description: 'ID of the Task or DailyTask being worked on',
  })
  taskId!: string;

  @Field()
  title!: string;

  @Field(() => Int, { description: 'Coins paid out when the timer is done' })
  coins!: number;

  @Field()
  startedAt!: Date;

  @Field({ description: 'When the timer is done and the coins can be claimed' })
  endsAt!: Date;
}

@ObjectType()
export class TaskSessionClaim {
  @Field(() => TaskKind)
  kind!: TaskKind;

  @Field(() => ID)
  taskId!: string;

  @Field(() => Int)
  coinsAwarded!: number;

  @Field(() => Int)
  coinBalance!: number;

  @Field({
    nullable: true,
    description: 'For daily tasks: the date (YYYY-MM-DD, UTC) it was completed',
  })
  completedDate?: string;
}
