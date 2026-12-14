
import type { Entity, Unit } from '../entities/entities';
import type { FactionId } from '../nations/types';

const getUnitStrength = (unit: Unit): number => {
  if (
    unit.role === 'worker' ||
    unit.health <= 0 ||
    unit.maxHealth <= 0 ||
    unit.strength <= 0 ||
    unit.attackSpeed <= 0
  ) {
    return 0;
  }

  const healthRatio = Math.min(1, unit.health / unit.maxHealth);

  return unit.strength * unit.attackSpeed * healthRatio;
};

export const getFactionStrength = (
  entities: readonly Entity[],
  factionId: FactionId,
): number => {
  let strength = 0;

  for (const entity of entities) {
    if (
      entity.kind !== 'unit' ||
      entity.factionId !== factionId
    ) {
      continue;
    }

    strength += getUnitStrength(entity);
  }

  return strength;
};
