import { STARTING_RESOURCES, BUILDING_COSTS, UNIT_COSTS, missingCost } from '../game/resources/costs';
import { validateMarketExchange, type MarketExchange } from '../game/resources/market';
import type { Module } from 'vuex';
import { DEFAULT_VICTORY_RULE, isVictoryRule, type VictoryRule } from '../game/scenarios/victory';
import { toRaw } from 'vue';
import { restoreScenario, serializeScenario, type SavedScenario } from '../game/scenarios/savedScenario';
import { serializeGame, type SavedGame } from '../game/scenarios/savedGame';
import { createStartingEntities, createStartingResources } from '../game/scenarios/startingScene';

import { defaultWeapon, type WeaponType } from '../game/combat/weapons';
import {
  createBuilding,
  isWorker,
  restoreEntityCharacteristics,
  updateEntityIdCounter,
  type Entity,
  type Building,
  type BuildingType,
  type Unit,
  type UnitRole,
  type TerrainType,
  type ResourceType,
} from '../game/entities/entities';

import { advanceFrame, MAX_FRAME_DELTA } from '../game/core/frame';

import {
  createUnitActions,
  allowedWeaponsForBuilding,
  canBuildingSpawn,
  canSpawnCombatFromBuilding,
  findSpawnPosition,
  isEnemy,
  isFriendly,
  producerCount,
  PRODUCER_LIMIT,
  type UnitEffects,
} from '../game/combat/unitActions';

import {
  createCombatVisuals,
  type CombatVisual,
} from '../game/combat/combatVisuals';

import {
  createDefaultMap,
  getTerrainAt,
  getMapBounds,
  isInsideMap,
  canTraverseTerrain,
  setActiveMap,
} from '../game/map/terrain';

import type { MapModel } from '../game/map/mapModel';
import { isEntityVisible } from '../game/map/visibility';
import {
  createFactionMapMemory,
  updateFactionMapMemory,
  type FactionMapMemory,
} from '../game/map/factionVisibility';
import { createMapMemory } from '../game/map/mapMemory';
import { assignFaction, createAdditionalFaction, createInitialFactions, PLAYER_GROUP } from '../game/nations/factions';
import { createTargetSelector } from '../game/scenarios/targetSelection';
import {
  updateLegacyTeam,
  type DiplomacyEvent,
} from '../game/diplomacy/events';
import { findFactionBase, findFactionUnit } from '../game/nations/placement';
import { findPath } from '../game/movement/pathfinding';
import type { Vec2 } from '../game/map/iso';
import type { Faction, FactionChanges, FactionId } from '../game/nations/types';
import {
  getFactionRelation,
  initializeFactionRelations,
  removeFactionRelations,
  setFactionRelation,
  type FactionRelation,
  type FactionRelations,
} from '../game/diplomacy/relations';

import {
  RESOURCE_NAMES,
  type ResourceSource,
  type NationResourceStocks,
  type ResourceStock,
  createResourceStock,
} from '../game/resources/resources';

import { canAddEntity } from '../game/movement/collision';
import { buildingOccupiesTile, distanceFromBuildingFootprint } from '../game/entities/buildings';

const occupies = (entity: Entity, x: number, y: number): boolean =>
  entity.kind === 'building' ? buildingOccupiesTile(entity, x, y)
    : Math.round(entity.x) === x && Math.round(entity.y) === y;

const validEditorEntity = (state: GameState, entity: Entity): boolean => {
  setActiveMap(state.map);
  if (!Number.isInteger(entity.x) || !Number.isInteger(entity.y)) return false;
  if (!state.factions.some(faction => faction.id === entity.factionId)) return false;
  if (!canAddEntity(entity, state.entities.filter(item => item.id !== entity.id))) return false;
  if (state.resourceSources.some(item => occupies(entity, item.x, item.y))) return false;
  if (entity.kind === 'unit') {
    return canTraverseTerrain(entity.x, entity.y, entity.movementType);
  }
  for (let x = entity.x; x < entity.x + entity.sizeTiles; x++) {
    for (let y = entity.y; y < entity.y + entity.sizeTiles; y++) {
      if (getTerrainAt(x, y) !== 'land') return false;
    }
  }
  return true;
};

export type GameEventPayload =
  | {
      type: 'ENTITY_ADDED';
      entity: Entity;
      placement?: 'factionBase' | 'factionUnit';
      purchase?: boolean;
    }
  | {
      type: 'ENTITY_REMOVED';
      entityId: string;
    }
  | {
      type: 'DAMAGE_REQUESTED';
      entityId: string;
      amount: number;
    }
  | {
      type: 'MOVE_REQUESTED';
      entityId: string;
      target: { x: number; y: number };
      queued?: boolean;
      attackMove?: boolean;
    }
  | {
      type: 'SPAWN_REQUESTED';
      buildingId: string;
      weapon?: WeaponType;
      role?: UnitRole;
      factionId?: FactionId;
    }
  | {
      type: 'ATTACK_REQUESTED';
      entityId: string;
      targetId: string;
      queued?: boolean;
    }
  | {
      type: 'BOARD_REQUESTED';
      entityId: string;
      boatId: string;
    }
  | {
      type: 'DISEMBARK_REQUESTED';
      boatId: string;
    }
  | {
      type: 'RALLY_REQUESTED';
      buildingId: string;
      target: { x: number; y: number };
    }
  | {
      type: 'HOLD_REQUESTED';
      entityId: string;
    }
  | {
      type: 'HEAL_REQUESTED';
      entityId: string;
      queued?: boolean;
    }
  | {
      type: 'OBJECT_DESTROYED';
      factionId: FactionId;
      kind: 'unit' | 'building';
    }
  | {
      type: 'RESOURCE_GATHERED';
      factionId: FactionId;
      resourceType: ResourceType;
      amount: number;
    }
  | { type: 'DELIVER_RESOURCES_REQUESTED'; entityId: string }
  | {
      type: 'GATHER_REQUESTED';
      entityId: string;
      resourceId: string;
    }
  | {
      type: 'MARKET_EXCHANGE_REQUESTED';
      exchange: MarketExchange;
      factionId: FactionId;
    }
  | {
      type: 'RESOURCE_ADDED';
      resource: ResourceSource;
    }
  | {
      type: 'RESOURCE_REMOVED';
      resourceId: string;
    }
  | DiplomacyEvent;

export type GameEvent = GameEventPayload & { id: number };

export type FramePayload = number | {
  deltaSeconds: number;
  autoCombat?: boolean;
};

