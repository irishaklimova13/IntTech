import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  createUnit,
  createBuilding,
} from '../../src/game/entities/entities';

import { createMap } from '../../src/game/map/mapModel';

import {
  createMapMemory,
  updateMapMemory,
} from '../../src/game/map/mapMemory';

import {
  createVisibilityMap,
  getTileIndex,
  getTileVisibility,
  TileVisibility,
} from '../../src/game/map/visibility';

test('new map memory contains only unknown tiles', () => {
  const map = createMap(5);
  const memory = createMapMemory(map);

  assert.equal(memory.tiles.length, map.size ** 2);
  assert.ok(
    memory.tiles.every((value) => value === TileVisibility.Unknown),
  );
  assert.deepEqual(memory.buildings, {});
});

test('visible tiles become known to the faction', () => {
  const map = createMap(5);
  const memory = createMapMemory(map);
  const visibility = createVisibilityMap(map);

  visibility[getTileIndex(map, 0, 0)] = TileVisibility.Visible;

  const updated = updateMapMemory(map, memory, visibility, []);

  assert.equal(
    getTileVisibility(map, updated.tiles, 0, 0),
    TileVisibility.Visible,
  );
});

test('previously visible tiles become explored', () => {
  const map = createMap(5);
  const memory = createMapMemory(map);
  const index = getTileIndex(map, 0, 0);

  memory.tiles[index] = TileVisibility.Visible;

  const visibility = createVisibilityMap(map);
  const updated = updateMapMemory(map, memory, visibility, []);

  assert.equal(updated.tiles[index], TileVisibility.Explored);
});

test('explored tiles remain in memory', () => {
  const map = createMap(5);
  const memory = createMapMemory(map);
  const index = getTileIndex(map, 0, 0);

  memory.tiles[index] = TileVisibility.Explored;

  const visibility = createVisibilityMap(map);
  const updated = updateMapMemory(map, memory, visibility, []);

  assert.equal(updated.tiles[index], TileVisibility.Explored);
});

test('explored tiles can become visible again', () => {
  const map = createMap(5);
  const memory = createMapMemory(map);
  const visibility = createVisibilityMap(map);
  const index = getTileIndex(map, 0, 0);

  memory.tiles[index] = TileVisibility.Explored;
  visibility[index] = TileVisibility.Visible;

  const updated = updateMapMemory(map, memory, visibility, []);

  assert.equal(updated.tiles[index], TileVisibility.Visible);
});

test('unknown tiles remain unknown outside visibility', () => {
  const map = createMap(5);
  const memory = createMapMemory(map);
  const visibility = createVisibilityMap(map);

  const updated = updateMapMemory(map, memory, visibility, []);

  assert.ok(
    updated.tiles.every((value) => value === TileVisibility.Unknown),
  );
});

test('map memory update does not mutate previous memory', () => {
  const map = createMap(5);
  const memory = createMapMemory(map);
  const visibility = createVisibilityMap(map);
  const index = getTileIndex(map, 0, 0);

  visibility[index] = TileVisibility.Visible;

  const updated = updateMapMemory(map, memory, visibility, []);

  assert.equal(memory.tiles[index], TileVisibility.Unknown);
  assert.equal(updated.tiles[index], TileVisibility.Visible);
  assert.notEqual(updated.tiles, memory.tiles);
});

test('different factions have independent map memory', () => {
  const map = createMap(5);
  const first = createMapMemory(map);
  const second = createMapMemory(map);

  first.tiles[0] = TileVisibility.Visible;

  assert.equal(second.tiles[0], TileVisibility.Unknown);
  assert.notEqual(first.buildings, second.buildings);
});

test('visible building is stored in map memory', () => {
  const map = createMap(5);
  const memory = createMapMemory(map);
  const visibility = createVisibilityMap(map);
  const building = createBuilding(0, 0, 'red');

  visibility[getTileIndex(map, 0, 0)] = TileVisibility.Visible;

  const updated = updateMapMemory(
    map,
    memory,
    visibility,
    [building],
  );

  const remembered = updated.buildings[building.id];

  assert.ok(remembered);
  assert.equal(remembered.id, building.id);
  assert.equal(remembered.x, building.x);
  assert.equal(remembered.y, building.y);
  assert.equal(remembered.typeId, building.typeId);
});

