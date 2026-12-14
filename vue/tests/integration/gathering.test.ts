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

function setup(entities: Entity[], resources: ResourceSource[] = []) {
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

  const state = () => {
    return (store.state as { game: GameState }).game;
  };

  const event = (payload: GameEventPayload) => {
    return store.commit('game/ENQUEUE_EVENT', payload);
  };

  const gather = (entityId: string, resourceId: string) => {
    return event({
      type: 'GATHER_REQUESTED',
      entityId,
      resourceId,
    });
  };

  entities.forEach((entity) => {
    event({ type: 'ENTITY_ADDED', entity });
  });

  resources.forEach((resource) => {
    event({ type: 'RESOURCE_ADDED', resource });
  });

  const step = (frames = 1) => {
    for (let i = 0; i < frames; i++) {
      store.commit('game/PROCESS_FRAME', 0.05);
    }
  };

  const get = (id: string) => {
    return state().entities.find((entity) => entity.id === id)!;
  };

  const getWorker = (id: string) => {
    const entity = get(id);

    if (!entity || !isWorker(entity)) {
      throw new Error(`Worker ${id} not found`);
    }

    return entity;
  };

  const getResource = (id: string) => {
    return state().resourceSources.find((resource) => resource.id === id);
  };

  const until = (condition: () => boolean, maxFrames = 1200) => {
    for (let i = 0; i < maxFrames; i++) {
      if (condition()) {
        return;
      }

      step();
    }

    assert.ok(condition(), 'Expected condition was not reached');
  };

  step();

  return {
    state,
    event,
    gather,
    step,
    get,
    getWorker,
    getResource,
    until,
    clear: () => {
      return store.commit('game/CLEAR_ENTITIES');
    },
  };
}

function makeWorker(x = -8, y = -8, factionId = 1) {
  const worker = createWorker(x, y);
  worker.factionId = factionId;

  return worker;
}

function makeWarehouse(x = -5, y = -8, factionId = 1) {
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

  const game = setup([house]);
  Object.assign(game.state().nationResourceStocks[1]!, {
    wood: 10,
    gold: 10,
  });

  game.event({
    type: 'SPAWN_REQUESTED',
    buildingId: house.id,
    role: 'worker',
  });

  game.step();

  const workers = game.state().entities.filter(isWorker);

  assert.equal(workers.length, 1);
  assert.equal(workers[0]!.factionId, 1);
  assert.equal(workers[0]!.producerId, house.id);
  assert.equal(workers[0]!.worker.cargo.amount, 0);
});

test('resource sources are added through game events', () => {
  const source = createResourceSource('wood_1', 'wood', -9, -8, 100);
  const game = setup([], [source]);

  assert.equal(game.state().resourceSources.length, 1);
  assert.equal(game.getResource(source.id)?.amount, 100);
});

test('resource source can be removed through game events', () => {
  const source = createResourceSource('wood_1', 'wood', -9, -8, 100);
  const game = setup([], [source]);

  game.event({
    type: 'RESOURCE_REMOVED',
    resourceId: source.id,
  });

  game.step();

  assert.equal(game.getResource(source.id), undefined);
});

test('combat units cannot gather resources', () => {
  const unit = createUnit(-8, -8);
  const source = createResourceSource('wood_1', 'wood', -9, -8, 100);
  const game = setup([unit], [source]);

  game.gather(unit.id, source.id);
  game.step(100);

  assert.equal(game.getResource(source.id)?.amount, 100);
  assert.equal(isWorker(game.get(unit.id)), false);
});

test('worker automatically approaches a resource source', () => {
  const worker = makeWorker(-8, -8);
  const source = createResourceSource('wood_1', 'wood', -11, -8, 100);
  const game = setup([worker], [source]);

  game.gather(worker.id, source.id);

  game.until(() => {
    return game.getWorker(worker.id).worker.state === 'gathering';
  });

  const current = game.getWorker(worker.id);

  assert.ok(
    Math.hypot(current.x - source.x, current.y - source.y) <= 1.5,
  );
});

