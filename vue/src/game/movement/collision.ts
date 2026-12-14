
import { canTraverseTerrain, getTerrainAt } from '../map/terrain';

import type { Building, Entity, Unit } from '../entities/entities';

import { buildingFootprintsOverlap, distanceFromBuildingFootprint } from '../entities/buildings';

const UNIT_SEPARATION = 0.8;
const EPSILON = 0.0001;

const COLLISION_PASSES = 3;
const MAX_CORRECTION_STEPS = 8;
const CORRECTION_STEP = 0.2;

interface Position {
  x: number;
  y: number;
}

const isPassenger = (entity: Entity): boolean =>
  entity.kind === 'unit' && Boolean(entity.transportId);

const distanceBetween = (
  first: Position,
  second: Position,
): number =>
  Math.hypot(first.x - second.x, first.y - second.y);

const overlapsBuilding = (unit: Position, building: Building): boolean =>
  distanceFromBuildingFootprint(unit.x, unit.y, building) < UNIT_SEPARATION - EPSILON;

const entitiesOverlap = (
  first: Entity,
  second: Entity,
): boolean => {
  if (isPassenger(first) || isPassenger(second)) return false;

  if (first.kind === 'building') {
    if (second.kind === 'building') return buildingFootprintsOverlap(first, second);

    return overlapsBuilding(second, first);
  }

  if (second.kind === 'building') return overlapsBuilding(first, second);

  return distanceBetween(first, second)
    < UNIT_SEPARATION - EPSILON;
};

export const canAddEntity = (
  candidate: Entity,
  entities: Entity[],
): boolean =>
  entities.every((entity) =>
    entity.id !== candidate.id &&
    !entitiesOverlap(candidate, entity),
  );

const directionForPair = (
  firstId: string,
  secondId: string,
): Position => {
  let hash = 0;

  for (const char of firstId + secondId) {
    hash = (hash * 31 + char.charCodeAt(0)) | 0;
  }

  const angle = (Math.abs(hash) % 360) * (Math.PI / 180);

  return {
    x: Math.cos(angle),
    y: Math.sin(angle),
  };
};

export const canPlaceUnit = (
  unit: Unit,
  x: number,
  y: number,
  entities: Entity[],
): boolean => {
  if (!canTraverseTerrain(x, y, unit.movementType)) return false;
  return entities.every(entity => {
    if (entity.id === unit.id || isPassenger(entity)) return true;
    const distance = entity.kind === 'building'
      ? distanceFromBuildingFootprint(x, y, entity)
      : Math.hypot(x - entity.x, y - entity.y);
    return distance >= UNIT_SEPARATION - EPSILON;
  });
};

// Editor and saved scenarios require solid land under the entire building.
export const validPlacementTerrain = (entity: Entity): boolean => {
  if (entity.kind === 'unit') return canTraverseTerrain(entity.x, entity.y, entity.movementType);
  for (let x = entity.x; x < entity.x + entity.sizeTiles; x++) {
    for (let y = entity.y; y < entity.y + entity.sizeTiles; y++) {
      if (getTerrainAt(x, y) !== 'land') return false;
    }
  }
  return true;
};

const canPlaceBuilding = (
  building: Building,
  x: number,
  y: number,
  entities: Entity[],
): boolean => {
  const candidate = { ...building, x, y };

  for (let dx = 0; dx < building.sizeTiles; dx++) {
    for (let dy = 0; dy < building.sizeTiles; dy++) {
      if (!canTraverseTerrain(x + dx, y + dy, 'land')) return false;
    }
  }

  return entities.every((entity) =>
    entity.id === building.id ||
    !entitiesOverlap(candidate, entity),
  );
};

const moveUnitAway = (
  unit: Unit,
  other: Entity,
  dx: number,
  dy: number,
  overlap: number,
  entities: Entity[],
): void => {
  const length = Math.hypot(dx, dy);

  const direction = length > EPSILON
    ? { x: dx / length, y: dy / length }
    : directionForPair(unit.id, other.id);

  for (let step = 0; step <= MAX_CORRECTION_STEPS; step++) {
    const distance = overlap + step * CORRECTION_STEP;
    const x = unit.x + direction.x * distance;
    const y = unit.y + direction.y * distance;

    if (canPlaceUnit(unit, x, y, entities)) {
      unit.x = x;
      unit.y = y;
      return;
    }
  }
};

