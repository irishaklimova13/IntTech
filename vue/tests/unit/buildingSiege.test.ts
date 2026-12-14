import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { canReachTarget } from '../../src/game/combat/attackPositions';
import { createUnitActions } from '../../src/game/combat/unitActions';
import {
  createBuilding,
  createUnit,
  type Building,
  type Entity,
  type Unit,
} from '../../src/game/entities/entities';
import { createMap } from '../../src/game/map/mapModel';
import type { WeaponType } from '../../src/game/combat/weapons';
import { resetActiveMap, setActiveMap, terrainRegion } from '../../src/game/map/terrain';

const CAMP_HEALTH = 500;

// Regions and routes are read from the active map, so every test draws its own island.
const drawMap = (isLand: (x: number, y: number) => boolean, sections = 3): void => {
  const map = createMap(sections, 'water');

  for (const tile of map.tiles) {
    tile.terrain = isLand(tile.x, tile.y) ? 'land' : 'water';
  }

  setActiveMap(map);
};

const openGround = (): void => drawMap(() => true, 5);

const islandAndMainland = (causeway: boolean): void => drawMap((x, y) =>
  x <= 0 || (x >= 3 && Math.abs(y) <= 1) || (causeway && y === 0 && x <= 3));

const fighter = (x: number, y: number, color: string, weapon: WeaponType = 'spear'): Unit => {
  const unit = createUnit(x, y, color, 'land', {
    strength: 20,
    attackSpeed: 1,
    maxHealth: 400,
    health: 400,
  });
  unit.weapon = weapon;
  unit.attackRange = weapon === 'bow' ? 4.5 : 1.2;
  return unit;
};

const camp = (x: number, y: number, color = 'red', sizeTiles = 1): Building =>
  createBuilding(x, y, { color, sizeTiles, maxHp: CAMP_HEALTH });

const simulate = (
  actions: ReturnType<typeof createUnitActions>,
  entities: Entity[],
  seconds: number,
) => {
  for (let step = 0; step < seconds / 0.05; step++) {
    actions.tick(0.05);

    for (const entity of entities) {
      const next = entity.path[0];
      if (!next) {
        continue;
      }

      const dx = next.x - entity.x;
      const dy = next.y - entity.y;
      const distance = Math.hypot(dx, dy);
      const stepLength = entity.speed * 0.05;

      if (distance <= stepLength) {
        entity.x = next.x;
        entity.y = next.y;
        entity.path.shift();
      } else {
        entity.x += (dx / distance) * stepLength;
        entity.y += (dy / distance) * stepLength;
      }
    }
  }
};

const actionsFor = (entities: Entity[]) =>
  createUnitActions(entities, {}, undefined, () => 1);

afterEach(() => {
  resetActiveMap();
});

test('terrain regions join walkable ground and refuse disconnected ground', () => {
  islandAndMainland(false);
  const mainland = terrainRegion(-1, 0, 'land');
  const island = terrainRegion(4, 0, 'land');

  assert.ok(mainland >= 0 && island >= 0);
  assert.notEqual(mainland, island, 'water separates the two regions');
  assert.ok(terrainRegion(4, 7, 'water') >= 0);
  assert.equal(terrainRegion(4, 7, 'land'), -1, 'a water tile is not walkable ground');
  assert.equal(terrainRegion(-20, 0, 'land'), -1, 'a tile off the map has no region');

  islandAndMainland(true);
  assert.equal(
    terrainRegion(-1, 0, 'land'),
    terrainRegion(4, 0, 'land'),
    'a one tile causeway connects both shores for pathfinding',
  );

  drawMap((x, y) => (x <= 0 && y === 0) || (x === 1 && y === 1));
  assert.notEqual(
    terrainRegion(0, 0, 'land'),
    terrainRegion(1, 1, 'land'),
    'a corner touch is not a road: routes never cut corners',
  );
});

test('a camp is reachable from where the fighter stands, across water it is not', () => {
  islandAndMainland(false);
  const archer = fighter(0, 0, 'blue', 'bow');
  const islandCamp = camp(4, 0);
  const entities: Entity[] = [archer, islandCamp];

  assert.equal(canReachTarget(archer, islandCamp, entities), true,
    'the archer strikes from his own ground: no route is needed');

  const spearman = fighter(-1, 0, 'blue');
  assert.equal(canReachTarget(spearman, islandCamp, entities), false);

  islandAndMainland(true);
  assert.equal(canReachTarget(spearman, islandCamp, entities), true,
    'the same camp becomes a target once a causeway exists');
});

test('a rival across the water is no rival unless a weapon reaches him', () => {
  islandAndMainland(false);
  const spearman = fighter(-1, 0, 'blue');
  const islandFighter = fighter(4, 0, 'red');
  const archer = fighter(0, 0, 'blue', 'bow');
  const entities: Entity[] = [spearman, islandFighter, archer];

  assert.equal(canReachTarget(spearman, islandFighter, entities), false,
    'a fighter the spearman can never walk up to is not a target at all');

  assert.equal(canReachTarget(archer, islandFighter, entities), true,
    'the same rival is a target for a bow that reaches him from the shore');

  islandAndMainland(true);
  assert.equal(canReachTarget(spearman, islandFighter, entities), true,
    'a causeway puts him back on the target list');
});

