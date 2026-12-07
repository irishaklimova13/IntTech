import type {
  Building,
  Entity,
  Unit,
} from '../entities/entities';
import type { FactionId } from '../nations/types';

import {
  distanceFromBuildingFootprint,
} from '../entities/buildings';

export const isWarehouse = (
  entity: Entity,
): entity is Building =>
  entity.kind === 'building' &&
  entity.typeId === 'warehouse' &&
  entity.health > 0;

export const getNationWarehouses = (
  entities: Entity[],
  nationId: FactionId,
): Building[] =>
  entities.filter(
    (entity): entity is Building =>
      isWarehouse(entity) &&
      entity.factionId === nationId,
  );

export const findNearestWarehouse = (
  worker: Unit,
  entities: Entity[],
): Building | null => {
  if (worker.factionId === undefined) {
    return null;
  }

  const warehouses = getNationWarehouses(
    entities,
    worker.factionId,
  );

  warehouses.sort(
    (a, b) =>
      distanceFromBuildingFootprint(
        worker.x,
        worker.y,
        a,
      ) -
      distanceFromBuildingFootprint(
        worker.x,
        worker.y,
        b,
      ),
  );

  return warehouses[0] ?? null;
};
