import { STARTING_RESOURCES } from '../game/resources/costs';
import type { MarketExchange } from '../game/resources/market';
import type { Module } from 'vuex';
import { toRaw } from 'vue';
import type { SavedScenario } from '../game/scenarios/savedScenario';
import type { SavedGame } from '../game/scenarios/savedGame';

import type { WeaponType } from '../game/combat/weapons';
import {
  restoreEntityCharacteristics,
  updateEntityIdCounter,
  type Entity,
  type UnitRole,
  type TerrainType,
  type ResourceType,
} from '../game/entities/entities';

import { advanceFrame } from '../game/core/frame';

import {
  createUnitActions,
  type UnitEffects,
} from '../game/combat/unitActions';

import {
  createCombatVisuals,
  type CombatVisual,
} from '../game/combat/combatVisuals';

import {
  createDefaultMap,
  getTerrainAt,
  canTraverseTerrain,
  setActiveMap,
  type MapTile,
} from '../game/map/terrain';

import type { MapModel } from '../game/map/mapModel';
import {
  createFactionMapMemory,
  updateFactionMapMemory,
  type FactionMapMemory,
} from '../game/map/factionVisibility';
import { createMapMemory } from '../game/map/mapMemory';
import { createInitialFactions } from '../game/nations/factions';
import {
  updateLegacyTeam,
  type DiplomacyEvent,
} from '../game/diplomacy/events';
import type { Faction, FactionChanges, FactionId } from '../game/nations/types';
import {
  initializeFactionRelations,
  removeFactionRelations,
  setFactionRelation,
  type FactionRelation,
  type FactionRelations,
} from '../game/diplomacy/relations';

import {
  type ResourceSource,
  type NationResourceStocks,
} from '../game/resources/resources';

import { canAddEntity } from '../game/movement/collision';
import { buildingOccupiesTile } from '../game/entities/buildings';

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
      factionRemoval?: true;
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

export interface GameState {
  factions: Faction[];
  factionRelations: FactionRelations;
  playerFactionId: FactionId;
  nextFactionId: FactionId;
  effects: Record<string, UnitEffects>;
  combatVisuals: CombatVisual[];
  map: MapModel;
  mapTiles: MapTile[];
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
  completedMarketExchanges: string[];
}

interface GameRuntime {
  actions: ReturnType<typeof createUnitActions>;
  visuals: ReturnType<typeof createCombatVisuals>;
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
  state.nationResourceStocks = {};
  state.gatheredResources = {};
  state.destroyedObjects = {};
  state.countedStatisticsEvents = [];
  state.events = [];
  state.completedMarketExchanges = [];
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

    runtime = { visuals, actions };

    runtimes.set(state, runtime);
  }

  return runtime;
};

export const saveCombatState = (state: GameState) => runtimeFor(state).actions.saveState();

const game: Module<GameState, Record<string, unknown>> = {
  namespaced: true,

  state: (): GameState => {
    const map = createDefaultMap();
    const nations = createNationState();

    return {
      ...nations,
      effects: {},
      combatVisuals: [],
      map,
      mapTiles: map.tiles,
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
      completedMarketExchanges: [],
    };
  },

  getters: {
    map: (state) => state.map,

    mapBounds: (state) => state.map.bounds,

    mapTiles: (state) => state.map.tiles,

    factionMapMemory: (state) => state.factionMapMemory,

    playerMapMemory: (state) => state.factionMapMemory[state.playerFactionId],

    entities: (state) => state.entities,

    resourceSources: (state) => state.resourceSources,

    pendingEvents: (state) => state.events,

    plannedEntities,

    selectedEntities: (state) =>
      state.entities.filter((entity) => entity.isSelected),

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
    // Keep the placements and removals corresponding to registry changes.
    DISCARD_EVENTS(state) {
      state.events = state.events.filter((event) => {
        if (event.type === 'ENTITY_REMOVED') return event.factionRemoval === true;
        return event.type === 'ENTITY_ADDED' && event.placement === 'factionBase';
      });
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
      state.mapTiles = state.map.tiles;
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
      state.mapTiles = tiles;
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
      if (!['wood', 'stone', 'ore', 'gold'].includes(source.type)) return;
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
      if (!['wood', 'stone', 'ore', 'gold'].includes(payload.type)) return;
      const stock = state.nationResourceStocks[payload.id];
      if (!stock || !Number.isSafeInteger(payload.amount) || payload.amount < 0) return;
      stock[payload.type] = payload.amount;
    },

    ENQUEUE_EVENT: enqueueEvent,

    ADD_FACTION(state, { faction, base }: { faction: Faction; base: Entity[] }) {
      if (faction.id !== state.nextFactionId) return;
      state.nextFactionId++;
      state.factions.push(faction);
      initializeFactionRelations(state.factionRelations, state.factions, faction.id);
      state.nationResourceStocks[faction.id] = { ...STARTING_RESOURCES };
      state.factionMapMemory[faction.id] = createMapMemory(state.map);
      for (const entity of base) {
        enqueueEvent(state, { type: 'ENTITY_ADDED', entity, placement: 'factionBase' });
      }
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
        enqueueEvent(state, {
          type: 'ENTITY_REMOVED',
          entityId: entity.id,
          factionRemoval: true,
        });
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
      state.nextEventId = saved.nextEventId;
      state.countedStatisticsEvents = saved.countedStatisticsEvents;
      state.completedMarketExchanges = saved.completedMarketExchanges;
      runtimeFor(state).actions.loadState(saved.combat);
    },

    PROCESS_FRAME(state, payload: FramePayload) {
      const deltaSeconds = typeof payload === 'number'
        ? payload
        : payload.deltaSeconds;
      const autoCombat = typeof payload === 'number'
        ? true
        : (payload.autoCombat ?? true);

      setActiveMap(state.map);

      const runtime = runtimeFor(state);
      const dt = Math.max(0, Math.min(deltaSeconds, 0.1));

      runtime.visuals.tick(dt);

      // Apply reserved positions before orders that can choose new positions in this frame.
      const events = [
        ...state.events.filter(isReservedPlacement),
        ...state.events.filter((event) => !isReservedPlacement(event)),
      ];
      state.events = events;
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
          completedMarketExchanges: state.completedMarketExchanges,
          diplomacy: {
            factions: state.factions,
            factionRelations: state.factionRelations,
          },
          autoCombat,
        },
      );

      state.events = [];
      refreshMapMemory(state);
    },

    CLEAR_ENTITIES: clearScene,

    RESET_STATISTICS(state) {
      state.gatheredResources = {};
      state.destroyedObjects = {};
      state.countedStatisticsEvents = [];
    },

    RESET_GAME(state) {
      clearScene(state);
      Object.assign(state, createNationState());
      resetMapMemory(state);
    },

    CREATE_CUSTOM_SCENE(state, map: MapModel) {
      clearScene(state);
      Object.assign(state, createNationState());

      state.map = map;
      state.mapTiles = state.map.tiles;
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
      state.mapTiles = state.map.tiles;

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
    discardEvents({ commit }) {
      commit('DISCARD_EVENTS');
    },

    enqueueEvent({ commit }, payload: GameEventPayload) {
      commit('ENQUEUE_EVENT', payload);
    },

    processFrame({ commit }, payload: FramePayload) {
      commit('PROCESS_FRAME', payload);
    },

    clear({ commit }) {
      commit('RESET_GAME');
    },
  },
};

export default game;
