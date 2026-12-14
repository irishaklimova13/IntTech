import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from 'vuex';

import game, { type GameState } from '../../src/store/game';
import { createMap } from '../../src/game/map/mapModel';
import { createUnit } from '../../src/game/entities/entities';
import { resetActiveMap } from '../../src/game/map/terrain';

import {
  getTileVisibility,
  TileVisibility,
} from '../../src/game/map/visibility';

import type { FactionId } from '../../src/game/nations/types';

const createTestStore = () =>
  createStore<{ game: GameState }>({
    strict: true,
    modules: { game },
  });

type TestStore = ReturnType<typeof createTestStore>;

const getMemory = (
  store: TestStore,
  factionId: FactionId,
) => {
  const memory = store.state.game.factionMapMemory[factionId];

  assert.ok(memory);

  return memory;
};

const getVisibility = (
  store: TestStore,
  factionId: FactionId,
  x: number,
  y: number,
) => {
  const memory = getMemory(store, factionId);

  return getTileVisibility(
    store.state.game.map,
    memory.tiles,
    x,
    y,
  );
};

const addUnit = (
  store: TestStore,
  x: number,
  y: number,
  factionId: FactionId,
) => {
  const unit = createUnit(x, y);

  unit.factionId = factionId;

  store.commit('game/EDITOR_ENTITY', unit);

  assert.ok(
    store.state.game.entities.some(
      entity => entity.id === unit.id,
    ),
  );

  return unit;
};

afterEach(() => {
  resetActiveMap();
});

test('Vuex initializes map memory for every faction', () => {
  const store = createTestStore();
  const state = store.state.game;

  for (const faction of state.factions) {
    const memory = getMemory(store, faction.id);

    assert.equal(
      memory.tiles.length,
      state.map.size * state.map.size,
    );

    assert.ok(
      memory.tiles.every(
        tile => tile === TileVisibility.Unknown,
      ),
    );
  }
});

test('adding a unit reveals surrounding tiles', () => {
  const store = createTestStore();

  store.commit('game/CREATE_CUSTOM_SCENE', createMap(5));

  addUnit(store, -8, 0, 1);

  assert.equal(
    getVisibility(store, 1, -8, 0),
    TileVisibility.Visible,
  );

  assert.equal(
    getVisibility(store, 1, 8, 0),
    TileVisibility.Unknown,
  );
});

test('moving an editor unit updates faction visibility', () => {
  const store = createTestStore();

  store.commit('game/CREATE_CUSTOM_SCENE', createMap(5));

  const unit = addUnit(store, -8, 0, 1);

  store.commit('game/EDITOR_ENTITY', {
    ...unit,
    x: 8,
    y: 0,
  });

  assert.equal(
    getVisibility(store, 1, -8, 0),
    TileVisibility.Explored,
  );

  assert.equal(
    getVisibility(store, 1, 8, 0),
    TileVisibility.Visible,
  );
});

test('removing a unit preserves explored territory', () => {
  const store = createTestStore();

  store.commit('game/CREATE_CUSTOM_SCENE', createMap(5));

  const unit = addUnit(store, -8, 0, 1);

  store.commit('game/EDITOR_REMOVE', unit.id);

  assert.equal(
    getVisibility(store, 1, -8, 0),
    TileVisibility.Explored,
  );

  assert.equal(
    getVisibility(store, 1, 8, 0),
    TileVisibility.Unknown,
  );
});

test('different factions have separate visibility', () => {
  const store = createTestStore();

  store.commit('game/CREATE_CUSTOM_SCENE', createMap(5));

  addUnit(store, -8, 0, 1);
  addUnit(store, 8, 0, 2);

  assert.equal(
    getVisibility(store, 1, -8, 0),
    TileVisibility.Visible,
  );

  assert.equal(
    getVisibility(store, 1, 8, 0),
    TileVisibility.Unknown,
  );

  assert.equal(
    getVisibility(store, 2, 8, 0),
    TileVisibility.Visible,
  );

  assert.equal(
    getVisibility(store, 2, -8, 0),
    TileVisibility.Unknown,
  );
});

