
import type { Module } from 'vuex';

import type { WeaponType } from '../game/combat/weapons';
import type { Entity } from '../game/entities/entities';

import { advanceFrame } from '../game/core/frame';

import {
  createUnitActions,
  type UnitEffects,
} from '../game/combat/unitActions';

import {
  createCombatVisuals,
  type CombatVisual,
} from '../game/combat/combatVisuals';

import { getMapTiles, type MapTile } from '../game/map/terrain';
import { createInitialFactions, factionTeamId } from '../game/nations/factions';
import type { Faction, FactionChanges, FactionId } from '../game/nations/types';

export type GameEventPayload =
  | {
      type: 'ENTITY_ADDED';
      entity: Entity;
      placement?: 'factionBase' | 'factionUnit';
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
    };

export type GameEvent = GameEventPayload & { id: number };

export interface GameState {
  factions: Faction[];
  playerFactionId: FactionId;
  nextFactionId: FactionId;
  effects: Record<string, UnitEffects>;
  combatVisuals: CombatVisual[];
  mapTiles: MapTile[];
  entities: Entity[];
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

const clearScene = (state: GameState) => {
  runtimes.delete(state);
  state.effects = {};
  state.combatVisuals = [];
  state.entities = [];
  state.events = [];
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
    );

    runtime = { visuals, actions };

    runtimes.set(state, runtime);
  }

  return runtime;
};

const game: Module<GameState, Record<string, unknown>> = {
  namespaced: true,

  state: (): GameState => ({
    ...createInitialFactions(),
    effects: {},
    combatVisuals: [],
    mapTiles: getMapTiles(),
    entities: [],
    events: [],
    nextEventId: 1,
  }),

  getters: {
    mapTiles: (state) => state.mapTiles,

    entities: (state) => state.entities,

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

    ENQUEUE_EVENT: enqueueEvent,

    ADD_FACTION(state, { faction, base }: { faction: Faction; base: Entity[] }) {
      if (faction.id !== state.nextFactionId) return;
      state.nextFactionId++;
      state.factions.push(faction);
      for (const entity of base) {
        enqueueEvent(state, { type: 'ENTITY_ADDED', entity, placement: 'factionBase' });
      }
    },

    UPDATE_FACTION(state, { id, changes }: {
      id: FactionId;
      changes: FactionChanges;
    }) {
      const faction = state.factions.find((item) => item.id === id);
      if (!faction || (id === state.playerFactionId && changes.isEnemy)) return;

      if (changes.name !== undefined) faction.name = changes.name;
      if (changes.isEnemy === undefined) return;

      faction.isEnemy = changes.isEnemy;
      const teamId = factionTeamId(faction);
      for (const entity of state.entities) {
        if (entity.factionId === id) entity.groupId = teamId;
      }
      for (const event of state.events) {
        if (event.type === 'ENTITY_ADDED' && event.entity.factionId === id) {
          event.entity.groupId = teamId;
        }
      }
    },

    REMOVE_FACTION(state, id: FactionId) {
      const index = state.factions.findIndex((faction) => faction.id === id);
      if (id === state.playerFactionId || index === -1) return;

      state.factions.splice(index, 1);
      const ownedEntities = state.entities.filter(
        (entity) => entity.factionId === id,
      );
      const ownedEntityIds = new Set(ownedEntities.map((entity) => entity.id));
      state.events = state.events.filter((event) => {
        if (event.type === 'ENTITY_ADDED') {
          return event.entity.factionId !== id;
        }
        if (event.type === 'SPAWN_REQUESTED') {
          return !ownedEntityIds.has(event.buildingId);
        }
        return true;
      });
      for (const entity of ownedEntities) {
        enqueueEvent(state, {
          type: 'ENTITY_REMOVED',
          entityId: entity.id,
          factionRemoval: true,
        });
      }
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

    PROCESS_FRAME(state, deltaSeconds: number) {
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
      );

      state.events = [];
    },

    CLEAR_ENTITIES: clearScene,

    RESET_GAME(state) {
      clearScene(state);
      Object.assign(state, createInitialFactions());
    },
  },

  actions: {
    discardEvents({ commit }) {
      commit('DISCARD_EVENTS');
    },

    enqueueEvent({ commit }, payload: GameEventPayload) {
      commit('ENQUEUE_EVENT', payload);
    },

    processFrame({ commit }, deltaSeconds: number) {
      commit('PROCESS_FRAME', deltaSeconds);
    },

    clear({ commit }) {
      commit('RESET_GAME');
    },
  },
};

export default game;
