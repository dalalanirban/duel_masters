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
        className="min-h-screen w-full bg-[#070b14] flex items-center justify-center"
      >
        <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400">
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