// src/security/api-key-rotation.ts — Lambda handler for API key rotation
//
// Triggered by EventBridge on a 90-day schedule.
// For each user that has active API keys:
//   1. Generate a new API key
//   2. Store the new key in DynamoDB
//   3. Set a 7-day TTL on the old key (grace period)

import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  QueryCommand,
  PutCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import * as crypto from 'crypto';

const TABLE_NAME = process.env.API_KEYS_TABLE ?? 'ApiKeys';
const GRACE_PERIOD_DAYS = 7;
const USER_ID_INDEX = 'userId-index';

const ddbClient = new DynamoDBClient({});
const docClient = DynamoDBDocumentClient.from(ddbClient);

export interface RotationEvent {
  /** Optional: rotate keys for a specific user. If omitted, rotates all active keys. */
  userId?: string;
}

export interface RotationResult {
  rotatedCount: number;
  errors: Array<{ userId: string; error: string }>;
}

/**
 * Generate a cryptographically secure API key.
 */
export function generateApiKey(): string {
  return crypto.randomBytes(32).toString('base64url');
}

/**
 * Compute the TTL value (Unix epoch seconds) for the grace period.
 */
export function computeGracePeriodTtl(fromDate: Date = new Date()): number {
  const ttlMs = fromDate.getTime() + GRACE_PERIOD_DAYS * 24 * 60 * 60 * 1000;
  return Math.floor(ttlMs / 1000);
}

/**
 * Retrieve all active (non-TTL'd) API keys for a given userId.
 */
async function getActiveKeysForUser(
  userId: string,
): Promise<Array<{ apiKey: string; userId: string; createdAt: string; ttl?: number }>> {
  const now = Math.floor(Date.now() / 1000);

  const result = await docClient.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      IndexName: USER_ID_INDEX,
      KeyConditionExpression: 'userId = :uid',
      ExpressionAttributeValues: { ':uid': userId },
    }),
  );

  // Filter out items that already have a TTL set (they're in grace period or expiring)
  return (result.Items ?? []).filter(
    (item) => !item.ttl || item.ttl > now,
  ) as Array<{ apiKey: string; userId: string; createdAt: string; ttl?: number }>;
}


/**
 * Scan the table to find all distinct userIds with active keys.
 */
async function scanAllActiveUserIds(): Promise<string[]> {
  const { ScanCommand } = await import('@aws-sdk/lib-dynamodb');
  const userIds = new Set<string>();
  let lastEvaluatedKey: Record<string, unknown> | undefined;

  do {
    const result = await docClient.send(
      new ScanCommand({
        TableName: TABLE_NAME,
        ProjectionExpression: 'userId',
        ExclusiveStartKey: lastEvaluatedKey,
      }),
    );

    for (const item of result.Items ?? []) {
      if (item.userId) {
        userIds.add(item.userId as string);
      }
    }

    lastEvaluatedKey = result.LastEvaluatedKey;
  } while (lastEvaluatedKey);

  return Array.from(userIds);
}

/**
 * Rotate the API key for a single user:
 *  1. Generate a new key and store it
 *  2. Set TTL on all existing (old) keys for the grace period
 */
async function rotateKeyForUser(userId: string): Promise<void> {
  const existingKeys = await getActiveKeysForUser(userId);
  const newApiKey = generateApiKey();
  const now = new Date();

  // Store the new key
  await docClient.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: {
        apiKey: newApiKey,
        userId,
        createdAt: now.toISOString(),
        // No TTL — this is the active key
      },
    }),
  );

  // Set TTL on old keys (7-day grace period)
  const graceTtl = computeGracePeriodTtl(now);

  for (const oldKey of existingKeys) {
    // Skip keys that already have a TTL (already in grace period)
    if (oldKey.ttl) continue;

    await docClient.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: { apiKey: oldKey.apiKey },
        UpdateExpression: 'SET #ttl = :ttl',
        ExpressionAttributeNames: { '#ttl': 'ttl' },
        ExpressionAttributeValues: { ':ttl': graceTtl },
      }),
    );
  }
}

/**
 * Lambda handler — triggered by EventBridge on a 90-day schedule.
 *
 * If `event.userId` is provided, rotates only that user's key.
 * Otherwise, rotates keys for all users.
 */
export async function handler(event: RotationEvent): Promise<RotationResult> {
  const result: RotationResult = { rotatedCount: 0, errors: [] };

  let userIds: string[];

  if (event.userId) {
    userIds = [event.userId];
  } else {
    userIds = await scanAllActiveUserIds();
  }

  for (const userId of userIds) {
    try {
      await rotateKeyForUser(userId);
      result.rotatedCount++;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      result.errors.push({ userId, error: message });
    }
  }

  return result;
}
