import { BUILDING_COSTS, UNIT_COSTS, missingCost, spendCost } from '../resources/costs';
import { defaultWeapon } from '../combat/weapons';
import type { GameEvent } from '../../store/game';

import { canTraverseTerrain, findNearestTerrainTile, isInsideMap } from '../map/terrain';

import {
  isWorker,
  movementSpeed,
  restoreEntityCharacteristics,
  type Building,
  type Entity,
  type ICommand,
  type Unit,
} from '../entities/entities';

import { buildingFootprintsOverlap, distanceFromBuildingFootprint } from '../entities/buildings';

import { requestBoard, disembark, updateTransports } from '../movement/transports';

import { canAddEntity, canPlaceUnit, resolveEntityCollisions } from '../movement/collision';

import {
  spawnFromBuilding,
  type CombatDiplomacy,
  type createUnitActions,
} from '../combat/unitActions';

import { findPath } from '../movement/pathfinding';
import { updateUnitPose } from '../presentation/unitPresentation';
import { assignGathering, cancelGathering, updateGathering } from '../resources/gathering';
import type { ResourceSource, NationResourceStocks } from '../resources/resources';
import type { FactionId } from '../nations/types';
import { applyDiplomacyEvent } from '../diplomacy/events';

interface FrameResources {
  sources: ResourceSource[];
  stocks: NationResourceStocks;
  report?: (message: string) => void;
  reportDiplomacy?: (message: string) => void;
  factionIds?: ReadonlySet<FactionId>;
  playerFactionId?: FactionId;
  diplomacy?: CombatDiplomacy;
  autoCombat?: boolean;
}

type Combat = ReturnType<typeof createUnitActions>;

interface Position {
  x: number;
  y: number;
}

interface MovementStep extends Position {
  direct: boolean;
}

const UNIT_SEPARATION = 0.8;
const EPSILON = 0.0001;
const MAX_FRAME_DELTA = 0.1;

const DETOUR_ANGLES = [
  Math.PI / 4,
  Math.PI * 0.4,
  Math.PI / 2,
  Math.PI * 0.65,
];

const findUnit = (entities: Entity[], id: string) =>
  entities.find((entity): entity is Unit => entity.kind === 'unit' && entity.id === id);

const findBuilding = (entities: Entity[], id: string) =>
  entities.find((entity): entity is Building =>
    entity.kind === 'building' && entity.id === id);

const isNearBuilding = (
  x: number,
  y: number,
  entities: Entity[],
): boolean => {
  return entities.some(
    (entity) =>
      entity.kind === 'building' &&
      distanceFromBuildingFootprint(x, y, entity) <
        UNIT_SEPARATION - EPSILON,
  );
};

const isBlockedFor = (
  entities: Entity[],
  movementType: Unit['movementType'],
  x: number,
  y: number,
): boolean => {
  return !isInsideMap(x, y) ||
    !canTraverseTerrain(x, y, movementType) ||
    isNearBuilding(x, y, entities);
};

const findUnitPath = (
  unit: Unit,
  target: Position,
  entities: Entity[],
) => {
  return findPath(
    unit.x,
    unit.y,
    target.x,
    target.y,
    (x, y) => {
      if (!canTraverseTerrain(x, y, unit.movementType)) return true;

      const isTarget = x === Math.round(target.x) && y === Math.round(target.y);
      const isStart = x === Math.round(unit.x) && y === Math.round(unit.y);

      if (isTarget && !isNearBuilding(target.x, target.y, entities)) return false;
      if (isStart && !isNearBuilding(unit.x, unit.y, entities)) return false;
      return isBlockedFor(entities, unit.movementType, x, y);
    },
  );
};

