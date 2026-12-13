import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from 'vuex';
import { STARTING_RESOURCES } from '../../src/game/resources/costs';
import { useRtsGame } from '../../src/composables/useRtsGame';
import { BUILDING_TYPES } from '../../src/game/entities/buildings';
import { createBuilding, createWorker, isWorker } from '../../src/game/entities/entities';
import type { FactionId } from '../../src/game/nations/types';
import {
  createResourceSource,
  createResourceStock,
} from '../../src/game/resources/resources';
import gameModule, { type GameEventPayload, type GameState } from '../../src/store/game';

const setup = () => {
  const store = createStore({ strict: true, modules: { game: gameModule } });
  const game = useRtsGame(() => 1, store);
  const state = () => (store.state as { game: GameState }).game;
  const zeroStock = (id: FactionId) => {
    const stocks = { ...state().nationResourceStocks, [id]: createResourceStock() };
    store.replaceState({ game: { ...state(), nationResourceStocks: stocks } });
  };
  state().factions.forEach(({ id }) => zeroStock(id));
  const enqueue = (event: GameEventPayload) => store.commit('game/ENQUEUE_EVENT', event);
  const step = (frames = 1) => {
    for (let frame = 0; frame < frames; frame++) {
      store.commit('game/PROCESS_FRAME', 0.05);
    }
  };
  const addFaction = () => {
    const id = game.addFaction();
    assert.ok(id !== undefined);
    zeroStock(id);
    return id;
  };
  return { store, game, state, enqueue, step, addFaction };
};

const warehouseType = BUILDING_TYPES.find(({ id }) => id === 'warehouse')!;

test('alliances neither allow foreign unloading nor merge resource stocks', () => {
  const { store, state, enqueue, step } = setup();
  const [player, opponent] = state().factions.map(({ id }) => id);
  assert.ok(player !== undefined && opponent !== undefined);
  store.commit('game/SET_FACTION_RELATION', {
    first: player,
    second: opponent,
    relation: 'allied',
  });

  const worker = createWorker(-8, -8);
  worker.factionId = player;
  const foreignWarehouse = createBuilding(-5, -8, warehouseType);
  foreignWarehouse.factionId = opponent;
  const source = createResourceSource('alliance_wood', 'wood', -9, -8, 40);
  enqueue({ type: 'ENTITY_ADDED', entity: worker });
  enqueue({ type: 'ENTITY_ADDED', entity: foreignWarehouse });
  enqueue({ type: 'RESOURCE_ADDED', resource: source });
  const order = { type: 'GATHER_REQUESTED', entityId: worker.id, resourceId: source.id } as const;
  enqueue(order);

  step(500);
  const loaded = state().entities.find((entity) => entity.id === worker.id);
  assert.ok(loaded && isWorker(loaded));
  assert.equal(loaded.worker.cargo.amount, 10);
  assert.equal(state().nationResourceStocks[player]?.wood, 0);
  assert.equal(state().nationResourceStocks[opponent]?.wood, 0);

  const ownWarehouse = createBuilding(-12, -8, warehouseType);
  ownWarehouse.factionId = player;
  enqueue({ type: 'ENTITY_ADDED', entity: ownWarehouse });
  enqueue(order);
  step(300);
  assert.ok((state().nationResourceStocks[player]?.wood ?? 0) >= 10);
  assert.equal(state().nationResourceStocks[opponent]?.wood, 0);
});

const queueDelivery = (
  enqueue: ReturnType<typeof setup>['enqueue'],
  factionId: FactionId,
  x: number,
  y: number,
  amount: number,
) => {
  const worker = createWorker(x, y);
  const warehouse = createBuilding(x + 3, y, warehouseType);
  worker.factionId = warehouse.factionId = factionId;
  worker.groupId = warehouse.groupId = 'player';
  const source = createResourceSource(`wood_${factionId}`, 'wood', x - 1, y, amount);
  enqueue({ type: 'ENTITY_ADDED', entity: worker });
  enqueue({ type: 'ENTITY_ADDED', entity: warehouse });
  enqueue({ type: 'RESOURCE_ADDED', resource: source });
  enqueue({ type: 'GATHER_REQUESTED', entityId: worker.id, resourceId: source.id });
  return { worker, warehouse, source };
};

test('four registered factions keep separate stocks across frame processing', () => {
  const { store, game, state, enqueue, step, addFaction } = setup();
  // Keep all four factions allied so base guards do not interfere with delivery.
  game.updateFaction(addFaction(), { isEnemy: false });
  game.updateFaction(addFaction(), { isEnemy: false });
  const ids = state().factions.map(({ id }) => id);
  assert.equal(ids.length, 4);
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      store.commit('game/SET_FACTION_RELATION', {
        first: ids[i]!,
        second: ids[j]!,
        relation: 'allied',
      });
    }
  }
  for (const id of ids) {
    assert.deepEqual(state().nationResourceStocks[id], createResourceStock());
  }

  const camps = [[-9, -9], [4, -9], [-9, 8], [4, 8]] as const;
  camps.forEach(([x, y], index) => queueDelivery(enqueue, ids[index]!, x, y, index + 1));
  step(500);
  assert.deepEqual(ids.map((id) => state().nationResourceStocks[id]?.wood), [1, 2, 3, 4]);
  assert.equal(state().resourceSources.length, 0);
});

