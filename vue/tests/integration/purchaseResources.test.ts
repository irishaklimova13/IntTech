import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from 'vuex';
import gameModule, { type GameEventPayload, type GameState } from '../../src/store/game';
import { BUILDING_TYPES } from '../../src/game/entities/buildings';
import { createBuilding } from '../../src/game/entities/entities';
import { BUILDING_COSTS, STARTING_RESOURCES, UNIT_COSTS } from '../../src/game/resources/costs';

const setup = () => {
  const store = createStore({ modules: { game: gameModule } });
  const state = (store.state as { game: GameState }).game;
  return { store, state };
};

test('charges successful purchases but not invalid placements', () => {
  const { store, state } = setup();
  const enqueue = (payload: GameEventPayload) => store.commit('game/ENQUEUE_EVENT', payload);
  const step = () => store.commit('game/PROCESS_FRAME', 0);
  const type = BUILDING_TYPES.find(item => item.id === 'house');
  assert.ok(type);
  const house = createBuilding(-10, -10, type);
  house.factionId = state.playerFactionId;

  enqueue({ type: 'ENTITY_ADDED', entity: house, purchase: true });
  step();
  const stock = state.nationResourceStocks[house.factionId];
  assert.ok(stock);
  const houseWoodCost = BUILDING_COSTS.house?.wood;
  const workerWoodCost = UNIT_COSTS.worker.wood;
  const workerGoldCost = UNIT_COSTS.worker.gold;
  assert.ok(houseWoodCost !== undefined);
  assert.ok(workerWoodCost !== undefined);
  assert.ok(workerGoldCost !== undefined);
  const woodAfterBuilding = STARTING_RESOURCES.wood - houseWoodCost;
  assert.equal(stock.wood, woodAfterBuilding);

  const overlap = createBuilding(-10, -10, type);
  overlap.factionId = house.factionId;
  enqueue({ type: 'ENTITY_ADDED', entity: overlap, purchase: true });
  step();
  assert.equal(stock.wood, woodAfterBuilding);
  assert.match(state.economyMessage, /Нельзя разместить/);

  enqueue({ type: 'SPAWN_REQUESTED', buildingId: house.id, role: 'worker' });
  step();
  assert.equal(stock.wood, woodAfterBuilding - workerWoodCost);
  assert.equal(stock.gold, STARTING_RESOURCES.gold - workerGoldCost);
});

test('queued purchases cannot spend the same resources twice', () => {
  const { store, state } = setup();
  const type = BUILDING_TYPES.find(item => item.id === 'fortress');
  assert.ok(type);

  for (const x of [-10, -5]) {
    const building = createBuilding(x, -10, type);
    building.factionId = state.playerFactionId;
    store.commit('game/ENQUEUE_EVENT', { type: 'ENTITY_ADDED', entity: building, purchase: true });
  }
  store.commit('game/PROCESS_FRAME', 0);

  assert.equal(state.entities.filter(entity => entity.kind === 'building').length, 1);
  assert.equal(state.nationResourceStocks[state.playerFactionId]?.stone, 0);
  assert.match(state.economyMessage, /Недостаточно ресурсов/);
});

test('building on water does not spend resources', () => {
  const { store, state } = setup();
  const type = BUILDING_TYPES.find(item => item.id === 'house');
  assert.ok(type);
  const house = createBuilding(0, 0, type);
  house.factionId = state.playerFactionId;
  const stock = state.nationResourceStocks[state.playerFactionId];
  assert.ok(stock);
  const stockBefore = { ...stock };

  store.commit('game/ENQUEUE_EVENT', { type: 'ENTITY_ADDED', entity: house, purchase: true });
  store.commit('game/PROCESS_FRAME', 0);

  assert.equal(state.entities.length, 0);
  assert.deepEqual(state.nationResourceStocks[state.playerFactionId], stockBefore);
  assert.match(state.economyMessage, /Нельзя разместить/);
});

test('a failed recruitment does not spend resources', () => {
  const { store, state } = setup();
  const type = BUILDING_TYPES.find(item => item.id === 'warehouse');
  assert.ok(type);
  const warehouse = createBuilding(-10, -10, type);
  warehouse.factionId = state.playerFactionId;
  store.commit('game/ENQUEUE_EVENT', { type: 'ENTITY_ADDED', entity: warehouse });
  store.commit('game/PROCESS_FRAME', 0);
  const stock = state.nationResourceStocks[warehouse.factionId];
  assert.ok(stock);
  const before = { ...stock };

  store.commit('game/ENQUEUE_EVENT', {
    type: 'SPAWN_REQUESTED',
    buildingId: warehouse.id,
    weapon: 'spear',
  });
  store.commit('game/PROCESS_FRAME', 0);

  assert.deepEqual(state.nationResourceStocks[warehouse.factionId], before);
  assert.equal(state.entities.filter(entity => entity.kind === 'unit').length, 0);
});

test('insufficient resources prevent recruitment and explain the shortage', () => {
  const { store, state } = setup();
  const type = BUILDING_TYPES.find(item => item.id === 'house');
  assert.ok(type);
  const house = createBuilding(-10, -10, type);
  house.factionId = state.playerFactionId;
  const stock = state.nationResourceStocks[house.factionId];
  assert.ok(stock);
  stock.gold = 0;

  store.commit('game/ENQUEUE_EVENT', { type: 'ENTITY_ADDED', entity: house });
  store.commit('game/ENQUEUE_EVENT', {
    type: 'SPAWN_REQUESTED',
    buildingId: house.id,
    role: 'worker',
  });
  store.commit('game/PROCESS_FRAME', 0);

  assert.equal(stock.gold, 0);
  assert.equal(state.entities.filter(entity => entity.kind === 'unit').length, 0);
  assert.match(state.economyMessage, /Золото/);
});
