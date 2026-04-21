// infra/dynamodb-api-keys.ts — CloudFormation-style DynamoDB table definition for API key → userId mapping
//
// This file exports the CloudFormation resource definition for the API keys table.
// It can be imported into a CDK stack or used directly in a SAM/CloudFormation template.

/**
 * DynamoDB table: ApiKeys
 *
 * Partition key: apiKey (String)
 * Attributes stored per item:
 *   - userId (String)   — the owning user
 *   - createdAt (String) — ISO 8601 timestamp
 *   - ttl (Number)       — Unix epoch seconds; DynamoDB TTL auto-deletes expired items
 *
 * TTL is enabled on the `ttl` attribute so that old keys are automatically
 * removed after the 7-day grace period following rotation.
 */
export const ApiKeysTableDefinition = {
  Type: 'AWS::DynamoDB::Table',
  Properties: {
    TableName: 'ApiKeys',
    BillingMode: 'PAY_PER_REQUEST',
    AttributeDefinitions: [
      { AttributeName: 'apiKey', AttributeType: 'S' },
      { AttributeName: 'userId', AttributeType: 'S' },
    ],
    KeySchema: [
      { AttributeName: 'apiKey', KeyType: 'HASH' },
    ],
    GlobalSecondaryIndexes: [
      {
        IndexName: 'userId-index',
        KeySchema: [
          { AttributeName: 'userId', KeyType: 'HASH' },
        ],
        Projection: { ProjectionType: 'ALL' },
      },
    ],
    TimeToLiveSpecification: {
      AttributeName: 'ttl',
      Enabled: true,
    },
    Tags: [
      { Key: 'Service', Value: 'MealPrep' },
      { Key: 'Component', Value: 'ApiKeyRotation' },
    ],
  },
} as const;
