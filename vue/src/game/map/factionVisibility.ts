import type { Entity } from '../entities/entities';
import type { Faction, FactionId } from '../nations/types';
import type { MapModel } from './mapModel';

import {
  areFactionsAllied,
  type FactionRelations,
} from '../diplomacy/relations';

import {
  createMapMemory,
  updateMapMemory,
  type MapMemory,
} from './mapMemory';

import {
  calculateVisibility,
  createVisibilityMap,
  getVisionRadius,
  TileVisibility,
  type VisibilityMap,
} from './visibility';

export type FactionMapMemory = Partial<Record<FactionId, MapMemory>>;

type FactionVisibility = Partial<Record<FactionId, VisibilityMap>>;

interface VisibilityCache {
  map: MapModel;
  signature: string;
}

const visibilityCache = new WeakMap<
  FactionMapMemory,
  VisibilityCache
>();

const getEntitySignature = (entity: Entity) => {
  const common = [
    entity.id,
    entity.kind,
    entity.factionId,
    entity.x,
    entity.y,
    entity.hp > 0,
    getVisionRadius(entity),
  ];

  if (entity.kind === 'building') {
    return [
      ...common,
      entity.typeId,
      entity.sizeTiles,
      entity.height3d,
      entity.name,
      entity.color,
    ];
  }

  return [
    ...common,
    entity.role,
    entity.movementType,
    entity.transportId,
  ];
};

const createSignature = (
  factions: readonly Faction[],
  entities: readonly Entity[],
  relations: FactionRelations,
): string => {
  return JSON.stringify([
    factions.map(faction => faction.id),
    entities.map(getEntitySignature),
    Object.entries(relations).sort(),
  ]);
};

const calculateOwnVisibility = (
  map: MapModel,
  factions: readonly Faction[],
  entities: readonly Entity[],
): FactionVisibility => {
  const visibility: FactionVisibility = {};

  for (const { id } of factions) {
    visibility[id] = calculateVisibility(map, entities, id);
  }

  return visibility;
};

const mergeVisibility = (
  target: VisibilityMap,
  source: VisibilityMap,
): void => {
  for (let index = 0; index < source.length; index++) {
    if (source[index] === TileVisibility.Visible) {
      target[index] = TileVisibility.Visible;
    }
  }
};

const calculateSharedVisibility = (
  map: MapModel,
  factions: readonly Faction[],
  relations: FactionRelations,
  ownVisibility: FactionVisibility,
  factionId: FactionId,
): VisibilityMap => {
  const visibility = createVisibilityMap(map);

  for (const faction of factions) {
    if (!areFactionsAllied(relations, factions, factionId, faction.id)) {
      continue;
    }

    const source = ownVisibility[faction.id];

    if (source) {
      mergeVisibility(visibility, source);
    }
  }

  return visibility;
};

export const createFactionMapMemory = (
  map: MapModel,
  factions: readonly Faction[],
): FactionMapMemory => {
  const memory: FactionMapMemory = {};

  for (const { id } of factions) {
    memory[id] = createMapMemory(map);
  }

  return memory;
};

export const updateFactionMapMemory = (
  map: MapModel,
  factions: readonly Faction[],
  entities: readonly Entity[],
  previous: FactionMapMemory,
  relations: FactionRelations = {},
): FactionMapMemory => {
  const signature = createSignature(factions, entities, relations);
  const cached = visibilityCache.get(previous);

  if (
    cached &&
    cached.map === map &&
    cached.signature === signature
  ) {
    return previous;
  }

  const memory: FactionMapMemory = {};
  const ownVisibility = calculateOwnVisibility(
    map,
    factions,
    entities,
  );

  for (const { id } of factions) {
    const visibility = calculateSharedVisibility(
      map,
      factions,
      relations,
      ownVisibility,
      id,
    );

    const previousMemory = previous[id];

    const validMemory =
      previousMemory &&
      previousMemory.tiles.length === map.size * map.size;

    memory[id] = updateMapMemory(
      map,
      validMemory ? previousMemory : createMapMemory(map),
      visibility,
      entities,
    );
  }

  visibilityCache.set(memory, {
    map,
    signature,
  });

  return memory;
};