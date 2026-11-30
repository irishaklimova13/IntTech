import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from 'vuex';
import { useRtsGame } from '../../src/composables/useRtsGame';
import {
  createBuilding,
  createUnit,
} from '../../src/game/entities/entities';
import gameModule, { type GameState } from '../../src/store/game';

test('health and movement aliases remain linked to legacy fields', () => {
  const unit = createUnit(0, 0, '#dc2626');
  const building = createBuilding(0, 0, {
    health: 700,
    maxHealth: 600,
  });

  assert.equal(unit.maxHealth, 80);
  unit.health = 40;
  unit.movementSpeed = 3;
  assert.equal(unit.hp, 40);
  assert.equal(unit.speed, 3);

  assert.equal(building.health, 600);
  building.maxHealth = 500;
  assert.equal(building.hp, 500);
  assert.equal(building.maxHp, 500);
});

test('a selected unit can self-destruct through the game event pipeline', () => {
  const store = createStore({ modules: { game: gameModule } });
  const unit = createUnit(0, 0);
  unit.isSelected = true;

  store.commit('game/ENQUEUE_EVENT', {
    type: 'ENTITY_ADDED',
    entity: unit,
  });
  store.commit('game/PROCESS_FRAME', 0);

  const game = useRtsGame(Math.random, store);
  assert.equal(game.selfDestruct(unit.id), true);
  store.commit('game/PROCESS_FRAME', 0);

  const state = (store.state as { game: GameState }).game;
  assert.equal(state.entities.some((entity) => entity.id === unit.id), false);
});
