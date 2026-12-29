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
  'w-full px-3 py-2 rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant text-sm text-dark-on-surface placeholder:text-dark-outline focus:outline-none focus:border-dark-primary/70 focus-visible:ring-2 focus-visible:ring-dark-primary/70';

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
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-dark-surface-container-lowest/80 backdrop-blur-md font-body"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-md max-h-[90vh] overflow-y-auto custom-scrollbar bg-dark-surface-container-low border border-dark-outline-variant rounded-2xl p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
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
            className="p-1.5 rounded-lg text-dark-on-surface-variant hover:text-dark-on-surface hover:bg-dark-surface-container-high transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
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
                <div className="grid grid-cols-4 gap-2">
                  {AVATAR_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setAvatarId(preset.id)}
                      title={preset.label}
                      className={`flex flex-col items-center gap-1 p-2 rounded-xl border transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
                        avatarId === preset.id
                          ? 'border-dark-secondary/70 bg-dark-secondary-container/25'
                          : 'border-dark-outline-variant bg-dark-surface-container hover:border-dark-outline/60'
                      }`}
                    >
                      <AvatarBadge avatarId={preset.id} size="sm" />
                      <span
                        className={`text-[10px] font-display font-semibold tracking-wider uppercase ${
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
            className="w-full py-2.5 rounded-xl bg-dark-primary text-dark-on-primary font-display font-bold tracking-wider uppercase text-sm shadow-md hover:brightness-110 transition-all disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70"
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
                className="text-dark-primary hover:text-dark-on-primary-container font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 rounded"
              >
                Back to sign in
              </button>
            ) : mode === 'login' ? (
              <div className="flex flex-col items-center gap-2">
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="text-dark-primary hover:text-dark-on-primary-container font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 rounded"
                >
                  Create an account
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  className="text-dark-primary hover:text-dark-on-primary-container font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 rounded"
                >
                  Forgot Password?
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="text-dark-primary hover:text-dark-on-primary-container font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 rounded"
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