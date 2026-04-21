// src/grocery-list/handler.test.ts — Unit tests for Grocery List Lambda handler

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
    path: overrides.path ?? '/grocery-list',
    pathParameters: overrides.pathParameters ?? null,
    queryStringParameters: overrides.queryStringParameters ?? null,
    multiValueQueryStringParameters: null,
    stageVariables: null,
    resource: overrides.resource ?? '/grocery-list',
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

const sampleGroceryList = {
  weekKey: '2025-W28',
  items: [
    { itemKey: 'spaghetti#g', name: 'spaghetti', quantity: 400, unit: 'g', checked: false },
    { itemKey: 'tomato sauce#ml', name: 'tomato sauce', quantity: 200, unit: 'ml', checked: true },
  ],
};

describe('Grocery List Lambda handler', () => {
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
      mockRepo.getMealPlanEntries.mockResolvedValue([]);
      mockRepo.getCheckedItems.mockResolvedValue([]);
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

  describe('GET /grocery-list', () => {
    it('returns grocery list for the specified weekKey', async () => {
      mockRepo.getMealPlanEntries.mockResolvedValue([
        { recipeId: 'r-1', servingSize: 2 },
      ]);
      mockRepo.getRecipe.mockResolvedValue({
        recipeId: 'r-1',
        servingSize: 2,
        ingredients: [{ name: 'Spaghetti', quantity: 400, unit: 'g' }],
      });
      mockRepo.getCheckedItems.mockResolvedValue([]);
      const event = makeEvent({
        httpMethod: 'GET',
        queryStringParameters: { weekKey: '2025-W28' },
      });

      const result = await handler(event);
      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body);
      expect(body.weekKey).toBe('2025-W28');
      expect(body.items).toHaveLength(1);
      expect(body.items[0].name).toBe('spaghetti');
    });

    it('uses current week when no weekKey query param', async () => {
      mockRepo.getMealPlanEntries.mockResolvedValue([]);
      mockRepo.getCheckedItems.mockResolvedValue([]);
      const event = makeEvent({ httpMethod: 'GET' });

      const result = await handler(event);
      expect(result.statusCode).toBe(200);
      expect(mockRepo.getMealPlanEntries).toHaveBeenCalledWith('user-123', expect.stringMatching(/^\d{4}-W\d{2}$/));
    });

    it('returns empty items for empty meal plan', async () => {
      mockRepo.getMealPlanEntries.mockResolvedValue([]);
      mockRepo.getCheckedItems.mockResolvedValue([]);
      const event = makeEvent({
        httpMethod: 'GET',
        queryStringParameters: { weekKey: '2025-W28' },
      });

      const result = await handler(event);
      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body);
      expect(body.items).toEqual([]);
    });
  });

  describe('PATCH /grocery-list/items/{itemKey}/check', () => {
    it('marks an item as checked and returns 200', async () => {
      mockRepo.upsertCheckedItem.mockResolvedValue(undefined);
      const event = makeEvent({
        httpMethod: 'PATCH',
        pathParameters: { itemKey: 'spaghetti#g' },
        queryStringParameters: { weekKey: '2025-W28' },
        body: JSON.stringify({ checked: true }),
      });

      const result = await handler(event);
      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body);
      expect(body.itemKey).toBe('spaghetti#g');
      expect(body.checked).toBe(true);
      expect(mockRepo.upsertCheckedItem).toHaveBeenCalledWith('user-123', '2025-W28', 'spaghetti#g', true);
    });

    it('marks an item as unchecked and returns 200', async () => {
      mockRepo.upsertCheckedItem.mockResolvedValue(undefined);
      const event = makeEvent({
        httpMethod: 'PATCH',
        pathParameters: { itemKey: 'spaghetti#g' },
        queryStringParameters: { weekKey: '2025-W28' },
        body: JSON.stringify({ checked: false }),
      });

      const result = await handler(event);
      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body);
      expect(body.checked).toBe(false);
    });

    it('returns 400 when checked field is missing', async () => {
      const event = makeEvent({
        httpMethod: 'PATCH',
        pathParameters: { itemKey: 'spaghetti#g' },
        queryStringParameters: { weekKey: '2025-W28' },
        body: JSON.stringify({}),
      });

      const result = await handler(event);
      expect(result.statusCode).toBe(400);
      expect(JSON.parse(result.body).error.field).toBe('checked');
    });

    it('returns 400 when checked field is not a boolean', async () => {
      const event = makeEvent({
        httpMethod: 'PATCH',
        pathParameters: { itemKey: 'spaghetti#g' },
        queryStringParameters: { weekKey: '2025-W28' },
        body: JSON.stringify({ checked: 'yes' }),
      });

      const result = await handler(event);
      expect(result.statusCode).toBe(400);
      expect(JSON.parse(result.body).error.code).toBe('VALIDATION_ERROR');
    });

    it('uses current week when no weekKey query param', async () => {
      mockRepo.upsertCheckedItem.mockResolvedValue(undefined);
      const event = makeEvent({
        httpMethod: 'PATCH',
        pathParameters: { itemKey: 'spaghetti#g' },
        body: JSON.stringify({ checked: true }),
      });

      const result = await handler(event);
      expect(result.statusCode).toBe(200);
      expect(mockRepo.upsertCheckedItem).toHaveBeenCalledWith(
        'user-123',
        expect.stringMatching(/^\d{4}-W\d{2}$/),
        'spaghetti#g',
        true,
      );
    });
  });

  describe('POST /grocery-list/reset', () => {
    it('resets all checked items and returns 200', async () => {
      mockRepo.resetCheckedItems.mockResolvedValue(undefined);
      const event = makeEvent({
        httpMethod: 'POST',
        queryStringParameters: { weekKey: '2025-W28' },
      });

      const result = await handler(event);
      expect(result.statusCode).toBe(200);
      expect(JSON.parse(result.body).message).toBe('Grocery list reset');
      expect(mockRepo.resetCheckedItems).toHaveBeenCalledWith('user-123', '2025-W28');
    });

    it('uses current week when no weekKey query param', async () => {
      mockRepo.resetCheckedItems.mockResolvedValue(undefined);
      const event = makeEvent({ httpMethod: 'POST' });

      const result = await handler(event);
      expect(result.statusCode).toBe(200);
      expect(mockRepo.resetCheckedItems).toHaveBeenCalledWith(
        'user-123',
        expect.stringMatching(/^\d{4}-W\d{2}$/),
      );
    });
  });

  describe('CORS headers', () => {
    it('includes CORS headers in responses', async () => {
      mockRepo.getMealPlanEntries.mockResolvedValue([]);
      mockRepo.getCheckedItems.mockResolvedValue([]);
      const event = makeEvent({
        httpMethod: 'GET',
        queryStringParameters: { weekKey: '2025-W28' },
      });

      const result = await handler(event);
      expect(result.headers?.['Access-Control-Allow-Origin']).toBe('*');
      expect(result.headers?.['Access-Control-Allow-Methods']).toContain('PATCH');
    });

    it('handles OPTIONS preflight', async () => {
      const event = makeEvent({ httpMethod: 'OPTIONS' });

      const result = await handler(event);
      expect(result.statusCode).toBe(200);
      expect(result.headers?.['Access-Control-Allow-Origin']).toBe('*');
    });
  });

  describe('unsupported methods', () => {
    it('returns 405 for DELETE', async () => {
      const event = makeEvent({ httpMethod: 'DELETE' });

      const result = await handler(event);
      expect(result.statusCode).toBe(405);
    });

    it('returns 405 for PUT', async () => {
      const event = makeEvent({ httpMethod: 'PUT' });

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

    it('maps Prisma P2025 to 404', async () => {
      mockRepo.upsertCheckedItem.mockRejectedValue({ code: 'P2025', message: 'Record not found' });
      const event = makeEvent({
        httpMethod: 'PATCH',
        pathParameters: { itemKey: 'nonexistent#g' },
        queryStringParameters: { weekKey: '2025-W28' },
        body: JSON.stringify({ checked: true }),
      });

      const result = await handler(event);
      expect(result.statusCode).toBe(404);
      expect(JSON.parse(result.body).error.code).toBe('NOT_FOUND');
    });
  });
});
