import {
  areFactionsAllied,
  areFactionsRivals,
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

const isValidFactionId = (id: number): boolean =>
  Number.isInteger(id) && id > 0;

const hasRegisteredFaction = (
  diplomacy: CombatDiplomacy,
  id: number,
): boolean => diplomacy.factions.some((faction) => faction.id === id);

const hasUnknownFaction = (
  first: Entity,
  second: Entity,
  diplomacy?: CombatDiplomacy,
): boolean => {
  if (!diplomacy) {
    return false;
  }

  return (
    (first.factionId !== undefined &&
      !hasRegisteredFaction(diplomacy, first.factionId)) ||
    (second.factionId !== undefined &&
      !hasRegisteredFaction(diplomacy, second.factionId))
  );
};

export const isEnemy = (
  first: Entity,
  second: Entity,
  diplomacy?: CombatDiplomacy,
): boolean => {
  if (first.id === second.id) {
    return false;
  }

  if (hasUnknownFaction(first, second, diplomacy)) {
    return false;
  }

  if (first.factionId !== undefined && second.factionId !== undefined) {
    if (diplomacy) {
      return areFactionsRivals(
        diplomacy.factionRelations,
        diplomacy.factions,
        first.factionId,
        second.factionId,
      );
    }

    if (
      !isValidFactionId(first.factionId) ||
      !isValidFactionId(second.factionId)
    ) {
      return false;
    }

    return first.factionId !== second.factionId;
  }

  return (first.groupId ?? first.color) !== (second.groupId ?? second.color);
};

export const isFriendly = (
  first: Entity,
  second: Entity,
  diplomacy?: CombatDiplomacy,
): boolean => {
  if (first.id === second.id) {
    return true;
  }

  if (hasUnknownFaction(first, second, diplomacy)) {
    return false;
  }

  if (first.factionId !== undefined && second.factionId !== undefined) {
    if (diplomacy) {
      return areFactionsAllied(
        diplomacy.factionRelations,
        diplomacy.factions,
        first.factionId,
        second.factionId,
      );
    }

    if (
      !isValidFactionId(first.factionId) ||
      !isValidFactionId(second.factionId)
    ) {
      return false;
    }

    return first.factionId === second.factionId;
  }

  return (first.groupId ?? first.color) === (second.groupId ?? second.color);
};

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
