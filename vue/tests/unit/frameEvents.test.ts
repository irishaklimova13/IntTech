
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from 'vuex';

import game, {
  type GameEventPayload,
  type GameState,
} from '../../src/store/game';

import { createUnit } from '../../src/game/entities/entities';

const createTestGame = () => {
  const store = createStore({
    strict: true,
    modules: { game },
  });

  const unit = createUnit(-8, -8);

  const state = (): GameState =>
    (store.state as { game: GameState }).game;

  const enqueue = (event: GameEventPayload) => {
    store.commit('game/ENQUEUE_EVENT', event);
  };

  const step = () => {
    store.commit('game/PROCESS_FRAME', 0);
  };

  enqueue({
    type: 'ENTITY_ADDED',
    entity: unit,
  });

  step();

  const getUnit = () =>
    state().entities.find(
      (entity) => entity.id === unit.id,
    );

  const damage = (amount: number) => {
    enqueue({
      type: 'DAMAGE_REQUESTED',
      entityId: unit.id,
      amount,
    });
  };

  return {
    unit,
    state,
    enqueue,
    step,
    getUnit,
    damage,
  };
};

test('damage is applied only during frame processing', () => {
  const { getUnit, damage, step } = createTestGame();
  const initialHealth = getUnit()!.health;

  damage(10);

  assert.equal(getUnit()!.health, initialHealth);

  step();

  assert.equal(getUnit()!.health, initialHealth - 10);
});

test('multiple damage events are processed sequentially', () => {
  const { getUnit, damage, step } = createTestGame();
  const initialHealth = getUnit()!.health;

  damage(10);
  damage(15);

  step();

  assert.equal(getUnit()!.health, initialHealth - 25);
});

test('lethal damage removes an entity during a frame', () => {
  const { getUnit, damage, step } = createTestGame();

  damage(getUnit()!.health);

  assert.ok(getUnit());

  step();

  assert.equal(getUnit(), undefined);
});

test('entity removal waits for frame processing', () => {
  const {
    unit,
    enqueue,
    getUnit,
    step,
  } = createTestGame();

  enqueue({
    type: 'ENTITY_REMOVED',
    entityId: unit.id,
  });

  assert.ok(getUnit());

  step();

  assert.equal(getUnit(), undefined);
});

test('invalid damage does not change entity health', () => {
  const { getUnit, damage, step } = createTestGame();
  const initialHealth = getUnit()!.health;

  damage(-10);
  damage(NaN);
  damage(Infinity);

  step();

  assert.equal(getUnit()!.health, initialHealth);
});

test('processed events are cleared from the store', () => {
  const { state, damage, step } = createTestGame();

  damage(10);
  damage(15);

  assert.equal(state().events.length, 2);

  step();

  assert.equal(state().events.length, 0);
});

test('processed damage is not repeated in later frames', () => {
  const { getUnit, damage, step } = createTestGame();
  const initialHealth = getUnit()!.health;

  damage(10);

  step();
  step();
  step();

  assert.equal(getUnit()!.health, initialHealth - 10);
});
