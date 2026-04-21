// infra/api-gateway.ts — SAM/CloudFormation resource definitions for the MealPrep REST API
//
// Defines the API Gateway REST API, Lambda authorizer, all routes, Lambda functions,
// invoke permissions, and CORS configuration.
//
// Requirements: 6.1, 6.2

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Shorthand for a CloudFormation !Sub intrinsic on the execution ARN. */
const apiExecutionArn = {
  'Fn::Sub': 'arn:aws:execute-api:${AWS::Region}:${AWS::AccountId}:${MealPrepApi}/*',
};

/** Standard CORS response headers returned by every endpoint (including OPTIONS). */
const CORS_HEADERS = {
  'method.response.header.Access-Control-Allow-Origin': "'*'",
  'method.response.header.Access-Control-Allow-Headers': "'Content-Type,Authorization'",
  'method.response.header.Access-Control-Allow-Methods': "'GET,POST,PUT,PATCH,DELETE,OPTIONS'",
};

/**
 * Build an OPTIONS mock integration for CORS preflight on a given resource.
 * No authorizer is attached — preflight requests are unauthenticated.
 */
function corsOptionsMethod(resourceRef: string) {
  return {
    Type: 'AWS::ApiGateway::Method',
    Properties: {
      RestApiId: { Ref: 'MealPrepApi' },
      ResourceId: { Ref: resourceRef },
      HttpMethod: 'OPTIONS',
      AuthorizationType: 'NONE',
      Integration: {
        Type: 'MOCK',
        RequestTemplates: {
          'application/json': '{"statusCode": 200}',
        },
        IntegrationResponses: [
          {
            StatusCode: '200',
            ResponseParameters: CORS_HEADERS,
            ResponseTemplates: { 'application/json': '' },
          },
        ],
      },
      MethodResponses: [
        {
          StatusCode: '200',
          ResponseParameters: {
            'method.response.header.Access-Control-Allow-Origin': true,
            'method.response.header.Access-Control-Allow-Headers': true,
            'method.response.header.Access-Control-Allow-Methods': true,
          },
        },
      ],
    },
  } as const;
}

/**
 * Build an API Gateway method that proxies to a Lambda function.
 *
 * @param resourceRef  - Logical ID of the API Gateway Resource
 * @param httpMethod   - HTTP verb (GET, POST, PUT, DELETE, PATCH)
 * @param functionRef  - Logical ID of the Lambda function
 * @param useAuthorizer - Whether to attach the Lambda TOKEN authorizer
 */
function lambdaProxyMethod(
  resourceRef: string,
  httpMethod: string,
  functionRef: string,
  useAuthorizer = true,
) {
  return {
    Type: 'AWS::ApiGateway::Method',
    Properties: {
      RestApiId: { Ref: 'MealPrepApi' },
      ResourceId: { Ref: resourceRef },
      HttpMethod: httpMethod,
      AuthorizationType: useAuthorizer ? 'CUSTOM' : 'NONE',
      ...(useAuthorizer ? { AuthorizerId: { Ref: 'MealPrepAuthorizer' } } : {}),
      Integration: {
        Type: 'AWS_PROXY',
        IntegrationHttpMethod: 'POST',
        Uri: {
          'Fn::Sub': `arn:aws:apigateway:\${AWS::Region}:lambda:path/2015-03-31/functions/\${${functionRef}.Arn}/invocations`,
        },
      },
    },
  } as const;
}

// ---------------------------------------------------------------------------
// REST API
// ---------------------------------------------------------------------------

/** The top-level API Gateway REST API resource. */
export const MealPrepApi = {
  Type: 'AWS::ApiGateway::RestApi',
  Properties: {
    Name: 'MealPrepApi',
    Description: 'MealPrep serverless REST API',
    EndpointConfiguration: { Types: ['REGIONAL'] },
  },
} as const;

// ---------------------------------------------------------------------------
// Lambda Authorizer (TOKEN type)
// ---------------------------------------------------------------------------

export const MealPrepAuthorizer = {
  Type: 'AWS::ApiGateway::Authorizer',
  Properties: {
    Name: 'MealPrepJwtAuthorizer',
    RestApiId: { Ref: 'MealPrepApi' },
    Type: 'TOKEN',
    AuthorizerUri: {
      'Fn::Sub':
        'arn:aws:apigateway:${AWS::Region}:lambda:path/2015-03-31/functions/${AuthorizerFunction.Arn}/invocations',
    },
    IdentitySource: 'method.request.header.Authorization',
    AuthorizerResultTtlInSeconds: 300,
  },
} as const;


