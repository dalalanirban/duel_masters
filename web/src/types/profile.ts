/**
 * Client-side mirror of the backend profile API contract.
 * Field names match the server DTOs exactly (camelCase on both sides).
 *
 * The canonical definitions live in the shared `@duel-masters/contracts` package
 * (`packages/contracts/api.ts`); this module re-exports them so existing
 * `../types/profile` import sites keep working without churn.
 */

export type {
  AvatarId,
  Player,
  PlayerStats,
  ServerMatch,
  RankingEntry,
  MatchListResponse,
  RecordMatchPayload,
  LoginPayload,
  RegisterPayload,
  UpdateProfilePayload,
  AuthResponse,
  ForgotPasswordPayload,
  VerifyOtpPayload,
  ResetPasswordPayload,
  ForgotPasswordResponse,
  VerifyOtpResponse,
  MeResponse,
  PublicProfileResponse,
  RankingsResponse,
  ServerDeck,
  ServerDeckListResponse,
  SaveDeckPayload,
} from '@duel-masters/contracts/api';
