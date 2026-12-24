import {
  isWorker,
  type Entity,
  type Unit,
  type PathNode,
} from '../entities/entities';
import {
  WORKER_GATHER_RATE,
  WORKER_CARGO_CAPACITY,
} from '../entities/unitTypes';
import {
  takeResource,
  isResourceDepleted,
  addNationResource,
  type ResourceSource,
  type NationResourceStocks,
} from './resources';
import { getNationWarehouses, isWarehouse } from './warehouses';
import type { FactionId } from '../nations/types';
import type { ResourceType } from '../entities/entities';
import { distanceFromBuildingFootprint } from '../entities/buildings';

type FindPath = (
  worker: Unit,
  target: PathNode,
  entities: Entity[],
) => PathNode[];

const GATHER_DISTANCE = 1.5;
const WAREHOUSE_DISTANCE = 1.5;

export const cancelGathering = (worker: Unit): void => {
  if (!isWorker(worker)) {
    return;
  }

  worker.worker.state = 'idle';
  worker.worker.resourceId = null;
  worker.worker.warehouseId = null;
  worker.worker.gatherProgress = 0;
  worker.path = [];
};

export const assignGathering = (worker: Unit, source: ResourceSource): boolean => {
  if (
    !isWorker(worker) ||
    worker.health <= 0 ||
    worker.transportId ||
    isResourceDepleted(source)
  ) {
    return false;
  }

  cancelGathering(worker);

  worker.commandsQueue = [];
  worker.activeCommand = null;
  worker.worker.resourceId = source.id;
  worker.worker.state = worker.worker.cargo.amount > 0
    ? 'movingToWarehouse'
    : 'movingToResource';

  return true;
};

const findBestPath = (
  worker: Unit,
  entities: Entity[],
  findPath: FindPath,
  candidates: PathNode[],
  bestPath: PathNode[] | null = null,
): PathNode[] | null => {
  for (const point of candidates) {
    const path = findPath(worker, point, entities);
    if (path.length > 0 && (!bestPath || path.length < bestPath.length)) {
      bestPath = path;
    }
  }
  return bestPath;
};

const moveToResource = (
  worker: Unit,
  source: ResourceSource,
  entities: Entity[],
  findPath: FindPath,
): boolean => {
  const bestPath = findBestPath(worker, entities, findPath, [
    { x: source.x - 1, y: source.y },
    { x: source.x + 1, y: source.y },
    { x: source.x, y: source.y - 1 },
    { x: source.x, y: source.y + 1 },
  ]);

  if (!bestPath) {
    return false;
  }

  worker.path = bestPath;
  return true;
};

const moveToWarehouse = (
  worker: Unit,
  entities: Entity[],
  findPath: FindPath,
): boolean => {
  if (!isWorker(worker) || worker.factionId === undefined) {
    return false;
  }

  const warehouses = getNationWarehouses(entities, worker.factionId);

  let bestPath: PathNode[] | null = null;
  let bestWarehouseId: string | null = null;

  for (const warehouse of warehouses) {
    const distance = distanceFromBuildingFootprint(worker.x, worker.y, warehouse);

    if (distance <= WAREHOUSE_DISTANCE) {
      worker.worker.warehouseId = warehouse.id;
      worker.worker.state = 'unloading';
      worker.path = [];
      return true;
    }

    const candidates: PathNode[] = [];
    const size = warehouse.sizeTiles;

    for (let i = 0; i < size; i++) {
      candidates.push(
        { x: warehouse.x - 2, y: warehouse.y + i },
        { x: warehouse.x + size + 1, y: warehouse.y + i },
        { x: warehouse.x + i, y: warehouse.y - 2 },
        { x: warehouse.x + i, y: warehouse.y + size + 1 },
      );
    }

    const path = findBestPath(worker, entities, findPath, candidates, bestPath);
    if (path !== bestPath) {
      bestPath = path;
      bestWarehouseId = warehouse.id;
    }
  }

  if (!bestPath || !bestWarehouseId) {
    return false;
  }

  worker.worker.warehouseId = bestWarehouseId;
  worker.path = bestPath;
  return true;
};

