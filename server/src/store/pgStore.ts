import type { Pool } from 'pg';
import type { DuelResultRecord, Player, RankingCandidate } from '../model/types.ts';
import { assertObjectData, serializeDeckData, type Deck, type DeckStore, type PresetDeckStore, type SharedDeck } from './deckStore.ts';
import { DuplicateUsernameError, type DuelResultStore, type PlayerStore } from './types.ts';

const PG_UNIQUE_VIOLATION = '23505';
const PG_INVALID_TEXT_REPRESENTATION = '22P02';

const PLAYER_COLUMNS =
  'id, username, display_name, avatar_id, created_at, password_hash, favorite_civilization, favorite_card, email';
const RESULT_COLUMNS =
  'id, player_id, result, player_deck_name, opponent_deck_name, primary_civilization, turns, player_shields_left, opponent_shields_left, created_at';

function mapPlayerRow(row: Record<string, unknown>): Player {
  const username = String(row.username);
  return {
    id: String(row.id),
    username,
    displayName: row.display_name ? String(row.display_name) : username,
    avatarId: String(row.avatar_id || 'duelist'),
    createdAt: row.created_at instanceof Date ? row.created_at : new Date(String(row.created_at)),
    passwordHash: row.password_hash !== null && row.password_hash !== undefined ? String(row.password_hash) : null,
    email: row.email !== null && row.email !== undefined ? String(row.email) : '',
    favoriteCivilization:
      row.favorite_civilization !== null && row.favorite_civilization !== undefined
        ? String(row.favorite_civilization)
        : null,
    favoriteCard:
      row.favorite_card !== null && row.favorite_card !== undefined ? String(row.favorite_card) : null
  };
}

function mapDuelResultRow(row: Record<string, unknown>): DuelResultRecord {
  return {
    id: String(row.id),
    playerId: String(row.player_id),
    result: String(row.result) as 'win' | 'loss',
    playerDeckName: String(row.player_deck_name ?? ''),
    opponentDeckName: String(row.opponent_deck_name ?? ''),
    primaryCivilization:
      row.primary_civilization !== null && row.primary_civilization !== undefined
        ? String(row.primary_civilization)
        : null,
    turns: Number(row.turns ?? 0),
    playerShieldsLeft: Number(row.player_shields_left ?? 0),
    opponentShieldsLeft: Number(row.opponent_shields_left ?? 0),
    createdAt: row.created_at instanceof Date ? row.created_at : new Date(String(row.created_at))
  };
}

function getPgCode(err: unknown): string | undefined {
  return typeof err === 'object' && err !== null && 'code' in err
    ? String((err as { code?: unknown }).code)
    : undefined;
}

export class PgPlayerStore implements PlayerStore {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  async create(
    username: string,
    passwordHash: string,
    displayName: string,
    avatarId: string,
    email = ''
  ): Promise<Player> {
    const normalized = username.trim().toLowerCase();
    try {
      const res = await this.pool.query(
        `INSERT INTO players (username, password_hash, display_name, avatar_id, email)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, created_at`,
        [normalized, passwordHash, displayName, avatarId, email.trim()]
      );
      if (res.rows.length === 0) {
        throw new Error('players INSERT ... RETURNING produced no row');
      }
      const row = res.rows[0];
      return {
        id: String(row.id),
        username: normalized,
        displayName,
        avatarId,
        createdAt: row.created_at instanceof Date ? row.created_at : new Date(String(row.created_at)),
        passwordHash,
        email: email.trim(),
        favoriteCivilization: null,
        favoriteCard: null
      };
    } catch (err) {
      if (getPgCode(err) === PG_UNIQUE_VIOLATION) {
        throw new DuplicateUsernameError();
      }
      throw err;
    }
  }

  async findByUsername(username: string): Promise<Player | null> {
    const normalized = username.trim().toLowerCase();
    if (!normalized) return null;
    const res = await this.pool.query(
      `SELECT ${PLAYER_COLUMNS} FROM players WHERE LOWER(username) = LOWER($1)`,
      [normalized]
    );
    return res.rows.length > 0 ? mapPlayerRow(res.rows[0]) : null;
  }