test('new faction receives independent map memory', () => {
  const store = createTestStore();

  store.commit('game/CREATE_CUSTOM_SCENE', createMap(5));

  store.commit('game/ADD_FACTION', {
    faction: {
      id: 3,
      name: 'Third',
      color: '#ffffff',
      isEnemy: true,
    },
    base: [],
  });

  const memory = getMemory(store, 3);

  assert.equal(memory.tiles.length, 625);

  assert.ok(
    memory.tiles.every(
      tile => tile === TileVisibility.Unknown,
    ),
  );

  assert.notEqual(
    memory.tiles,
    getMemory(store, 1).tiles,
  );
});

test('removing a faction removes its map memory', () => {
  const store = createTestStore();

  store.commit('game/CREATE_CUSTOM_SCENE', createMap(5));

  store.commit('game/ADD_FACTION', {
    faction: {
      id: 3,
      name: 'Third',
      color: '#ffffff',
      isEnemy: true,
    },
    base: [],
  });

  assert.ok(getMemory(store, 3));

  store.commit('game/REMOVE_FACTION', 3);

  assert.equal(
    store.state.game.factionMapMemory[3],
    undefined,
  );

  assert.ok(getMemory(store, 1));
  assert.ok(getMemory(store, 2));
});

test('creating a new map resets previous exploration', () => {
  const store = createTestStore();

  store.commit('game/CREATE_CUSTOM_SCENE', createMap(5));

  addUnit(store, 0, 0, 1);

  assert.equal(
    getVisibility(store, 1, 0, 0),
    TileVisibility.Visible,
  );

  store.commit('game/CREATE_CUSTOM_SCENE', createMap(10));

  const memory = getMemory(store, 1);

  assert.equal(memory.tiles.length, 2500);

  assert.ok(
    memory.tiles.every(
      tile => tile === TileVisibility.Unknown,
    ),
  );
});

test('resetting the game clears explored territory', () => {
  const store = createTestStore();

  store.commit('game/CREATE_CUSTOM_SCENE', createMap(5));

  addUnit(store, 0, 0, 1);

  store.commit('game/RESET_GAME');

  const memory = getMemory(store, 1);

  assert.ok(
    memory.tiles.every(
      tile => tile === TileVisibility.Unknown,
    ),
  );

  assert.deepEqual(memory.buildings, {});
});

test('frame processing reveals newly added units', () => {
  const store = createTestStore();

  store.commit('game/CREATE_CUSTOM_SCENE', createMap(5));

  const unit = createUnit(-8, 0);

  unit.factionId = 1;

  store.commit('game/ENQUEUE_EVENT', {
    type: 'ENTITY_ADDED',
    entity: unit,
  });

  assert.equal(
    getVisibility(store, 1, -8, 0),
    TileVisibility.Unknown,
  );

  store.commit('game/PROCESS_FRAME', {
    deltaSeconds: 0,
    autoCombat: false,
  });

  assert.ok(
    store.state.game.entities.some(
      entity => entity.id === unit.id,
    ),
  );

  assert.equal(
    getVisibility(store, 1, -8, 0),
    TileVisibility.Visible,
  );
});

test('separate Vuex stores preserve independent map memory', () => {
  const first = createTestStore();
  const second = createTestStore();

  first.commit('game/CREATE_CUSTOM_SCENE', createMap(5));
  second.commit('game/CREATE_CUSTOM_SCENE', createMap(5));

  addUnit(first, -8, 0, 1);

  assert.equal(
    getVisibility(first, 1, -8, 0),
    TileVisibility.Visible,
  );

  assert.equal(
    getVisibility(second, 1, -8, 0),
    TileVisibility.Unknown,
  );

  assert.notEqual(
    getMemory(first, 1).tiles,
    getMemory(second, 1).tiles,
  );
});

test('unchanged frames reuse faction map memory', () => {
  const store = createTestStore();

  store.commit('game/CREATE_CUSTOM_SCENE', createMap(5));

  addUnit(store, -8, 0, 1);

  const previous = store.state.game.factionMapMemory;

  store.commit('game/PROCESS_FRAME', {
    deltaSeconds: 0,
    autoCombat: false,
  });

  assert.equal(
    store.state.game.factionMapMemory,
    previous,
  );
});

