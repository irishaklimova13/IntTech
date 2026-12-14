
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from 'vuex';
import { useRtsGame } from '../../src/composables/useRtsGame';
import { createUnit } from '../../src/game/entities/entities';
import { assignFaction } from '../../src/game/nations/factions';
import { getFactionRelation } from '../../src/game/diplomacy/relations';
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

  const get = (first: FactionId, second: FactionId) =>
    getFactionRelation(
      state.factionRelations,
      state.factions,
      first,
      second,
    );

  const request = (
    proposerId: FactionId,
    recipientId: FactionId,
  ) => {
    store.commit('game/ENQUEUE_EVENT', {
      type: 'ALLIANCE_REQUESTED',
      proposerId,
      recipientId,
    });
  };

  const declareRivalry = (
    proposerId: FactionId,
    recipientId: FactionId,
  ) => {
    store.commit('game/ENQUEUE_EVENT', {
      type: 'RIVALRY_DECLARED',
      proposerId,
      recipientId,
    });
  };

  const frame = () => {
    store.commit('game/PROCESS_FRAME', {
      deltaSeconds: 0,
      autoCombat: false,
    });
  };

  const addThirdFaction = () => {
    const id = game.addFaction();
    assert.ok(id !== undefined);

    frame();

    for (const entity of [...state.entities]) {
      store.commit('game/ENQUEUE_EVENT', {
        type: 'ENTITY_REMOVED',
        entityId: entity.id,
      });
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

  const step = (frames = 1) => {
    for (let i = 0; i < frames; i++) {
      store.commit('game/PROCESS_FRAME', {
        deltaSeconds: 0.05,
        autoCombat: false,
      });
    }
  };

  return {
    store,
    game,
    state,
    player,
    opponent,
    get,
    request,
    declareRivalry,
    frame,
    addThirdFaction,
    addFighter,
    getEntity,
    step,
  };
};

test('alliance request waits for frame processing', () => {
  const {
    state, player, opponent, get, request, frame,
  } = setup();

  request(player, opponent);

  assert.equal(get(player, opponent), 'rival');
  assert.equal(state.diplomacyMessage, '');
  assert.equal(state.events.length, 1);

  frame();

  assert.equal(get(player, opponent), 'allied');
  assert.equal(state.events.length, 0);
});

test('accepted alliance changes relations symmetrically', () => {
  const {
    player, opponent, get, request, frame,
  } = setup();

  request(player, opponent);
  frame();

  assert.equal(get(player, opponent), 'allied');
  assert.equal(get(opponent, player), 'allied');
});

test('accepted alliance updates legacy faction status', () => {
  const {
    state, player, opponent, request, frame,
  } = setup();

  request(player, opponent);
  frame();

  const faction = state.factions.find(
    (item) => item.id === opponent,
  );

  assert.equal(faction?.isEnemy, false);
});

test('rivalry does not require recipient approval', () => {
  const {
    player, opponent, get,
    request, declareRivalry, frame,
  } = setup();

  request(player, opponent);
  frame();

  assert.equal(get(player, opponent), 'allied');

  declareRivalry(player, opponent);
  frame();

  assert.equal(get(player, opponent), 'rival');
  assert.equal(get(opponent, player), 'rival');
});

test('invalid request preserves faction relations', () => {
  const {
    state, player, request, frame,
  } = setup();

  const before = { ...state.factionRelations };

  request(player, 999);
  frame();

  assert.deepEqual(state.factionRelations, before);
  assert.match(state.diplomacyMessage, /Некорректный/);
});

test('a faction cannot declare rivalry against itself', () => {
  const {
    state, player, get, declareRivalry, frame,
  } = setup();

  const before = { ...state.factionRelations };

  declareRivalry(player, player);
  frame();

  assert.equal(get(player, player), 'allied');
  assert.deepEqual(state.factionRelations, before);
});

test('alliance result is reported to the store', () => {
  const {
    state, player, opponent, request, frame,
  } = setup();

  request(player, opponent);
  frame();

  assert.match(state.diplomacyMessage, /Союз принят/);
});

test('full reset clears the diplomacy message', async () => {
  const {
    store, state, player, opponent, request, frame,
  } = setup();

  request(player, opponent);
  frame();

  assert.notEqual(state.diplomacyMessage, '');

  await store.dispatch('game/clear');

  assert.equal(state.diplomacyMessage, '');
});

test('stronger recipient refuses alliance through frame events', () => {
  const {
    player, opponent, addFighter,
    request, frame, get, state, getEntity,
  } = setup();

  const first = addFighter(player, -6, -8, 10);
  const second = addFighter(opponent, -5, -8, 20);
  frame();

  assert.ok(getEntity(first.id));
  assert.ok(getEntity(second.id));

  request(player, opponent);
  frame();

  assert.equal(get(player, opponent), 'rival');
  assert.equal(get(opponent, player), 'rival');
  assert.match(state.diplomacyMessage, /Союз отклонён/);
});

test('stronger third enemy takes priority over refusal', () => {
  const {
    player, opponent, addThirdFaction,
    addFighter, request, frame, get, state, getEntity,
  } = setup();

  const third = addThirdFaction();

  const first = addFighter(player, -6, -8, 10);
  const second = addFighter(opponent, -5, -8, 20);
  const thirdUnit = addFighter(third, -4, -8, 30);
  frame();

  assert.ok(getEntity(first.id));
  assert.ok(getEntity(second.id));
  assert.ok(getEntity(thirdUnit.id));

  request(player, opponent);
  frame();

  assert.equal(get(player, opponent), 'allied');
  assert.equal(get(opponent, player), 'allied');
  assert.match(state.diplomacyMessage, /более сильный враг/);
});

test('alliance events preserve unrelated faction pairs', () => {
  const {
    player, opponent, addThirdFaction,
    request, frame, get,
  } = setup();

  const third = addThirdFaction();

  request(player, opponent);
  frame();

  assert.equal(get(player, opponent), 'allied');
  assert.equal(get(player, third), 'rival');
  assert.equal(get(opponent, third), 'rival');
});

test('diplomacy events update existing entity groups', () => {
  const {
    player, opponent, addFighter, getEntity,
    request, declareRivalry, frame,
  } = setup();

  addFighter(player, -6, -8, 20);
  const target = addFighter(opponent, -5, -8, 10);
  frame();

  assert.equal(getEntity(target.id)?.groupId, 'enemy');

  request(player, opponent);
  frame();

  assert.equal(getEntity(target.id)?.groupId, 'player');
  assert.equal(getEntity(target.id)?.factionId, opponent);

  declareRivalry(player, opponent);
  frame();

  assert.equal(getEntity(target.id)?.groupId, 'enemy');
  assert.equal(getEntity(target.id)?.factionId, opponent);
});

test('accepted alliance cancels an active attack', () => {
  const {
    store, state, player, opponent,
    addFighter, getEntity, request, frame, step,
  } = setup();

  const attacker = addFighter(player, -6, -8, 25);
  const target = addFighter(opponent, -5, -8, 25);
  frame();

  store.commit('game/ENQUEUE_EVENT', {
    type: 'ATTACK_REQUESTED',
    entityId: attacker.id,
    targetId: target.id,
  });

  step(2);

  assert.ok((state.effects[attacker.id]?.strike ?? 0) > 0);
  assert.equal(getEntity(target.id)?.hp, 100);

  request(player, opponent);
  step(25);

  assert.equal(getEntity(target.id)?.hp, 100);
  assert.equal(getEntity(attacker.id)?.hp, 100);
  assert.equal(getEntity(attacker.id)?.activeCommand, null);
  assert.equal(state.effects[attacker.id]?.strike ?? 0, 0);
});

test('declaring rivalry allows combat again', () => {
  const {
    store, player, opponent, addFighter,
    getEntity, request, declareRivalry, frame, step,
  } = setup();

  const attacker = addFighter(player, -6, -8, 20);
  const target = addFighter(opponent, -5, -8, 10);
  frame();

  const attack = () => {
    store.commit('game/ENQUEUE_EVENT', {
      type: 'ATTACK_REQUESTED',
      entityId: attacker.id,
      targetId: target.id,
    });
  };

  request(player, opponent);
  frame();

  attack();
  step(25);

  assert.equal(getEntity(target.id)?.hp, 100);

  declareRivalry(player, opponent);
  frame();

  attack();
  step(25);

  const damagedTarget = getEntity(target.id);

  assert.ok(damagedTarget);
  assert.ok(damagedTarget.hp < 100);
});
