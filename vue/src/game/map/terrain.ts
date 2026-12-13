
import type { TerrainType } from '../entities/entities';
import type { Point } from '../movement/pathfinding';
import {
  createMap,
  isPointInsideBounds,
  type MapModel,
  type MapBounds,
  type MapCell,
} from './mapModel';

export const MAP_RADIUS = 12;
export const RIVER_BRIDGES = [-6, 6];

const RIVER_AMPLITUDE = 1.35;
const RIVER_FREQUENCY = 0.32;
const RIVER_BASE_WIDTH = 1.65;
const RIVER_WIDTH_VARIATION = 0.2;
const RIVER_WIDTH_FREQUENCY = 0.45;

export interface MapTile extends MapCell {}

export const riverCenter = (x: number): number =>
  RIVER_AMPLITUDE * Math.sin(x * RIVER_FREQUENCY);

export const riverWidth = (x: number): number =>
  RIVER_BASE_WIDTH +
  RIVER_WIDTH_VARIATION * Math.cos(x * RIVER_WIDTH_FREQUENCY);

export const createDefaultMap = (): MapModel => {
  const map = createMap();

  for (const tile of map.tiles) {
    const { x, y } = tile;

    if (Math.abs(y - riverCenter(x)) <= riverWidth(x)) {
      tile.terrain = 'water';

      if (RIVER_BRIDGES.includes(x)) {
        map.bridges.push({ x, y });
      }
    }
  }

  return map;
};

let activeMap = createDefaultMap();

export const getActiveMap = (): MapModel => activeMap;

export const setActiveMap = (map: MapModel): void => {
  activeMap = map;
};

export const resetActiveMap = (): void => {
  activeMap = createDefaultMap();
};

export const getMapBounds = (): MapBounds => activeMap.bounds;

export const isInsideMap = (x: number, y: number): boolean =>
  isPointInsideBounds(x, y, activeMap.bounds);

export const getTerrainAt = (
  x: number,
  y: number,
): TerrainType | null => {
  if (!isInsideMap(x, y)) {
    return null;
  }

  const tileX = Math.round(x);
  const tileY = Math.round(y);
  const { bounds, size, tiles } = activeMap;

  const index =
    (tileX - bounds.minX) * size +
    (tileY - bounds.minY);

  return tiles[index]?.terrain ?? null;
};

export const isRiverTile = (x: number, y: number): boolean =>
  getTerrainAt(x, y) === 'water';

const isBridgeAtTile = (x: number, y: number): boolean =>
  getTerrainAt(x, y) === 'water' &&
  activeMap.bridges.some(
    bridge => bridge.x === x && bridge.y === y,
  );

export const isBridgeTile = (x: number, y: number): boolean =>
  isBridgeAtTile(Math.round(x), Math.round(y));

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

export const getMapTiles = (): MapTile[] =>
  activeMap.tiles.map(tile => ({ ...tile }));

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
  if (!Number.isFinite(startX) || !Number.isFinite(startY)) {
    return null;
  }

  const start = { x: startX, y: startY };
  const bounds = getMapBounds();

  const origin = {
    x: Math.max(
      bounds.minX,
      Math.min(bounds.maxX, Math.round(startX)),
    ),
    y: Math.max(
      bounds.minY,
      Math.min(bounds.maxY, Math.round(startY)),
    ),
  };

  const maxRadius = activeMap.size - 1;

  for (let radius = 0; radius <= maxRadius; radius++) {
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

const NEIGHBOURS = [
  { dx: 1, dy: 0 },
  { dx: -1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: 0, dy: -1 },
];

const tileIndex = (map: MapModel, x: number, y: number): number =>
  (x - map.bounds.minX) * map.size + (y - map.bounds.minY);

/**
 * Flood fill of orthogonally joined tiles. Diagonal steps are left out on purpose:
 * a route may only cut a corner when both side tiles are free, so tiles joined by a
 * corner alone are unreachable for every movement type, exactly as here.
 */
const buildRegions = (map: MapModel, type: TerrainType): Int16Array => {
  const regions = new Int16Array(map.size * map.size).fill(-1);
  const pending: number[] = [];
  let region = 0;

  for (const tile of map.tiles) {
    if (regions[tileIndex(map, tile.x, tile.y)] !== -1 ||
      !canTraverseTerrain(tile.x, tile.y, type)) {
      continue;
    }

    regions[tileIndex(map, tile.x, tile.y)] = region;
    pending.push(tile.x, tile.y);

    while (pending.length > 0) {
      const y = pending.pop()!;
      const x = pending.pop()!;

      for (const { dx, dy } of NEIGHBOURS) {
        const nextX = x + dx;
        const nextY = y + dy;

        if (regions[tileIndex(map, nextX, nextY)] !== -1 ||
          !canTraverseTerrain(nextX, nextY, type)) {
          continue;
        }

        regions[tileIndex(map, nextX, nextY)] = region;
        pending.push(nextX, nextY);
      }
    }

    region += 1;
  }

  return regions;
};

// Regions only depend on terrain, so they outlive every unit and every order.
const regionsByMap = new WeakMap<MapModel, Map<TerrainType, Int16Array>>();

/**
 * Number of the walkable area a tile belongs to, or -1 when the tile cannot be
 * entered at all. Two tiles with different numbers are separated by terrain, so
 * no route between them exists however buildings are placed: buildings only ever
 * block extra tiles.
 */
export const terrainRegion = (
  x: number,
  y: number,
  type: TerrainType,
): number => {
  const map = activeMap;
  const byType = regionsByMap.get(map) ?? new Map<TerrainType, Int16Array>();
  const regions = byType.get(type) ?? buildRegions(map, type);

  byType.set(type, regions);
  regionsByMap.set(map, byType);

  const tileX = Math.round(x);
  const tileY = Math.round(y);

  if (!isPointInsideBounds(tileX, tileY, map.bounds)) {
    return -1;
  }

  return regions[tileIndex(map, tileX, tileY)] ?? -1;
};
