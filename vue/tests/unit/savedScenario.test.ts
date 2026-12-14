
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from 'vuex';

import game, { type GameState } from '../../src/store/game';
import { createMap } from '../../src/game/map/mapModel';
import {
  createUnit,
  createWorker,
  createBuilding,
} from '../../src/game/entities/entities';
import { getBuildingType } from '../../src/game/entities/buildings';
import {
  getActiveMap,
  getTerrainAt,
  resetActiveMap,
} from '../../src/game/map/terrain';
import {
  createSavedScenario,
  serializeScenario,
  parseScenario,
} from '../../src/game/scenarios/savedScenario';

const createTestStore = (sections = 2) => {
  const store = createStore<{ game: GameState }>({
    strict: true,
    modules: { game },
  });

  store.commit('game/CREATE_CUSTOM_SCENE', createMap(sections));

  return store;
};

const createTestScene = (sections = 2) => {
  const store = createTestStore(sections);

  const unit = {
    ...createUnit(-3, -3),
    factionId: 1,
  };

  const building = {
    ...createBuilding(2, 2, getBuildingType('house')),
    factionId: 2,
  };

  store.commit('game/EDITOR_ENTITY', unit);
  store.commit('game/EDITOR_ENTITY', building);

  store.commit('game/PAINT_TERRAIN', {
    x: 0,
    y: 0,
    terrain: 'water',
  });

  return store;
};

afterEach(() => {
  resetActiveMap();
});

test('scenario preserves a 10x10 map', () => {
  const store = createTestScene(2);
  const text = serializeScenario(store.state.game);
  const scenario = parseScenario(text);

  assert.equal(scenario.map.size, 10);
  assert.equal(scenario.map.tiles.length, 100);

  store.commit('game/LOAD_SCENARIO', scenario);

  assert.equal(store.state.game.map.size, 10);
  assert.equal(getTerrainAt(0, 0), 'water');
});

test('scenario preserves a 50x50 map', () => {
  const store = createTestScene(10);
  const text = serializeScenario(store.state.game);
  const scenario = parseScenario(text);

  store.commit('game/CREATE_CUSTOM_SCENE', createMap(2));
  store.commit('game/LOAD_SCENARIO', scenario);

  assert.equal(store.state.game.map.size, 50);
  assert.equal(store.state.game.map.tiles.length, 2500);
  assert.equal(getActiveMap().size, 50);
});

test('scenario restores units and buildings', () => {
  const store = createTestScene();

  assert.equal(store.state.game.entities.length, 2);

  const scenario = parseScenario(
    serializeScenario(store.state.game),
  );

  store.commit('game/CREATE_CUSTOM_SCENE', createMap(2));
  store.commit('game/LOAD_SCENARIO', scenario);

  const entities = store.state.game.entities;

  assert.equal(entities.length, 2);
  assert.equal(entities[0]?.kind, 'unit');
  assert.equal(entities[0]?.factionId, 1);
  assert.equal(entities[1]?.kind, 'building');
  assert.equal(entities[1]?.factionId, 2);
});

test('scenario preserves all four resource types', () => {
  const store = createTestStore();

  const types = ['wood', 'stone', 'ore', 'gold'] as const;

  types.forEach((type, index) => {
    store.commit('game/EDITOR_RESOURCE', {
      id: `resource_${type}`,
      type,
      x: index,
      y: 0,
      amount: 100 + index,
    });
  });

  assert.equal(store.state.game.resourceSources.length, 4);

  const scenario = parseScenario(
    serializeScenario(store.state.game),
  );

  store.commit('game/CREATE_CUSTOM_SCENE', createMap(2));
  store.commit('game/LOAD_SCENARIO', scenario);

  const sources = store.state.game.resourceSources;

  assert.equal(sources.length, 4);
  assert.deepEqual(sources.map(source => source.type), types);
  assert.equal(sources[3]?.amount, 103);
});

