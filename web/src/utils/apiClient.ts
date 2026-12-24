import type {
  AuthResponse,
  ForgotPasswordResponse,
  LoginPayload,
  MatchListResponse,
  MeResponse,
  Player,
  PlayerStats,
  PublicProfileResponse,
  RankingsResponse,
  RecordMatchPayload,
  RegisterPayload,
  ServerDeck,
  ServerDeckListResponse,
  ServerMatch,
  SaveDeckPayload,
  UpdateProfilePayload,
  VerifyOtpResponse,
  StarterClaimPayload,
  StarterClaimResponse,
  PackOpenResponse,
  GachaCollection,
  GachaProfile,
  MultiSetPackSelection
} from '../types/profile';

export const AUTH_TOKEN_STORAGE_KEY = 'dm_auth_token_v1';

/** Error carrying the HTTP status and the server error code (`network_error` for status 0). */
export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

interface ViteEnv {
  VITE_API_BASE_URL?: string;
}

/** `/api` by default; overridable via VITE_API_BASE_URL at build time (inlined by the Prisma/Alchemy frontend build). Guarded so Node test runs don't explode. */
export function getApiBaseUrl(): string {
  const viteEnv = import.meta.env as unknown as ViteEnv;
  const configured = viteEnv?.VITE_API_BASE_URL;
  // `/api` for same-origin dev (Vite proxy). An absolute production origin
  // (e.g. the Render backend URL) is served under `/api`, so append the
  // segment when missing; an already-prefixed value passes through unchanged.
  if (!configured) return '/api';
  if (/^https?:\/\//i.test(configured) && !configured.replace(/\/+$/, '').endsWith('/api')) {
    return `${configured.replace(/\/+$/, '')}/api`;
  }
  return configured;
}

export function getAuthToken(): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (token === null) {
      localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    } else {
      localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
    }
  } catch {
    // Storage unavailable (private mode / node) — the token simply is not persisted.
  }
}

export interface ApiRequestInit {
  method?: string;
  body?: unknown;
  /** Extra headers merged over the defaults (e.g. a per-call Bearer token). */
  headers?: Record<string, string>;
}

/**
 * Thin fetch wrapper: prefixes the API base URL, attaches JSON content type and the
 * stored bearer token, and normalizes failures into ApiError.
 * - non-2xx → ApiError(status, server code or `http_<status>`, server message or fallback)
 * - fetch rejection → ApiError(0, 'network_error', message)
 * - 204 → undefined
 */
