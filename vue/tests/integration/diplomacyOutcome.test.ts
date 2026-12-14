
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from 'vuex';
import { useRtsGame } from '../../src/composables/useRtsGame';
import { createUnit } from '../../src/game/entities/entities';
import { assignFaction } from '../../src/game/nations/factions';
import type { FactionId } from '../../src/game/nations/types';
import gameModule, { type GameState } from '../../src/store/game';

const setup = () => {
  const store = createStore({
    strict: true,
    modules: { game: gameModule },
  });

  const game = useRtsGame(() => 1, store);
  const state = (store.state as { game: GameState }).game;

  const player = state.playerFactionId;
  const opponent = state.factions.find(
    (faction) => faction.id !== player,
  )?.id;

  assert.ok(opponent !== undefined);

  const frame = () => {
    store.commit('game/PROCESS_FRAME', {
      deltaSeconds: 0,
      autoCombat: false,
    });
  };

  const removeEntity = (entityId: string) => {
    store.commit('game/ENQUEUE_EVENT', {
      type: 'ENTITY_REMOVED',
      entityId,
    });
  };

  const addThirdFaction = () => {
    const id = game.addFaction();

    assert.ok(id !== undefined);

    frame();

    for (const entity of [...state.entities]) {
      removeEntity(entity.id);
    }

    frame();

    return id;
  };

  const addFighter = (
    factionId: FactionId,
    x: number,
    y: number,
    strength: number,
  ) => {
    const faction = state.factions.find(
      (item) => item.id === factionId,
    );

    assert.ok(faction);

    const unit = assignFaction(
      createUnit(x, y, faction.color, 'land', {
        weapon: 'spear',
        strength,
        attackSpeed: 1,
        health: 100,
        maxHealth: 100,
      }),
      faction,
    );

    store.commit('game/ENQUEUE_EVENT', {
      type: 'ENTITY_ADDED',
      entity: unit,
    });

    return unit;
  };

  const getEntity = (id: string) =>
    state.entities.find((entity) => entity.id === id);

  const start = () => {
    frame();
    game.startScenario();
    frame();
    game.evaluateOutcome();

    assert.equal(game.gameStatus.value, 'running');
  };

  const request = (recipientId: FactionId) => {
    store.commit('game/ENQUEUE_EVENT', {
      type: 'ALLIANCE_REQUESTED',
      proposerId: player,
      recipientId,
    });

    frame();
    game.evaluateOutcome();
  };

  const declareRivalry = (recipientId: FactionId) => {
    store.commit('game/ENQUEUE_EVENT', {
      type: 'RIVALRY_DECLARED',
      proposerId: player,
      recipientId,
    });

    frame();
    game.evaluateOutcome();
  };

  return {
    game,
    state,
    player,
    opponent,
    frame,
    removeEntity,
    addThirdFaction,
    addFighter,
    getEntity,
    start,
    request,
    declareRivalry,
  };
};

test('alliance with one rival does not end a three-faction game', () => {
  const {
    game, player, opponent, addThirdFaction,
    addFighter, start, request,
  } = setup();

  const third = addThirdFaction();

  addFighter(player, -6, -8, 30);
  addFighter(opponent, -5, -8, 10);
  addFighter(third, -4, -8, 10);

  start();
  request(opponent);

  assert.equal(game.getRelation(player, opponent), 'allied');
  assert.equal(game.getRelation(player, third), 'rival');
  assert.equal(game.gameStatus.value, 'running');
});

test('alliance with the last rival results in victory', () => {
  const {
    game, player, opponent, addFighter,
    getEntity, start, request,
  } = setup();

  const ownUnit = addFighter(player, -6, -8, 30);
  const rivalUnit = addFighter(opponent, -5, -8, 10);

  start();
  request(opponent);

  assert.equal(game.getRelation(player, opponent), 'allied');
  assert.equal(game.gameStatus.value, 'won');

  assert.equal(
    game.gameMessage.value,
    'Победа! На поле не осталось действующих противников.',
  );

  assert.ok(getEntity(ownUnit.id));
  assert.ok(getEntity(rivalUnit.id));
});

test('a rejected alliance does not end the game', () => {
  const {
    game, state, player, opponent,
    addFighter, start, request,
  } = setup();

  addFighter(player, -6, -8, 10);
  addFighter(opponent, -5, -8, 30);

  start();
  request(opponent);

  assert.equal(game.getRelation(player, opponent), 'rival');
  assert.equal(game.gameStatus.value, 'running');
  assert.match(state.diplomacyMessage, /Союз отклонён/);
});

test('living allies do not prevent player defeat', () => {
  const {
    game, state, player, opponent, addThirdFaction,
    addFighter, getEntity, start, request,
    removeEntity, frame,
  } = setup();

  const third = addThirdFaction();

  addFighter(player, -6, -8, 30);
  const allyUnit = addFighter(opponent, -5, -8, 10);
  const rivalUnit = addFighter(third, -4, -8, 10);

  start();
  request(opponent);

  assert.equal(game.getRelation(player, opponent), 'allied');
  assert.equal(game.gameStatus.value, 'running');

  for (const entity of [...state.entities]) {
    if (entity.factionId === player) {
      removeEntity(entity.id);
    }
  }

  frame();
  game.evaluateOutcome();

  assert.equal(game.gameStatus.value, 'lost');
  assert.ok(getEntity(allyUnit.id));
  assert.ok(getEntity(rivalUnit.id));
});

test('breaking an alliance restores rivalry during gameplay', () => {
  const {
    game, player, opponent, addThirdFaction,
    addFighter, start, request, declareRivalry,
  } = setup();

  const third = addThirdFaction();

  addFighter(player, -6, -8, 30);
  addFighter(opponent, -5, -8, 10);
  addFighter(third, -4, -8, 10);

  start();
  request(opponent);

  assert.equal(game.getRelation(player, opponent), 'allied');
  assert.equal(game.gameStatus.value, 'running');

  declareRivalry(opponent);

  assert.equal(game.getRelation(player, opponent), 'rival');
  assert.equal(game.getRelation(opponent, player), 'rival');
  assert.equal(game.getRelation(player, third), 'rival');
  assert.equal(game.gameStatus.value, 'running');
});
