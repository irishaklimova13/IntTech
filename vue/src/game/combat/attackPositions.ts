import { distanceFromBuildingFootprint } from '../entities/buildings';
import type { Entity, Unit } from '../entities/entities';
import { canTraverseTerrain, terrainRegion } from '../map/terrain';
import { findPath, type Point } from '../movement/pathfinding';
import { combatDistance, entityCenter } from './hostility';
import { buildingContains } from './spawning';
import { rangedWeapon } from './weapons';

/** How close to a building a fighter is allowed to stand. */
export const BUILDING_CLEARANCE = 0.8;
const UNIT_CLEARANCE = 0.8;
const EPSILON = 0.0001;
const MELEE_SLOT_RADIUS = 1.1;
const BUILDING_APPROACH_OFFSET = 0.9;
const DEFAULT_ATTACK_RANGE = 1.15;
// Routes enough to settle a reachability question: the nearest few positions.
const REACH_PROBES = 6;

const buildApproachCandidates = (unit: Unit, target: Entity): Point[] => {
  const candidates: Point[] = [];
  const isRanged = rangedWeapon(unit.weapon);

  if (target.kind === 'unit') {
    // Eight positions wider apart than two fighters collide.
    const radius = isRanged ? unit.attackRange * 0.8 : MELEE_SLOT_RADIUS;
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4;
      candidates.push({
        x: target.x + Math.cos(angle) * radius,
        y: target.y + Math.sin(angle) * radius,
      });
    }
    return candidates;
  }

  if (isRanged) {
    const center = entityCenter(target);
    const halfSize = target.sizeTiles / 2;
    const rings = [
      halfSize + Math.max(BUILDING_APPROACH_OFFSET, unit.attackRange * 0.75),
      halfSize + Math.max(BUILDING_APPROACH_OFFSET, unit.attackRange * 0.45),
    ];

    for (const radius of rings) {
      for (let i = 0; i < 12; i++) {
        const angle = (i * Math.PI) / 6;
        candidates.push({
          x: center.x + Math.cos(angle) * radius,
          y: center.y + Math.sin(angle) * radius,
        });
      }
    }
  }

  const left = Math.round(target.x) - 0.5;
  const top = Math.round(target.y) - 0.5;
  const right = left + target.sizeTiles;
  const bottom = top + target.sizeTiles;

  for (let i = 0; i <= target.sizeTiles * 2; i++) {
    const offset = i / 2;
    candidates.push(
      { x: left - BUILDING_APPROACH_OFFSET, y: top + offset },
      { x: right + BUILDING_APPROACH_OFFSET, y: top + offset },
      { x: left + offset, y: top - BUILDING_APPROACH_OFFSET },
      { x: left + offset, y: bottom + BUILDING_APPROACH_OFFSET },
    );
  }

  return candidates;
};

/** Tile a fighter may not stand on: wrong terrain or too close to a building. */
export const blocksTile = (
  entities: Entity[],
  unit: Pick<Unit, 'movementType'>,
  x: number,
  y: number,
): boolean =>
  canTraverseTerrain(x, y, unit.movementType) === false ||
  entities.some(
    (entity) =>
      entity.kind === 'building' &&
      distanceFromBuildingFootprint(x, y, entity) < BUILDING_CLEARANCE - EPSILON,
  );

const shotIsClear = (entities: Entity[], unit: Unit, target: Entity): boolean => {
  if (rangedWeapon(unit.weapon) === false) {
    return true;
  }

  const aim = entityCenter(target);
  const steps = Math.ceil(Math.hypot(aim.x - unit.x, aim.y - unit.y) * 5);

  for (let i = 1; i < steps; i++) {
    const x = unit.x + ((aim.x - unit.x) * i) / steps;
    const y = unit.y + ((aim.y - unit.y) * i) / steps;
    const obstructed = entities.some(
      (entity) =>
        entity.kind === 'building' &&
        entity.id !== target.id &&
        buildingContains(entity, Math.round(x), Math.round(y)),
    );

    if (obstructed) {
      return false;
    }
  }

  return true;
};

/** Whether the fighter can hit the target from where he stands. */
export const canStrike = (
  entities: Entity[],
  unit: Unit,
  target: Entity,
): boolean =>
  combatDistance(unit, target) <= (unit.attackRange ?? DEFAULT_ATTACK_RANGE) &&
  shotIsClear(entities, unit, target);