const executeCombatCommand = (
  unit: Unit,
  command: ICommand,
  entities: Entity[],
  combat: Combat,
): boolean => {
  switch (command.type) {
    case 'ATTACK': {
      const target = entities.find(entity => entity.id === command.targetId);
      return target ? combat.attack(unit, target) : false;
    }

    case 'HEAL':
      return combat.heal(unit);

    case 'ATTACK_MOVE':
      return combat.attackMove(unit, command);

    default:
      return combat.move(unit, command);
  }
};

const startCommand = (
  unit: Unit,
  command: ICommand,
  entities: Entity[],
  combat?: Combat,
): void => {
  if (combat) {
    unit.activeCommand = executeCombatCommand(unit, command, entities, combat)
      ? command : null;
    return;
  }

  unit.activeCommand = command;
  unit.path = findUnitPath(unit, command, entities);

  if (unit.path.length === 0) {
    unit.activeCommand = null;
  }
};

const finishCommandIfNeeded = (unit: Unit, entities: Entity[], combat?: Combat): void => {
  if (unit.path.length || combat?.isBusy(unit.id)) return;
  unit.activeCommand = null;
  while (!unit.activeCommand && unit.commandsQueue.length) {
    const next = unit.commandsQueue.shift()!;
    if (['MOVE', 'ATTACK_MOVE', 'ATTACK', 'HEAL'].includes(next.type)) {
      startCommand(unit, next, entities, combat);
    }
  }
};

const isBuildingPositionFree = (
  building: Building,
  x: number,
  y: number,
  entities: Entity[],
): boolean => {
  const candidate = { ...building, x, y };
  const size = Math.max(1, Math.round(building.sizeTiles));

  if (
    !isInsideMap(x, y) ||
    !isInsideMap(x + size - 1, y + size - 1)
  ) {
    return false;
  }

  return entities.every((entity) => {
    if (entity.id === building.id) return true;
    if (entity.kind === 'building') return !buildingFootprintsOverlap(candidate, entity, 1);
    return distanceFromBuildingFootprint(entity.x, entity.y, candidate) >= UNIT_SEPARATION;
  });
};

const addEntity = (entities: Entity[], entity: Entity): boolean => {
  if (!canAddEntity(entity, entities)) return false;
  entities.push(cloneFrameEntity(entity, false));
  return true;
};

const removeOrDamage = (
  entities: Entity[],
  event: Extract<GameEvent, { type: 'ENTITY_REMOVED' | 'DAMAGE_REQUESTED' }>,
): void => {
  const index = entities.findIndex(entity => entity.id === event.entityId);
  if (index < 0) return;
  if (event.type === 'DAMAGE_REQUESTED') {
    if (!Number.isFinite(event.amount) || event.amount < 0) return;
    const entity = entities[index];
    entity.health -= event.amount;
    if (entity.health > 0) return;
  }
  entities.splice(index, 1);
};

const isRallyPositionOccupied = (
  entities: Entity[],
  unit: Unit,
  x: number,
  y: number,
): boolean => {
  return entities.some((entity) => {
    if (entity.id === unit.id) return false;
    if (entity.kind === 'building') {
      return distanceFromBuildingFootprint(x, y, entity) < UNIT_SEPARATION;
    }
    if (entity.transportId) return false;
    if (Math.hypot(entity.x - x, entity.y - y) < 0.85) return true;

    const destination = entity.path.at(-1);
    return destination !== undefined &&
      Math.hypot(destination.x - x, destination.y - y) < 0.85;
  });
};

const isAllowedSpawnBuilding = (
  building: Building,
  resources?: FrameResources,
  requesterFactionId?: FactionId,
): boolean => {
  if (building.factionId === undefined) return false;

  if (
    resources?.factionIds &&
    !resources.factionIds.has(building.factionId)
  ) {
    return false;
  }

  const allowedFactionId = requesterFactionId ?? resources?.playerFactionId;
  return (
    allowedFactionId === undefined ||
    building.factionId === allowedFactionId
  );
};

