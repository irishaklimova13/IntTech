import type { Building, Entity } from '../entities/entities';
import type { FactionId } from '../nations/types';
import type { MapModel } from './mapModel';

export enum TileVisibility {
  Unknown = 0,
  Explored = 1,
  Visible = 2,
}

export type VisibilityMap = Uint8Array;

const UNIT_VISION_RADIUS = 5;
const WORKER_VISION_RADIUS = 4;
const WATER_UNIT_VISION_RADIUS = 6;

const BUILDING_VISION_RADIUS: Readonly<Record<string, number>> = {
  house: 3,
  workshop: 4,
  fortress: 7,
  warehouse: 4,
};

export const createVisibilityMap = (
  map: MapModel,
): VisibilityMap => {
  return new Uint8Array(map.size * map.size);
};

export const getTileIndex = (
  map: MapModel,
  x: number,
  y: number,
): number => {
  const tileX = Math.round(x);
  const tileY = Math.round(y);
  const { minX, maxX, minY, maxY } = map.bounds;

  if (!Number.isFinite(tileX) || !Number.isFinite(tileY)) {
    return -1;
  }

  if (
    tileX < minX ||
    tileX > maxX ||
    tileY < minY ||
    tileY > maxY
  ) {
    return -1;
  }

  return (tileX - minX) * map.size + tileY - minY;
};

export const getTileVisibility = (
  map: MapModel,
  visibility: VisibilityMap,
  x: number,
  y: number,
): TileVisibility => {
  const index = getTileIndex(map, x, y);

  if (index < 0) {
    return TileVisibility.Unknown;
  }

  return visibility[index] ?? TileVisibility.Unknown;
};

export const getVisionRadius = (
  entity: Entity,
): number => {
  if (entity.kind === 'building') {
    return BUILDING_VISION_RADIUS[entity.typeId] ?? 3;
  }

  if (entity.role === 'worker') {
    return WORKER_VISION_RADIUS;
  }

  if (entity.movementType === 'water') {
    return WATER_UNIT_VISION_RADIUS;
  }

  return UNIT_VISION_RADIUS;
};

const revealArea = (
  map: MapModel,
  visibility: VisibilityMap,
  centerX: number,
  centerY: number,
  radius: number,
): void => {
  const { minX, maxX, minY, maxY } = map.bounds;

  const startX = Math.max(minX, Math.ceil(centerX - radius));
  const endX = Math.min(maxX, Math.floor(centerX + radius));
  const startY = Math.max(minY, Math.ceil(centerY - radius));
  const endY = Math.min(maxY, Math.floor(centerY + radius));

  const radiusSquared = radius * radius;

  for (let x = startX; x <= endX; x++) {
    for (let y = startY; y <= endY; y++) {
      const dx = x - centerX;
      const dy = y - centerY;

      if (dx * dx + dy * dy > radiusSquared) {
        continue;
      }

      const index = getTileIndex(map, x, y);

      if (index >= 0) {
        visibility[index] = TileVisibility.Visible;
      }
    }
  }
};

const revealEntityArea = (
  map: MapModel,
  visibility: VisibilityMap,
  entity: Entity,
): void => {
  const radius = getVisionRadius(entity);

  if (entity.kind === 'unit') {
    revealArea(map, visibility, entity.x, entity.y, radius);
    return;
  }

  const offset = (entity.sizeTiles - 1) / 2;

  const centerX = Math.round(entity.x) + offset;
  const centerY = Math.round(entity.y) + offset;

  revealArea(
    map,
    visibility,
    centerX,
    centerY,
    radius,
  );
};

export const calculateVisibility = (
  map: MapModel,
  entities: readonly Entity[],
  factionId: FactionId,
): VisibilityMap => {
  const visibility = createVisibilityMap(map);

  for (const entity of entities) {
    if (entity.factionId !== factionId) {
      continue;
    }

    if (entity.hp <= 0) {
      continue;
    }

    if (entity.kind === 'unit' && entity.transportId) {
      continue;
    }

    revealEntityArea(map, visibility, entity);
  }

  return visibility;
};

export const isTileVisible = (
  map: MapModel,
  visibility: VisibilityMap,
  x: number,
  y: number,
): boolean => {
  return (
    getTileVisibility(map, visibility, x, y) ===
    TileVisibility.Visible
  );
};

export const isBuildingVisible = (
  map: MapModel,
  visibility: VisibilityMap,
  building: Pick<Building, 'x' | 'y' | 'sizeTiles'>,
): boolean => {
  const left = Math.round(building.x);
  const top = Math.round(building.y);

  for (let dx = 0; dx < building.sizeTiles; dx++) {
    for (let dy = 0; dy < building.sizeTiles; dy++) {
      if (
        isTileVisible(
          map,
          visibility,
          left + dx,
          top + dy,
        )
      ) {
        return true;
      }
    }
  }

  return false;
};

export const isEntityVisible = (
  map: MapModel,
  visibility: VisibilityMap,
  entity: Entity,
): boolean => {
  if (entity.kind === 'building') {
    return isBuildingVisible(map, visibility, entity);
  }

  if (entity.transportId) {
    return false;
  }

  return isTileVisible(
    map,
    visibility,
    entity.x,
    entity.y,
  );
};