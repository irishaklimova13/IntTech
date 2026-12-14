
import type { TerrainType } from '../entities/entities';
import type { Point } from '../movement/pathfinding';

export const SECTION_SIZE = 5;
export const DEFAULT_SECTIONS = 5;
export const MIN_SECTIONS = 1;
export const MAX_SECTIONS = 10;

export interface MapBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface MapCell extends Point {
  terrain: TerrainType;
}

export interface MapModel {
  sections: number;
  sectionSize: number;
  size: number;
  bounds: MapBounds;
  tiles: MapCell[];
  bridges: Point[];
}

export const isValidSectionCount = (sections: number): boolean =>
  Number.isInteger(sections) &&
  sections >= MIN_SECTIONS &&
  sections <= MAX_SECTIONS;

export const createMapBounds = (size: number): MapBounds => {
  const min = -Math.floor(size / 2);
  const max = min + size - 1;

  return {
    minX: min,
    maxX: max,
    minY: min,
    maxY: max,
  };
};

export const isPointInsideBounds = (
  x: number,
  y: number,
  bounds: MapBounds,
): boolean =>
  Number.isFinite(x) &&
  Number.isFinite(y) &&
  x >= bounds.minX &&
  x <= bounds.maxX &&
  y >= bounds.minY &&
  y <= bounds.maxY;

export const getTileIndex = (map: MapModel, x: number, y: number): number => {
  const tileX = Math.round(x);
  const tileY = Math.round(y);
  if (!isPointInsideBounds(tileX, tileY, map.bounds)) return -1;
  return (tileX - map.bounds.minX) * map.size + tileY - map.bounds.minY;
};

export const createMap = (
  sections: number = DEFAULT_SECTIONS,
  terrain: TerrainType = 'land',
): MapModel => {
  if (!isValidSectionCount(sections)) {
    throw new RangeError(
      `Section count must be between ${MIN_SECTIONS} and ${MAX_SECTIONS}`,
    );
  }

  const size = sections * SECTION_SIZE;
  const bounds = createMapBounds(size);
  const tiles: MapCell[] = [];

  for (let x = bounds.minX; x <= bounds.maxX; x++) {
    for (let y = bounds.minY; y <= bounds.maxY; y++) {
      tiles.push({ x, y, terrain });
    }
  }

  return {
    sections,
    sectionSize: SECTION_SIZE,
    size,
    bounds,
    tiles,
    bridges: [],
  };
};
