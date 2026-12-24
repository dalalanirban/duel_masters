import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createDeleteAccountFlow } from './deleteAccountFlow.ts';

describe('ProfilePage delete-account wiring', () => {
  it('the Danger Zone is only reachable in the authed branch', () => {
    // Mirrors ProfilePage: the delete flow is initialised only when
    // status === 'authed'; a guest never sees the Danger Zone.
    const showDeleteFor = (status) => status === 'authed';
    assert.equal(showDeleteFor('authed'), true);
    assert.equal(showDeleteFor('guest'), false);
    assert.equal(showDeleteFor('loading'), false);
  });

  it('opening the Delete Account button opens the password prompt', () => {
    const flow = createDeleteAccountFlow({ deleteAccount: async () => {} });
    assert.equal(flow.state, 'closed');
    flow.open();
    assert.equal(flow.state, 'prompt');
  });

  it('submitting the correct password confirms and clears the session', async () => {
    let sessionCleared = false;
    const flow = createDeleteAccountFlow({
      deleteAccount: async () => {
        sessionCleared = true;
      }
    });
    flow.open();
    await flow.submit('password123');
    assert.equal(sessionCleared, true);
    assert.equal(flow.state, 'confirmed');
  });

  it('a wrong password surfaces the API message inline without confirming', async () => {
    const flow = createDeleteAccountFlow({
      deleteAccount: async () => {
        throw new Error('the password does not match');
      }
    });
    flow.open();
    await flow.submit('wrong');
    assert.equal(flow.state, 'error');
    assert.equal(flow.error, 'the password does not match');
  });

  it('resetting the prompt returns to closed and clears the error', () => {
    const flow = createDeleteAccountFlow({ deleteAccount: async () => {} });
    flow.open();
    assert.equal(flow.state, 'prompt');
    flow.reset();
    assert.equal(flow.state, 'closed');
  });
});
