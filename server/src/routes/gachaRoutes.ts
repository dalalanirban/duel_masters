import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  BadJsonError,
  readJsonBody,
  requireAuthenticatedPlayer,
  sendError,
  sendJson,
  type AppServices
} from '../http/httpUtils.ts';
import { Validation, ValidationError } from '../security/validation.ts';
import {
  claimStarterBonus,
  claimStarterMultiSetPacks,
  openDailyPack,
  type PlayerProfile,
  type GachaCollection,
  type StarterBonusChoice,
  type StarterBonusOutcome,
  type PackOpenOutcome,
  type MultiSetPackSelection
} from '../model/gachaTypes.ts';
import { generatePack } from '../model/packGenerator.ts';
import type { GachaProfile, GachaCollection as GachaCollectionRow, GachaStore } from '../store/gachaStore.ts';

/**
 * Routes that wire the pure gacha domain functions (`claimStarterBonus`,
 * `openDailyPack`) to persistent storage, satisfying issue #88:
 * "Wire Starter Claim & Pack Opening Persistence Flow".
 */

/**
 * A `PlayerProfile` reconstructed from a persisted gacha profile row. Falls back
 * to a fresh default (unclaimed, 0 packs used) when no row exists yet, so the
 * first claim always succeeds for a brand-new Gacha player.
 */
function profileFromRow(playerId: string, row: GachaProfile | null): PlayerProfile {
  if (!row) {
    return {
      playerId,
      activeMode: 'GACHA',
      starterBonusClaimed: false,
      dailyPacksUsed: 0,
      lastPackDate: ''
    };
  }
  return {
    playerId: row.playerId,
    activeMode: row.activeMode,
    starterBonusClaimed: row.starterBonusClaimed,
    dailyPacksUsed: row.dailyPacksUsed,
    lastPackDate: row.lastPackDate
  };
}

/**
 * A `GachaCollection` reconstructed from a persisted gacha row. Falls back to a
 * fresh empty collection when no row exists yet.
 */
function collectionFromRow(playerId: string, row: GachaCollectionRow | null): GachaCollection {
  if (!row) {
    return { playerId, ownedCards: {} };
  }
  return { playerId: row.playerId, ownedCards: row.ownedCards ?? {} };
}

