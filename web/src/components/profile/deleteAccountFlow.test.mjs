import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createDeleteAccountFlow } from './deleteAccountFlow.ts';

describe('deleteAccountFlow', () => {
  it('opens the prompt and clears any prior state', () => {
    const flow = createDeleteAccountFlow({ deleteAccount: async () => {} });
    flow.submit('x');
    flow.open();
    assert.equal(flow.state, 'prompt');
    assert.equal(flow.error, null);
  });

  it('submits a trimmed password and confirms on success', async () => {
    let calledWith = null;
    const flow = createDeleteAccountFlow({
      deleteAccount: async (password) => {
        calledWith = password;
      }
    });
    flow.open();
    await flow.submit('  password123  ');
    assert.equal(calledWith, 'password123');
    assert.equal(flow.state, 'confirmed');
  });

  it('surfaces an error and keeps the prompt open when deleteAccount rejects', async () => {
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

  it('rejects an empty password without calling deleteAccount', async () => {
    let called = false;
    const flow = createDeleteAccountFlow({
      deleteAccount: async () => {
        called = true;
      }
    });
    flow.open();
    await flow.submit('   ');
    assert.equal(called, false);
    assert.equal(flow.state, 'prompt');
  });

  it('reset() returns to the closed state', () => {
    const flow = createDeleteAccountFlow({ deleteAccount: async () => {} });
    flow.open();
    flow.reset();
    assert.equal(flow.state, 'closed');
  });
});
