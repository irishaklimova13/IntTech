import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from 'vuex';
import { useRtsGame } from '../../src/composables/useRtsGame';
import { BUILDING_TYPES } from '../../src/game/entities/buildings';
import { createBuilding, createUnit } from '../../src/game/entities/entities';
import gameModule, { type GameState } from '../../src/store/game';

const createGame = () => {
  const store = createStore({ modules: { game: gameModule } });
  const state = (store.state as { game: GameState }).game;
  Object.assign(state.nationResourceStocks[state.playerFactionId]!, {
    wood: 10000, stone: 10000, ore: 10000, gold: 10000,
  });
  return {
    game: useRtsGame(Math.random, store),
    processFrame: () => store.commit('game/PROCESS_FRAME', 0),
    state: () => (store.state as { game: GameState }).game,
  };
};

test('navigation building types place square footprints from 1x1 to 3x3', () => {
  const { game, processFrame, state } = createGame();

  const positions = [
    { x: -12, y: -12 },
    { x: -9, y: -12 },
    { x: -5, y: -12 },
    { x: -12, y: -8 },
  ];

  const expectedSizes: Record<string, number> = {
    house: 1,
    workshop: 2,
    fortress: 3,
    warehouse: 2,
  };

  BUILDING_TYPES.forEach((type, index) => {
    const position = positions[index]!;

    assert.ok(position);

    assert.equal(
      game.canPlaceBuilding(type, position.x, position.y),
      true,
    );

    const building = game.placeBuilding(
      type,
      position.x,
      position.y,
    );

  if (!building) {
    throw new Error('Building was not created');
  }

    processFrame();

    assert.equal(building.sizeTiles, expectedSizes[type.id]);
    assert.equal(building.maxHealth, type.maxHp);
  });

  const buildings = state().entities.filter((entity) =>
    entity.kind === 'building');

  assert.equal(buildings.length, BUILDING_TYPES.length);
});

test('building placement rejects water, map edges, buildings and units', () => {
  const { game, processFrame } = createGame();
  const house = BUILDING_TYPES[0]!;
  const fortress = BUILDING_TYPES[2]!;
  const existingBuilding = createBuilding(-10, -10, fortress);
  const unit = createUnit(-6, -10);

  game.placeBuilding(fortress, existingBuilding.x, existingBuilding.y);
  processFrame();
  game.entities.value.push(unit);

  assert.equal(game.canPlaceBuilding(house, 0, 0), false);
  assert.equal(game.canPlaceBuilding(fortress, 11, 11), false);
  assert.equal(game.canPlaceBuilding(house, -10, -10), false);
  assert.equal(game.canPlaceBuilding(house, unit.x, unit.y), false);
});
