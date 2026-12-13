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
  type Entity,
} from '../../src/game/entities/entities';
import { distanceFromBuildingFootprint } from '../../src/game/entities/buildings';
import { createUnitActions } from '../../src/game/combat/unitActions';

function setup(entities: Entity[]) {
  const store = createStore({ modules: { game: gameModule } });
  store.commit('game/CONFIGURE_RANDOM', () => 1);
  const gameState = (store.state as { game: GameState }).game;
  Object.assign(gameState.nationResourceStocks[gameState.playerFactionId]!, {
    wood: 10000, stone: 10000, ore: 10000, gold: 10000,
  });
  entities.forEach(entity => {
    entity.factionId ??= gameState.playerFactionId;
  });

  const state = () => (store.state as { game: GameState }).game;
  const event = (payload: GameEventPayload) =>
    store.commit('game/ENQUEUE_EVENT', payload);

  entities.forEach((entity) => {
    event({ type: 'ENTITY_ADDED', entity });
  });

  const step = (frames = 1) => {
    for (let i = 0; i < frames; i++) {
      store.commit('game/PROCESS_FRAME', 0.05);
    }
  };

  const get = (id: string) =>
    state().entities.find((entity) => entity.id === id)!;

  step();

  return { state, event, step, get };
}

test('Vuex frames preserve Shift move queue and normal move replaces it', () => {
  const unit = createUnit(-8, -8);
  const b = setup([unit]);

  b.event({
    type: 'MOVE_REQUESTED',
    entityId: unit.id,
    target: { x: -6, y: -8 },
  });
  b.event({
    type: 'MOVE_REQUESTED',
    entityId: unit.id,
    target: { x: -6, y: -6 },
    queued: true,
  });

  b.step();
  assert.equal(b.get(unit.id).commandsQueue.length, 1);

  b.step(100);
  assert.ok(
    Math.hypot(b.get(unit.id).x + 6, b.get(unit.id).y + 6) < 0.05,
  );

  b.event({
    type: 'MOVE_REQUESTED',
    entityId: unit.id,
    target: { x: -4, y: -6 },
  });
  b.event({
    type: 'MOVE_REQUESTED',
    entityId: unit.id,
    target: { x: -4, y: -4 },
    queued: true,
  });
  b.event({
    type: 'MOVE_REQUESTED',
    entityId: unit.id,
    target: { x: -8, y: -6 },
  });

  b.step();
  assert.equal(b.get(unit.id).commandsQueue.length, 0);

  b.step(100);
  assert.ok(Math.abs(b.get(unit.id).x + 8) < 0.05);
});

test('three queued move commands execute strictly in sequence', () => {
  const unit = createUnit(-8, -8);
  const b = setup([unit]);

  b.event({
    type: 'MOVE_REQUESTED',
    entityId: unit.id,
    target: { x: -6, y: -8 },
  });
  b.event({
    type: 'MOVE_REQUESTED',
    entityId: unit.id,
    target: { x: -6, y: -6 },
    queued: true,
  });
  b.event({
    type: 'MOVE_REQUESTED',
    entityId: unit.id,
    target: { x: -4, y: -6 },
    queued: true,
  });

  b.step();

  assert.equal(b.get(unit.id).commandsQueue.length, 2);
  assert.equal(b.get(unit.id).activeCommand?.x, -6);
  assert.equal(b.get(unit.id).activeCommand?.y, -8);

  b.step(200);

  assert.ok(
    Math.hypot(b.get(unit.id).x + 4, b.get(unit.id).y + 6) < 0.05,
    'unit should reach the final destination after completing all commands',
  );
  assert.equal(b.get(unit.id).commandsQueue.length, 0);
  assert.equal(b.get(unit.id).activeCommand, null);
});

test('queued movement visits every intermediate destination in order', () => {
  const unit = createUnit(-8, -8);
  const b = setup([unit]);
  const destinations = [
    { x: -6, y: -8 },
    { x: -6, y: -6 },
    { x: -4, y: -6 },
  ];
  const visited: number[] = [];

  destinations.forEach((target, index) => {
    b.event({
      type: 'MOVE_REQUESTED',
      entityId: unit.id,
      target,
      queued: index > 0,
    });
  });

  b.step();

  for (let frame = 0; frame < 300 && visited.length < destinations.length; frame++) {
    b.step();

    const nextIndex = visited.length;
    const destination = destinations[nextIndex]!;
    const distance = Math.hypot(
      b.get(unit.id).x - destination.x,
      b.get(unit.id).y - destination.y,
    );

    if (distance < 0.05) {
      visited.push(nextIndex);
    }
  }

  assert.deepEqual(
    visited,
    [0, 1, 2],
    'unit should visit all three destinations in their requested order',
  );
  assert.equal(b.get(unit.id).commandsQueue.length, 0);
  assert.equal(b.get(unit.id).activeCommand, null);
});