export type GameStatus = 'ready' | 'running' | 'paused' | 'won' | 'lost' | 'draw';

export interface GameState {
  gameStatus: GameStatus;
  isEditing: boolean;
  isCustomScene: boolean;
  victoryRule: VictoryRule;
  showFog: boolean;
  scenarioOpening: string;
  gameMessage: string;
  spawnMessage: string;
  factionPlacementMessage: string;
  scenarioTime: number;
  scenarioAttackTimer: number;
  aiRecruitTimer: number;
  factions: Faction[];
  factionRelations: FactionRelations;
  playerFactionId: FactionId;
  nextFactionId: FactionId;
  effects: Record<string, UnitEffects>;
  combatVisuals: CombatVisual[];
  map: MapModel;
  factionMapMemory: FactionMapMemory;
  entities: Entity[];
  resourceSources: ResourceSource[];
  nationResourceStocks: NationResourceStocks;
  gatheredResources: NationResourceStocks;
  destroyedObjects: Partial<Record<FactionId, { units: number; buildings: number }>>;
  countedStatisticsEvents: number[];
  economyMessage: string;
  diplomacyMessage: string;
  events: GameEvent[];
  nextEventId: number;
}

export type RootState = { game: GameState };

interface GameRuntime {
  actions: ReturnType<typeof createUnitActions>;
  visuals: ReturnType<typeof createCombatVisuals>;
  selectTargets: ReturnType<typeof createTargetSelector>;
}

const runtimes = new WeakMap<GameState, GameRuntime>();

const enqueueEvent = (state: GameState, payload: GameEventPayload) => {
  state.events.push({ ...payload, id: state.nextEventId++ });
};

const isReservedPlacement = (event: GameEvent): boolean =>
  event.type === 'ENTITY_ADDED' && event.placement !== undefined;

const createNationState = () => {
  const initial = createInitialFactions();
  const factionRelations: FactionRelations = {};
  const nationResourceStocks: NationResourceStocks = {};
  for (const { id } of initial.factions) {
    initializeFactionRelations(factionRelations, initial.factions, id);
    nationResourceStocks[id] = { ...STARTING_RESOURCES };
  }
  return { ...initial, factionRelations, nationResourceStocks };
};

const targetsOwnedEntity = (event: GameEvent, ownedIds: ReadonlySet<string>): boolean =>
  ('entityId' in event && ownedIds.has(event.entityId)) ||
  ('buildingId' in event && ownedIds.has(event.buildingId)) ||
  ('boatId' in event && ownedIds.has(event.boatId)) ||
  ('targetId' in event && ownedIds.has(event.targetId));

const refreshMapMemory = (state: GameState): void => {
  const previous = toRaw(state.factionMapMemory);

  const updated = updateFactionMapMemory(
    toRaw(state.map),
    state.factions,
    state.entities,
    previous,
    state.factionRelations,
  );

  if (updated !== previous) {
    state.factionMapMemory = updated;
  }
};
const plannedEntities = (state: GameState): Entity[] => [
  ...state.entities,
  ...state.events.flatMap(event =>
    event.type === 'ENTITY_ADDED' ? [event.entity] : []),
];
const syncFactionRelation = (
  state: GameState,
  first: FactionId,
  second: FactionId,
  relation: FactionRelation,
): void => {
  refreshMapMemory(state);
  updateLegacyTeam(
    plannedEntities(state),
    state, state.playerFactionId, first, second, relation,
  );
};

const resetMapMemory = (state: GameState): void => {
  state.factionMapMemory = createFactionMapMemory(state.map, state.factions);
};

const clearScene = (state: GameState) => {
  runtimes.delete(state);
  state.effects = {};
  state.combatVisuals = [];
  state.entities = [];
  state.resourceSources = [];
  state.economyMessage = '';
  state.diplomacyMessage = '';
  state.factionPlacementMessage = '';
  state.nationResourceStocks = {};
  state.gatheredResources = {};
  state.destroyedObjects = {};
  state.countedStatisticsEvents = [];
  state.events = [];
  resetMapMemory(state);
};

const runtimeFor = (
  state: GameState,
  random?: () => number,
): GameRuntime => {
  let runtime = runtimes.get(state);

  if (!runtime || random) {
    const visuals = createCombatVisuals(state.combatVisuals);

    const actions = createUnitActions(
      state.entities,
      state.effects,
      visuals.add,
      random,
      {
        factions: state.factions,
        factionRelations: state.factionRelations,
      },
    );

    runtime = { visuals, actions, selectTargets: createTargetSelector(() => state.playerFactionId) };

    runtimes.set(state, runtime);
  }

  return runtime;
};

export const saveCombatState = (state: GameState) => runtimeFor(state).actions.saveState();

export const isPlayerEntity = (state: GameState, entity: Entity): boolean =>
  entity.factionId !== undefined
    ? entity.factionId === state.playerFactionId
    : entity.groupId === PLAYER_GROUP;

const affordableWeapon = (building: Building, stock: ResourceStock | undefined): WeaponType | undefined => {
  const weapons = allowedWeaponsForBuilding(building);
  const preferred = defaultWeapon(building.color, building.spawnType === 'water');
  const ordered = weapons.includes(preferred)
    ? [preferred, ...weapons.filter(item => item !== preferred)]
    : weapons;
  return ordered.find(item => !missingCost(stock, UNIT_COSTS[item]));
};

