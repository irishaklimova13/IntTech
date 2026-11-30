
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { findPath } from '../../src/game/movement/pathfinding';

const isOutsideMap = (x: number, y: number): boolean =>
  Math.abs(x) > 5 || Math.abs(y) > 5;

test('finds a direct path on free terrain', () => {
  const path = findPath(0, 0, 3, 0, isOutsideMap);

  assert.deepEqual(path, [{ x: 3, y: 0 }]);
});

test('preserves exact destination coordinates', () => {
  const path = findPath(0, 0, 2.3, 1.2, isOutsideMap);

  assert.deepEqual(path, [{ x: 2.3, y: 1.2 }]);
});

test('finds an alternative destination when target is blocked', () => {
  const isBlocked = (x: number, y: number): boolean =>
    isOutsideMap(x, y) || (x === 3 && y === 0);

  const path = findPath(0, 0, 3, 0, isBlocked);

  assert.ok(path.length > 0);

  const destination = path[path.length - 1]!;

  assert.equal(isBlocked(destination.x, destination.y), false);
});

test('does not cut diagonally through blocked corners', () => {
  const isBlocked = (x: number, y: number): boolean =>
    isOutsideMap(x, y) ||
    (x === 1 && y === 0) ||
    (x === 0 && y === 1);

  const path = findPath(0, 0, 1, 1, isBlocked);

  assert.ok(path.length > 1, 'Path must avoid blocked corners');

  assert.deepEqual(
    path[path.length - 1],
    { x: 1, y: 1 },
  );
});

test('returns an empty path for an unreachable target', () => {
  const isBlocked = (x: number, y: number): boolean =>
    isOutsideMap(x, y) || x === 1;

  const path = findPath(0, 0, 3, 0, isBlocked);

  assert.deepEqual(path, []);
});

test('preserves movement inside the current tile', () => {
  const path = findPath(0, 0, 0.3, 0.2, isOutsideMap);

  assert.deepEqual(path, [{ x: 0.3, y: 0.2 }]);
});

test('preserves a clear segment near an obstacle corner', () => {
  const isBlocked = (x: number, y: number): boolean =>
    isOutsideMap(x, y) || (x === 0 && y === 1);

  const path = findPath(0, 0, 1, 0.9, isBlocked);

  assert.deepEqual(path, [{ x: 1, y: 0.9 }]);
});
