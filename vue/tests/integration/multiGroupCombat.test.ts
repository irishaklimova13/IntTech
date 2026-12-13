import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from 'vuex';
import { useRtsGame } from '../../src/composables/useRtsGame';
import {
  canBuildingSpawn,
  isEnemy,
  isFriendly,
  PRODUCER_LIMIT,
  spawnFromBuilding,
} from '../../src/game/combat/unitActions';
import type { FactionRelation } from '../../src/game/diplomacy/relations';
import {
  BUILDING_TYPES,
  distanceFromBuildingFootprint,
} from '../../src/game/entities/buildings';
import {
  createBuilding,
  createUnit,
  createWorker,
  isWorker,
  restoreEntityCharacteristics,
  type Entity,
  type Unit,
} from '../../src/game/entities/entities';
import {
  canTraverseTerrain,
  getTerrainAt,
  isInsideMap,
} from '../../src/game/map/terrain';
import { canAddEntity } from '../../src/game/movement/collision';
import { assignFaction } from '../../src/game/nations/factions';
import type { FactionId } from '../../src/game/nations/types';
import gameModule, {
  type GameEventPayload,
  type GameState,
} from '../../src/store/game';

const setup = () => {
  const store = createStore({ strict: true, modules: { game: gameModule } });
  store.commit('game/CONFIGURE_RANDOM', () => 1);
  const game = useRtsGame(() => 1, store);
  game.viewportW.value = 1200;
  game.viewportH.value = 720;

  const state = () => (store.state as { game: GameState }).game;
  const enqueue = (event: GameEventPayload) =>
    store.commit('game/ENQUEUE_EVENT', event);
  const step = (frames = 1, dt = 0.05) => {
    for (let i = 0; i < frames; i++) {
      store.commit('game/PROCESS_FRAME', dt);
    }
  };
  const factionById = (id: FactionId) =>
    state().factions.find((faction) => faction.id === id)!;
  const addFaction = (): FactionId => {
    const id = game.addFaction();
    assert.ok(id !== undefined);
    return id;
  };
  const get = (id: string) =>
    state().entities.find((entity) => entity.id === id);
  const setRelation = (
    first: FactionId,
    second: FactionId,
    relation: FactionRelation,
  ) => store.commit('game/SET_FACTION_RELATION', { first, second, relation });

  return {
    store,
    game,
    state,
    enqueue,
    step,
    factionById,
    addFaction,
    get,
    setRelation,
  };
};

const buildingType = (id: string) =>
  BUILDING_TYPES.find((type) => type.id === id)!;

test('building recruitment requires selecting an owned appropriate building', () => {
  const { store, game, state, enqueue, step, factionById } = setup();
  const player = factionById(1);
  const opponent = factionById(2);

  const ownHouse = assignFaction(createBuilding(-10, -10, buildingType('house')), player);
  const ownWarehouse = assignFaction(createBuilding(-6, -10, buildingType('warehouse')), player);
  const ownFortress = assignFaction(createBuilding(-10, -6, buildingType('fortress')), player);
  const ownHarbor = assignFaction(
    createBuilding(-3, -3, { name: 'Причал', color: player.color }),
    player,
  );
  ownHarbor.spawnType = 'water';
  const enemyHouse = assignFaction(createBuilding(8, 8, buildingType('house')), opponent);

  for (const building of [ownHouse, ownWarehouse, ownFortress, ownHarbor, enemyHouse]) {
    enqueue({ type: 'ENTITY_ADDED', entity: building });
  }
  step();
  game.startScenario();

  // No building selected -> cannot spawn anything.
  assert.equal(game.spawnUnit(), false);
  assert.equal(game.spawnWorker(), false);
  step();
  assert.equal(state().entities.filter((e) => e.kind === 'unit').length, 0);

  // Enemy building selected -> player cannot recruit from it.
  store.commit('game/SET_SELECTION', [enemyHouse.id]);
  assert.equal(game.spawnUnit(), false);
  assert.equal(game.spawnWorker(), false);
  step();
  assert.equal(state().entities.filter((e) => e.kind === 'unit').length, 0);

  // Warehouse spawns only workers, never combat fighters.
  store.commit('game/SET_SELECTION', [ownWarehouse.id]);
  assert.equal(canBuildingSpawn(ownWarehouse, 'combat', 'spear'), false);
  assert.equal(game.spawnUnit(), false);
  assert.equal(game.spawnWorker(), true);
  step();
  const warehouseUnits = state().entities.filter(
    (e): e is Unit => e.kind === 'unit' && e.producerId === ownWarehouse.id,
  );
  assert.equal(warehouseUnits.length, 1);
  assert.equal(isWorker(warehouseUnits[0]!), true);

  // Fortress spawns only combat fighters, never workers.
  store.commit('game/SET_SELECTION', [ownFortress.id]);
  assert.equal(game.spawnWorker(), false);
  game.spawnWeapon.value = 'axe';
  assert.equal(game.spawnUnit(), true);
  step();
  const fortressUnits = state().entities.filter(
    (e): e is Unit => e.kind === 'unit' && e.producerId === ownFortress.id,
  );
  assert.equal(fortressUnits.length, 1);
  assert.equal(fortressUnits[0]!.weapon, 'axe');

  // Harbor spawns only water boats, never workers.
  store.commit('game/SET_SELECTION', [ownHarbor.id]);
  assert.equal(game.spawnWorker(), false);
  assert.equal(game.spawnUnit(), true);
  step();
  const harborUnits = state().entities.filter(
    (e): e is Unit => e.kind === 'unit' && e.producerId === ownHarbor.id,
  );
  assert.equal(harborUnits.length, 1);
  assert.equal(harborUnits[0]!.movementType, 'water');
  assert.equal(harborUnits[0]!.weapon, 'harpoon');
  assert.equal(getTerrainAt(harborUnits[0]!.x, harborUnits[0]!.y), 'water');

  // House spawns land fighters and workers, but never water weapons.
  assert.equal(canBuildingSpawn(ownHouse, 'combat', 'harpoon'), false);
  store.commit('game/SET_SELECTION', [ownHouse.id]);
  game.spawnWeapon.value = 'bow';
  assert.equal(game.spawnUnit(), true);
  assert.equal(game.spawnWorker(), true);
  step();
  const houseUnits = state().entities.filter(
    (e): e is Unit => e.kind === 'unit' && e.producerId === ownHouse.id,
  );
  assert.equal(houseUnits.length, 2);
  assert.ok(houseUnits.some((u) => !isWorker(u) && u.weapon === 'bow'));
  assert.ok(houseUnits.some((u) => isWorker(u)));
});