test('multiple units execute their own queued move commands independently', () => {
  const first = createUnit(-8, -8);
  const second = createUnit(-8, -4);
  const b = setup([first, second]);

  b.event({
    type: 'MOVE_REQUESTED',
    entityId: first.id,
    target: { x: -6, y: -8 },
  });
  b.event({
    type: 'MOVE_REQUESTED',
    entityId: first.id,
    target: { x: -4, y: -8 },
    queued: true,
  });

  b.event({
    type: 'MOVE_REQUESTED',
    entityId: second.id,
    target: { x: -6, y: -4 },
  });
  b.event({
    type: 'MOVE_REQUESTED',
    entityId: second.id,
    target: { x: -4, y: -4 },
    queued: true,
  });

  b.step();

  assert.equal(b.get(first.id).commandsQueue.length, 1);
  assert.equal(b.get(second.id).commandsQueue.length, 1);

  b.step(150);

  assert.ok(
    Math.hypot(
      b.get(first.id).x + 4,
      b.get(first.id).y + 8,
    ) < 0.05,
    `first unit did not reach destination: ${JSON.stringify(b.get(first.id))}`,
  );
  assert.ok(
    Math.hypot(
      b.get(second.id).x + 4,
      b.get(second.id).y + 4,
    ) < 0.05,
    `second unit did not reach destination: ${JSON.stringify(b.get(second.id))}`,
  );

  assert.equal(b.get(first.id).activeCommand, null);
  assert.equal(b.get(second.id).activeCommand, null);
  assert.equal(b.get(first.id).commandsQueue.length, 0);
  assert.equal(b.get(second.id).commandsQueue.length, 0);
});

test('atomic spawn events respect 20 slots and 3x3 footprints; removal frees a slot', () => {
  const building = createBuilding(-6, -6, {
    sizeTiles: 3,
    color: 'blue',
  });
  const b = setup([building]);

  for (let i = 0; i < 25; i++) {
    b.event({
      type: 'SPAWN_REQUESTED',
      buildingId: building.id,
    });
  }

  b.step();

  const units = b.state().entities.filter((entity) => entity.kind === 'unit');
  assert.equal(units.length, 20);
  assert.ok(
    units.every(
      (unit) =>
        distanceFromBuildingFootprint(unit.x, unit.y, building) >= 0.8,
    ),
  );
  assert.ok(
    units.every(
      (unit) => unit.kind === 'unit' && unit.producerId === building.id,
    ),
  );

  b.event({
    type: 'ENTITY_REMOVED',
    entityId: units[0]!.id,
  });
  b.event({
    type: 'SPAWN_REQUESTED',
    buildingId: building.id,
  });
  b.step();

  assert.equal(
    b.state().entities.filter((entity) => entity.kind === 'unit').length,
    20,
  );
});

test('attack approach reaches a large building and uses existing attackDamage stat', () => {
  const unit = createUnit(-4, -4, 'blue');
  unit.attackDamage = 37;
  unit.strength = 37;

  const building = createBuilding(0, -4, {
    sizeTiles: 3,
    color: 'red',
    maxHp: 5000,
  });
  building.factionId = 2;
  const b = setup([unit, building]);

  b.event({
    type: 'ATTACK_REQUESTED',
    entityId: unit.id,
    targetId: building.id,
  });
  b.step(160);

  assert.ok(b.get(building.id).hp < 5000);
  assert.equal((5000 - b.get(building.id).hp) % 37, 0);
  assert.ok(
    distanceFromBuildingFootprint(
      b.get(unit.id).x,
      b.get(unit.id).y,
      building,
    ) >= 0.799,
  );
});

test('attack then queued retreat runs through the common frame queue', () => {
  const unit = createUnit(-6, -6, 'blue');
  const enemy = createUnit(-5, -6, 'red');
  enemy.hp = 10;
  enemy.strength = 0;
  enemy.factionId = 2;

  const b = setup([unit, enemy]);

  b.event({
    type: 'ATTACK_REQUESTED',
    entityId: unit.id,
    targetId: enemy.id,
  });
  b.event({
    type: 'MOVE_REQUESTED',
    entityId: unit.id,
    target: { x: -9, y: -6 },
    queued: true,
  });

  b.step(100);

  assert.equal(
    b.state().entities.some((entity) => entity.id === enemy.id),
    false,
  );
  assert.ok(Math.abs(b.get(unit.id).x + 9) < 0.05);
  assert.equal(b.get(unit.id).commandsQueue.length, 0);
});