test('scenario preserves stocks of both factions', () => {
  const store = createTestStore();

  store.commit('game/EDITOR_STOCK', {
    id: 1,
    type: 'gold',
    amount: 300,
  });

  store.commit('game/EDITOR_STOCK', {
    id: 2,
    type: 'wood',
    amount: 500,
  });

  const scenario = parseScenario(
    serializeScenario(store.state.game),
  );

  store.commit('game/CREATE_CUSTOM_SCENE', createMap(2));
  store.commit('game/LOAD_SCENARIO', scenario);

  const stocks = store.state.game.nationResourceStocks;

  assert.equal(stocks[1]?.gold, 300);
  assert.equal(stocks[2]?.wood, 500);
});

test('scenario preserves faction relations', () => {
  const store = createTestStore();

  store.commit('game/SET_FACTION_RELATION', {
    first: 1,
    second: 2,
    relation: 'allied',
  });

  const scenario = parseScenario(
    serializeScenario(store.state.game),
  );

  store.commit('game/CREATE_CUSTOM_SCENE', createMap(2));
  store.commit('game/LOAD_SCENARIO', scenario);

  assert.equal(
    store.state.game.factionRelations['1:2'],
    'allied',
  );

  assert.equal(
    store.state.game.factions.find(faction => faction.id === 2)?.isEnemy,
    false,
  );
});

test('saved scenario is independent of store state', () => {
  const store = createTestStore();
  const scenario = createSavedScenario(store.state.game);

  store.commit('game/PAINT_TERRAIN', {
    x: 0,
    y: 0,
    terrain: 'water',
  });

  const tile = scenario.map.tiles.find(
    item => item.x === 0 && item.y === 0,
  );

  assert.equal(tile?.terrain, 'land');
  assert.equal(getTerrainAt(0, 0), 'water');
});

test('scenario rejects an unsupported version', () => {
  const store = createTestStore();
  const scenario = createSavedScenario(store.state.game);

  scenario.version = 999;

  assert.throws(() => parseScenario(JSON.stringify(scenario)));
});

test('scenario rejects an invalid map size', () => {
  const store = createTestStore();
  const scenario = createSavedScenario(store.state.game);

  scenario.map.size = 999;

  assert.throws(() => parseScenario(JSON.stringify(scenario)));
});

test('scenario rejects entities outside the map', () => {
  const store = createTestScene();
  const scenario = createSavedScenario(store.state.game);

  const entity = scenario.entities[0];
  assert.ok(entity);
  entity.x = 1000;

  assert.throws(() => parseScenario(JSON.stringify(scenario)));
});

test('scenario rejects duplicate entity identifiers', () => {
  const store = createTestScene();
  const scenario = createSavedScenario(store.state.game);

  const [first, second] = scenario.entities;
  assert.ok(first);
  assert.ok(second);
  second.id = first.id;

  assert.throws(() => parseScenario(JSON.stringify(scenario)));
});

test('scenario rejects overlapping entities', () => {
  const store = createTestScene();
  const scenario = createSavedScenario(store.state.game);

  const [first, second] = scenario.entities;
  assert.ok(first);
  assert.ok(second);

  second.x = first.x;
  second.y = first.y;

  assert.throws(() => parseScenario(JSON.stringify(scenario)));
});

test('scenario rejects negative faction stocks', () => {
  const store = createTestStore();
  const scenario = createSavedScenario(store.state.game);

  const stock = scenario.nationResourceStocks[1];
  assert.ok(stock);
  stock.gold = -100;

  assert.throws(() => parseScenario(JSON.stringify(scenario)));
});

test('invalid scenario does not replace the active map', () => {
  const store = createTestScene(2);
  const scenario = createSavedScenario(store.state.game);

  const entity = scenario.entities[0];
  assert.ok(entity);
  entity.x = 1000;

  store.commit('game/CREATE_CUSTOM_SCENE', createMap(10));

  const previousMap = getActiveMap();

  assert.throws(() => parseScenario(JSON.stringify(scenario)));

  assert.equal(getActiveMap(), previousMap);
  assert.equal(store.state.game.map.size, 50);
});

