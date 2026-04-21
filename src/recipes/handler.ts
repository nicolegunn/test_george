// src/recipes/handler.ts — Lambda handler for Recipe CRUD operations

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { PrismaRepository, getPrismaClient } from '../db/repository';
import { createRecipeService } from './service';
import { ValidationError, NotFoundError } from '../errors';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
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
  const service = createRecipeService(repo);
  const recipeId = event.pathParameters?.recipeId ?? null;

  try {
    // POST /recipes
    if (event.httpMethod === 'POST' && !recipeId) {
      const body = JSON.parse(event.body ?? '{}');
      const recipe = await service.createRecipe(userId, body);
      return jsonResponse(201, recipe);
    }

    // GET /recipes
    if (event.httpMethod === 'GET' && !recipeId) {
      const recipes = await service.listRecipes(userId);
      return jsonResponse(200, recipes);
    }

    // GET /recipes/{recipeId}
    if (event.httpMethod === 'GET' && recipeId) {
      const recipe = await service.getRecipe(userId, recipeId);
      return jsonResponse(200, recipe);
    }

    // PUT /recipes/{recipeId}
    if (event.httpMethod === 'PUT' && recipeId) {
      const body = JSON.parse(event.body ?? '{}');
      const recipe = await service.updateRecipe(userId, recipeId, body);
      return jsonResponse(200, recipe);
    }

    // DELETE /recipes/{recipeId}
    if (event.httpMethod === 'DELETE' && recipeId) {
      await service.deleteRecipe(userId, recipeId);
      return jsonResponse(204, null);
    }

    return jsonResponse(405, {
      error: { code: 'METHOD_NOT_ALLOWED', message: `Method ${event.httpMethod} not allowed` },
    });
  } catch (err: unknown) {
    return handleError(err);
  }
}
