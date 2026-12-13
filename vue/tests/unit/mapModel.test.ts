
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createMap,
  createMapBounds,
  isValidSectionCount,
  isPointInsideBounds,
} from '../../src/game/map/mapModel';

test('default map contains 25 by 25 tiles', () => {
  const map = createMap();

  assert.equal(map.sections, 5);
  assert.equal(map.sectionSize, 5);
  assert.equal(map.size, 25);
  assert.equal(map.tiles.length, 625);

  assert.deepEqual(map.bounds, {
    minX: -12,
    maxX: 12,
    minY: -12,
    maxY: 12,
  });
});

test('maps support different section counts', () => {
  for (const sections of [1, 2, 3, 5, 10]) {
    const map = createMap(sections);
    const size = sections * 5;

    assert.equal(map.size, size);
    assert.equal(map.tiles.length, size ** 2);
    assert.equal(map.bounds.maxX - map.bounds.minX + 1, size);
    assert.equal(map.bounds.maxY - map.bounds.minY + 1, size);
  }
});

test('invalid section counts are rejected', () => {
  for (const sections of [-1, 0, 1.5, 11, NaN, Infinity]) {
    assert.equal(isValidSectionCount(sections), false);
    assert.throws(() => createMap(sections), RangeError);
  }

  assert.equal(isValidSectionCount(1), true);
  assert.equal(isValidSectionCount(10), true);
});

test('even map sizes have correct bounds', () => {
  assert.deepEqual(createMapBounds(10), {
    minX: -5,
    maxX: 4,
    minY: -5,
    maxY: 4,
  });
});

test('map boundaries reject outside coordinates', () => {
  const { bounds } = createMap(2);

  assert.equal(isPointInsideBounds(-5, -5, bounds), true);
  assert.equal(isPointInsideBounds(4, 4, bounds), true);
  assert.equal(isPointInsideBounds(5, 0, bounds), false);
  assert.equal(isPointInsideBounds(-6, 0, bounds), false);
  assert.equal(isPointInsideBounds(0, 5, bounds), false);
  assert.equal(isPointInsideBounds(0, -6, bounds), false);
  assert.equal(isPointInsideBounds(NaN, 0, bounds), false);
});

test('maps support land and water terrain', () => {
  const landMap = createMap(2);
  const waterMap = createMap(2, 'water');

  assert.ok(landMap.tiles.every(tile => tile.terrain === 'land'));
  assert.ok(waterMap.tiles.every(tile => tile.terrain === 'water'));
  assert.equal(landMap.bridges.length, 0);
});

test('map tiles have unique coordinates within bounds', () => {
  const map = createMap(3);

  const keys = new Set(
    map.tiles.map(tile => `${tile.x}:${tile.y}`),
  );

  assert.equal(keys.size, map.tiles.length);

  assert.ok(map.tiles.every(tile =>
    isPointInsideBounds(tile.x, tile.y, map.bounds),
  ));
});

test('separately created maps are independent', () => {
  const first = createMap(2);
  const second = createMap(2);

  first.tiles[0]!.terrain = 'water';

  assert.equal(second.tiles[0]!.terrain, 'land');
});