// ---------------------------------------------------------------------------
// Lambda Functions
// ---------------------------------------------------------------------------

/** Common environment variables shared by data-plane Lambdas. */
const dataPlaneEnv = {
  DATABASE_URL: {
    'Fn::Sub':
      '{{resolve:secretsmanager:${DatabaseUrlSecret}:SecretString:connectionString}}',
  },
  JWT_SECRET: { Ref: 'JwtSecretParam' },
};

export const AuthorizerFunction = {
  Type: 'AWS::Serverless::Function',
  Properties: {
    FunctionName: 'MealPrep-Authorizer',
    Handler: 'src/authorizer/handler.handler',
    Runtime: 'nodejs18.x',
    Timeout: 10,
    MemorySize: 128,
    Environment: {
      Variables: {
        JWT_SECRET: { Ref: 'JwtSecretParam' },
      },
    },
  },
} as const;

export const RecipeFunction = {
  Type: 'AWS::Serverless::Function',
  Properties: {
    FunctionName: 'MealPrep-Recipe',
    Handler: 'src/recipes/handler.handler',
    Runtime: 'nodejs18.x',
    Timeout: 30,
    MemorySize: 256,
    Environment: { Variables: dataPlaneEnv },
    Policies: [
      {
        Statement: [
          {
            Effect: 'Allow',
            Action: ['secretsmanager:GetSecretValue'],
            Resource: { Ref: 'DatabaseUrlSecret' },
          },
        ],
      },
    ],
  },
} as const;

export const MealPlanFunction = {
  Type: 'AWS::Serverless::Function',
  Properties: {
    FunctionName: 'MealPrep-MealPlan',
    Handler: 'src/meal-plan/handler.handler',
    Runtime: 'nodejs18.x',
    Timeout: 30,
    MemorySize: 256,
    Environment: { Variables: dataPlaneEnv },
    Policies: [
      {
        Statement: [
          {
            Effect: 'Allow',
            Action: ['secretsmanager:GetSecretValue'],
            Resource: { Ref: 'DatabaseUrlSecret' },
          },
        ],
      },
    ],
  },
} as const;

export const GroceryListFunction = {
  Type: 'AWS::Serverless::Function',
  Properties: {
    FunctionName: 'MealPrep-GroceryList',
    Handler: 'src/grocery-list/handler.handler',
    Runtime: 'nodejs18.x',
    Timeout: 30,
    MemorySize: 256,
    Environment: { Variables: dataPlaneEnv },
    Policies: [
      {
        Statement: [
          {
            Effect: 'Allow',
            Action: ['secretsmanager:GetSecretValue'],
            Resource: { Ref: 'DatabaseUrlSecret' },
          },
        ],
      },
    ],
  },
} as const;

export const AdminRevokeFunction = {
  Type: 'AWS::Serverless::Function',
  Properties: {
    FunctionName: 'MealPrep-AdminRevoke',
    Handler: 'src/security/admin-revoke-handler.handler',
    Runtime: 'nodejs18.x',
    Timeout: 30,
    MemorySize: 256,
    Environment: {
      Variables: {
        API_KEYS_TABLE: { Ref: 'ApiKeysTable' },
      },
    },
    Policies: [
      {
        DynamoDBCrudPolicy: {
          TableName: { Ref: 'ApiKeysTable' },
        },
      },
    ],
  },
} as const;

// ---------------------------------------------------------------------------
// Lambda Invoke Permissions (API Gateway → Lambda)
// ---------------------------------------------------------------------------

export const AuthorizerInvokePermission = {
  Type: 'AWS::Lambda::Permission',
  Properties: {
    FunctionName: { Ref: 'AuthorizerFunction' },
    Action: 'lambda:InvokeFunction',
    Principal: 'apigateway.amazonaws.com',
    SourceArn: apiExecutionArn,
  },
} as const;

export const RecipeInvokePermission = {
  Type: 'AWS::Lambda::Permission',
  Properties: {
    FunctionName: { Ref: 'RecipeFunction' },
    Action: 'lambda:InvokeFunction',
    Principal: 'apigateway.amazonaws.com',
    SourceArn: apiExecutionArn,
  },
} as const;

export const MealPlanInvokePermission = {
  Type: 'AWS::Lambda::Permission',
  Properties: {
    FunctionName: { Ref: 'MealPlanFunction' },
    Action: 'lambda:InvokeFunction',
    Principal: 'apigateway.amazonaws.com',
    SourceArn: apiExecutionArn,
  },
} as const;

