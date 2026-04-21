// infra/secrets-manager-db-rotation.ts — CloudFormation resource definitions for DATABASE_URL
// rotation via AWS Secrets Manager.
//
// Uses the Secrets Manager RDS rotation template with alternating users strategy.
// Rotation interval: 30 days.

/**
 * Secrets Manager secret: DatabaseUrl
 *
 * Stores the PostgreSQL connection string used by Prisma (`DATABASE_URL`).
 * The secret value is a JSON object with standard RDS fields:
 *   { engine, host, port, dbname, username, password }
 *
 * Prisma reads `DATABASE_URL` from the environment; the application Lambda
 * resolves the secret at cold-start and sets the env var before initialising
 * the PrismaClient.
 */
export const DatabaseUrlSecret = {
  Type: 'AWS::SecretsManager::Secret',
  Properties: {
    Name: 'MealPrep/DatabaseUrl',
    Description: 'PostgreSQL DATABASE_URL for MealPrep Prisma Client',
    GenerateSecretString: {
      SecretStringTemplate: JSON.stringify({ username: 'mealprep_app' }),
      GenerateStringKey: 'password',
      PasswordLength: 32,
      ExcludePunctuation: true,
    },
    Tags: [
      { Key: 'Service', Value: 'MealPrep' },
      { Key: 'Component', Value: 'DatabaseRotation' },
    ],
  },
} as const;

/**
 * Rotation schedule: every 30 days.
 *
 * Secrets Manager automatically invokes the rotation Lambda to cycle
 * the database credentials using the alternating users strategy.
 */
export const DatabaseUrlRotationSchedule = {
  Type: 'AWS::SecretsManager::RotationSchedule',
  Properties: {
    SecretId: { Ref: 'DatabaseUrlSecret' },
    RotationLambdaARN: { 'Fn::GetAtt': ['DatabaseUrlRotationFunction', 'Arn'] },
    RotationRules: {
      AutomaticallyAfterDays: 30,
    },
  },
} as const;

/**
 * Rotation Lambda — uses the AWS-provided Secrets Manager RDS rotation
 * template with the **alternating users** strategy.
 *
 * The alternating users strategy maintains two database users and swaps
 * between them on each rotation, so the "current" user is always valid
 * while the "previous" user's password is being changed.
 *
 * SecretsManagerRDSPostgreSQLRotationMultiUser is the AWS-managed SAR
 * application for this purpose.
 */
export const DatabaseUrlRotationFunction = {
  Type: 'AWS::Serverless::Application',
  Properties: {
    Location: {
      ApplicationId:
        'arn:aws:serverlessrepo:us-east-1:297356227824:applications/SecretsManagerRDSPostgreSQLRotationMultiUser',
      SemanticVersion: '1.1.225',
    },
    Parameters: {
      endpoint: {
        'Fn::Sub': 'https://secretsmanager.${AWS::Region}.amazonaws.com',
      },
      functionName: 'MealPrep-DatabaseUrlRotation',
      vpcSubnetIds: { Ref: 'VpcSubnetIds' },
      vpcSecurityGroupIds: { Ref: 'VpcSecurityGroupIds' },
    },
  },
} as const;

/**
 * Permission for Secrets Manager to invoke the rotation Lambda.
 */
export const DatabaseUrlRotationInvokePermission = {
  Type: 'AWS::Lambda::Permission',
  Properties: {
    FunctionName: 'MealPrep-DatabaseUrlRotation',
    Action: 'lambda:InvokeFunction',
    Principal: 'secretsmanager.amazonaws.com',
  },
} as const;

/**
 * IAM policy granting the rotation Lambda the permissions it needs:
 *   - Read/write the secret
 *   - Manage RDS credentials
 *   - Access the master secret (required for alternating users)
 */
export const DatabaseUrlRotationPolicy = {
  Type: 'AWS::IAM::ManagedPolicy',
  Properties: {
    ManagedPolicyName: 'MealPrep-DatabaseUrlRotationPolicy',
    Description: 'Permissions for the DATABASE_URL rotation Lambda',
    PolicyDocument: {
      Version: '2012-10-17',
      Statement: [
        {
          Effect: 'Allow',
          Action: [
            'secretsmanager:GetSecretValue',
            'secretsmanager:DescribeSecret',
            'secretsmanager:PutSecretValue',
            'secretsmanager:UpdateSecretVersionStage',
          ],
          Resource: { Ref: 'DatabaseUrlSecret' },
        },
        {
          Effect: 'Allow',
          Action: ['secretsmanager:GetRandomPassword'],
          Resource: '*',
        },
        {
          Effect: 'Allow',
          Action: [
            'secretsmanager:GetSecretValue',
          ],
          Resource: { Ref: 'DatabaseUrlMasterSecret' },
          Condition: {
            StringEquals: {
              'secretsmanager:resource/AllowRotationLambdaArn': {
                'Fn::GetAtt': ['DatabaseUrlRotationFunction', 'Arn'],
              },
            },
          },
        },
      ],
    },
  },
} as const;

/**
 * Secret target attachment — links the secret to the RDS instance so
 * Secrets Manager knows which database to rotate credentials for.
 */
export const DatabaseUrlSecretTargetAttachment = {
  Type: 'AWS::SecretsManager::SecretTargetAttachment',
  Properties: {
    SecretId: { Ref: 'DatabaseUrlSecret' },
    TargetId: { Ref: 'RdsInstance' },
    TargetType: 'AWS::RDS::DBInstance',
  },
} as const;
