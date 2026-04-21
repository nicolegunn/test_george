// src/recipes/handler.test.ts — Unit tests for Recipe Lambda handler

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

import { handler } from './handler';

function makeEvent(overrides: Partial<APIGatewayProxyEvent> & { httpMethod: string }): APIGatewayProxyEvent {
  return {
    httpMethod: overrides.httpMethod,
    body: overrides.body ?? null,
    headers: {},
    multiValueHeaders: {},
    isBase64Encoded: false,
    path: overrides.path ?? '/recipes',
    pathParameters: overrides.pathParameters ?? null,
    queryStringParameters: null,
    multiValueQueryStringParameters: null,
    stageVariables: null,
    resource: overrides.resource ?? '/recipes',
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

const sampleRecipe = {
  recipeId: 'r-1',
  userId: 'user-123',
  name: 'Pasta',
  ingredients: [{ name: 'Spaghetti', quantity: 200, unit: 'g' }],
  servingSize: 2,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
};

describe('Recipe Lambda handler', () => {
  let mockRepo: any;

  beforeEach(async () => {
    vi.clearAllMocks();
    const mod = await import('../db/repository') as any;
    mockRepo = mod.__mockRepo;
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
      mockRepo.listRecipes.mockResolvedValue([]);
      const event = makeEvent({ httpMethod: 'GET' });
      event.requestContext.authorizer = { principalId: 'user-456' };

      const result = await handler(event);
      expect(result.statusCode).toBe(200);
      expect(mockRepo.listRecipes).toHaveBeenCalled();
    });
  });

  describe('POST /recipes', () => {
    it('creates a recipe and returns 201', async () => {
      mockRepo.createRecipe.mockResolvedValue(sampleRecipe);
      const event = makeEvent({
        httpMethod: 'POST',
        body: JSON.stringify({ name: 'Pasta', ingredients: [{ name: 'Spaghetti', quantity: 200, unit: 'g' }], servingSize: 2 }),
      });

      const result = await handler(event);
      expect(result.statusCode).toBe(201);
      expect(JSON.parse(result.body)).toEqual(sampleRecipe);
    });

    it('returns 400 for validation errors', async () => {
      const event = makeEvent({
        httpMethod: 'POST',
        body: JSON.stringify({ name: '', ingredients: [], servingSize: 0 }),
      });

      const result = await handler(event);
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      expect(body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('GET /recipes', () => {
    it('lists recipes and returns 200', async () => {
      mockRepo.listRecipes.mockResolvedValue([sampleRecipe]);
      const event = makeEvent({ httpMethod: 'GET' });

      const result = await handler(event);
      expect(result.statusCode).toBe(200);
      expect(JSON.parse(result.body)).toEqual([sampleRecipe]);
    });
  });

  describe('GET /recipes/{recipeId}', () => {
    it('returns a single recipe', async () => {
      mockRepo.getRecipe.mockResolvedValue(sampleRecipe);
      const event = makeEvent({
        httpMethod: 'GET',
        pathParameters: { recipeId: 'r-1' },
      });

      const result = await handler(event);
      expect(result.statusCode).toBe(200);
      expect(JSON.parse(result.body)).toEqual(sampleRecipe);
    });

    it('returns 404 when recipe not found', async () => {
      mockRepo.getRecipe.mockResolvedValue(null);
      const event = makeEvent({
        httpMethod: 'GET',
        pathParameters: { recipeId: 'nonexistent' },
      });

      const result = await handler(event);
      expect(result.statusCode).toBe(404);
      expect(JSON.parse(result.body).error.code).toBe('NOT_FOUND');
    });
  });

  describe('PUT /recipes/{recipeId}', () => {
    it('updates a recipe and returns 200', async () => {
      const updated = { ...sampleRecipe, name: 'Updated Pasta' };
      mockRepo.getRecipe.mockResolvedValue(sampleRecipe);
      mockRepo.updateRecipe.mockResolvedValue(updated);
      const event = makeEvent({
        httpMethod: 'PUT',
        pathParameters: { recipeId: 'r-1' },
        body: JSON.stringify({ name: 'Updated Pasta' }),
      });

      const result = await handler(event);
      expect(result.statusCode).toBe(200);
      expect(JSON.parse(result.body).name).toBe('Updated Pasta');
    });

    it('returns 400 for invalid update input', async () => {
      const event = makeEvent({
        httpMethod: 'PUT',
        pathParameters: { recipeId: 'r-1' },
        body: JSON.stringify({ name: '' }),
      });

      const result = await handler(event);
      expect(result.statusCode).toBe(400);
    });
  });

  describe('DELETE /recipes/{recipeId}', () => {
    it('deletes a recipe and returns 204', async () => {
      mockRepo.getRecipe.mockResolvedValue(sampleRecipe);
      mockRepo.deleteRecipe.mockResolvedValue(undefined);
      const event = makeEvent({
        httpMethod: 'DELETE',
        pathParameters: { recipeId: 'r-1' },
      });

      const result = await handler(event);
      expect(result.statusCode).toBe(204);
    });

    it('returns 404 when deleting non-existent recipe', async () => {
      mockRepo.getRecipe.mockResolvedValue(null);
      const event = makeEvent({
        httpMethod: 'DELETE',
        pathParameters: { recipeId: 'nonexistent' },
      });

      const result = await handler(event);
      expect(result.statusCode).toBe(404);
    });
  });

  describe('Prisma P2025 error mapping', () => {
    it('maps Prisma P2025 to 404', async () => {
      mockRepo.getRecipe.mockResolvedValue(sampleRecipe);
      mockRepo.deleteRecipe.mockRejectedValue({ code: 'P2025', message: 'Record not found' });
      const event = makeEvent({
        httpMethod: 'DELETE',
        pathParameters: { recipeId: 'r-1' },
      });

      const result = await handler(event);
      expect(result.statusCode).toBe(404);
      expect(JSON.parse(result.body).error.code).toBe('NOT_FOUND');
    });
  });

  describe('CORS headers', () => {
    it('includes CORS headers in responses', async () => {
      mockRepo.listRecipes.mockResolvedValue([]);
      const event = makeEvent({ httpMethod: 'GET' });

      const result = await handler(event);
      expect(result.headers?.['Access-Control-Allow-Origin']).toBe('*');
      expect(result.headers?.['Access-Control-Allow-Methods']).toContain('GET');
    });

    it('handles OPTIONS preflight', async () => {
      const event = makeEvent({ httpMethod: 'OPTIONS' });

      const result = await handler(event);
      expect(result.statusCode).toBe(200);
      expect(result.headers?.['Access-Control-Allow-Origin']).toBe('*');
    });
  });

  describe('unsupported methods', () => {
    it('returns 405 for PATCH', async () => {
      const event = makeEvent({ httpMethod: 'PATCH' });

      const result = await handler(event);
      expect(result.statusCode).toBe(405);
    });
  });

  describe('error handling', () => {
    it('returns 500 for unexpected errors', async () => {
      mockRepo.listRecipes.mockRejectedValue(new Error('DB connection failed'));
      const event = makeEvent({ httpMethod: 'GET' });

      const result = await handler(event);
      expect(result.statusCode).toBe(500);
      expect(JSON.parse(result.body).error.code).toBe('INTERNAL_ERROR');
    });
  });
});
