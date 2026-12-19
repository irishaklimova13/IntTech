import {
  buildingOccupiesTile,
  distanceFromBuildingFootprint,
} from '../entities/buildings';
import {
  createUnit,
  createWorker,
  type Building,
  type Entity,
  type MovementType,
  type Unit,
  type UnitRole,
} from '../entities/entities';
import { canTraverseTerrain, isInsideMap } from '../map/terrain';
import { canAddEntity } from '../movement/collision';
import type { Point } from '../movement/pathfinding';
import { LAND_WEAPONS, WEAPONS, type WeaponType } from './weapons';

export const buildingContains = buildingOccupiesTile;

export const PRODUCER_LIMIT = 20;

const BUILDING_SPAWN_CLEARANCE = 0.8;
const UNIT_SPAWN_CLEARANCE = 0.85;
const SPAWN_SEARCH_MARGIN = 3;

export const producerCount = (entities: Entity[], buildingId: string): number =>
  entities.filter(
    (entity) =>
      entity.kind === 'unit' &&
      entity.producerId === buildingId &&
      entity.hp > 0,
  ).length;

export const isWaterProducer = (building: Building): boolean =>
  building.spawnType === 'water';

export const canSpawnCombatFromBuilding = (building: Building): boolean =>
  building.typeId !== 'warehouse' && building.typeId !== 'market';

export const canSpawnWorkerFromBuilding = (building: Building): boolean =>
  !isWaterProducer(building) &&
  building.typeId !== 'fortress' &&
  building.typeId !== 'market';

export const allowedWeaponsForBuilding = (
  building: Building,
): readonly WeaponType[] => {
  if (isWaterProducer(building)) {
    return ['harpoon'];
  }

  if (!canSpawnCombatFromBuilding(building)) {
    return [];
  }

  return LAND_WEAPONS;
};

export const canBuildingSpawn = (
  building: Building,
  role: UnitRole = 'combat',
  weapon?: WeaponType,
): boolean => {
  if (role === 'worker') {
    return canSpawnWorkerFromBuilding(building);
  }

  if (!canSpawnCombatFromBuilding(building)) {
    return false;
  }

  if (isWaterProducer(building)) {
    return true;
  }

  return weapon !== 'harpoon';
};

export const resolveSpawnWeapon = (
  building: Building,
  weapon?: WeaponType,
): WeaponType | undefined => (isWaterProducer(building) ? 'harpoon' : weapon);

const isSpawnTileOccupied = (
  entities: Entity[],
  point: Point,
): boolean =>
  entities.some((entity) => {
    if (entity.kind === 'building') {
      return (
        distanceFromBuildingFootprint(point.x, point.y, entity) <
        BUILDING_SPAWN_CLEARANCE
      );
    }

    if (entity.transportId) {
      return false;
    }

    return Math.hypot(entity.x - point.x, entity.y - point.y) < UNIT_SPAWN_CLEARANCE;
  });

export const findSpawnPosition = (
  entities: Entity[],
  building: Building,
  movement: MovementType = building.spawnType ?? 'land',
): Point | null => {
  const left = Math.round(building.x);
  const top = Math.round(building.y);
  const size = Math.max(1, Math.round(building.sizeTiles));
  const centerX = left + (size - 1) / 2;
  const centerY = top + (size - 1) / 2;

  const candidates: Point[] = [];
  for (let x = left - SPAWN_SEARCH_MARGIN; x <= left + size - 1 + SPAWN_SEARCH_MARGIN; x++) {
    for (let y = top - SPAWN_SEARCH_MARGIN; y <= top + size - 1 + SPAWN_SEARCH_MARGIN; y++) {
      candidates.push({ x, y });
    }
  }

  candidates.sort(
    (first, second) =>
      Math.hypot(first.x - centerX, first.y - centerY) -
        Math.hypot(second.x - centerX, second.y - centerY) ||
      first.x - second.x ||
      first.y - second.y,
  );

  return (
    candidates.find(
      (point) =>
        isInsideMap(point.x, point.y) &&
        canTraverseTerrain(point.x, point.y, movement) &&
        !isSpawnTileOccupied(entities, point),
    ) ?? null
  );
};

export function spawnFromBuilding(
  entities: Entity[],
  building: Building,
  weapon?: WeaponType,
  role: UnitRole = 'combat',
): Unit | null {
  if (!entities.includes(building) || building.hp <= 0) {
    return null;
  }

  if (producerCount(entities, building.id) >= PRODUCER_LIMIT) {
    return null;
  }

  if (!canBuildingSpawn(building, role, weapon)) {
    return null;
  }

  const movement = building.spawnType ?? 'land';
  const position = findSpawnPosition(entities, building, movement);

  if (!position) {
    return null;
  }

  const chosenWeapon = resolveSpawnWeapon(building, weapon);
  const spec = chosenWeapon ? WEAPONS[chosenWeapon] : undefined;

  const unit = role === 'worker'
    ? createWorker(position.x, position.y, building.color)
    : createUnit(
        position.x,
        position.y,
        building.color,
        movement,
        spec
          ? {
              weapon: chosenWeapon,
              strength: spec.strength,
              maxHealth: spec.health,
              health: spec.health,
              movementSpeed: spec.speed,
              attackSpeed: spec.attackSpeed,
            }
          : {},
      );

  unit.groupId = building.groupId;
  unit.factionId = building.factionId;
  unit.producerId = building.id;

  if (!canAddEntity(unit, entities)) {
    return null;
  }

  entities.push(unit);
  return unit;
}