const canPlaceBuildingOnTerrain = (building: Building): boolean => {
  const size = Math.floor(building.sizeTiles);
  for (let dx = 0; dx < size; dx++) {
    for (let dy = 0; dy < size; dy++) {
      const x = building.x + dx;
      const y = building.y + dy;
      if (!isInsideMap(x, y) || !canTraverseTerrain(x, y, 'land')) return false;
    }
  }
  return true;
};

const purchaseEntity = (
  entities: Entity[],
  entity: Entity,
  resources?: FrameResources,
): void => {
  let cost;
  if (entity.kind === 'building') {
    cost = BUILDING_COSTS[entity.typeId];
  } else if (isWorker(entity)) {
    cost = UNIT_COSTS.worker;
  } else {
    const weapon = entity.weapon ?? defaultWeapon(entity.color);
    cost = UNIT_COSTS[weapon];
  }
  const stock = entity.factionId === undefined
    ? undefined
    : resources?.stocks[entity.factionId];
  if (!cost || !stock) {
    resources?.report?.('Не найдены стоимость или запасы нации.');
    return;
  }
  const missing = missingCost(stock, cost);
  if (missing) {
    resources?.report?.(`Недостаточно ресурсов: ${missing}`);
    return;
  }
  const validTerrain = entity.kind !== 'building' || canPlaceBuildingOnTerrain(entity);
  if (!validTerrain || !addEntity(entities, entity)) {
    resources?.report?.('Нельзя разместить объект в этом месте.');
    return;
  }
  spendCost(stock, cost);
  resources?.report?.('');
};

const handleSpawnRequest = (
  entities: Entity[],
  event: Extract<GameEvent, { type: 'SPAWN_REQUESTED' }>,
  combat?: Combat,
  resources?: FrameResources,
): void => {
  const building = findBuilding(
    entities,
    event.buildingId,
  );

  if (!building || !isAllowedSpawnBuilding(building, resources, event.factionId)) return;

  const report =
    event.factionId === undefined || event.factionId === resources?.playerFactionId
      ? resources?.report
      : undefined;

  let cost = UNIT_COSTS.worker;
  if (event.role !== 'worker') {
    const weapon = building.spawnType === 'water'
      ? 'harpoon'
      : event.weapon ?? defaultWeapon(building.color);
    cost = UNIT_COSTS[weapon];
  }
  const stock = building.factionId === undefined
    ? undefined
    : resources?.stocks[building.factionId];
  const missing = missingCost(stock, cost);
  if (missing) {
    report?.(`Недостаточно ресурсов: ${missing}`);
    return;
  }
  if (!stock) {
    report?.('Недостаточно ресурсов: запасы нации не найдены');
    return;
  }
  const unit = spawnFromBuilding(
    entities,
    building,
    event.weapon,
    event.role,
  );

  if (!unit) {
    report?.('Не удалось создать персонажа: нет места или достигнут лимит.');
    return;
  }
  spendCost(stock, cost);
  report?.('');
  if (!combat) return;

  combat.effect(building.id).smoke = 1.5;

  if (!building.rallyPoint) return;

  const point = findNearestTerrainTile(
    building.rallyPoint.x,
    building.rallyPoint.y,
    unit.movementType,
    (x, y) => isRallyPositionOccupied(
      entities,
      unit,
      x,
      y,
    ),
  );

  if (point) {
    combat.move(unit, point);
  }
};

type OrderEvent = Extract<GameEvent, {
  type: 'MOVE_REQUESTED' | 'ATTACK_REQUESTED' | 'HEAL_REQUESTED';
}>;

