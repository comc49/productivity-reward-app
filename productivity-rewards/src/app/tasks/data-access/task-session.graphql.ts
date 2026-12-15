import { gql } from 'apollo-angular';
import { TypedDocumentNode } from '@apollo/client/core';
import {
  TaskKind,
  TaskSession,
  TaskSessionClaim,
} from '../models/task-session.model';

const SESSION_FIELDS = `
  id
  kind
  taskId
  title
  coins
  startedAt
  endsAt
`;

export interface GetActiveTaskSessionResult {
  activeTaskSession: TaskSession | null;
}

export const GET_ACTIVE_TASK_SESSION: TypedDocumentNode<
  GetActiveTaskSessionResult,
  Record<string, never>
> = gql`
  query GetActiveTaskSession {
    activeTaskSession {
      ${SESSION_FIELDS}
    }
  }
`;

export interface StartTaskResult {
  startTask: TaskSession;
}

export const START_TASK: TypedDocumentNode<
  StartTaskResult,
  { kind: TaskKind; taskId: string }
> = gql`
  mutation StartTask($kind: TaskKind!, $taskId: ID!) {
    startTask(kind: $kind, taskId: $taskId) {
      ${SESSION_FIELDS}
    }
  }
`;

export interface CancelTaskResult {
  cancelTask: Pick<TaskSession, 'id'>;
}

export const CANCEL_TASK: TypedDocumentNode<
  CancelTaskResult,
  Record<string, never>
> = gql`
  mutation CancelTask {
    cancelTask {
      id
    }
  }
`;

export interface ClaimTaskResult {
  claimTask: TaskSessionClaim;
}

export const CLAIM_TASK: TypedDocumentNode<
  ClaimTaskResult,
  Record<string, never>
> = gql`
  mutation ClaimTask {
    claimTask {
      kind
      taskId
      coinsAwarded
      coinBalance
      completedDate
    }
  }
`;