test('unit movement invalidates visibility cache', () => {
  const store = createTestStore();

  store.commit('game/CREATE_CUSTOM_SCENE', createMap(5));

  const unit = addUnit(store, -8, 0, 1);
  const previous = store.state.game.factionMapMemory;

  store.commit('game/EDITOR_ENTITY', {
    ...unit,
    x: 8,
    y: 0,
  });

  assert.notEqual(
    store.state.game.factionMapMemory,
    previous,
  );

  assert.equal(
    getVisibility(store, 1, 8, 0),
    TileVisibility.Visible,
  );
});

test('unit removal invalidates visibility cache', () => {
  const store = createTestStore();

  store.commit('game/CREATE_CUSTOM_SCENE', createMap(5));

  const unit = addUnit(store, -8, 0, 1);
  const previous = store.state.game.factionMapMemory;

  store.commit('game/EDITOR_REMOVE', unit.id);

  assert.notEqual(
    store.state.game.factionMapMemory,
    previous,
  );

  assert.equal(
    getVisibility(store, 1, -8, 0),
    TileVisibility.Explored,
  );
});

test('allied factions share current visibility', () => {
  const store = createTestStore();

  store.commit('game/CREATE_CUSTOM_SCENE', createMap(5));

  addUnit(store, -8, 0, 1);
  addUnit(store, 8, 0, 2);

  store.commit('game/SET_FACTION_RELATION', {
    first: 1,
    second: 2,
    relation: 'allied',
  });

  assert.equal(
    getVisibility(store, 1, 8, 0),
    TileVisibility.Visible,
  );

  assert.equal(
    getVisibility(store, 2, -8, 0),
    TileVisibility.Visible,
  );
});

test('breaking alliance preserves explored territory', () => {
  const store = createTestStore();

  store.commit('game/CREATE_CUSTOM_SCENE', createMap(5));

  addUnit(store, -8, 0, 1);
  addUnit(store, 8, 0, 2);

  store.commit('game/SET_FACTION_RELATION', {
    first: 1,
    second: 2,
    relation: 'allied',
  });

  store.commit('game/SET_FACTION_RELATION', {
    first: 1,
    second: 2,
    relation: 'rival',
  });

  assert.equal(
    getVisibility(store, 1, 8, 0),
    TileVisibility.Explored,
  );

  assert.equal(
    getVisibility(store, 2, -8, 0),
    TileVisibility.Explored,
  );
});

test('shared visibility is not transitive', () => {
  const store = createTestStore();

  store.commit('game/CREATE_CUSTOM_SCENE', createMap(5));

  store.commit('game/ADD_FACTION', {
    faction: {
      id: 3,
      name: 'Third',
      color: '#ffffff',
      isEnemy: true,
    },
    base: [],
  });

  addUnit(store, -10, 0, 1);
  addUnit(store, 0, 0, 2);
  addUnit(store, 10, 0, 3);

  store.commit('game/SET_FACTION_RELATION', {
    first: 1,
    second: 2,
    relation: 'allied',
  });

  store.commit('game/SET_FACTION_RELATION', {
    first: 2,
    second: 3,
    relation: 'allied',
  });

  assert.equal(
    getVisibility(store, 1, 10, 0),
    TileVisibility.Unknown,
  );

  assert.equal(
    getVisibility(store, 2, 10, 0),
    TileVisibility.Visible,
  );
});

test('diplomacy changes invalidate visibility cache', () => {
  const store = createTestStore();

  store.commit('game/CREATE_CUSTOM_SCENE', createMap(5));

  addUnit(store, -8, 0, 1);
  addUnit(store, 8, 0, 2);

  const previous = store.state.game.factionMapMemory;

  store.commit('game/SET_FACTION_RELATION', {
    first: 1,
    second: 2,
    relation: 'allied',
  });

  assert.notEqual(
    store.state.game.factionMapMemory,
    previous,
  );

  assert.equal(
    getVisibility(store, 1, 8, 0),
    TileVisibility.Visible,
  );
});