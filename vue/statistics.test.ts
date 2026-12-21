import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { advanceFrame } from './src/game/core/frame';
import type { GameEvent, GameEventPayload, GameState } from './src/store/game';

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
  const generatedEvents: GameEvent[] = [];
  for (let i = 0; i < 50 && entities.length > 1; i++) {
    const queue: GameEvent[] = [];
    entities = advanceFrame(entities, queue, 0.1, combat, resources) as typeof entities;
    generatedEvents.push(...queue);
  }

  assert.equal(entities.length, 1);
  assert.equal(generatedEvents.length, 1);
  assert.equal(generatedEvents[0]?.type, 'OBJECT_DESTROYED');
  assert.deepEqual(destroyedObjects, { 1: { units: 1, buildings: 0 } });
});

test('боевые приказы и таймеры восстанавливаются после сохранения', async () => {
  const { createUnit, createWorker, restoreEntityCharacteristics } =
    await import('./src/game/entities/entities');
  const { createUnitActions } = await import('./src/game/combat/unitActions');
  const attacker = createUnit(0, 0, '#ff0000', 'land');
  const target = createWorker(1, 0, '#0000ff');
  attacker.factionId = 1;
  target.factionId = 2;
  const actions = createUnitActions([attacker, target], {}, undefined, () => 0.5);
  assert.equal(actions.attack(attacker, target), true);
  actions.tick(0.1);

  const saved = actions.saveState();
  const restoredEntities = [attacker, target].map(entity =>
    restoreEntityCharacteristics(JSON.parse(JSON.stringify(entity)))
  );
  const restored = createUnitActions(restoredEntities, {}, undefined, () => 0.5);
  restored.loadState(saved);

  assert.deepEqual(restored.saveState(), saved);
  assert.equal(restored.isAttacking(attacker.id, target.id), true);
  actions.tick(0.1);
  restored.tick(0.1);
  assert.deepEqual(restored.saveState(), actions.saveState());
});

test('файл игры содержит состояние боя, статистику, события и таймеры', async () => {
  const { createStore } = await import('vuex');
  const { default: game, saveCombatState } = await import('./src/store/game');
  const { serializeGame } = await import('./src/game/scenarios/savedGame');
  const { createUnit } = await import('./src/game/entities/entities');
  const store = createStore<{ game: GameState }>({ modules: { game } });
  const state = store.state.game;
  const unit = createUnit(1.5, 2, '#ff0000', 'land');
  unit.factionId = 1;
  unit.path = [{ x: 2, y: 2 }];
  state.entities = [unit];
  state.gatheredResources = { 1: { wood: 12, stone: 3, ore: 0, gold: 0 } };
  state.countedStatisticsEvents = [1];
  state.nextEventId = 3;
  state.events = [{ type: 'HOLD_REQUESTED', id: 2, entityId: unit.id }];
  const combat = saveCombatState(state);
  const timers = { scenarioTime: 10, scenarioAttackTimer: 0.3, aiRecruitTimer: 2 };

  const saved = JSON.parse(serializeGame(state, combat, timers));

  assert.equal(saved.scenario.entities[0].x, 1.5);
  assert.deepEqual(saved.scenario.entities[0].path, [{ x: 2, y: 2 }]);
  assert.deepEqual(saved.scenario.gatheredResources, state.gatheredResources);
  assert.deepEqual(saved.combat, combat);
  assert.deepEqual(saved.events, state.events);
  assert.deepEqual(saved.countedStatisticsEvents, [1]);
  assert.equal(saved.nextEventId, 3);
  assert.equal(saved.scenarioTime, timers.scenarioTime);
  assert.equal(saved.scenarioAttackTimer, timers.scenarioAttackTimer);
  assert.equal(saved.aiRecruitTimer, timers.aiRecruitTimer);
});

test('загрузчик принимает движение рабочего только в сохранённой игре', async () => {
  const { createStore } = await import('vuex');
  const { default: game } = await import('./src/store/game');
  const { createWorker } = await import('./src/game/entities/entities');
  const { serializeScenario, parseScenario } =
    await import('./src/game/scenarios/savedScenario');
  const store = createStore<{ game: GameState }>({ modules: { game } });
  const worker = createWorker(1.5, -5);
  worker.factionId = 1;
  worker.path = [{ x: 2, y: -5 }];
  if (!worker.worker) throw new Error('Рабочий не создан.');
  worker.worker.state = 'gathering';
  worker.worker.resourceId = 'wood-1';
  worker.worker.gatherProgress = 0.5;
  store.state.game.entities = [worker];
  const text = serializeScenario(store.state.game);

  assert.throws(() => parseScenario(text));
  const scenario = parseScenario(text, true);
  assert.equal(scenario.entities[0]?.x, 1.5);
  assert.deepEqual(scenario.entities[0]?.path, worker.path);
});

