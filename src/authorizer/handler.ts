// src/authorizer/handler.ts — Lambda authorizer for JWT validation

import type {
  APIGatewayTokenAuthorizerEvent,
  APIGatewayAuthorizerResult,
} from 'aws-lambda';
import jwt from 'jsonwebtoken';

interface JwtPayload {
  sub?: string;
  userId?: string;
}

function generatePolicy(
  principalId: string,
  effect: 'Allow' | 'Deny',
  resource: string,
  context?: Record<string, string>,
): APIGatewayAuthorizerResult {
  return {
    principalId,
    policyDocument: {
      Version: '2012-10-17',
      Statement: [
        {
          Action: 'execute-api:Invoke',
          Effect: effect,
          Resource: resource,
        },
      ],
    },
    context,
  };
}

export async function handler(
  event: APIGatewayTokenAuthorizerEvent,
): Promise<APIGatewayAuthorizerResult> {
  const token = event.authorizationToken;

  if (!token || !token.startsWith('Bearer ')) {
    throw new Error('Unauthorized');
  }

  const jwtToken = token.slice(7);

  if (!jwtToken) {
    throw new Error('Unauthorized');
  }

  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('Unauthorized');
  }

  try {
    const decoded = jwt.verify(jwtToken, secret) as JwtPayload;
    const userId = decoded.userId ?? decoded.sub;

    if (!userId) {
      throw new Error('Unauthorized');
    }

    return generatePolicy(userId, 'Allow', event.methodArn, { userId });
  } catch {
    throw new Error('Unauthorized');
  }
}