test('spawning without a building is blocked once gameplay has started', () => {
  const { game, state, step } = setup();
  game.startScenario();

  assert.equal(game.canSpawnFactionUnits.value, false);
  assert.equal(game.spawnFactionUnit(1), false);
  assert.equal(game.spawnFactionUnit(2), false);
  assert.match(game.factionPlacementMessage.value, /здания/);

  game.togglePause();
  assert.equal(game.spawnFactionUnit(1), false);

  step();
  assert.equal(state().entities.length, 0);
});

test('instant building spawn avoids overlap around 1x1, 2x2 and 3x3 buildings', () => {
  const { store, game, state, enqueue, step, factionById } = setup();
  const player = factionById(1);
  store.replaceState({
    game: {
      ...state(),
      nationResourceStocks: {
        ...state().nationResourceStocks,
        [player.id]: { wood: 10000, stone: 10000, ore: 10000, gold: 10000 },
      },
    },
  });
  const buildings = [
    assignFaction(createBuilding(-10, -10, buildingType('house')), player),
    assignFaction(createBuilding(-5, -10, buildingType('workshop')), player),
    assignFaction(createBuilding(3, -10, buildingType('fortress')), player),
  ];

  for (const building of buildings) {
    enqueue({ type: 'ENTITY_ADDED', entity: building });
  }
  step();
  game.startScenario();

  for (const building of buildings) {
    store.commit('game/SET_SELECTION', [building.id]);
    for (let i = 0; i < 4; i++) {
      assert.equal(game.spawnUnit(), true);
      // Instant creation: unit appears in the very next frame.
      step(1, 0);
    }
  }

  const units = state().entities.filter((entity): entity is Unit => entity.kind === 'unit');
  assert.equal(units.length, 12);

  for (const unit of units) {
    const others = state().entities.filter((entity) => entity.id !== unit.id);
    assert.ok(isInsideMap(unit.x, unit.y));
    assert.ok(canTraverseTerrain(unit.x, unit.y, unit.movementType));
    assert.ok(canAddEntity(unit, others), `spawned unit ${unit.id} overlaps another entity`);
    for (const building of buildings) {
      assert.ok(distanceFromBuildingFootprint(unit.x, unit.y, building) >= 0.8);
    }
  }
});

test('right-clicking enemies attacks and destroys them while ignoring allies', () => {
  const { store, game, state, enqueue, step, factionById, get } = setup();
  const player = factionById(1);
  const opponent = factionById(2);

  const knight = assignFaction(createUnit(-11, -10, player.color, 'land', {
    weapon: 'axe',
    strength: 30,
    attackSpeed: 2,
    maxHealth: 200,
    health: 200,
  }), player);
  const archer = assignFaction(createUnit(-10, -10, player.color, 'land', {
    weapon: 'bow',
    strength: 20,
    attackSpeed: 2,
    maxHealth: 100,
    health: 100,
  }), player);
  const allyBuilding = assignFaction(createBuilding(-10, -7, {
    ...buildingType('house'),
    color: player.color,
    maxHp: 300,
  }), player);
  const enemyUnit = assignFaction(createUnit(-5, -6, opponent.color, 'land', {
    strength: 0,
    maxHealth: 40,
    health: 40,
  }), opponent);
  const enemyFortress = assignFaction(createBuilding(-2, -7, {
    ...buildingType('fortress'),
    color: opponent.color,
    maxHp: 120,
  }), opponent);
  const worker = assignFaction(createWorker(-6, -6, player.color), player);

  for (const entity of [knight, archer, allyBuilding, enemyUnit, enemyFortress, worker]) {
    enqueue({ type: 'ENTITY_ADDED', entity });
  }
  step();

  // Selecting only a worker and right-clicking an enemy does not issue an attack command.
  store.commit('game/SET_SELECTION', [worker.id]);
  const enemyUnitScreen = game.worldToScreen(enemyUnit.x, enemyUnit.y);
  game.commandMoveTo(enemyUnitScreen.x, enemyUnitScreen.y - 20);
  step(10);
  assert.equal(get(enemyUnit.id)?.hp, 40);

  // Right-clicking an allied building refuses friendly fire.
  store.commit('game/SET_SELECTION', [knight.id, archer.id]);
  const allyScreen = game.worldToScreen(allyBuilding.x, allyBuilding.y);
  game.commandMoveTo(allyScreen.x, allyScreen.y - 20);
  step(20);
  assert.equal(get(allyBuilding.id)?.hp, 300);

  // Right-click enemy unit with combat squad -> approaches and destroys enemy unit.
  game.commandMoveTo(enemyUnitScreen.x, enemyUnitScreen.y - 20);
  step(80);
  assert.equal(get(enemyUnit.id), undefined);

  // Right-click 3x3 enemy building -> both melee and ranged fighters attack and destroy it.
  const fortressCenter = game.worldToScreen(
    enemyFortress.x + (enemyFortress.sizeTiles - 1) / 2,
    enemyFortress.y + (enemyFortress.sizeTiles - 1) / 2,
  );
  game.commandMoveTo(fortressCenter.x, fortressCenter.y - 20);
  let sawProjectile = false;
  for (let i = 0; i < 120; i++) {
    step();
    if (state().combatVisuals.some((visual) => visual.kind === 'projectile')) {
      sawProjectile = true;
    }
  }
  assert.equal(get(enemyFortress.id), undefined);
  assert.equal(sawProjectile, true);
});

