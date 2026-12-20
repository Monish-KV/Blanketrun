import { defineBackend } from '@aws-amplify/backend';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { auth } from './auth/resource';
import { postConfirmation } from './auth/post-confirmation/resource';
import { data } from './data/resource';
import { allocateSupply } from './functions/allocate-supply/resource';
import { claimPickup } from './functions/claim-pickup/resource';
import { sendNotification } from './functions/send-notification/resource';
import { weatherContext } from './functions/weather-context/resource';

const backend = defineBackend({
  auth,
  data,
  postConfirmation,
  allocateSupply,
  claimPickup,
  sendNotification,
  weatherContext,
});

const tables = backend.data.resources.tables;

// Wire DynamoDB table names to postConfirmation trigger
backend.postConfirmation.addEnvironment(
  'USER_PROFILE_TABLE_NAME',
  tables.UserProfile.tableName
);
backend.postConfirmation.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:PutItem'],
    resources: [tables.UserProfile.tableArn],
  })
);
backend.postConfirmation.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['cognito-idp:AdminAddUserToGroup'],
    resources: [backend.auth.resources.userPool.userPoolArn],
  })
);

// Wire least-privilege table access to allocateSupply Lambda
backend.allocateSupply.addEnvironment('DONATION_TABLE_NAME', tables.Donation.tableName);
backend.allocateSupply.addEnvironment('SHELTER_TABLE_NAME', tables.Shelter.tableName);
backend.allocateSupply.addEnvironment('ALLOCATION_TABLE_NAME', tables.Allocation.tableName);
backend.allocateSupply.addEnvironment('ALLOCATION_BY_DONATION_INDEX', 'byDonationId');
backend.allocateSupply.addEnvironment('PICKUP_TASK_TABLE_NAME', tables.PickupTask.tableName);
backend.allocateSupply.addEnvironment('ACTIVITY_TABLE_NAME', tables.ActivityEvent.tableName);

tables.Donation.grantReadWriteData(backend.allocateSupply.resources.lambda);
tables.Shelter.grantReadWriteData(backend.allocateSupply.resources.lambda);
tables.Allocation.grantReadWriteData(backend.allocateSupply.resources.lambda);
tables.PickupTask.grantReadWriteData(backend.allocateSupply.resources.lambda);
tables.ActivityEvent.grantWriteData(backend.allocateSupply.resources.lambda);

// Wire least-privilege table access to claimPickup Lambda
backend.claimPickup.addEnvironment('PICKUP_TASK_TABLE_NAME', tables.PickupTask.tableName);
backend.claimPickup.addEnvironment('ACTIVITY_TABLE_NAME', tables.ActivityEvent.tableName);

tables.PickupTask.grantReadWriteData(backend.claimPickup.resources.lambda);
tables.ActivityEvent.grantWriteData(backend.claimPickup.resources.lambda);

// Optional Amazon SES permission (configured via environment variables in AWS Amplify Hosting).
// Set SES_IDENTITY_ARN to your verified sender identity ARN to scope this permission to least privilege.
backend.sendNotification.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['ses:SendEmail', 'ses:SendRawEmail'],
    resources: [process.env.SES_IDENTITY_ARN || '*'],
  })
);

export default backend;