  async findByEmail(email: string): Promise<Player | null> {
    const normalized = email.trim().toLowerCase();
    if (!normalized) return null;
    const res = await this.pool.query(
      `SELECT ${PLAYER_COLUMNS} FROM players WHERE LOWER(email) = LOWER($1)`,
      [normalized]
    );
    return res.rows.length > 0 ? mapPlayerRow(res.rows[0]) : null;
  }

  async findById(id: string): Promise<Player | null> {
    try {
      const res = await this.pool.query(
        `SELECT ${PLAYER_COLUMNS} FROM players WHERE id = $1::uuid`,
        [id]
      );
      return res.rows.length > 0 ? mapPlayerRow(res.rows[0]) : null;
    } catch (err) {
      if (getPgCode(err) === PG_INVALID_TEXT_REPRESENTATION) return null;
      throw err;
    }
  }

  async updateProfile(
    id: string,
    displayName: string,
    avatarId: string,
    favoriteCivilization: string | null,
    favoriteCard: string | null,
    email: string
  ): Promise<Player | null> {
    try {
      const res = await this.pool.query(
        `UPDATE players
         SET display_name = $1,
            avatar_id = $2,
            favorite_civilization = COALESCE(NULLIF(TRIM($3::text), ''), favorite_civilization),
            favorite_card = COALESCE(NULLIF(TRIM($4::text), ''), favorite_card),
            email = COALESCE(NULLIF(TRIM($5::text), ''), email),
            updated_at = NOW()
         WHERE id = $6::uuid
         RETURNING ${PLAYER_COLUMNS}`,
        [displayName, avatarId, favoriteCivilization, favoriteCard, email.trim(), id]
      );
      return res.rows.length > 0 ? mapPlayerRow(res.rows[0]) : null;
    } catch (err) {
      if (getPgCode(err) === PG_INVALID_TEXT_REPRESENTATION) return null;
      throw err;
    }
  }

  async updatePassword(id: string, passwordHash: string): Promise<Player | null> {
    try {
      const res = await this.pool.query(
        `UPDATE players
          SET password_hash = $1, updated_at = NOW()
          WHERE id = $2::uuid
          RETURNING ${PLAYER_COLUMNS}`,
        [passwordHash, id]
      );
      return res.rows.length > 0 ? mapPlayerRow(res.rows[0]) : null;
    } catch (err) {
      if (getPgCode(err) === PG_INVALID_TEXT_REPRESENTATION) return null;
      throw err;
    }
  }

  async rankingCandidates(limit: number): Promise<RankingCandidate[]> {
    const res = await this.pool.query(
      `SELECT p.id, p.username, p.display_name, p.avatar_id, p.created_at,
              COUNT(r.id)::int AS games,
              (COUNT(r.id) FILTER (WHERE r.result = 'win'))::int AS wins
       FROM players p
       JOIN duel_results r ON r.player_id = p.id
       GROUP BY p.id, p.username, p.display_name, p.avatar_id, p.created_at
       ORDER BY wins DESC,
                (COUNT(r.id) FILTER (WHERE r.result = 'win'))::float / COUNT(r.id) DESC,
                p.created_at ASC
       LIMIT $1`,
      [limit]
    );
    return res.rows.map((row) => {
      const games = Number(row.games);
      const wins = Number(row.wins);
      const username = String(row.username);
      return {
        id: String(row.id),
        username,
        displayName: row.display_name ? String(row.display_name) : username,
        avatarId: String(row.avatar_id || 'duelist'),
        games,
        wins,
        losses: games - wins,
        createdAt: row.created_at instanceof Date ? row.created_at : new Date(String(row.created_at))
      };
    });
  }
}

export class PgDuelResultStore implements DuelResultStore {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  async add(record: DuelResultRecord): Promise<DuelResultRecord> {
    await this.pool.query(
      `INSERT INTO duel_results (${RESULT_COLUMNS})
       VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        record.id,
        record.playerId,
        record.result,
        record.playerDeckName,
        record.opponentDeckName,
        record.primaryCivilization,
        record.turns,
        record.playerShieldsLeft,
        record.opponentShieldsLeft,
        record.createdAt
      ]
    );
    return record;
  }

  async allForPlayer(playerId: string): Promise<DuelResultRecord[]> {
    const res = await this.pool.query(
      `SELECT ${RESULT_COLUMNS}
       FROM duel_results
       WHERE player_id = $1::uuid
       ORDER BY created_at DESC`,
      [playerId]
    );
    return res.rows.map(mapDuelResultRow);
  }

  async listForPlayer(playerId: string, limit: number, offset: number): Promise<DuelResultRecord[]> {
    const res = await this.pool.query(
      `SELECT ${RESULT_COLUMNS}
       FROM duel_results
       WHERE player_id = $1::uuid
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [playerId, limit, offset]
    );
    return res.rows.map(mapDuelResultRow);
  }