test('hidden building remains in map memory', () => {
  const map = createMap(5);
  const memory = createMapMemory(map);
  const visibility = createVisibilityMap(map);
  const building = createBuilding(0, 0, 'red');

  visibility[getTileIndex(map, 0, 0)] = TileVisibility.Visible;

  const discovered = updateMapMemory(
    map,
    memory,
    visibility,
    [building],
  );

  const hidden = updateMapMemory(
    map,
    discovered,
    createVisibilityMap(map),
    [building],
  );

  assert.ok(hidden.buildings[building.id]);

  assert.deepEqual(
    hidden.buildings[building.id],
    discovered.buildings[building.id],
  );
});

test('destroyed hidden building remains remembered', () => {
  const map = createMap(5);
  const memory = createMapMemory(map);
  const visibility = createVisibilityMap(map);
  const building = createBuilding(0, 0, 'red');

  visibility[getTileIndex(map, 0, 0)] = TileVisibility.Visible;

  const discovered = updateMapMemory(
    map,
    memory,
    visibility,
    [building],
  );

  const updated = updateMapMemory(
    map,
    discovered,
    createVisibilityMap(map),
    [],
  );

  assert.ok(updated.buildings[building.id]);
});

test('destroyed building is forgotten when its location is visible', () => {
  const map = createMap(5);
  const memory = createMapMemory(map);
  const visibility = createVisibilityMap(map);
  const building = createBuilding(0, 0, 'red');

  visibility[getTileIndex(map, 0, 0)] = TileVisibility.Visible;

  const discovered = updateMapMemory(
    map,
    memory,
    visibility,
    [building],
  );

  const updated = updateMapMemory(
    map,
    discovered,
    visibility,
    [],
  );

  assert.equal(updated.buildings[building.id], undefined);
});

test('new hidden building is not added to memory', () => {
  const map = createMap(5);
  const memory = createMapMemory(map);
  const visibility = createVisibilityMap(map);
  const building = createBuilding(8, 8, 'red');

  const updated = updateMapMemory(
    map,
    memory,
    visibility,
    [building],
  );

  assert.equal(updated.buildings[building.id], undefined);
});

test('units are not stored in building memory', () => {
  const map = createMap(5);
  const memory = createMapMemory(map);
  const visibility = createVisibilityMap(map);
  const unit = createUnit(0, 0, 'red');

  visibility[getTileIndex(map, 0, 0)] = TileVisibility.Visible;

  const updated = updateMapMemory(
    map,
    memory,
    visibility,
    [unit],
  );

  assert.deepEqual(updated.buildings, {});
});

test('remembered building is independent of the original entity', () => {
  const map = createMap(5);
  const memory = createMapMemory(map);
  const visibility = createVisibilityMap(map);
  const building = createBuilding(0, 0, 'red');

  visibility[getTileIndex(map, 0, 0)] = TileVisibility.Visible;

  const updated = updateMapMemory(
    map,
    memory,
    visibility,
    [building],
  );

  const remembered = updated.buildings[building.id];

  assert.ok(remembered);

  building.x = 8;
  building.y = 8;

  assert.equal(remembered.x, 0);
  assert.equal(remembered.y, 0);
});

test('large building is remembered when its corner is visible', () => {
  const map = createMap(5);
  const memory = createMapMemory(map);
  const visibility = createVisibilityMap(map);

  const building = createBuilding(0, 0, {
    sizeTiles: 3,
  });

  visibility[getTileIndex(map, 2, 2)] = TileVisibility.Visible;

  const updated = updateMapMemory(
    map,
    memory,
    visibility,
    [building],
  );

  const remembered = updated.buildings[building.id];

  assert.ok(remembered);
  assert.equal(remembered.sizeTiles, 3);
  assert.equal(remembered.x, 0);
  assert.equal(remembered.y, 0);
});