const issueOrder = (entities: Entity[], event: OrderEvent, combat?: Combat): void => {
  const unit = entities.find(item => item.id === event.entityId);
  if (!unit) return;

  if (unit.kind === 'building') {
    if (event.type !== 'MOVE_REQUESTED') return;
    const x = Math.round(event.target.x);
    const y = Math.round(event.target.y);
    if (isBuildingPositionFree(unit, x, y, entities)) unit.path = [{ x, y }];
    return;
  }

  let command: ICommand;
  if (event.type === 'MOVE_REQUESTED') {
    if (unit.transportId) return;
    if (isWorker(unit) && unit.worker.state !== 'idle') cancelGathering(unit);
    delete unit.boardingTargetId;
    command = {
      type: event.attackMove ? 'ATTACK_MOVE' : 'MOVE',
      x: event.target.x,
      y: event.target.y,
    };
  } else {
    if (!combat) return;
    command = event.type === 'ATTACK_REQUESTED'
      ? { type: 'ATTACK', x: 0, y: 0, targetId: event.targetId }
      : { type: 'HEAL', x: unit.x, y: unit.y };
  }

  if (event.queued && (unit.activeCommand || unit.path.length || combat?.isBusy(unit.id))) {
    unit.commandsQueue.push(command);
    return;
  }

  if (event.type === 'ATTACK_REQUESTED') {
    delete unit.boardingTargetId;
    unit.commandsQueue = [];
    // Repeating the same attack must preserve the prepared blow.
    if (combat && !combat.isAttacking(unit.id, event.targetId)) combat.cancel(unit);
  } else if (event.type === 'MOVE_REQUESTED' && !event.queued) {
    unit.commandsQueue = [];
    unit.activeCommand = null;
    unit.path = [];
  }
  startCommand(unit, command, entities, combat);
};

const applyEvents = (
  entities: Entity[],
  events: GameEvent[],
  combat?: Combat,
  resources?: FrameResources,
): void => {
  for (const event of events) {
    switch (event.type) {
      case 'ALLIANCE_REQUESTED':
      case 'RIVALRY_DECLARED': {
        if (
          !resources?.diplomacy ||
          resources.playerFactionId === undefined
        ) {
          break;
        }

        const message = applyDiplomacyEvent(
          event,
          entities,
          resources.diplomacy,
          resources.playerFactionId,
        );

        resources.reportDiplomacy?.(message);
        combat?.setDiplomacy(resources.diplomacy);

        break;
      }
      case 'RESOURCE_ADDED': {
        if (resources && !resources.sources.some(
          (source) => source.id === event.resource.id,
        )) {
          resources.sources.push({ ...event.resource });
        }
        break;
      }
      case 'RESOURCE_REMOVED': {
        if (!resources) break;
        const index = resources.sources.findIndex(source => source.id === event.resourceId);
        if (index >= 0) resources.sources.splice(index, 1);
        break;
      }
      case 'GATHER_REQUESTED': {
        const unit = findUnit(entities, event.entityId);
        const source = resources?.sources.find(
          (item) => item.id === event.resourceId,
        );
        if (unit && source && assignGathering(unit, source)) {
          combat?.cancel(unit);
          delete unit.boardingTargetId;
        }
        break;
      }

      case 'ENTITY_ADDED':
        if (event.purchase) purchaseEntity(entities, event.entity, resources);
        else addEntity(entities, event.entity);
        break;

      case 'ENTITY_REMOVED':
      case 'DAMAGE_REQUESTED':
        removeOrDamage(entities, event);
        break;

      case 'SPAWN_REQUESTED':
        handleSpawnRequest(entities, event, combat, resources);
        break;

      case 'BOARD_REQUESTED': {
        const unit = findUnit(entities, event.entityId);
        const boat = findUnit(entities, event.boatId);

        if (
          unit &&
          boat &&
          requestBoard(entities, unit, boat, resources?.diplomacy)
        ) {
          if (isWorker(unit)) {
            const boardingPath = unit.path;
            cancelGathering(unit);
            unit.path = boardingPath;
          }
          combat?.cancel(unit);
        }

        break;
      }

      case 'DISEMBARK_REQUESTED': {
        const boat = findUnit(entities, event.boatId);
        if (boat) disembark(entities, boat);
        break;
      }

      case 'RALLY_REQUESTED': {
        const building = findBuilding(entities, event.buildingId);
        if (!building) break;
        const { x, y } = event.target;
        const point = findNearestTerrainTile(x, y, building.spawnType ?? 'land');
        if (point) building.rallyPoint = point;
        break;
      }

      case 'HOLD_REQUESTED': {
        const unit = findUnit(entities, event.entityId);
        if (!unit) break;
        if (isWorker(unit)) cancelGathering(unit);
        if (!combat) break;
        delete unit.boardingTargetId;
        combat.hold(unit);
        unit.commandsQueue = [];
        unit.activeCommand = null;
        break;
      }

      case 'ATTACK_REQUESTED':
      case 'HEAL_REQUESTED':
      case 'MOVE_REQUESTED':
        issueOrder(entities, event, combat);
        break;
    }
  }
};

