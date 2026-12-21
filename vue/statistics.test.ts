import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { advanceFrame } from './src/game/core/frame';
import type { GameEvent, GameEventPayload } from './src/store/game';

test('уничтоженные объекты учитываются отдельно для наций и без повторов', () => {
  const destroyedObjects = {};
  const countedStatisticsEvents: number[] = [];
  const resources = {
    sources: [],
    stocks: {},
    destroyedObjects,
    countedStatisticsEvents,
  };
  const events: GameEvent[] = [
    { type: 'OBJECT_DESTROYED', id: 1, factionId: 1, kind: 'unit' },
    { type: 'OBJECT_DESTROYED', id: 2, factionId: 2, kind: 'building' },
    { type: 'OBJECT_DESTROYED', id: 1, factionId: 1, kind: 'unit' },
  ];

  advanceFrame([], events, 0, undefined, resources);

  assert.deepEqual(destroyedObjects, {
    1: { units: 1, buildings: 0 },
    2: { units: 0, buildings: 1 },
  });
  assert.deepEqual(countedStatisticsEvents, [1, 2]);
});

test('бой создаёт событие уничтожения для нации нападающего', async () => {
  const { createUnit, createWorker } = await import('./src/game/entities/entities');
  const { createUnitActions } = await import('./src/game/combat/unitActions');
  const attacker = createUnit(0, 0, '#ff0000', 'land', {
    strength: 1000,
    attackSpeed: 10,
  });
  const target = createWorker(1, 0, '#0000ff');
  attacker.factionId = 1;
  target.factionId = 2;
  const destroyedObjects = {};
  let nextId = 1;
  const resources = {
    sources: [],
    stocks: {},
    destroyedObjects,
    countedStatisticsEvents: [],
    createEvent: (event: GameEventPayload): GameEvent => ({
      ...event,
      id: nextId++,
    }),
  };
  const combat = createUnitActions([attacker, target], {}, undefined, () => 0.5);
  assert.equal(combat.attack(attacker, target), true);

  let entities = [attacker, target];
  for (let i = 0; i < 50 && entities.length > 1; i++) {
    entities = advanceFrame(entities, [], 0.1, combat, resources) as typeof entities;
  }

  assert.equal(entities.length, 1);
  assert.deepEqual(destroyedObjects, { 1: { units: 1, buildings: 0 } });
});

test('статистика сохраняется в сценарии и восстанавливается', async () => {
  const { createStore } = await import('vuex');
  const { default: game } = await import('./src/store/game');
  const { serializeScenario, parseScenario } = await import('./src/game/scenarios/savedScenario');
  const store = createStore({ modules: { game } });
  const state = store.state.game;
  state.gatheredResources = { 1: { wood: 12, stone: 3, ore: 0, gold: 0 } };
  state.destroyedObjects = { 1: { units: 2, buildings: 1 } };

  const scenario = parseScenario(serializeScenario(state));
  store.commit('game/RESET_STATISTICS');
  store.commit('game/LOAD_SCENARIO', scenario);

  assert.deepEqual(state.gatheredResources, { 1: { wood: 12, stone: 3, ore: 0, gold: 0 } });
  assert.deepEqual(state.destroyedObjects, { 1: { units: 2, buildings: 1 } });
  store.commit('game/RESET_STATISTICS');
  assert.deepEqual(state.gatheredResources, {});
  assert.deepEqual(state.destroyedObjects, {});
});
