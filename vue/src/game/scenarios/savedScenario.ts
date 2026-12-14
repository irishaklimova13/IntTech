import type { Entity, ResourceType } from '../entities/entities';
import type { MapModel } from '../map/mapModel';
import type { GameState } from '../../store/game';
import type { ResourceSource } from '../resources/resources';
import { RESOURCE_NAMES } from '../resources/resources';
import { createMapBounds, isValidSectionCount, SECTION_SIZE } from '../map/mapModel';
import { getActiveMap, setActiveMap, getTerrainAt, canTraverseTerrain } from '../map/terrain';
import { buildingOccupiesTile, getBuildingType } from '../entities/buildings';
import { canAddEntity } from '../movement/collision';
import { WEAPONS } from '../combat/weapons';
import { getFactionRelation } from '../diplomacy/relations';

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
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

const isAmount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

const isNonNegative = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

const hasKey = (object: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(object, key);

const resourceTypes = Object.keys(RESOURCE_NAMES) as ResourceType[];

function validateMap(map: MapModel): void {
  if (!isRecord(map) || !isValidSectionCount(map.sections)) {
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
    if (!isRecord(bridge) || !Number.isInteger(bridge.x) ||
        !Number.isInteger(bridge.y) || bridge.x < bounds.minX ||
        bridge.x > bounds.maxX || bridge.y < bounds.minY || bridge.y > bounds.maxY) {
      throw new Error('Некорректные координаты моста.');
    }
    const key = `${bridge.x}:${bridge.y}`;
    const index = (bridge.x - bounds.minX) * size + bridge.y - bounds.minY;
    if (bridges.has(key) || map.tiles[index]?.terrain !== 'water') {
      throw new Error('Некорректное расположение моста.');
    }
    bridges.add(key);
  }
}

function validateFactions(scenario: SavedScenario): void {
  const { factions, playerFactionId, nextFactionId, factionRelations } = scenario;
  if (!Array.isArray(factions) || !factions.length || !isRecord(factionRelations)) {
    throw new Error('Некорректные данные наций.');
  }
  const ids = new Set<number>();
  for (const faction of factions) {
    if (!isRecord(faction) || !isAmount(faction.id) || faction.id === 0 ||
        ids.has(faction.id) || !isText(faction.name) || !isText(faction.color) ||
        typeof faction.isEnemy !== 'boolean') {
      throw new Error('Некорректная нация.');
    }
    ids.add(faction.id);
  }
  const player = factions.find(faction => faction.id === playerFactionId);
  if (!player || player.isEnemy || !isAmount(nextFactionId) ||
      factions.some(faction => faction.id >= nextFactionId)) {
    throw new Error('Некорректные идентификаторы наций.');
  }
  for (const [key, relation] of Object.entries(factionRelations)) {
    const [first, second] = key.split(':').map(Number);
    if (first === undefined || second === undefined || !ids.has(first) ||
        !ids.has(second) || first >= second || key !== `${first}:${second}` ||
        (relation !== 'allied' && relation !== 'rival')) {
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

function validateEntities(scenario: SavedScenario): void {
  if (!Array.isArray(scenario.entities)) throw new Error('Некорректный список объектов.');
  const placed: Entity[] = [];
  for (const entity of scenario.entities) {
    if (!isRecord(entity) || !isText(entity.id) || !isText(entity.color) ||
        !Number.isInteger(entity.x) || !Number.isInteger(entity.y) ||
        !scenario.factions.some(faction => faction.id === entity.factionId) ||
        !isNonNegative(entity.hp) || !isNonNegative(entity.maxHp) ||
        entity.hp <= 0 || entity.hp > entity.maxHp || entity.health !== entity.hp ||
        entity.maxHealth !== entity.maxHp || typeof entity.isSelected !== 'boolean' ||
        !isNonNegative(entity.speed) || !Array.isArray(entity.path) || entity.path.length ||
        !Array.isArray(entity.commandsQueue) || entity.commandsQueue.length ||
        entity.activeCommand !== null) {
      throw new Error('Некорректные характеристики объекта.');
    }
    if (entity.kind === 'unit') {
      if (entity.transportId !== undefined || entity.boardingTargetId !== undefined ||
          (entity.movementType !== 'land' && entity.movementType !== 'water') ||
          !canTraverseTerrain(entity.x, entity.y, entity.movementType) ||
          !isNonNegative(entity.strength) || !isNonNegative(entity.attackSpeed) ||
          !isNonNegative(entity.attackRange) || !isNonNegative(entity.radius) ||
          entity.movementSpeed !== entity.speed || entity.attackDamage !== entity.strength ||
          (entity.role !== undefined && entity.role !== 'worker' && entity.role !== 'combat')) {
        throw new Error('Некорректный персонаж.');
      }
      if (entity.role === 'worker') {
        const worker = entity.worker;
        if (entity.movementType !== 'land' || entity.weapon !== undefined ||
            !isRecord(worker) || worker.state !== 'idle' || !isRecord(worker.cargo) ||
            worker.cargo.amount !== 0 || worker.cargo.resourceType !== null ||
            worker.resourceId !== null || worker.warehouseId !== null ||
            worker.gatherProgress !== 0) {
          throw new Error('Некорректное начальное состояние рабочего.');
        }
      } else if (!isText(entity.weapon) || !hasKey(WEAPONS, entity.weapon) ||
          (entity.weapon === 'harpoon') !== (entity.movementType === 'water')) {
        throw new Error('Некорректный тип персонажа.');
      }
    } else if (entity.kind === 'building') {
      const type = getBuildingType(entity.typeId);
      if (!type || entity.sizeTiles !== type.sizeTiles || !isText(entity.name) ||
          !isNonNegative(entity.height3d)) {
        throw new Error('Некорректный тип здания.');
      }
      for (let x = entity.x; x < entity.x + entity.sizeTiles; x++) {
        for (let y = entity.y; y < entity.y + entity.sizeTiles; y++) {
          if (getTerrainAt(x, y) !== 'land') {
            throw new Error('Здание находится на недопустимой местности.');
          }
        }
      }
    } else {
      throw new Error('Неизвестный вид объекта.');
    }
    if (!canAddEntity(entity, placed)) throw new Error('Объекты пересекаются или повторяются.');
    placed.push(entity);
  }
}

function validateResources(scenario: SavedScenario): void {
  const { resourceSources, nationResourceStocks, factions, entities } = scenario;
  if (!Array.isArray(resourceSources) || !isRecord(nationResourceStocks)) {
    throw new Error('Некорректные данные ресурсов.');
  }
  const ids = new Set(entities.map(entity => entity.id));
  const positions = new Set<string>();
  for (const source of resourceSources) {
    if (!isRecord(source) || !isText(source.id) || ids.has(source.id) ||
        !resourceTypes.includes(source.type) || !Number.isInteger(source.x) ||
        !Number.isInteger(source.y) || getTerrainAt(source.x, source.y) !== 'land' ||
        !isAmount(source.amount) || source.amount === 0) {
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
    const stock = nationResourceStocks[faction.id];
    if (!isRecord(stock) || resourceTypes.some(type => !isAmount(stock[type]))) {
      throw new Error('Некорректные запасы нации.');
    }
  }
  for (const id of Object.keys(nationResourceStocks)) {
    if (!factions.some(faction => String(faction.id) === id)) {
      throw new Error('Запасы принадлежат неизвестной нации.');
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
  };
  return JSON.parse(JSON.stringify(scenario));
}

export function serializeScenario(state: GameState): string {
  return JSON.stringify(createSavedScenario(state), null, 2);
}

export function parseScenario(text: string): SavedScenario {
  const data: unknown = JSON.parse(text);
  if (!isRecord(data) || data.version !== SCENARIO_VERSION) {
    throw new Error('Неподдерживаемая версия сценария.');
  }
  const scenario = data as unknown as SavedScenario;
  validateMap(scenario.map);
  validateFactions(scenario);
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
