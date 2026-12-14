import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  createUnit,
  createBuilding,
} from '../../src/game/entities/entities';

import { createMap } from '../../src/game/map/mapModel';

import {
  calculateVisibility,
  createVisibilityMap,
  getTileIndex,
  getTileVisibility,
  getVisionRadius,
  isEntityVisible,
  isTileVisible,
  TileVisibility,
} from '../../src/game/map/visibility';

test('visibility map supports different map sizes', () => {
  for (const sections of [1, 2, 5, 10]) {
    const map = createMap(sections);
    const visibility = createVisibilityMap(map);

    assert.equal(visibility.length, map.size * map.size);
  }
});

test('new visibility map contains only unknown tiles', () => {
  const map = createMap(5);
  const visibility = createVisibilityMap(map);

  assert.ok(
    visibility.every((value) => value === TileVisibility.Unknown),
  );
});

test('tile index respects map boundaries', () => {
  const map = createMap(2);
  const { minX, minY, maxX, maxY } = map.bounds;

  assert.equal(getTileIndex(map, minX, minY), 0);
  assert.equal(getTileIndex(map, maxX, maxY), map.size ** 2 - 1);
});

test('coordinates outside the map return invalid index', () => {
  const map = createMap(5);
  const { minX, minY, maxX, maxY } = map.bounds;

  assert.equal(getTileIndex(map, minX - 1, minY), -1);
  assert.equal(getTileIndex(map, maxX + 1, maxY), -1);
  assert.equal(getTileIndex(map, minX, minY - 1), -1);
  assert.equal(getTileIndex(map, maxX, maxY + 1), -1);
});

test('invalid coordinates are rejected', () => {
  const map = createMap(5);

  assert.equal(getTileIndex(map, NaN, 0), -1);
  assert.equal(getTileIndex(map, Infinity, 0), -1);
});

test('visible tile is recognized correctly', () => {
  const map = createMap(5);
  const visibility = createVisibilityMap(map);
  const index = getTileIndex(map, 0, 0);

  visibility[index] = TileVisibility.Visible;

  assert.equal(
    getTileVisibility(map, visibility, 0, 0),
    TileVisibility.Visible,
  );

  assert.equal(isTileVisible(map, visibility, 0, 0), true);
});

test('explored tile is not currently visible', () => {
  const map = createMap(5);
  const visibility = createVisibilityMap(map);
  const index = getTileIndex(map, 0, 0);

  visibility[index] = TileVisibility.Explored;

  assert.equal(isTileVisible(map, visibility, 0, 0), false);
});

test('visibility maps are independent', () => {
  const map = createMap(5);
  const first = createVisibilityMap(map);
  const second = createVisibilityMap(map);

  first[0] = TileVisibility.Visible;

  assert.equal(second[0], TileVisibility.Unknown);
});

test('unit reveals tiles within its vision radius', () => {
  const map = createMap(5);
  const unit = createUnit(0, 0);
  unit.factionId = 1;

  const visibility = calculateVisibility(map, [unit], 1);

  assert.equal(isTileVisible(map, visibility, 0, 0), true);
  assert.equal(isTileVisible(map, visibility, 5, 0), true);
  assert.equal(isTileVisible(map, visibility, 6, 0), false);
  assert.equal(isTileVisible(map, visibility, 5, 5), false);
});

test('unit movement changes the visible area', () => {
  const map = createMap(5);
  const unit = createUnit(-8, 0);
  unit.factionId = 1;

  const before = calculateVisibility(map, [unit], 1);

  unit.x = 8;

  const after = calculateVisibility(map, [unit], 1);

  assert.equal(isTileVisible(map, before, -8, 0), true);
  assert.equal(isTileVisible(map, after, -8, 0), false);
  assert.equal(isTileVisible(map, after, 8, 0), true);
});

test('factions have separate visible areas', () => {
  const map = createMap(5);
  const first = createUnit(-8, 0);
  const second = createUnit(8, 0);

  first.factionId = 1;
  second.factionId = 2;

  const entities = [first, second];

  const firstView = calculateVisibility(map, entities, 1);
  const secondView = calculateVisibility(map, entities, 2);

  assert.equal(isEntityVisible(map, firstView, first), true);
  assert.equal(isEntityVisible(map, firstView, second), false);
  assert.equal(isEntityVisible(map, secondView, first), false);
  assert.equal(isEntityVisible(map, secondView, second), true);
});

test('removed unit no longer reveals tiles', () => {
  const map = createMap(5);
  const unit = createUnit(0, 0);
  unit.factionId = 1;

  const before = calculateVisibility(map, [unit], 1);
  const after = calculateVisibility(map, [], 1);

  assert.equal(isTileVisible(map, before, 0, 0), true);
  assert.equal(isTileVisible(map, after, 0, 0), false);
});

test('unit vision respects map boundaries', () => {
  const map = createMap(1);
  const unit = createUnit(map.bounds.minX, map.bounds.minY);
  unit.factionId = 1;

  const visibility = calculateVisibility(map, [unit], 1);

  assert.equal(visibility.length, map.size ** 2);

  assert.equal(
    isTileVisible(
      map,
      visibility,
      map.bounds.minX,
      map.bounds.minY,
    ),
    true,
  );

  assert.equal(
    isTileVisible(
      map,
      visibility,
      map.bounds.minX - 1,
      map.bounds.minY,
    ),
    false,
  );
});

test('building reveals its surrounding area', () => {
  const map = createMap(5);
  const building = createBuilding(0, 0, 'blue');
  building.factionId = 1;

  const visibility = calculateVisibility(map, [building], 1);

  assert.ok(getVisionRadius(building) > 0);
  assert.equal(isEntityVisible(map, visibility, building), true);
  assert.equal(isTileVisible(map, visibility, 1, 0), true);
});

test('multiple units combine their visible areas', () => {
  const map = createMap(5);
  const first = createUnit(-8, 0);
  const second = createUnit(8, 0);

  first.factionId = 1;
  second.factionId = 1;

  const visibility = calculateVisibility(
    map,
    [first, second],
    1,
  );

  assert.equal(isTileVisible(map, visibility, -8, 0), true);
  assert.equal(isTileVisible(map, visibility, 8, 0), true);
  assert.equal(isTileVisible(map, visibility, 0, 0), false);
});

test('building is visible when only its corner is revealed', () => {
  const map = createMap(5);
  const visibility = createVisibilityMap(map);

  const building = createBuilding(0, 0, {
    sizeTiles: 3,
  });

  visibility[getTileIndex(map, 2, 2)] = TileVisibility.Visible;

  assert.equal(isTileVisible(map, visibility, 0, 0), false);
  assert.equal(isEntityVisible(map, visibility, building), true);
});