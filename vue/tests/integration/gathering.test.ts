import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from 'vuex';

import gameModule, {
  type GameEventPayload,
  type GameState,
} from '../../src/store/game';

import {
  createBuilding,
  createUnit,
  createWorker,
  isWorker,
  type Entity,
} from '../../src/game/entities/entities';

import {
  createResourceSource,
  type ResourceSource,
} from '../../src/game/resources/resources';

function setup(
  entities: Entity[],
  resources: ResourceSource[] = [],
) {
  const store = createStore({
    modules: { game: gameModule },
  });

  store.commit('game/CONFIGURE_RANDOM', () => 1);
  const gameState = (store.state as { game: GameState }).game;
  for (const stock of Object.values(gameState.nationResourceStocks)) {
    if (stock) {
      Object.assign(stock, { wood: 0, stone: 0, ore: 0, gold: 0 });
    }
  }

  const state = () =>
    (store.state as { game: GameState }).game;

  const event = (payload: GameEventPayload) =>
    store.commit('game/ENQUEUE_EVENT', payload);

  entities.forEach((entity) => {
    event({
      type: 'ENTITY_ADDED',
      entity,
    });
  });

  resources.forEach((resource) => {
    event({
      type: 'RESOURCE_ADDED',
      resource,
    });
  });

  const step = (frames = 1) => {
    for (let i = 0; i < frames; i++) {
      store.commit('game/PROCESS_FRAME', 0.05);
    }
  };

  const get = (id: string) =>
    state().entities.find((entity) => entity.id === id)!;

  const getWorker = (id: string) => {
    const entity = get(id);

    if (!entity || !isWorker(entity)) {
      throw new Error(`Worker ${id} not found`);
    }

    return entity;
  };

  const getResource = (id: string) =>
    state().resourceSources.find(
      (resource) => resource.id === id,
    );

  const until = (
    condition: () => boolean,
    maxFrames = 1200,
  ) => {
    for (let i = 0; i < maxFrames; i++) {
      if (condition()) {
        return;
      }

      step();
    }

    assert.ok(
      condition(),
      'Expected condition was not reached',
    );
  };

  step();

  return {
    state,
    event,
    step,
    get,
    getWorker,
    getResource,
    until,
    clear: () => store.commit('game/CLEAR_ENTITIES'),
  };
}

function makeWorker(
  x = -8,
  y = -8,
  factionId = 1,
) {
  const worker = createWorker(x, y);

  worker.factionId = factionId;

  return worker;
}

function makeWarehouse(
  x = -5,
  y = -8,
  factionId = 1,
) {
  const warehouse = createBuilding(x, y, {
    name: 'Склад',
    sizeTiles: 2,
    color: '#a16207',
    maxHp: 800,
  });

  warehouse.typeId = 'warehouse';
  warehouse.factionId = factionId;

  return warehouse;
}

test('worker recruitment works through the game event queue', () => {
  const house = createBuilding(-6, -6);

  house.factionId = 1;

  const b = setup([house]);
  Object.assign(b.state().nationResourceStocks[1]!, { wood: 10, gold: 10 });

  b.event({
    type: 'SPAWN_REQUESTED',
    buildingId: house.id,
    role: 'worker',
  });

  b.step();

  const workers = b.state().entities.filter(isWorker);

  assert.equal(workers.length, 1);
  assert.equal(workers[0]!.factionId, 1);
  assert.equal(workers[0]!.producerId, house.id);
  assert.equal(workers[0]!.worker.cargo.amount, 0);
});

test('resource sources are added through game events', () => {
  const source = createResourceSource(
    'wood_1', 'wood', -9, -8, 100,
  );

  const b = setup([], [source]);

  assert.equal(b.state().resourceSources.length, 1);
  assert.equal(b.getResource(source.id)?.amount, 100);
});

test('resource source can be removed through game events', () => {
  const source = createResourceSource(
    'wood_1', 'wood', -9, -8, 100,
  );

  const b = setup([], [source]);

  b.event({
    type: 'RESOURCE_REMOVED',
    resourceId: source.id,
  });

  b.step();

  assert.equal(b.getResource(source.id), undefined);
});

test('combat units cannot gather resources', () => {
  const unit = createUnit(-8, -8);

  const source = createResourceSource(
    'wood_1', 'wood', -9, -8, 100,
  );

  const b = setup([unit], [source]);

  b.event({
    type: 'GATHER_REQUESTED',
    entityId: unit.id,
    resourceId: source.id,
  });

  b.step(100);

  assert.equal(b.getResource(source.id)?.amount, 100);
  assert.equal(isWorker(b.get(unit.id)), false);
});

