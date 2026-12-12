
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { createMap } from '../../src/game/map/mapModel';

import {
  createDefaultMap,
  getActiveMap,
  setActiveMap,
  resetActiveMap,
  getMapBounds,
  getMapTiles,
  getTerrainAt,
  isInsideMap,
  isBridgeTile,
  canTraverseTerrain,
  findNearestTerrainTile,
} from '../../src/game/map/terrain';

afterEach(() => {
  resetActiveMap();
});

test('default map preserves river and bridges', () => {
  const map = createDefaultMap();

  assert.equal(map.size, 25);
  assert.equal(map.tiles.length, 625);
  assert.ok(map.bridges.length > 0);
  assert.equal(getTerrainAt(0, 0), 'water');
  assert.equal(isBridgeTile(-6, -1), true);
});

test('terrain functions use the active map size', () => {
  setActiveMap(createMap(2));

  assert.equal(getActiveMap().size, 10);
  assert.equal(getMapTiles().length, 100);

  assert.deepEqual(getMapBounds(), {
    minX: -5,
    maxX: 4,
    minY: -5,
    maxY: 4,
  });

  assert.equal(isInsideMap(4, 4), true);
  assert.equal(isInsideMap(5, 0), false);
  assert.equal(getTerrainAt(5, 0), null);
});

test('custom map supports coordinates beyond old bounds', () => {
  setActiveMap(createMap(10));

  assert.equal(getMapTiles().length, 2500);
  assert.equal(isInsideMap(20, 20), true);
  assert.equal(getTerrainAt(20, 20), 'land');
  assert.equal(canTraverseTerrain(20, 20, 'land'), true);
});

test('terrain changes affect movement restrictions', () => {
  const map = createMap(3);

  const tile = map.tiles.find(
    tile => tile.x === 0 && tile.y === 0,
  );

  assert.ok(tile);
  tile.terrain = 'water';

  setActiveMap(map);

  assert.equal(getTerrainAt(0, 0), 'water');
  assert.equal(canTraverseTerrain(0, 0, 'land'), false);
  assert.equal(canTraverseTerrain(0, 0, 'water'), true);
});

test('custom bridges allow both movement types', () => {
  const map = createMap(3, 'water');

  map.bridges.push({ x: 0, y: 0 });

  setActiveMap(map);

  assert.equal(isBridgeTile(0, 0), true);
  assert.equal(canTraverseTerrain(0, 0, 'land'), true);
  assert.equal(canTraverseTerrain(0, 0, 'water'), true);
  assert.equal(canTraverseTerrain(1, 0, 'land'), false);
});

test('terrain search works beyond the old search radius', () => {
  const map = createMap(10, 'water');

  const tile = map.tiles.find(
    tile => tile.x === 24 && tile.y === 24,
  );

  assert.ok(tile);
  tile.terrain = 'land';

  setActiveMap(map);

  assert.deepEqual(
    findNearestTerrainTile(-25, -25, 'land'),
    { x: 24, y: 24 },
  );
});

test('terrain search returns null without suitable tiles', () => {
  setActiveMap(createMap(2, 'water'));

  assert.equal(
    findNearestTerrainTile(0, 0, 'land'),
    null,
  );
});

test('reset restores the standard map', () => {
  setActiveMap(createMap(2));

  assert.equal(getMapTiles().length, 100);

  resetActiveMap();

  assert.equal(getMapTiles().length, 625);
  assert.equal(getTerrainAt(0, 0), 'water');
  assert.equal(isBridgeTile(-6, -1), true);
});

test('returned map tiles do not mutate active terrain', () => {
  setActiveMap(createMap(2));

  const tiles = getMapTiles();

  tiles[0]!.terrain = 'water';

  assert.equal(getTerrainAt(-5, -5), 'land');
});
