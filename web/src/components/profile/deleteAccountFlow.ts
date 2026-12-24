/**
 * Delete-account state machine for the profile page.
 *
 * Pure logic (no React) so it is unit-testable under `node --test`. The
 * ProfilePage component consumes this to drive a "Danger Zone" card: a
 * Delete Account button opens the password prompt, submit() calls
 * `useAuth().deleteAccount(password)`, and the resulting state ('prompt' |
 * 'deleting' | 'confirmed' | 'error' | 'closed') drives what the UI renders.
 */

export type DeleteAccountState =
  | 'closed'
  | 'prompt'
  | 'deleting'
  | 'confirmed'
  | 'error';

export interface DeleteAccountFlowDeps {
  deleteAccount(password: string): Promise<void>;
}

export interface DeleteAccountFlow {
  readonly state: DeleteAccountState;
  readonly error: string | null;
  open(): void;
  close(): void;
  submit(password: string): Promise<void>;
  reset(): void;
}

export function createDeleteAccountFlow(
  deps: DeleteAccountFlowDeps
): DeleteAccountFlow {
  let state: DeleteAccountState = 'closed';
  let error: string | null = null;

  const setState = (next: DeleteAccountState): void => {
    state = next;
  };

  return {
    get state(): DeleteAccountState {
      return state;
    },
    get error(): string | null {
      return error;
    },
    open(): void {
      setState('prompt');
      error = null;
    },
    close(): void {
      setState('closed');
      error = null;
    },
    async submit(password: string): Promise<void> {
      const trimmed = (password ?? '').trim();
      if (trimmed === '') {
        setState('prompt');
        return;
      }
      setState('deleting');
      try {
        await deps.deleteAccount(trimmed);
        setState('confirmed');
      } catch (err) {
        error = err instanceof Error ? err.message : 'Failed to delete your account.';
        setState('error');
      }
    },
    reset(): void {
      setState('closed');
      error = null;
    }
  };
}
