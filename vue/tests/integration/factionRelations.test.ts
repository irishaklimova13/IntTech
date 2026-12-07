import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from 'vuex';
import { useRtsGame } from '../../src/composables/useRtsGame';
import {
  areFactionsAllied,
  areFactionsRivals,
  getFactionRelation,
  type FactionRelation,
} from '../../src/game/diplomacy/relations';
import type { FactionId } from '../../src/game/nations/types';
import gameModule, { type GameState } from '../../src/store/game';

const setup = () => {
  const store = createStore({ strict: true, modules: { game: gameModule } });
  const game = useRtsGame(() => 1, store);
  const state = (store.state as { game: GameState }).game;
  const [player, opponent] = state.factions.map(({ id }) => id);
  const add = () => {
    const id = game.addFaction();
    assert.ok(id !== undefined);
    return id;
  };
  const set = (first: FactionId, second: FactionId, relation: FactionRelation) =>
    store.commit('game/SET_FACTION_RELATION', { first, second, relation });
  const get = (first: FactionId, second: FactionId) =>
    getFactionRelation(state.factionRelations, state.factions, first, second);

  return { store, game, state, player: player!, opponent: opponent!, add, set, get };
};

test('the initial factions are rivals', () => {
  const { state, player, opponent } = setup();
  assert.ok(areFactionsRivals(state.factionRelations, state.factions, player, opponent));
  assert.ok(!areFactionsAllied(state.factionRelations, state.factions, player, opponent));
  assert.deepEqual(Object.values(state.factionRelations), ['rival']);
});

test('four factions form six rival pairs by default', () => {
  const { state, player, opponent, add, get } = setup();
  const ids = [player, opponent, add(), add()];
  for (const first of ids) {
    for (const second of ids) {
      if (first !== second) assert.equal(get(first, second), 'rival');
    }
  }
  assert.equal(Object.keys(state.factionRelations).length, 6);
});

test('changing a relation is symmetric', () => {
  const { state, player, opponent, set, get } = setup();
  set(opponent, player, 'allied');
  assert.ok(areFactionsAllied(state.factionRelations, state.factions, player, opponent));
  assert.equal(get(opponent, player), 'allied');
});

test('changing a pair leaves all other pairs unchanged', () => {
  const { player, opponent, add, set, get } = setup();
  const third = add();
  set(player, opponent, 'allied');
  assert.equal(get(player, third), 'rival');
  assert.equal(get(opponent, third), 'rival');
});

test('alliances are not transitive', () => {
  const { player, opponent, add, set, get } = setup();
  const third = add();
  set(player, opponent, 'allied');
  set(opponent, third, 'allied');
  assert.equal(get(player, third), 'rival');
});

test('repeated changes in either direction keep one serializable pair', () => {
  const { state, player, opponent, set } = setup();
  set(player, opponent, 'allied');
  set(opponent, player, 'rival');
  set(opponent, player, 'rival');
  assert.deepEqual(JSON.parse(JSON.stringify(state.factionRelations)), {
    [`${Math.min(player, opponent)}:${Math.max(player, opponent)}`]: 'rival',
  });
});

test('a faction cannot be its own rival', () => {
  const { state, player, set, get } = setup();
  set(player, player, 'rival');
  assert.equal(get(player, player), 'allied');
  assert.equal(Object.keys(state.factionRelations).length, 1);
});

test('invalid faction IDs cannot be read or written as valid relations', () => {
  const { state, player, set, get } = setup();
  const before = { ...state.factionRelations };
  for (const invalid of [-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY, 999]) {
    set(player, invalid, 'allied');
    assert.equal(get(invalid, player), undefined);
    assert.equal(get(invalid, invalid), undefined);
    assert.ok(!areFactionsRivals(state.factionRelations, state.factions, invalid, player));
  }
  assert.deepEqual(state.factionRelations, before);
});

test('a new faction gets relations with all existing factions', () => {
  const { state, player, opponent, add, set, get } = setup();
  set(player, opponent, 'allied');
  const id = add();
  assert.equal(Object.keys(state.factionRelations).length, 3);
  assert.equal(get(id, player), 'rival');
  assert.equal(get(id, opponent), 'rival');
  assert.equal(get(player, opponent), 'allied');
});

test('renaming a faction preserves its relations', () => {
  const { game, player, add, set, get } = setup();
  const id = add();
  set(id, player, 'allied');
  game.updateFaction(id, { name: 'New name' });
  assert.equal(get(id, player), 'allied');
});

test('removing a faction clears its relations and rejects later changes', () => {
  const { game, state, player, opponent, add, set, get } = setup();
  const id = add();
  set(id, player, 'allied');
  set(player, opponent, 'allied');
  game.removeFaction(id);
  set(opponent, id, 'allied');
  assert.equal(get(id, player), undefined);
  assert.equal(get(id, opponent), undefined);
  assert.equal(get(player, opponent), 'allied');
  assert.equal(Object.keys(state.factionRelations).length, 1);
});

test('starting and restarting a configured scenario preserve relations', () => {
  const { game, state, player, add, set } = setup();
  const id = add();
  set(id, player, 'allied');
  const before = { ...state.factionRelations };
  game.startScenario();
  assert.deepEqual(state.factionRelations, before);
  game.gameStatus.value = 'won';
  game.startScenario();
  assert.deepEqual(state.factionRelations, before);
});

test('a full reset restores only the initial rival pair', async () => {
  const { store, state, player, opponent, add, set, get } = setup();
  const id = add();
  set(player, opponent, 'allied');
  await store.dispatch('game/clear');
  assert.equal(get(player, opponent), 'rival');
  assert.equal(get(player, id), undefined);
  assert.deepEqual(Object.values(state.factionRelations), ['rival']);
});
