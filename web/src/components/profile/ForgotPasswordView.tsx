import { useState } from 'react';
import { useAuth } from '../../hooks/useAuth.tsx';
import { api } from '../../utils/apiClient.ts';

type ForgotStage = 'email' | 'otp' | 'password';

interface ForgotPasswordViewProps {
  /** Fired once the password has been reset; the parent decides what to do (close the modal, etc.). */
  onDone: () => void;
}

const LABEL_CLASS = 'block text-[10px] font-display font-semibold tracking-wider text-dark-on-surface-variant uppercase mb-1';

const INPUT_CLASS =
  'w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant text-base sm:text-sm text-dark-on-surface placeholder:text-dark-outline focus:outline-none focus:border-dark-primary/70 focus-visible:ring-2 focus-visible:ring-dark-primary/70';

/**
 * Three-stage forgot-password flow: email → user id + OTP → new password.
 *
 * The OTP-verified reset token is ephemeral and single-use, so it is held in
 * closure state and consumed by the reset-password call — it is never persisted
 * via `setAuthToken`. Fields reset on stage advance; inline rose `ApiError`
 * messages render on failure. `onDone` fires once the password has been reset.
 */
export const ForgotPasswordView: React.FC<ForgotPasswordViewProps> = ({ onDone }) => {
  const { forgotPassword, resetPassword } = useAuth();

  const [stage, setStage] = useState<ForgotStage>('email');
  const [email, setEmail] = useState('');
  const [userId, setUserId] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const startOver = (): void => {
    setStage('email');
    setEmail('');
    setUserId('');
    setOtp('');
    setNewPassword('');
    setToken(null);
    setError(null);
  };

  const handleSubmit = async (event: React.SyntheticEvent): Promise<void> => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      if (stage === 'email') {
        await forgotPassword(email.trim());
        setStage('otp');
        setEmail('');
      } else if (stage === 'otp') {
        const res = await api.verifyAndResetPassword(userId.trim(), otp.trim());
        setToken(res.token);
        setUserId('');
        setOtp('');
        setStage('password');
      } else {
        await resetPassword(token ?? '', newPassword);
        onDone();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const submitLabel = submitting
    ? 'Please wait…'
    : stage === 'email'
      ? 'Send verification code'
      : stage === 'otp'
        ? 'Verify code'
        : 'Reset password';

  return (
    <div onSubmit={handleSubmit} className="space-y-4">
      {stage === 'email' && (
        <div>
          <label htmlFor="forgot-email" className={LABEL_CLASS}>
            Email <span className="text-dark-error">*</span>
          </label>
          <input
            id="forgot-email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
            autoComplete="email"
            placeholder="you@example.com"
            className={INPUT_CLASS}
          />
        </div>
      )}

      {stage === 'otp' && (
        <>
          <div>
            <label htmlFor="forgot-user-id" className={LABEL_CLASS}>
              User ID
            </label>
            <input
              id="forgot-user-id"
              type="text"
              value={userId}
              onChange={(event) => setUserId(event.target.value)}
              required
              placeholder="Player id"
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label htmlFor="forgot-otp" className={LABEL_CLASS}>
              Verification code
            </label>
            <input
              id="forgot-otp"
              type="text"
              inputMode="numeric"
              value={otp}
              onChange={(event) => setOtp(event.target.value)}
              required
              placeholder="6-digit code"
              className={`${INPUT_CLASS} font-arena-mono tracking-wider tabular-nums`}
            />
          </div>
        </>
      )}

      {stage === 'password' && (
        <div>
          <label htmlFor="forgot-new-password" className={LABEL_CLASS}>
            New password
          </label>
          <input
            id="forgot-new-password"
            type="password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            required
            minLength={8}
            autoComplete="new-password"
            className={INPUT_CLASS}
          />
        </div>
      )}

      {error && (
        <p className="text-xs text-dark-error" role="alert">
          {error}
        </p>
      )}

      <button
        type="button"
        onClick={handleSubmit}
        disabled={submitting}
        className="w-full min-h-[44px] py-2.5 rounded-xl bg-dark-primary text-dark-on-primary font-display font-bold tracking-wider uppercase text-sm shadow-md hover:brightness-110 transition-all disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
      >
        {submitLabel}
      </button>

      <p className="mt-4 text-center text-xs text-dark-on-surface-variant">
        <button
          type="button"
          onClick={startOver}
          className="inline-flex items-center justify-center px-2 py-2 min-h-[40px] sm:min-h-0 sm:py-0 text-dark-primary hover:text-dark-on-primary-container font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 rounded"
        >
          Start over
        </button>
      </p>
    </div>
  );
};