test('ranged harpoon boat can approach and damage a coastal enemy building across water', () => {
  const { store, game, enqueue, step, factionById, get } = setup();
  const player = factionById(1);
  const opponent = factionById(2);

  const boat = assignFaction(createUnit(-3, 0, player.color, 'water', {
    weapon: 'harpoon',
    strength: 25,
    attackSpeed: 1,
    maxHealth: 120,
    health: 120,
  }), player);
  const enemyHarbor = assignFaction(createBuilding(-3, -3, {
    name: 'Причал',
    color: opponent.color,
    maxHp: 200,
  }), opponent);

  enqueue({ type: 'ENTITY_ADDED', entity: boat });
  enqueue({ type: 'ENTITY_ADDED', entity: enemyHarbor });
  step();

  store.commit('game/SET_SELECTION', [boat.id]);
  const harborScreen = game.worldToScreen(enemyHarbor.x, enemyHarbor.y);
  game.commandMoveTo(harborScreen.x, harborScreen.y - 20);
  step(60);

  const damagedHarbor = get(enemyHarbor.id);
  assert.ok(damagedHarbor);
  assert.ok(damagedHarbor.hp < 200);
  assert.equal(getTerrainAt(get(boat.id)!.x, get(boat.id)!.y), 'water');
});

test('damage and attack speed accurately govern DPS and zero attackSpeed deals no damage', () => {
  const { enqueue, step, factionById, get } = setup();
  const player = factionById(1);
  const opponent = factionById(2);

  const fastAttacker = assignFaction(createUnit(-9, -8, player.color, 'land', {
    weapon: 'spear',
    strength: 10,
    attackSpeed: 2,
  }), player);
  const slowAttacker = assignFaction(createUnit(-2, -8, player.color, 'land', {
    weapon: 'spear',
    strength: 30,
    attackSpeed: 0.5,
  }), player);
  const immobileAttacker = assignFaction(createUnit(5, -8, player.color, 'land', {
    weapon: 'spear',
    strength: 50,
    attackSpeed: 0,
  }), player);

  // Verify attackDamage and strength stay linked via accessor.
  fastAttacker.attackDamage = 12;
  assert.equal(fastAttacker.strength, 12);

  const targetFast = assignFaction(
    createBuilding(-7, -8, { color: opponent.color, maxHp: 500 }),
    opponent,
  );
  const targetSlow = assignFaction(
    createBuilding(0, -8, { color: opponent.color, maxHp: 500 }),
    opponent,
  );
  const targetZero = assignFaction(
    createBuilding(7, -8, { color: opponent.color, maxHp: 500 }),
    opponent,
  );

  for (const entity of [
    fastAttacker,
    slowAttacker,
    immobileAttacker,
    targetFast,
    targetSlow,
    targetZero,
  ]) {
    enqueue({ type: 'ENTITY_ADDED', entity });
  }
  step();

  enqueue({ type: 'ATTACK_REQUESTED', entityId: fastAttacker.id, targetId: targetFast.id });
  enqueue({ type: 'ATTACK_REQUESTED', entityId: slowAttacker.id, targetId: targetSlow.id });
  enqueue({ type: 'ATTACK_REQUESTED', entityId: immobileAttacker.id, targetId: targetZero.id });

  // Simulate 2.5 seconds (50 frames * 0.05s):
  // fast (attackSpeed=2, period=0.5s, dmg=12) lands ~5 hits (60 dmg),
  // slow (attackSpeed=0.5, period=2.0s, dmg=30) lands 2 hits (60 dmg),
  // zero (attackSpeed=0) lands 0 hits!
  step(50, 0.05);

  const fastDamage = 500 - get(targetFast.id)!.hp;
  const slowDamage = 500 - get(targetSlow.id)!.hp;
  const zeroDamage = 500 - get(targetZero.id)!.hp;

  assert.equal(fastDamage % 12, 0);
  assert.ok(fastDamage >= 48 && fastDamage <= 60, `unexpected fast damage: ${fastDamage}`);
  assert.equal(slowDamage, 60);
  assert.equal(zeroDamage, 0);
});

test('three rival factions fight each other and respect non-transitive diplomacy', () => {
  const { state, enqueue, step, factionById, addFaction, get, setRelation } = setup();
  const thirdId = addFaction();
  step();
  // Clear auto-generated base so we can test isolated multi-group combat precisely.
  for (const entity of [...state().entities]) {
    enqueue({ type: 'ENTITY_REMOVED', entityId: entity.id });
  }
  step();

  const faction1 = factionById(1);
  const faction2 = factionById(2);
  const faction3 = factionById(thirdId);

  const u1 = assignFaction(createUnit(-6, -8, faction1.color, 'land', {
    weapon: 'spear', strength: 15, attackSpeed: 1, maxHealth: 200, health: 200,
  }), faction1);
  const u2 = assignFaction(createUnit(-5, -8, faction2.color, 'land', {
    weapon: 'spear', strength: 15, attackSpeed: 1, maxHealth: 200, health: 200,
  }), faction2);
  const u3 = assignFaction(createUnit(-4, -8, faction3.color, 'land', {
    weapon: 'spear', strength: 15, attackSpeed: 1, maxHealth: 200, health: 200,
  }), faction3);

  // Both faction 2 and faction 3 have isEnemy = true, yet they must be rivals with each other.
  assert.equal(
    isEnemy(u2, u3, { factions: state().factions, factionRelations: state().factionRelations }),
    true,
  );

  for (const unit of [u1, u2, u3]) {
    enqueue({ type: 'ENTITY_ADDED', entity: unit });
  }
  step();

  // Faction 2 attacks Faction 3 directly -> deals damage!
  enqueue({ type: 'ATTACK_REQUESTED', entityId: u2.id, targetId: u3.id });
  step(20);
  assert.ok(get(u3.id)!.hp < 200, 'faction 2 must damage rival faction 3');
  assert.ok(get(u2.id)!.hp < 200, 'faction 3 must retaliate against rival faction 2');

  // Sign non-transitive alliances: 1 <-> 2 allied, 2 <-> 3 allied, 1 <-> 3 still rival!
  setRelation(1, 2, 'allied');
  setRelation(2, thirdId, 'allied');
  step(5);
  const hp2AfterPeace = get(u2.id)!.hp;
  const hp3AfterPeace = get(u3.id)!.hp;

  // Faction 2 and Faction 3 must stop fighting each other immediately.
  enqueue({ type: 'ATTACK_REQUESTED', entityId: u2.id, targetId: u3.id });
  step(25);
  assert.equal(get(u2.id)!.hp, hp2AfterPeace);

  // Meanwhile, Faction 1 and Faction 3 remain rivals and STILL fight each other!
  enqueue({ type: 'ATTACK_REQUESTED', entityId: u1.id, targetId: u3.id });
  step(40);
  assert.ok(get(u3.id)!.hp < hp3AfterPeace, 'non-transitive rivals 1 and 3 must still fight');
});