test('a rival sharing the ground is accepted without a route search', () => {
  openGround();
  const archer = fighter(0, 0, 'blue', 'bow');
  const caged = fighter(4, 0, 'red');
  // Walls on all four sides leave no attack position, yet both fighters stand on one
  // region: the answer is left to the fight, which abandons such a target on its own.
  const entities: Entity[] = [
    archer, caged,
    camp(3, 0, 'red'), camp(5, 0, 'red'), camp(4, 1, 'red'), camp(4, -1, 'red'),
  ];

  assert.equal(canReachTarget(archer, caged, entities), true,
    'a soldier is judged by the map region, never by a search per rival');
});

test('a wall in the line of shot makes a camp unreachable for a lone archer', () => {
  islandAndMainland(false);
  const archer = fighter(0, 0, 'blue', 'bow');
  const islandCamp = camp(4, 0);
  const entities: Entity[] = [archer, islandCamp];

  assert.equal(canReachTarget(archer, islandCamp, entities), true);

  entities.push(camp(2, 0, 'red'));
  assert.equal(canReachTarget(archer, islandCamp, entities), false,
    'the shot is blocked and every attack position lies across the water');
});

test('soldiers are fought before a closer camp', () => {
  openGround();
  const soldier = fighter(0, 0, 'blue');
  const nearer = camp(2, 0);
  const enemy = fighter(2, 1, 'red');
  enemy.strength = 0;
  const entities: Entity[] = [soldier, nearer, enemy];

  simulate(actionsFor(entities), entities, 2);

  assert.ok(enemy.hp < 400, 'the fighter engages the soldier');
  assert.equal(nearer.hp, CAMP_HEALTH, 'no road to a camp is walked while a soldier lives');
});

test('idle fighters storm the nearest camp when nobody guards it', () => {
  openGround();
  const soldier = fighter(0, 0, 'blue');
  const enemyCamp = camp(3, 0);
  const entities: Entity[] = [soldier, enemyCamp];

  simulate(actionsFor(entities), entities, 3);

  assert.ok(enemyCamp.hp < CAMP_HEALTH);
  assert.equal(soldier.hp, 400);
});

test('an unassailable camp is stepped over for one the fighters can storm', () => {
  drawMap((x, y) => x <= 0 || (x >= 2 && Math.abs(y) <= 2));
  const soldier = fighter(0, 0, 'blue');
  const temptingCamp = camp(2, 0);
  const stormableCamp = camp(-3, -2);
  const entities: Entity[] = [soldier, temptingCamp, stormableCamp];
  const actions = actionsFor(entities);

  simulate(actions, entities, 4);

  assert.ok(stormableCamp.hp < CAMP_HEALTH, 'the reachable camp is attacked');
  assert.equal(temptingCamp.hp, CAMP_HEALTH, 'the island camp is never besieged');
  assert.ok(terrainRegion(soldier.x, soldier.y, 'land') >= 0, 'the fighter stays on land');
});

test('the pursuit limit of a big camp is measured to its wall, not its anchor corner', () => {
  openGround();
  const defender = fighter(8, 8, 'blue');
  const fortress = camp(4, 4, 'red', 3);
  const entities: Entity[] = [defender, fortress];
  const actions = actionsFor(entities);

  simulate(actions, entities, 3);

  assert.ok(actions.isAttacking(defender.id), 'the fighter keeps hammering the wall');
  assert.ok(fortress.hp < CAMP_HEALTH);
});

test('a fighter holding ground attacks a camp in reach and never leaves his tile', () => {
  openGround();
  const guard = fighter(0, 0, 'blue');
  const nearbyCamp = camp(1, 0);
  const entities: Entity[] = [guard, nearbyCamp];
  const actions = actionsFor(entities);
  actions.hold(guard);

  simulate(actions, entities, 2);

  assert.ok(nearbyCamp.hp < CAMP_HEALTH, 'a camp within reach of the weapon is a target');
  assert.deepEqual({ x: guard.x, y: guard.y }, { x: 0, y: 0 });
  assert.equal(guard.path.length, 0);
});

test('a fighter holding ground ignores a camp beyond his weapons', () => {
  openGround();
  const guard = fighter(0, 0, 'blue');
  const distantCamp = camp(3, 0);
  const entities: Entity[] = [guard, distantCamp];
  const actions = actionsFor(entities);
  actions.hold(guard);

  simulate(actions, entities, 3);

  assert.equal(distantCamp.hp, CAMP_HEALTH);
  assert.deepEqual({ x: guard.x, y: guard.y }, { x: 0, y: 0 });
  assert.equal(actions.isAttacking(guard.id), false);
});