const findSafeUnitStep = (
  unit: Unit,
  target: Position,
  step: number,
  entities: Entity[],
  dt: number,
): MovementStep => {
  const avoidance = unit.avoidance ?? (
    unit.avoidance = {
      side: unit.id.charCodeAt(unit.id.length - 1) % 2
        ? -1
        : 1,
      blocked: 0,
      wait: 0,
    }
  );

  if (avoidance.wait > 0) {
    avoidance.wait = Math.max(
      0,
      avoidance.wait - dt,
    );

    return {
      x: unit.x,
      y: unit.y,
      direct: false,
    };
  }

  const dx = target.x - unit.x;
  const dy = target.y - unit.y;
  const distance = Math.hypot(dx, dy);

  if (distance < EPSILON) {
    return {
      x: target.x,
      y: target.y,
      direct: true,
    };
  }

  const directX = distance <= step
    ? target.x
    : unit.x + (dx / distance) * step;

  const directY = distance <= step
    ? target.y
    : unit.y + (dy / distance) * step;

  if (
    canPlaceUnit(
      unit,
      directX,
      directY,
      entities,
    )
  ) {
    avoidance.blocked = 0;

    return {
      x: directX,
      y: directY,
      direct: true,
    };
  }

  // Preserve the detour side between frames to avoid jitter.
  const sideX = -dy / distance;
  const sideY = dx / distance;

  for (const angle of DETOUR_ANGLES) {
    const directionX =
      dx / distance * Math.cos(angle) +
      sideX * Math.sin(angle) * avoidance.side;

    const directionY =
      dy / distance * Math.cos(angle) +
      sideY * Math.sin(angle) * avoidance.side;

    const x = unit.x + directionX * step;
    const y = unit.y + directionY * step;

    if (canPlaceUnit(unit, x, y, entities)) {
      avoidance.blocked = 0;

      return {
        x,
        y,
        direct: false,
      };
    }
  }

  avoidance.blocked += dt;

  if (avoidance.blocked >= 0.6) {
    avoidance.side *= -1;
    avoidance.blocked = 0;
    avoidance.wait = 0.15;
  }

  return {
    x: unit.x,
    y: unit.y,
    direct: false,
  };
};

const isPathSegmentClear = (
  unit: Unit,
  target: Position,
  entities: Entity[],
): boolean => {
  const distance = Math.hypot(
    target.x - unit.x,
    target.y - unit.y,
  );

  const samples = Math.max(
    1,
    Math.ceil(distance * 10),
  );

  for (let i = 1; i <= samples; i++) {
    const x =
      unit.x + (target.x - unit.x) * i / samples;

    const y =
      unit.y + (target.y - unit.y) * i / samples;

    if (
      !canTraverseTerrain(x, y, unit.movementType) ||
      isNearBuilding(x, y, entities)
    ) {
      return false;
    }
  }

  return true;
};