test('rival non-player factions cannot board each other boats', () => {
  const { state, enqueue, step, factionById, addFaction, get } = setup();
  const thirdId = addFaction();
  step();
  for (const entity of [...state().entities]) {
    enqueue({ type: 'ENTITY_REMOVED', entityId: entity.id });
  }
  step();

  const faction2 = factionById(2);
  const faction3 = factionById(thirdId);
  const boat2 = assignFaction(createUnit(1, 0, faction2.color, 'water'), faction2);
  const soldier3 = assignFaction(createUnit(0, -2, faction3.color, 'land'), faction3);

  enqueue({ type: 'ENTITY_ADDED', entity: boat2 });
  enqueue({ type: 'ENTITY_ADDED', entity: soldier3 });
  step();

  enqueue({ type: 'BOARD_REQUESTED', entityId: soldier3.id, boatId: boat2.id });
  step(20);
  assert.equal((get(soldier3.id) as Unit | undefined)?.transportId, undefined);
});

test('multi-group victory and defeat consider units, buildings and alliances', () => {
  const { game, state, enqueue, step, factionById, addFaction, setRelation } = setup();
  const thirdId = addFaction();
  step();
  for (const entity of [...state().entities]) {
    enqueue({ type: 'ENTITY_REMOVED', entityId: entity.id });
  }
  step();

  const faction1 = factionById(1);
  const faction2 = factionById(2);
  const faction3 = factionById(thirdId);

  const playerBuilding = assignFaction(createBuilding(-8, -8, { color: faction1.color }), faction1);
  const rival2Unit = assignFaction(createUnit(8, 8, faction2.color), faction2);
  const rival3Building = assignFaction(createBuilding(8, -8, { color: faction3.color }), faction3);

  enqueue({ type: 'ENTITY_ADDED', entity: playerBuilding });
  enqueue({ type: 'ENTITY_ADDED', entity: rival2Unit });
  enqueue({ type: 'ENTITY_ADDED', entity: rival3Building });
  step();

  game.startScenario();
  game.evaluateOutcome();
  assert.equal(game.gameStatus.value, 'running');

  // Destroying rival 2 is not enough while rival 3 still has a standing building.
  enqueue({ type: 'ENTITY_REMOVED', entityId: rival2Unit.id });
  step();
  game.evaluateOutcome();
  assert.equal(game.gameStatus.value, 'running');

  // Allying with faction 3 leaves no living rivals -> player wins!
  setRelation(1, thirdId, 'allied');
  game.evaluateOutcome();
  assert.equal(game.gameStatus.value, 'won');

  // Restart with rival 3 hostile again; removing player's last building triggers defeat.
  setRelation(1, thirdId, 'rival');
  game.gameStatus.value = 'running';
  enqueue({ type: 'ENTITY_REMOVED', entityId: playerBuilding.id });
  step();
  game.evaluateOutcome();
  assert.equal(game.gameStatus.value, 'lost');
});

test('spawnFromBuilding refuses spawning into a completely blocked neighborhood', () => {
  const house = createBuilding(-12, -12, buildingType('house'));
  const entities: Entity[] = [house];
  // Fill every traversable land tile in the spawn search neighborhood.
  for (let x = -12; x <= -8; x++) {
    for (let y = -12; y <= -8; y++) {
      if (x === -12 && y === -12) continue;
      if (distanceFromBuildingFootprint(x, y, house) >= 0.8) {
        entities.push(createUnit(x, y, house.color));
      }
    }
  }
  assert.equal(spawnFromBuilding(entities, house, 'spear'), null);
});

test('SPAWN_REQUESTED rejects foreign enemy and allied buildings at frame level', () => {
  const { state, enqueue, step, factionById, addFaction, setRelation } = setup();
  const thirdId = addFaction();
  step();
  for (const entity of [...state().entities]) {
    enqueue({ type: 'ENTITY_REMOVED', entityId: entity.id });
  }
  step();

  const player = factionById(1);
  const opponent = factionById(2);
  const ally = factionById(thirdId);
  setRelation(player.id, ally.id, 'allied');

  const ownHouse = assignFaction(createBuilding(-10, -10, buildingType('house')), player);
  const enemyHouse = assignFaction(createBuilding(6, -10, buildingType('house')), opponent);
  const allyHouse = assignFaction(createBuilding(6, 6, buildingType('house')), ally);

  for (const building of [ownHouse, enemyHouse, allyHouse]) {
    enqueue({ type: 'ENTITY_ADDED', entity: building });
  }
  step();

  enqueue({ type: 'SPAWN_REQUESTED', buildingId: enemyHouse.id, weapon: 'spear' });
  enqueue({ type: 'SPAWN_REQUESTED', buildingId: enemyHouse.id, role: 'worker' });
  enqueue({ type: 'SPAWN_REQUESTED', buildingId: allyHouse.id, weapon: 'bow' });
  enqueue({ type: 'SPAWN_REQUESTED', buildingId: allyHouse.id, role: 'worker' });
  step();

  assert.equal(state().entities.filter((e) => e.kind === 'unit').length, 0);
  assert.equal(state().effects[enemyHouse.id]?.smoke ?? 0, 0);
  assert.equal(state().effects[allyHouse.id]?.smoke ?? 0, 0);

  enqueue({ type: 'SPAWN_REQUESTED', buildingId: ownHouse.id, weapon: 'spear' });
  step();

  const spawned = state().entities.filter((e): e is Unit => e.kind === 'unit');
  assert.equal(spawned.length, 1);
  assert.equal(spawned[0]!.producerId, ownHouse.id);
  assert.equal(spawned[0]!.factionId, player.id);
});