test('worker gathers exactly one resource per game second', () => {
  const worker = makeWorker();
  const source = createResourceSource('wood_1', 'wood', -9, -8, 100);
  const game = setup([worker], [source]);

  game.gather(worker.id, source.id);

  game.until(() => {
    return game.getWorker(worker.id).worker.state === 'gathering';
  });

  game.step(19);

  assert.equal(game.getResource(source.id)?.amount, 100);
  assert.equal(game.getWorker(worker.id).worker.cargo.amount, 0);

  game.step();

  assert.equal(game.getResource(source.id)?.amount, 99);
  assert.equal(game.getWorker(worker.id).worker.cargo.amount, 1);

  game.step(40);

  assert.equal(game.getResource(source.id)?.amount, 97);
  assert.equal(game.getWorker(worker.id).worker.cargo.amount, 3);
});

test('worker cargo never exceeds ten resources', () => {
  const worker = makeWorker();
  const source = createResourceSource('wood_1', 'wood', -9, -8, 100);
  const game = setup([worker], [source]);

  game.gather(worker.id, source.id);

  for (let frame = 0; frame < 500; frame++) {
    game.step();

    assert.ok(game.getWorker(worker.id).worker.cargo.amount <= 10);
  }

  assert.equal(game.getWorker(worker.id).worker.cargo.amount, 10);
  assert.equal(game.getResource(source.id)?.amount, 90);
});

test('gathered resources are not credited before delivery', () => {
  const worker = makeWorker();
  const source = createResourceSource('stone_1', 'stone', -9, -8, 100);
  const game = setup([worker], [source]);

  game.gather(worker.id, source.id);
  game.step(100);

  assert.ok(game.getWorker(worker.id).worker.cargo.amount > 0);
  assert.equal(game.state().nationResourceStocks[1]?.stone ?? 0, 0);
});

test('worker delivers full cargo and returns to gathering', () => {
  const worker = makeWorker();
  const warehouse = makeWarehouse();
  const source = createResourceSource('wood_1', 'wood', -9, -8, 100);
  const game = setup([worker, warehouse], [source]);

  game.gather(worker.id, source.id);

  game.until(() => {
    return (game.state().nationResourceStocks[1]?.wood ?? 0) >= 10;
  });

  assert.equal(game.state().nationResourceStocks[1]?.wood, 10);
  assert.equal(game.getWorker(worker.id).worker.cargo.amount, 0);

  game.until(() => {
    return game.getWorker(worker.id).worker.state === 'gathering';
  });

  game.step(20);

  assert.equal(game.getWorker(worker.id).worker.cargo.amount, 1);
  assert.equal(game.getResource(source.id)?.amount, 89);
});

test('depleted source disappears and partial cargo is delivered', () => {
  const worker = makeWorker();
  const warehouse = makeWarehouse();
  const source = createResourceSource('gold_1', 'gold', -9, -8, 3);
  const game = setup([worker, warehouse], [source]);

  game.gather(worker.id, source.id);

  game.until(() => {
    return game.state().nationResourceStocks[1]?.gold === 3;
  });

  assert.equal(game.getResource(source.id), undefined);
  assert.equal(game.getWorker(worker.id).worker.cargo.amount, 0);

  game.step(200);

  assert.equal(
    game.state().nationResourceStocks[1]?.gold,
    3,
    'Resources must not be credited twice',
  );

  assert.equal(game.getWorker(worker.id).worker.state, 'idle');
});

test('new movement order cancels gathering and preserves cargo', () => {
  const worker = makeWorker();
  const source = createResourceSource('wood_1', 'wood', -9, -8, 100);
  const game = setup([worker], [source]);

  game.gather(worker.id, source.id);

  game.until(() => {
    return game.getWorker(worker.id).worker.cargo.amount === 3;
  });

  const amount = game.getResource(source.id)?.amount;

  game.event({
    type: 'MOVE_REQUESTED',
    entityId: worker.id,
    target: { x: -8, y: -6 },
  });

  game.step(100);

  assert.equal(game.getWorker(worker.id).worker.state, 'idle');
  assert.equal(game.getWorker(worker.id).worker.cargo.amount, 3);
  assert.equal(game.getResource(source.id)?.amount, amount);
});

