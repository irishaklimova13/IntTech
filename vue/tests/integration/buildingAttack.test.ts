import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from 'vuex';

import { useRtsGame } from '../../src/composables/useRtsGame';
import {
  createBuilding,
  createUnit,
  createWorker,
  type Building,
  type Unit,
} from '../../src/game/entities/entities';
import { createMap, type MapModel } from '../../src/game/map/mapModel';
import { assignFaction } from '../../src/game/nations/factions';
import type { Faction } from '../../src/game/nations/types';
import gameModule, {
  type GameEventPayload,
  type GameState,
} from '../../src/store/game';

const CAMP_HEALTH = 200;
const BOW_DAMAGE = 40;

/**
 * A field of one soil: these tests ask about orders and outcomes, so nothing may be
 * hidden by a river of the shipped scenario.
 */
const openScene = (): MapModel => {
  const map = createMap(5, 'water');

  for (const tile of map.tiles) {
    tile.terrain = 'land';
  }

  return map;
};

const setup = () => {
  const store = createStore({ strict: true, modules: { game: gameModule } });
  store.commit('game/CONFIGURE_RANDOM', () => 1);
  store.commit('game/CREATE_CUSTOM_SCENE', openScene());

  const game = useRtsGame(() => 1, store);
  const state = () => (store.state as { game: GameState }).game;
  const enqueue = (event: GameEventPayload) =>
    store.commit('game/ENQUEUE_EVENT', event);
  // The frame payload carries the automatic combat switch, exactly as the game loop
  // sends it: off before the scenario starts, on afterwards.
  const step = (frames = 1, dt = 0.05, autoCombat = true) => {
    for (let frame = 0; frame < frames; frame++) {
      store.commit('game/PROCESS_FRAME', { deltaSeconds: dt, autoCombat });
    }
  };
  const factionById = (id: number): Faction => {
    const faction = state().factions.find((current) => current.id === id);

    if (faction === undefined) {
      throw new Error(`faction ${id} does not exist`);
    }

    return faction;
  };
  const get = (id: string) =>
    state().entities.find((entity) => entity.id === id);
  const fillBothTreasuries = (amount: number) => store.replaceState({
    game: {
      ...state(),
      nationResourceStocks: {
        1: { wood: amount, stone: 0, ore: amount, gold: amount },
        2: { wood: amount, stone: 0, ore: amount, gold: amount },
      },
    },
  });

  return {
    store, game, state, enqueue, step, factionById, get, fillBothTreasuries,
  };
};

const archer = (x: number, y: number, faction: Faction): Unit => assignFaction(
  createUnit(x, y, faction.color, 'land', {
    weapon: 'bow',
    strength: BOW_DAMAGE,
    attackSpeed: 1,
    maxHealth: 400,
    health: 400,
  }),
  faction,
);

const wall = (
  x: number,
  y: number,
  faction: Faction,
  sizeTiles = 1,
  maxHp = CAMP_HEALTH,
): Building =>
  assignFaction(
    createBuilding(x, y, { color: faction.color, sizeTiles, maxHp }),
    faction,
  );

test('a hand-picked enemy camp is besieged and razed', () => {
  const { enqueue, step, factionById, get } = setup();
  const player = factionById(1);
  const enemy = factionById(2);
  const shooter = archer(-6, 0, player);
  const camp = wall(4, 0, enemy, 2);

  enqueue({ type: 'ENTITY_ADDED', entity: shooter });
  enqueue({ type: 'ENTITY_ADDED', entity: camp });
  step();

  enqueue({ type: 'ATTACK_REQUESTED', entityId: shooter.id, targetId: camp.id });
  step(4);

  const marching = get(shooter.id) as Unit;
  assert.equal(marching.activeCommand?.type, 'ATTACK', 'the order is held');
  assert.ok(marching.path.length > 0, 'a road to the wall is planned');

  step(400);

  assert.equal(get(camp.id), undefined, 'the camp is razed to the ground');
  assert.equal((get(shooter.id) as Unit).hp, 400, 'nothing defended it');
});

test('a hand-picked siege is obeyed while automatic combat sleeps', () => {
  const { enqueue, step, factionById, get } = setup();
  const player = factionById(1);
  const enemy = factionById(2);
  const shooter = archer(-6, 0, player);
  const guard = archer(-3, 0, enemy);
  // Strong enough to survive the run: the test asks whether the wall is being hit,
  // not whether it falls.
  const fortHealth = 2000;
  const camp = wall(4, 0, enemy, 2, fortHealth);

  enqueue({ type: 'ENTITY_ADDED', entity: shooter });
  enqueue({ type: 'ENTITY_ADDED', entity: guard });
  enqueue({ type: 'ENTITY_ADDED', entity: camp });
  step(1, 0.05, false);

  // Two rival archers within sight of each other: before the start of the scenario
  // nobody is allowed to begin the war.
  step(40, 0.05, false);

  assert.equal((get(shooter.id) as Unit).path.length, 0, 'nobody moves on his own');
  assert.equal((get(guard.id) as Unit).hp, 400);
  assert.equal((get(camp.id) as Building).hp, fortHealth);

  enqueue({ type: 'ATTACK_REQUESTED', entityId: shooter.id, targetId: camp.id });
  step(100, 0.05, false);

  const campNow = get(camp.id) as Building;
  assert.ok(campNow.hp < fortHealth, 'yet an order given by hand is executed');
  assert.equal((get(guard.id) as Unit).hp, 400, 'the guard still starts nothing');
});

test('a war of empty walls ends in a draw instead of waiting forever', () => {
  const { game, enqueue, step, factionById, fillBothTreasuries } = setup();
  const player = factionById(1);
  const enemy = factionById(2);

  enqueue({ type: 'ENTITY_ADDED', entity: wall(-8, -8, player) });
  enqueue({ type: 'ENTITY_ADDED', entity: wall(8, 8, enemy) });
  step();

  fillBothTreasuries(0);
  game.gameStatus.value = 'running';
  game.evaluateOutcome();

  assert.equal(
    game.gameStatus.value,
    'draw',
    'walls do not fight each other and no one can pay for a soldier',
  );
  assert.match(game.gameMessage.value, /Ничья/);
});

test('walls are not a draw while a new soldier can be paid for', () => {
  const { game, enqueue, step, factionById, fillBothTreasuries } = setup();
  const player = factionById(1);
  const enemy = factionById(2);

  enqueue({ type: 'ENTITY_ADDED', entity: wall(-8, -8, player) });
  enqueue({ type: 'ENTITY_ADDED', entity: wall(8, 8, enemy) });
  step();

  fillBothTreasuries(1000);
  game.gameStatus.value = 'running';
  game.evaluateOutcome();

  assert.equal(game.gameStatus.value, 'running', 'both sides can raise an army again');
});

test('a living worker keeps the war alive with an empty treasury', () => {
  const { game, enqueue, step, factionById, fillBothTreasuries } = setup();
  const player = factionById(1);
  const enemy = factionById(2);
  const worker = assignFaction(createWorker(-6, -6, player.color), player);

  enqueue({ type: 'ENTITY_ADDED', entity: wall(-8, -8, player) });
  enqueue({ type: 'ENTITY_ADDED', entity: wall(8, 8, enemy) });
  enqueue({ type: 'ENTITY_ADDED', entity: worker });
  step();

  fillBothTreasuries(0);
  game.gameStatus.value = 'running';
  game.evaluateOutcome();

  assert.equal(
    game.gameStatus.value,
    'running',
    'a worker will earn the price of the next fighter',
  );
});