test('destroying a building before SPAWN_REQUESTED executes prevents recruitment', () => {
  const { state, enqueue, step, factionById, get } = setup();
  const player = factionById(1);
  const doomedByDamage = assignFaction(createBuilding(-10, -10, buildingType('house')), player);
  const doomedByRemoval = assignFaction(createBuilding(-6, -10, buildingType('house')), player);

  enqueue({ type: 'ENTITY_ADDED', entity: doomedByDamage });
  enqueue({ type: 'ENTITY_ADDED', entity: doomedByRemoval });
  step();

  enqueue({
    type: 'DAMAGE_REQUESTED',
    entityId: doomedByDamage.id,
    amount: doomedByDamage.maxHp,
  });
  enqueue({ type: 'SPAWN_REQUESTED', buildingId: doomedByDamage.id, weapon: 'spear' });

  enqueue({ type: 'ENTITY_REMOVED', entityId: doomedByRemoval.id });
  enqueue({ type: 'SPAWN_REQUESTED', buildingId: doomedByRemoval.id, role: 'worker' });
  step();

  assert.equal(get(doomedByDamage.id), undefined);
  assert.equal(get(doomedByRemoval.id), undefined);
  assert.equal(state().entities.filter((e) => e.kind === 'unit').length, 0);
});

test('becoming allied mid-swing cancels pending attack without dealing damage', () => {
  const { state, enqueue, step, factionById, get, setRelation } = setup();
  const player = factionById(1);
  const opponent = factionById(2);

  const attacker = assignFaction(createUnit(-6, -8, player.color, 'land', {
    weapon: 'spear',
    strength: 25,
    attackSpeed: 1,
    maxHealth: 100,
    health: 100,
  }), player);
  const target = assignFaction(createUnit(-5, -8, opponent.color, 'land', {
    weapon: 'spear',
    strength: 25,
    attackSpeed: 1,
    maxHealth: 100,
    health: 100,
  }), opponent);

  enqueue({ type: 'ENTITY_ADDED', entity: attacker });
  enqueue({ type: 'ENTITY_ADDED', entity: target });
  enqueue({ type: 'ATTACK_REQUESTED', entityId: attacker.id, targetId: target.id });
  // Period 1s -> windup 0.22s; two 0.05s frames leave the swing in progress.
  step(2, 0.05);

  assert.ok((state().effects[attacker.id]?.strike ?? 0) > 0);
  assert.equal(state().effects[attacker.id]?.engaged, true);
  assert.equal(get(target.id)?.hp, 100);
  assert.equal(get(attacker.id)?.hp, 100);

  setRelation(player.id, opponent.id, 'allied');
  step(25, 0.05);

  assert.equal(get(target.id)?.hp, 100);
  assert.equal(get(attacker.id)?.hp, 100);
  assert.equal(state().effects[attacker.id]?.strike ?? 0, 0);
  assert.equal(state().effects[attacker.id]?.engaged, false);
  assert.equal(get(attacker.id)?.activeCommand, null);
});

test('Shift-queued attack waits for current move order before engaging enemy', () => {
  const { store, game, enqueue, step, factionById, get } = setup();
  const player = factionById(1);
  const opponent = factionById(2);

  const knight = assignFaction(createUnit(-10, -8, player.color, 'land', {
    weapon: 'axe',
    strength: 25,
    attackSpeed: 2,
    maxHealth: 150,
    health: 150,
  }), player);
  const enemy = assignFaction(createUnit(-6, -8, opponent.color, 'land', {
    strength: 0,
    maxHealth: 40,
    health: 40,
  }), opponent);

  enqueue({ type: 'ENTITY_ADDED', entity: knight });
  enqueue({ type: 'ENTITY_ADDED', entity: enemy });
  step();

  store.commit('game/SET_SELECTION', [knight.id]);
  const waypointScreen = game.worldToScreen(-10, -4);
  game.commandMoveTo(waypointScreen.x, waypointScreen.y, false);
  step();

  const enemyScreen = game.worldToScreen(enemy.x, enemy.y);
  game.commandMoveTo(enemyScreen.x, enemyScreen.y - 20, true);
  step();

  const queuedKnight = get(knight.id) as Unit;
  assert.equal(queuedKnight.activeCommand?.type, 'MOVE');
  assert.equal(queuedKnight.commandsQueue.length, 1);
  assert.equal(queuedKnight.commandsQueue[0]?.type, 'ATTACK');
  assert.equal(queuedKnight.commandsQueue[0]?.targetId, enemy.id);
  assert.equal(get(enemy.id)?.hp, 40);

  let reachedWaypointBeforeCombat = false;
  for (let i = 0; i < 60; i++) {
    step();
    const current = get(knight.id) as Unit;
    if (Math.hypot(current.x + 10, current.y + 4) < 0.35) {
      assert.equal(get(enemy.id)?.hp, 40);
      reachedWaypointBeforeCombat = true;
      break;
    }
  }
  assert.equal(reachedWaypointBeforeCombat, true);

  step(120);
  assert.equal(get(enemy.id), undefined);
  assert.equal((get(knight.id) as Unit).commandsQueue.length, 0);
});

