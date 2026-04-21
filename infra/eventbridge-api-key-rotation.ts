// infra/eventbridge-api-key-rotation.ts — EventBridge rule for API key rotation schedule
//
// Triggers the API key rotation Lambda every 90 days.
// Can be used in a CDK stack or SAM/CloudFormation template.

/**
 * EventBridge rule: ApiKeyRotationSchedule
 *
 * Fires every 90 days to trigger the API key rotation Lambda.
 * The Lambda scans all active API keys and rotates them,
 * setting a 7-day TTL grace period on old keys.
 */
export const ApiKeyRotationScheduleRule = {
  Type: 'AWS::Events::Rule',
  Properties: {
    Name: 'ApiKeyRotationSchedule',
    Description: 'Triggers API key rotation Lambda every 90 days',
    ScheduleExpression: 'rate(90 days)',
    State: 'ENABLED',
    Targets: [
      {
        Id: 'ApiKeyRotationLambdaTarget',
        Arn: { 'Fn::GetAtt': ['ApiKeyRotationFunction', 'Arn'] },
      },
    ],
  },
} as const;

/**
 * Permission for EventBridge to invoke the rotation Lambda.
 */
export const ApiKeyRotationInvokePermission = {
  Type: 'AWS::Lambda::Permission',
  Properties: {
    FunctionName: { Ref: 'ApiKeyRotationFunction' },
    Action: 'lambda:InvokeFunction',
    Principal: 'events.amazonaws.com',
    SourceArn: { 'Fn::GetAtt': ['ApiKeyRotationScheduleRule', 'Arn'] },
  },
} as const;

/**
 * Lambda function resource for the rotation handler.
 * Adjust Runtime, CodeUri, and Role to match your deployment setup.
 */
export const ApiKeyRotationFunction = {
  Type: 'AWS::Serverless::Function',
  Properties: {
    FunctionName: 'MealPrep-ApiKeyRotation',
    Handler: 'src/security/api-key-rotation.handler',
    Runtime: 'nodejs18.x',
    Timeout: 300,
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
