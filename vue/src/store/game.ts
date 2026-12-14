import { STARTING_RESOURCES } from '../game/resources/costs';
import type { Module } from 'vuex';
import { toRaw } from 'vue';
import type { SavedScenario } from '../game/scenarios/savedScenario';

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

import { createUnitActions, type UnitEffects } from '../game/combat/unitActions';
import { createCombatVisuals, type CombatVisual } from '../game/combat/combatVisuals';

import {
  createDefaultMap,
  getTerrainAt,
  setActiveMap,
} from '../game/map/terrain';

import { getTileIndex, type MapModel } from '../game/map/mapModel';
import {
  createFactionMapMemory,
  updateFactionMapMemory,
  type FactionMapMemory,
} from '../game/map/factionVisibility';
import { createMapMemory } from '../game/map/mapMemory';
import { changeRelation } from '../game/diplomacy/events';
import { createInitialFactions } from '../game/nations/factions';
import type { Faction, FactionChanges, FactionId } from '../game/nations/types';
import {
  initializeFactionRelations,
  removeFactionRelations,
  type FactionRelation,
  type FactionRelations,
} from '../game/diplomacy/relations';

import {
  RESOURCE_TYPES,
  type ResourceSource,
  type NationResourceStocks,
} from '../game/resources/resources';

import { canAddEntity, validPlacementTerrain } from '../game/movement/collision';
import { occupiesTile } from '../game/entities/buildings';

const validEditorEntity = (state: GameState, entity: Entity): boolean => {
  setActiveMap(state.map);
  if (!Number.isInteger(entity.x) || !Number.isInteger(entity.y)) return false;
  if (!state.factions.some(faction => faction.id === entity.factionId)) return false;
  if (!canAddEntity(entity, state.entities.filter(item => item.id !== entity.id))) return false;
  if (state.resourceSources.some(item => occupiesTile(entity, item.x, item.y))) return false;
  return validPlacementTerrain(entity);
};

export type GameEventPayload =
  | {
      type: 'ENTITY_ADDED';
      entity: Entity;
      placement?: 'factionBase' | 'factionUnit';
      purchase?: boolean;
    }
  | { type: 'ENTITY_REMOVED'; entityId: string; factionRemoval?: true }
  | { type: 'DAMAGE_REQUESTED'; entityId: string; amount: number }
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
  | { type: 'ATTACK_REQUESTED'; entityId: string; targetId: string; queued?: boolean }
  | { type: 'BOARD_REQUESTED'; entityId: string; boatId: string }
  | { type: 'DISEMBARK_REQUESTED'; boatId: string }
  | { type: 'RALLY_REQUESTED'; buildingId: string; target: { x: number; y: number } }
  | { type: 'HOLD_REQUESTED'; entityId: string }
  | { type: 'HEAL_REQUESTED'; entityId: string; queued?: boolean }
  | { type: 'GATHER_REQUESTED'; entityId: string; resourceId: string }
  | { type: 'RESOURCE_ADDED'; resource: ResourceSource }
  | { type: 'RESOURCE_REMOVED'; resourceId: string }
  | { type: 'ALLIANCE_REQUESTED'; proposerId: FactionId; recipientId: FactionId }
  | { type: 'RIVALRY_DECLARED'; proposerId: FactionId; recipientId: FactionId };

export type GameEvent = GameEventPayload & { id: number };

export type FramePayload = number | { deltaSeconds: number; autoCombat?: boolean };

export interface GameState {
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
  economyMessage: string;
  diplomacyMessage: string;
  events: GameEvent[];
  nextEventId: number;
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

  if (updated !== previous) state.factionMapMemory = updated;
};

const configureRelation = (
  state: GameState,
  first: FactionId,
  second: FactionId,
  relation: FactionRelation,
) => {
  const entities = state.events.length ? state.entities.slice() : state.entities;
  for (const event of state.events) {
    if (event.type === 'ENTITY_ADDED') entities.push(event.entity);
  }
  if (changeRelation(state, entities, state.playerFactionId, first, second, relation)) {
    refreshMapMemory(state);
  }
};

const resetMapMemory = (state: GameState): void => {
  state.factionMapMemory = createFactionMapMemory(state.map, state.factions);
};

const emptyScene = () => ({
  effects: {},
  combatVisuals: [],
  entities: [],
  resourceSources: [],
  economyMessage: '',
  diplomacyMessage: '',
  events: [],
});

const resetScene = (state: GameState, map?: MapModel) => {
  runtimes.delete(state);
  Object.assign(state, emptyScene(), createNationState());
  if (map) {
    state.map = map;
    state.nextEventId = 1;
    setActiveMap(state.map);
  }
  resetMapMemory(state);
};

