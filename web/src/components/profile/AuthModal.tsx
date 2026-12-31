import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth.tsx';
import { AVATAR_PRESETS } from '../../utils/avatarPresets.ts';
import type { AvatarId } from '../../types/profile.ts';
import { AvatarBadge } from './AvatarBadge.tsx';
import { ForgotPasswordView } from './ForgotPasswordView.tsx';

type AuthMode = 'login' | 'register' | 'forgot';

export interface AuthModalProps {
  open: boolean;
  onClose: () => void;
}

const LABEL_CLASS = 'block text-[10px] font-display font-semibold tracking-wider text-dark-on-surface-variant uppercase mb-1';

const INPUT_CLASS =
  'w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant text-base sm:text-sm text-dark-on-surface placeholder:text-dark-outline focus:outline-none focus:border-dark-primary/70 focus-visible:ring-2 focus-visible:ring-dark-primary/70';

/**
 * Login/register dialog. Fields reset every time the dialog opens; server
 * error messages (ApiError.message) render inline in rose. Escape key and
 * backdrop click close it; `open=false` renders nothing.
 */
export const AuthModal: React.FC<AuthModalProps> = ({ open, onClose }) => {
  const { login, register } = useAuth();

  const [mode, setMode] = useState<AuthMode>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [avatarId, setAvatarId] = useState<AvatarId>('duelist');
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Fresh slate each time the dialog opens.
  useEffect(() => {
    if (!open) return;
    setMode('login');
    setUsername('');
    setPassword('');
    setDisplayName('');
    setAvatarId('duelist');
    setEmail('');
    setError(null);
    setSubmitting(false);
  }, [open]);

  // Escape closes the dialog.
  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const switchMode = (next: AuthMode): void => {
    setMode(next);
    setPassword('');
    setError(null);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      if (mode === 'login') {
        await login(username.trim(), password);
      } else {
        await register(username.trim(), password, displayName.trim(), avatarId, email.trim());
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] bg-dark-surface-container-lowest/80 backdrop-blur-md font-body"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-md max-h-[92dvh] flex flex-col overflow-hidden bg-dark-surface-container-low border border-dark-outline-variant rounded-2xl shadow-2xl"
      >
        <div className="shrink-0 flex items-start justify-between gap-4 px-4 pt-4 pb-3 sm:px-6 sm:pt-6 sm:pb-4 border-b border-dark-outline-variant/60">
          <div className="min-w-0">
            <h2
              id="auth-modal-title"
              className="font-display font-bold text-lg tracking-wider text-dark-on-surface"
            >
              {mode === 'login' ? 'Sign In' : 'Create Account'}
            </h2>
            <p className="text-xs text-dark-on-surface-variant mt-0.5">
              {mode === 'login'
                ? 'Welcome back, duelist.'
                : 'Track your duels and climb the rankings.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center p-1.5 rounded-lg text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container-high transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar px-4 py-4 sm:px-6 sm:py-5 space-y-4">
          {mode === 'forgot' ? (
            <ForgotPasswordView onDone={onClose} />
          ) : (
          <>
          <div>
            <label htmlFor="auth-username" className={LABEL_CLASS}>
              Username
            </label>
            <input
              id="auth-username"
              type="text"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              required
              autoComplete="username"
              placeholder="3–32 letters, numbers, underscores"
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label htmlFor="auth-password" className={LABEL_CLASS}>
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              minLength={mode === 'register' ? 8 : undefined}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              className={INPUT_CLASS}
            />
          </div>

          {mode === 'register' && (
            <>
              <div>
                <label htmlFor="auth-display-name" className={LABEL_CLASS}>
                  Display name (optional)
                </label>
                <input
                  id="auth-display-name"
                  type="text"
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  maxLength={32}
                  placeholder="Defaults to your username"
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label htmlFor="auth-email" className={LABEL_CLASS}>
                  Email <span className="text-dark-error">*</span>
                </label>
                <input
                  id="auth-email"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                  autoComplete="email"
                  placeholder="you@example.com"
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <p className={LABEL_CLASS}>Avatar</p>
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {AVATAR_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setAvatarId(preset.id)}
                      title={preset.label}
                      className={`min-h-[44px] flex flex-col items-center gap-1 p-2 rounded-xl border transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
                        avatarId === preset.id
                          ? 'border-dark-secondary/70 bg-dark-secondary-container/25'
                          : 'border-dark-outline-variant bg-dark-surface-container hover:border-dark-outline/60'
                      }`}
                    >
                      <AvatarBadge avatarId={preset.id} size="sm" />
                      <span
                        className={`text-[10px] font-display font-semibold tracking-wider uppercase whitespace-nowrap ${
                          avatarId === preset.id ? 'text-dark-secondary' : 'text-dark-on-surface-variant'
                        }`}
                      >
                        {preset.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {error && (
            <p className="text-xs text-dark-error" role="alert">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[44px] py-2.5 rounded-xl bg-dark-primary text-dark-on-primary font-display font-bold tracking-wider uppercase text-sm shadow-md hover:brightness-110 transition-all disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
          >
            {submitting ? 'Please wait…' : mode === 'login' ? 'Sign In' : 'Register'}
          </button>
          </>
          )}

          <div className="mt-4 text-center text-xs text-dark-on-surface-variant">
            {mode === 'login' ? 'New to Duel Masters?' : mode === 'register' ? 'Already have an account?' : 'Remembered your password?'}{' '}
            {mode === 'forgot' ? (
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="inline-flex items-center justify-center px-2 py-2 min-h-[40px] sm:min-h-0 sm:py-0 text-dark-primary hover:text-dark-on-primary-container font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 rounded"
              >
                Back to sign in
              </button>
            ) : mode === 'login' ? (
              <div className="flex flex-col items-center gap-0.5 sm:gap-2 mt-1">
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="inline-flex items-center justify-center px-2 py-2 min-h-[40px] sm:min-h-0 sm:py-0 text-dark-primary hover:text-dark-on-primary-container font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 rounded"
                >
                  Create an account
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  className="inline-flex items-center justify-center px-2 py-2 min-h-[40px] sm:min-h-0 sm:py-0 text-dark-primary hover:text-dark-on-primary-container font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 rounded"
                >
                  Forgot Password?
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="inline-flex items-center justify-center px-2 py-2 min-h-[40px] sm:min-h-0 sm:py-0 text-dark-primary hover:text-dark-on-primary-container font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 rounded"
              >
                Sign in
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};