const resolveUnitCollision = (
  first: Unit,
  second: Unit,
  entities: Entity[],
): void => {
  const dx = second.x - first.x;
  const dy = second.y - first.y;
  const distance = Math.hypot(dx, dy);

  if (distance >= UNIT_SEPARATION) return;

  const overlap = UNIT_SEPARATION - distance + EPSILON;

  const direction = distance > EPSILON
    ? { x: dx / distance, y: dy / distance }
    : directionForPair(first.id, second.id);

  const firstMoving = first.path.length > 0;
  const secondMoving = second.path.length > 0;

  if (firstMoving && !secondMoving) {
    moveUnitAway(
      first,
      second,
      -direction.x,
      -direction.y,
      overlap,
      entities,
    );

    return;
  }

  moveUnitAway(
    second,
    first,
    direction.x,
    direction.y,
    overlap,
    entities,
  );

  if (!firstMoving && !secondMoving) {
    const remaining = distanceBetween(first, second);

    if (remaining < UNIT_SEPARATION - EPSILON) {
      moveUnitAway(
        first,
        second,
        -direction.x,
        -direction.y,
        overlap,
        entities,
      );
    }
  }
};

const sortByDistance = (
  candidates: Position[],
  origin: Position,
): Position[] =>
  candidates.sort((a, b) =>
    distanceBetween(a, origin) -
    distanceBetween(b, origin),
  );

const resolveBuildingCollision = (
  first: Building,
  second: Building,
  entities: Entity[],
): void => {
  if (!buildingFootprintsOverlap(first, second)) return;

  const moving = first.path.length > 0 &&
    second.path.length === 0
    ? first
    : second;

  const obstacle = moving === first ? second : first;

  const left = Math.round(obstacle.x);
  const top = Math.round(obstacle.y);

  const candidates = sortByDistance([
    { x: left - moving.sizeTiles, y: moving.y },
    { x: left + obstacle.sizeTiles, y: moving.y },
    { x: moving.x, y: top - moving.sizeTiles },
    { x: moving.x, y: top + obstacle.sizeTiles },
  ], moving);

  for (const candidate of candidates) {
    if (canPlaceBuilding(
      moving,
      candidate.x,
      candidate.y,
      entities,
    )) {
      moving.x = candidate.x;
      moving.y = candidate.y;
      return;
    }
  }
};

const resolveUnitBuildingCollision = (
  unit: Unit,
  building: Building,
  entities: Entity[],
): void => {
  if (!overlapsBuilding(unit, building)) return;

  const left = Math.round(building.x) - 0.5;
  const top = Math.round(building.y) - 0.5;
  const right = left + building.sizeTiles;
  const bottom = top + building.sizeTiles;
  const margin = UNIT_SEPARATION + EPSILON;

  const candidates = sortByDistance([
    { x: left - margin, y: unit.y },
    { x: right + margin, y: unit.y },
    { x: unit.x, y: top - margin },
    { x: unit.x, y: bottom + margin },
  ], unit);

  for (const candidate of candidates) {
    if (canPlaceUnit(
      unit,
      candidate.x,
      candidate.y,
      entities,
    )) {
      unit.x = candidate.x;
      unit.y = candidate.y;
      return;
    }
  }
};

export const resolveEntityCollisions = (
  entities: Entity[],
): void => {
  const units = entities.filter(
    (entity): entity is Unit =>
      entity.kind === 'unit' && !entity.transportId,
  );

  const buildings = entities.filter(
    (entity): entity is Building =>
      entity.kind === 'building',
  );

  for (let pass = 0; pass < COLLISION_PASSES; pass++) {
    for (let i = 0; i < units.length; i++) {
      for (let j = i + 1; j < units.length; j++) {
        resolveUnitCollision(
          units[i]!,
          units[j]!,
          entities,
        );
      }
    }

    for (const unit of units) {
      for (const building of buildings) {
        resolveUnitBuildingCollision(
          unit,
          building,
          entities,
        );
      }
    }

    for (let i = 0; i < buildings.length; i++) {
      for (let j = i + 1; j < buildings.length; j++) {
        resolveBuildingCollision(
          buildings[i]!,
          buildings[j]!,
          entities,
        );
      }
    }
  }
};
