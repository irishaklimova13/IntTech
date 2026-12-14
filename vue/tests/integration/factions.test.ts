import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from 'vuex';
import { useRtsGame } from '../../src/composables/useRtsGame';
import { createBuilding } from '../../src/game/entities/entities';
import { canTraverseTerrain, getTerrainAt } from '../../src/game/map/terrain';
import { canAddEntity } from '../../src/game/movement/collision';
import type { FactionId } from '../../src/game/nations/types';
import { createStartingEntities } from '../../src/game/scenarios/startingScene';
import gameModule, { type GameState } from '../../src/store/game';

const createTestGame = () => {
  const store = createStore({ strict: true, modules: { game: gameModule } });
  const game = useRtsGame(() => 1, store);
  const state = (store.state as { game: GameState }).game;
  const step = () => store.commit('game/PROCESS_FRAME', 0);
  const addFaction = (): FactionId => {
    const id = game.addFaction();
    assert.ok(id !== undefined);
    return id;
  };
  return { store, game, state, step, addFaction };
};

const expectCompleteBase = (state: GameState, factionId: FactionId) => {
  const base = state.entities.filter((entity) => entity.factionId === factionId);
  assert.equal(base.filter((entity) => entity.kind === 'building').length, 2);
  assert.equal(base.filter((entity) => entity.kind === 'unit').length, 2);
  return base;
};