export const GroceryListInvokePermission = {
  Type: 'AWS::Lambda::Permission',
  Properties: {
    FunctionName: { Ref: 'GroceryListFunction' },
    Action: 'lambda:InvokeFunction',
    Principal: 'apigateway.amazonaws.com',
    SourceArn: apiExecutionArn,
  },
} as const;

export const AdminRevokeInvokePermission = {
  Type: 'AWS::Lambda::Permission',
  Properties: {
    FunctionName: { Ref: 'AdminRevokeFunction' },
    Action: 'lambda:InvokeFunction',
    Principal: 'apigateway.amazonaws.com',
    SourceArn: apiExecutionArn,
  },
} as const;


// ---------------------------------------------------------------------------
// API Resources (path segments)
// ---------------------------------------------------------------------------

// /recipes
export const RecipesResource = {
  Type: 'AWS::ApiGateway::Resource',
  Properties: {
    RestApiId: { Ref: 'MealPrepApi' },
    ParentId: { 'Fn::GetAtt': ['MealPrepApi', 'RootResourceId'] },
    PathPart: 'recipes',
  },
} as const;

// /recipes/{recipeId}
export const RecipeIdResource = {
  Type: 'AWS::ApiGateway::Resource',
  Properties: {
    RestApiId: { Ref: 'MealPrepApi' },
    ParentId: { Ref: 'RecipesResource' },
    PathPart: '{recipeId}',
  },
} as const;

// /meal-plan
export const MealPlanResource = {
  Type: 'AWS::ApiGateway::Resource',
  Properties: {
    RestApiId: { Ref: 'MealPrepApi' },
    ParentId: { 'Fn::GetAtt': ['MealPrepApi', 'RootResourceId'] },
    PathPart: 'meal-plan',
  },
} as const;

// /meal-plan/{day}
export const MealPlanDayResource = {
  Type: 'AWS::ApiGateway::Resource',
  Properties: {
    RestApiId: { Ref: 'MealPrepApi' },
    ParentId: { Ref: 'MealPlanResource' },
    PathPart: '{day}',
  },
} as const;

// /meal-plan/{day}/{slot}
export const MealPlanSlotResource = {
  Type: 'AWS::ApiGateway::Resource',
  Properties: {
    RestApiId: { Ref: 'MealPrepApi' },
    ParentId: { Ref: 'MealPlanDayResource' },
    PathPart: '{slot}',
  },
} as const;

// /grocery-list
export const GroceryListResource = {
  Type: 'AWS::ApiGateway::Resource',
  Properties: {
    RestApiId: { Ref: 'MealPrepApi' },
    ParentId: { 'Fn::GetAtt': ['MealPrepApi', 'RootResourceId'] },
    PathPart: 'grocery-list',
  },
} as const;

// /grocery-list/items
export const GroceryListItemsResource = {
  Type: 'AWS::ApiGateway::Resource',
  Properties: {
    RestApiId: { Ref: 'MealPrepApi' },
    ParentId: { Ref: 'GroceryListResource' },
    PathPart: 'items',
  },
} as const;

// /grocery-list/items/{itemKey}
export const GroceryListItemKeyResource = {
  Type: 'AWS::ApiGateway::Resource',
  Properties: {
    RestApiId: { Ref: 'MealPrepApi' },
    ParentId: { Ref: 'GroceryListItemsResource' },
    PathPart: '{itemKey}',
  },
} as const;

// /grocery-list/items/{itemKey}/check
export const GroceryListItemCheckResource = {
  Type: 'AWS::ApiGateway::Resource',
  Properties: {
    RestApiId: { Ref: 'MealPrepApi' },
    ParentId: { Ref: 'GroceryListItemKeyResource' },
    PathPart: 'check',
  },
} as const;

// /grocery-list/reset
export const GroceryListResetResource = {
  Type: 'AWS::ApiGateway::Resource',
  Properties: {
    RestApiId: { Ref: 'MealPrepApi' },
    ParentId: { Ref: 'GroceryListResource' },
    PathPart: 'reset',
  },
} as const;

// /admin
export const AdminResource = {
  Type: 'AWS::ApiGateway::Resource',
  Properties: {
    RestApiId: { Ref: 'MealPrepApi' },
    ParentId: { 'Fn::GetAtt': ['MealPrepApi', 'RootResourceId'] },
    PathPart: 'admin',
  },
} as const;

