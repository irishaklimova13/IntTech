import type {
  Building,
  Entity,
} from '../entities/entities';
import type { FactionId } from '../nations/types';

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