export async function handleGachaRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  _searchParams: URLSearchParams,
  services: AppServices & { gacha: GachaStore }
): Promise<boolean> {
  const method = req.method?.toUpperCase() ?? 'GET';

  if (method === 'POST' && pathname === '/api/me/gacha/starter') {
    const player = await requireAuthenticatedPlayer(req, res, services);
    if (!player) return true;

    let body: Record<string, unknown>;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      if (err instanceof BadJsonError) {
        sendError(res, 400, 'validation_error', err.message);
        return true;
      }
      throw err;
    }

    let choice: StarterBonusChoice;
    try {
      choice = Validation.starterChoice(body);
    } catch (err) {
      if (err instanceof ValidationError) {
        sendError(res, 400, 'validation_error', err.message);
        return true;
      }
      throw err;
    }

    const profile = profileFromRow(player.id, await services.gacha.loadProfile(player.id));
    const collection = collectionFromRow(player.id, await services.gacha.loadCollection(player.id));

    let outcome: StarterBonusOutcome;
    try {
      outcome = claimStarterBonus(profile, collection, choice, generatePack);
    } catch (err) {
      sendError(res, 400, 'starter_error', (err as Error).message);
      return true;
    }

    await services.gacha.saveProfile(outcome.profile);
    await services.gacha.saveCollection(outcome.collection);

    sendJson(res, 200, {
      profile: {
        activeMode: outcome.profile.activeMode,
        starterBonusClaimed: outcome.profile.starterBonusClaimed,
        dailyPacksUsed: outcome.profile.dailyPacksUsed,
        lastPackDate: outcome.profile.lastPackDate
      },
      collection: { playerId: outcome.collection.playerId, ownedCards: outcome.collection.ownedCards },
      ...(outcome.deck ? { deck: deckToDto(outcome.deck) } : {}),
      ...(outcome.packResults ? { packResults: outcome.packResults } : {})
    });
    return true;
  }

  if (method === 'POST' && pathname === '/api/me/gacha/starter/multi') {
    const player = await requireAuthenticatedPlayer(req, res, services);
    if (!player) return true;

    let body: Record<string, unknown>;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      if (err instanceof BadJsonError) {
        sendError(res, 400, 'validation_error', err.message);
        return true;
      }
      throw err;
    }

    let selection: MultiSetPackSelection;
    try {
      selection = Validation.multiSetPackSelection(body);
    } catch (err) {
      if (err instanceof ValidationError) {
        sendError(res, 400, 'validation_error', err.message);
        return true;
      }
      throw err;
    }

    const profile = profileFromRow(player.id, await services.gacha.loadProfile(player.id));
    const collection = collectionFromRow(player.id, await services.gacha.loadCollection(player.id));

    let outcome: StarterBonusOutcome;
    try {
      outcome = claimStarterMultiSetPacks(profile, collection, selection, generatePack);
    } catch (err) {
      sendError(res, 400, 'starter_error', (err as Error).message);
      return true;
    }

    await services.gacha.saveProfile(outcome.profile);
    await services.gacha.saveCollection(outcome.collection);

    sendJson(res, 200, {
      profile: {
        activeMode: outcome.profile.activeMode,
        starterBonusClaimed: outcome.profile.starterBonusClaimed,
        dailyPacksUsed: outcome.profile.dailyPacksUsed,
        lastPackDate: outcome.profile.lastPackDate
      },
      collection: { playerId: outcome.collection.playerId, ownedCards: outcome.collection.ownedCards },
      ...(outcome.deck ? { deck: deckToDto(outcome.deck) } : {}),
      ...(outcome.packResults ? { packResults: outcome.packResults } : {})
    });
    return true;
  }

  if (method === 'GET' && pathname === '/api/me/gacha/state') {
    const player = await requireAuthenticatedPlayer(req, res, services);
    if (!player) return true;
    const profile = profileFromRow(player.id, await services.gacha.loadProfile(player.id));
    const collection = collectionFromRow(player.id, await services.gacha.loadCollection(player.id));
    // Use the authoritative player.activeMode (updated by updateProfile) so the
    // mode gate in the client reflects the profile switch immediately, rather
    // than the gacha profile store's potentially stale activeMode.
    sendJson(res, 200, {
      profile: {
        activeMode: player.activeMode,
        starterBonusClaimed: profile.starterBonusClaimed,
        dailyPacksUsed: profile.dailyPacksUsed,
        lastPackDate: profile.lastPackDate
      },
      collection: { playerId: collection.playerId, ownedCards: collection.ownedCards }
    });
    return true;
  }

  if (method === 'POST' && pathname === '/api/me/gacha/packs') {
    const player = await requireAuthenticatedPlayer(req, res, services);
    if (!player) return true;

    let body: Record<string, unknown>;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      if (err instanceof BadJsonError) {
        sendError(res, 400, 'validation_error', err.message);
        return true;
      }
      throw err;
    }

    let setId: import('../../../web/src/types/catalogue.ts').SetId;
    try {
      setId = Validation.setId(body.setId);
    } catch (err) {
      if (err instanceof ValidationError) {
        sendError(res, 400, 'validation_error', err.message);
        return true;
      }
      throw err;
    }

    const profile = profileFromRow(player.id, await services.gacha.loadProfile(player.id));
    const collection = collectionFromRow(player.id, await services.gacha.loadCollection(player.id));

    let outcome: PackOpenOutcome;
    try {
      const today = new Date().toISOString().slice(0, 10);
      outcome = openDailyPack(profile, collection, setId, today, generatePack);
      await services.gacha.saveProfile({
        playerId: outcome.collection.playerId,
        activeMode: profile.activeMode,
        starterBonusClaimed: outcome.starterBonusClaimed,
        dailyPacksUsed: outcome.dailyPacksUsed,
        lastPackDate: today
      });
    } catch (err) {
      sendError(res, 400, 'pack_error', (err as Error).message);
      return true;
    }

    await services.gacha.saveCollection(outcome.collection);

    sendJson(res, 200, {
      packId: outcome.packId,
      result: outcome.result,
      gained: outcome.gained,
      dailyPacksUsed: outcome.dailyPacksUsed,
      collection: { playerId: outcome.collection.playerId, ownedCards: outcome.collection.ownedCards }
    });
    return true;
  }

  return false;
}

function deckToDto(deck: {
  kind: string;
  id: string;
  name: string;
  items: { card: { id: string }; count: number }[];
  updatedAt: number
}) {
  return {
    kind: deck.kind,
    id: deck.id,
    name: deck.name,
    items: deck.items.map((i) => ({ cardId: i.card.id, count: i.count })),
    updatedAt: deck.updatedAt
  };
}