test('worker automatically approaches a resource source', () => {
  const worker = makeWorker(-8, -8);

  const source = createResourceSource(
    'wood_1', 'wood', -11, -8, 100,
  );

  const b = setup([worker], [source]);

  b.event({
    type: 'GATHER_REQUESTED',
    entityId: worker.id,
    resourceId: source.id,
  });

  b.until(() =>
    b.getWorker(worker.id).worker.state === 'gathering',
  );

  const current = b.getWorker(worker.id);

  assert.ok(
    Math.hypot(
      current.x - source.x,
      current.y - source.y,
    ) <= 1.5,
  );
});

test('worker gathers exactly one resource per game second', () => {
  const worker = makeWorker();

  const source = createResourceSource(
    'wood_1', 'wood', -9, -8, 100,
  );

  const b = setup([worker], [source]);

  b.event({
    type: 'GATHER_REQUESTED',
    entityId: worker.id,
    resourceId: source.id,
  });

  b.until(() =>
    b.getWorker(worker.id).worker.state === 'gathering',
  );

  b.step(19);

  assert.equal(b.getResource(source.id)?.amount, 100);
  assert.equal(b.getWorker(worker.id).worker.cargo.amount, 0);

  b.step();

  assert.equal(b.getResource(source.id)?.amount, 99);
  assert.equal(b.getWorker(worker.id).worker.cargo.amount, 1);

  b.step(40);

  assert.equal(b.getResource(source.id)?.amount, 97);
  assert.equal(b.getWorker(worker.id).worker.cargo.amount, 3);
});

test('worker cargo never exceeds ten resources', () => {
  const worker = makeWorker();

  const source = createResourceSource(
    'wood_1', 'wood', -9, -8, 100,
  );

  const b = setup([worker], [source]);

  b.event({
    type: 'GATHER_REQUESTED',
    entityId: worker.id,
    resourceId: source.id,
  });

  for (let frame = 0; frame < 500; frame++) {
    b.step();

    assert.ok(
      b.getWorker(worker.id).worker.cargo.amount <= 10,
    );
  }

  assert.equal(b.getWorker(worker.id).worker.cargo.amount, 10);
  assert.equal(b.getResource(source.id)?.amount, 90);
});

test('gathered resources are not credited before delivery', () => {
  const worker = makeWorker();

  const source = createResourceSource(
    'stone_1', 'stone', -9, -8, 100,
  );

  const b = setup([worker], [source]);

  b.event({
    type: 'GATHER_REQUESTED',
    entityId: worker.id,
    resourceId: source.id,
  });

  b.step(100);

  assert.ok(
    b.getWorker(worker.id).worker.cargo.amount > 0,
  );

  assert.equal(
    b.state().nationResourceStocks[1]?.stone ?? 0,
    0,
  );
});

test('worker delivers full cargo and returns to gathering', () => {
  const worker = makeWorker();
  const warehouse = makeWarehouse();

  const source = createResourceSource(
    'wood_1', 'wood', -9, -8, 100,
  );

  const b = setup(
    [worker, warehouse],
    [source],
  );

  b.event({
    type: 'GATHER_REQUESTED',
    entityId: worker.id,
    resourceId: source.id,
  });

  b.until(() =>
    (b.state().nationResourceStocks[1]?.wood ?? 0) >= 10,
  );

  assert.equal(
    b.state().nationResourceStocks[1]?.wood,
    10,
  );

  assert.equal(
    b.getWorker(worker.id).worker.cargo.amount,
    0,
  );

  b.until(() =>
    b.getWorker(worker.id).worker.state === 'gathering',
  );

  b.step(20);

  assert.equal(
    b.getWorker(worker.id).worker.cargo.amount,
    1,
  );

  assert.equal(
    b.getResource(source.id)?.amount,
    89,
  );
});

test('depleted source disappears and partial cargo is delivered', () => {
  const worker = makeWorker();
  const warehouse = makeWarehouse();

  const source = createResourceSource(
    'gold_1', 'gold', -9, -8, 3,
  );

  const b = setup(
    [worker, warehouse],
    [source],
  );

  b.event({
    type: 'GATHER_REQUESTED',
    entityId: worker.id,
    resourceId: source.id,
  });

  b.until(() =>
    b.state().nationResourceStocks[1]?.gold === 3,
  );

  assert.equal(b.getResource(source.id), undefined);
  assert.equal(b.getWorker(worker.id).worker.cargo.amount, 0);

  b.step(200);

  assert.equal(
    b.state().nationResourceStocks[1]?.gold,
    3,
    'Resources must not be credited twice',
  );

  assert.equal(
    b.getWorker(worker.id).worker.state,
    'idle',
  );
});

