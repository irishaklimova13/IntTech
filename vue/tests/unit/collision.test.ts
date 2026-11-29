import { resolveEntityCollisions } from '../../src/game/movement/collision';

import {
  buildingFootprintsOverlap,
  distanceFromBuildingFootprint,
} from '../../src/game/entities/buildings';

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createUnit,
  createBuilding,
  type Entity,
} from '../../src/game/entities/entities';

import { advanceFrame } from '../../src/game/core/frame';
import type { GameEvent } from '../../src/store/game';

const addEntities = (
  current: Entity[],
  additions: Entity[],
): Entity[] => {
  const events: GameEvent[] = additions.map((entity, index) => ({
    id: index + 1,
    type: 'ENTITY_ADDED',
    entity,
  }));

  return advanceFrame(current, events, 0);
};

test('rejects units added at the same position', () => {
  const first = createUnit(-8, -8);
  const second = createUnit(-8, -8);

  const entities = addEntities([], [first, second]);

  assert.equal(entities.length, 1);
  assert.equal(entities[0]?.id, first.id);
});

test('rejects a unit inside a 3x3 building', () => {
  const building = createBuilding(-8, -8, {
    sizeTiles: 3,
  });

  const unit = createUnit(-6, -6);

  const entities = addEntities([building], [unit]);

  assert.equal(entities.length, 1);
  assert.equal(entities[0]?.id, building.id);
});

test('rejects a building placed over a unit', () => {
  const unit = createUnit(-6, -6);

  const building = createBuilding(-8, -8, {
    sizeTiles: 3,
  });

  const entities = addEntities([unit], [building]);

  assert.equal(entities.length, 1);
  assert.equal(entities[0]?.id, unit.id);
});

test('rejects overlapping buildings of different sizes', () => {
  const fortress = createBuilding(-8, -8, {
    sizeTiles: 3,
  });

  const workshop = createBuilding(-6, -7, {
    sizeTiles: 2,
  });

  const entities = addEntities([], [fortress, workshop]);

  assert.equal(entities.length, 1);
  assert.equal(entities[0]?.id, fortress.id);
});

test('accepts entities at separate valid positions', () => {
  const building = createBuilding(-8, -8, {
    sizeTiles: 3,
  });

  const first = createUnit(-4, -8);
  const second = createUnit(-4, -6);

  const entities = addEntities([], [
    building,
    first,
    second,
  ]);

  assert.equal(entities.length, 3);

  assert.deepEqual(
    entities.map((entity) => entity.id),
    [building.id, first.id, second.id],
  );
});


test('resolves a collision between two units', () => {
  const first = createUnit(-8, -8);
  const second = createUnit(-8, -8);

  resolveEntityCollisions([first, second]);

  const distance = Math.hypot(
    first.x - second.x,
    first.y - second.y,
  );

  assert.ok(distance >= 0.7999);
});

test('resolves a unit collision with a large building', () => {
  const building = createBuilding(-8, -8, {
    sizeTiles: 3,
  });

  const unit = createUnit(-6, -6);

  resolveEntityCollisions([building, unit]);

  const distance = distanceFromBuildingFootprint(
    unit.x,
    unit.y,
    building,
  );

  assert.ok(distance >= 0.7999);
});

test('resolves overlapping building footprints', () => {
  const fortress = createBuilding(-8, -8, {
    sizeTiles: 3,
  });

  const workshop = createBuilding(-6, -7, {
    sizeTiles: 2,
  });

  resolveEntityCollisions([fortress, workshop]);

  assert.equal(
    buildingFootprintsOverlap(fortress, workshop),
    false,
  );
});


test('mass movement preserves collision constraints', () => {
  const building = createBuilding(-1, -8, {
    sizeTiles: 3,
  });

  const units = Array.from({ length: 20 }, (_, index) => {
    const fromLeft = index < 10;
    const position = index % 10;

    const x = fromLeft
      ? -10 + Math.floor(position / 5)
      : 9 + Math.floor(position / 5);

    const y = -10 + position % 5;

    const unit = createUnit(x, y);

    unit.path = [{
      x: -x,
      y,
    }];

    return unit;
  });

  let entities: Entity[] = [building, ...units];

  for (let frame = 0; frame < 600; frame++) {
    entities = advanceFrame(entities, [], 0.05);

    const activeUnits = entities.filter(
      (entity) => entity.kind === 'unit',
    );

    assert.equal(activeUnits.length, 20);

    for (let i = 0; i < activeUnits.length; i++) {
      const first = activeUnits[i]!;

      const buildingDistance = distanceFromBuildingFootprint(
        first.x,
        first.y,
        building,
      );

      assert.ok(
        buildingDistance >= 0.7999,
        `Unit intersects building at frame ${frame}`,
      );

      for (let j = i + 1; j < activeUnits.length; j++) {
        const second = activeUnits[j]!;

        const distance = Math.hypot(
          first.x - second.x,
          first.y - second.y,
        );

        assert.ok(
          distance >= 0.7999,
          `Units overlap at frame ${frame}`,
        );
      }
    }
  }

  assert.ok(
    entities.some((entity) => {
      const initial = units.find((unit) => unit.id === entity.id);

      return initial &&
        Math.hypot(
          entity.x - initial.x,
          entity.y - initial.y,
        ) > 1;
    }),
    'Units must actually move',
  );
});