export const updateGathering = (
  entities: Entity[],
  sources: ResourceSource[],
  stocks: NationResourceStocks,
  deltaSeconds: number,
  findPath: FindPath,
  factionIds?: ReadonlySet<FactionId>,
  onGathered?: (factionId: FactionId, type: ResourceType, amount: number) => void,
): void => {
  if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) {
    return;
  }

  for (const worker of entities) {
    if (!isWorker(worker) || worker.health <= 0 || worker.transportId) {
      continue;
    }

    if (
      worker.factionId !== undefined &&
      factionIds &&
      !factionIds.has(worker.factionId)
    ) {
      continue;
    }

    const data = worker.worker;

    if (data.state === 'idle') {
      continue;
    }

    const source = sources.find(
      (item) => item.id === data.resourceId && !isResourceDepleted(item),
    );

    switch (data.state) {
      case 'movingToResource': {
        if (!source) {
          worker.path = [];
          data.state = data.cargo.amount > 0 ? 'movingToWarehouse' : 'idle';
          break;
        }

        const distance = Math.hypot(worker.x - source.x, worker.y - source.y);

        if (distance <= GATHER_DISTANCE) {
          worker.path = [];
          data.state = 'gathering';
          data.gatherProgress = 0;
          break;
        }

        if (worker.path.length === 0 && !moveToResource(
          worker, source, entities, findPath,
        )) {
          cancelGathering(worker);
        }

        break;
      }

      case 'gathering': {
        if (!source || data.cargo.amount >= WORKER_CARGO_CAPACITY) {
          data.state = data.cargo.amount > 0 ? 'movingToWarehouse' : 'idle';
          data.gatherProgress = 0;
          break;
        }

        const distance = Math.hypot(worker.x - source.x, worker.y - source.y);

        if (distance > GATHER_DISTANCE) {
          data.state = 'movingToResource';
          data.gatherProgress = 0;
          break;
        }

        data.gatherProgress += deltaSeconds * WORKER_GATHER_RATE;

        while (
          data.gatherProgress >= 1 - 1e-9 &&
          data.cargo.amount < WORKER_CARGO_CAPACITY &&
          !isResourceDepleted(source)
        ) {
          const amount = takeResource(source, 1);

          if (amount <= 0) {
            break;
          }

          if (worker.factionId !== undefined) {
            onGathered?.(worker.factionId, source.type, amount);
          }

          data.cargo.resourceType = source.type;
          data.cargo.amount += amount;
          data.gatherProgress = Math.max(0, data.gatherProgress - 1);
        }

        if (
          data.cargo.amount >= WORKER_CARGO_CAPACITY ||
          isResourceDepleted(source)
        ) {
          data.state = 'movingToWarehouse';
          data.gatherProgress = 0;
          worker.path = [];
        }

        break;
      }

      case 'movingToWarehouse':
      case 'unloading': {
        if (data.state === 'movingToWarehouse' && data.cargo.amount <= 0) {
          data.state = source ? 'movingToResource' : 'idle';
          break;
        }

        const warehouse = entities.find(
          (item) =>
            isWarehouse(item) &&
            item.id === data.warehouseId &&
            item.factionId === worker.factionId,
        );

        const warehouseNearby =
          warehouse?.kind === 'building' &&
          distanceFromBuildingFootprint(
            worker.x, worker.y, warehouse,
          ) <= WAREHOUSE_DISTANCE;

        if (data.state === 'movingToWarehouse') {
          if (warehouseNearby) {
            worker.path = [];
            data.state = 'unloading';
            break;
          }

          if (!warehouse) {
            data.warehouseId = null;
            worker.path = [];
          }

          if (worker.path.length === 0 && !moveToWarehouse(
            worker, entities, findPath,
          )) {
            cancelGathering(worker);
          }

          break;
        }

        if (!warehouseNearby) {
          data.warehouseId = null;
          data.state = 'movingToWarehouse';
          break;
        }

        if (
          worker.factionId !== undefined &&
          data.cargo.resourceType !== null &&
          data.cargo.amount > 0
        ) {
          addNationResource(
            stocks,
            worker.factionId,
            data.cargo.resourceType,
            data.cargo.amount,
          );

          data.cargo.amount = 0;
          data.cargo.resourceType = null;
        }

        data.warehouseId = null;
        data.gatherProgress = 0;
        data.state = source ? 'movingToResource' : 'idle';

        break;
      }
    }
  }

  for (let i = sources.length - 1; i >= 0; i--) {
    const source = sources[i];

    if (source && isResourceDepleted(source)) {
      sources.splice(i, 1);
    }
  }
};