test('new entities receive unique IDs after scenario loading', () => {
  const store = createTestScene();
  const scenario = createSavedScenario(store.state.game);

  const entity = scenario.entities[0];
  assert.ok(entity);
  entity.id = 'unit_100000';

  const loaded = parseScenario(JSON.stringify(scenario));

  store.commit('game/LOAD_SCENARIO', loaded);

  const unit = createUnit(0, 1);
  const id = Number(unit.id.split('_')[1]);

  assert.ok(id > 100000);

  assert.ok(
    store.state.game.entities.every(entity => entity.id !== unit.id),
  );
});

test('scenario restores a worker with initial characteristics', () => {
  const store = createTestStore();
  const worker = { ...createWorker(-2, -2), factionId: 1 };
  store.commit('game/EDITOR_ENTITY', worker);
  assert.equal(store.state.game.entities.length, 1);
  const scenario = parseScenario(serializeScenario(store.state.game));
  store.commit('game/CREATE_CUSTOM_SCENE', createMap(3));
  store.commit('game/LOAD_SCENARIO', scenario);
  const restored = store.state.game.entities.find(entity => entity.id === worker.id);
  assert.ok(restored && restored.kind === 'unit');
  assert.equal(restored.role, 'worker');
  assert.equal(restored.factionId, worker.factionId);
  assert.equal(restored.health, worker.health);
  assert.equal(restored.movementSpeed, worker.movementSpeed);
  assert.deepEqual(restored.worker, worker.worker);
});

test('scenario preserves three factions and mixed diplomatic relations', () => {
  const store = createTestScene();
  const state = store.state.game;
  const third = state.nextFactionId;
  store.commit('game/ADD_FACTION', {
    faction: { id: third, name: 'Third nation', color: '#22c55e', isEnemy: true },
    base: [],
  });
  store.commit('game/SET_FACTION_RELATION', {
    first: 1, second: third, relation: 'allied',
  });
  const before = createSavedScenario(state);
  assert.equal(before.factions.length, 3);
  assert.equal(before.factionRelations[`1:${third}`], 'allied');
  assert.equal(before.factionRelations[`2:${third}`], 'rival');
  const loaded = parseScenario(serializeScenario(state));
  store.commit('game/CREATE_CUSTOM_SCENE', createMap(3));
  store.commit('game/LOAD_SCENARIO', loaded);
  assert.deepEqual(state.factions, before.factions);
  assert.deepEqual(state.factionRelations, before.factionRelations);
  assert.deepEqual(state.nationResourceStocks, before.nationResourceStocks);
});

test('scenario rejects malformed unit pose', () => {
  const store = createTestScene();
  const scenario = createSavedScenario(store.state.game);
  const unit = scenario.entities.find(entity => entity.kind === 'unit');
  assert.ok(unit && unit.kind === 'unit');
  unit.pose = { moving: false, phase: 0, facingX: 1, facingY: 0, direction: 99 };
  assert.throws(() => parseScenario(JSON.stringify(scenario)));
});

test('scenario rejects invalid worker cargo', () => {
  const store = createTestStore();
  store.commit('game/EDITOR_ENTITY', { ...createWorker(-2, -2), factionId: 1 });
  const scenario = createSavedScenario(store.state.game);
  const unit = scenario.entities[0];
  assert.ok(unit && unit.kind === 'unit' && unit.worker);
  unit.worker.cargo.amount = -1;
  assert.throws(() => parseScenario(JSON.stringify(scenario)));
});

test('scenario preserves explored territory', () => {
  const store = createTestScene();
  const state = store.state.game;
  const unit = state.entities.find(entity => entity.kind === 'unit');

  assert.ok(unit);
  store.commit('game/EDITOR_REMOVE', unit.id);

  const memory = state.factionMapMemory[1];
  assert.ok(memory);
  assert.ok(memory.tiles.includes(1));

  const before = Array.from(memory.tiles);
  const scenario = parseScenario(serializeScenario(state));

  store.commit('game/CREATE_CUSTOM_SCENE', createMap(3));
  store.commit('game/LOAD_SCENARIO', scenario);

  const restored = state.factionMapMemory[1];
  assert.ok(restored);
  assert.deepEqual(Array.from(restored.tiles), before);
});