test('adding a third faction creates a base and allocates unique IDs', () => {
  const { game, state, step, addFaction } = createTestGame();

  const third = addFaction();
  assert.equal(state.factions.length, 3);
  step();
  expectCompleteBase(state, third);

  game.removeFaction(third);
  assert.equal(state.entities.some((entity) => entity.factionId === third), false);

  const fourth = addFaction();
  assert.ok(fourth > third);
  const ids = state.factions.map((faction) => faction.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(game.factions.value.map((faction) => faction.id), ids);
});

test('faction updates keep queued and placed entities in the legacy team', () => {
  const { game, state, step, addFaction } = createTestGame();
  const id = addFaction();
  game.updateFaction(id, { name: 'Третья нация', isEnemy: false });

  const faction = state.factions.find((item) => item.id === id);
  assert.equal(faction?.name, 'Третья нация');
  assert.equal(faction?.isEnemy, false);
  const pending = state.events.flatMap((event) =>
    event.type === 'ENTITY_ADDED' && event.entity.factionId === id ? [event.entity] : [],
  );
  assert.equal(pending.length, 4);
  assert.ok(pending.every((entity) => entity.groupId === 'player'));

  step();
  const owned = expectCompleteBase(state, id);
  assert.ok(owned.every((entity) => entity.groupId === 'player'));

  game.updateFaction(id, { isEnemy: true });
  assert.ok(owned.every((entity) => entity.groupId === 'enemy'));
  assert.ok(owned.every((entity) => entity.factionId === id));
});

test('removing a faction before a frame cancels its pending base', () => {
  const { game, state, step, addFaction } = createTestGame();
  const id = addFaction();
  game.removeFaction(id);
  step();

  assert.equal(state.factions.some((faction) => faction.id === id), false);
  assert.equal(state.entities.some((entity) => entity.factionId === id), false);
});

test('the player faction cannot be removed or made hostile', () => {
  const { store, game, state } = createTestGame();
  const id = game.playerFactionId.value;
  store.commit('game/REMOVE_FACTION', id);
  store.commit('game/UPDATE_FACTION', { id, changes: { isEnemy: true } });
  assert.equal(state.factions.find((faction) => faction.id === id)?.isEnemy, false);
});

test('a full game reset restores the default factions and ID counter', async () => {
  const { store, game, state, step } = createTestGame();
  const initialFactions = state.factions.map((faction) => ({ ...faction }));
  const playerId = state.playerFactionId;
  const nextId = state.nextFactionId;

  game.addFaction();
  step();
  game.addFaction();
  game.updateFaction(playerId, { name: 'Новое имя' });
  await store.dispatch('game/clear');

  assert.deepEqual(state.factions, initialFactions);
  assert.equal(state.playerFactionId, playerId);
  assert.equal(state.entities.length, 0);
  assert.equal(state.events.length, 0);
  assert.equal(state.nextFactionId, nextId);
  assert.equal(game.addFaction(), nextId);
});

test('discarding orders preserves pending cleanup of a deleted faction', () => {
  const { store, state, step, addFaction } = createTestGame();
  const id = addFaction();
  step();
  const target = state.entities[0]!;
  store.commit('game/ENQUEUE_EVENT', {
    type: 'MOVE_REQUESTED',
    entityId: target.id,
    target: { x: 0, y: 0 },
  });
  store.commit('game/REMOVE_FACTION', id);
  store.commit('game/DISCARD_EVENTS');
  assert.equal(state.events.length, 4);
  assert.ok(state.events.every((event) => event.type === 'ENTITY_REMOVED'));
  step();

  assert.equal(state.entities.some((entity) => entity.factionId === id), false);
});

test('a deleted faction cannot recruit from an already queued order', () => {
  const { store, game, state, step, addFaction } = createTestGame();
  const id = addFaction();
  step();
  const building = state.entities.find(
    (entity) => entity.kind === 'building' && entity.factionId === id,
  );
  assert.ok(building);
  store.commit('game/ENQUEUE_EVENT', {
    type: 'SPAWN_REQUESTED',
    buildingId: building.id,
  });

  game.removeFaction(id);
  assert.equal(state.entities.some((entity) => entity.factionId === id), false);
});

test('bases planned in the same frame are complete and do not overlap', () => {
  const { state, step, addFaction } = createTestGame();
  const ids = [addFaction(), addFaction(), addFaction()];
  assert.equal(state.entities.length, 0);
  assert.equal(state.events.length, 12);

  step();
  ids.forEach((id) => expectCompleteBase(state, id));
  for (const entity of state.entities) {
    const others = state.entities.filter(({ id }) => id !== entity.id);
    assert.ok(canAddEntity(entity, others));
    if (entity.kind === 'building') {
      assert.equal(getTerrainAt(entity.x, entity.y), 'land');
    } else {
      assert.ok(canTraverseTerrain(entity.x, entity.y, entity.movementType));
    }
  }
});

test('a base that cannot fit leaves the faction registry and queue unchanged', () => {
  const { store, game, state } = createTestGame();
  const blocker = createBuilding(-12, -12, { sizeTiles: 25 });
  store.commit('game/ENQUEUE_EVENT', { type: 'ENTITY_ADDED', entity: blocker });
  const nextId = state.nextFactionId;

  assert.equal(game.addFaction(), undefined);
  assert.equal(state.factions.length, 2);
  assert.equal(state.nextFactionId, nextId);
  assert.equal(state.events.length, 1);
  assert.match(game.factionPlacementMessage.value, /нет места/);
});

test('the editor can add two units near a base before its first frame', () => {
  const { game, state, step, addFaction } = createTestGame();
  const id = addFaction();
  game.spawnFactionUnit(id);
  game.spawnFactionUnit(id);

  step();
  const units = state.entities.filter((entity) => entity.kind === 'unit');
  assert.equal(units.length, 4);
  assert.ok(units.every((entity) => entity.factionId === id));
  assert.equal(new Set(units.map(({ x, y }) => `${x}:${y}`)).size, 4);
});

test('all starting entities belong to registered factions before and after placement', () => {
  const { store, state, step } = createTestGame();
  const initial = createStartingEntities();
  const factionIds = new Set(state.factions.map(({ id }) => id));
  assert.equal(new Set(initial.map(({ factionId }) => factionId)).size, factionIds.size);
  for (const entity of initial) {
    const faction = state.factions.find(({ id }) => id === entity.factionId);
    assert.ok(faction);
    assert.equal(entity.groupId, faction.isEnemy ? 'enemy' : 'player');
    store.commit('game/ENQUEUE_EVENT', { type: 'ENTITY_ADDED', entity });
  }
  step();
  assert.equal(state.entities.length, initial.length);
  assert.ok(state.entities.every(({ factionId }) => factionIds.has(factionId!)));
});

test('starting the configured scenario keeps placed and pending faction bases', () => {
  const { game, state, step, addFaction } = createTestGame();
  const placedId = addFaction();
  step();
  const placed = expectCompleteBase(state, placedId).map(({ id }) => id);
  const pendingId = addFaction();
  game.startScenario();
  assert.equal(game.gameStatus.value, 'running');
  step();
  assert.deepEqual(expectCompleteBase(state, placedId).map(({ id }) => id), placed);
  expectCompleteBase(state, pendingId);
  assert.equal(state.factions.length, 4);
});

test('restarting after the outcome preserves a pending base without duplicate troops', () => {
  const { game, state, step, addFaction } = createTestGame();
  const id = addFaction();
  game.gameStatus.value = 'won';
  game.startScenario();
  step();
  expectCompleteBase(state, id);
});

test('faction composition is locked after scenario start', () => {
  const { game, state, addFaction } = createTestGame();
  const id = addFaction();
  const count = state.factions.length;
  const nextId = state.nextFactionId;
  const events = state.events.length;
  const stocks = JSON.stringify(state.nationResourceStocks);

  for (const status of ['running', 'paused', 'won', 'lost'] as const) {
    game.gameStatus.value = status;

    assert.equal(game.addFaction(), undefined);
    game.removeFaction(id);

    assert.equal(state.factions.length, count);
    assert.ok(state.factions.some((faction) => faction.id === id));
    assert.equal(state.nextFactionId, nextId);
    assert.equal(state.events.length, events);
    assert.equal(JSON.stringify(state.nationResourceStocks), stocks);
  }
});
