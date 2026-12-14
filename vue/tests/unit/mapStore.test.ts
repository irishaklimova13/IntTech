
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from 'vuex';

import game, { type GameState } from '../../src/store/game';
import { createMap } from '../../src/game/map/mapModel';
import { createUnit } from '../../src/game/entities/entities';
import { STARTING_RESOURCES } from '../../src/game/resources/costs';

import {
  getActiveMap,
  getTerrainAt,
  getMapBounds,
  resetActiveMap,
} from '../../src/game/map/terrain';

const createTestStore = () =>
  createStore<{ game: GameState }>({
    strict: true,
    modules: { game },
  });

afterEach(() => {
  resetActiveMap();
});

test('Vuex creates a standard map', () => {
  const store = createTestStore();

  const map = store.getters['game/map'];

  assert.equal(map.size, 25);
  assert.equal(map.tiles.length, 625);
  assert.ok(map.bridges.length > 0);
});

test('Vuex accepts a smaller custom map', () => {
  const store = createTestStore();

  store.commit('game/SET_MAP', createMap(2));

  assert.equal(store.getters['game/map'].size, 10);
  assert.equal(store.getters['game/mapTiles'].length, 100);

  assert.deepEqual(store.getters['game/mapBounds'], {
    minX: -5,
    maxX: 4,
    minY: -5,
    maxY: 4,
  });
});

test('Vuex accepts a larger custom map', () => {
  const store = createTestStore();

  store.commit('game/SET_MAP', createMap(10));

  assert.equal(store.getters['game/map'].size, 50);
  assert.equal(store.getters['game/mapTiles'].length, 2500);
  assert.equal(getTerrainAt(20, 20), 'land');
});

test('Vuex and terrain functions use the same map', () => {
  const store = createTestStore();

  store.commit('game/SET_MAP', createMap(3, 'water'));

  assert.equal(getActiveMap().size, 15);
  assert.equal(getTerrainAt(0, 0), 'water');

  assert.deepEqual(
    getMapBounds(),
    store.getters['game/mapBounds'],
  );
});

test('map replacement is rejected when entities exist', () => {
  const store = createTestStore();

  store.commit('game/ENQUEUE_EVENT', {
    type: 'ENTITY_ADDED',
    entity: createUnit(-8, -8),
  });

  store.commit('game/PROCESS_FRAME', 0);

  assert.equal(store.getters['game/entities'].length, 1);

  store.commit('game/SET_MAP', createMap(2));

  assert.equal(store.getters['game/map'].size, 25);
  assert.equal(store.getters['game/entities'].length, 1);
});

test('map replacement is rejected when resources exist', () => {
  const store = createTestStore();

  store.commit('game/ENQUEUE_EVENT', {
    type: 'RESOURCE_ADDED',
    resource: {
      id: 'test_wood',
      type: 'wood',
      x: -8,
      y: -8,
      amount: 100,
    },
  });

  store.commit('game/PROCESS_FRAME', 0);

  assert.equal(
    store.getters['game/resourceSources'].length,
    1,
  );

  store.commit('game/SET_MAP', createMap(2));

  assert.equal(store.getters['game/map'].size, 25);
});

test('map replacement is rejected with pending events', () => {
  const store = createTestStore();

  store.commit('game/ENQUEUE_EVENT', {
    type: 'ENTITY_ADDED',
    entity: createUnit(-8, -8),
  });

  store.commit('game/SET_MAP', createMap(2));

  assert.equal(store.getters['game/map'].size, 25);
  assert.equal(store.getters['game/pendingEvents'].length, 1);
});

test('frame processing preserves the custom map', () => {
  const store = createTestStore();

  store.commit('game/SET_MAP', createMap(4));

  store.commit('game/PROCESS_FRAME', 0);

  assert.equal(store.getters['game/map'].size, 20);
  assert.equal(getActiveMap().size, 20);
  assert.equal(store.getters['game/mapTiles'].length, 400);
});

test('separate stores preserve their own map state', () => {
  const first = createTestStore();
  const second = createTestStore();

  first.commit('game/SET_MAP', createMap(2));
  second.commit('game/SET_MAP', createMap(10));

  assert.equal(first.getters['game/map'].size, 10);
  assert.equal(second.getters['game/map'].size, 50);

  first.commit('game/PROCESS_FRAME', 0);
  assert.equal(getActiveMap().size, 10);

  second.commit('game/PROCESS_FRAME', 0);
  assert.equal(getActiveMap().size, 50);
});


test('editor adds a faction without spawning a base', () => {
  const store = createTestStore();
  store.commit('game/CREATE_CUSTOM_SCENE', createMap(2));
  store.commit('game/ADD_FACTION', {
    faction: { id: 3, name: 'Third', color: '#ffffff', isEnemy: true }, base: [],
  });
  assert.equal(store.state.game.factions.length, 3);
  assert.equal(store.state.game.events.length, 0);
  assert.equal(store.state.game.entities.length, 0);
  assert.deepEqual(store.state.game.nationResourceStocks[3], STARTING_RESOURCES);
});

test('editor updates resources and rejects fractional coordinates', () => {
  const store = createTestStore();
  store.commit('game/CREATE_CUSTOM_SCENE', createMap(2));
  const source = { id: 'wood', type: 'wood', x: 0, y: 0, amount: 10 };
  store.commit('game/EDITOR_RESOURCE', source);
  store.commit('game/EDITOR_RESOURCE', { ...source, amount: 50 });
  store.commit('game/EDITOR_RESOURCE', { ...source, x: 0.2 });
  assert.equal(store.state.game.resourceSources.length, 1);
  assert.equal(store.state.game.resourceSources[0]?.amount, 50);
  assert.equal(store.state.game.resourceSources[0]?.x, 0);
  store.commit('game/PAINT_TERRAIN', { x: 0, y: 0, terrain: 'water' });
  assert.equal(getTerrainAt(0, 0), 'land');
});

test('editor changes initial stocks and rejects negative values', () => {
  const store = createTestStore();
  store.commit('game/CREATE_CUSTOM_SCENE', createMap(2));
  store.commit('game/EDITOR_STOCK', { id: 1, type: 'gold', amount: 200 });
  store.commit('game/EDITOR_STOCK', { id: 1, type: 'gold', amount: -1 });
  assert.equal(store.state.game.nationResourceStocks[1]?.gold, 200);
  assert.equal(store.state.game.nationResourceStocks[2]?.gold, STARTING_RESOURCES.gold);
});