// /admin/api-keys
export const AdminApiKeysResource = {
  Type: 'AWS::ApiGateway::Resource',
  Properties: {
    RestApiId: { Ref: 'MealPrepApi' },
    ParentId: { Ref: 'AdminResource' },
    PathPart: 'api-keys',
  },
} as const;

// /admin/api-keys/{userId}
export const AdminApiKeysUserIdResource = {
  Type: 'AWS::ApiGateway::Resource',
  Properties: {
    RestApiId: { Ref: 'MealPrepApi' },
    ParentId: { Ref: 'AdminApiKeysResource' },
    PathPart: '{userId}',
  },
} as const;

// /admin/api-keys/{userId}/revoke
export const AdminRevokeResource = {
  Type: 'AWS::ApiGateway::Resource',
  Properties: {
    RestApiId: { Ref: 'MealPrepApi' },
    ParentId: { Ref: 'AdminApiKeysUserIdResource' },
    PathPart: 'revoke',
  },
} as const;


// ---------------------------------------------------------------------------
// API Methods — Recipes
// ---------------------------------------------------------------------------

// POST /recipes  (authorizer ✓)
export const RecipesPostMethod = lambdaProxyMethod('RecipesResource', 'POST', 'RecipeFunction');

// GET /recipes  (authorizer ✓)
export const RecipesGetMethod = lambdaProxyMethod('RecipesResource', 'GET', 'RecipeFunction');

// OPTIONS /recipes  (no authorizer — CORS preflight)
export const RecipesOptionsMethod = corsOptionsMethod('RecipesResource');

// GET /recipes/{recipeId}  (authorizer ✓)
export const RecipeIdGetMethod = lambdaProxyMethod('RecipeIdResource', 'GET', 'RecipeFunction');

// PUT /recipes/{recipeId}  (authorizer ✓)
export const RecipeIdPutMethod = lambdaProxyMethod('RecipeIdResource', 'PUT', 'RecipeFunction');

// DELETE /recipes/{recipeId}  (authorizer ✓)
export const RecipeIdDeleteMethod = lambdaProxyMethod('RecipeIdResource', 'DELETE', 'RecipeFunction');

// OPTIONS /recipes/{recipeId}  (no authorizer — CORS preflight)
export const RecipeIdOptionsMethod = corsOptionsMethod('RecipeIdResource');

// ---------------------------------------------------------------------------
// API Methods — Meal Plan
// ---------------------------------------------------------------------------

// GET /meal-plan  (authorizer ✓)
export const MealPlanGetMethod = lambdaProxyMethod('MealPlanResource', 'GET', 'MealPlanFunction');

// OPTIONS /meal-plan  (no authorizer — CORS preflight)
export const MealPlanOptionsMethod = corsOptionsMethod('MealPlanResource');

// PUT /meal-plan/{day}/{slot}  (authorizer ✓)
export const MealPlanSlotPutMethod = lambdaProxyMethod('MealPlanSlotResource', 'PUT', 'MealPlanFunction');

// DELETE /meal-plan/{day}/{slot}  (authorizer ✓)
export const MealPlanSlotDeleteMethod = lambdaProxyMethod('MealPlanSlotResource', 'DELETE', 'MealPlanFunction');

// OPTIONS /meal-plan/{day}/{slot}  (no authorizer — CORS preflight)
export const MealPlanSlotOptionsMethod = corsOptionsMethod('MealPlanSlotResource');

// ---------------------------------------------------------------------------
// API Methods — Grocery List
// ---------------------------------------------------------------------------

// GET /grocery-list  (authorizer ✓)
export const GroceryListGetMethod = lambdaProxyMethod('GroceryListResource', 'GET', 'GroceryListFunction');

// OPTIONS /grocery-list  (no authorizer — CORS preflight)
export const GroceryListOptionsMethod = corsOptionsMethod('GroceryListResource');

// PATCH /grocery-list/items/{itemKey}/check  (authorizer ✓)
export const GroceryListItemCheckPatchMethod = lambdaProxyMethod(
  'GroceryListItemCheckResource',
  'PATCH',
  'GroceryListFunction',
);

// OPTIONS /grocery-list/items/{itemKey}/check  (no authorizer — CORS preflight)
export const GroceryListItemCheckOptionsMethod = corsOptionsMethod('GroceryListItemCheckResource');

// POST /grocery-list/reset  (authorizer ✓)
export const GroceryListResetPostMethod = lambdaProxyMethod('GroceryListResetResource', 'POST', 'GroceryListFunction');

// OPTIONS /grocery-list/reset  (no authorizer — CORS preflight)
export const GroceryListResetOptionsMethod = corsOptionsMethod('GroceryListResetResource');

