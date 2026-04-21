// src/local-server.ts — Local Express dev server that adapts Lambda handlers
//
// Usage: npx tsx src/local-server.ts
//
// Requires a running PostgreSQL instance and DATABASE_URL env var.
// Set JWT_SECRET env var for auth (or use the default test secret).

import express from 'express';
import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { handler as recipeHandler } from './recipes/handler';
import { handler as mealPlanHandler } from './meal-plan/handler';
import { handler as groceryListHandler } from './grocery-list/handler';
import { handler as authorizerHandler } from  './authorizer/handler';

const app = express();
const PORT = process.env.PORT ?? 3001;

// Set a default JWT_SECRET for local dev if not provided
if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = 'local-dev-secret';
  console.log('Using default JWT_SECRET for local development');
}

app.use(express.json());

// --- Adapter: Express req → API Gateway event → Express res ---

function toApiGatewayEvent(
  req: express.Request,
  userId?: string,
): APIGatewayProxyEvent {
  return {
    httpMethod: req.method,
    path: req.path,
    pathParameters: req.params && Object.keys(req.params).length > 0 ? req.params : null,
    queryStringParameters: Object.keys(req.query).length > 0
      ? req.query as Record<string, string>
      : null,
    headers: req.headers as Record<string, string>,
    multiValueHeaders: {},
    body: req.body && Object.keys(req.body).length > 0 ? JSON.stringify(req.body) : null,
    isBase64Encoded: false,
    stageVariables: null,
    resource: '',
    multiValueQueryStringParameters: null,
    requestContext: {
      authorizer: userId ? { userId, principalId: userId } : null,
      accountId: 'local',
      apiId: 'local',
      httpMethod: req.method,
      identity: {} as any,
      path: req.path,
      protocol: 'HTTP/1.1',
      requestId: `local-${Date.now()}`,
      requestTimeEpoch: Date.now(),
      resourceId: '',
      resourcePath: '',
      stage: 'local',
    },
  } as APIGatewayProxyEvent;
}

function sendResult(res: express.Response, result: APIGatewayProxyResult) {
  if (result.headers) {
    for (const [key, value] of Object.entries(result.headers)) {
      res.setHeader(key, String(value));
    }
  }
  res.status(result.statusCode);
  if (result.body) {
    res.send(result.body);
  } else {
    res.end();
  }
}

// --- Auth middleware: validate JWT and extract userId ---

async function authMiddleware(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction,
) {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    // Allow unauthenticated requests for local dev convenience
    // Set a default userId
    (req as any).userId = 'local-user';
    return next();
  }

  try {
    const result = await authorizerHandler({
      type: 'TOKEN',
      authorizationToken: authHeader,
      methodArn: 'arn:aws:execute-api:local:000000000:api/local/GET/resource',
    });
    (req as any).userId = result.context?.userId ?? 'unknown';
    next();
  } catch {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Invalid or missing authentication token' } });
  }
}

// --- Route handlers ---

function wrapHandler(
  lambdaHandler: (event: APIGatewayProxyEvent) => Promise<APIGatewayProxyResult>,
) {
  return async (req: express.Request, res: express.Response) => {
    try {
      const userId = (req as any).userId;
      const event = toApiGatewayEvent(req, userId);
      const result = await lambdaHandler(event);
      sendResult(res, result);
    } catch (err) {
      console.error('Handler error:', err);
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } });
    }
  };
}

// Apply auth middleware to all routes
app.use(authMiddleware);

// --- Recipes ---
app.post('/recipes', wrapHandler(recipeHandler));
app.get('/recipes', wrapHandler(recipeHandler));
app.get('/recipes/:recipeId', wrapHandler(recipeHandler));
app.put('/recipes/:recipeId', wrapHandler(recipeHandler));
app.delete('/recipes/:recipeId', wrapHandler(recipeHandler));

// --- Meal Plan ---
app.get('/meal-plan', wrapHandler(mealPlanHandler));
app.put('/meal-plan/:day/:slot', wrapHandler(mealPlanHandler));
app.delete('/meal-plan/:day/:slot', wrapHandler(mealPlanHandler));

// --- Grocery List ---
app.get('/grocery-list', wrapHandler(groceryListHandler));
app.patch('/grocery-list/items/:itemKey/check', wrapHandler(groceryListHandler));
app.post('/grocery-list/reset', wrapHandler(groceryListHandler));

// --- Start ---
app.listen(PORT, () => {
  console.log(`\n🍽️  MealPrep API running at http://localhost:${PORT}`);
  console.log(`\nRoutes:`);
  console.log(`  POST   /recipes`);
  console.log(`  GET    /recipes`);
  console.log(`  GET    /recipes/:recipeId`);
  console.log(`  PUT    /recipes/:recipeId`);
  console.log(`  DELETE /recipes/:recipeId`);
  console.log(`  GET    /meal-plan`);
  console.log(`  PUT    /meal-plan/:day/:slot`);
  console.log(`  DELETE /meal-plan/:day/:slot`);
  console.log(`  GET    /grocery-list`);
  console.log(`  PATCH  /grocery-list/items/:itemKey/check`);
  console.log(`  POST   /grocery-list/reset`);
  console.log(`\nAuth: Pass "Authorization: Bearer <jwt>" header, or omit for default local-user`);
  console.log(`Generate a token: node -e "console.log(require('jsonwebtoken').sign({userId:'local-user'},'local-dev-secret',{expiresIn:'24h'}))"`);
});