test('unknown and deleted faction IDs are neither enemies nor allies', () => {
  const { game, state, enqueue, step, factionById, addFaction, get } = setup();
  const removedId = addFaction();
  step();
  for (const entity of [...state().entities]) {
    enqueue({ type: 'ENTITY_REMOVED', entityId: entity.id });
  }
  step();

  const player = factionById(1);
  const removedFaction = factionById(removedId);
  game.removeFaction(removedId);
  step();

  const diplomacy = {
    factions: state().factions,
    factionRelations: state().factionRelations,
  };
  const playerUnit = assignFaction(createUnit(-8, -8, player.color), player);
  const removedUnit = assignFaction(createUnit(-7, -8, removedFaction.color), removedFaction);
  const unknownUnit = createUnit(-6, -8, '#94a3b8');
  unknownUnit.factionId = 999;
  const unknownBoat = createUnit(1, 0, '#94a3b8', 'water');
  unknownBoat.factionId = 999;

  for (const invalid of [-1, 0.5, Number.NaN, 999, removedId]) {
    const probe = createUnit(0, 0);
    probe.factionId = invalid;
    assert.equal(isEnemy(playerUnit, probe, diplomacy), false);
    assert.equal(isFriendly(playerUnit, probe, diplomacy), false);
    assert.equal(isEnemy(probe, removedUnit, diplomacy), false);
    assert.equal(isFriendly(probe, removedUnit, diplomacy), false);
  }

  for (const entity of [playerUnit, removedUnit, unknownUnit, unknownBoat]) {
    enqueue({ type: 'ENTITY_ADDED', entity });
  }
  step();

  enqueue({ type: 'ATTACK_REQUESTED', entityId: playerUnit.id, targetId: removedUnit.id });
  enqueue({ type: 'ATTACK_REQUESTED', entityId: playerUnit.id, targetId: unknownUnit.id });
  enqueue({ type: 'BOARD_REQUESTED', entityId: playerUnit.id, boatId: unknownBoat.id });
  step(20);

  assert.equal(get(removedUnit.id)?.hp, removedUnit.maxHp);
  assert.equal(get(unknownUnit.id)?.hp, unknownUnit.maxHp);
  assert.equal((get(playerUnit.id) as Unit).transportId, undefined);
});

test('initial relations are editable in editor but locked during gameplay', () => {
  const { game, factionById } = setup();
  assert.equal('setFactionRelation' in game, false);
  assert.equal(game.canConfigureRelations.value, true);

  game.updateFaction(2, { isEnemy: false });
  assert.equal(game.getRelation(1, 2), 'allied');
  assert.equal(factionById(2).isEnemy, false);

  game.updateFaction(2, { isEnemy: true });
  assert.equal(game.getRelation(1, 2), 'rival');
  assert.equal(factionById(2).isEnemy, true);

  game.startScenario();
  assert.equal(game.canConfigureRelations.value, false);
  game.updateFaction(2, { isEnemy: false });
  assert.equal(game.getRelation(1, 2), 'rival');
  assert.equal(factionById(2).isEnemy, true);

  game.togglePause();
  game.updateFaction(2, { isEnemy: false, name: 'Враг' });
  assert.equal(game.getRelation(1, 2), 'rival');
  assert.equal(factionById(2).name, 'Враг');
});

const addAll = (
  enqueue: (event: GameEventPayload) => void,
  items: Entity[],
) => {
  for (const entity of items) {
    enqueue({ type: 'ENTITY_ADDED', entity });
  }
};

const clearScene = (
  state: () => GameState,
  enqueue: (event: GameEventPayload) => void,
  step: () => void,
) => {
  for (const entity of [...state().entities]) {
    enqueue({ type: 'ENTITY_REMOVED', entityId: entity.id });
  }
  step();
};

const requireUnit = (
  get: (id: string) => Entity | undefined,
  id: string,
): Unit => {
  const entity = get(id);
  assert.ok(entity && entity.kind === 'unit');
  return entity;
};

const requireStock = (state: () => GameState, factionId: FactionId) => {
  const stock = state().nationResourceStocks[factionId];
  assert.ok(stock);
  return stock;
};

const withGameLoop = (
  ctx: ReturnType<typeof setup>,
  run: (tick: (frames?: number, stepMs?: number) => void) => void,
) => {
  let frame: FrameRequestCallback = () => {};
  const prevWindow = globalThis.window;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancel = globalThis.cancelAnimationFrame;

  Object.assign(globalThis, {
    window: new EventTarget(),
    requestAnimationFrame: (cb: FrameRequestCallback) => {
      frame = cb;
      return 1;
    },
    cancelAnimationFrame: () => {},
  });

  ctx.game.init();
  ctx.store.commit('game/CLEAR_ENTITIES');
  ctx.store.commit('game/CONFIGURE_RANDOM', () => 1);
  let now = 1000;
  const tick = (frames = 1, stepMs = 50) => {
    for (let i = 0; i < frames; i++) {
      now += stepMs;
      frame(now);
    }
  };

  try {
    run(tick);
  } finally {
    ctx.game.destroy();
    Object.assign(globalThis, {
      window: prevWindow,
      requestAnimationFrame: prevRaf,
      cancelAnimationFrame: prevCancel,
    });
  }
};

