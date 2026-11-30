
import type { TerrainType } from '../entities/entities';
import type { Point } from '../movement/pathfinding';

export const MAP_RADIUS = 12;
export const RIVER_BRIDGES = [-6, 6];

const RIVER_AMPLITUDE = 1.35;
const RIVER_FREQUENCY = 0.32;
const RIVER_BASE_WIDTH = 1.65;
const RIVER_WIDTH_VARIATION = 0.2;
const RIVER_WIDTH_FREQUENCY = 0.45;
const MAX_TERRAIN_SEARCH_RADIUS = MAP_RADIUS * 2;

export interface MapTile extends Point {
  terrain: TerrainType;
}

export const riverCenter = (x: number): number =>
  RIVER_AMPLITUDE * Math.sin(x * RIVER_FREQUENCY);

export const riverWidth = (x: number): number =>
  RIVER_BASE_WIDTH +
  RIVER_WIDTH_VARIATION * Math.cos(x * RIVER_WIDTH_FREQUENCY);

export const isInsideMap = (x: number, y: number): boolean =>
  Math.abs(x) <= MAP_RADIUS && Math.abs(y) <= MAP_RADIUS;

export const isRiverTile = (x: number, y: number): boolean =>
  isInsideMap(x, y) &&
  Math.abs(y - riverCenter(x)) <= riverWidth(x);

const isBridgeAtTile = (x: number, y: number): boolean =>
  RIVER_BRIDGES.includes(x) && isRiverTile(x, y);

export const isBridgeTile = (x: number, y: number): boolean =>
  isBridgeAtTile(Math.round(x), Math.round(y));

export const getTerrainAt = (
  x: number,
  y: number,
): TerrainType | null => {
  if (!isInsideMap(x, y)) {
    return null;
  }

  return isRiverTile(x, y) ? 'water' : 'land';
};

export const canTraverseTerrain = (
  x: number,
  y: number,
  type: TerrainType,
): boolean => {
  const tileX = Math.round(x);
  const tileY = Math.round(y);
  const terrain = getTerrainAt(tileX, tileY);

  if (terrain === type) {
    return true;
  }

  return type === 'land' && isBridgeAtTile(tileX, tileY);
};

export const getMapTiles = (): MapTile[] => {
  const tiles: MapTile[] = [];

  for (let x = -MAP_RADIUS; x <= MAP_RADIUS; x++) {
    for (let y = -MAP_RADIUS; y <= MAP_RADIUS; y++) {
      const terrain = getTerrainAt(x, y);

      if (terrain) {
        tiles.push({ x, y, terrain });
      }
    }
  }

  return tiles;
};

const squaredDistance = (first: Point, second: Point): number =>
  (first.x - second.x) ** 2 + (first.y - second.y) ** 2;

const findBestTileInRing = (
  origin: Point,
  start: Point,
  radius: number,
  terrain: TerrainType,
  isOccupied: (x: number, y: number) => boolean,
): Point | null => {
  let best: Point | null = null;
  let bestDistance = Infinity;

  for (let dx = -radius; dx <= radius; dx++) {
    for (let dy = -radius; dy <= radius; dy++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) {
        continue;
      }

      const x = origin.x + dx;
      const y = origin.y + dy;

      if (!canTraverseTerrain(x, y, terrain) || isOccupied(x, y)) {
        continue;
      }

      const candidate = { x, y };
      const distance = squaredDistance(candidate, start);

      if (distance < bestDistance) {
        bestDistance = distance;
        best = candidate;
      }
    }
  }

  return best;
};

export const findNearestTerrainTile = (
  startX: number,
  startY: number,
  terrain: TerrainType,
  isOccupied: (x: number, y: number) => boolean = () => false,
): Point | null => {
  const start = { x: startX, y: startY };

  const origin = {
    x: Math.round(startX),
    y: Math.round(startY),
  };

  for (let radius = 0; radius <= MAX_TERRAIN_SEARCH_RADIUS; radius++) {
    const best = findBestTileInRing(
      origin,
      start,
      radius,
      terrain,
      isOccupied,
    );

    if (best) {
      return best;
    }
  }

  return null;
};
