import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ApiError,
  api,
  apiRequest,
  getApiBaseUrl,
  getAuthToken,
  setAuthToken
} from './apiClient.ts';

// Same mock pattern as matchStorage.test.mjs: node has no localStorage by default.
function withMockStorage(fn) {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear()
  };
  try {
    return fn();
  } finally {
    delete globalThis.localStorage;
  }
}

// Swap global fetch, capture (url, init) of the single call, restore afterwards.
function withMockFetch(implementation, fn) {
  const original = globalThis.fetch;
  const captured = [];
  globalThis.fetch = async (url, init) => {
    captured.push({ url, init });
    return implementation(url, init);
  };
  return Promise.resolve(fn())
    .then((result) => ({ result, captured }))
    .finally(() => {
      globalThis.fetch = original;
    });
}

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body
  };
}

describe('API client — token storage', () => {
  it('getAuthToken returns null when storage is empty', () => {
    withMockStorage(() => {
      assert.equal(getAuthToken(), null);
    });
  });

  it('setAuthToken persists a token under the auth key and null removes it', () => {
    withMockStorage(() => {
      setAuthToken('tok-123');
      assert.equal(getAuthToken(), 'tok-123');
      assert.equal(globalThis.localStorage.getItem('dm_auth_token_v1'), 'tok-123');
      setAuthToken(null);
      assert.equal(getAuthToken(), null);
    });
  });
});

describe('API client — base url', () => {
  it('getApiBaseUrl falls back to /api when import.meta.env is absent (node test run)', () => {
    assert.equal(getApiBaseUrl(), '/api');
  });
});

describe('API client — apiRequest', () => {
  it('happy path: returns the parsed JSON body and requests the /api-prefixed url', async () => {
    const { result, captured } = await withMockFetch(
      async () => jsonResponse(200, { hello: 'world' }),
      () => apiRequest('/health')
    );
    assert.deepEqual(result, { hello: 'world' });
    assert.equal(captured.length, 1);
    assert.equal(captured[0].url, '/api/health');
  });

  it('attaches Authorization Bearer header when a token is stored', async () => {
    await withMockStorage(() => {
      setAuthToken('tok-abc');
      return withMockFetch(
        async () => jsonResponse(200, {}),
        () => apiRequest('/me/stats')
      );
    }).then(({ captured }) => {
      assert.equal(captured[0].init.headers.Authorization, 'Bearer tok-abc');
    });
  });

  it('omits the Authorization header when no token is stored', async () => {
    await withMockStorage(() => {
      return withMockFetch(
        async () => jsonResponse(200, {}),
        () => apiRequest('/me/stats')
      );
    }).then(({ captured }) => {
      assert.equal('Authorization' in captured[0].init.headers, false);
    });
  });

  it('sets JSON Content-Type only when a request body is present', async () => {
    await withMockFetch(
      async () => jsonResponse(200, {}),
      () => apiRequest('/me/stats')
    ).then(({ captured }) => {
      assert.equal('Content-Type' in captured[0].init.headers, false);
    });
    await withMockFetch(
      async () => jsonResponse(201, {}),
      () => apiRequest('/auth/login', { method: 'POST', body: { username: 'a', password: 'b' } })
    ).then(({ captured }) => {
      assert.equal(captured[0].init.headers['Content-Type'], 'application/json');
      assert.equal(captured[0].init.method, 'POST');
      assert.deepEqual(JSON.parse(captured[0].init.body), { username: 'a', password: 'b' });
    });
  });

  it('throws ApiError with the server envelope code and message on non-2xx', async () => {
    await assert.rejects(
      withMockFetch(
        async () => jsonResponse(401, { error: { code: 'unauthorized', message: 'nope' } }),
        () => apiRequest('/auth/me')
      ).then(({ result }) => result),
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 401);
        assert.equal(err.code, 'unauthorized');
        assert.equal(err.message, 'nope');
        return true;
      }
    );
  });

  it('falls back to http_<status> code when the error body is not JSON', async () => {
    await assert.rejects(
      withMockFetch(
        async () => ({
          ok: false,
          status: 500,
          json: async () => {
            throw new SyntaxError('Unexpected token < in JSON');
          }
        }),
        () => apiRequest('/boom')
      ).then(({ result }) => result),
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 500);
        assert.equal(err.code, 'http_500');
        return true;
      }
    );
  });

  it('falls back to http_<status> code when the error envelope is missing', async () => {
    await assert.rejects(
      withMockFetch(
        async () => jsonResponse(503, {}),
        () => apiRequest('/boom')
      ).then(({ result }) => result),
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 503);
        assert.equal(err.code, 'http_503');
        return true;
      }
    );
  });

  it('throws a status-0 network_error ApiError when fetch rejects', async () => {
    await assert.rejects(
      withMockFetch(
        async () => {
          throw new Error('boom');
        },
        () => apiRequest('/offline')
      ).then(({ result }) => result),
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 0);
        assert.equal(err.code, 'network_error');
        assert.equal(err.message, 'boom');
        return true;
      }
    );
  });

  it('returns undefined for 204 without attempting to parse a body', async () => {
    const { result } = await withMockFetch(
      async () => ({
        ok: true,
        status: 204,
        json: async () => {
          throw new Error('204 must not parse a body');
        }
      }),
      () => apiRequest('/me/matches/some-id', { method: 'DELETE' })
    );
    assert.equal(result, undefined);
  });
});

