
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from 'vuex';

import game from '../../src/store/game';
import { createUnit } from '../../src/game/entities/entities';

const createTestGame = () => {
  const store = createStore({
    strict: true,
    modules: { game },
  });

  const first = createUnit(-8, -8);
  const second = createUnit(-6, -8);
  const third = createUnit(-4, -8);

  for (const entity of [first, second, third]) {
    store.commit('game/ENQUEUE_EVENT', {
      type: 'ENTITY_ADDED',
      entity,
    });
  }

  store.commit('game/PROCESS_FRAME', 0);

  const select = (ids: string[]) => {
    store.commit('game/SET_SELECTION', ids);
  };

  const selectedIds = (): string[] =>
    store.getters['game/selectedEntities'].map(
      (entity: { id: string }) => entity.id,
    );

  return {
    first,
    second,
    third,
    select,
    selectedIds,
  };
};

test('selects a single entity through Vuex mutation', () => {
  const { first, select, selectedIds } = createTestGame();

  select([first.id]);

  assert.deepEqual(selectedIds(), [first.id]);
});

test('selects multiple entities through Vuex mutation', () => {
  const {
    first,
    second,
    select,
    selectedIds,
  } = createTestGame();

  select([first.id, second.id]);

  assert.deepEqual(
    selectedIds(),
    [first.id, second.id],
  );
});

test('new selection replaces the previous selection', () => {
  const {
    first,
    second,
    third,
    select,
    selectedIds,
  } = createTestGame();

  select([first.id, second.id]);
  select([third.id]);

  assert.deepEqual(selectedIds(), [third.id]);
});

test('empty selection deselects all entities', () => {
  const { first, select, selectedIds } = createTestGame();

  select([first.id]);
  select([]);

  assert.deepEqual(selectedIds(), []);
});

test('selection ignores unknown entity identifiers', () => {
  const { first, select, selectedIds } = createTestGame();

  select([first.id, 'unknown-entity']);

  assert.deepEqual(selectedIds(), [first.id]);
});
