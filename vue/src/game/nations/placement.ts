
import { createBuilding, createUnit, type Entity, type Unit } from '../entities/entities';
import {
  canTraverseTerrain,
  findNearestTerrainTile,
  getMapBounds,
  getMapTiles,
  getTerrainAt,
} from '../map/terrain';
import { canAddEntity } from '../movement/collision';
import type { Point } from '../movement/pathfinding';
import { assignFaction } from './factions';
import type { Faction } from './types';

const getBaseAnchors = (): Point[] => {
  const { minX, maxX, minY, maxY } = getMapBounds();

  const scale = (value: number, min: number, max: number): number =>
    Math.round(min + (value + 12) / 24 * (max - min));

  const anchors: Point[] = [
    { x: 0, y: -9 },
    { x: 9, y: -8 },
    { x: 0, y: 9 },
    { x: -9, y: 8 },
    { x: 9, y: 9 },
    { x: -9, y: -9 },
    { x: 0, y: 6 },
    { x: 0, y: -6 },
  ];

  return anchors.map(({ x, y }) => ({
    x: scale(x, minX, maxX),
    y: scale(y, minY, maxY),
  }));
};

const createBaseAt = ({ x, y }: Point, faction: Faction): Entity[] => {
  const { color } = faction;
  return [
    createBuilding(x, y, { color }),
    createBuilding(x + 2, y, { color }),
    createUnit(x, y + 2, color),
    createUnit(x + 2, y + 2, color, 'land', { weapon: 'bow' }),
  ].map((entity) => assignFaction(entity, faction));
};

const canPlaceBase = (base: Entity[], occupied: Entity[]): boolean => {
  const placed = [...occupied];
  for (const entity of base) {
    const { x, y } = entity;
    const traversable = entity.kind === 'building'
      ? getTerrainAt(x, y) === 'land'
      : canTraverseTerrain(x, y, entity.movementType);

    if (!traversable || !canAddEntity(entity, placed)) return false;
    placed.push(entity);
  }
  return true;
};

export const findFactionBase = (
  faction: Faction,
  occupied: Entity[],
): Entity[] | null => {
  for (const anchor of [...getBaseAnchors(), ...getMapTiles()]) {
    const base = createBaseAt(anchor, faction);
    if (canPlaceBase(base, occupied)) return base;
  }
  return null;
};

export const findFactionUnit = (
  faction: Faction,
  origin: Point,
  occupied: Entity[],
): Unit | null => {
  const unit = assignFaction(createUnit(origin.x, origin.y, faction.color), faction);

  const position = findNearestTerrainTile(
    origin.x,
    origin.y,
    unit.movementType,
    (x, y) => !canAddEntity({ ...unit, x, y }, occupied),
  );

  return position ? Object.assign(unit, position) : null;
};