test('automatic combat stays inactive before scenario start and during pause', () => {
  const ctx = setup();
  const { game, enqueue, factionById, get } = ctx;
  const player = factionById(1);
  const opponent = factionById(2);
  const spearStats = {
    weapon: 'spear' as const,
    strength: 20,
    attackSpeed: 1,
    maxHealth: 100,
    health: 100,
  };

  const u1 = assignFaction(createUnit(-6, -8, player.color, 'land', spearStats), player);
  const u2 = assignFaction(createUnit(-5, -8, opponent.color, 'land', spearStats), opponent);

  withGameLoop(ctx, (tick) => {
    addAll(enqueue, [u1, u2]);
    tick(30);
    assert.equal(requireUnit(get, u1.id).hp, 100);
    assert.equal(requireUnit(get, u2.id).hp, 100);

    game.startScenario();
    assert.equal(game.canCommand.value, true);
    tick(30);
    const hp1BeforePause = requireUnit(get, u1.id).hp;
    const hp2BeforePause = requireUnit(get, u2.id).hp;
    assert.ok(hp1BeforePause < 100);
    assert.ok(hp2BeforePause < 100);

    game.togglePause();
    assert.equal(game.gameStatus.value, 'paused');
    assert.equal(game.canCommand.value, false);
    tick(30);
    assert.equal(requireUnit(get, u1.id).hp, hp1BeforePause);
    assert.equal(requireUnit(get, u2.id).hp, hp2BeforePause);
  });
});

test('recruitment blocks factionless buildings and forged factionId requests', () => {
  const { store, game, state, enqueue, step, factionById } = setup();
  const player = factionById(1);
  const opponent = factionById(2);

  const ownHouse = assignFaction(createBuilding(-10, -10, buildingType('house')), player);
  const enemyHouse = assignFaction(createBuilding(6, -10, buildingType('house')), opponent);
  const foreignHouse = createBuilding(6, -6, buildingType('house'));
  foreignHouse.groupId = 'enemy';

  addAll(enqueue, [ownHouse, enemyHouse, foreignHouse]);
  step();
  game.startScenario();

  store.commit('game/SET_SELECTION', [foreignHouse.id]);
  assert.equal(game.canControlSelectedBuilding.value, false);
  assert.equal(game.spawnUnit(), false);
  assert.equal(game.spawnWorker(), false);

  const playerWoodBefore = requireStock(state, player.id).wood;
  enqueue({ type: 'SPAWN_REQUESTED', buildingId: foreignHouse.id, weapon: 'spear' });
  enqueue({
    type: 'SPAWN_REQUESTED',
    buildingId: foreignHouse.id,
    weapon: 'spear',
    factionId: player.id,
  });
  enqueue({
    type: 'SPAWN_REQUESTED',
    buildingId: enemyHouse.id,
    weapon: 'spear',
    factionId: player.id,
  });
  enqueue({
    type: 'SPAWN_REQUESTED',
    buildingId: ownHouse.id,
    weapon: 'spear',
    factionId: opponent.id,
  });
  step();

  assert.equal(state().entities.filter((e) => e.kind === 'unit').length, 0);
  assert.equal(requireStock(state, player.id).wood, playerWoodBefore);

  // Passing opponent factionId for enemyHouse spawns only for opponent, never for player.
  enqueue({
    type: 'SPAWN_REQUESTED',
    buildingId: enemyHouse.id,
    weapon: 'spear',
    factionId: opponent.id,
  });
  step();

  const units = state().entities.filter((e): e is Unit => e.kind === 'unit');
  assert.equal(units.length, 1);
  assert.equal(units[0]?.factionId, opponent.id);
  assert.equal(requireStock(state, player.id).wood, playerWoodBefore);
});

test('breaking alliance cancels movement toward allied boat and frees reserved seat', () => {
  const { enqueue, step, factionById, get, setRelation } = setup();
  const player = factionById(1);
  const ally = factionById(2);
  setRelation(player.id, ally.id, 'allied');

  const boat = assignFaction(createUnit(1, 0, ally.color, 'water'), ally);
  const troops = [-7, -6, -5, -4].map((x) =>
    assignFaction(createUnit(x, -6, player.color, 'land'), player),
  );
  const ownSailor = assignFaction(createUnit(0, -2, ally.color, 'land'), ally);

  addAll(enqueue, [boat, ...troops, ownSailor]);
  step();

  for (const unit of troops) {
    enqueue({ type: 'BOARD_REQUESTED', entityId: unit.id, boatId: boat.id });
  }
  step(5);

  for (const unit of troops) {
    const current = requireUnit(get, unit.id);
    assert.equal(current.boardingTargetId, boat.id);
    assert.ok(current.path.length > 0);
  }

  // Boat is full (4 reserved seats), so another friendly unit cannot reserve a seat yet.
  enqueue({ type: 'BOARD_REQUESTED', entityId: ownSailor.id, boatId: boat.id });
  step();
  assert.equal(requireUnit(get, ownSailor.id).boardingTargetId, undefined);
  assert.equal(requireUnit(get, ownSailor.id).transportId, undefined);

  // Break alliance: boarding targets and movement paths are cleared immediately.
  setRelation(player.id, ally.id, 'rival');
  step();
  const stoppedPositions = troops.map((unit) => {
    const current = requireUnit(get, unit.id);
    assert.equal(current.boardingTargetId, undefined);
    assert.equal(current.path.length, 0);
    return { x: current.x, y: current.y };
  });

  step(10);
  troops.forEach((unit, index) => {
    const current = requireUnit(get, unit.id);
    const stopped = stoppedPositions[index];
    assert.ok(stopped);
    assert.equal(current.x, stopped.x);
    assert.equal(current.y, stopped.y);
  });

  // Freed seats allow the boat's own faction unit to board.
  enqueue({ type: 'BOARD_REQUESTED', entityId: ownSailor.id, boatId: boat.id });
  step(10);
  assert.equal(requireUnit(get, ownSailor.id).transportId, boat.id);
});