test('бой и статистика продолжаются после сохранения и загрузки', async () => {
  const { createStore } = await import('vuex');
  const { default: game, saveCombatState } = await import('./src/store/game');
  const { createUnit, createWorker } = await import('./src/game/entities/entities');
  const { serializeGame, parseGame } = await import('./src/game/scenarios/savedGame');
  const original = createStore<{ game: GameState }>({ modules: { game } });
  const attacker = createUnit(-5, -5, '#ff0000', 'land', {
    strength: 1000,
    attackSpeed: 10,
  });
  const target = createWorker(-4, -5, '#0000ff');
  attacker.factionId = 1;
  target.factionId = 2;
  original.state.game.entities = [attacker, target];
  original.state.game.gatheredResources = { 1: { wood: 12, stone: 0, ore: 0, gold: 0 } };
  original.commit('game/CONFIGURE_RANDOM', () => 0.5);
  original.commit('game/ENQUEUE_EVENT', {
    type: 'ATTACK_REQUESTED',
    entityId: attacker.id,
    targetId: target.id,
  });
  original.commit('game/PROCESS_FRAME', 0.1);
  const text = serializeGame(original.state.game, saveCombatState(original.state.game), {
    scenarioTime: 1,
    scenarioAttackTimer: 0.2,
    aiRecruitTimer: 0.4,
  });
  const saved = parseGame(text);
  const restored = createStore<{ game: GameState }>({ modules: { game } });
  restored.commit('game/LOAD_SCENARIO', saved.scenario);
  restored.commit('game/CONFIGURE_RANDOM', () => 0.5);
  restored.commit('game/LOAD_GAME_DATA', saved);

  for (let i = 0; i < 50 && restored.state.game.entities.length > 1; i++) {
    restored.commit('game/PROCESS_FRAME', 0.1);
  }

  assert.equal(restored.state.game.entities.length, 1);
  assert.deepEqual(restored.state.game.destroyedObjects, { 1: { units: 1, buildings: 0 } });
  assert.deepEqual(restored.state.game.gatheredResources, {
    1: { wood: 12, stone: 0, ore: 0, gold: 0 },
  });
  assert.throws(() => parseGame('{"version":1}'));
});

