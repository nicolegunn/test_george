// src/meal-plan/handler.ts — Lambda handler for Meal Plan operations

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { PrismaRepository, getPrismaClient } from '../db/repository';
import { createMealPlanService } from './service';
import { ValidationError, InvalidReferenceError, NotFoundError } from '../errors';
import type { Day, MealSlot } from '../types/domain';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization',
  'Access-Control-Allow-Methods': 'GET,PUT,DELETE,OPTIONS',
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

/**
 * Compute the current ISO week key in the format "YYYY-Www" (e.g. "2025-W28").
 * Uses the ISO 8601 definition where weeks start on Monday.
 */
export function getCurrentWeekKey(now: Date = new Date()): string {
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  // ISO week: Thursday of the current week determines the year
  // Set to nearest Thursday: current date + 4 - current day number (Monday=1, Sunday=7)
  const dayOfWeek = date.getUTCDay() || 7; // Convert Sunday from 0 to 7
  date.setUTCDate(date.getUTCDate() + 4 - dayOfWeek);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNumber = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(weekNumber).padStart(2, '0')}`;
}

function handleError(err: unknown): APIGatewayProxyResult {
  if (err instanceof ValidationError) {
    const first = err.errors[0];
    return jsonResponse(400, {
      error: { code: first.code, message: first.message, field: first.field },
    });
  }

  if (err instanceof InvalidReferenceError) {
    return jsonResponse(422, {
      error: { code: err.code, message: err.message },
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
  const service = createMealPlanService(repo);
  const day = event.pathParameters?.day ?? null;
  const slot = event.pathParameters?.slot ?? null;

  try {
    // GET /meal-plan
    if (event.httpMethod === 'GET' && !day && !slot) {
      const weekKey = event.queryStringParameters?.weekKey ?? getCurrentWeekKey();
      const mealPlan = await service.getMealPlan(userId, weekKey);
      return jsonResponse(200, mealPlan);
    }

    // PUT /meal-plan/{day}/{slot}
    if (event.httpMethod === 'PUT' && day && slot) {
      const body = JSON.parse(event.body ?? '{}');
      const weekKey = event.queryStringParameters?.weekKey ?? getCurrentWeekKey();
      const entry = await service.assignSlot(userId, {
        weekKey,
        day: day as Day,
        slot: slot as MealSlot,
        recipeId: body.recipeId,
        servingSize: body.servingSize,
      });
      return jsonResponse(200, entry);
    }

    // DELETE /meal-plan/{day}/{slot}
    if (event.httpMethod === 'DELETE' && day && slot) {
      const weekKey = event.queryStringParameters?.weekKey ?? getCurrentWeekKey();
      await service.clearSlot(userId, weekKey, day as Day, slot as MealSlot);
      return jsonResponse(204, null);
    }

    return jsonResponse(405, {
      error: { code: 'METHOD_NOT_ALLOWED', message: `Method ${event.httpMethod} not allowed` },
    });
  } catch (err: unknown) {
    return handleError(err);
  }
}
