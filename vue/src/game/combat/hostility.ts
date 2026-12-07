import {
  getFactionRelation,
  type FactionRelations,
} from '../diplomacy/relations';
import { distanceFromBuildingFootprint } from '../entities/buildings';
import type { Entity, Unit } from '../entities/entities';
import type { Point } from '../movement/pathfinding';
import type { Faction } from '../nations/types';

export interface CombatDiplomacy {
  factions: readonly Faction[];
  factionRelations: FactionRelations;
}

export const isEnemy = (
  first: Entity,
  second: Entity,
  diplomacy?: CombatDiplomacy,
): boolean => {
  if (first.id === second.id) {
    return false;
  }

  if (first.factionId !== undefined && second.factionId !== undefined) {
    if (first.factionId === second.factionId) {
      return false;
    }

    if (diplomacy) {
      const relation = getFactionRelation(
        diplomacy.factionRelations,
        diplomacy.factions,
        first.factionId,
        second.factionId,
      );

      if (relation !== undefined) {
        return relation === 'rival';
      }
    }

    return true;
  }

  return (first.groupId ?? first.color) !== (second.groupId ?? second.color);
};

export const isFriendly = (
  first: Entity,
  second: Entity,
  diplomacy?: CombatDiplomacy,
): boolean => !isEnemy(first, second, diplomacy);

export const entityCenter = (entity: Entity): Point => {
  if (entity.kind !== 'building') {
    return { x: entity.x, y: entity.y };
  }

  const offset = (entity.sizeTiles - 1) / 2;
  return {
    x: entity.x + offset,
    y: entity.y + offset,
  };
};

export const combatDistance = (
  unit: Pick<Unit, 'x' | 'y'>,
  target: Entity,
): number => (target.kind === 'unit'
  ? Math.hypot(unit.x - target.x, unit.y - target.y)
  : distanceFromBuildingFootprint(unit.x, unit.y, target));