const evaluateOutcome = (state: GameState) => {
  const active = state.entities.filter(entity => entity.hp > 0);
  const player = active.find(entity => isPlayerEntity(state, entity));
  const rule = state.victoryRule;

  if (rule.mode === 'economy') {
    const winners = state.factions.filter(faction =>
      (state.nationResourceStocks[faction.id]?.[rule.resource] ?? 0) >= rule.amount);
    if (winners.length) {
      state.gameStatus = winners.length > 1 ? 'draw' :
        winners[0]?.id === state.playerFactionId ? 'won' : 'lost';
      state.gameMessage = state.gameStatus === 'draw'
        ? 'Ничья: несколько наций достигли запаса одновременно.'
        : state.gameStatus === 'won' ? 'Победа! Целевой запас ресурса достигнут.'
          : 'Поражение. Другая нация достигла целевого запаса.';
      return;
    }
  }

  if (rule.mode === 'units') {
    const units = active.filter(entity => entity.kind === 'unit');
    const ownUnit = units.find(entity => isPlayerEntity(state, entity));
    if (!ownUnit) {
      state.gameStatus = units.length ? 'lost' : 'draw';
      state.gameMessage = units.length ? 'Поражение. Ваши персонажи уничтожены.' :
        'Ничья. На карте не осталось персонажей.';
      return;
    }
    if (!units.some(entity => isEnemy(ownUnit, entity, state))) {
      state.gameStatus = 'won';
      state.gameMessage = 'Победа! Все вражеские персонажи уничтожены.';
    }
    return;
  }

  if (!player) {
    state.gameStatus = active.length === 0 ? 'draw' : 'lost';
    state.gameMessage = active.length === 0
      ? 'Ничья. Все персонажи и здания уничтожены.'
      : 'Поражение. Ваши бойцы и постройки уничтожены.';
    return;
  }

  if (rule.mode === 'economy') return;

  if (!active.some(entity => isEnemy(player, entity, state))) {
    state.gameStatus = 'won';
    state.gameMessage = 'Победа! На поле не осталось действующих противников.';
    return;
  }

  if (!active.some(entity => entity.kind === 'unit' ||
    (canSpawnCombatFromBuilding(entity) && affordableWeapon(entity, entity.factionId === undefined
      ? undefined : state.nationResourceStocks[entity.factionId]) !== undefined))) {
    state.gameStatus = 'draw';
    state.gameMessage =
      'Ничья. Бойцов и рабочих не осталось, а выставить новых нечем: воевать некому.';
  }
};

const recruitAiUnits = (state: GameState) => {
  const occupied = plannedEntities(state);
  for (const faction of state.factions) {
    if (faction.id === state.playerFactionId) continue;
    const stock = state.nationResourceStocks[faction.id];
    if (!stock) continue;

    const buildings = state.entities.filter((entity): entity is Building =>
      entity.kind === 'building' && entity.factionId === faction.id &&
      entity.hp > 0 && canSpawnCombatFromBuilding(entity) &&
      producerCount(state.entities, entity.id) < PRODUCER_LIMIT);
    for (const building of buildings) {
      const weapon = affordableWeapon(building, stock);
      if (!weapon || !findSpawnPosition(occupied, building, building.spawnType ?? 'land')) continue;
      enqueueEvent(state, { type: 'SPAWN_REQUESTED', buildingId: building.id, weapon, factionId: faction.id });
      break;
    }
  }
};

const canPlaceBuilding = (state: GameState, type: BuildingType, x: number, y: number): boolean => {
  const anchor = { x: Math.round(x), y: Math.round(y), sizeTiles: type.sizeTiles };
  for (let dx = 0; dx < type.sizeTiles; dx++) {
    for (let dy = 0; dy < type.sizeTiles; dy++) {
      const tileX = anchor.x + dx;
      const tileY = anchor.y + dy;
      if (!isInsideMap(tileX, tileY) || getTerrainAt(tileX, tileY) !== 'land' ||
        state.entities.some(entity => occupies(entity, tileX, tileY))) return false;
    }
  }
  return !state.entities.some(entity => entity.kind === 'unit' &&
    distanceFromBuildingFootprint(entity.x, entity.y, anchor) < 0.8);
};

const requestSpawn = (state: GameState, buildingId: string | undefined,
  role: 'combat' | 'worker', selectedWeapon: WeaponType): string => {
  const building = state.entities.find((entity): entity is Building =>
    entity.kind === 'building' && entity.id === buildingId);
  const worker = role === 'worker';
  if (!building || building.hp <= 0) return worker
    ? 'Выберите здание для создания рабочего.'
    : 'Выберите здание для создания персонажа.';
  if (building.factionId === undefined || building.factionId !== state.playerFactionId) return worker
    ? 'Нельзя создавать рабочих в чужом здании.'
    : 'Нельзя создавать персонажей в чужом здании.';

  const weapon = building.spawnType === 'water' ? 'harpoon' : selectedWeapon;
  if (!canBuildingSpawn(building, role, worker ? undefined : weapon)) {
    if (worker) return building.spawnType === 'water'
      ? 'Причал спускает только лодки.'
      : 'Выбранное здание не может нанимать рабочих.';
    return building.typeId === 'warehouse'
      ? 'Склад может нанимать только рабочих.'
      : 'Выбранное здание не может создать этого персонажа.';
  }
  if (producerCount(state.entities, building.id) >= PRODUCER_LIMIT) return 'Лимит: 20 живых юнитов.';
  if (!findSpawnPosition(plannedEntities(state), building, worker ? 'land' : building.spawnType ?? 'land'))
    return 'Рядом со зданием нет свободного места.';
  const missing = missingCost(state.nationResourceStocks[building.factionId],
    worker ? UNIT_COSTS.worker : UNIT_COSTS[weapon]);
  if (missing) return `Недостаточно ресурсов: ${missing}`;

  enqueueEvent(state, worker
    ? { type: 'SPAWN_REQUESTED', buildingId: building.id, role: 'worker' }
    : { type: 'SPAWN_REQUESTED', buildingId: building.id, weapon });
  return '';
};

const addFaction = (state: GameState, { faction, base }: { faction: Faction; base: Entity[] }) => {
  if (faction.id !== state.nextFactionId) return;
  state.nextFactionId++;
  state.factions.push(faction);
  initializeFactionRelations(state.factionRelations, state.factions, faction.id);
  state.nationResourceStocks[faction.id] = { ...STARTING_RESOURCES };
  state.factionMapMemory[faction.id] = createMapMemory(state.map);
  for (const entity of base) {
    enqueueEvent(state, { type: 'ENTITY_ADDED', entity, placement: 'factionBase' });
  }
};

const canCommand = (state: GameState): boolean =>
  !state.isEditing && (state.gameStatus === 'ready' || state.gameStatus === 'running');

const marketExchangeError = (state: GameState, exchange: MarketExchange): string =>
  validateMarketExchange(exchange, state.entities, state.nationResourceStocks,
    state.playerFactionId, canCommand(state));

const AI_ATTACK_INTERVAL = 0.8;
const AI_RECRUIT_INTERVAL = 6;
const GROUP_UNIT_SPACING = 0.8;
const LOOSE_FORMATION_SPACING = 1.5;
const GROUP_SEARCH_LIMIT = 600;
const GROUP_SEARCH_ANGLE = 2.39996;
const isTileBlockedForUnit = (state: GameState, unit: Unit, x: number, y: number): boolean => !isInsideMap(x, y) ||
  !canTraverseTerrain(x, y, unit.movementType) ||
  state.entities.some((entity) =>
    entity.kind === 'building' && distanceFromBuildingFootprint(x, y, entity) < 0.8);
