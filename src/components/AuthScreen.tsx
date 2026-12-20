import React, { useState } from 'react';
import { ChevronDown, ChevronUp, ShieldCheck } from 'lucide-react';
import { SelfRegisterRole, UserProfile } from '../types/domain';
import {
  cognitoConfirmEmail,
  cognitoConfirmPasswordReset,
  cognitoRegister,
  cognitoRequestPasswordReset,
  cognitoResendVerification,
  cognitoSignIn,
} from '../services/authService';
import { getAwsConfigStatus } from '../services/awsConfig';

type AuthMode = 'signin' | 'register' | 'verify' | 'forgot' | 'reset';

interface AuthScreenProps {
  onAuthenticated: (user: UserProfile) => void;
  onEnterDemoMode: () => void;
}

const INPUT_CLASS =
  'w-full px-3 py-2 text-sm text-[#101C2C] bg-white border border-[#CBD5E1] rounded-md placeholder:text-[#94A3B8] hover:border-[#94A3B8] transition-colors';
const LABEL_CLASS = 'block text-xs font-medium text-[#526071] mb-1';

export function AuthScreen({ onAuthenticated, onEnterDemoMode }: AuthScreenProps) {
  const awsStatus = getAwsConfigStatus();

  const [mode, setMode] = useState<AuthMode>('signin');
  const [showAwsForms, setShowAwsForms] = useState<boolean>(awsStatus.isConfigured);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [requestedRole, setRequestedRole] = useState<SelfRegisterRole>('donor');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const resetMessages = () => {
    setError(null);
    setNotice(null);
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setLoading(true);
    const res = await cognitoSignIn(email, password);
    setLoading(false);
    if (!res.ok) {
      if (res.data?.requiresVerification) {
        setMode('verify');
        setNotice('Enter the verification code sent to your email address.');
      } else {
        setError(res.error ?? 'Sign-in failed.');
      }
      return;
    }
    if (res.data?.user) {
      onAuthenticated(res.data.user);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setLoading(true);
    const res = await cognitoRegister({ fullName, email, password, requestedRole });
    setLoading(false);
    if (!res.ok) {
      setError(res.error ?? 'Registration failed.');
      return;
    }
    setEmail(res.data?.email ?? email);
    setMode('verify');
    setNotice('Account created. Enter the verification code sent by Amazon Cognito to your email.');
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setLoading(true);
    const res = await cognitoConfirmEmail(email, code);
    setLoading(false);
    if (!res.ok) {
      setError(res.error ?? 'Verification failed.');
      return;
    }
    setCode('');
    setMode('signin');
    setNotice('Email verified successfully. You can now sign in.');
  };

  const handleResend = async () => {
    resetMessages();
    setLoading(true);
    const res = await cognitoResendVerification(email);
    setLoading(false);
    if (!res.ok) {
      setError(res.error ?? 'Could not resend code.');
      return;
    }
    setNotice('A new verification code has been requested from Amazon Cognito.');
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setLoading(true);
    const res = await cognitoRequestPasswordReset(email);
    setLoading(false);
    if (!res.ok) {
      setError(res.error ?? 'Could not request password reset.');
      return;
    }
    setMode('reset');
    setNotice('Reset code sent. Check your inbox and choose a new password.');
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setLoading(true);
    const res = await cognitoConfirmPasswordReset(email, code, password);
    setLoading(false);
    if (!res.ok) {
      setError(res.error ?? 'Could not reset password.');
      return;
    }
    setCode('');
    setPassword('');
    setMode('signin');
    setNotice('Password reset successfully. Sign in with your new password.');
  };

  return (
    <div className="min-h-screen bg-[#F5F7FA] flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-4">
        <div className="text-center space-y-1.5">
          <div className="inline-flex items-center gap-2">
            <span className="w-7 h-7 rounded bg-[#2563EB] flex items-center justify-center">
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M2.5 5.5H13.5M2.5 8.5H10.5M2.5 11.5H8"
                  stroke="#FFFFFF"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                />
              </svg>
            </span>
            <span className="text-lg font-semibold tracking-tight text-[#101C2C]">
              BlanketRun
            </span>
          </div>
          <p className="text-xs text-[#526071]">
            Winter Relief Allocation & Warmth Gap Platform
          </p>
        </div>

        {/* Prototype Mode primary entry when AWS is not configured */}
        {!awsStatus.isConfigured && (
          <div className="bg-white border border-[#E2E8F0] rounded-lg p-6 space-y-4">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#FFFBEB] border border-[#FDE68A] text-xs font-medium text-[#92400E]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#D97706]" aria-hidden="true" />
                Prototype Mode — AWS services not connected
              </div>
              <h1 className="text-base font-semibold text-[#101C2C] pt-1">
                Explore the working prototype
              </h1>
              <p className="text-xs text-[#526071] leading-relaxed">
                No AWS credentials, Cognito login, or email verification are required. Demo data, simulated role switching, and email previews run locally in your browser via <span className="font-mono">localStorage</span>.
              </p>
            </div>

            <button
              type="button"
              onClick={onEnterDemoMode}
              className="w-full px-4 py-2.5 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-md transition-colors"
            >
              Enter Demo Mode
            </button>

            <div className="pt-2 border-t border-[#E2E8F0]">
              <button
                type="button"
                onClick={() => setShowAwsForms((prev) => !prev)}
                className="w-full flex items-center justify-between text-xs font-medium text-[#526071] hover:text-[#101C2C] py-1"
              >
                <span>Amazon Cognito sign-in (retained for future deployment)</span>
                {showAwsForms ? (
                  <ChevronUp className="w-4 h-4 text-[#64748B]" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[#64748B]" />
                )}
              </button>
            </div>
          </div>
        )}

        {showAwsForms && (
          <div className="bg-white border border-[#E2E8F0] rounded-lg p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[#101C2C]">
                {mode === 'signin' && 'Sign in'}
                {mode === 'register' && 'Create account'}
                {mode === 'verify' && 'Verify email'}
                {mode === 'forgot' && 'Forgot password'}
                {mode === 'reset' && 'Reset password'}
              </h2>
              <span className="text-[11px] text-[#64748B] whitespace-nowrap">
                {awsStatus.isConfigured ? 'Amazon Cognito' : 'Inactive until deployed'}
              </span>
            </div>

            {!awsStatus.isConfigured && (
              <div className="px-3 py-2 bg-[#F8FAFC] border border-[#E2E8F0] rounded-md text-xs text-[#526071] leading-relaxed">
                This Cognito authentication interface is preserved for future AWS Amplify Gen 2 deployment (see <span className="font-mono">AWS_DEPLOYMENT.md</span>). Use <span className="font-medium text-[#101C2C]">Enter Demo Mode</span> above to run the prototype now.
              </div>
            )}

            {error && (
              <div className="px-3 py-2 text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-md">
                {error}
              </div>
            )}

            {notice && (
              <div className="px-3 py-2 text-xs text-[#15803D] bg-[#F0FDF4] border border-[#BBF7D0] rounded-md">
                {notice}
              </div>
            )}

            {mode === 'signin' && (
              <form onSubmit={handleSignIn} className="space-y-3.5">
                <div>
                  <label className={LABEL_CLASS} htmlFor="auth-email">Email</label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="auth-password">Password</label>
                  <input
                    id="auth-password"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading || !awsStatus.isConfigured}
                  className="w-full px-4 py-2.5 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-[#93C5FD] disabled:cursor-not-allowed rounded-md transition-colors"
                >
                  {loading ? 'Signing in...' : 'Sign in'}
                </button>
                <div className="flex items-center justify-between text-xs pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      resetMessages();
                      setMode('register');
                    }}
                    className="text-[#2563EB] hover:underline font-medium"
                  >
                    Create account
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      resetMessages();
                      setMode('forgot');
                    }}
                    className="text-[#526071] hover:text-[#101C2C]"
                  >
                    Forgot password?
                  </button>
                </div>
              </form>
            )}

            {mode === 'register' && (
              <form onSubmit={handleRegister} className="space-y-3.5">
                <div>
                  <label className={LABEL_CLASS} htmlFor="reg-name">Full name</label>
                  <input
                    id="reg-name"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="reg-email">Email</label>
                  <input
                    id="reg-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="reg-password">Password (min 8 characters)</label>
                  <input
                    id="reg-password"
                    type="password"
                    minLength={8}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="reg-role">Account type</label>
                  <select
                    id="reg-role"
                    value={requestedRole}
                    onChange={(e) => setRequestedRole(e.target.value as SelfRegisterRole)}
                    className={INPUT_CLASS}
                  >
                    <option value="donor">Donor</option>
                    <option value="volunteer">Volunteer</option>
                  </select>
                  <p className="mt-1 text-[11px] text-[#64748B]">
                    Administrator and Shelter Manager roles are assigned only by an existing administrator.
                  </p>
                </div>
                <button
                  type="submit"
                  disabled={loading || !awsStatus.isConfigured}
                  className="w-full px-4 py-2.5 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-[#93C5FD] disabled:cursor-not-allowed rounded-md transition-colors"
                >
                  {loading ? 'Creating account...' : 'Register'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetMessages();
                    setMode('signin');
                  }}
                  className="w-full text-xs text-[#526071] hover:text-[#101C2C] pt-1"
                >
                  Already have an account? Sign in
                </button>
              </form>
            )}

            {mode === 'verify' && (
              <form onSubmit={handleVerify} className="space-y-3.5">
                <div>
                  <label className={LABEL_CLASS} htmlFor="ver-email">Email</label>
                  <input
                    id="ver-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="ver-code">Verification code</label>
                  <input
                    id="ver-code"
                    required
                    inputMode="numeric"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    className={`${INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading || !awsStatus.isConfigured}
                  className="w-full px-4 py-2.5 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-[#93C5FD] rounded-md transition-colors"
                >
                  {loading ? 'Verifying...' : 'Verify email'}
                </button>
                <div className="flex items-center justify-between text-xs pt-1">
                  <button
                    type="button"
                    onClick={handleResend}
                    disabled={loading || !awsStatus.isConfigured}
                    className="text-[#2563EB] hover:underline font-medium"
                  >
                    Resend code
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      resetMessages();
                      setMode('signin');
                    }}
                    className="text-[#526071] hover:text-[#101C2C]"
                  >
                    Back to sign in
                  </button>
                </div>
              </form>
            )}

            {mode === 'forgot' && (
              <form onSubmit={handleForgot} className="space-y-3.5">
                <div>
                  <label className={LABEL_CLASS} htmlFor="fg-email">Account email</label>
                  <input
                    id="fg-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading || !awsStatus.isConfigured}
                  className="w-full px-4 py-2.5 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-[#93C5FD] rounded-md transition-colors"
                >
                  {loading ? 'Sending code...' : 'Send reset code'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetMessages();
                    setMode('signin');
                  }}
                  className="w-full text-xs text-[#526071] hover:text-[#101C2C] pt-1"
                >
                  Back to sign in
                </button>
              </form>
            )}

            {mode === 'reset' && (
              <form onSubmit={handleReset} className="space-y-3.5">
                <div>
                  <label className={LABEL_CLASS} htmlFor="rs-code">Reset code</label>
                  <input
                    id="rs-code"
                    required
                    inputMode="numeric"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    className={`${INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS} htmlFor="rs-pass">New password (min 8 characters)</label>
                  <input
                    id="rs-pass"
                    type="password"
                    minLength={8}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading || !awsStatus.isConfigured}
                  className="w-full px-4 py-2.5 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-[#93C5FD] rounded-md transition-colors"
                >
                  {loading ? 'Updating password...' : 'Reset password'}
                </button>
              </form>
            )}
          </div>
        )}

        <div className="flex items-center justify-center gap-1.5 text-[11px] text-[#64748B]">
          <ShieldCheck className="w-3.5 h-3.5 text-[#64748B]" />
          <span>AWS Amplify Gen 2 backend code retained for future deployment.</span>
        </div>
      </div>
    </div>
  );
}
