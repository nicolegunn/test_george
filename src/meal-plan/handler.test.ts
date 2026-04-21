// src/meal-plan/handler.test.ts — Unit tests for Meal Plan Lambda handler

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { APIGatewayProxyEvent } from 'aws-lambda';

// Mock the repository module before importing handler
vi.mock('../db/repository', () => {
  const mockRepo = {
    createRecipe: vi.fn(),
    getRecipe: vi.fn(),
    listRecipes: vi.fn(),
    updateRecipe: vi.fn(),
    deleteRecipe: vi.fn(),
    getMealPlanEntries: vi.fn(),
    upsertMealPlanEntry: vi.fn(),
    deleteMealPlanEntry: vi.fn(),
    getCheckedItems: vi.fn(),
    upsertCheckedItem: vi.fn(),
    resetCheckedItems: vi.fn(),
  };
  return {
    getPrismaClient: vi.fn(),
    PrismaRepository: vi.fn(() => mockRepo),
    __mockRepo: mockRepo,
  };
});

import { handler, getCurrentWeekKey } from './handler';

function makeEvent(overrides: Partial<APIGatewayProxyEvent> & { httpMethod: string }): APIGatewayProxyEvent {
  return {
    httpMethod: overrides.httpMethod,
    body: overrides.body ?? null,
    headers: {},
    multiValueHeaders: {},
    isBase64Encoded: false,
    path: overrides.path ?? '/meal-plan',
    pathParameters: overrides.pathParameters ?? null,
    queryStringParameters: overrides.queryStringParameters ?? null,
    multiValueQueryStringParameters: null,
    stageVariables: null,
    resource: overrides.resource ?? '/meal-plan',
    requestContext: {
      authorizer: { userId: 'user-123' },
      accountId: '',
      apiId: '',
      httpMethod: overrides.httpMethod,
      identity: {} as any,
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

const sampleEntry = {
  userId: 'user-123',
  weekKey: '2025-W28',
  day: 'monday' as const,
  slot: 'lunch' as const,
  recipeId: 'r-1',
  recipeName: 'Pasta',
  servingSize: 2,
};

describe('Meal Plan Lambda handler', () => {
  let mockRepo: any;

  beforeEach(async () => {
    vi.clearAllMocks();
    const mod = await import('../db/repository') as any;
    mockRepo = mod.__mockRepo;
  });

  describe('getCurrentWeekKey', () => {
    it('returns ISO week format for a known date', () => {
      // 2025-07-14 is a Monday in week 29
      const result = getCurrentWeekKey(new Date('2025-07-14T12:00:00Z'));
      expect(result).toBe('2025-W29');
    });

    it('handles Sunday correctly (belongs to previous ISO week)', () => {
      // 2025-07-13 is a Sunday, still in week 28
      const result = getCurrentWeekKey(new Date('2025-07-13T12:00:00Z'));
      expect(result).toBe('2025-W28');
    });

    it('handles year boundary (week 1 of new year)', () => {
      // 2024-12-30 is a Monday in ISO week 1 of 2025
      const result = getCurrentWeekKey(new Date('2024-12-30T12:00:00Z'));
      expect(result).toBe('2025-W01');
    });
  });

  describe('userId extraction', () => {
    it('returns 401 when authorizer context is missing', async () => {
      const event = makeEvent({ httpMethod: 'GET' });
      event.requestContext.authorizer = null;

      const result = await handler(event);
      expect(result.statusCode).toBe(401);
      expect(JSON.parse(result.body).error.code).toBe('UNAUTHORIZED');
    });

    it('extracts userId from principalId as fallback', async () => {
      mockRepo.getMealPlanEntries.mockResolvedValue([]);
      const event = makeEvent({
        httpMethod: 'GET',
        queryStringParameters: { weekKey: '2025-W28' },
      });
      event.requestContext.authorizer = { principalId: 'user-456' };

      const result = await handler(event);
      expect(result.statusCode).toBe(200);
      expect(mockRepo.getMealPlanEntries).toHaveBeenCalledWith('user-456', '2025-W28');
    });
  });

  describe('GET /meal-plan', () => {
    it('returns meal plan for the specified weekKey', async () => {
      mockRepo.getMealPlanEntries.mockResolvedValue([sampleEntry]);
      const event = makeEvent({
        httpMethod: 'GET',
        queryStringParameters: { weekKey: '2025-W28' },
      });

      const result = await handler(event);
      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body);
      expect(body.weekKey).toBe('2025-W28');
      expect(body.entries).toEqual([sampleEntry]);
    });

    it('uses current week when no weekKey query param', async () => {
      mockRepo.getMealPlanEntries.mockResolvedValue([]);
      const event = makeEvent({ httpMethod: 'GET' });

      const result = await handler(event);
      expect(result.statusCode).toBe(200);
      // Should have called with some weekKey (current week)
      expect(mockRepo.getMealPlanEntries).toHaveBeenCalledWith('user-123', expect.stringMatching(/^\d{4}-W\d{2}$/));
    });
  });

  describe('PUT /meal-plan/{day}/{slot}', () => {
    it('assigns a recipe to a meal slot and returns 200', async () => {
      mockRepo.getRecipe.mockResolvedValue({ recipeId: 'r-1', name: 'Pasta' });
      mockRepo.upsertMealPlanEntry.mockResolvedValue(sampleEntry);
      const event = makeEvent({
        httpMethod: 'PUT',
        pathParameters: { day: 'monday', slot: 'lunch' },
        queryStringParameters: { weekKey: '2025-W28' },
        body: JSON.stringify({ recipeId: 'r-1', servingSize: 2 }),
      });

      const result = await handler(event);
      expect(result.statusCode).toBe(200);
      expect(JSON.parse(result.body)).toEqual(sampleEntry);
    });

    it('returns 400 for invalid day', async () => {
      const event = makeEvent({
        httpMethod: 'PUT',
        pathParameters: { day: 'funday', slot: 'lunch' },
        queryStringParameters: { weekKey: '2025-W28' },
        body: JSON.stringify({ recipeId: 'r-1', servingSize: 2 }),
      });

      const result = await handler(event);
      expect(result.statusCode).toBe(400);
      expect(JSON.parse(result.body).error.field).toBe('day');
    });

    it('returns 400 for invalid slot', async () => {
      const event = makeEvent({
        httpMethod: 'PUT',
        pathParameters: { day: 'monday', slot: 'brunch' },
        queryStringParameters: { weekKey: '2025-W28' },
        body: JSON.stringify({ recipeId: 'r-1', servingSize: 2 }),
      });

      const result = await handler(event);
      expect(result.statusCode).toBe(400);
      expect(JSON.parse(result.body).error.field).toBe('slot');
    });

    it('returns 400 for invalid serving size', async () => {
      const event = makeEvent({
        httpMethod: 'PUT',
        pathParameters: { day: 'monday', slot: 'lunch' },
        queryStringParameters: { weekKey: '2025-W28' },
        body: JSON.stringify({ recipeId: 'r-1', servingSize: 0 }),
      });

      const result = await handler(event);
      expect(result.statusCode).toBe(400);
      expect(JSON.parse(result.body).error.field).toBe('servingSize');
    });

    it('returns 422 when recipe does not exist', async () => {
      mockRepo.getRecipe.mockResolvedValue(null);
      const event = makeEvent({
        httpMethod: 'PUT',
        pathParameters: { day: 'monday', slot: 'lunch' },
        queryStringParameters: { weekKey: '2025-W28' },
        body: JSON.stringify({ recipeId: 'nonexistent', servingSize: 2 }),
      });

      const result = await handler(event);
      expect(result.statusCode).toBe(422);
      expect(JSON.parse(result.body).error.code).toBe('INVALID_REFERENCE');
    });
  });

  describe('DELETE /meal-plan/{day}/{slot}', () => {
    it('clears a meal slot and returns 204', async () => {
      mockRepo.deleteMealPlanEntry.mockResolvedValue(undefined);
      const event = makeEvent({
        httpMethod: 'DELETE',
        pathParameters: { day: 'monday', slot: 'lunch' },
        queryStringParameters: { weekKey: '2025-W28' },
      });

      const result = await handler(event);
      expect(result.statusCode).toBe(204);
    });

    it('returns 404 when clearing a non-existent slot (Prisma P2025)', async () => {
      mockRepo.deleteMealPlanEntry.mockRejectedValue({ code: 'P2025', message: 'Record not found' });
      const event = makeEvent({
        httpMethod: 'DELETE',
        pathParameters: { day: 'monday', slot: 'lunch' },
        queryStringParameters: { weekKey: '2025-W28' },
      });

      const result = await handler(event);
      expect(result.statusCode).toBe(404);
      expect(JSON.parse(result.body).error.code).toBe('NOT_FOUND');
    });
  });

  describe('CORS headers', () => {
    it('includes CORS headers in responses', async () => {
      mockRepo.getMealPlanEntries.mockResolvedValue([]);
      const event = makeEvent({
        httpMethod: 'GET',
        queryStringParameters: { weekKey: '2025-W28' },
      });

      const result = await handler(event);
      expect(result.headers?.['Access-Control-Allow-Origin']).toBe('*');
      expect(result.headers?.['Access-Control-Allow-Methods']).toContain('PUT');
    });

    it('handles OPTIONS preflight', async () => {
      const event = makeEvent({ httpMethod: 'OPTIONS' });

      const result = await handler(event);
      expect(result.statusCode).toBe(200);
      expect(result.headers?.['Access-Control-Allow-Origin']).toBe('*');
    });
  });

  describe('unsupported methods', () => {
    it('returns 405 for POST on /meal-plan', async () => {
      const event = makeEvent({ httpMethod: 'POST' });

      const result = await handler(event);
      expect(result.statusCode).toBe(405);
    });
  });

  describe('error handling', () => {
    it('returns 500 for unexpected errors', async () => {
      mockRepo.getMealPlanEntries.mockRejectedValue(new Error('DB connection failed'));
      const event = makeEvent({
        httpMethod: 'GET',
        queryStringParameters: { weekKey: '2025-W28' },
      });

      const result = await handler(event);
      expect(result.statusCode).toBe(500);
      expect(JSON.parse(result.body).error.code).toBe('INTERNAL_ERROR');
    });
  });
});