describe('API client — typed api methods', () => {
  it('api.recordMatch POSTs the payload to /api/me/matches and returns the parsed match', async () => {
    const payload = {
      result: 'win',
      playerDeckName: 'Test Deck',
      opponentDeckName: 'AI Deck',
      turns: 7,
      playerShieldsLeft: 3,
      opponentShieldsLeft: 0,
      primaryCivilization: 'Fire'
    };
    const { result, captured } = await withMockFetch(
      async () => jsonResponse(201, { id: 'm1', result: 'win' }),
      () => api.recordMatch(payload)
    );
    assert.deepEqual(result, { id: 'm1', result: 'win' });
    assert.equal(captured[0].url, '/api/me/matches');
    assert.equal(captured[0].init.method, 'POST');
    assert.deepEqual(JSON.parse(captured[0].init.body), payload);
  });

  it('api.fetchMatches builds limit and offset query params', async () => {
    const { captured } = await withMockFetch(
      async () => jsonResponse(200, { matches: [], total: 0 }),
      () => api.fetchMatches(5, 10)
    );
    assert.equal(captured[0].url, '/api/me/matches?limit=5&offset=10');
  });

  it('api.deleteMatch issues DELETE to the URL-encoded match path', async () => {
    const { captured } = await withMockFetch(
      async () => jsonResponse(204, undefined),
      () => api.deleteMatch('a/b c')
    );
    assert.equal(captured[0].url, '/api/me/matches/a%2Fb%20c');
    assert.equal(captured[0].init.method, 'DELETE');
  });

  it('api.forgotPassword POSTs the email to /api/auth/forgot-password', async () => {
    const { result, captured } = await withMockFetch(
      async () => jsonResponse(200, { sent: true }),
      () => api.forgotPassword('deb@example.com')
    );
    assert.deepEqual(result, { sent: true });
    assert.equal(captured[0].url, '/api/auth/forgot-password');
    assert.equal(captured[0].init.method, 'POST');
    assert.deepEqual(JSON.parse(captured[0].init.body), { email: 'deb@example.com' });
    assert.equal(captured[0].init.headers['Content-Type'], 'application/json');
  });

  it('api.verifyAndResetPassword POSTs userId+otp and returns the reset token', async () => {
    const { result, captured } = await withMockFetch(
      async () => jsonResponse(200, { token: 'reset.jwt' }),
      () => api.verifyAndResetPassword('user-123', '482910')
    );
    assert.equal(result.token, 'reset.jwt');
    assert.equal(captured[0].url, '/api/auth/verify-otp');
    assert.equal(captured[0].init.method, 'POST');
    assert.deepEqual(JSON.parse(captured[0].init.body), { userId: 'user-123', otp: '482910' });
  });

  it('api.resetPassword POSTs a Bearer token + newPassword and returns { ok: true }', async () => {
    await withMockStorage(() => {
      setAuthToken('reset.jwt');
      return withMockFetch(
        async () => jsonResponse(200, { ok: true }),
        () => api.resetPassword('reset.jwt', 'brandnewpass123')
      );
    }).then(({ result, captured }) => {
      assert.deepEqual(result, { ok: true });
      assert.equal(captured[0].url, '/api/auth/reset-password');
      assert.equal(captured[0].init.method, 'POST');
      assert.equal(captured[0].init.headers.Authorization, 'Bearer reset.jwt');
      assert.deepEqual(JSON.parse(captured[0].init.body), { newPassword: 'brandnewpass123' });
    });
  });

  it('api.deleteAccount issues DELETE /me with { password } and attaches the bearer token', async () => {
    await withMockStorage(() => {
      setAuthToken('delete.jwt');
      return withMockFetch(
        async () => jsonResponse(204, undefined),
        () => api.deleteAccount('password123')
      );
    }).then(({ result, captured }) => {
      assert.equal(result, undefined);
      assert.equal(captured[0].url, '/api/me');
      assert.equal(captured[0].init.method, 'DELETE');
      assert.equal(captured[0].init.headers.Authorization, 'Bearer delete.jwt');
      assert.deepEqual(JSON.parse(captured[0].init.body), { password: 'password123' });
    });
  });

  it('api.deleteAccount surfaces a 401 invalid_password as an ApiError with that code', async () => {
    await assert.rejects(
      withMockFetch(
        async () => jsonResponse(401, { error: { code: 'invalid_password', message: 'the password does not match' } }),
        () => api.deleteAccount('wrong')
      ).then(({ result }) => result),
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 401);
        assert.equal(err.code, 'invalid_password');
        return true;
      }
    );
  });
});