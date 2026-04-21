// src/security/admin-revoke-handler.ts — Lambda handler for admin API key revocation
//
// POST /admin/api-keys/{userId}/revoke
// Immediately deletes all API keys for the specified user from DynamoDB.
// Restricted to admin-authenticated callers.

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  QueryCommand,
  DeleteCommand,
} from '@aws-sdk/lib-dynamodb';

const TABLE_NAME = process.env.API_KEYS_TABLE ?? 'ApiKeys';
const USER_ID_INDEX = 'userId-index';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization',
  'Access-Control-Allow-Methods': 'POST,OPTIONS',
};

function jsonResponse(statusCode: number, body: unknown): APIGatewayProxyResult {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
    body: JSON.stringify(body),
  };
}

/**
 * Check whether the caller has admin role.
 * Looks for `role` in the authorizer context (set by the Lambda authorizer or Cognito).
 */
function isAdmin(event: APIGatewayProxyEvent): boolean {
  const authorizer = event.requestContext.authorizer;
  if (!authorizer) return false;
  return authorizer.role === 'admin';
}

function isAuthenticated(event: APIGatewayProxyEvent): boolean {
  const authorizer = event.requestContext.authorizer;
  if (!authorizer) return false;
  return !!(authorizer.userId || authorizer.principalId);
}

/**
 * Query all API keys for a given userId via the userId-index GSI.
 */
async function getKeysForUser(
  docClient: DynamoDBDocumentClient,
  userId: string,
): Promise<Array<{ apiKey: string }>> {
  const result = await docClient.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      IndexName: USER_ID_INDEX,
      KeyConditionExpression: 'userId = :uid',
      ExpressionAttributeValues: { ':uid': userId },
      ProjectionExpression: 'apiKey',
    }),
  );
  return (result.Items ?? []) as Array<{ apiKey: string }>;
}

/**
 * Delete a single API key item from the table.
 */
async function deleteKey(
  docClient: DynamoDBDocumentClient,
  apiKey: string,
): Promise<void> {
  await docClient.send(
    new DeleteCommand({
      TableName: TABLE_NAME,
      Key: { apiKey },
    }),
  );
}

export async function handler(event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> {
  if (event.httpMethod === 'OPTIONS') {
    return jsonResponse(200, {});
  }

  // 401 — not authenticated
  if (!isAuthenticated(event)) {
    return jsonResponse(401, {
      error: { code: 'UNAUTHORIZED', message: 'Missing or invalid authentication token' },
    });
  }

  // 403 — authenticated but not admin
  if (!isAdmin(event)) {
    return jsonResponse(403, {
      error: { code: 'FORBIDDEN', message: 'Admin access required' },
    });
  }

  const targetUserId = event.pathParameters?.userId ?? null;
  if (!targetUserId) {
    return jsonResponse(400, {
      error: { code: 'VALIDATION_ERROR', message: 'Missing userId path parameter' },
    });
  }

  try {
    const ddbClient = new DynamoDBClient({});
    const docClient = DynamoDBDocumentClient.from(ddbClient);

    const keys = await getKeysForUser(docClient, targetUserId);

    // Delete all keys immediately (no grace period)
    await Promise.all(keys.map((k) => deleteKey(docClient, k.apiKey)));

    return jsonResponse(200, {
      message: `Revoked ${keys.length} API key(s) for user ${targetUserId}`,
      revokedCount: keys.length,
    });
  } catch (err) {
    console.error('Admin revoke error', err);
    return jsonResponse(500, {
      error: { code: 'INTERNAL_ERROR', message: 'Internal server error' },
    });
  }
}
