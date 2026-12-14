import {
  getFactionRelation,
  type FactionRelation,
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

const entityRelation = (
  first: Entity,
  second: Entity,
  diplomacy?: CombatDiplomacy,
): FactionRelation | undefined => {
  if (first.id === second.id) return 'allied';

  const a = first.factionId;
  const b = second.factionId;
  if (a !== undefined && b !== undefined) {
    if (diplomacy) return getFactionRelation(diplomacy.factionRelations, diplomacy.factions, a, b);
    if (!isValidFactionId(a) || !isValidFactionId(b)) return undefined;
    return a === b ? 'allied' : 'rival';
  }

  const knownId = a ?? b;
  if (diplomacy && knownId !== undefined &&
      !diplomacy.factions.some(faction => faction.id === knownId)) return undefined;

  return (first.groupId ?? first.color) === (second.groupId ?? second.color)
    ? 'allied'
    : 'rival';
};

export const isEnemy = (first: Entity, second: Entity, diplomacy?: CombatDiplomacy) =>
  entityRelation(first, second, diplomacy) === 'rival';

export const isFriendly = (first: Entity, second: Entity, diplomacy?: CombatDiplomacy) =>
  entityRelation(first, second, diplomacy) === 'allied';

export const entityCenter = (entity: Entity): Point => {
  if (entity.kind !== 'building') return { x: entity.x, y: entity.y };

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
