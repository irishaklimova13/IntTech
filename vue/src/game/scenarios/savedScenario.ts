import type { Entity, ResourceType } from '../entities/entities';
import type { MapModel } from '../map/mapModel';
import type { GameState } from '../../store/game';
import type { ResourceSource } from '../resources/resources';
import { RESOURCE_NAMES } from '../resources/resources';
import {
  createMapBounds, getMapTileIndex, isPointInsideBounds, isValidSectionCount, SECTION_SIZE,
} from '../map/mapModel';
import { getActiveMap, setActiveMap, getTerrainAt, canTraverseTerrain } from '../map/terrain';
import { buildingOccupiesTile, getBuildingType } from '../entities/buildings';
import { canAddEntity } from '../movement/collision';
import { WEAPONS } from '../combat/weapons';
import { getFactionRelation } from '../diplomacy/relations';
import type { MapMemory } from '../map/mapMemory';
import { BOAT_CAPACITY, passengersOf } from '../movement/transports';
import { isFriendly } from '../combat/hostility';

export const SCENARIO_VERSION = 1;

export interface SavedScenario {
  version: number;
  map: MapModel;
  entities: Entity[];
  resourceSources: ResourceSource[];
  factions: GameState['factions'];
  factionRelations: GameState['factionRelations'];
  playerFactionId: GameState['playerFactionId'];
  nextFactionId: GameState['nextFactionId'];
  nationResourceStocks: GameState['nationResourceStocks'];
  gatheredResources?: GameState['gatheredResources'];
  destroyedObjects?: GameState['destroyedObjects'];
  factionMapMemory?: Record<string, {
    tiles: number[];
    buildings: MapMemory['buildings'];
  }>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

const isAmount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

const isNonNegative = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const isInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value);

