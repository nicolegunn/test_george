// src/authorizer/handler.test.ts — Unit tests for JWT Lambda authorizer

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { APIGatewayTokenAuthorizerEvent } from 'aws-lambda';
import jwt from 'jsonwebtoken';
import { handler } from './handler';

const TEST_SECRET = 'test-secret-key-for-unit-tests';
const METHOD_ARN =
  'arn:aws:execute-api:us-east-1:123456789:api-id/stage/GET/recipes';

function makeAuthEvent(
  authorizationToken: string,
): APIGatewayTokenAuthorizerEvent {
  return {
    type: 'TOKEN',
    authorizationToken,
    methodArn: METHOD_ARN,
  };
}

describe('JWT Lambda Authorizer', () => {
  beforeEach(() => {
    vi.stubEnv('JWT_SECRET', TEST_SECRET);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe('valid token', () => {
    it('returns Allow policy with userId from token payload', async () => {
      const token = jwt.sign({ userId: 'user-42' }, TEST_SECRET, {
        expiresIn: '1h',
      });
      const event = makeAuthEvent(`Bearer ${token}`);

      const result = await handler(event);

      expect(result.principalId).toBe('user-42');
      expect(result.policyDocument.Statement[0].Effect).toBe('Allow');
      expect(result.policyDocument.Statement[0].Resource).toBe(METHOD_ARN);
      expect(result.context).toEqual({ userId: 'user-42' });
    });

    it('extracts userId from sub claim as fallback', async () => {
      const token = jwt.sign({ sub: 'user-99' }, TEST_SECRET, {
        expiresIn: '1h',
      });
      const event = makeAuthEvent(`Bearer ${token}`);

      const result = await handler(event);

      expect(result.principalId).toBe('user-99');
      expect(result.context).toEqual({ userId: 'user-99' });
    });

    it('prefers userId over sub when both present', async () => {
      const token = jwt.sign(
        { userId: 'primary', sub: 'fallback' },
        TEST_SECRET,
        { expiresIn: '1h' },
      );
      const event = makeAuthEvent(`Bearer ${token}`);

      const result = await handler(event);

      expect(result.principalId).toBe('primary');
      expect(result.context).toEqual({ userId: 'primary' });
    });
  });

  describe('missing Authorization header', () => {
    it('throws Unauthorized when token is empty string', async () => {
      const event = makeAuthEvent('');
      await expect(handler(event)).rejects.toThrow('Unauthorized');
    });
  });

  describe('malformed token', () => {
    it('throws Unauthorized when not Bearer format', async () => {
      const event = makeAuthEvent('Basic abc123');
      await expect(handler(event)).rejects.toThrow('Unauthorized');
    });

    it('throws Unauthorized when Bearer prefix has no token', async () => {
      const event = makeAuthEvent('Bearer ');
      await expect(handler(event)).rejects.toThrow('Unauthorized');
    });

    it('throws Unauthorized for random non-JWT string', async () => {
      const event = makeAuthEvent('Bearer not-a-jwt-token');
      await expect(handler(event)).rejects.toThrow('Unauthorized');
    });
  });

  describe('expired token', () => {
    it('throws Unauthorized for expired token', async () => {
      const token = jwt.sign({ userId: 'user-1' }, TEST_SECRET, {
        expiresIn: '-1s',
      });
      const event = makeAuthEvent(`Bearer ${token}`);

      await expect(handler(event)).rejects.toThrow('Unauthorized');
    });
  });

  describe('invalid signature', () => {
    it('throws Unauthorized when signed with wrong secret', async () => {
      const token = jwt.sign({ userId: 'user-1' }, 'wrong-secret', {
        expiresIn: '1h',
      });
      const event = makeAuthEvent(`Bearer ${token}`);

      await expect(handler(event)).rejects.toThrow('Unauthorized');
    });
  });

  describe('missing JWT_SECRET', () => {
    it('throws Unauthorized when JWT_SECRET env var is not set', async () => {
      vi.stubEnv('JWT_SECRET', '');
      const token = jwt.sign({ userId: 'user-1' }, TEST_SECRET, {
        expiresIn: '1h',
      });
      const event = makeAuthEvent(`Bearer ${token}`);

      await expect(handler(event)).rejects.toThrow('Unauthorized');
    });
  });

  describe('token without userId or sub', () => {
    it('throws Unauthorized when payload has no userId or sub', async () => {
      const token = jwt.sign({ role: 'admin' }, TEST_SECRET, {
        expiresIn: '1h',
      });
      const event = makeAuthEvent(`Bearer ${token}`);

      await expect(handler(event)).rejects.toThrow('Unauthorized');
    });
  });
});
