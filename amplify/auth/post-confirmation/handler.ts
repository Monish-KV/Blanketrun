import type { PostConfirmationTriggerHandler } from 'aws-lambda';
import {
  AdminAddUserToGroupCommand,
  CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb';

const cognito = new CognitoIdentityProviderClient({});
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

/**
 * Assigns a safe default Cognito group after email verification.
 * Public sign-ups are restricted strictly to Donor or Volunteer.
 * Administrator and ShelterManager groups must be granted by an existing Administrator.
 */
export const handler: PostConfirmationTriggerHandler = async (event) => {
  const requested = event.request.userAttributes['custom:requestedRole'];
  const safeRole = requested === 'volunteer' ? 'volunteer' : 'donor';
  const groupName = safeRole === 'volunteer' ? 'Volunteer' : 'Donor';

  await cognito.send(
    new AdminAddUserToGroupCommand({
      UserPoolId: event.userPoolId,
      Username: event.userName,
      GroupName: groupName,
    })
  );

  const userProfileTable = process.env.USER_PROFILE_TABLE_NAME;
  if (userProfileTable) {
    const now = new Date().toISOString();
    await ddb.send(
      new PutCommand({
        TableName: userProfileTable,
        Item: {
          id: event.request.userAttributes.sub,
          email: event.request.userAttributes.email ?? '',
          fullName:
            event.request.userAttributes.name ??
            event.request.userAttributes.fullname ??
            event.request.userAttributes.email ??
            'Member',
          role: safeRole,
          emailVerified: true,
          createdAt: now,
          updatedAt: now,
        },
        ConditionExpression: 'attribute_not_exists(id)',
      })
    ).catch((err: unknown) => {
      // Idempotent retry safety if Cognito re-invokes postConfirmation
      if (err && typeof err === 'object' && 'name' in err && err.name === 'ConditionalCheckFailedException') {
        return;
      }
      throw err;
    });
  }

  return event;
};
