import type { Building, Entity } from '../entities/entities';
import type { MapModel } from './mapModel';

import {
  createVisibilityMap,
  isBuildingVisible,
  TileVisibility,
  type VisibilityMap,
} from './visibility';

export interface RememberedBuilding {
  id: string;
  x: number;
  y: number;
  typeId: string;
  name: string;
  color: string;
  sizeTiles: number;
  height3d: number;
  factionId: Building['factionId'];
}

export interface MapMemory {
  tiles: VisibilityMap;
  buildings: Record<string, RememberedBuilding>;
}

export const createMapMemory = (
  map: MapModel,
): MapMemory => ({
  tiles: createVisibilityMap(map),
  buildings: {},
});

const rememberBuilding = (
  building: Building,
): RememberedBuilding => ({
  id: building.id,
  x: building.x,
  y: building.y,
  typeId: building.typeId,
  name: building.name,
  color: building.color,
  sizeTiles: building.sizeTiles,
  height3d: building.height3d,
  factionId: building.factionId,
});

const updateTileMemory = (
  previous: VisibilityMap,
  current: VisibilityMap,
): VisibilityMap => {
  const tiles = new Uint8Array(current.length);

  for (let index = 0; index < current.length; index++) {
    if (current[index] === TileVisibility.Visible) {
      tiles[index] = TileVisibility.Visible;
    } else if (previous[index] > TileVisibility.Unknown) {
      tiles[index] = TileVisibility.Explored;
    }
  }

  return tiles;
};

const updateBuildingMemory = (
  map: MapModel,
  previous: MapMemory,
  visibility: VisibilityMap,
  entities: readonly Entity[],
): Record<string, RememberedBuilding> => {
  const buildings = { ...previous.buildings };

  for (const building of Object.values(buildings)) {
    if (isBuildingVisible(map, visibility, building)) {
      delete buildings[building.id];
    }
  }

  for (const entity of entities) {
    if (entity.kind !== 'building') {
      continue;
    }

    if (entity.hp <= 0) {
      continue;
    }

    if (!isBuildingVisible(map, visibility, entity)) {
      continue;
    }

    buildings[entity.id] = rememberBuilding(entity);
  }

  return buildings;
};

export const updateMapMemory = (
  map: MapModel,
  previous: MapMemory,
  visibility: VisibilityMap,
  entities: readonly Entity[],
): MapMemory => ({
  tiles: updateTileMemory(previous.tiles, visibility),
  buildings: updateBuildingMemory(
    map,
    previous,
    visibility,
    entities,
  ),
});