const runtimeFor = (state: GameState, random?: () => number): GameRuntime => {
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

const game: Module<GameState, Record<string, unknown>> = {
  namespaced: true,

  state: (): GameState => {
    const map = createDefaultMap();
    const nations = createNationState();

    return {
      ...nations,
      ...emptyScene(),
      map,
      factionMapMemory: createFactionMapMemory(map, nations.factions),
      nextEventId: 1,
    };
  },

  getters: {
    map: (state) => state.map,

    mapBounds: (state) => state.map.bounds,

    mapTiles: (state) => state.map.tiles,

    entities: (state) => state.entities,

    resourceSources: (state) => state.resourceSources,

    pendingEvents: (state) => state.events,

    selectedEntities: (state) =>
      state.entities.filter((entity) => entity.isSelected),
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
      if (state.entities.length || state.resourceSources.length || state.events.length) return;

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
      if (state.entities.some(entity => occupiesTile(entity, x, y))) return;
      if (state.resourceSources.some(item => item.x === x && item.y === y)) return;
      const { tiles, bridges } = state.map;
      const index = getTileIndex(state.map, x, y);
      if (index < 0 || tiles[index].terrain === terrain) return;
      state.map = {
        ...state.map,
        tiles: tiles.with(index, { x, y, terrain }),
        bridges: bridges.filter(item => item.x !== x || item.y !== y),
      };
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
      if (!RESOURCE_TYPES.includes(source.type)) return;
      if (!Number.isSafeInteger(source.amount) || source.amount <= 0) return;
      if (state.entities.some(item => occupiesTile(item, source.x, source.y))) return;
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
      if (!RESOURCE_TYPES.includes(payload.type)) return;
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
      configureRelation(state, first, second, relation);
    },

    UPDATE_FACTION(state, { id, changes }: {
      id: FactionId;
      changes: FactionChanges;
    }) {
      const faction = state.factions.find((item) => item.id === id);
      if (!faction || (id === state.playerFactionId && changes.isEnemy)) return;

      if (changes.name !== undefined) faction.name = changes.name;
      if (changes.isEnemy === undefined) return;

      const relation = changes.isEnemy ? 'rival' : 'allied';
      configureRelation(state, state.playerFactionId, id, relation);
    },

    REMOVE_FACTION(state, id: FactionId) {
      const index = state.factions.findIndex((faction) => faction.id === id);
      if (id === state.playerFactionId || index === -1) return;

      state.factions.splice(index, 1);
      removeFactionRelations(state.factionRelations, id);
      delete state.nationResourceStocks[id];
      delete state.factionMapMemory[id];
      const ownedEntities = state.entities.filter(entity => entity.factionId === id);
      const ownedEntityIds = new Set(ownedEntities.map((entity) => entity.id));
      for (const event of state.events) {
        if (event.type === 'ENTITY_ADDED' && event.entity.factionId === id) {
          ownedEntityIds.add(event.entity.id);
        }
      }
      state.events = state.events.filter((event) => {
        return event.type === 'ENTITY_ADDED'
          ? event.entity.factionId !== id
          : !targetsOwnedEntity(event, ownedEntityIds);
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

    SET_SELECTION(state, selectedIds: string[] | Set<string>) {
      const ids = selectedIds instanceof Set ? selectedIds : new Set(selectedIds);

      for (const entity of state.entities) entity.isSelected = ids.has(entity.id);
    },

    CONFIGURE_RANDOM(state, random: () => number) {
      runtimeFor(state, random);
    },

    PROCESS_FRAME(state, payload: FramePayload) {
      const deltaSeconds = typeof payload === 'number' ? payload : payload.deltaSeconds;
      const autoCombat = typeof payload === 'number' ? true : payload.autoCombat ?? true;

      setActiveMap(state.map);

      const runtime = runtimeFor(state);
      const dt = Math.max(0, Math.min(deltaSeconds, 0.1));

      runtime.visuals.tick(dt);

      // Apply reserved positions before orders that can choose new positions in this frame.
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
          autoCombat,
        },
      );

      state.events = [];
      refreshMapMemory(state);
    },

    CLEAR_ENTITIES(state) {
      runtimes.delete(state);
      Object.assign(state, emptyScene());
      state.nationResourceStocks = {};
      resetMapMemory(state);
    },

    RESET_GAME(state) {
      resetScene(state);
    },

    CREATE_CUSTOM_SCENE: resetScene,

    LOAD_SCENARIO(state, scenario: SavedScenario) {
      const entities = scenario.entities.map(entity => restoreEntityCharacteristics(entity));

      runtimes.delete(state);
      Object.assign(state, emptyScene());

      state.map = scenario.map;

      state.factions = scenario.factions;
      state.factionRelations = scenario.factionRelations;
      state.playerFactionId = scenario.playerFactionId;
      state.nextFactionId = scenario.nextFactionId;

      state.nationResourceStocks = scenario.nationResourceStocks;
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
    clear({ commit }) {
      commit('RESET_GAME');
    },
  },
};

export default game;
