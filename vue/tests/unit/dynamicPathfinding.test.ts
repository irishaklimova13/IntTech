
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { createMap } from '../../src/game/map/mapModel';
import {
  canTraverseTerrain,
  isInsideMap,
  resetActiveMap,
  setActiveMap,
} from '../../src/game/map/terrain';
import {
  findPath,
  type Point,
} from '../../src/game/movement/pathfinding';

afterEach(() => {
  resetActiveMap();
});

const isLandBlocked = (x: number, y: number): boolean =>
  !canTraverseTerrain(x, y, 'land');

const expectDestination = (
  path: Point[],
  x: number,
  y: number,
): void => {
  assert.ok(path.length > 0);
  assert.deepEqual(path[path.length - 1], { x, y });

  for (const point of path) {
    assert.ok(isInsideMap(point.x, point.y));
    assert.equal(isLandBlocked(point.x, point.y), false);
  }
};

test('pathfinding works on a small 5x5 map', () => {
  setActiveMap(createMap(1));

  const path = findPath(-2, -2, 2, 2, isLandBlocked);

  expectDestination(path, 2, 2);
});

test('pathfinding works beyond the original map bounds', () => {
  setActiveMap(createMap(10));

  const path = findPath(15, 15, 20, 20, isLandBlocked);

  expectDestination(path, 20, 20);
});

test('pathfinding supports routes longer than 20 tiles', () => {
  setActiveMap(createMap(10));

  const path = findPath(-24, 0, 24, 0, isLandBlocked);

  expectDestination(path, 24, 0);
});

test('land units find a route around water obstacles', () => {
  const map = createMap(3);

  for (const tile of map.tiles) {
    if (tile.x === 0 && Math.abs(tile.y) <= 3) {
      tile.terrain = 'water';
    }
  }

  setActiveMap(map);

  const path = findPath(-4, 0, 4, 0, isLandBlocked);

  expectDestination(path, 4, 0);
  assert.ok(path.length > 1);
  assert.ok(path.some(point => Math.abs(point.y) > 3));
});

test('land units can cross a river using a custom bridge', () => {
  const map = createMap(3);

  for (const tile of map.tiles) {
    if (tile.x === 0) {
      tile.terrain = 'water';
    }
  }

  map.bridges.push({ x: 0, y: 0 });
  setActiveMap(map);

  const path = findPath(-4, 0, 4, 0, isLandBlocked);

  assert.deepEqual(path, [{ x: 4, y: 0 }]);
});

test('pathfinding does not return destinations outside the map', () => {
  setActiveMap(createMap(2));

  const path = findPath(0, 0, 6, 0, isLandBlocked);

  assert.ok(path.length > 0);

  for (const point of path) {
    assert.ok(isInsideMap(point.x, point.y));
    assert.equal(isLandBlocked(point.x, point.y), false);
  }
});

test('pathfinding finds an alternative to a blocked target', () => {
  const map = createMap(4);

  for (const tile of map.tiles) {
    if (tile.x === 5 && tile.y === 5) {
      tile.terrain = 'water';
    }
  }

  setActiveMap(map);

  const path = findPath(0, 0, 5, 5, isLandBlocked);

  assert.ok(path.length > 0);

  const destination = path[path.length - 1]!;

  assert.notDeepEqual(destination, { x: 5, y: 5 });
  assert.equal(isLandBlocked(destination.x, destination.y), false);
});

test('land units cannot cross a river without a bridge', () => {
  const map = createMap(3);

  for (const tile of map.tiles) {
    if (tile.x === 0) {
      tile.terrain = 'water';
    }
  }

  setActiveMap(map);

  const path = findPath(-4, 0, 4, 0, isLandBlocked);

  assert.deepEqual(path, []);
});