test('Shift-queued attack is skipped after diplomacy changes target to allied', () => {
  const {
    store,
    game,
    state,
    enqueue,
    step,
    factionById,
    addFaction,
    get,
    setRelation,
  } = setup();
  const thirdId = addFaction();
  step();
  clearScene(state, enqueue, step);

  const player = factionById(1);
  const second = factionById(2);
  const third = factionById(thirdId);

  const knight = assignFaction(createUnit(-10, -8, player.color, 'land', {
    weapon: 'axe',
    strength: 25,
    attackSpeed: 2,
    maxHealth: 150,
    health: 150,
  }), player);
  const formerEnemy = assignFaction(createUnit(-6, -8, second.color, 'land', {
    strength: 0,
    maxHealth: 60,
    health: 60,
  }), second);
  const remainingRival = assignFaction(createUnit(-6, -5, third.color, 'land', {
    strength: 0,
    maxHealth: 40,
    health: 40,
  }), third);

  addAll(enqueue, [knight, formerEnemy, remainingRival]);
  step();

  store.commit('game/SET_SELECTION', [knight.id]);
  const waypointScreen = game.worldToScreen(-10, -4);
  game.commandMoveTo(waypointScreen.x, waypointScreen.y, false);
  step();

  const formerScreen = game.worldToScreen(formerEnemy.x, formerEnemy.y);
  game.commandMoveTo(formerScreen.x, formerScreen.y - 20, true);
  const rivalScreen = game.worldToScreen(remainingRival.x, remainingRival.y);
  game.commandMoveTo(rivalScreen.x, rivalScreen.y - 20, true);
  step();

  setRelation(player.id, second.id, 'allied');
  step(160);

  assert.equal(get(formerEnemy.id)?.hp, 60);
  assert.equal(get(remainingRival.id), undefined);
});

test('other nations recruit on timer and respect resources and producer limit', () => {
  const ctx = setup();
  const { store, game, state, enqueue, step, factionById } = ctx;
  const player = factionById(1);
  const opponent = factionById(2);

  const ownHouse = assignFaction(createBuilding(-10, -10, buildingType('house')), player);
  const enemyHouse = assignFaction(createBuilding(6, -10, buildingType('house')), opponent);

  withGameLoop(ctx, (tick) => {
    store.replaceState({
      game: {
        ...state(),
        nationResourceStocks: {
          [player.id]: { wood: 200, stone: 100, ore: 100, gold: 100 },
          [opponent.id]: { wood: 200, stone: 100, ore: 100, gold: 100 },
        },
      },
    });
    addAll(enqueue, [ownHouse, enemyHouse]);
    tick();

    const playerWoodBefore = requireStock(state, player.id).wood;
    const enemyWoodBefore = requireStock(state, opponent.id).wood;

    // Before scenario starts, AI timer does not trigger recruitment.
    tick(70, 100);
    assert.equal(state().entities.filter((e) => e.kind === 'unit').length, 0);

    // Once running, AI recruitment timer spawns a unit after the interval.
    game.startScenario();
    tick(65, 100);

    const spawned = state().entities.filter(
      (e): e is Unit => e.kind === 'unit' && e.factionId === opponent.id,
    );
    assert.equal(spawned.length, 1);
    assert.equal(spawned[0]?.producerId, enemyHouse.id);
    assert.equal(requireStock(state, player.id).wood, playerWoodBefore);
    assert.ok(requireStock(state, opponent.id).wood < enemyWoodBefore);

    // Without resources, neither AI nor direct spawn can recruit.
    store.replaceState({
      game: {
        ...state(),
        nationResourceStocks: {
          ...state().nationResourceStocks,
          [opponent.id]: { wood: 0, stone: 0, ore: 0, gold: 0 },
        },
      },
    });
    game.recruitAiUnits();
    enqueue({
      type: 'SPAWN_REQUESTED',
      buildingId: enemyHouse.id,
      weapon: 'spear',
      factionId: opponent.id,
    });
    step();
    assert.equal(
      state().entities.filter((e) => e.kind === 'unit' && e.factionId === opponent.id).length,
      1,
    );

    // Reaching PRODUCER_LIMIT blocks further recruitment even with abundant resources.
    store.replaceState({
      game: {
        ...state(),
        nationResourceStocks: {
          ...state().nationResourceStocks,
          [opponent.id]: { wood: 10000, stone: 10000, ore: 10000, gold: 10000 },
        },
      },
    });
    for (let i = 1; i < PRODUCER_LIMIT; i++) {
      const unit = assignFaction(createUnit(-11 + (i % 10), 4 + Math.floor(i / 10), opponent.color),
        opponent);
      unit.producerId = enemyHouse.id;
      enqueue({ type: 'ENTITY_ADDED', entity: unit });
    }
    step();
    assert.equal(
      state().entities.filter((e) => e.kind === 'unit' && e.producerId === enemyHouse.id).length,
      PRODUCER_LIMIT,
    );

    game.recruitAiUnits();
    enqueue({
      type: 'SPAWN_REQUESTED',
      buildingId: enemyHouse.id,
      weapon: 'spear',
      factionId: opponent.id,
    });
    step();
    assert.equal(
      state().entities.filter((e) => e.kind === 'unit' && e.producerId === enemyHouse.id).length,
      PRODUCER_LIMIT,
    );
  });
});

test('character characteristics persist through JSON round-trip restoration', () => {
  const unit = createUnit(-4, -4, '#3b82f6', 'land', {
    weapon: 'crossbow',
    strength: 27,
    attackSpeed: 0.55,
    movementSpeed: 2.1,
    health: 75,
    maxHealth: 90,
  });

  const saved = JSON.parse(JSON.stringify(unit)) as Unit;
  const restored = restoreEntityCharacteristics(saved);

  assert.equal(restored.weapon, 'crossbow');
  assert.equal(restored.hp, 75);
  assert.equal(restored.maxHp, 90);
  assert.equal(restored.strength, 27);
  assert.equal(restored.attackSpeed, 0.55);
  assert.equal(restored.speed, 2.1);

  restored.health = 50;
  restored.movementSpeed = 3.2;
  restored.attackDamage = 33;
  assert.equal(restored.hp, 50);
  assert.equal(restored.speed, 3.2);
  assert.equal(restored.strength, 33);
});
