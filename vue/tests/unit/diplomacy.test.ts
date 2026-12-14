
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createUnit,
  createWorker,
  createBuilding,
  type Entity,
} from '../../src/game/entities/entities';
import {
  createInitialFactions,
  createAdditionalFaction,
} from '../../src/game/nations/factions';
import type { FactionId } from '../../src/game/nations/types';
import {
  initializeFactionRelations,
  setFactionRelation,
  type FactionRelations,
} from '../../src/game/diplomacy/relations';
import {
  getFactionStrength,
} from '../../src/game/diplomacy/strength';
import {
  evaluateAlliance,
} from '../../src/game/diplomacy/alliance';

const createFighter = (
  factionId: FactionId,
  strength: number,
  health = 100,
  attackSpeed = 1,
) => {
  const unit = createUnit(0, 0, '#64748b', 'land', {
    strength,
    health,
    maxHealth: 100,
    attackSpeed,
  });

  unit.factionId = factionId;
  return unit;
};

const setup = () => {
  const { factions } = createInitialFactions();
  factions.push(createAdditionalFaction(3));

  const relations: FactionRelations = {};

  for (const faction of factions) {
    initializeFactionRelations(
      relations,
      factions,
      faction.id,
    );
  }

  return { factions, relations };
};

test('faction strength sums combat effectiveness', () => {
  const entities = [
    createFighter(1, 10),
    createFighter(1, 20, 50, 2),
    createFighter(2, 100),
  ];

  assert.equal(getFactionStrength(entities, 1), 30);
});

test('workers and buildings do not increase strength', () => {
  const worker = createWorker(0, 0);
  const building = createBuilding(1, 1);

  worker.factionId = 1;
  building.factionId = 1;

  const entities: Entity[] = [
    worker,
    building,
    createFighter(1, 10),
  ];

  assert.equal(getFactionStrength(entities, 1), 10);
});

test('dead and inactive fighters contribute no strength', () => {
  const entities = [
    createFighter(1, 100, 0),
    createFighter(1, 100, 100, 0),
    createFighter(1, 0),
  ];

  assert.equal(getFactionStrength(entities, 1), 0);
});

test('a faction without fighters has zero strength', () => {
  assert.equal(getFactionStrength([], 1), 0);
});

test('a stronger recipient rejects an alliance', () => {
  const { factions, relations } = setup();

  const entities = [
    createFighter(1, 10),
    createFighter(2, 20),
    createFighter(3, 5),
  ];

  const decision = evaluateAlliance(
    entities, factions, relations, 1, 2,
  );

  assert.deepEqual(decision, {
    accepted: false,
    reason: 'strongerRecipient',
  });
});

test('a stronger common threat takes priority', () => {
  const { factions, relations } = setup();

  const entities = [
    createFighter(1, 10),
    createFighter(2, 20),
    createFighter(3, 30),
  ];

  const decision = evaluateAlliance(
    entities, factions, relations, 1, 2,
  );

  assert.deepEqual(decision, {
    accepted: true,
    reason: 'strongerEnemy',
  });
});

test('a stronger ally is not considered an enemy', () => {
  const { factions, relations } = setup();

  setFactionRelation(
    relations, factions, 2, 3, 'allied',
  );

  const entities = [
    createFighter(1, 10),
    createFighter(2, 20),
    createFighter(3, 30),
  ];

  const decision = evaluateAlliance(
    entities, factions, relations, 1, 2,
  );

  assert.equal(decision.accepted, false);
  assert.equal(decision.reason, 'strongerRecipient');
});

test('a weaker recipient accepts an alliance', () => {
  const { factions, relations } = setup();

  const entities = [
    createFighter(1, 20),
    createFighter(2, 10),
  ];

  const decision = evaluateAlliance(
    entities, factions, relations, 1, 2,
  );

  assert.equal(decision.accepted, true);
  assert.equal(decision.reason, 'equalOrWeaker');
});

test('equal factions accept an alliance', () => {
  const { factions, relations } = setup();

  const entities = [
    createFighter(1, 10),
    createFighter(2, 10),
  ];

  const decision = evaluateAlliance(
    entities, factions, relations, 1, 2,
  );

  assert.equal(decision.accepted, true);
});

test('an existing alliance rejects a repeated proposal', () => {
  const { factions, relations } = setup();

  setFactionRelation(
    relations, factions, 1, 2, 'allied',
  );

  const decision = evaluateAlliance(
    [], factions, relations, 1, 2,
  );

  assert.deepEqual(decision, {
    accepted: false,
    reason: 'alreadyAllied',
  });
});

test('invalid factions cannot propose an alliance', () => {
  const { factions, relations } = setup();

  for (const [first, second] of [
    [1, 999],
    [999, 2],
    [1, 1],
  ]) {
    const decision = evaluateAlliance(
      [], factions, relations, first, second,
    );

    assert.deepEqual(decision, {
      accepted: false,
      reason: 'invalidFaction',
    });
  }
});

test('evaluating an alliance does not change relations', () => {
  const { factions, relations } = setup();
  const before = { ...relations };

  evaluateAlliance(
    [], factions, relations, 1, 2,
  );

  assert.deepEqual(relations, before);
});