test('combat.isBusy remains true during an attack and clears when it finishes', () => {
  const unit = createUnit(0, -6, 'blue');
  const enemy = createUnit(1, -6, 'red');
  unit.strength = 10;
  unit.attackSpeed = 1;
  enemy.hp = 10;
  enemy.strength = 0;

  const combat = createUnitActions(
    [unit, enemy],
    {},
    undefined,
    () => 1,
  );

  assert.equal(combat.isBusy(unit.id), false);
  assert.equal(combat.attack(unit, enemy), true);
  assert.equal(combat.isBusy(unit.id), true);

  for (let frame = 0; frame < 100 && combat.isBusy(unit.id); frame++) {
    combat.tick(0.05);
  }

  assert.equal(enemy.hp, 0);
  assert.equal(combat.isBusy(unit.id), false);
});

test('Vuex healing progresses across copied frames and a move cancels it', () => {
  const unit = createUnit(-6, -6);
  unit.hp = 40;
  const b = setup([unit]);

  b.event({
    type: 'HEAL_REQUESTED',
    entityId: unit.id,
  });
  b.step(42);

  assert.equal(b.get(unit.id).hp, 75);

  b.step(250);

  b.event({
    type: 'HEAL_REQUESTED',
    entityId: unit.id,
  });
  b.step(10);

  b.event({
    type: 'MOVE_REQUESTED',
    entityId: unit.id,
    target: { x: -9, y: -6 },
  });
  b.step(50);

  assert.equal(b.get(unit.id).hp, 75);
  assert.equal(b.state().effects[unit.id]?.healing, 0);
});

test('recruitment weapon and hold command survive the shared frame/event pipeline', () => {
  const house = createBuilding(-6, -6, 'blue');
  const b = setup([house]);

  b.event({
    type: 'SPAWN_REQUESTED',
    buildingId: house.id,
    weapon: 'bow',
  });
  b.step();

  const archer = b.state().entities.find((entity) => entity.kind === 'unit')!;
  assert.equal(archer.kind, 'unit');

  if (archer.kind !== 'unit') {
    return;
  }

  assert.equal(archer.weapon, 'bow');
  assert.equal(archer.attackRange, 4.5);

  b.event({
    type: 'MOVE_REQUESTED',
    entityId: archer.id,
    target: { x: -9, y: -9 },
  });
  b.step(3);

  b.event({
    type: 'HOLD_REQUESTED',
    entityId: archer.id,
  });
  b.step();

  const held = b.get(archer.id);
  assert.equal(held.kind === 'unit' && held.stance, 'hold');
  assert.equal(held.path.length, 0);
  assert.equal(held.commandsQueue.length, 0);

  b.step(10);

  assert.equal(
    b.get(archer.id).kind === 'unit' &&
      (b.get(archer.id) as typeof archer).pose?.moving,
    false,
  );

  b.event({
    type: 'MOVE_REQUESTED',
    entityId: archer.id,
    target: { x: -9, y: -9 },
  });
  b.step();

  assert.equal(
    (b.get(archer.id) as typeof archer).stance,
    'defensive',
  );
});


test('buildings of sizes 1x1, 2x2 and 3x3 move to valid destinations', () => {
  for (const sizeTiles of [1, 2, 3]) {
    const building = createBuilding(-8, -8, { sizeTiles });
    const b = setup([building]);

    b.event({
      type: 'MOVE_REQUESTED',
      entityId: building.id,
      target: { x: -4, y: -8 },
    });
    b.step(30);

    assert.ok(
      Math.abs(b.get(building.id).x + 4) < 0.05,
      `${sizeTiles}x${sizeTiles} building should reach its destination`,
    );
    assert.ok(Math.abs(b.get(building.id).y + 8) < 0.05);
    assert.equal(b.get(building.id).path.length, 0);
  }
});

test('building movement rejects occupied footprints and map-edge overflow', () => {
  const moving = createBuilding(-8, -8, { sizeTiles: 2 });
  const obstacle = createBuilding(-3, -8, { sizeTiles: 2 });
  const b = setup([moving, obstacle]);

  b.event({
    type: 'MOVE_REQUESTED',
    entityId: moving.id,
    target: { x: -3, y: -8 },
  });
  b.step();

  assert.equal(b.get(moving.id).x, -8);
  assert.equal(b.get(moving.id).y, -8);
  assert.equal(b.get(moving.id).path.length, 0);

  b.event({
    type: 'MOVE_REQUESTED',
    entityId: moving.id,
    target: { x: 12, y: 8 },
  });
  b.step();

  assert.equal(b.get(moving.id).x, -8);
  assert.equal(b.get(moving.id).y, -8);
  assert.equal(b.get(moving.id).path.length, 0);
});
