import { GRAPHQL_ENDPOINT } from './config';
import type { CreateJobPostingInput } from './types';

/** Minimal GraphQL-over-HTTP client — not worth a dependency for one mutation. */

const CREATE_JOB_POSTING = /* GraphQL */ `
  mutation CreateJobPosting($input: CreateJobPostingInput!) {
    createJobPosting(input: $input) {
      id
      title
      company
      location
      url
      status
      coinReward
    }
  }
`;

export interface CreatedJobPosting {
  id: string;
  title: string;
  company: string | null;
  location: string | null;
  url: string;
  status: string;
  coinReward: number;
}

export class GraphQLError extends Error {
  constructor(
    message: string,
    /** True when the API rejected our token — the user must re-auth. */
    readonly unauthenticated = false,
  ) {
    super(message);
    this.name = 'GraphQLError';
  }
}

interface GraphQLResponse<T> {
  data?: T;
  errors?: Array<{ message: string; extensions?: { code?: string } }>;
}

export async function createJobPosting(
  input: CreateJobPostingInput,
  token: string,
): Promise<CreatedJobPosting> {
  let response: Response;
  try {
    response = await fetch(GRAPHQL_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        query: CREATE_JOB_POSTING,
        variables: { input },
      }),
    });
  } catch (cause) {
    // Network-level failure: API down, DNS, CORS preflight rejected, ...
    throw new GraphQLError(
      `Could not reach the API at ${GRAPHQL_ENDPOINT}. Is it running?`,
    );
  }

  if (response.status === 401 || response.status === 403) {
    throw new GraphQLError('Your session has expired.', true);
  }

  if (!response.ok) {
    throw new GraphQLError(`API returned HTTP ${response.status}.`);
  }

  let body: GraphQLResponse<{ createJobPosting: CreatedJobPosting }>;
  try {
    body = await response.json();
  } catch {
    throw new GraphQLError('API returned a malformed response.');
  }

  if (body.errors?.length) {
    const first = body.errors[0];
    const code = first.extensions?.code;
    const unauthenticated = code === 'UNAUTHENTICATED' || code === 'FORBIDDEN';
    throw new GraphQLError(first.message || 'The API rejected the request.', unauthenticated);
  }

  if (!body.data?.createJobPosting) {
    throw new GraphQLError('API returned no job posting.');
  }

  return body.data.createJobPosting;
}
