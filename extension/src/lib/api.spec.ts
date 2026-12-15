import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createJobPosting, GraphQLError } from './api';

/**
 * The error payloads below are copied verbatim from the real running API
 * (Nest + Apollo), not invented. That matters: Apollo maps 401/403 to
 * UNAUTHENTICATED/FORBIDDEN but has NO mapping for 409, so a ConflictException
 * arrives as code INTERNAL_SERVER_ERROR with the real status tucked into
 * `extensions.status`. Detecting duplicates by `code` would misclassify every
 * one of them as a generic server error.
 */

const INPUT = { title: 'Dev', url: 'https://example.com/j/1', coinReward: 50 };

const jsonResponse = (body: unknown, status = 200) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }) as Response;

const mockFetch = (impl: () => Promise<Response>) => {
  vi.stubGlobal('fetch', vi.fn(impl));
};

describe('createJobPosting', () => {
  beforeEach(() => vi.unstubAllGlobals());
  afterEach(() => vi.unstubAllGlobals());

  it('returns the created posting on success', async () => {
    mockFetch(async () =>
      jsonResponse({
        data: {
          createJobPosting: {
            id: 'job-1',
            title: 'Dev',
            company: null,
            location: null,
            url: INPUT.url,
            status: 'SAVED',
            coinReward: 50,
          },
        },
      }),
    );

    const created = await createJobPosting(INPUT, 'tok');
    expect(created.id).toBe('job-1');
    expect(created.coinReward).toBe(50);
  });

  it('sends the bearer token', async () => {
    mockFetch(async () =>
      jsonResponse({ data: { createJobPosting: { id: 'x', coinReward: 50 } } }),
    );
    await createJobPosting(INPUT, 'my-token');
    const [, init] = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(init.headers.Authorization).toBe('Bearer my-token');
  });

  it('flags a duplicate from the REAL 409 shape, despite code being INTERNAL_SERVER_ERROR', async () => {
    mockFetch(async () =>
      jsonResponse({
        errors: [
          {
            message: 'You have already saved this job posting',
            extensions: {
              code: 'INTERNAL_SERVER_ERROR',
              status: 409,
              originalError: {
                message: 'You have already saved this job posting',
                error: 'Conflict',
                statusCode: 409,
              },
            },
          },
        ],
      }),
    );

    const error = await createJobPosting(INPUT, 'tok').catch((e) => e);
    expect(error).toBeInstanceOf(GraphQLError);
    expect(error.duplicate).toBe(true);
    expect(error.unauthenticated).toBe(false);
  });

  it('still detects a duplicate when only originalError carries the status', async () => {
    mockFetch(async () =>
      jsonResponse({
        errors: [
          {
            message: 'dup',
            extensions: {
              code: 'INTERNAL_SERVER_ERROR',
              originalError: { statusCode: 409 },
            },
          },
        ],
      }),
    );
    const error = await createJobPosting(INPUT, 'tok').catch((e) => e);
    expect(error.duplicate).toBe(true);
  });

  it('flags the REAL auth-failure shape as unauthenticated, not duplicate', async () => {
    mockFetch(async () =>
      jsonResponse({
        errors: [
          {
            message: 'Invalid or expired token',
            extensions: {
              code: 'UNAUTHENTICATED',
              originalError: {
                message: 'Invalid or expired token',
                error: 'Unauthorized',
                statusCode: 401,
              },
            },
          },
        ],
      }),
    );

    const error = await createJobPosting(INPUT, 'tok').catch((e) => e);
    expect(error.unauthenticated).toBe(true);
    expect(error.duplicate).toBe(false);
  });

  it('does not mistake a genuine server error for a duplicate', async () => {
    mockFetch(async () =>
      jsonResponse({
        errors: [
          {
            message: 'boom',
            extensions: {
              code: 'INTERNAL_SERVER_ERROR',
              status: 500,
              originalError: { statusCode: 500 },
            },
          },
        ],
      }),
    );

    const error = await createJobPosting(INPUT, 'tok').catch((e) => e);
    expect(error.duplicate).toBe(false);
    expect(error.unauthenticated).toBe(false);
  });

  it('reports an unreachable API rather than throwing a raw network error', async () => {
    mockFetch(async () => {
      throw new TypeError('Failed to fetch');
    });
    const error = await createJobPosting(INPUT, 'tok').catch((e) => e);
    expect(error).toBeInstanceOf(GraphQLError);
    expect(error.message).toMatch(/Could not reach the API/);
  });
});
