import type { Pool } from 'pg';
import type { PvpRoomRecord } from './pvpTypes.ts';

export interface PvpRoomStore {
  create(room: PvpRoomRecord): Promise<PvpRoomRecord>;
  get(code: string): Promise<PvpRoomRecord | null>;
  save(room: PvpRoomRecord): Promise<PvpRoomRecord>;
}

function cloneRoom<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export class MemoryPvpRoomStore implements PvpRoomStore {
  private readonly rooms = new Map<string, string>();

  async create(room: PvpRoomRecord): Promise<PvpRoomRecord> {
    const normalizedCode = room.code.trim().toUpperCase();
    if (this.rooms.has(normalizedCode)) {
      throw new Error(`Room ${normalizedCode} already exists`);
    }
    this.rooms.set(normalizedCode, JSON.stringify(room));
    return cloneRoom(room);
  }

  async get(code: string): Promise<PvpRoomRecord | null> {
    const raw = this.rooms.get(code.trim().toUpperCase());
    if (!raw) return null;
    return JSON.parse(raw) as PvpRoomRecord;
  }

  async save(room: PvpRoomRecord): Promise<PvpRoomRecord> {
    const normalizedCode = room.code.trim().toUpperCase();
    this.rooms.set(normalizedCode, JSON.stringify(room));
    return cloneRoom(room);
  }
}

export class PgPvpRoomStore implements PvpRoomStore {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  async create(room: PvpRoomRecord): Promise<PvpRoomRecord> {
    const normalizedCode = room.code.trim().toUpperCase();
    await this.pool.query(
      `INSERT INTO pvp_rooms (code, status, seq, room_json, created_at, updated_at)
       VALUES ($1, $2, $3, $4::jsonb, $5::timestamptz, $6::timestamptz)`,
      [normalizedCode, room.status, room.seq, JSON.stringify(room), room.createdAt, room.updatedAt]
    );
    return cloneRoom(room);
  }

  async get(code: string): Promise<PvpRoomRecord | null> {
    const normalizedCode = code.trim().toUpperCase();
    const res = await this.pool.query(
      'SELECT room_json FROM pvp_rooms WHERE code = $1',
      [normalizedCode]
    );
    if (res.rows.length === 0) return null;
    const raw = res.rows[0].room_json;
    return (typeof raw === 'string' ? JSON.parse(raw) : cloneRoom(raw)) as PvpRoomRecord;
  }

  async save(room: PvpRoomRecord): Promise<PvpRoomRecord> {
    const normalizedCode = room.code.trim().toUpperCase();
    await this.pool.query(
      `UPDATE pvp_rooms
       SET status = $2,
           seq = $3,
           room_json = $4::jsonb,
           updated_at = $5::timestamptz
       WHERE code = $1`,
      [normalizedCode, room.status, room.seq, JSON.stringify(room), room.updatedAt]
    );
    return cloneRoom(room);
  }
}