export async function apiRequest<T>(path: string, init?: ApiRequestInit): Promise<T> {
  const url = getApiBaseUrl() + path;
  const headers: Record<string, string> = {};
  if (init?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const token = getAuthToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  // Per-call headers (e.g. an ephemeral reset token) override the stored bearer.
  if (init?.headers) {
    Object.assign(headers, init.headers);
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method: init?.method ?? 'GET',
      headers,
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined
    });
  } catch (err) {
    throw new ApiError(
      0,
      'network_error',
      err instanceof Error ? err.message : 'network request failed'
    );
  }

  if (!res.ok) {
    let code = `http_${res.status}`;
    let message = `request failed with status ${res.status}`;
    try {
      const payload = (await res.json()) as
        | { error?: { code?: string; message?: string } }
        | null;
      if (payload && payload.error) {
        if (typeof payload.error.code === 'string' && payload.error.code.length > 0) {
          code = payload.error.code;
        }
        if (typeof payload.error.message === 'string' && payload.error.message.length > 0) {
          message = payload.error.message;
        }
      }
    } catch {
      // Body was not JSON — keep the http_<status> fallback.
    }
    throw new ApiError(res.status, code, message);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

/** Typed endpoints mirroring the backend profile API (camelCase DTO field names). */
export const api = {
  register(body: RegisterPayload): Promise<AuthResponse> {
    return apiRequest<AuthResponse>('/auth/register', { method: 'POST', body });
  },

  login(body: LoginPayload): Promise<AuthResponse> {
    return apiRequest<AuthResponse>('/auth/login', { method: 'POST', body });
  },

  fetchMe(): Promise<MeResponse> {
    return apiRequest<MeResponse>('/auth/me');
  },

  updateProfile(body: UpdateProfilePayload): Promise<Player> {
    return apiRequest<Player>('/me/profile', { method: 'PUT', body });
  },

  updatePassword(
    body: { currentPassword?: string; newPassword: string },
  ): Promise<{ ok: boolean }> {
    return apiRequest<{ ok: boolean }>('/me/password', { method: 'POST', body });
  },

  forgotPassword(email: string): Promise<ForgotPasswordResponse> {
    return apiRequest<ForgotPasswordResponse>('/auth/forgot-password', {
      method: 'POST',
      body: { email },
    });
  },

  verifyAndResetPassword(userId: string, otp: string): Promise<VerifyOtpResponse> {
    return apiRequest<VerifyOtpResponse>('/auth/verify-otp', {
      method: 'POST',
      body: { userId, otp },
    });
  },

  resetPassword(token: string, newPassword: string): Promise<{ ok: boolean }> {
    return apiRequest<{ ok: boolean }>('/auth/reset-password', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: { newPassword },
    });
  },

  fetchStats(): Promise<PlayerStats> {
    return apiRequest<PlayerStats>('/me/stats');
  },

  fetchMatches(limit?: number, offset?: number): Promise<MatchListResponse> {
    const params = new URLSearchParams();
    if (typeof limit === 'number') params.set('limit', String(limit));
    if (typeof offset === 'number') params.set('offset', String(offset));
    const query = params.toString();
    return apiRequest<MatchListResponse>(`/me/matches${query ? `?${query}` : ''}`);
  },

  recordMatch(payload: RecordMatchPayload): Promise<ServerMatch> {
    return apiRequest<ServerMatch>('/me/matches', { method: 'POST', body: payload });
  },

  deleteMatch(id: string): Promise<void> {
    return apiRequest<void>(`/me/matches/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  fetchDecks(): Promise<ServerDeckListResponse> {
    return apiRequest<ServerDeckListResponse>('/me/decks');
  },

  saveDeck(payload: SaveDeckPayload): Promise<ServerDeck> {
    return apiRequest<ServerDeck>('/me/decks', { method: 'POST', body: payload });
  },

  deleteDeck(id: string): Promise<void> {
    return apiRequest<void>(`/me/decks/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  fetchPublicProfile(username: string): Promise<PublicProfileResponse> {
    return apiRequest<PublicProfileResponse>(`/players/${encodeURIComponent(username)}`);
  },

  fetchRankings(limit?: number): Promise<RankingsResponse> {
    const query = typeof limit === 'number' ? `?limit=${limit}` : '';
    return apiRequest<RankingsResponse>(`/rankings${query}`);
  },

  deleteAccount(password: string): Promise<void> {
    return apiRequest<void>('/me', { method: 'DELETE', body: { password } });
  },

  claimStarterBonus(payload: StarterClaimPayload): Promise<StarterClaimResponse> {
    return apiRequest<StarterClaimResponse>('/me/gacha/starter', { method: 'POST', body: payload });
  },

  claimStarterMultiSetPacks(selection: MultiSetPackSelection): Promise<StarterClaimResponse> {
    return apiRequest<StarterClaimResponse>('/me/gacha/starter/multi', { method: 'POST', body: selection });
  },

  openDailyPack(setId: string): Promise<PackOpenResponse> {
    return apiRequest<PackOpenResponse>('/me/gacha/packs', { method: 'POST', body: { setId } });
  },

  fetchGachaState(): Promise<{ profile: GachaProfile; collection: GachaCollection }> {
    return apiRequest<{ profile: GachaProfile; collection: GachaCollection }>('/me/gacha/state');
  }
};
