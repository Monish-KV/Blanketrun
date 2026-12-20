import { Amplify } from 'aws-amplify';

/**
 * Dynamically detects whether a real AWS Amplify Gen 2 backend is configured.
 * Supports either:
 *   1. Generated `amplify_outputs.json` at project root (via `ampx sandbox` / Amplify Hosting)
 *   2. Explicit public Vite environment variables (`VITE_AWS_REGION`, `VITE_COGNITO_USER_POOL_ID`,
 *      `VITE_COGNITO_USER_POOL_CLIENT_ID`, `VITE_APPSYNC_URL`).
 *
 * Returns `false` when neither is present so the app explicitly reports Demo Mode
 * rather than faking an AWS connection.
 */
const outputModules: Record<string, { default?: Record<string, unknown> }> =
  typeof import.meta.glob === 'function'
    ? (import.meta.glob('../../amplify_outputs.json', { eager: true }) as Record<
        string,
        { default?: Record<string, unknown> }
      >)
    : {};

function getEnv(key: string): string | undefined {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const val = env?.[key];
  return typeof val === 'string' ? val.trim() : undefined;
}

export interface AwsConfigStatus {
  isConfigured: boolean;
  source: 'amplify_outputs' | 'env_vars' | 'none';
  region?: string;
  hasAppSync: boolean;
}

let configuredOnce = false;
let cachedStatus: AwsConfigStatus | null = null;

export function getAwsConfigStatus(): AwsConfigStatus {
  if (cachedStatus) return cachedStatus;

  const outputsEntry = Object.values(outputModules)[0]?.default;
  if (outputsEntry && typeof outputsEntry === 'object' && 'auth' in outputsEntry) {
    cachedStatus = {
      isConfigured: true,
      source: 'amplify_outputs',
      region:
        typeof outputsEntry.auth === 'object' && outputsEntry.auth !== null && 'aws_region' in outputsEntry.auth
          ? String((outputsEntry.auth as { aws_region?: string }).aws_region ?? '')
          : undefined,
      hasAppSync: 'data' in outputsEntry,
    };
    return cachedStatus;
  }

  const region = getEnv('VITE_AWS_REGION');
  const userPoolId = getEnv('VITE_COGNITO_USER_POOL_ID');
  const userPoolClientId = getEnv('VITE_COGNITO_USER_POOL_CLIENT_ID');
  const appSyncUrl = getEnv('VITE_APPSYNC_URL');

  if (region && userPoolId && userPoolClientId) {
    cachedStatus = {
      isConfigured: true,
      source: 'env_vars',
      region,
      hasAppSync: Boolean(appSyncUrl),
    };
    return cachedStatus;
  }

  cachedStatus = {
    isConfigured: false,
    source: 'none',
    hasAppSync: false,
  };
  return cachedStatus;
}

export function configureAmplifyIfAvailable(): AwsConfigStatus {
  const status = getAwsConfigStatus();
  if (!status.isConfigured || configuredOnce) {
    return status;
  }

  if (status.source === 'amplify_outputs') {
    const outputsEntry = Object.values(outputModules)[0]?.default;
    if (outputsEntry) {
      Amplify.configure(outputsEntry as Parameters<typeof Amplify.configure>[0]);
      configuredOnce = true;
    }
    return status;
  }

  const region = getEnv('VITE_AWS_REGION')!;
  const userPoolId = getEnv('VITE_COGNITO_USER_POOL_ID')!;
  const userPoolClientId = getEnv('VITE_COGNITO_USER_POOL_CLIENT_ID')!;
  const appSyncUrl = getEnv('VITE_APPSYNC_URL');

  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId,
        userPoolClientId,
        signUpVerificationMethod: 'code',
      },
    },
    ...(appSyncUrl
      ? {
          API: {
            GraphQL: {
              endpoint: appSyncUrl,
              region,
              defaultAuthMode: 'userPool' as const,
            },
          },
        }
      : {}),
  });
  configuredOnce = true;
  return status;
}