// ---------------------------------------------------------------------------
// API Methods — Admin
// ---------------------------------------------------------------------------

// POST /admin/api-keys/{userId}/revoke  (NO authorizer — admin has its own auth check)
export const AdminRevokePostMethod = lambdaProxyMethod(
  'AdminRevokeResource',
  'POST',
  'AdminRevokeFunction',
  false, // no Lambda authorizer; handler performs its own admin auth
);

// OPTIONS /admin/api-keys/{userId}/revoke  (no authorizer — CORS preflight)
export const AdminRevokeOptionsMethod = corsOptionsMethod('AdminRevokeResource');

// ---------------------------------------------------------------------------
// API Deployment & Stage
// ---------------------------------------------------------------------------

export const MealPrepApiDeployment = {
  Type: 'AWS::ApiGateway::Deployment',
  DependsOn: [
    // Ensure all methods are created before deploying
    'RecipesPostMethod',
    'RecipesGetMethod',
    'RecipesOptionsMethod',
    'RecipeIdGetMethod',
    'RecipeIdPutMethod',
    'RecipeIdDeleteMethod',
    'RecipeIdOptionsMethod',
    'MealPlanGetMethod',
    'MealPlanOptionsMethod',
    'MealPlanSlotPutMethod',
    'MealPlanSlotDeleteMethod',
    'MealPlanSlotOptionsMethod',
    'GroceryListGetMethod',
    'GroceryListOptionsMethod',
    'GroceryListItemCheckPatchMethod',
    'GroceryListItemCheckOptionsMethod',
    'GroceryListResetPostMethod',
    'GroceryListResetOptionsMethod',
    'AdminRevokePostMethod',
    'AdminRevokeOptionsMethod',
  ],
  Properties: {
    RestApiId: { Ref: 'MealPrepApi' },
  },
} as const;

export const MealPrepApiStage = {
  Type: 'AWS::ApiGateway::Stage',
  Properties: {
    RestApiId: { Ref: 'MealPrepApi' },
    DeploymentId: { Ref: 'MealPrepApiDeployment' },
    StageName: 'prod',
    Description: 'Production stage',
  },
} as const;

// ---------------------------------------------------------------------------
// Convenience: aggregate all resources for template composition
// ---------------------------------------------------------------------------

/**
 * All CloudFormation resources defined in this module, keyed by logical ID.
 * Import this map into a root SAM template or CDK stack to include everything.
 *
 * Usage:
 *   import { ApiGatewayResources } from './api-gateway';
 *   // Spread into your template's Resources section
 */
export const ApiGatewayResources = {
  // REST API
  MealPrepApi,

  // Authorizer
  MealPrepAuthorizer,

  // Lambda functions
  AuthorizerFunction,
  RecipeFunction,
  MealPlanFunction,
  GroceryListFunction,
  AdminRevokeFunction,

  // Invoke permissions
  AuthorizerInvokePermission,
  RecipeInvokePermission,
  MealPlanInvokePermission,
  GroceryListInvokePermission,
  AdminRevokeInvokePermission,

  // API resources (path segments)
  RecipesResource,
  RecipeIdResource,
  MealPlanResource,
  MealPlanDayResource,
  MealPlanSlotResource,
  GroceryListResource,
  GroceryListItemsResource,
  GroceryListItemKeyResource,
  GroceryListItemCheckResource,
  GroceryListResetResource,
  AdminResource,
  AdminApiKeysResource,
  AdminApiKeysUserIdResource,
  AdminRevokeResource,

  // API methods — Recipes
  RecipesPostMethod,
  RecipesGetMethod,
  RecipesOptionsMethod,
  RecipeIdGetMethod,
  RecipeIdPutMethod,
  RecipeIdDeleteMethod,
  RecipeIdOptionsMethod,

  // API methods — Meal Plan
  MealPlanGetMethod,
  MealPlanOptionsMethod,
  MealPlanSlotPutMethod,
  MealPlanSlotDeleteMethod,
  MealPlanSlotOptionsMethod,

  // API methods — Grocery List
  GroceryListGetMethod,
  GroceryListOptionsMethod,
  GroceryListItemCheckPatchMethod,
  GroceryListItemCheckOptionsMethod,
  GroceryListResetPostMethod,
  GroceryListResetOptionsMethod,

  // API methods — Admin
  AdminRevokePostMethod,
  AdminRevokeOptionsMethod,

  // Deployment & Stage
  MealPrepApiDeployment,
  MealPrepApiStage,
} as const;
