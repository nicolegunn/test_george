// src/grocery-list/handler.ts — Lambda handler for Grocery List operations

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { PrismaRepository, getPrismaClient } from '../db/repository';
import { createGroceryListService } from './service';
import { ValidationError, NotFoundError } from '../errors';
import { getCurrentWeekKey } from '../meal-plan/handler';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization',
  'Access-Control-Allow-Methods': 'GET,PATCH,POST,OPTIONS',
};

function jsonResponse(statusCode: number, body: unknown): APIGatewayProxyResult {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
    body: JSON.stringify(body),
  };
}

function extractUserId(event: APIGatewayProxyEvent): string | null {
  return (
    event.requestContext.authorizer?.userId ??
    event.requestContext.authorizer?.principalId ??
    null
  );
}

function isPrismaNotFound(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code: string }).code === 'P2025'
  );
}

function handleError(err: unknown): APIGatewayProxyResult {
  if (err instanceof ValidationError) {
    const first = err.errors[0];
    return jsonResponse(400, {
      error: { code: first.code, message: first.message, field: first.field },
    });
  }

  if (err instanceof NotFoundError) {
    return jsonResponse(404, {
      error: { code: err.code, message: err.message },
    });
  }

  if (isPrismaNotFound(err)) {
    return jsonResponse(404, {
      error: { code: 'NOT_FOUND', message: 'Resource not found' },
    });
  }

  console.error('Unhandled error', err);
  return jsonResponse(500, {
    error: { code: 'INTERNAL_ERROR', message: 'Internal server error' },
  });
}

export async function handler(event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> {
  if (event.httpMethod === 'OPTIONS') {
    return jsonResponse(200, {});
  }

  const userId = extractUserId(event);
  if (!userId) {
    return jsonResponse(401, {
      error: { code: 'UNAUTHORIZED', message: 'Missing user identity' },
    });
  }

  const repo = new PrismaRepository(getPrismaClient());
  const service = createGroceryListService(repo);
  const itemKey = event.pathParameters?.itemKey ?? null;

  try {
    // GET /grocery-list
    if (event.httpMethod === 'GET') {
      const weekKey = event.queryStringParameters?.weekKey ?? getCurrentWeekKey();
      const groceryList = await service.computeGroceryList(userId, weekKey);
      return jsonResponse(200, groceryList);
    }

    // PATCH /grocery-list/items/{itemKey}/check
    if (event.httpMethod === 'PATCH' && itemKey) {
      const weekKey = event.queryStringParameters?.weekKey ?? getCurrentWeekKey();
      const body = JSON.parse(event.body ?? '{}');
      if (typeof body.checked !== 'boolean') {
        return jsonResponse(400, {
          error: { code: 'VALIDATION_ERROR', message: 'Field "checked" must be a boolean', field: 'checked' },
        });
      }
      await service.setCheckedState(userId, weekKey, itemKey, body.checked);
      return jsonResponse(200, { itemKey, checked: body.checked });
    }

    // POST /grocery-list/reset
    if (event.httpMethod === 'POST') {
      const weekKey = event.queryStringParameters?.weekKey ?? getCurrentWeekKey();
      await service.resetCheckedState(userId, weekKey);
      return jsonResponse(200, { message: 'Grocery list reset' });
    }

    return jsonResponse(405, {
      error: { code: 'METHOD_NOT_ALLOWED', message: `Method ${event.httpMethod} not allowed` },
    });
  } catch (err: unknown) {
    return handleError(err);
  }
}
