import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CARD_LIST } from '../../data/cardLoader.ts';
import { initializeGame, createCardInstance, createShieldInstance } from '../state.ts';
import { step } from '../reducer.ts';
import { getAiAction, maskHiddenInfo, clearAiPlanCache } from '../ai.ts';
import { resolveSpellEffect } from '../spells.ts';
import { canActivateTapAbility } from '../tapAbilities.ts';

function findCard(name) {
  const exact = CARD_LIST.find((c) => c.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (!exact) throw new Error(`Card not found in CARD_LIST: ${name}`);
  return exact;
}

function makeCreature(card, owner, instanceId, overrides = {}) {
  return {
    instanceId,
    card,
    owner,
    isTapped: false,
    summonedTurn: 0,
    powerModifier: 0,
    ...overrides
  };
}

function makeMana(card, instanceId, isTapped = false) {
  return {
    instanceId,
    card,
    isTapped
  };
}

const vorgCard = findCard('Immortal Baron, Vorg');
const hulcusCard = findCard('Aqua Hulcus');
const laUraCard = findCard('La Ura Giga, Sky Guardian');
const bronzeArmCard = findCard('Bronze-Arm Tribe');
const phantomBitesCard = findCard('Ghost Touch');

function createBaseAiState(overrides = {}) {
  clearAiPlanCache();
  const base = initializeGame(
    { id: 'p-deck', name: 'P', items: [{ card: vorgCard, count: 40 }], updatedAt: 1700000000000 },
    { id: 'o-deck', name: 'O', items: [{ card: hulcusCard, count: 40 }], updatedAt: 1700000000000 },
    'opponent',
    { shuffle: false }
  );

  const deckFiller = [vorgCard, hulcusCard, bronzeArmCard, laUraCard, phantomBitesCard];
  const makeDeck = (owner, n = 15) =>
    Array.from({ length: n }, (_, i) =>
      createCardInstance(deckFiller[i % deckFiller.length], owner, `${owner}-d-${i}`)
    );

  const pState = {
    ...base.players.player,
    deck: makeDeck('player'),
    hand: [],
    shields: Array.from({ length: 5 }, (_, i) =>
      createShieldInstance(vorgCard, 'player', `ps-${i}`)
    ),
    manaZone: Array.from({ length: 5 }, (_, i) =>
      makeMana(deckFiller[i % deckFiller.length], `pm-${i}`, false)
    ),
    battleZone: [],
    graveyard: [],
    manaChargedThisTurn: false,
    ...(overrides.players?.player || {})
  };

  const oState = {
    ...base.players.opponent,
    deck: makeDeck('opponent'),
    hand: [],
    shields: Array.from({ length: 5 }, (_, i) =>
      createShieldInstance(hulcusCard, 'opponent', `os-${i}`)
    ),
    manaZone: Array.from({ length: 5 }, (_, i) =>
      makeMana(deckFiller[i % deckFiller.length], `om-${i}`, false)
    ),
    battleZone: [],
    graveyard: [],
    manaChargedThisTurn: false,
    ...(overrides.players?.opponent || {})
  };

  return {
    ...base,
    turn: 5,
    activePlayer: 'opponent',
    phase: 'MAIN',
    interactiveHuman: true,
    pendingInteraction: null,
    combatState: null,
    winner: null,
    ...overrides,
    players: {
      player: pState,
      opponent: oState
    }
  };
}

describe('Master AI Tactical Upgrade & Zero-Cheating Contract Suite', () => {
  describe('1. Curve & Mana Charge Discipline', () => {
    it('skips mana charge at Turn 8 / 7 mana when holding another card and drawing a playable 4-drop, then plays the 4-drop', () => {
      const fiveDrop = findCard('Tornado Flame');
      const fourDrop = findCard('Locomotiver');
      const fiveLightMana = findCard('Emerald Grass');
      const twoDarkMana = findCard('Writhing Bone Ghoul');

      const state = createBaseAiState({
        turn: 8,
        phase: 'MANA_CHARGE',
        activePlayer: 'opponent',
        players: {
          opponent: {
            hand: [
              createCardInstance(fiveDrop, 'opponent', 'h-hold'),
              createCardInstance(fourDrop, 'opponent', 'h-play4')
            ],
            manaZone: [
              makeMana(twoDarkMana, 'm-0'),
              makeMana(twoDarkMana, 'm-1'),
              makeMana(twoDarkMana, 'm-2'),
              makeMana(fiveLightMana, 'm-3'),
              makeMana(fiveLightMana, 'm-4'),
              makeMana(bronzeArmCard, 'm-5'),
              makeMana(hulcusCard, 'm-6')
            ]
          }
        }
      });

      const chargeDecision = getAiAction(state, 'opponent', 'master');
      assert.equal(chargeDecision?.type, 'PASS_PHASE', 'At 7 mana with playable 4-drop, AI should skip charging');

      const mainState = step(state, chargeDecision);
      assert.equal(mainState.phase, 'MAIN');
      const mainDecision = getAiAction(mainState, 'opponent', 'master');
      assert.equal(mainDecision?.type, 'SUMMON_CREATURE');
      assert.equal(mainDecision?.cardInstanceId, 'h-play4');
    });

    it('avoids charging a tapped multicolor card on Turn 3 when charging a mono-civ card unlocks a 3-drop summon', () => {
      const multiCiv = findCard('Wind Axe, the Warrior Savage'); // 5-cost Fire/Nature enters tapped!
      const monoFire = vorgCard; // Mono Fire enters untapped!
      const playThree = bronzeArmCard; // Cost 3 Nature

      const state = createBaseAiState({
        turn: 3,
        phase: 'MANA_CHARGE',
        activePlayer: 'opponent',
        players: {
          opponent: {
            hand: [
              createCardInstance(multiCiv, 'opponent', 'h-multi'),
              createCardInstance(monoFire, 'opponent', 'h-mono'),
              createCardInstance(playThree, 'opponent', 'h-3drop')
            ],
            manaZone: [
              makeMana(findCard('Burning Mane'), 'om-0'),
              makeMana(findCard('Burning Mane'), 'om-1')
            ]
          }
        }
      });

      const chargeAct = getAiAction(state, 'opponent', 'master');
      assert.equal(chargeAct?.type, 'CHARGE_MANA');
      assert.equal(
        chargeAct?.cardInstanceId,
        'h-mono',
        'AI must charge untapped mono-civ card rather than tapped multi-civ so Bronze-Arm Tribe is castable this turn'
      );

      const s2 = step(state, chargeAct);
      const s3 = step(s2, getAiAction(s2, 'opponent', 'master'));
      const mainAct = getAiAction(s3, 'opponent', 'master');
      assert.equal(mainAct?.type, 'SUMMON_CREATURE');
      assert.equal(mainAct?.cardInstanceId, 'h-3drop');
    });
  });

  describe('2. Pass-Baseline Self-Sabotage Rejection', () => {
    it('holds Vampire Silphy when casting it wipes AI own 2k/3k board while leaving opponent 6k+ creature', () => {
      const silphy = findCard('Vampire Silphy');
      const bolshack = findCard('Bolshack Dragon'); // 6000
      const ghoul = findCard('Writhing Bone Ghoul'); // 2000
      const darkCard = findCard('Death Smoke');

      const state = createBaseAiState({
        turn: 9,
        phase: 'MAIN',
        players: {
          opponent: {
            hand: [createCardInstance(silphy, 'opponent', 'h-silphy')],
            manaZone: Array.from({ length: 8 }, (_, i) => makeMana(darkCard, `dm-${i}`)),
            battleZone: [
              makeCreature(ghoul, 'opponent', 'ai-1'),
              makeCreature(vorgCard, 'opponent', 'ai-2'),
              makeCreature(hulcusCard, 'opponent', 'ai-3')
            ]
          },
          player: {
            battleZone: [makeCreature(bolshack, 'player', 'p-bolshack')]
          }
        }
      });

      const action = getAiAction(state, 'opponent', 'master');
      assert.equal(action?.type, 'PASS_PHASE', 'Must hold Vampire Silphy instead of wiping own board');
    });

    it('holds Crystal Paladin when bouncing all Blockers exposes AI 0-shield board without blockers', () => {
      const paladin = findCard('Crystal Paladin');
      const diaNork = findCard('Dia Nork, Moonlight Guardian');
      const emerald = findCard('Emerald Grass');
      const vorg = vorgCard;

      const state = createBaseAiState({
        turn: 6,
        phase: 'MAIN',
        players: {
          opponent: {
            shields: [],
            hand: [createCardInstance(paladin, 'opponent', 'h-paladin')],
            manaZone: Array.from({ length: 6 }, (_, i) => makeMana(hulcusCard, `wm-${i}`)),
            battleZone: [
              makeCreature(diaNork, 'opponent', 'ai-blk1'),
              makeCreature(emerald, 'opponent', 'ai-blk2')
            ]
          },
          player: {
            battleZone: [
              makeCreature(vorg, 'player', 'p-atk1'),
              makeCreature(vorg, 'player', 'p-atk2')
            ]
          }
        }
      });

      const action = getAiAction(state, 'opponent', 'master');
      assert.equal(action?.type, 'PASS_PHASE', 'Must hold Crystal Paladin instead of bouncing own essential Blockers');
    });

    it('holds Necrodragon Zalva and Terradragon Gamiratar when behind with opponent holding cards, yet plays Gamiratar into empty opponent hand', () => {
      const zalva = findCard('Necrodragon Zalva');
      const gamiratar = findCard('Terradragon Gamiratar');
      const bolshack = findCard('Bolshack Dragon');
      const darkMana = findCard('Death Smoke');
      const natureMana = findCard('Natural Snare');

      // 1. Holds Zalva when opponent dominates board and needs cards
      const zalvaState = createBaseAiState({
        turn: 5,
        phase: 'MAIN',
        players: {
          opponent: {
            hand: [createCardInstance(zalva, 'opponent', 'h-zalva')],
            manaZone: Array.from({ length: 4 }, (_, i) => makeMana(darkMana, `zm-${i}`)),
            battleZone: []
          },
          player: {
            hand: [createCardInstance(vorgCard, 'player', 'p-h1')],
            battleZone: [
              makeCreature(bolshack, 'player', 'p-b1'),
              makeCreature(bolshack, 'player', 'p-b2')
            ]
          }
        }
      });
      assert.equal(getAiAction(zalvaState, 'opponent', 'master')?.type, 'PASS_PHASE');

      // 2. Holds Gamiratar when opponent holds cards in hand
      const gamiBadState = createBaseAiState({
        turn: 5,
        phase: 'MAIN',
        players: {
          opponent: {
            hand: [createCardInstance(gamiratar, 'opponent', 'h-gami')],
            manaZone: Array.from({ length: 4 }, (_, i) => makeMana(natureMana, `gm-${i}`)),
            battleZone: []
          },
          player: {
            hand: [
              createCardInstance(bolshack, 'player', 'p-h1'),
              createCardInstance(bolshack, 'player', 'p-h2')
            ],
            battleZone: [makeCreature(bolshack, 'player', 'p-b1')]
          }
        }
      });
      assert.equal(getAiAction(gamiBadState, 'opponent', 'master')?.type, 'PASS_PHASE');

      // 3. Plays Gamiratar cleanly once opponent hand is empty!
      const gamiGoodState = createBaseAiState({
        turn: 5,
        phase: 'MAIN',
        players: {
          opponent: {
            hand: [createCardInstance(gamiratar, 'opponent', 'h-gami2')],
            manaZone: Array.from({ length: 4 }, (_, i) => makeMana(natureMana, `gm-${i}`)),
            battleZone: []
          },
          player: {
            hand: [],
            battleZone: []
          }
        }
      });
      const playGami = getAiAction(gamiGoodState, 'opponent', 'master');
      assert.equal(playGami?.type, 'SUMMON_CREATURE');
      assert.equal(playGami?.cardInstanceId, 'h-gami2');
    });
  });

  describe('3. Combat Safety, No-Suicide & Blocker Crack-Back Preservation', () => {
    it('never suicides < 6000 Light blockers into a tapped 6000+ opponent creature', () => {
      const emerald = findCard('Emerald Grass'); // 3000 Blocker
      const diaNork = findCard('Dia Nork, Moonlight Guardian'); // 5000 Blocker
      const bolshack = findCard('Bolshack Dragon'); // 6000

      const state = createBaseAiState({
        turn: 5,
        phase: 'ATTACK',
        players: {
          opponent: {
            battleZone: [
              makeCreature(laUraCard, 'opponent', 'ai-b1'),
              makeCreature(emerald, 'opponent', 'ai-b2'),
              makeCreature(diaNork, 'opponent', 'ai-b3')
            ]
          },
          player: {
            battleZone: [makeCreature(bolshack, 'player', 'p-6k', { isTapped: true })]
          }
        }
      });

      const act = getAiAction(state, 'opponent', 'master');
      assert.equal(act?.type, 'END_TURN');
    });

    it('keeps a Blocker untapped instead of chipping shields when tapping it leaves AI dead to crack-back lethal', () => {
      // Opponent has 2 attackers cleanly able to break AI's 0 shields -> tapping AI's only Blocker loses on crack-back!
      const sieg = findCard('Sieg Balicula, the Intense'); // 5000 Light aura: all other friendly Light creatures have Blocker
      const iere = findCard('Iere, Vizier of Bullets'); // 3000 Light vanilla (gains Blocker via Sieg, CAN attack shields!)

      const state = createBaseAiState({
        turn: 6,
        phase: 'ATTACK',
        players: {
          opponent: {
            shields: [], // 0 shields!
            battleZone: [
              makeCreature(sieg, 'opponent', 'ai-sieg', { isTapped: true }), // already tapped
              makeCreature(iere, 'opponent', 'ai-iere-blk', { isTapped: false }) // untapped 3000 Blocker
            ]
          },
          player: {
            shields: Array.from({ length: 5 }, (_, i) => createShieldInstance(vorgCard, 'player', `ps-${i}`)),
            battleZone: [
              makeCreature(vorgCard, 'player', 'p-atk1'),
              makeCreature(vorgCard, 'player', 'p-atk2') // 2 attackers -> 1 untapped Blocker saves 0 shields if 1 is tapped? Wait: 1 vs 1 beats lethal!
            ]
          }
        }
      });
      // Give player 1 attacker (`p-atk1`) against 0 shields: if Iere stays untapped, Iere blocks `p-atk1`; if Iere taps to chip shield, player wins directly!
      state.players.player.battleZone = [makeCreature(vorgCard, 'player', 'p-atk1')];

      const act = getAiAction(state, 'opponent', 'master');
      assert.equal(
        act?.type,
        'END_TURN',
        'Must hold untapped Blocker Iere instead of tapping it to chip a shield and die to crack-back direct attack'
      );
    });
  });

  describe('4. Main-to-Attack Guaranteed Lethal & Sequencing', () => {
    it('casts Holy Awe in MAIN to tap blockers and unlock guaranteed lethal instead of passing', () => {
      const holyAwe = findCard('Holy Awe');
      const diaNork = findCard('Dia Nork, Moonlight Guardian');

      const state = createBaseAiState({
        turn: 7,
        phase: 'MAIN',
        players: {
          opponent: {
            hand: [createCardInstance(holyAwe, 'opponent', 'h-awe')],
            manaZone: Array.from({ length: 6 }, (_, i) => makeMana(laUraCard, `lm-${i}`)),
            battleZone: [
              makeCreature(vorgCard, 'opponent', 'ai-1'),
              makeCreature(vorgCard, 'opponent', 'ai-2'),
              makeCreature(vorgCard, 'opponent', 'ai-3')
            ]
          },
          player: {
            shields: [
              createShieldInstance(vorgCard, 'player', 'ps-0'),
              createShieldInstance(vorgCard, 'player', 'ps-1')
            ],
            battleZone: [
              makeCreature(diaNork, 'player', 'p-blk1'),
              makeCreature(diaNork, 'player', 'p-blk2')
            ]
          }
        }
      });

      const mainAct = getAiAction(state, 'opponent', 'master');
      assert.equal(mainAct?.type, 'CAST_SPELL', 'AI must cast Holy Awe in MAIN to unlock lethal');
      assert.equal(mainAct?.cardInstanceId, 'h-awe');

      const afterAwe = step(state, mainAct);
      const passMain = getAiAction(afterAwe, 'opponent', 'master');
      let combatState = step(afterAwe, passMain);

      // Drive lethal to completion!
      let guard = 0;
      while (!combatState.winner && combatState.activePlayer === 'opponent' && guard < 10) {
        guard++;
        const atk = getAiAction(combatState, 'opponent', 'master');
        assert.ok(atk && atk.type === 'DECLARE_ATTACK');
        combatState = step(combatState, atk);
      }
      assert.equal(combatState.winner, 'opponent', 'AI must finish lethal immediately after Holy Awe');
    });

    it('finds lethal in ATTACK phase using Double Breaker + single attacker instead of trading with tapped creatures', () => {
      const depthcon = findCard('King Depthcon'); // 7000 Double Breaker unblockable
      const bolshack = findCard('Bolshack Dragon');

      const state = createBaseAiState({
        turn: 8,
        phase: 'ATTACK',
        players: {
          opponent: {
            battleZone: [
              makeCreature(depthcon, 'opponent', 'ai-depthcon'),
              makeCreature(vorgCard, 'opponent', 'ai-vorg')
            ]
          },
          player: {
            shields: [
              createShieldInstance(vorgCard, 'player', 'ps-0'),
              createShieldInstance(vorgCard, 'player', 'ps-1')
            ],
            battleZone: [
              makeCreature(bolshack, 'player', 'p-tapped', { isTapped: true }),
              makeCreature(vorgCard, 'player', 'p-tapped2', { isTapped: true })
            ]
          }
        }
      });

      const atk1 = getAiAction(state, 'opponent', 'master');
      assert.equal(atk1?.type, 'DECLARE_ATTACK');
      assert.equal(atk1?.target?.type, 'shield', 'Must ignore tapped creatures and go straight for shields lethal');
      assert.equal(atk1?.attackerInstanceId, 'ai-depthcon');

      const s2 = step(state, atk1);
      const atk2 = getAiAction(s2, 'opponent', 'master');
      assert.equal(atk2?.type, 'DECLARE_ATTACK');
      assert.equal(atk2?.target?.type, 'player');
      const s3 = step(s2, atk2);
      assert.equal(s3.winner, 'opponent');
    });

    it('sequences Cocco Lupia -> Bolshack Dragon cleanly on 7 mana and Solar Ray -> Moontear on 6 mana', () => {
      const cocco = findCard('Cocco Lupia'); // cost 3, Dragons cost 2 less
      const bolshack = findCard('Bolshack Dragon'); // cost 6 -> 4 with Cocco (3 + 4 = 7!)

      const dragonState = createBaseAiState({
        turn: 7,
        phase: 'MAIN',
        players: {
          opponent: {
            hand: [
              createCardInstance(bolshack, 'opponent', 'h-bolshack'),
              createCardInstance(cocco, 'opponent', 'h-cocco')
            ],
            manaZone: Array.from({ length: 7 }, (_, i) => makeMana(vorgCard, `fm-${i}`))
          }
        }
      });

      const firstMove = getAiAction(dragonState, 'opponent', 'master');
      assert.equal(firstMove?.type, 'SUMMON_CREATURE');
      assert.equal(
        firstMove?.cardInstanceId,
        'h-cocco',
        'AI must summon Cocco Lupia BEFORE Bolshack Dragon to enable playing both cleanly on 7 mana'
      );
      const afterCocco = step(dragonState, firstMove);
      const secondMove = getAiAction(afterCocco, 'opponent', 'master');
      assert.equal(secondMove?.type, 'SUMMON_CREATURE');
      assert.equal(secondMove?.cardInstanceId, 'h-bolshack');

      // Solar Ray (2) -> Moontear, Spectral Knight (4) on 6 mana
      const moontear = findCard('Moontear, Spectral Knight');
      const solarRay = findCard('Solar Ray');
      const moontearState = createBaseAiState({
        turn: 6,
        phase: 'MAIN',
        players: {
          opponent: {
            hand: [
              createCardInstance(moontear, 'opponent', 'h-moontear'),
              createCardInstance(solarRay, 'opponent', 'h-solar')
            ],
            manaZone: Array.from({ length: 6 }, (_, i) => makeMana(laUraCard, `lm-${i}`))
          },
          player: {
            battleZone: [makeCreature(vorgCard, 'player', 'p-vorg', { isTapped: false })]
          }
        }
      });

      const castRay = getAiAction(moontearState, 'opponent', 'master');
      assert.equal(castRay?.type, 'CAST_SPELL');
      assert.equal(castRay?.cardInstanceId, 'h-solar');
      const afterRay = step(moontearState, castRay);
      const summonMoontear = getAiAction(afterRay, 'opponent', 'master');
      assert.equal(summonMoontear?.type, 'SUMMON_CREATURE');
      assert.equal(summonMoontear?.cardInstanceId, 'h-moontear');
    });

    it('activates Bronze-Arm Tribe first on 5 mana when ramp unlocks an additional follow-up summon', () => {
      const threeDrop = findCard('Gonta, the Warrior Savage'); // 2 mana? Let's use 3-mana follow-up Candy Drop (3)
      const candyDrop = findCard('Candy Drop'); // 3 Water
      // 5 mana -> Bronze-Arm Tribe (3) ramps 1 untapped -> 3 spendable mana left -> summons Candy Drop (3)!
      const state = createBaseAiState({
        turn: 5,
        phase: 'MAIN',
        players: {
          opponent: {
            hand: [
              createCardInstance(candyDrop, 'opponent', 'h-candy'),
              createCardInstance(bronzeArmCard, 'opponent', 'h-bronze')
            ],
            manaZone: [
              makeMana(bronzeArmCard, 'm-0'),
              makeMana(bronzeArmCard, 'm-1'),
              makeMana(hulcusCard, 'm-2'),
              makeMana(hulcusCard, 'm-3'),
              makeMana(hulcusCard, 'm-4')
            ]
          }
        }
      });
      void threeDrop;

      const act1 = getAiAction(state, 'opponent', 'master');
      assert.equal(act1?.type, 'SUMMON_CREATURE');
      assert.equal(act1?.cardInstanceId, 'h-bronze', 'Bronze-Arm Tribe must enter first to enable follow-up 3-drop');
    });
  });

  describe('5. Shared $tap Evolution Auras & Zombie Carnival Common-Race Grouping', () => {
    const auras = [
      { aura: 'Arc Bine, the Astounding', ally: laUraCard, expectedSource: 'ARC_BINE' },
      { aura: 'Fort Megacluster', ally: hulcusCard, expectedSource: 'FORT_MEGACLUSTER' },
      { aura: 'Living Citadel Vosh', ally: bronzeArmCard, expectedSource: 'VOSH' },
      { aura: 'Phantasmal Horror Gigazald', ally: findCard('Writhing Bone Ghoul'), expectedSource: 'GIGAZALD' },
      { aura: 'Lava Walker Executo', ally: vorgCard, expectedSource: 'EXECUTO' }
    ];

    for (const { aura, ally, expectedSource } of auras) {
      it(`selects ${expectedSource} abilitySource for ${aura} and respects Ulex tap immunity`, () => {
        const auraCard = findCard(aura);
        const auraInst = makeCreature(auraCard, 'opponent', 'ai-aura', { summonedTurn: 1, isTapped: true });
        const allyInst = makeCreature(ally, 'opponent', 'ai-ally', { summonedTurn: 1 });
        // Prevent ally from attacking opponent shield in ways that beat utility tap if Needed (e.g. give opponent Ulex / tapped shields)
        const ulex = findCard('Ulex, the Dauntless');

        const state = createBaseAiState({
          turn: 5,
          phase: 'ATTACK',
          players: {
            opponent: {
              hand: [],
              battleZone:
                expectedSource === 'EXECUTO'
                  ? [
                      auraInst,
                      allyInst,
                      makeCreature(findCard('Bolmeteus Steel Dragon'), 'opponent', 'ai-killer')
                    ]
                  : expectedSource === 'ARC_BINE'
                  ? [
                      auraInst,
                      allyInst,
                      makeCreature(findCard('Bolshack Dragon'), 'opponent', 'ai-pusher')
                    ]
                  : [auraInst, allyInst]
            },
            player: {
              hand: [createCardInstance(vorgCard, 'player', 'p-h1')],
              battleZone:
                expectedSource === 'ARC_BINE'
                  ? [
                      makeCreature(ulex, 'player', 'p-ulex'),
                      makeCreature(findCard('Gran Gure, Space Guardian'), 'player', 'p-gg')
                    ]
                  : expectedSource === 'EXECUTO'
                  ? [makeCreature(findCard('Bolshack Dragon'), 'player', 'p-b', { isTapped: true })]
                  : [
                      makeCreature(findCard('Dia Nork, Moonlight Guardian'), 'player', 'p-dn'),
                      makeCreature(findCard('Gran Gure, Space Guardian'), 'player', 'p-gg')
                    ]
            }
          }
        });

        assert.equal(canActivateTapAbility(state, allyInst, 'opponent').valid, true);
        const act = getAiAction(state, 'opponent', 'master');
        assert.equal(act?.type, 'ACTIVATE_TAP_ABILITY', `${aura} should activate shared $tap ability`);
        assert.equal(act?.abilitySource, expectedSource);
        if (expectedSource === 'ARC_BINE') {
          assert.deepEqual(act?.targets, ['p-gg'], 'Arc Bine must skip Ulex and target Gran Gure');
        }
      });
    }

    it('groups Zombie Carnival graveyard choices cleanly by shared race', () => {
      const carnival = findCard('Zombie Carnival');
      const ghoul = findCard('Writhing Bone Ghoul'); // 2000 Living Dead
      const humanStrong = findCard('Armored Blaster Valdios'); // 6000 Human
      const humanOther = vorgCard; // 2000 Human
      const dragonoid = findCard('Deadly Fighter Braid Claw'); // Dragonoid

      const state = createBaseAiState({
        interactiveHuman: true,
        players: {
          opponent: {
            graveyard: [
              createCardInstance(dragonoid, 'opponent', 'gy-dragonoid'),
              createCardInstance(humanStrong, 'opponent', 'gy-human1'),
              createCardInstance(humanOther, 'opponent', 'gy-human2'),
              createCardInstance(ghoul, 'opponent', 'gy-dead')
            ]
          }
        },
        pendingInteraction: {
          type: 'ZONE_SELECTION',
          player: 'opponent',
          sourceCardId: carnival.id,
          sourceCardName: carnival.name,
          actionKind: 'PLAYER_SALVAGE_GY',
          prompt: 'Choose up to 3 creatures of the same race from graveyard.',
          options: [
            { instanceId: 'gy-dragonoid', zone: 'graveyard', owner: 'opponent', card: dragonoid },
            { instanceId: 'gy-human1', zone: 'graveyard', owner: 'opponent', card: humanStrong },
            { instanceId: 'gy-human2', zone: 'graveyard', owner: 'opponent', card: humanOther },
            { instanceId: 'gy-dead', zone: 'graveyard', owner: 'opponent', card: ghoul }
          ],
          minSelections: 0,
          maxSelections: 3,
          contextData: { requireSharedRace: true }
        }
      });

      const pick = getAiAction(state, 'opponent', 'master');
      assert.equal(pick?.type, 'RESOLVE_ZONE_SELECTION');
      assert.deepEqual([...pick.selectedIds].sort(), ['gy-human1', 'gy-human2']);
      const resolved = step(state, pick);
      assert.equal(resolved.pendingInteraction, null);
    });
  });

  describe('6. Zero-Cheating Boundary (Hidden Shields, Opponent Hand & Own Unpeeked Topdeck)', () => {
    it('swapping opponent face-down shields between vanilla cards and Terror Pit / Holy Awe yields exact identical AI decisions', () => {
      const holyAwe = findCard('Holy Awe');
      const terrorPit = findCard('Terror Pit');

      const baseA = createBaseAiState({
        turn: 6,
        phase: 'MAIN',
        players: {
          opponent: {
            hand: [
              createCardInstance(bronzeArmCard, 'opponent', 'oh-1'),
              createCardInstance(findCard('Natural Snare'), 'opponent', 'oh-2')
            ],
            battleZone: [makeCreature(vorgCard, 'opponent', 'ai-vorg')]
          },
          player: {
            shields: Array.from({ length: 5 }, (_, i) =>
              createShieldInstance(vorgCard, 'player', `ps-${i}`)
            ),
            battleZone: [makeCreature(hulcusCard, 'player', 'p-hulcus')]
          }
        }
      });

      const baseB = {
        ...baseA,
        players: {
          ...baseA.players,
          player: {
            ...baseA.players.player,
            shields: [
              createShieldInstance(terrorPit, 'player', 'ps-0'),
              createShieldInstance(holyAwe, 'player', 'ps-1'),
              createShieldInstance(terrorPit, 'player', 'ps-2'),
              createShieldInstance(holyAwe, 'player', 'ps-3'),
              createShieldInstance(terrorPit, 'player', 'ps-4')
            ].map((s, idx) => ({ ...s, id: baseA.players.player.shields[idx].id }))
          }
        }
      };

      assert.deepEqual(
        getAiAction(baseA, 'opponent', 'master'),
        getAiAction(baseB, 'opponent', 'master'),
        'MAIN decision must be 100% invariant to face-down opponent shields'
      );

      clearAiPlanCache();
      const atkA = { ...baseA, phase: 'ATTACK' };
      const atkB = { ...baseB, phase: 'ATTACK' };
      assert.deepEqual(
        getAiAction(atkA, 'opponent', 'master'),
        getAiAction(atkB, 'opponent', 'master'),
        'ATTACK decision must be 100% invariant to face-down opponent shields'
      );

      // Shield selection interactions with hideCards must ALSO ignore hidden card.isShieldTrigger
      const optsA = baseA.players.player.shields.map((s) => ({
        instanceId: s.id,
        zone: 'shields',
        owner: 'player',
        card: s.card,
        isHidden: true
      }));
      const optsB = baseB.players.player.shields.map((s) => ({
        instanceId: s.id,
        zone: 'shields',
        owner: 'player',
        card: s.card,
        isHidden: true
      }));
      const pickA = getAiAction(
        {
          ...baseA,
          pendingInteraction: {
            type: 'ZONE_SELECTION',
            player: 'opponent',
            sourceCardId: 'DM10-001',
            sourceCardName: 'Cosmic Darts',
            actionKind: 'COSMIC_DARTS_PICK_SHIELD',
            prompt: 'Pick shield',
            options: optsA,
            minSelections: 1,
            maxSelections: 1
          }
        },
        'opponent',
        'master'
      );
      const pickB = getAiAction(
        {
          ...baseB,
          pendingInteraction: {
            type: 'ZONE_SELECTION',
            player: 'opponent',
            sourceCardId: 'DM10-001',
            sourceCardName: 'Cosmic Darts',
            actionKind: 'COSMIC_DARTS_PICK_SHIELD',
            prompt: 'Pick shield',
            options: optsB,
            minSelections: 1,
            maxSelections: 1
          }
        },
        'opponent',
        'master'
      );
      assert.deepEqual(pickA, pickB, 'Hidden Cosmic Darts shield pick must not peek Shield Triggers');
    });

    it('masks own unpeeked deck during draw/ramp lookahead so topdeck swaps never change non-tutor AI decisions', () => {
      const energyStream = findCard('Energy Stream');
      const faerieLife = findCard('Faerie Life');
      const bolshack = findCard('Bolshack Dragon');
      const gonta = findCard('Gonta, the Warrior Savage');

      const stateTopGood = createBaseAiState({
        turn: 5,
        phase: 'MAIN',
        players: {
          opponent: {
            hand: [
              createCardInstance(energyStream, 'opponent', 'oh-stream'),
              createCardInstance(faerieLife, 'opponent', 'oh-faerie')
            ],
            deck: [
              createCardInstance(bolshack, 'opponent', 'od-top'),
              createCardInstance(hulcusCard, 'opponent', 'od-2'),
              createCardInstance(bronzeArmCard, 'opponent', 'od-3'),
              createCardInstance(vorgCard, 'opponent', 'od-4'),
              createCardInstance(laUraCard, 'opponent', 'od-5')
            ]
          }
        }
      });

      const stateTopMulti = {
        ...stateTopGood,
        players: {
          ...stateTopGood.players,
          opponent: {
            ...stateTopGood.players.opponent,
            deck: [
              createCardInstance(gonta, 'opponent', 'od-top'),
              createCardInstance(gonta, 'opponent', 'od-2'),
              createCardInstance(laUraCard, 'opponent', 'od-3'),
              createCardInstance(laUraCard, 'opponent', 'od-4'),
              createCardInstance(laUraCard, 'opponent', 'od-5')
            ]
          }
        }
      };

      const act1 = getAiAction(stateTopGood, 'opponent', 'master');
      clearAiPlanCache();
      const act2 = getAiAction(stateTopMulti, 'opponent', 'master');
      assert.deepEqual(act1, act2, 'AI must not peek its own unpeeked deck order when evaluating draws or ramps');

      // Direct verification of maskHiddenInfo
      const masked = maskHiddenInfo(stateTopGood, 'opponent');
      assert.equal(masked.players.opponent.deck[0].card.id, '__ai_masked_own_deck__');
      assert.equal(masked.players.player.shields[0].card.isShieldTrigger, false);
      assert.equal(masked.players.player.hand.every((h) => h.card.id === '__ai_masked_opp_hand__'), true);
    });
  });

  // Smoke verification of causal trigger resolution helper import
  it('supports difficulty parameter values cleanly (master | tactical | casual)', () => {
    const s = createBaseAiState({ turn: 4, phase: 'MAIN' });
    for (const diff of ['master', 'tactical', 'casual']) {
      clearAiPlanCache();
      const act = getAiAction(s, 'opponent', diff);
      assert.equal(act?.type, 'PASS_PHASE');
    }
    void resolveSpellEffect;
  });
});