const createGroupDestinationCandidates = (target: Vec2): Vec2[] => {
  const bounds = getMapBounds();
  const searchCenter = {
    x: Math.max(bounds.minX, Math.min(bounds.maxX, target.x)),
    y: Math.max(bounds.minY, Math.min(bounds.maxY, target.y)),
  };
  const candidates: Vec2[] = [];
  const seenTiles = new Set<string>();
  const addCandidate = (point: Vec2) => {
    const tileX = Math.round(point.x);
    const tileY = Math.round(point.y);
    const key = `${tileX},${tileY}`;
    if (!isInsideMap(tileX, tileY) || seenTiles.has(key)) return;
    seenTiles.add(key);
    candidates.push(point);
  };
  if (isInsideMap(Math.round(target.x), Math.round(target.y))) {
    addCandidate({ x: target.x, y: target.y });
  } else {
    addCandidate({ x: Math.round(searchCenter.x), y: Math.round(searchCenter.y) });
  }
  for (let step = 1; step <= GROUP_SEARCH_LIMIT; step++) {
    const angle = step * GROUP_SEARCH_ANGLE;
    const radius = GROUP_UNIT_SPACING * Math.sqrt(step);
    addCandidate({
      x: Math.round(searchCenter.x + Math.cos(angle) * radius),
      y: Math.round(searchCenter.y + Math.sin(angle) * radius),
    });
  }
  candidates.sort((a, b) => {
    const distanceA = (a.x - target.x) ** 2 + (a.y - target.y) ** 2;
    const distanceB = (b.x - target.x) ** 2 + (b.y - target.y) ** 2;
    return distanceA - distanceB || a.x - b.x || a.y - b.y;
  });
  return candidates;
};

const distanceBetween = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);
const findGroupDestinations = (state: GameState, target: Vec2, units: Unit[], looseFormation: boolean): (Vec2 | null)[] => {
  const selectedUnitIds = new Set(units.map((unit) => unit.id));
  const reservedDestinations: Vec2[] = [];
  const candidates = createGroupDestinationCandidates(target);
  const spacing = looseFormation ? LOOSE_FORMATION_SPACING : GROUP_UNIT_SPACING;
  return units.map((unit) => {
    for (const candidate of candidates) {
      const tileX = Math.round(candidate.x);
      const tileY = Math.round(candidate.y);
      if (isTileBlockedForUnit(state, unit, tileX, tileY)) continue;
      const overlapsAnotherUnit = state.entities.some((entity) => entity.kind === 'unit' &&
        !selectedUnitIds.has(entity.id) &&
        distanceBetween(entity, candidate) < spacing);
      if (overlapsAnotherUnit) continue;
      const overlapsReservedDestination = reservedDestinations.some((destination) =>
        distanceBetween(destination, candidate) < spacing);
      if (overlapsReservedDestination) continue;
      const path = findPath(unit.x, unit.y, candidate.x, candidate.y,
        (x, y) => isTileBlockedForUnit(state, unit, x, y));
      if (path.length === 0) continue;
      reservedDestinations.push(candidate);
      return candidate;
    }
    return null;
  });
};

