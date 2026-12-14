
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialFactions,
  createAdditionalFaction,
} from '../../src/game/nations/factions';

const createFactions = (count: number) => {
  const { factions, nextFactionId } = createInitialFactions();

  for (let id = nextFactionId; id <= count; id++) {
    factions.push(createAdditionalFaction(id));
  }

  return factions;
};

test('the first 100 factions have unique colors', () => {
  const factions = createFactions(100);
  const colors = factions.map(({ color }) => color);

  assert.equal(factions.length, 100);
  assert.equal(new Set(colors).size, factions.length);
});

test('the first seven factions preserve their original colors', () => {
  const factions = createFactions(7);

  assert.deepEqual(
    factions.map(({ color }) => color),
    [
      '#3b82f6',
      '#dc2626',
      '#f97316',
      '#06b6d4',
      '#eab308',
      '#ec4899',
      '#a3e635',
    ],
  );
});

test('faction color is deterministic for the same ID', () => {
  for (let id = 3; id <= 100; id++) {
    const first = createAdditionalFaction(id);
    const second = createAdditionalFaction(id);

    assert.equal(first.color, second.color);
  }
});

test('all generated faction colors use valid HEX format', () => {
  const factions = createFactions(100);

  for (const faction of factions) {
    assert.match(faction.color, /^#[0-9a-f]{6}$/i);
  }
});