const hasKey = (object: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(object, key);

const resourceTypes = Object.keys(RESOURCE_NAMES) as ResourceType[];

function validateMap(map: unknown): asserts map is MapModel {
  if (!isRecord(map) || !isInteger(map.sections) || !isValidSectionCount(map.sections)) {
    throw new Error('Недопустимый размер карты.');
  }
  const size = map.sections * SECTION_SIZE;
  const bounds = createMapBounds(size);
  if (map.size !== size || map.sectionSize !== SECTION_SIZE ||
      !isRecord(map.bounds) || map.bounds.minX !== bounds.minX ||
      map.bounds.maxX !== bounds.maxX || map.bounds.minY !== bounds.minY ||
      map.bounds.maxY !== bounds.maxY) {
    throw new Error('Некорректные границы карты.');
  }
  if (!Array.isArray(map.tiles) || map.tiles.length !== size * size) {
    throw new Error('Некорректное количество клеток.');
  }
  for (let i = 0; i < map.tiles.length; i++) {
    const tile = map.tiles[i];
    const x = bounds.minX + Math.floor(i / size);
    const y = bounds.minY + i % size;
    if (!isRecord(tile) || tile.x !== x || tile.y !== y ||
        (tile.terrain !== 'land' && tile.terrain !== 'water')) {
      throw new Error('Некорректная клетка карты.');
    }
  }
  if (!Array.isArray(map.bridges)) throw new Error('Некорректный список мостов.');
  const bridges = new Set<string>();
  for (const bridge of map.bridges) {
    if (!isRecord(bridge) || !isInteger(bridge.x) || !isInteger(bridge.y) ||
        !isPointInsideBounds(bridge.x, bridge.y, bounds)) {
      throw new Error('Некорректные координаты моста.');
    }
    const key = `${bridge.x}:${bridge.y}`;
    const index = getMapTileIndex({ bounds, size }, bridge.x, bridge.y);
    if (bridges.has(key) || map.tiles[index]?.terrain !== 'water') {
      throw new Error('Некорректное расположение моста.');
    }
    bridges.add(key);
  }
}

// Semantic checks follow validateScenarioShape in parseScenario.
function validateFactions(scenario: SavedScenario): void {
  const { factions, playerFactionId, nextFactionId, factionRelations } = scenario;
  if (!factions.length) throw new Error('Некорректные данные наций.');
  const ids = new Set<number>();
  for (const { id } of factions) {
    if (id === 0 || ids.has(id)) throw new Error('Некорректная нация.');
    ids.add(id);
  }
  const player = factions.find(faction => faction.id === playerFactionId);
  if (!player || player.isEnemy || factions.some(faction => faction.id >= nextFactionId)) {
    throw new Error('Некорректные идентификаторы наций.');
  }
  for (const key of Object.keys(factionRelations)) {
    const [first, second] = key.split(':').map(Number);
    if (first === undefined || second === undefined || !ids.has(first) ||
        !ids.has(second) || first >= second || key !== `${first}:${second}`) {
      throw new Error('Некорректные отношения наций.');
    }
  }
  for (const faction of factions) {
    const relation = getFactionRelation(factionRelations, factions, player.id, faction.id);
    if (faction.isEnemy !== (relation === 'rival')) {
      throw new Error('Отношения с игроком не соответствуют настройкам нации.');
    }
  }
}

function validateEntityCommon(entity: unknown): asserts entity is Record<string, unknown> {
  if (!isRecord(entity) || !isText(entity.id) || !isText(entity.color) ||
      !isInteger(entity.x) || !isInteger(entity.y) || !isAmount(entity.factionId) ||
      !isNonNegative(entity.hp) || !isNonNegative(entity.maxHp) ||
      entity.hp <= 0 || entity.hp > entity.maxHp || entity.health !== entity.hp ||
      entity.maxHealth !== entity.maxHp || typeof entity.isSelected !== 'boolean' ||
      !isNonNegative(entity.speed) || !Array.isArray(entity.path) || entity.path.length ||
      !Array.isArray(entity.commandsQueue) || entity.commandsQueue.length ||
      entity.activeCommand !== null || (entity.groupId !== undefined &&
      !isText(entity.groupId) && !isFiniteNumber(entity.groupId))) {
    throw new Error('Некорректные характеристики объекта.');
  }
}

function validateWorker(entity: Record<string, unknown>): void {
  const worker = entity.worker;
  if (entity.movementType !== 'land' || entity.weapon !== undefined ||
      !isRecord(worker) || worker.state !== 'idle' || !isRecord(worker.cargo) ||
      worker.cargo.amount !== 0 || worker.cargo.resourceType !== null ||
      worker.resourceId !== null || worker.warehouseId !== null ||
      worker.gatherProgress !== 0) {
    throw new Error('Некорректное начальное состояние рабочего.');
  }
}

function validatePose(pose: unknown): void {
  if (pose === undefined) return;
  if (!isRecord(pose) || typeof pose.moving !== 'boolean' ||
      !isNonNegative(pose.phase) || !isFiniteNumber(pose.facingX) ||
      !isFiniteNumber(pose.facingY) || !isAmount(pose.direction) || pose.direction > 7) {
    throw new Error('Некорректное состояние анимации.');
  }
}

function validateAvoidance(value: unknown): void {
  if (value === undefined) return;
  if (!isRecord(value) || !isFiniteNumber(value.side) ||
      !isNonNegative(value.blocked) || !isNonNegative(value.wait)) {
    throw new Error('Некорректные параметры обхода препятствий.');
  }
}

function validateUnit(entity: Record<string, unknown>): void {
  if ((entity.transportId !== undefined && !isText(entity.transportId)) ||
      entity.boardingTargetId !== undefined ||
      (entity.movementType !== 'land' && entity.movementType !== 'water') ||
      !isNonNegative(entity.strength) || !isNonNegative(entity.attackSpeed) ||
      !isNonNegative(entity.attackRange) || !isNonNegative(entity.radius) ||
      entity.movementSpeed !== entity.speed || entity.attackDamage !== entity.strength ||
      (entity.role !== undefined && entity.role !== 'worker' && entity.role !== 'combat') ||
      (entity.stance !== undefined && entity.stance !== 'defensive' &&
      entity.stance !== 'hold') ||
      (entity.producerId !== undefined && !isText(entity.producerId))) {
    throw new Error('Некорректный персонаж.');
  }
  validatePose(entity.pose);
  validateAvoidance(entity.avoidance);
  if (entity.role === 'worker') {
    validateWorker(entity);
  } else if (entity.worker !== undefined || !isText(entity.weapon) ||
      !hasKey(WEAPONS, entity.weapon) ||
      (entity.weapon === 'harpoon') !== (entity.movementType === 'water')) {
    throw new Error('Некорректный тип персонажа.');
  }
}

function validateBuilding(entity: Record<string, unknown>): void {
  const type = isText(entity.typeId) ? getBuildingType(entity.typeId) : undefined;
  if (!type || entity.sizeTiles !== type.sizeTiles || !isText(entity.name) ||
      !isNonNegative(entity.height3d) ||
      (entity.spawnType !== undefined && entity.spawnType !== 'land' &&
      entity.spawnType !== 'water')) {
    throw new Error('Некорректный тип здания.');
  }
  const point = entity.rallyPoint;
  if (point !== undefined && (!isRecord(point) ||
      !isFiniteNumber(point.x) || !isFiniteNumber(point.y))) {
    throw new Error('Некорректная точка сбора.');
  }
}

function validateEntityShape(entity: unknown): asserts entity is Entity {
  validateEntityCommon(entity);
  if (entity.kind === 'unit') validateUnit(entity);
  else if (entity.kind === 'building') validateBuilding(entity);
  else throw new Error('Неизвестный вид объекта.');
}

function validateEntityPlacement(entity: Entity): void {
  if (entity.kind === 'unit') {
    if (!canTraverseTerrain(entity.x, entity.y, entity.movementType)) {
      throw new Error('Персонаж находится на недопустимой местности.');
    }
    return;
  }
  for (let x = entity.x; x < entity.x + entity.sizeTiles; x++) {
    for (let y = entity.y; y < entity.y + entity.sizeTiles; y++) {
      if (getTerrainAt(x, y) !== 'land') {
        throw new Error('Здание находится на недопустимой местности.');
      }
    }
  }
}

function validatePassenger(entity: Entity, scenario: SavedScenario): boolean {
  if (entity.kind !== 'unit' || entity.transportId === undefined) {
    return false;
  }

  const transport = scenario.entities.find(
    item => item.id === entity.transportId,
  );

  if (!transport || transport.kind !== 'unit' ||
      transport.movementType !== 'water' ||
      transport.transportId !== undefined ||
      entity.movementType !== 'land' ||
      !isFriendly(entity, transport, scenario) ||
      transport.x !== entity.x || transport.y !== entity.y ||
      passengersOf(scenario.entities, transport.id).length > BOAT_CAPACITY) {
    throw new Error('Некорректное размещение пассажира.');
  }

  return true;
}

function validateEntities(scenario: SavedScenario): void {
  const placed: Entity[] = [];
  const ids = new Set<string>();

  for (const entity of scenario.entities) {
    if (!scenario.factions.some(faction => faction.id === entity.factionId)) {
      throw new Error('Объект принадлежит неизвестной нации.');
    }

    if (ids.has(entity.id)) {
      throw new Error('Объекты повторяются.');
    }

    ids.add(entity.id);

    if (validatePassenger(entity, scenario)) {
      continue;
    }

    validateEntityPlacement(entity);

    if (!canAddEntity(entity, placed)) {
      throw new Error('Объекты пересекаются.');
    }

    placed.push(entity);
  }
}

function validateResources(scenario: SavedScenario): void {
  const { resourceSources, nationResourceStocks, factions, entities } = scenario;
  const ids = new Set(entities.map(entity => entity.id));
  const positions = new Set<string>();
  for (const source of resourceSources) {
    if (ids.has(source.id) || source.amount === 0 ||
        getTerrainAt(source.x, source.y) !== 'land') {
      throw new Error('Некорректный источник ресурсов.');
    }
    const key = `${source.x}:${source.y}`;
    const occupied = entities.some(entity => entity.kind === 'building'
      ? buildingOccupiesTile(entity, source.x, source.y)
      : entity.x === source.x && entity.y === source.y);
    if (occupied || positions.has(key)) throw new Error('Источник ресурсов пересекает объект.');
    ids.add(source.id);
    positions.add(key);
  }
  for (const faction of factions) {
    if (!hasKey(nationResourceStocks, String(faction.id))) {
      throw new Error('Некорректные запасы нации.');
    }
  }
  for (const id of Object.keys(nationResourceStocks)) {
    if (!factions.some(faction => String(faction.id) === id)) {
      throw new Error('Запасы принадлежат неизвестной нации.');
    }
  }
}

function validateMapMemory(scenario: SavedScenario): void {
  const memory = scenario.factionMapMemory;
  if (memory === undefined) return;

  if (!isRecord(memory)) {
    throw new Error('Некорректная память карты.');
  }

  for (const [id, data] of Object.entries(memory)) {
    const faction = scenario.factions.find(
      faction => String(faction.id) === id,
    );

    if (!faction || !isRecord(data) ||
        !Array.isArray(data.tiles) ||
        data.tiles.length !== scenario.map.size ** 2 ||
        !data.tiles.every(tile => tile === 0 || tile === 1 || tile === 2) ||
        !isRecord(data.buildings)) {
      throw new Error('Некорректная память нации.');
    }

    for (const [key, building] of Object.entries(data.buildings)) {
      if (!isRecord(building) || !isText(building.id) ||
          building.id !== key || !isText(building.name) ||
          !isText(building.color) || !isText(building.typeId) ||
          !isInteger(building.x) || !isInteger(building.y) ||
          !isAmount(building.sizeTiles) || building.sizeTiles === 0 ||
          !isNonNegative(building.height3d) ||
          !isAmount(building.factionId)) {
        throw new Error('Некорректное запомненное здание.');
      }

      const type = getBuildingType(building.typeId);
      const bounds = scenario.map.bounds;

      if (!type || building.sizeTiles !== type.sizeTiles ||
          !isPointInsideBounds(building.x, building.y, bounds) ||
          !isPointInsideBounds(
            building.x + building.sizeTiles - 1, building.y + building.sizeTiles - 1, bounds,
          )) {
        throw new Error('Некорректное расположение запомненного здания.');
      }
    }
  }
}

function validateScenarioShape(data: unknown): asserts data is SavedScenario {
  if (!isRecord(data) || data.version !== SCENARIO_VERSION) {
    throw new Error('Неподдерживаемая версия сценария.');
  }
  validateMap(data.map);
  if (!Array.isArray(data.entities) || !Array.isArray(data.factions) ||
      !Array.isArray(data.resourceSources) || !isRecord(data.factionRelations) ||
      !isRecord(data.nationResourceStocks) || !isAmount(data.playerFactionId) ||
      !isAmount(data.nextFactionId)) {
    throw new Error('Некорректная структура сценария.');
  }
  for (const entity of data.entities) validateEntityShape(entity);
  for (const faction of data.factions) {
    if (!isRecord(faction) || !isAmount(faction.id) || !isText(faction.name) ||
        !isText(faction.color) || typeof faction.isEnemy !== 'boolean') {
      throw new Error('Некорректная нация.');
    }
  }
  for (const relation of Object.values(data.factionRelations)) {
    if (relation !== 'allied' && relation !== 'rival') {
      throw new Error('Некорректные отношения наций.');
    }
  }
  for (const source of data.resourceSources) {
    if (!isRecord(source) || !isText(source.id) || !isText(source.type) ||
        !hasKey(RESOURCE_NAMES, source.type) || !isInteger(source.x) ||
        !isInteger(source.y) || !isAmount(source.amount)) {
      throw new Error('Некорректный источник ресурсов.');
    }
  }
  for (const stock of Object.values(data.nationResourceStocks)) {
    if (!isRecord(stock) || resourceTypes.some(type => !isAmount(stock[type])) ||
        Object.keys(stock).some(type => !hasKey(RESOURCE_NAMES, type))) {
      throw new Error('Некорректные запасы нации.');
    }
  }
  if (data.gatheredResources !== undefined) {
    if (!isRecord(data.gatheredResources)) {
      throw new Error('Некорректная статистика ресурсов.');
    }
    for (const stock of Object.values(data.gatheredResources)) {
      if (
        !isRecord(stock) ||
        resourceTypes.some(type => !isAmount(stock[type])) ||
        Object.keys(stock).some(type => !hasKey(RESOURCE_NAMES, type))
      ) {
        throw new Error('Некорректная статистика ресурсов.');
      }
    }
  }
  if (data.destroyedObjects !== undefined) {
    if (!isRecord(data.destroyedObjects)) {
      throw new Error('Некорректная статистика уничтожений.');
    }
    for (const counts of Object.values(data.destroyedObjects)) {
      if (!isRecord(counts) || !isAmount(counts.units) || !isAmount(counts.buildings)) {
        throw new Error('Некорректная статистика уничтожений.');
      }
    }
  }
}

export function createSavedScenario(state: GameState): SavedScenario {
  const scenario: SavedScenario = {
    version: SCENARIO_VERSION,
    map: state.map,
    entities: state.entities,
    resourceSources: state.resourceSources,
    factions: state.factions,
    factionRelations: state.factionRelations,
    playerFactionId: state.playerFactionId,
    nextFactionId: state.nextFactionId,
    nationResourceStocks: state.nationResourceStocks,
    gatheredResources: state.gatheredResources,
    destroyedObjects: state.destroyedObjects,
    factionMapMemory: Object.fromEntries(
      Object.entries(state.factionMapMemory).flatMap(([id, memory]) =>
        memory ? [[id, {
          tiles: Array.from(memory.tiles),
          buildings: memory.buildings,
        }]] : [],
      ),
    ),
  };
  return JSON.parse(JSON.stringify(scenario));
}

export function serializeScenario(state: GameState): string {
  return JSON.stringify(createSavedScenario(state), null, 2);
}

/**
 * Loads back a copy made by serializeScenario. The copy comes from our own
 * state, so editor rules such as grid placement are not re-checked here.
 */
export function restoreScenario(text: string): SavedScenario {
  return JSON.parse(text) as SavedScenario;
}

export function parseScenario(text: string): SavedScenario {
  const scenario: unknown = JSON.parse(text);
  validateScenarioShape(scenario);
  validateFactions(scenario);
  validateMapMemory(scenario);
  const previousMap = getActiveMap();
  try {
    setActiveMap(scenario.map);
    validateEntities(scenario);
    validateResources(scenario);
  } finally {
    setActiveMap(previousMap);
  }
  return scenario;
}
