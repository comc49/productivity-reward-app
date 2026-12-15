import { gql } from 'apollo-angular';
import { TypedDocumentNode } from '@apollo/client/core';
import {
  JobPosting,
  JobStatus,
  CreateJobPostingInput,
} from '../models/job-posting.model';

export interface GetJobPostingsResult {
  jobPostings: JobPosting[];
  coinBalance: number;
}

// Fetches the wallet balance alongside the postings so the top bar is correct on
// first paint — same one-round-trip trick GET_TASKS uses.
export const GET_JOB_POSTINGS: TypedDocumentNode<
  GetJobPostingsResult,
  Record<string, never>
> = gql`
  query GetJobPostingsAndBalance {
    jobPostings {
      id
      title
      company
      location
      url
      description
      status
      coinReward
      coinsAwarded
      appliedAt
      createdAt
    }
    coinBalance
  }
`;

export interface UpdateJobStatusResult {
  updateJobStatus: Pick<
    JobPosting,
    'id' | 'status' | 'coinReward' | 'coinsAwarded' | 'appliedAt'
  >;
}

// `coinsAwarded` is selected deliberately: comparing it against the pre-mutation
// value is the only way to know whether THIS call actually paid out.
export const UPDATE_JOB_STATUS: TypedDocumentNode<
  UpdateJobStatusResult,
  { id: string; status: JobStatus }
> = gql`
  mutation UpdateJobStatus($id: ID!, $status: JobStatus!) {
    updateJobStatus(id: $id, status: $status) {
      id
      status
      coinReward
      coinsAwarded
      appliedAt
    }
  }
`;

export interface CreateJobPostingResult {
  createJobPosting: JobPosting;
}

export const CREATE_JOB_POSTING: TypedDocumentNode<
  CreateJobPostingResult,
  { input: CreateJobPostingInput }
> = gql`
  mutation CreateJobPosting($input: CreateJobPostingInput!) {
    createJobPosting(input: $input) {
      id
      title
      company
      location
      url
      description
      status
      coinReward
      coinsAwarded
      appliedAt
      createdAt
    }
  }
`;

export interface DeleteJobPostingResult {
  deleteJobPosting: Pick<JobPosting, 'id'>;
}

export const DELETE_JOB_POSTING: TypedDocumentNode<
  DeleteJobPostingResult,
  { id: string }
> = gql`
  mutation DeleteJobPosting($id: ID!) {
    deleteJobPosting(id: $id) {
      id
    }
  }
`;