test('reserved base placement preserves the order of queued resource events', () => {
  const { state, enqueue, step, addFaction } = setup();
  const original = createResourceSource('wood_1', 'wood', -10, -9, 20);
  enqueue({ type: 'RESOURCE_ADDED', resource: original });
  addFaction();
  enqueue({ type: 'RESOURCE_REMOVED', resourceId: original.id });
  queueDelivery(enqueue, state().playerFactionId, -9, -9, 2);

  step(300);
  assert.equal(state().nationResourceStocks[state().playerFactionId]?.wood, 2);
  assert.equal(state().resourceSources.length, 0);
});

test('a player warehouse and its recruit use the configured player faction ID', () => {
  const { store, game, state, step, addFaction } = setup();
  const playerFactionId = addFaction();
  step();
  store.replaceState({
    game: {
      ...state(),
      playerFactionId,
      nationResourceStocks: {
        ...state().nationResourceStocks,
        [playerFactionId]: { ...STARTING_RESOURCES },
      },
    },
  });

  const warehouse = game.placeBuilding(warehouseType, -9, -9);
  assert.ok(warehouse);
  assert.equal(warehouse.factionId, playerFactionId);
  step();
  store.commit('game/SET_SELECTION', [warehouse.id]);
  game.spawnWorker();
  step();

  const worker = state().entities.find(isWorker);
  assert.ok(worker);
  assert.equal(worker.producerId, warehouse.id);
  assert.equal(worker.factionId, playerFactionId);
});

test('removing a faction clears its stock and pending recruitment and gathering', () => {
  const { game, state, enqueue, step, addFaction } = setup();
  const id = addFaction();
  const delivered = queueDelivery(enqueue, id, -9, -9, 3);
  step(300);
  assert.equal(state().nationResourceStocks[id]?.wood, 3);

  const pending = queueDelivery(enqueue, id, -9, 8, 8);
  enqueue({ type: 'SPAWN_REQUESTED', buildingId: delivered.warehouse.id, role: 'worker' });
  enqueue({
    type: 'GATHER_REQUESTED',
    entityId: delivered.worker.id,
    resourceId: pending.source.id,
  });
  game.gameStatus.value = 'paused';
  game.removeFaction(id);
  assert.equal(state().nationResourceStocks[id], undefined);
  assert.ok(state().events.every((event) =>
    event.type === 'ENTITY_REMOVED' || event.type === 'RESOURCE_ADDED',
  ));

  step(300);
  assert.ok(state().entities.every((entity) => entity.factionId !== id));
  assert.equal(state().nationResourceStocks[id], undefined);
  assert.equal(state().resourceSources.find(({ id }) => id === pending.source.id)?.amount, 8);
});

test('a worker with a removed faction ID cannot recreate that stock at unloading', () => {
  const { store, state, enqueue, step, addFaction } = setup();
  const id = addFaction();
  store.commit('game/REMOVE_FACTION', id);
  const worker = createWorker(-8, -8);
  assert.ok(isWorker(worker));
  const warehouse = createBuilding(-6, -8, warehouseType);
  worker.factionId = warehouse.factionId = id;
  worker.worker.state = 'unloading';
  worker.worker.warehouseId = warehouse.id;
  worker.worker.cargo = { resourceType: 'wood', amount: 10 };
  enqueue({ type: 'ENTITY_ADDED', entity: worker });
  enqueue({ type: 'ENTITY_ADDED', entity: warehouse });

  step(30);
  assert.equal(state().nationResourceStocks[id], undefined);
  const placed = state().entities.find((entity) => entity.id === worker.id);
  assert.ok(placed && isWorker(placed));
  assert.equal(placed.worker.cargo.amount, 10);
});

test('scenario restart preserves factions and stocks, full reset restores defaults', async () => {
  const { store, game, state, enqueue, step, addFaction } = setup();
  const initialFactions = state().factions.map((faction) => ({ ...faction }));
  const initialStocks = Object.fromEntries(
    initialFactions.map(({ id }) => [id, { ...STARTING_RESOURCES }]),
  );
  const nextId = state().nextFactionId;
  const id = addFaction();
  game.updateFaction(id, { name: 'Third nation' });
  queueDelivery(enqueue, id, -9, -9, 3);
  step(300);
  assert.equal(state().nationResourceStocks[id]?.wood, 3);
  const source = createResourceSource('unused', 'gold', -11, 8, 20);
  enqueue({ type: 'RESOURCE_ADDED', resource: source });
  step();

  game.gameStatus.value = 'won';
  game.startScenario();
  step();
  assert.equal(state().factions.find((faction) => faction.id === id)?.name, 'Third nation');
  assert.equal(state().nationResourceStocks[id]?.wood, 3);
  assert.ok(state().entities.some((entity) => entity.factionId === id));
  assert.ok(state().resourceSources.some((item) => item.id === source.id));

  await store.dispatch('game/clear');
  assert.deepEqual(state().factions, initialFactions);
  assert.deepEqual(state().nationResourceStocks, initialStocks);
  assert.equal(state().playerFactionId, initialFactions[0]?.id);
  assert.equal(state().nextFactionId, nextId);
  assert.deepEqual(state().entities, []);
  assert.deepEqual(state().resourceSources, []);
  assert.deepEqual(state().events, []);
});
