# AWS Amplify Gen 2 Deployment Guide — BlanketRun

This repository includes a complete AWS Amplify Gen 2 backend definition under `amplify/` (Amazon Cognito, AppSync GraphQL API, DynamoDB tables, and AWS Lambda functions). No live AWS resources have been provisioned from this workspace yet. Follow the steps below to deploy to your own AWS account.

## Architecture Overview

- **Frontend Hosting**: AWS Amplify Hosting (Vite React SPA, built with `amplify.yml`)
- **Authentication**: Amazon Cognito User Pool (`amplify/auth/resource.ts`)
  - Email sign-in, 6-digit email verification code (`CODE`), email password recovery (`EMAIL_ONLY`)
  - Groups: `Administrator`, `ShelterManager`, `Donor`, `Volunteer`
  - Post-confirmation trigger (`amplify/auth/post-confirmation/handler.ts`) assigns only safe self-registration groups (`Donor` or `Volunteer`) and writes `UserProfile` idempotently.
- **Data Layer**: AWS AppSync + Amazon DynamoDB (`amplify/data/resource.ts`)
  - Models: `UserProfile`, `Shelter`, `Donation`, `Allocation` (with `byDonationId` and `byShelterId` indexes), `PickupTask`, `ActivityEvent`, `AppNotification`
- **Backend Lambda Functions**:
  - `allocateSupply`: Admin-only atomic allocation using DynamoDB `TransactWriteCommand` with idempotency key protection and recorded-allocation checks.
  - `claimPickup`: Volunteer/Admin atomic conditional claiming (`ConditionExpression`) with optimistic `expectedVersion` checks and ownership-verified status transitions.
  - `sendNotification`: Optional Amazon SES email sender (returns `{ sent: false, configured: false }` if `SES_FROM_EMAIL` is unset).
  - `weatherContext`: Optional HTTPS weather lookup restricted to allowlisted public weather hosts (`api.openweathermap.org`, `api.weatherapi.com`, `api.open-meteo.com`). Falls back explicitly to `{ isSimulated: true }` if `WEATHER_API_KEY` / `WEATHER_API_BASE_URL` are unset.

## Prerequisites

1. An AWS account with permissions to deploy CloudFormation, Cognito, AppSync, DynamoDB, Lambda, IAM, and Amplify Hosting.
2. Node.js 20+ (this project was checked on Node 22).
3. Git repository (GitHub, GitLab, Bitbucket, or CodeCommit) connected to AWS Amplify Hosting.
4. AWS CLI configured locally (`aws configure`) if running a sandbox.

## 1. Install backend dependencies

The `amplify/` backend uses its own isolated `package.json` and TypeScript 5 configuration:

```bash
npm install
npm --prefix amplify install
```

## 2. Test locally with an Amplify Gen 2 cloud sandbox

```bash
npx ampx sandbox
```

This deploys an isolated Cognito User Pool, AppSync API, DynamoDB tables, and Lambda functions to your AWS account and generates `amplify_outputs.json` at the project root.

Once `amplify_outputs.json` exists, `src/services/awsConfig.ts` automatically detects it, switches the app out of Demo Mode, and enables real Cognito sign-in and AppSync reads/mutations.

## 3. Deploy to production via AWS Amplify Hosting

1. Commit and push this repository to your Git provider (do **not** commit `amplify_outputs.json` or any `.env` file containing secrets).
2. Open **AWS Amplify Console → Create new app → Host web app**.
3. Select your repository and branch. Amplify automatically detects `amplify.yml` in the root directory.
4. Confirm the build specification runs:
   - Backend: `npx ampx pipeline-deploy --branch $AWS_BRANCH --app-id $AWS_APP_ID`
   - Frontend: `npm run lint`, `npm test`, and `npm run build` (outputs `dist/`).
5. Save and deploy.

## 4. Environment Variables (Optional Server-Side Features)

Set these **server-side** environment variables in **AWS Amplify Console → App settings → Environment variables** if you enable SES email delivery or live weather lookups. Never prefix secrets with `VITE_`.

| Variable | Purpose | Required? |
| --- | --- | --- |
| `SES_FROM_EMAIL` | Verified Amazon SES sender email for optional notification emails | Optional |
| `SES_REGION` | AWS region of your verified SES identity (e.g. `ap-south-1`) | Optional |
| `SES_IDENTITY_ARN` | Verified SES identity ARN to scope `ses:SendEmail` IAM permission to least privilege | Recommended if using SES |
| `WEATHER_API_KEY` | API key for allowlisted external weather provider | Optional |
| `WEATHER_API_BASE_URL` | Base HTTPS URL (`api.openweathermap.org`, `api.weatherapi.com`, or `api.open-meteo.com`) | Optional |

### Optional Frontend Override Variables

If you connect the built SPA to an existing Cognito/AppSync stack instead of using the generated `amplify_outputs.json`, set these **public** client variables:

- `VITE_AWS_REGION`
- `VITE_COGNITO_USER_POOL_ID`
- `VITE_COGNITO_USER_POOL_CLIENT_ID`
- `VITE_APPSYNC_URL`

## 5. Email Verification & Amazon SES Production Access

- Cognito's default email sender is limited to low daily volume and sandbox testing.
- For production sign-ups and password resets across arbitrary email addresses:
  1. Verify your sender email or domain in **Amazon SES** in your deployment region.
  2. Request **SES Production Access** to exit the sandbox.
  3. Configure Cognito User Pool email settings to send via your verified SES identity.

## 6. Promoting the First Administrator & Shelter Manager

Self-registration strictly permits only `Donor` and `Volunteer` accounts. To assign privileged roles:

1. Register and verify the user's email normally through the app.
2. Open **Amazon Cognito Console → User Pools → `<your pool>` → Users**.
3. Open the verified user and click **Add user to group**:
   - Add to `Administrator` for full allocation, shelter creation/deletion, and volunteer assignment rights.
   - Add to `ShelterManager` for shelter inventory management (and optionally set custom attribute `custom:assignedShelterId`, e.g. `SHL-101`).
4. Have the user sign out and sign back in so the updated `cognito:groups` claim is included in their ID token.

Or via AWS CLI:

```bash
aws cognito-idp admin-add-user-to-group \
  --user-pool-id <USER_POOL_ID> \
  --username <USER_EMAIL_OR_SUB> \
  --group-name Administrator
```

## 7. Verification Checklist After Deployment

1. Register a new `Donor` account → confirm verification code email arrives → verify code → sign in.
2. Attempt to register with a privileged role via devtools/API → confirm `postConfirmation` trigger only grants `Donor` or `Volunteer`.
3. Inspect DynamoDB tables (`Shelter`, `Donation`, `Allocation`, `PickupTask`, `UserProfile`) in the AWS Console to confirm records persist across browsers/devices.
4. Test `approveAllocationAction` as an `Administrator` and verify donation balance decreases and a `PickupTask` is created atomically.
5. Attempt `claimPickupTaskAction` from two sessions concurrently on the same task → confirm only one succeeds and the second receives a conflict error.
6. Confirm **CloudWatch Logs** show no unhandled errors in `postConfirmation`, `allocateSupply`, `claimPickup`, `sendNotification`, or `weatherContext`.