test('scenario preserves remembered buildings', () => {
  const store = createTestStore();
  const state = store.state.game;

  const unit = { ...createUnit(0, 0), factionId: 1 };
  const building = {
    ...createBuilding(2, 2, getBuildingType('house')),
    factionId: 2,
  };

  store.commit('game/EDITOR_ENTITY', unit);
  store.commit('game/EDITOR_ENTITY', building);
  store.commit('game/EDITOR_REMOVE', unit.id);
  store.commit('game/EDITOR_REMOVE', building.id);

  const remembered = state.factionMapMemory[1]?.buildings[building.id];
  assert.ok(remembered);

  const scenario = parseScenario(serializeScenario(state));

  store.commit('game/CREATE_CUSTOM_SCENE', createMap(3));
  store.commit('game/LOAD_SCENARIO', scenario);

  assert.deepEqual(
    state.factionMapMemory[1]?.buildings[building.id],
    remembered,
  );
});

test('scenario rejects invalid map memory', () => {
  const store = createTestScene();
  const scenario = createSavedScenario(store.state.game);

  const memory = scenario.factionMapMemory?.[1];
  assert.ok(memory);

  memory.tiles[0] = 99;

  assert.throws(() => parseScenario(JSON.stringify(scenario)));
});

test('scenario supports old files without map memory', () => {
  const store = createTestScene();
  const scenario = createSavedScenario(store.state.game);

  delete scenario.factionMapMemory;

  const loaded = parseScenario(JSON.stringify(scenario));

  store.commit('game/CREATE_CUSTOM_SCENE', createMap(3));
  store.commit('game/LOAD_SCENARIO', loaded);

  const memory = store.state.game.factionMapMemory[1];

  assert.ok(memory);
  assert.equal(memory.tiles.length, 100);
  assert.ok(memory.tiles.includes(2));
});

const createTransportScenario = (count = 2, allied = false) => {
  const store = createTestStore();

  store.commit('game/PAINT_TERRAIN', {
    x: 0,
    y: 0,
    terrain: 'water',
  });

  if (allied) {
    store.commit('game/SET_FACTION_RELATION', {
      first: 1,
      second: 2,
      relation: 'allied',
    });
  }

  const scenario = createSavedScenario(store.state.game);

  const boat = {
    ...createUnit(0, 0),
    factionId: 1,
    movementType: 'water' as const,
    weapon: 'harpoon' as const,
  };

  const passengers = Array.from({ length: count }, () => ({
    ...createUnit(0, 0),
    factionId: allied ? 2 : 1,
    transportId: boat.id,
  }));

  scenario.entities.push(boat, ...passengers);

  return { store, scenario, boat, passengers };
};

test('scenario restores a boat with passengers', () => {
  const { store, scenario, boat } = createTransportScenario();

  const loaded = parseScenario(JSON.stringify(scenario));
  store.commit('game/LOAD_SCENARIO', loaded);

  const passengers = store.state.game.entities.filter(
    entity => entity.kind === 'unit' && entity.transportId === boat.id,
  );

  assert.equal(passengers.length, 2);

  const savedAgain = parseScenario(
    serializeScenario(store.state.game),
  );

  assert.equal(savedAgain.entities.length, 3);
});

test('scenario supports passengers from allied factions', () => {
  const { scenario, boat } = createTransportScenario(2, true);

  const loaded = parseScenario(JSON.stringify(scenario));

  const passengers = loaded.entities.filter(
    entity => entity.kind === 'unit' && entity.transportId === boat.id,
  );

  assert.equal(passengers.length, 2);
  assert.ok(passengers.every(entity => entity.factionId === 2));
});

test('scenario rejects transport capacity overflow', () => {
  const { scenario } = createTransportScenario(5);

  assert.throws(
    () => parseScenario(JSON.stringify(scenario)),
    /Некорректное размещение пассажира/,
  );
});

test('scenario rejects a missing passenger transport', () => {
  const { scenario, boat } = createTransportScenario();

  scenario.entities = scenario.entities.filter(
    entity => entity.id !== boat.id,
  );

  assert.throws(
    () => parseScenario(JSON.stringify(scenario)),
    /Некорректное размещение пассажира/,
  );
});