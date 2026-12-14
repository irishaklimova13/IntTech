import type { Entity } from '../entities/entities';
import type { Faction, FactionId } from '../nations/types';
import type { MapModel } from './mapModel';

import { areFactionsAllied, type FactionRelations } from '../diplomacy/relations';

import { createMapMemory, updateMapMemory, type MapMemory } from './mapMemory';

import {
  calculateVisibility,
  getVisionRadius,
  TileVisibility,
} from './visibility';

export type FactionMapMemory = Partial<Record<FactionId, MapMemory>>;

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
  const own = new Map(factions.map(({ id }) => [id, calculateVisibility(map, entities, id)]));

  for (const { id } of factions) {
    const personal = own.get(id)!;
    let visibility = personal;
    for (const [otherId, tiles] of own) {
      if (id === otherId || !areFactionsAllied(relations, factions, id, otherId)) continue;
      // Never pass an ally's shared vision on to a third faction.
      if (visibility === personal) visibility = personal.slice();
      for (let i = 0; i < tiles.length; i++) {
        if (tiles[i] === TileVisibility.Visible) visibility[i] = TileVisibility.Visible;
      }
    }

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