const game: Module<GameState, RootState> = {
  namespaced: true,

  state: (): GameState => {
    const map = createDefaultMap();
    const nations = createNationState();

    return {
      ...nations,
      gameStatus: 'ready',
      isEditing: false,
      isCustomScene: false,
      victoryRule: DEFAULT_VICTORY_RULE,
      showFog: true,
      scenarioOpening: '',
      gameMessage: 'Нажмите «Запустить сценарий», чтобы начать игру.',
      spawnMessage: '',
      factionPlacementMessage: '',
      scenarioTime: 0,
      scenarioAttackTimer: 0,
      aiRecruitTimer: 0,
      effects: {},
      combatVisuals: [],
      map,
      factionMapMemory: createFactionMapMemory(map, nations.factions),
      entities: [],
      resourceSources: [],
      gatheredResources: {},
      destroyedObjects: {},
      countedStatisticsEvents: [],
      economyMessage: '',
      diplomacyMessage: '',
      events: [],
      nextEventId: 1,
    };
  },

  getters: {
    fogEnabled: state => state.showFog && !state.isEditing && state.gameStatus !== 'ready',
    isGameOver: state => ['won', 'lost', 'draw'].includes(state.gameStatus),
    canCommand,
    marketExchangeError: state => (exchange: MarketExchange) => marketExchangeError(state, exchange),
    serializedScenario: state => serializeScenario(state),
    map: (state) => state.map,

    mapBounds: (state) => state.map.bounds,

    mapTiles: (state) => state.map.tiles,

    factionMapMemory: (state) => state.factionMapMemory,

    playerMapMemory: (state) => state.factionMapMemory[state.playerFactionId],

    entities: (state) => state.entities,

    resourceSources: (state) => state.resourceSources,

    pendingEvents: (state) => state.events,

    plannedEntities,
    canPlaceBuilding: state => (type: BuildingType, x: number, y: number) => canPlaceBuilding(state, type, x, y),

    selectedEntities: state => state.entities.filter(entity => entity.isSelected),
    selectedUnits: state => state.entities.filter((entity): entity is Unit =>
      entity.kind === 'unit' && entity.isSelected && isPlayerEntity(state, entity)),
    selectedBuilding: state => state.entities.find((entity): entity is Building =>
      entity.kind === 'building' && entity.isSelected),
    playerFaction: state => state.factions.find(faction => faction.id === state.playerFactionId),
    playerResources: state => state.nationResourceStocks[state.playerFactionId] ?? createResourceStock(),
    factionRelation: state => (first: FactionId, second: FactionId) =>
      getFactionRelation(state.factionRelations, state.factions, first, second),

    factionUnitCounts: (state): Record<FactionId, number> => {
      const counts: Record<FactionId, number> = Object.fromEntries(
        state.factions.map(({ id }) => [id, 0]),
      );

      for (const { kind, factionId } of state.entities) {
        if (kind === 'unit' && factionId !== undefined &&
            counts[factionId] !== undefined) {
          counts[factionId]++;
        }
      }

      return counts;
    },
  },
  mutations: {
    UPDATE_SESSION(state, changes: Partial<Pick<GameState,
      'gameStatus' | 'gameMessage' | 'spawnMessage' | 'scenarioOpening' | 'scenarioTime' | 'scenarioAttackTimer' | 'aiRecruitTimer'>>) {
      Object.assign(state, changes);
    },

    RESET_SESSION(state, session: Pick<GameState,
      'gameStatus' | 'gameMessage' | 'isEditing' | 'isCustomScene'>) {
      Object.assign(state, session, { scenarioTime: 0, scenarioAttackTimer: 0, aiRecruitTimer: 0, spawnMessage: '', factionPlacementMessage: '' });
    },

    SET_VICTORY_RULE(state, rule: VictoryRule) {
      if (state.gameStatus === 'ready' && isVictoryRule(rule)) state.victoryRule = rule;
    },

    TOGGLE_FOG(state) {
      state.showFog = !state.showFog;
    },

    TOGGLE_PAUSE(state) {
      if (state.isEditing) return;
      if (state.gameStatus === 'running') {
        state.gameStatus = 'paused';
        state.gameMessage = 'Игра приостановлена: приказы не принимаются. Пробел — продолжить.';
      } else if (state.gameStatus === 'paused') {
        state.gameStatus = 'running';
        state.spawnMessage = '';
        state.gameMessage = 'Игра продолжается.';
      }
    },

    SET_MAP(state, map: MapModel) {
      if (
        state.entities.length > 0 ||
        state.resourceSources.length > 0 ||
        state.events.length > 0
      ) {
        return;
      }

      state.map = map;
      resetMapMemory(state);

      setActiveMap(state.map);
    },

    PAINT_TERRAIN(state, { x, y, terrain }: {
      x: number; y: number; terrain: TerrainType;
    }) {
      if (!Number.isInteger(x) || !Number.isInteger(y)) return;
      if (terrain !== 'land' && terrain !== 'water') return;
      if (state.events.length) return;
      if (state.entities.some(entity => occupies(entity, x, y))) return;
      if (state.resourceSources.some(item => item.x === x && item.y === y)) return;
      const tile = state.map.tiles.find((item) => item.x === x && item.y === y);
      if (!tile || tile.terrain === terrain) return;
      const tiles = state.map.tiles.map((item) => item.x === x && item.y === y
        ? { ...item, terrain } : item);
      const bridges = state.map.bridges.filter((item) => item.x !== x || item.y !== y);
      state.map = { ...state.map, tiles, bridges };
      setActiveMap(state.map);
    },

    EDITOR_BRIDGE(state, { x, y, enabled }: { x: number; y: number; enabled: boolean }) {
      if (!Number.isInteger(x) || !Number.isInteger(y) || state.events.length) return;
      if (state.entities.some(entity => occupies(entity, x, y))) return;
      if (state.resourceSources.some(item => item.x === x && item.y === y)) return;
      const tile = state.map.tiles.find(item => item.x === x && item.y === y);
      if (tile?.terrain !== 'water') return;

      const matches = (bridge: { x: number; y: number }) => bridge.x === x && bridge.y === y;
      if (state.map.bridges.some(matches) === enabled) return;

      const bridges = enabled
        ? [...state.map.bridges, { x, y }]
        : state.map.bridges.filter(bridge => !matches(bridge));
      state.map = { ...state.map, bridges };
      setActiveMap(state.map);
    },

    EDITOR_ENTITY(state, entity: Entity) {
      if (state.events.length || !validEditorEntity(state, entity)) return;
      const index = state.entities.findIndex(item => item.id === entity.id);
      const restored = restoreEntityCharacteristics(entity);
      if (index < 0) state.entities.push(restored);
      else state.entities.splice(index, 1, restored);
      refreshMapMemory(state);
    },

    EDITOR_RESOURCE(state, source: ResourceSource) {
      setActiveMap(state.map);
      if (state.events.length || getTerrainAt(source.x, source.y) !== 'land') return;
      if (!Number.isInteger(source.x) || !Number.isInteger(source.y)) return;
      if (!Object.hasOwn(RESOURCE_NAMES, source.type)) return;
      if (!Number.isSafeInteger(source.amount) || source.amount <= 0) return;
      if (state.entities.some(item => occupies(item, source.x, source.y))) return;
      if (state.resourceSources.some(item => item.id !== source.id &&
        item.x === source.x && item.y === source.y)) return;
      const index = state.resourceSources.findIndex(item => item.id === source.id);
      if (index < 0) state.resourceSources.push(source);
      else state.resourceSources.splice(index, 1, source);
    },

    EDITOR_REMOVE(state, id: string) {
      if (state.events.length) return;
      state.entities = state.entities.filter(item => item.id !== id);
      state.resourceSources = state.resourceSources.filter(item => item.id !== id);
      refreshMapMemory(state);
    },

    EDITOR_STOCK(state, payload: { id: FactionId; type: ResourceType; amount: number }) {
      if (!Object.hasOwn(RESOURCE_NAMES, payload.type)) return;
      const stock = state.nationResourceStocks[payload.id];
      if (!stock || !Number.isSafeInteger(payload.amount) || payload.amount < 0) return;
      stock[payload.type] = payload.amount;
    },

    ENQUEUE_EVENT: enqueueEvent,

    REQUEST_COMMAND(state, { target, hitId, resourceId, queued, aggressive, looseFormation }: {
      target: Vec2; hitId?: string; resourceId?: string;
      queued: boolean; aggressive: boolean; looseFormation: boolean;
    }) {
      if (!canCommand(state)) return;
      setActiveMap(state.map);
      const hit = state.entities.find(entity => entity.id === hitId);
      const resource = state.resourceSources.find(source => source.id === resourceId);
      const selectedUnits = state.entities.filter((entity): entity is Unit =>
        entity.kind === 'unit' && entity.isSelected && isPlayerEntity(state, entity));
      if (!hit && resource && !aggressive) {
        const workers = selectedUnits.filter(unit =>
          isWorker(unit) && !unit.transportId && unit.health > 0);
        if (workers.length) {
          workers.forEach(unit => enqueueEvent(state, {
            type: 'GATHER_REQUESTED',
            entityId: unit.id,
            resourceId: resource.id,
          }));
          return;
        }
      }
      if (hit?.kind === 'unit' && hit.movementType === 'water') {
        const boarding = selectedUnits.filter(unit => !unit.transportId &&
          unit.movementType === 'land' && isFriendly(unit, hit, state));
        if (boarding.length) {
          boarding.forEach(e => enqueueEvent(state, { type: 'BOARD_REQUESTED', entityId: e.id,
            boatId: hit.id }));
          return;
        }
      }
      if (hit && !aggressive) {
        const attackers = selectedUnits.filter(unit => !unit.transportId &&
          !isWorker(unit) && unit.hp > 0 && isEnemy(unit, hit, state));
        if (attackers.length > 0) {
          attackers.forEach((unit) =>
            enqueueEvent(state, {
              type: 'ATTACK_REQUESTED',
              entityId: unit.id,
              targetId: hit.id,
              queued,
            }));
          return;
        }
      }
      const movingUnits = selectedUnits.filter(unit => !unit.transportId);
      const selectedBuildings = state.entities.filter((entity): entity is Building =>
        entity.kind === 'building' &&
        entity.isSelected && isPlayerEntity(state, entity));
      const unitDestinations = findGroupDestinations(state, target, movingUnits, looseFormation);
      movingUnits.forEach((unit, index) => {
        const destination = unitDestinations[index];
        if (!destination) return;
        enqueueEvent(state, {
          type: 'MOVE_REQUESTED',
          entityId: unit.id,
          target: destination,
          queued,
          attackMove: aggressive && !isWorker(unit),
        });
      });
      selectedBuildings.forEach((building) => {
        enqueueEvent(state, {
          type: 'MOVE_REQUESTED',
          entityId: building.id,
          target,
        });
      });
    },

    REQUEST_MARKET_EXCHANGE(state, exchange: MarketExchange) {
      if (marketExchangeError(state, exchange)) return;
      enqueueEvent(state, { type: 'MARKET_EXCHANGE_REQUESTED', exchange,
        factionId: state.playerFactionId });
    },

    REQUEST_BUILDING(state, { type, x, y }: { type: BuildingType; x: number; y: number }) {
      if (!canCommand(state)) return;
      if (!canPlaceBuilding(state, type, x, y)) {
        state.spawnMessage = 'Нельзя построить здание в этом месте.';
        return;
      }
      const missing = missingCost(state.nationResourceStocks[state.playerFactionId], BUILDING_COSTS[type.id] ?? {});
      if (missing) {
        state.spawnMessage = `Недостаточно ресурсов: ${missing}`;
        return;
      }
      const building = createBuilding(Math.round(x), Math.round(y), type);
      const owner = state.factions.find(faction => faction.id === state.playerFactionId);
      enqueueEvent(state, { type: 'ENTITY_ADDED', purchase: true,
        entity: owner ? assignFaction(building, owner) : building });
      state.spawnMessage = '';
    },

    REQUEST_SPAWN(state, { buildingId, role, weapon }: {
      buildingId?: string; role: 'combat' | 'worker'; weapon: WeaponType;
    }) {
      state.spawnMessage = !canCommand(state)
        ? 'Пауза: набор недоступен.'
        : requestSpawn(state, buildingId, role, weapon);
    },

    REQUEST_DIPLOMACY(state, { recipientId, relation }: { recipientId: FactionId; relation: FactionRelation }) {
      const proposerId = state.playerFactionId;
      if (state.isEditing || state.gameStatus !== 'running' || proposerId === recipientId ||
        getFactionRelation(state.factionRelations, state.factions, proposerId, recipientId) !==
          (relation === 'allied' ? 'rival' : 'allied')) return;
      enqueueEvent(state, {
        type: relation === 'allied' ? 'ALLIANCE_REQUESTED' : 'RIVALRY_DECLARED',
        proposerId, recipientId,
      });
    },

    ADD_FACTION: addFaction,

    REQUEST_ADD_FACTION(state, editor = false) {
      if (editor ? !state.isEditing : state.isEditing || state.gameStatus !== 'ready') return;
      const faction = createAdditionalFaction(state.nextFactionId);
      const base = editor ? [] : findFactionBase(faction, plannedEntities(state));
      if (!base) {
        state.factionPlacementMessage = 'На карте нет места для двух домов и двух бойцов.';
        return;
      }
      addFaction(state, { faction, base });
      state.factionPlacementMessage = '';
    },

    REQUEST_FACTION_UNIT(state, { factionId, origin }: { factionId: FactionId; origin: Vec2 }) {
      if (state.isEditing || state.gameStatus !== 'ready') {
        state.factionPlacementMessage =
          'Во время игры персонажей можно создавать только из выбранного здания.';
        return;
      }
      const faction = state.factions.find(item => item.id === factionId);
      if (!faction) return;
      const occupied = plannedEntities(state);
      const base = occupied.find(entity => entity.kind === 'building' && entity.factionId === factionId);
      const unit = findFactionUnit(faction, base ? { x: base.x + 1, y: base.y + 1 } : origin, occupied);
      if (!unit) {
        state.factionPlacementMessage = 'Рядом нет свободного места для бойца.';
        return;
      }
      const missing = missingCost(state.nationResourceStocks[factionId], UNIT_COSTS[unit.weapon ?? 'spear']);
      if (missing) {
        state.factionPlacementMessage = `Недостаточно ресурсов: ${missing}`;
        return;
      }
      enqueueEvent(state, { type: 'ENTITY_ADDED', entity: unit, placement: 'factionUnit', purchase: true });
      state.factionPlacementMessage = '';
    },

    SET_FACTION_RELATION(state, { first, second, relation }: {
      first: FactionId;
      second: FactionId;
      relation: FactionRelation;
    }) {
      if (setFactionRelation(
        state.factionRelations,
        state.factions,
        first,
        second,
        relation,
      )) {
        syncFactionRelation(state, first, second, relation);
      }
    },

    UPDATE_FACTION(state, { id, changes }: {
      id: FactionId;
      changes: FactionChanges;
    }) {
      if (state.gameStatus !== 'ready') changes = { name: changes.name };
      const faction = state.factions.find(item => item.id === id);
      if (!faction || (id === state.playerFactionId && changes.isEnemy)) return;

      if (changes.name !== undefined) faction.name = changes.name;
      if (changes.isEnemy === undefined) return;

      faction.isEnemy = changes.isEnemy;
      const relation = changes.isEnemy ? 'rival' : 'allied';
      setFactionRelation(
        state.factionRelations,
        state.factions,
        state.playerFactionId,
        id,
        relation,
      );
      syncFactionRelation(state, state.playerFactionId, id, relation);
    },

    REMOVE_FACTION(state, id: FactionId) {
      const index = state.factions.findIndex((faction) => faction.id === id);
      if (id === state.playerFactionId || index === -1) return;

      state.factions.splice(index, 1);
      removeFactionRelations(state.factionRelations, id);
      delete state.nationResourceStocks[id];
      delete state.factionMapMemory[id];
      const ownedEntities = state.entities.filter(
        (entity) => entity.factionId === id,
      );
      const ownedEntityIds = new Set(ownedEntities.map((entity) => entity.id));
      for (const event of state.events) {
        if (event.type === 'ENTITY_ADDED' && event.entity.factionId === id) {
          ownedEntityIds.add(event.entity.id);
        }
      }
      state.events = state.events.filter((event) => {
        if (event.type === 'ENTITY_ADDED') {
          return event.entity.factionId !== id;
        }
        return !targetsOwnedEntity(event, ownedEntityIds);
      });
      for (const entity of ownedEntities) {
        enqueueEvent(state, { type: 'ENTITY_REMOVED', entityId: entity.id });
      }
      refreshMapMemory(state);
    },

    SET_SELECTION(state, selectedIds: string[]) {
      const ids = new Set(selectedIds);

      for (const entity of state.entities) {
        entity.isSelected = ids.has(entity.id);
      }
    },

    CONFIGURE_RANDOM(state, random: () => number) {
      runtimeFor(state, random);
    },

    LOAD_GAME_DATA(state, saved: SavedGame) {
      state.events = saved.events;
      updateEntityIdCounter([...state.entities, ...saved.events.flatMap(event =>
        event.type === 'ENTITY_ADDED' ? [event.entity] : [])]);
      state.showFog = saved.showFog ?? true;
      state.nextEventId = saved.nextEventId;
      state.countedStatisticsEvents = saved.countedStatisticsEvents;
      runtimeFor(state).actions.loadState(saved.combat);
      state.scenarioOpening = saved.scenarioOpening;
      state.isCustomScene = saved.isCustomScene;
      state.isEditing = false;
      state.scenarioTime = saved.scenarioTime;
      state.scenarioAttackTimer = saved.scenarioAttackTimer;
      state.aiRecruitTimer = saved.aiRecruitTimer;
      state.gameStatus = 'paused';
      state.spawnMessage = '';
      state.gameMessage = 'Игра загружена. Нажмите пробел, чтобы продолжить.';
    },

    PROCESS_FRAME(state, payload: FramePayload) {
      if (state.gameStatus === 'paused' || state.isEditing) return;
      const deltaSeconds = typeof payload === 'number'
        ? payload
        : payload.deltaSeconds;
      const autoCombat = typeof payload === 'number'
        ? true
        : (payload.autoCombat ?? true);

      setActiveMap(state.map);

      const runtime = runtimeFor(state);
      const dt = Math.max(0, Math.min(deltaSeconds, MAX_FRAME_DELTA));

      runtime.visuals.tick(dt);

      const canSeeTarget = autoCombat
        ? (attacker: Unit, target: Entity): boolean => {
            if (attacker.factionId === undefined) return true;
            const memory = state.factionMapMemory[attacker.factionId];
            return memory ? isEntityVisible(state.map, memory.tiles, target) : true;
          }
        : undefined;

      const events = [
        ...state.events.filter(isReservedPlacement),
        ...state.events.filter((event) => !isReservedPlacement(event)),
      ];
      state.entities = advanceFrame(
        state.entities,
        events,
        deltaSeconds,
        runtime.actions,
        {
          sources: state.resourceSources,
          stocks: state.nationResourceStocks,
          gatheredResources: state.gatheredResources,
          destroyedObjects: state.destroyedObjects,
          countedStatisticsEvents: state.countedStatisticsEvents,
          createEvent: (payload: GameEventPayload) => ({
            ...payload,
            id: state.nextEventId++,
          }),
          report: (message: string) => {
            state.economyMessage = message;
          },
          reportDiplomacy: (message: string) => {
            state.diplomacyMessage = message;
          },
          factionIds: new Set(state.factions.map(({ id }) => id)),
          playerFactionId: state.playerFactionId,
          diplomacy: {
            factions: state.factions,
            factionRelations: state.factionRelations,
          },
          canSeeTarget,
          autoCombat,
        },
      );

      state.events = [];
      refreshMapMemory(state);

      if (autoCombat && state.gameStatus === 'running') {
        state.scenarioTime += dt;
        state.scenarioAttackTimer += dt;
        state.aiRecruitTimer += dt;

        if (state.scenarioAttackTimer >= AI_ATTACK_INTERVAL) {
          state.scenarioAttackTimer = 0;
          for (const order of runtime.selectTargets(state.entities, state, state.scenarioTime)) {
            enqueueEvent(state, { type: 'ATTACK_REQUESTED', ...order });
          }
        }

        if (state.aiRecruitTimer >= AI_RECRUIT_INTERVAL) {
          state.aiRecruitTimer = 0;
          recruitAiUnits(state);
        }
        evaluateOutcome(state);
      }
    },

    CLEAR_ENTITIES: clearScene,

    RESET_GAME(state) {
      clearScene(state);
      Object.assign(state, createNationState());
      resetMapMemory(state);
    },

    CREATE_CUSTOM_SCENE(state, map: MapModel) {
      clearScene(state);
      Object.assign(state, createNationState());

      state.map = map;
      state.victoryRule = DEFAULT_VICTORY_RULE;
      state.showFog = true;
      state.nextEventId = 1;
      resetMapMemory(state);

      setActiveMap(state.map);
    },

    LOAD_SCENARIO(state, scenario: SavedScenario) {
      const entities = scenario.entities.map(entity =>
        restoreEntityCharacteristics(entity)
      );

      clearScene(state);

      state.map = scenario.map;
      state.victoryRule = scenario.victoryRule ?? DEFAULT_VICTORY_RULE;

      state.factions = scenario.factions;
      state.factionRelations = scenario.factionRelations;
      state.playerFactionId = scenario.playerFactionId;
      state.nextFactionId = scenario.nextFactionId;

      state.nationResourceStocks = scenario.nationResourceStocks;
      state.gatheredResources = scenario.gatheredResources ?? {};
      state.destroyedObjects = scenario.destroyedObjects ?? {};
      state.resourceSources = scenario.resourceSources;
      state.entities = entities;

      updateEntityIdCounter(state.entities);

      state.nextEventId = 1;
      resetMapMemory(state);

      for (const faction of state.factions) {
        const memory = scenario.factionMapMemory?.[faction.id];

        if (memory) {
          state.factionMapMemory[faction.id] = {
            tiles: Uint8Array.from(memory.tiles),
            buildings: { ...memory.buildings },
          };
        }
      }

      refreshMapMemory(state);

      setActiveMap(state.map);
    },
  },

  actions: {
    editStock({ commit }, payload: { id: FactionId; type: ResourceType; amount: number }) {
      commit('EDITOR_STOCK', payload);
    },

    requestAddFaction({ commit }, payload: boolean) {
      commit('REQUEST_ADD_FACTION', payload);
    },

    updateFaction({ commit }, payload: { id: FactionId; changes: FactionChanges }) {
      commit('UPDATE_FACTION', payload);
    },

    editEntity({ commit }, payload: Entity) {
      commit('EDITOR_ENTITY', payload);
    },

    editResource({ commit }, payload: ResourceSource) {
      commit('EDITOR_RESOURCE', payload);
    },

    removeEditorObject({ commit }, payload: string) {
      commit('EDITOR_REMOVE', payload);
    },

    paintTerrain({ commit }, payload: { x: number; y: number; terrain: TerrainType }) {
      commit('PAINT_TERRAIN', payload);
    },

    editBridge({ commit }, payload: { x: number; y: number; enabled: boolean }) {
      commit('EDITOR_BRIDGE', payload);
    },

    updateSession({ commit }, payload: Partial<Pick<GameState, 'gameMessage' | 'spawnMessage'>>) {
      commit('UPDATE_SESSION', payload);
    },

    setSelection({ commit }, payload: string[]) {
      commit('SET_SELECTION', payload);
    },

    requestBuilding({ commit }, payload: { type: BuildingType; x: number; y: number }) {
      commit('REQUEST_BUILDING', payload);
    },

    requestCommand({ commit }, payload: { target: Vec2; hitId?: string; resourceId?: string; queued: boolean; aggressive: boolean; looseFormation: boolean }) {
      commit('REQUEST_COMMAND', payload);
    },

    togglePause({ commit }) {
      commit('TOGGLE_PAUSE');
    },

    resetSession({ commit }, payload: Pick<GameState, 'gameStatus' | 'gameMessage' | 'isEditing' | 'isCustomScene'>) {
      commit('RESET_SESSION', payload);
    },

    createCustomScene({ commit }, payload: MapModel) {
      commit('CREATE_CUSTOM_SCENE', payload);
    },

    configureRandom({ commit }, payload: () => number) {
      commit('CONFIGURE_RANDOM', payload);
    },

    loadScenario({ commit }, payload: SavedScenario) {
      commit('LOAD_SCENARIO', payload);
    },

    requestMarketExchange({ commit }, payload: MarketExchange) {
      commit('REQUEST_MARKET_EXCHANGE', payload);
    },

    requestSpawn({ commit }, payload: { buildingId?: string; role: UnitRole; weapon: WeaponType }) {
      commit('REQUEST_SPAWN', payload);
    },

    requestDiplomacy({ commit }, payload: { recipientId: FactionId; relation: FactionRelation }) {
      commit('REQUEST_DIPLOMACY', payload);
    },

    requestFactionUnit({ commit }, payload: { factionId: FactionId; origin: Vec2 }) {
      commit('REQUEST_FACTION_UNIT', payload);
    },

    setVictoryRule({ commit }, payload: VictoryRule) {
      commit('SET_VICTORY_RULE', payload);
    },

    toggleFog({ commit }) {
      commit('TOGGLE_FOG');
    },

    enqueueEvent({ state, commit }, payload: GameEventPayload) {
      if (!canCommand(state)) return;
      commit('ENQUEUE_EVENT', payload);
    },

    processFrame({ commit }, payload: FramePayload) {
      commit('PROCESS_FRAME', payload);
    },

    removeFaction({ state, commit }, id: FactionId) {
      if (state.isEditing || state.gameStatus !== 'ready' || id === state.playerFactionId ||
          !state.factions.some(faction => faction.id === id)) return;
      const hasEntities = state.entities.some(entity => entity.factionId === id);
      commit('REMOVE_FACTION', id);
      if (hasEntities) commit('PROCESS_FRAME', { deltaSeconds: 0, autoCombat: false });
    },

    startScenario({ state, getters, commit }, random: () => number): boolean {
      if (state.isCustomScene && state.isEditing && !state.entities.some(entity => isPlayerEntity(state, entity))) {
        commit('UPDATE_SESSION', { gameMessage: 'Добавьте объекты игрока перед запуском.' });
        return false;
      }
      if (!getters.isGameOver) {
        if (state.events.length) commit('PROCESS_FRAME', { deltaSeconds: 0, autoCombat: false });
        commit('UPDATE_SESSION', { scenarioOpening: serializeScenario(state) });
      } else if (state.scenarioOpening) {
        commit('LOAD_SCENARIO', restoreScenario(state.scenarioOpening));
        commit('CONFIGURE_RANDOM', random);
      }
      commit('RESET_SESSION', { gameStatus: 'running', isEditing: false, isCustomScene: state.isCustomScene,
        gameMessage: state.victoryRule.mode === 'economy' ? 'Достигните целевого запаса ресурса. Пробел — пауза.' :
          state.victoryRule.mode === 'units' ? 'Уничтожьте вражеских персонажей. Пробел — пауза.' :
            'Уничтожьте отряды и постройки противника. Пробел — пауза.' });
      return true;
    },

    loadStandardScene({ commit }, random: () => number) {
      commit('CREATE_CUSTOM_SCENE', createDefaultMap());
      commit('CONFIGURE_RANDOM', random);
      for (const entity of createStartingEntities()) commit('ENQUEUE_EVENT', { type: 'ENTITY_ADDED', entity });
      for (const resource of createStartingResources()) {
        if (getTerrainAt(resource.x, resource.y) === 'land') commit('ENQUEUE_EVENT', { type: 'RESOURCE_ADDED', resource });
      }
      commit('RESET_SESSION', { gameStatus: 'ready', isEditing: false, isCustomScene: false,
        gameMessage: 'Нажмите «Запустить сценарий», чтобы начать игру.' });
    },

    restoreGame({ commit }, { saved, random }: { saved: SavedGame; random: () => number }) {
      commit('LOAD_SCENARIO', saved.scenario);
      commit('CONFIGURE_RANDOM', random);
      commit('LOAD_GAME_DATA', saved);
    },

    serializeCurrentGame({ state }): string {
      return serializeGame(state, saveCombatState(state), {
        scenarioTime: state.scenarioTime,
        scenarioAttackTimer: state.scenarioAttackTimer,
        aiRecruitTimer: state.aiRecruitTimer,
        scenarioOpening: state.scenarioOpening,
        isCustomScene: state.isCustomScene,
      });
    },

    clear({ commit }) {
      commit('RESET_GAME');
    },
  },
};

export default game;