test('new movement order cancels gathering and preserves cargo', () => {
  const worker = makeWorker();

  const source = createResourceSource(
    'wood_1', 'wood', -9, -8, 100,
  );

  const b = setup([worker], [source]);

  b.event({
    type: 'GATHER_REQUESTED',
    entityId: worker.id,
    resourceId: source.id,
  });

  b.until(() =>
    b.getWorker(worker.id).worker.cargo.amount === 3,
  );

  const amount = b.getResource(source.id)?.amount;

  b.event({
    type: 'MOVE_REQUESTED',
    entityId: worker.id,
    target: { x: -8, y: -6 },
  });

  b.step(100);

  assert.equal(
    b.getWorker(worker.id).worker.state,
    'idle',
  );

  assert.equal(
    b.getWorker(worker.id).worker.cargo.amount,
    3,
  );

  assert.equal(
    b.getResource(source.id)?.amount,
    amount,
  );
});

test('worker cannot deliver cargo to an enemy warehouse', () => {
  const worker = makeWorker(-8, -8, 1);
  const warehouse = makeWarehouse(-5, -8, 2);

  const source = createResourceSource(
    'ore_1', 'ore', -9, -8, 100,
  );

  const b = setup(
    [worker, warehouse],
    [source],
  );

  b.event({
    type: 'GATHER_REQUESTED',
    entityId: worker.id,
    resourceId: source.id,
  });

  b.step(500);

  assert.equal(
    b.getWorker(worker.id).worker.cargo.amount,
    10,
  );

  assert.equal(
    b.state().nationResourceStocks[1]?.ore ?? 0,
    0,
  );

  assert.equal(
    b.state().nationResourceStocks[2]?.ore ?? 0,
    0,
  );
});

test('warehouse destruction does not credit or erase worker cargo', () => {
  const worker = makeWorker();
  const warehouse = makeWarehouse();

  const source = createResourceSource(
    'wood_1', 'wood', -9, -8, 100,
  );

  const b = setup(
    [worker, warehouse],
    [source],
  );

  b.event({
    type: 'GATHER_REQUESTED',
    entityId: worker.id,
    resourceId: source.id,
  });

  b.until(() =>
    b.getWorker(worker.id).worker.cargo.amount === 10,
  );

  b.event({
    type: 'ENTITY_REMOVED',
    entityId: warehouse.id,
  });

  b.step(200);

  assert.equal(
    b.getWorker(worker.id).worker.cargo.amount,
    10,
  );

  assert.equal(
    b.state().nationResourceStocks[1]?.wood ?? 0,
    0,
  );
});

test('destroyed worker does not credit undelivered resources', () => {
  const worker = makeWorker();

  const source = createResourceSource(
    'wood_1', 'wood', -9, -8, 100,
  );

  const b = setup([worker], [source]);

  b.event({
    type: 'GATHER_REQUESTED',
    entityId: worker.id,
    resourceId: source.id,
  });

  b.until(() =>
    b.getWorker(worker.id).worker.cargo.amount === 3,
  );

  b.event({
    type: 'ENTITY_REMOVED',
    entityId: worker.id,
  });

  b.step(200);

  assert.equal(b.get(worker.id), undefined);

  assert.equal(
    b.state().nationResourceStocks[1]?.wood ?? 0,
    0,
  );

  assert.equal(
    b.getResource(source.id)?.amount,
    97,
  );
});

test('gathering does not progress without simulation frames', () => {
  const worker = makeWorker();

  const source = createResourceSource(
    'wood_1', 'wood', -9, -8, 100,
  );

  const b = setup([worker], [source]);

  b.event({
    type: 'GATHER_REQUESTED',
    entityId: worker.id,
    resourceId: source.id,
  });

  b.until(() =>
    b.getWorker(worker.id).worker.state === 'gathering',
  );

  b.step(20);

  const amount = b.getResource(source.id)?.amount;
  const cargo = b.getWorker(worker.id).worker.cargo.amount;

  b.step(0);

  assert.equal(b.getResource(source.id)?.amount, amount);
  assert.equal(b.getWorker(worker.id).worker.cargo.amount, cargo);
});

test('clearing game resets resource sources and nation stocks', () => {
  const worker = makeWorker();
  const warehouse = makeWarehouse();

  const source = createResourceSource(
    'gold_1', 'gold', -9, -8, 3,
  );

  const b = setup(
    [worker, warehouse],
    [source],
  );

  b.until(() =>
    b.getResource(source.id)?.amount === 3,
  );

  b.event({
    type: 'GATHER_REQUESTED',
    entityId: worker.id,
    resourceId: source.id,
  });

  b.until(() =>
    b.state().nationResourceStocks[1]?.gold === 3,
  );

  b.event({
    type: 'RESOURCE_ADDED',
    resource: createResourceSource(
      'stone_1', 'stone', -10, -8, 100,
    ),
  });

  b.step();

  assert.equal(b.state().resourceSources.length, 1);

  b.clear();

  assert.equal(b.state().entities.length, 0);
  assert.equal(b.state().resourceSources.length, 0);
  assert.deepEqual(b.state().nationResourceStocks, {});
});
