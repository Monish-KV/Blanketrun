import { defineAuth } from '@aws-amplify/backend';
import { postConfirmation } from './post-confirmation/resource';

/**
 * Amazon Cognito authentication configuration via AWS Amplify Gen 2.
 *
 * - Email + password sign-in with mandatory email verification code.
 * - Forgot password / recovery code sent via Cognito email delivery.
 * - Four role groups enforced server-side by AppSync and Lambda.
 * - New users NEVER receive Administrator or ShelterManager automatically;
 *   the post-confirmation trigger assigns a safe default group (Donor or Volunteer).
 */
export const auth = defineAuth({
  loginWith: {
    email: {
      verificationEmailStyle: 'CODE',
      verificationEmailSubject: 'Verify your BlanketRun account',
      verificationEmailBody: (createCode) =>
        `Your BlanketRun email verification code is ${createCode()}. Enter this code in the app to activate your account.`,
    },
  },
  userAttributes: {
    fullname: {
      required: true,
      mutable: true,
    },
    phoneNumber: {
      required: false,
      mutable: true,
    },
    'custom:requestedRole': {
      dataType: 'String',
      mutable: false,
    },
    'custom:assignedShelterId': {
      dataType: 'String',
      mutable: true,
    },
  },
  groups: ['Administrator', 'ShelterManager', 'Donor', 'Volunteer'],
  triggers: {
    postConfirmation,
  },
  accountRecovery: 'EMAIL_ONLY',
});