export type AttackSlots = ReadonlyMap<string, { targetId: string; point: Point }>;

// Reachability is a question about the map, so the probe ignores every attack post.
const NO_SLOTS: AttackSlots = new Map();

interface ApproachRequest {
  /** Position this fighter already reserved, reused while it still works. */
  keep?: Point;
  /** Free approach tiles must also be free of other fighters and their slots. */
  avoidCrowds?: boolean;
  /** Ceiling on routed candidates. */
  probes?: number;
}

const strikeSpotIsFree = (
  entities: Entity[],
  unit: Unit,
  target: Entity,
  point: Point,
): boolean =>
  blocksTile(entities, unit, point.x, point.y) === false &&
  canStrike(entities, { ...unit, ...point }, target);

const postIsUnclaimed = (
  entities: Entity[],
  slots: AttackSlots,
  unit: Unit,
  point: Point,
): boolean =>
  entities.every(
    (entity) =>
      entity.kind !== 'unit' ||
      entity.transportId !== undefined ||
      entity.id === unit.id ||
      entity.hp <= 0 ||
      Math.hypot(entity.x - point.x, entity.y - point.y) >= UNIT_CLEARANCE,
  ) && [...slots].every(
    ([id, slot]) =>
      id === unit.id ||
      Math.hypot(slot.point.x - point.x, slot.point.y - point.y) >= UNIT_CLEARANCE,
  );

const spotIsFree = (
  entities: Entity[],
  slots: AttackSlots,
  unit: Unit,
  target: Entity,
  point: Point,
  avoidCrowds: boolean,
): boolean =>
  strikeSpotIsFree(entities, unit, target, point) &&
  (avoidCrowds === false || postIsUnclaimed(entities, slots, unit, point));

export interface AttackRoute {
  point: Point;
  path: Point[];
}

/**
 * Nearest tile the fighter can stand on and strike from, with the road to it, or
 * nothing. Candidates in another terrain region are dropped before any search.
 */
export const approachRoute = (
  entities: Entity[],
  slots: AttackSlots,
  unit: Unit,
  target: Entity,
  request: ApproachRequest = {},
): AttackRoute | null => {
  const region = terrainRegion(unit.x, unit.y, unit.movementType);
  const candidates = buildApproachCandidates(unit, target)
    .filter(
      (point) =>
        region < 0 ||
        terrainRegion(point.x, point.y, unit.movementType) === region,
    )
    .sort(
      (first, second) =>
        Math.hypot(unit.x - first.x, unit.y - first.y) -
        Math.hypot(unit.x - second.x, unit.y - second.y),
    );

  const { keep, avoidCrowds = false, probes = candidates.length } = request;

  if (keep && spotIsFree(entities, slots, unit, target, keep, avoidCrowds)) {
    candidates.unshift(keep);
  }

  let routed = 0;

  for (const point of candidates) {
    if (routed >= probes) {
      break;
    }

    if (spotIsFree(entities, slots, unit, target, point, avoidCrowds) === false) {
      continue;
    }

    routed += 1;

    const path = findPath(unit.x, unit.y, point.x, point.y, (x, y) => {
      if (x === Math.round(point.x) && y === Math.round(point.y)) {
        return false;
      }
      if (x === Math.round(unit.x) && y === Math.round(unit.y)) {
        return false;
      }
      return blocksTile(entities, unit, x, y);
    });

    if (path.length > 0) {
      return { point, path };
    }
  }

  return null;
};

/**
 * Whether a fighter can take the fight: strike from where he stands or walk up to
 * the target. A building needs a route, a rival fighter only the map region.
 */
export const canReachTarget = (
  unit: Unit,
  target: Entity,
  entities: Entity[],
): boolean => {
  if (target.kind === 'unit') {
    const region = terrainRegion(unit.x, unit.y, unit.movementType);

    return region < 0 ||
      region === terrainRegion(target.x, target.y, unit.movementType) ||
      canStrike(entities, unit, target);
  }

  return canStrike(entities, unit, target) ||
    approachRoute(entities, NO_SLOTS, unit, target, { probes: REACH_PROBES }) !== null;
};
