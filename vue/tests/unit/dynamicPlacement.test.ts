
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Entity } from '../../src/game/entities/entities';
import { createMap } from '../../src/game/map/mapModel';
import {
  canTraverseTerrain,
  getTerrainAt,
  isInsideMap,
  resetActiveMap,
  setActiveMap,
} from '../../src/game/map/terrain';
import { canAddEntity } from '../../src/game/movement/collision';
import {
  findFactionBase,
  findFactionUnit,
} from '../../src/game/nations/placement';
import type { Faction } from '../../src/game/nations/types';

const faction: Faction = {
  id: 3,
  name: 'Test faction',
  color: '#22c55e',
  isEnemy: false,
};

afterEach(() => {
  resetActiveMap();
});

const expectValidBase = (base: Entity[] | null): Entity[] => {
  assert.ok(base);
  assert.equal(base.length, 4);

  const buildings = base.filter(entity => entity.kind === 'building');
  const units = base.filter(entity => entity.kind === 'unit');

  assert.equal(buildings.length, 2);
  assert.equal(units.length, 2);

  for (const entity of base) {
    assert.ok(isInsideMap(entity.x, entity.y));
    assert.equal(entity.factionId, faction.id);

    if (entity.kind === 'building') {
      assert.equal(getTerrainAt(entity.x, entity.y), 'land');
    } else {
      assert.ok(
        canTraverseTerrain(entity.x, entity.y, entity.movementType),
      );
    }

    const others: Entity[] = base.filter(item => item.id !== entity.id);
    assert.ok(canAddEntity(entity, others));
  }

  return base;
};

test('faction base fits the standard map', () => {
  resetActiveMap();
  expectValidBase(findFactionBase(faction, []));
});

test('faction base fits a small 5x5 map', () => {
  setActiveMap(createMap(1));
  expectValidBase(findFactionBase(faction, []));
});

test('faction base fits a large 50x50 map', () => {
  setActiveMap(createMap(10));

  const base = expectValidBase(findFactionBase(faction, []));

  assert.ok(
    base.some(entity =>
      Math.abs(entity.x) > 12 || Math.abs(entity.y) > 12,
    ),
  );
});

test('faction base cannot be placed on a water-only map', () => {
  setActiveMap(createMap(2, 'water'));

  assert.equal(findFactionBase(faction, []), null);
});

test('multiple faction bases do not overlap on a custom map', () => {
  setActiveMap(createMap(4));

  const first = expectValidBase(findFactionBase(faction, []));
  const second = expectValidBase(findFactionBase(faction, first));
  const third = expectValidBase(
    findFactionBase(faction, [...first, ...second]),
  );

  const entities = [...first, ...second, ...third];

  assert.equal(entities.length, 12);

  for (const entity of entities) {
    const others = entities.filter(item => item.id !== entity.id);
    assert.ok(canAddEntity(entity, others));
  }
});

test('faction unit can be placed beyond the original map bounds', () => {
  setActiveMap(createMap(10));

  const unit = findFactionUnit(
    faction,
    { x: 20, y: 20 },
    [],
  );

  assert.ok(unit);
  assert.equal(unit.x, 20);
  assert.equal(unit.y, 20);
  assert.equal(unit.factionId, faction.id);
  assert.ok(isInsideMap(unit.x, unit.y));
});
