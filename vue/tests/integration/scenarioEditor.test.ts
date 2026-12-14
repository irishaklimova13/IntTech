import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from 'vuex';
import { useRtsGame } from '../../src/composables/useRtsGame';
import gameModule, { type GameState } from '../../src/store/game';
import { createUnit, createBuilding, createWorker } from '../../src/game/entities/entities';
import { getBuildingType } from '../../src/game/entities/buildings';
import { resetActiveMap } from '../../src/game/map/terrain';
import { createSavedScenario, serializeScenario } from '../../src/game/scenarios/savedScenario';

const setup = () => {
  const store = createStore<{ game: GameState }>({
    strict: true,
    modules: { game: gameModule },
  });
  const game = useRtsGame(() => 1, store);
  assert.equal(game.createCustomScene(2), true);
  const state = store.state.game;
  store.commit('game/EDITOR_ENTITY', { ...createUnit(-3, -3), factionId: 1 });
  store.commit('game/EDITOR_ENTITY', { ...createWorker(-2, -2), factionId: 1 });
  store.commit('game/EDITOR_ENTITY', {
    ...createBuilding(2, 2, getBuildingType('house')), factionId: 2,
  });
  store.commit('game/PAINT_TERRAIN', { x: 0, y: 0, terrain: 'water' });
  store.commit('game/EDITOR_RESOURCE', {
    id: 'resource_test', type: 'wood', x: 0, y: 2, amount: 150,
  });
  store.commit('game/EDITOR_STOCK', { id: 1, type: 'gold', amount: 300 });
  store.commit('game/SET_FACTION_RELATION', { first: 1, second: 2, relation: 'allied' });
  assert.equal(state.entities.length, 3);
  assert.equal(state.resourceSources.length, 1);
  return { store, game, state };
};

afterEach(() => resetActiveMap());

test('loaded scenario starts without replacing its map or objects', async () => {
  const { game, state } = setup();
  const before = createSavedScenario(state);
  const text = serializeScenario(state);
  assert.equal(game.createCustomScene(4), true);
  assert.equal(state.map.size, 20);
  const file = new File([text], 'scenario.json', { type: 'application/json' });
  assert.equal(await game.loadScenario(file), true);
  assert.deepEqual(createSavedScenario(state), before);
  game.startScenario();
  assert.equal(game.gameStatus.value, 'running');
  assert.equal(game.isEditing.value, false);
  assert.deepEqual(createSavedScenario(state), before);
});

test('opening editor preserves the current map and scenario data', () => {
  const { game, state } = setup();
  game.startScenario();
  assert.equal(game.isEditing.value, false);
  const before = createSavedScenario(state);
  game.openEditor();
  assert.equal(game.isEditing.value, true);
  assert.equal(game.gameStatus.value, 'ready');
  assert.deepEqual(createSavedScenario(state), before);
});

test('opening editor preserves the standard scene', () => {
  const { store, game, state } = setup();
  game.loadStandardScene();
  store.commit('game/PROCESS_FRAME', 0);
  assert.ok(state.entities.length > 0);
  assert.equal(game.isEditing.value, false);
  const before = createSavedScenario(state);
  game.openEditor();
  assert.equal(game.isEditing.value, true);
  assert.deepEqual(createSavedScenario(state), before);
});
