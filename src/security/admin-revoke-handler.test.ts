// src/security/admin-revoke-handler.test.ts — Unit tests for admin API key revocation endpoint

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { APIGatewayProxyEvent } from 'aws-lambda';

// Mock the DynamoDB SDK before importing the handler
const { mockSend } = vi.hoisted(() => {
  const mockSend = vi.fn();
  return { mockSend };
});

vi.mock('@aws-sdk/client-dynamodb', () => ({
  DynamoDBClient: vi.fn().mockImplementation(() => ({})),
}));
vi.mock('@aws-sdk/lib-dynamodb', () => ({
  DynamoDBDocumentClient: {
    from: vi.fn().mockReturnValue({ send: mockSend }),
  },
  QueryCommand: vi.fn().mockImplementation((input: unknown) => ({ _type: 'Query', input })),
  DeleteCommand: vi.fn().mockImplementation((input: unknown) => ({ _type: 'Delete', input })),
}));

import { handler } from './admin-revoke-handler';

function makeEvent(overrides: Partial<APIGatewayProxyEvent> = {}): APIGatewayProxyEvent {
  return {
    httpMethod: 'POST',
    path: '/admin/api-keys/target-user-123/revoke',
    pathParameters: { userId: 'target-user-123' },
    headers: {},
    multiValueHeaders: {},
    queryStringParameters: null,
    multiValueQueryStringParameters: null,
    body: null,
    isBase64Encoded: false,
    stageVariables: null,
    resource: '',
    requestContext: {
      authorizer: {
        userId: 'admin-user-1',
        principalId: 'admin-user-1',
        role: 'admin',
      },
      accountId: '',
      apiId: '',
      httpMethod: 'POST',
      identity: {} as never,
      path: '',
      protocol: '',
      requestId: '',
      requestTimeEpoch: 0,
      resourceId: '',
      resourcePath: '',
      stage: '',
    },
    ...overrides,
  } as APIGatewayProxyEvent;
}

describe('admin-revoke-handler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns 200 with CORS headers on OPTIONS preflight', async () => {
    const event = makeEvent({ httpMethod: 'OPTIONS' });
    const result = await handler(event);

    expect(result.statusCode).toBe(200);
    expect(result.headers).toMatchObject({
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST,OPTIONS',
    });
  });

  it('returns 401 when no authorizer context is present', async () => {
    const event = makeEvent({
      requestContext: {
        ...makeEvent().requestContext,
        authorizer: null,
      },
    });
    const result = await handler(event);

    expect(result.statusCode).toBe(401);
    const body = JSON.parse(result.body);
    expect(body.error.code).toBe('UNAUTHORIZED');
  });

  it('returns 401 when authorizer has no userId or principalId', async () => {
    const event = makeEvent({
      requestContext: {
        ...makeEvent().requestContext,
        authorizer: { role: 'user' },
      },
    });
    const result = await handler(event);

    expect(result.statusCode).toBe(401);
  });

  it('returns 403 when caller is authenticated but not admin', async () => {
    const event = makeEvent({
      requestContext: {
        ...makeEvent().requestContext,
        authorizer: {
          userId: 'regular-user',
          principalId: 'regular-user',
          role: 'user',
        },
      },
    });
    const result = await handler(event);

    expect(result.statusCode).toBe(403);
    const body = JSON.parse(result.body);
    expect(body.error.code).toBe('FORBIDDEN');
  });

  it('returns 400 when userId path parameter is missing', async () => {
    const event = makeEvent({ pathParameters: {} });
    const result = await handler(event);

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body);
    expect(body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns 200 and deletes all keys for the target user', async () => {
    // Query returns 2 keys
    mockSend.mockResolvedValueOnce({
      Items: [{ apiKey: 'key-aaa' }, { apiKey: 'key-bbb' }],
    });
    // Two delete calls succeed
    mockSend.mockResolvedValueOnce({});
    mockSend.mockResolvedValueOnce({});

    const event = makeEvent();
    const result = await handler(event);

    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body);
    expect(body.revokedCount).toBe(2);
    expect(body.message).toContain('target-user-123');
    // 1 query + 2 deletes
    expect(mockSend).toHaveBeenCalledTimes(3);
  });

  it('returns 200 with revokedCount 0 when user has no keys', async () => {
    mockSend.mockResolvedValueOnce({ Items: [] });

    const event = makeEvent();
    const result = await handler(event);

    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body);
    expect(body.revokedCount).toBe(0);
    // Only the query call
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it('returns 500 when DynamoDB throws an error', async () => {
    mockSend.mockRejectedValueOnce(new Error('DynamoDB unavailable'));

    const event = makeEvent();
    const result = await handler(event);

    expect(result.statusCode).toBe(500);
    const body = JSON.parse(result.body);
    expect(body.error.code).toBe('INTERNAL_ERROR');
  });
});
