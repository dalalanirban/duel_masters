import { useState } from 'react';
import { Swords } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth.tsx';
import { AVATAR_PRESETS } from '../../utils/avatarPresets.ts';
import type { AvatarId } from '../../types/profile.ts';
import { AvatarBadge } from './AvatarBadge.tsx';
import { ForgotPasswordView } from './ForgotPasswordView.tsx';

type AuthMode = 'login' | 'register' | 'forgot';

/**
 * Full-page auth gate. Presents register/login so the app cannot be entered as a
 * guest. Fields reset when the mode switches; server error messages
 * (ApiError.message) render inline in rose. On success the consuming app renders.
 */
export const AuthPage: React.FC = () => {
  const { login, register } = useAuth();

  const [mode, setMode] = useState<AuthMode>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [avatarId, setAvatarId] = useState<AvatarId>('duelist');
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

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
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const isLogin = mode === 'login';

  return (
    <div className="min-h-[100dvh] w-full bg-dark-background flex flex-col items-center p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] overflow-y-auto text-dark-on-surface font-body">
      <div className="my-auto w-full max-w-md flex flex-col items-center">
      <div className="mb-5 sm:mb-6 flex flex-col items-center gap-3 text-center">
        <div className="flex items-center justify-center w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-dark-secondary text-dark-on-secondary shadow-lg">
          <Swords className="w-7 h-7 sm:w-8 sm:h-8 fill-current" />
        </div>
        <div>
          <h1 className="font-display font-bold text-2xl tracking-wider text-dark-on-surface">
            DUEL MASTERS
          </h1>
          <p className="text-sm text-dark-on-surface-variant mt-1">
            {isLogin ? 'Sign in to continue' : 'Create your account'}
          </p>
        </div>
      </div>

      <div className="w-full max-w-md rounded-2xl bg-dark-surface-container-low border border-dark-outline-variant p-4 sm:p-6 shadow-2xl">
        <div className="mb-5 grid grid-cols-2 gap-1 p-1 bg-dark-surface-container-lowest border border-dark-outline-variant/60 rounded-xl text-sm font-display font-bold tracking-wider uppercase">
          <button
            type="button"
            onClick={() => switchMode('login')}
            className={`min-h-[44px] sm:min-h-0 rounded-lg py-2 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
              isLogin
                ? 'bg-dark-primary text-dark-on-primary shadow-md'
                : 'text-dark-on-surface-variant hover:text-dark-on-surface'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => switchMode('register')}
            className={`min-h-[44px] sm:min-h-0 rounded-lg py-2 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
              !isLogin
                ? 'bg-dark-primary text-dark-on-primary shadow-md'
                : 'text-dark-on-surface-variant hover:text-dark-on-surface'
            }`}
          >
            Register
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'forgot' ? (
            <ForgotPasswordView onDone={() => switchMode('login')} />
          ) : (
          <>
          <div>
            <label htmlFor="auth-username" className="block text-[10px] font-display font-semibold tracking-wider text-dark-on-surface-variant uppercase mb-1">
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
              className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant text-base sm:text-sm text-dark-on-surface placeholder:text-dark-outline focus:outline-none focus:border-dark-primary/70 focus-visible:ring-2 focus-visible:ring-dark-primary/70"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-[10px] font-display font-semibold tracking-wider text-dark-on-surface-variant uppercase mb-1">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              minLength={isLogin ? undefined : 8}
              autoComplete={isLogin ? 'current-password' : 'new-password'}
              className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant text-base sm:text-sm text-dark-on-surface placeholder:text-dark-outline focus:outline-none focus:border-dark-primary/70 focus-visible:ring-2 focus-visible:ring-dark-primary/70"
            />
          </div>

          {!isLogin && (
            <>
              <div>
                <label htmlFor="auth-display-name" className="block text-[10px] font-display font-semibold tracking-wider text-dark-on-surface-variant uppercase mb-1">
                  Display name (optional)
                </label>
                <input
                  id="auth-display-name"
                  type="text"
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  maxLength={32}
                  placeholder="Defaults to your username"
                  className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant text-base sm:text-sm text-dark-on-surface placeholder:text-dark-outline focus:outline-none focus:border-dark-primary/70 focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                />
              </div>

              <div>
                <label htmlFor="auth-email" className="block text-[10px] font-display font-semibold tracking-wider text-dark-on-surface-variant uppercase mb-1">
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
                  className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant text-base sm:text-sm text-dark-on-surface placeholder:text-dark-outline focus:outline-none focus:border-dark-primary/70 focus-visible:ring-2 focus-visible:ring-dark-primary/70"
                />
              </div>

              <div>
                <p className="block text-[10px] font-display font-semibold tracking-wider text-dark-on-surface-variant uppercase mb-1">
                  Avatar
                </p>
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {AVATAR_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setAvatarId(preset.id)}
                      title={preset.label}
                      aria-pressed={avatarId === preset.id}
                      className={`min-h-[44px] flex flex-col items-center gap-1 p-2 rounded-xl border transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 ${
                        avatarId === preset.id
                          ? 'border-dark-secondary/70 bg-dark-secondary-container/25'
                          : 'border-dark-outline-variant bg-dark-surface-container hover:border-dark-outline/60'
                      }`}
                    >
                      <div className="flex items-center justify-center">
                        <AvatarBadge avatarId={preset.id} size="md" />
                      </div>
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
            {submitting ? 'Please wait…' : isLogin ? 'Sign In' : 'Register'}
          </button>
          </>
          )}

        <div className="mt-4 text-center text-xs text-dark-on-surface-variant">
          {isLogin ? 'New to Duel Masters?' : mode === 'register' ? 'Already have an account?' : 'Remembered your password?'}{' '}
          {mode === 'forgot' ? (
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="inline-flex items-center justify-center px-2 py-2 min-h-[40px] sm:min-h-0 sm:py-0 text-dark-primary hover:text-dark-on-primary-container font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dark-primary/70 rounded"
            >
              Back to sign in
            </button>
          ) : isLogin ? (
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
    </div>
  );
};