const advanceMovement = (
  entities: Entity[],
  deltaSeconds: number,
  combat?: Combat,
): void => {
  for (const entity of entities) {
    if (entity.kind === 'unit') {
      if (entity.transportId) continue;
      if (!entity.path.length) finishCommandIfNeeded(entity, entities, combat);
    }

    let target = entity.path[0];
    if (!target) continue;

    if (entity.kind === 'unit') {
      // A collision can push a unit off its planned route.
      if (!isPathSegmentClear(entity, target, entities)) {
        const destination = entity.path[entity.path.length - 1]!;
        entity.path = findUnitPath(entity, destination, entities);
        target = entity.path[0];
      }
      if (target && isBlockedFor(entities, entity.movementType, target.x, target.y)) {
        entity.path = findUnitPath(entity, target, entities);
        target = entity.path[0];
      }
      if (!target) {
        finishCommandIfNeeded(entity, entities, combat);
        continue;
      }
    }

    const dx = target.x - entity.x;
    const dy = target.y - entity.y;
    const distance = Math.hypot(dx, dy);
    const speed = entity.kind === 'unit' ? movementSpeed(entity) : entity.speed;
    const step = speed * deltaSeconds;
    const reachedTarget = distance <= step || distance < EPSILON;

    if (entity.kind === 'unit') {
      const next = findSafeUnitStep(entity, target, step, entities, deltaSeconds);
      entity.x = next.x;
      entity.y = next.y;
      if (next.direct && reachedTarget) entity.path.shift();
      if (!entity.path.length) finishCommandIfNeeded(entity, entities, combat);
      continue;
    }

    const nextX = reachedTarget ? target.x : entity.x + (dx / distance) * step;
    const nextY = reachedTarget ? target.y : entity.y + (dy / distance) * step;
    if (!isBuildingPositionFree(entity, nextX, nextY, entities)) {
      entity.path = [];
      continue;
    }

    entity.x = nextX;
    entity.y = nextY;
    if (reachedTarget) entity.path.shift();
  }
};

const cloneFrameEntity = (entity: Entity, cloneAvoidance = true): Entity =>
  restoreEntityCharacteristics({
    ...entity,
    ...(cloneAvoidance && entity.kind === 'unit' && entity.avoidance
      ? { avoidance: { ...entity.avoidance } } : {}),
    ...(entity.kind === 'unit' && entity.worker
      ? { worker: { ...entity.worker, cargo: { ...entity.worker.cargo } } }
      : {}),
    path: entity.path.map(point => ({ ...point })),
    commandsQueue: entity.commandsQueue.map(command => ({ ...command })),
    activeCommand: entity.activeCommand ? { ...entity.activeCommand } : null,
  });

export const advanceFrame = (
  currentEntities: Entity[],
  pendingEvents: GameEvent[],
  deltaSeconds: number,
  combat?: Combat,
  resources?: FrameResources,
): Entity[] => {
  // Prepare the next frame state.
  const entities = currentEntities.map(entity => cloneFrameEntity(entity));

  combat?.setEntities(entities);
  combat?.setDiplomacy(resources?.diplomacy);

  // Process all pending game events.
  applyEvents(entities, pendingEvents, combat, resources);

  const dt = Math.max(0, Math.min(deltaSeconds, MAX_FRAME_DELTA));

  // Update gameplay systems.
  updateTransports(entities, combat, resources?.diplomacy);
  combat?.tick(dt, resources?.autoCombat ?? true);
  if (resources) {
    updateGathering(
      entities,
      resources.sources,
      resources.stocks,
      dt,
      findUnitPath,
      resources.factionIds,
    );
  }
  advanceMovement(entities, dt, combat);
  resolveEntityCollisions(entities);
  updateTransports(entities, combat, resources?.diplomacy);

  // Update unit presentation using the previous frame.
  const previous = new Map(currentEntities.map(entity => [entity.id, entity]));
  for (const entity of entities) {
    if (entity.kind === 'unit') {
      updateUnitPose(entity, previous.get(entity.id));
    }
  }

  return entities;
};