import type { ReactNode } from 'react';
import { Swords } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth.tsx';
import { AuthPage } from './AuthPage';

/**
 * Guards the app behind authentication.
 * - `loading`  -> full-screen state while the session is resolved on mount.
 * - `guest`    -> full-screen register/login (no guest entry is possible).
 * - `authed`   -> renders children.
 */
export const AuthGate: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { status } = useAuth();

  if (status === 'loading') {
    return (
      <div
        data-testid="auth-loading"
        className="min-h-[100dvh] w-full bg-dark-background flex items-center justify-center p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        <div className="w-10 h-10 rounded-xl bg-dark-secondary-container/25 border border-dark-secondary/45 flex items-center justify-center text-dark-secondary">
          <Swords className="w-5 h-5 fill-current" />
        </div>
      </div>
    );
  }

  if (status === 'guest') {
    return <AuthPage />;
  }

  return <>{children}</>;
};