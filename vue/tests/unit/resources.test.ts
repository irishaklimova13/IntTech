import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createResourceSource,
  createResourceStock,
  takeResource,
  isResourceDepleted,
  addNationResource,
  type NationResourceStocks,
} from '../../src/game/resources/resources';

import {
  createWorker,
  createUnit,
  isWorker,
} from '../../src/game/entities/entities';

import {
  WORKER_GATHER_RATE,
  WORKER_CARGO_CAPACITY,
} from '../../src/game/entities/unitTypes';

test('resource stock contains all four resource types', () => {
  assert.deepEqual(createResourceStock(), {
    wood: 0,
    stone: 0,
    ore: 0,
    gold: 0,
  });
});

test('resource source preserves type, position and amount', () => {
  const source = createResourceSource(
    'wood_1', 'wood', -8, -8, 100,
  );

  assert.equal(source.id, 'wood_1');
  assert.equal(source.type, 'wood');
  assert.equal(source.x, -8);
  assert.equal(source.y, -8);
  assert.equal(source.amount, 100);
});

test('gathering reduces the resource source amount', () => {
  const source = createResourceSource(
    'stone_1', 'stone', -8, -8, 100,
  );

  assert.equal(takeResource(source, 1), 1);
  assert.equal(source.amount, 99);
});

test('resource extraction cannot exceed remaining amount', () => {
  const source = createResourceSource(
    'ore_1', 'ore', -8, -8, 3,
  );

  assert.equal(takeResource(source, 10), 3);
  assert.equal(source.amount, 0);
  assert.equal(isResourceDepleted(source), true);
});

test('depleted resource cannot be gathered again', () => {
  const source = createResourceSource(
    'gold_1', 'gold', -8, -8, 0,
  );

  assert.equal(takeResource(source, 1), 0);
  assert.equal(source.amount, 0);
});

test('invalid extraction does not change resource amount', () => {
  const source = createResourceSource(
    'wood_1', 'wood', -8, -8, 100,
  );

  assert.equal(takeResource(source, -5), 0);
  assert.equal(takeResource(source, NaN), 0);
  assert.equal(takeResource(source, Infinity), 0);
  assert.equal(source.amount, 100);
});

test('nation stocks are independent', () => {
  const stocks: NationResourceStocks = {};

  addNationResource(stocks, 1, 'wood', 10);
  addNationResource(stocks, 2, 'wood', 5);
  addNationResource(stocks, 1, 'stone', 3);

  assert.deepEqual(stocks[1], {
    wood: 10,
    stone: 3,
    ore: 0,
    gold: 0,
  });

  assert.deepEqual(stocks[2], {
    wood: 5,
    stone: 0,
    ore: 0,
    gold: 0,
  });
});

test('multiple deliveries accumulate nation resources', () => {
  const stocks: NationResourceStocks = {};

  addNationResource(stocks, 1, 'gold', 10);
  addNationResource(stocks, 1, 'gold', 10);
  addNationResource(stocks, 1, 'gold', 3);

  assert.equal(stocks[1]?.gold, 23);
});

test('invalid delivery does not increase nation stocks', () => {
  const stocks: NationResourceStocks = {};

  addNationResource(stocks, 1, 'wood', 10);
  addNationResource(stocks, 1, 'wood', -5);
  addNationResource(stocks, 1, 'wood', NaN);

  assert.equal(stocks[1]?.wood, 10);
});

test('worker has initial characteristics and empty cargo', () => {
  const worker = createWorker(-8, -8);

if (!isWorker(worker)) {
throw new Error('Expected a worker');
}
  assert.equal(worker.role, 'worker');
  assert.equal(worker.movementType, 'land');
  assert.equal(worker.health, 100);
  assert.equal(worker.strength, 0);
  assert.equal(worker.attackDamage, 0);
  assert.equal(worker.attackRange, 0);
  assert.equal(worker.worker.state, 'idle');
  assert.equal(worker.worker.cargo.amount, 0);
  assert.equal(worker.worker.cargo.resourceType, null);
  assert.equal(worker.worker.resourceId, null);
  assert.equal(worker.worker.warehouseId, null);
  assert.equal(worker.worker.gatherProgress, 0);
});

test('regular combat unit is not a worker', () => {
  const unit = createUnit(-8, -8);

  assert.equal(isWorker(unit), false);
});

test('worker gathering rate and capacity match requirements', () => {
  assert.equal(WORKER_GATHER_RATE, 1);
  assert.equal(WORKER_CARGO_CAPACITY, 10);
});