test('worker cannot deliver cargo to an enemy warehouse', () => {
  const worker = makeWorker(-8, -8, 1);
  const warehouse = makeWarehouse(-5, -8, 2);
  const source = createResourceSource('ore_1', 'ore', -9, -8, 100);
  const game = setup([worker, warehouse], [source]);

  game.gather(worker.id, source.id);
  game.step(500);

  assert.equal(game.getWorker(worker.id).worker.cargo.amount, 10);
  assert.equal(game.state().nationResourceStocks[1]?.ore ?? 0, 0);
  assert.equal(game.state().nationResourceStocks[2]?.ore ?? 0, 0);
});

test('warehouse destruction does not credit or erase worker cargo', () => {
  const worker = makeWorker();
  const warehouse = makeWarehouse();
  const source = createResourceSource('wood_1', 'wood', -9, -8, 100);
  const game = setup([worker, warehouse], [source]);

  game.gather(worker.id, source.id);

  game.until(() => {
    return game.getWorker(worker.id).worker.cargo.amount === 10;
  });

  game.event({
    type: 'ENTITY_REMOVED',
    entityId: warehouse.id,
  });

  game.step(200);

  assert.equal(game.getWorker(worker.id).worker.cargo.amount, 10);
  assert.equal(game.state().nationResourceStocks[1]?.wood ?? 0, 0);
});

test('destroyed worker does not credit undelivered resources', () => {
  const worker = makeWorker();
  const source = createResourceSource('wood_1', 'wood', -9, -8, 100);
  const game = setup([worker], [source]);

  game.gather(worker.id, source.id);

  game.until(() => {
    return game.getWorker(worker.id).worker.cargo.amount === 3;
  });

  game.event({
    type: 'ENTITY_REMOVED',
    entityId: worker.id,
  });

  game.step(200);

  assert.equal(game.get(worker.id), undefined);
  assert.equal(game.state().nationResourceStocks[1]?.wood ?? 0, 0);
  assert.equal(game.getResource(source.id)?.amount, 97);
});

test('gathering does not progress without simulation frames', () => {
  const worker = makeWorker();
  const source = createResourceSource('wood_1', 'wood', -9, -8, 100);
  const game = setup([worker], [source]);

  game.gather(worker.id, source.id);

  game.until(() => {
    return game.getWorker(worker.id).worker.state === 'gathering';
  });

  game.step(20);

  const amount = game.getResource(source.id)?.amount;
  const cargo = game.getWorker(worker.id).worker.cargo.amount;

  game.step(0);

  assert.equal(game.getResource(source.id)?.amount, amount);
  assert.equal(game.getWorker(worker.id).worker.cargo.amount, cargo);
});

test('clearing game resets resource sources and nation stocks', () => {
  const worker = makeWorker();
  const warehouse = makeWarehouse();
  const source = createResourceSource('gold_1', 'gold', -9, -8, 3);
  const game = setup([worker, warehouse], [source]);

  game.until(() => {
    return game.getResource(source.id)?.amount === 3;
  });

  game.gather(worker.id, source.id);

  game.until(() => {
    return game.state().nationResourceStocks[1]?.gold === 3;
  });

  game.event({
    type: 'RESOURCE_ADDED',
    resource: createResourceSource('stone_1', 'stone', -10, -8, 100),
  });

  game.step();

  assert.equal(game.state().resourceSources.length, 1);

  game.clear();

  assert.equal(game.state().entities.length, 0);
  assert.equal(game.state().resourceSources.length, 0);
  assert.deepEqual(game.state().nationResourceStocks, {});
});