  async countForPlayer(playerId: string): Promise<number> {
    const res = await this.pool.query(
      'SELECT COUNT(*)::int AS total FROM duel_results WHERE player_id = $1::uuid',
      [playerId]
    );
    return res.rows.length > 0 ? Number(res.rows[0].total) : 0;
  }

  async delete(id: string, playerId: string): Promise<boolean> {
    try {
      const res = await this.pool.query(
        'DELETE FROM duel_results WHERE id = $1::uuid AND player_id = $2::uuid',
        [id, playerId]
      );
      return (res.rowCount ?? 0) > 0;
    } catch (err) {
      if (getPgCode(err) === PG_INVALID_TEXT_REPRESENTATION) return false;
      throw err;
    }
  }
}

export class PgDeckStore implements DeckStore {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  async save(playerId: string, name: string, data: unknown): Promise<Deck> {
    assertObjectData(data);
    const normalized = name.trim();
    const res = await this.pool.query(
      `INSERT INTO decks (player_id, name, data)
       VALUES ($1::uuid, $2, $3::jsonb)
       ON CONFLICT (player_id, name) DO UPDATE
         SET data = EXCLUDED.data, updated_at = NOW()
       RETURNING id, player_id, name, data, updated_at`,
      [playerId, normalized, JSON.stringify(data)]
    );
    return mapDeckRow(res.rows[0]);
  }

  async list(playerId: string): Promise<Deck[]> {
    const res = await this.pool.query(
      `SELECT id, player_id, name, data, updated_at
       FROM decks
       WHERE player_id = $1::uuid
       ORDER BY updated_at DESC`,
      [playerId]
    );
    return res.rows.map(mapDeckRow);
  }

  async delete(playerId: string, id: string): Promise<boolean> {
    const res = await this.pool.query(
      'DELETE FROM decks WHERE id = $1::uuid AND player_id = $2::uuid',
      [id, playerId]
    );
    return (res.rowCount ?? 0) > 0;
  }
}

function mapDeckRow(row: Record<string, unknown>): Deck {
  return {
    id: String(row.id),
    playerId: String(row.player_id),
    name: String(row.name),
    data: row.data ?? null,
    updatedAt: row.updated_at instanceof Date ? row.updated_at : new Date(String(row.updated_at))
  };
}

function mapSharedDeckRow(row: Record<string, unknown>): SharedDeck {
  return {
    id: String(row.id),
    playerId: null,
    name: String(row.name),
    data: row.data ?? null,
    updatedAt: row.updated_at instanceof Date ? row.updated_at : new Date(String(row.updated_at))
  };
}

export class PgPresetDeckStore implements PresetDeckStore {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  async list(): Promise<SharedDeck[]> {
    const res = await this.pool.query(
      `SELECT id, player_id, name, data, updated_at
        FROM shared_decks
        ORDER BY updated_at DESC`,
    );
    return res.rows.map(mapSharedDeckRow);
  }

  async save(name: string, data: unknown): Promise<SharedDeck> {
    assertObjectData(data);
    const normalized = name.trim();
    const res = await this.pool.query(
      `INSERT INTO shared_decks (player_id, name, data)
       VALUES (NULL, $1, $2::jsonb)
       ON CONFLICT (name) DO UPDATE
         SET data = EXCLUDED.data, updated_at = NOW()
       RETURNING id, player_id, name, data, updated_at`,
      [normalized, serializeDeckData(data)]
    );
    return mapSharedDeckRow(res.rows[0]);
  }

  async delete(id: string): Promise<boolean> {
    const res = await this.pool.query(
      'DELETE FROM shared_decks WHERE id = $1::uuid',
      [id]
    );
    return (res.rowCount ?? 0) > 0;
  }
}
