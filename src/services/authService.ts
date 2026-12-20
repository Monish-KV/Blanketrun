import {
  confirmResetPassword,
  confirmSignUp,
  fetchAuthSession,
  fetchUserAttributes,
  getCurrentUser,
  resendSignUpCode,
  resetPassword,
  signIn,
  signOut,
  signUp,
} from 'aws-amplify/auth';
import { SelfRegisterRole, ServiceResult, UserProfile, UserRole } from '../types/domain';
import { configureAmplifyIfAvailable } from './awsConfig';
import { isAllowedSelfRegisterRole } from './rbac';

export function mapCognitoGroupsToRole(groups: unknown): UserRole {
  if (!Array.isArray(groups)) return 'donor';
  const normalized = groups.map((g) => String(g));
  if (normalized.includes('Administrator')) return 'administrator';
  if (normalized.includes('ShelterManager')) return 'shelter_manager';
  if (normalized.includes('Volunteer')) return 'volunteer';
  return 'donor';
}

export function validateRegistrationInput(input: {
  fullName: string;
  email: string;
  password: string;
  requestedRole: string;
}): string | null {
  if (!input.fullName.trim() || input.fullName.trim().length < 2) {
    return 'Please enter your full name (at least 2 characters).';
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) {
    return 'Please enter a valid email address.';
  }
  if (input.password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (!isAllowedSelfRegisterRole(input.requestedRole)) {
    return 'Self-registration is restricted to Donor or Volunteer accounts. Privileged roles are assigned by an administrator.';
  }
  return null;
}

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === 'object' && 'message' in err && typeof err.message === 'string') {
    return err.message;
  }
  return fallback;
}

export async function getActiveCognitoUser(): Promise<UserProfile | null> {
  const status = configureAmplifyIfAvailable();
  if (!status.isConfigured) return null;

  try {
    const user = await getCurrentUser();
    const [session, attributes] = await Promise.all([
      fetchAuthSession(),
      fetchUserAttributes(),
    ]);
    const idTokenPayload = session.tokens?.idToken?.payload ?? {};
    const role = mapCognitoGroupsToRole(idTokenPayload['cognito:groups']);
    const now = new Date().toISOString();

    return {
      id: user.userId,
      email: attributes.email ?? user.signInDetails?.loginId ?? '',
      fullName: attributes.name ?? attributes.email ?? 'Member',
      role,
      assignedShelterId: attributes['custom:assignedShelterId'] || undefined,
      phone: attributes.phone_number || undefined,
      emailVerified: attributes.email_verified === 'true',
      createdAt: now,
      updatedAt: now,
    };
  } catch {
    return null;
  }
}

export async function cognitoSignIn(
  email: string,
  password: string
): Promise<ServiceResult<{ user?: UserProfile; requiresVerification?: boolean }>> {
  const status = configureAmplifyIfAvailable();
  if (!status.isConfigured) {
    return {
      ok: false,
      error: 'AWS Cognito is not configured in this environment. Deploy Amplify Gen 2 or set VITE_COGNITO_* variables.',
    };
  }
  if (!email.trim() || !password) {
    return { ok: false, error: 'Email and password are required.' };
  }

  try {
    const res = await signIn({ username: email.trim().toLowerCase(), password });
    if (res.nextStep.signInStep === 'CONFIRM_SIGN_UP') {
      return {
        ok: false,
        data: { requiresVerification: true },
        error: 'Please verify your email address using the code sent by Cognito.',
      };
    }
    const profile = await getActiveCognitoUser();
    if (!profile) {
      return { ok: false, error: 'Signed in, but could not load authenticated user profile.' };
    }
    return { ok: true, data: { user: profile } };
  } catch (err) {
    return { ok: false, error: extractErrorMessage(err, 'Unable to sign in. Check your email and password.') };
  }
}

export async function cognitoRegister(input: {
  fullName: string;
  email: string;
  password: string;
  requestedRole: SelfRegisterRole;
}): Promise<ServiceResult<{ email: string }>> {
  const status = configureAmplifyIfAvailable();
  if (!status.isConfigured) {
    return {
      ok: false,
      error: 'AWS Cognito is not configured in this environment.',
    };
  }

  const validationError = validateRegistrationInput(input);
  if (validationError) return { ok: false, error: validationError };

  try {
    const normalizedEmail = input.email.trim().toLowerCase();
    await signUp({
      username: normalizedEmail,
      password: input.password,
      options: {
        userAttributes: {
          email: normalizedEmail,
          name: input.fullName.trim(),
          'custom:requestedRole': input.requestedRole,
        },
        autoSignIn: false,
      },
    });
    return { ok: true, data: { email: normalizedEmail } };
  } catch (err) {
    return { ok: false, error: extractErrorMessage(err, 'Registration failed. Please try again.') };
  }
}

export async function cognitoConfirmEmail(
  email: string,
  code: string
): Promise<ServiceResult<void>> {
  const status = configureAmplifyIfAvailable();
  if (!status.isConfigured) {
    return { ok: false, error: 'AWS Cognito is not configured in this environment.' };
  }
  if (!email.trim() || !code.trim()) {
    return { ok: false, error: 'Email and verification code are required.' };
  }

  try {
    await confirmSignUp({
      username: email.trim().toLowerCase(),
      confirmationCode: code.trim(),
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: extractErrorMessage(err, 'Invalid or expired verification code.') };
  }
}

export async function cognitoResendVerification(email: string): Promise<ServiceResult<void>> {
  const status = configureAmplifyIfAvailable();
  if (!status.isConfigured) {
    return { ok: false, error: 'AWS Cognito is not configured in this environment.' };
  }
  if (!email.trim()) {
    return { ok: false, error: 'Please enter your email address first.' };
  }

  try {
    await resendSignUpCode({ username: email.trim().toLowerCase() });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: extractErrorMessage(err, 'Could not resend verification code.') };
  }
}

export async function cognitoRequestPasswordReset(email: string): Promise<ServiceResult<void>> {
  const status = configureAmplifyIfAvailable();
  if (!status.isConfigured) {
    return { ok: false, error: 'AWS Cognito is not configured in this environment.' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }

  try {
    await resetPassword({ username: email.trim().toLowerCase() });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: extractErrorMessage(err, 'Could not initiate password reset.') };
  }
}

export async function cognitoConfirmPasswordReset(
  email: string,
  code: string,
  newPassword: string
): Promise<ServiceResult<void>> {
  const status = configureAmplifyIfAvailable();
  if (!status.isConfigured) {
    return { ok: false, error: 'AWS Cognito is not configured in this environment.' };
  }
  if (!email.trim() || !code.trim()) {
    return { ok: false, error: 'Email and reset code are required.' };
  }
  if (newPassword.length < 8) {
    return { ok: false, error: 'New password must be at least 8 characters long.' };
  }

  try {
    await confirmResetPassword({
      username: email.trim().toLowerCase(),
      confirmationCode: code.trim(),
      newPassword,
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: extractErrorMessage(err, 'Could not reset password. Check the code and try again.') };
  }
}

export async function cognitoSignOut(): Promise<void> {
  const status = configureAmplifyIfAvailable();
  if (!status.isConfigured) return;
  try {
    await signOut();
  } catch {
    // Allow local UI sign-out cleanup even if network sign-out fails
  }
}