test('статистика сохраняется в сценарии и восстанавливается', async () => {
  const { createStore } = await import('vuex');
  const { default: game } = await import('./src/store/game');
  const { serializeScenario, parseScenario } = await import('./src/game/scenarios/savedScenario');
  const store = createStore<{ game: GameState }>({ modules: { game } });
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

test('новая сцена сбрасывает статистику и обработанные события', async () => {
  const { createStore } = await import('vuex');
  const { default: game } = await import('./src/store/game');
  const { createDefaultMap } = await import('./src/game/map/terrain');
  const store = createStore<{ game: GameState }>({ modules: { game } });
  const state = store.state.game;
  state.gatheredResources = { 1: { wood: 12, stone: 0, ore: 0, gold: 0 } };
  state.destroyedObjects = { 1: { units: 2, buildings: 1 } };
  state.countedStatisticsEvents = [1, 2];

  store.commit('game/CREATE_CUSTOM_SCENE', createDefaultMap());

  assert.deepEqual(state.gatheredResources, {});
  assert.deepEqual(state.destroyedObjects, {});
  assert.deepEqual(state.countedStatisticsEvents, []);
});

test('добыча двух наций попадает в очередь и учитывается раздельно', async () => {
  const { createWorker } = await import('./src/game/entities/entities');
  const { createResourceSource } = await import('./src/game/resources/resources');
  const { assignGathering } = await import('./src/game/resources/gathering');
  const first = createWorker(0, 0);
  const second = createWorker(10, 0);
  first.factionId = 1;
  second.factionId = 2;
  const wood = createResourceSource('wood', 'wood', 1, 0, 10);
  const stone = createResourceSource('stone', 'stone', 11, 0, 10);
  assert.equal(assignGathering(first, wood), true);
  assert.equal(assignGathering(second, stone), true);
  const gatheredResources = {};
  let nextId = 1;
  const resources = {
    sources: [wood, stone],
    stocks: {},
    gatheredResources,
    countedStatisticsEvents: [],
    createEvent: (event: GameEventPayload): GameEvent => ({ ...event, id: nextId++ }),
  };
  let entities = [first, second];
  const queue: GameEvent[] = [];
  const generatedEvents: GameEvent[] = [];
  for (let i = 0; i < 12; i++) {
    queue.length = 0;
    entities = advanceFrame(entities, queue, 0.1, undefined, resources) as typeof entities;
    generatedEvents.push(...queue);
  }
  assert.equal(generatedEvents.filter(event => event.type === 'RESOURCE_GATHERED').length, 2);
  assert.deepEqual(gatheredResources, {
    1: { wood: 1, stone: 0, ore: 0, gold: 0 },
    2: { wood: 0, stone: 1, ore: 0, gold: 0 },
  });
});

test('разрушение здания засчитывается нации нападающего', async () => {
  const { createUnit, createBuilding } = await import('./src/game/entities/entities');
  const { getBuildingType } = await import('./src/game/entities/buildings');
  const { createUnitActions } = await import('./src/game/combat/unitActions');
  const type = getBuildingType('market');
  assert.ok(type);
  const attacker = createUnit(-1, 0, '#ff0000', 'land', {
    strength: 10000,
    attackSpeed: 10,
  });
  const target = createBuilding(0, 0, type);
  attacker.factionId = 1;
  target.factionId = 2;
  const destroyedObjects = {};
  let nextId = 1;
  const resources = {
    sources: [],
    stocks: {},
    destroyedObjects,
    countedStatisticsEvents: [],
    createEvent: (event: GameEventPayload): GameEvent => ({ ...event, id: nextId++ }),
  };
  const combat = createUnitActions([attacker, target], {}, undefined, () => 0.5);
  assert.equal(combat.attack(attacker, target), true);

  let entities: import('./src/game/entities/entities').Entity[] = [attacker, target];
  for (let i = 0; i < 50 && entities.length > 1; i++) {
    entities = advanceFrame(entities, [], 0.1, combat, resources);
  }
  assert.equal(entities.length, 1);
  assert.deepEqual(destroyedObjects, { 1: { units: 0, buildings: 1 } });
});

test('покупки и обмен не увеличивают количество добытых ресурсов', async () => {
  const { createWorker, createBuilding } = await import('./src/game/entities/entities');
  const { getBuildingType } = await import('./src/game/entities/buildings');
  const type = getBuildingType('market');
  assert.ok(type);
  const market = createBuilding(5, 5, type);
  market.factionId = 1;
  const first = createWorker(0, 0);
  const second = createWorker(2, 0);
  first.factionId = 1;
  second.factionId = 2;
  const stocks = {
    1: { wood: 200, stone: 100, ore: 100, gold: 100 },
    2: { wood: 0, stone: 0, ore: 0, gold: 0 },
  };
  const gatheredResources = {};
  const resources = {
    sources: [],
    stocks,
    gatheredResources,
    countedStatisticsEvents: [],
    completedMarketExchanges: [],
    playerFactionId: 1,
  };
  const events: GameEvent[] = [
    { type: 'ENTITY_ADDED', id: 1, entity: first, purchase: true },
    { type: 'ENTITY_ADDED', id: 2, entity: second, purchase: true },
    {
      type: 'MARKET_EXCHANGE_REQUESTED',
      id: 3,
      factionId: 1,
      exchange: {
        id: 'exchange-1',
        marketId: market.id,
        from: 'wood',
        to: 'stone',
        amount: 100,
      },
    },
  ];

  const entities = advanceFrame([market], events, 0, undefined, resources);

  assert.equal(entities.some(entity => entity.id === first.id), true);
  assert.equal(entities.some(entity => entity.id === second.id), false);
  assert.deepEqual(stocks[1], { wood: 90, stone: 145, ore: 100, gold: 90 });
  assert.deepEqual(stocks[2], { wood: 0, stone: 0, ore: 0, gold: 0 });
  assert.deepEqual(gatheredResources, {});
});
