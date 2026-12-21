import {
  BUILDING_COSTS,
  UNIT_COSTS,
  missingCost,
} from '../game/resources/costs';
import { computed, ref } from 'vue';
import { getTileVisibility, isEntityVisible, TileVisibility } from '../game/map/visibility';
import { useStore, type Store } from 'vuex';
import { isoToWorld, worldToIso, type Vec2 } from '../game/map/iso';
import {
  allowedWeaponsForBuilding,
  canBuildingSpawn,
  canSpawnCombatFromBuilding,
  canSpawnWorkerFromBuilding,
  findSpawnPosition,
  isEnemy,
  isFriendly,
  PRODUCER_LIMIT,
  producerCount,
  type CombatDiplomacy,
} from '../game/combat/unitActions';
import { createTargetSelector } from '../game/scenarios/targetSelection';
import { parseScenario, serializeScenario } from '../game/scenarios/savedScenario';
import { parseGame, serializeGame } from '../game/scenarios/savedGame';
import { saveCombatState } from '../store/game';
import {
  getFactionRelation,
  type FactionRelation,
} from '../game/diplomacy/relations';
import {
  createBuilding,
  createUnit,
  createWorker,
  type ResourceType,
  isWorker,
  type Entity,
  type TerrainType,
  type Unit,
  type Building,
  type BuildingType,
} from '../game/entities/entities';
import { findPath } from '../game/movement/pathfinding';
import {
  canTraverseTerrain,
  getTerrainAt,
  isInsideMap,
  getMapBounds,
  createDefaultMap,
  setActiveMap,
} from '../game/map/terrain';
import { createMap, isValidSectionCount } from '../game/map/mapModel';
import type { GameState, GameEventPayload } from '../store/game';
import { validateMarketExchange, type MarketExchange } from '../game/resources/market';
import {
  buildingOccupiesTile,
  getBuildingType,
  distanceFromBuildingFootprint,
} from '../game/entities/buildings';
import { passengersOf, BOAT_CAPACITY } from '../game/movement/transports';
import { defaultWeapon, type WeaponType } from '../game/combat/weapons';
import { createStartingEntities, createStartingResources } from '../game/scenarios/startingScene';
import { assignFaction, createAdditionalFaction, PLAYER_GROUP } from
  '../game/nations/factions';
import { findFactionBase, findFactionUnit } from '../game/nations/placement';
import type { FactionChanges, FactionId } from '../game/nations/types';
import {
  createResourceSource,
  type ResourceSource,
  type ResourceStock,
} from '../game/resources/resources';

export const useRtsGame = (random: () => number = Math.random, suppliedStore?: Store<any>) => {
  const store = suppliedStore ?? useStore();
  const gameState = computed(() => (store.state as {
    game: GameState;
  }).game);
  const entities = computed(() => gameState.value.entities);
  const resourceSources = computed(() => gameState.value.resourceSources);
  const nationResourceStocks = computed(() => gameState.value.nationResourceStocks);
  const gatheredResources = computed(() => gameState.value.gatheredResources);
  const destroyedObjects = computed(() => gameState.value.destroyedObjects);

  type GameStatus = 'ready' | 'running' | 'paused' | 'won' | 'lost' | 'draw';
  // Statuses which end the scenario: the queue is frozen and a restart is offered.
  const finishedStatuses: readonly GameStatus[] = ['won', 'lost', 'draw'];
  const factions = computed(() => gameState.value.factions);
  const factionRelations = computed(() => gameState.value.factionRelations);
  const playerFactionId = computed(() => gameState.value.playerFactionId);
  const diplomacy = (): CombatDiplomacy => ({
    factions: factions.value,
    factionRelations: factionRelations.value,
  });
  const getRelation = (first: FactionId, second: FactionId): FactionRelation | undefined =>
    getFactionRelation(factionRelations.value, factions.value, first, second);
  const gameStatus = ref<GameStatus>('ready');
  const isEditing = ref(false);
  const map = computed(() => gameState.value.map);
  const playerMapMemory = computed(() =>
    gameState.value.factionMapMemory[playerFactionId.value]);
  const fogEnabled = computed(() => !isEditing.value && gameStatus.value !== 'ready');
  const tileVisibility = (x: number, y: number): TileVisibility => {
    if (!fogEnabled.value) return TileVisibility.Visible;
    const memory = playerMapMemory.value;
    return memory ? getTileVisibility(map.value, memory.tiles, x, y) : TileVisibility.Unknown;
  };
  const visibleEntities = computed(() => {
    if (!fogEnabled.value) {
      return entities.value.filter(entity => entity.kind !== 'unit' || !entity.transportId);
    }
    const memory = playerMapMemory.value;
    if (!memory) return [];
    return entities.value.filter(entity => isEntityVisible(map.value, memory.tiles, entity));
  });
  const rememberedBuildings = computed(() => {
    const memory = playerMapMemory.value;
    if (!fogEnabled.value || !memory) return [];

    const visibleIds = new Set(visibleEntities.value.map(entity => entity.id));

    return Object.values(memory.buildings).filter(
      building => !visibleIds.has(building.id),
    );
  });
  const terrainBrush = ref<TerrainType>('land');
  type EditorTool = 'terrain' | 'bridge' | 'removeBridge' |
    'unit' | 'building' | 'resource' | 'remove' | 'move' | 'edit';
  const editorTool = ref<EditorTool>('terrain');
  const editorFaction = ref<FactionId>(1);
  const editorUnit = ref<'worker' | 'spear' | 'bow' | 'harpoon'>('spear');
  const editorBuilding = ref('house');
  const editorResource = ref<ResourceType>('wood');
  const editorAmount = ref(100);
  const editorMessage = ref('');
  const editorSelection = ref<string | null>(null);
  let resourceSequence = 0;
  const editorStock = (type: ResourceType, amount: number) => {
    if (!isEditing.value) return;
    store.commit('game/EDITOR_STOCK', { id: editorFaction.value, type, amount });
  };
  const editorAddFaction = () => {
    if (!isEditing.value) return;
    const faction = createAdditionalFaction(gameState.value.nextFactionId);
    store.commit('game/ADD_FACTION', { faction, base: [] });
    editorFaction.value = faction.id;
  };
  const editorUpdateFaction = (changes: FactionChanges) => {
    if (!isEditing.value) return;
    store.commit('game/UPDATE_FACTION', { id: editorFaction.value, changes });
  };
  const editorSelectedFaction = computed(() =>
    factions.value.find(item => item.id === editorFaction.value));
  const editorSelectedEntity = computed(() =>
    entities.value.find(item => item.id === editorSelection.value));
  const editorSelectedResource = computed(() =>
    resourceSources.value.find(item => item.id === editorSelection.value));
  const editorUpdateHealth = (health: number) => {
    const entity = editorSelectedEntity.value;
    if (!isEditing.value || !entity) return;

    if (!Number.isFinite(health) || health <= 0 || health > entity.maxHealth) {
      editorMessage.value = 'Недопустимое здоровье.';
      return;
    }

    store.commit('game/EDITOR_ENTITY', { ...entity, health, hp: health });
  };

  const editorUpdateOwner = () => {
    const entity = editorSelectedEntity.value;
    const faction = editorSelectedFaction.value;
    if (!isEditing.value || !entity || !faction) return;

    const candidate = { ...entity, color: faction.color };
    store.commit('game/EDITOR_ENTITY', assignFaction(candidate, faction));
  };
  const editorUpdateResource = (amount: number) => {
    const source = editorSelectedResource.value;
    if (!isEditing.value || !source) return;
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      editorMessage.value = 'Введите положительное целое число.';
      return;
    }
    store.commit('game/EDITOR_RESOURCE', { ...source, amount });
  };
  const moveEditorObject = (x: number, y: number) => {
    const entity = editorSelectedEntity.value;
    const resource = editorSelectedResource.value;

    if (entity) {
      store.commit('game/EDITOR_ENTITY', { ...entity, x, y });
    }
    if (resource) {
      store.commit('game/EDITOR_RESOURCE', { ...resource, x, y });
    }

    const moved = editorSelectedEntity.value ?? editorSelectedResource.value;

    if (moved?.x === x && moved.y === y) {
      editorSelection.value = null;
      editorMessage.value = '';
    } else {
      editorMessage.value = 'Перемещение невозможно.';
    }
  };

  const editorIdExists = (id: string): boolean =>
    entities.value.some(item => item.id === id) ||
    resourceSources.value.some(item => item.id === id);

  const placeEditorResource = (x: number, y: number) => {
    let id: string;
    do {
      id = `editor_resource_${++resourceSequence}`;
    } while (editorIdExists(id));
    const source = createResourceSource(
      id, editorResource.value, x, y, editorAmount.value,
    );

    store.commit('game/EDITOR_RESOURCE', source);

    if (!resourceSources.value.some(item => item.id === id)) {
      editorMessage.value = 'Источник не размещён.';
    }
  };

  const placeEditorEntity = (x: number, y: number) => {
    const faction = editorSelectedFaction.value;
    if (!faction) return;

    let candidate: Entity;

    if (editorTool.value === 'building') {
      const type = getBuildingType(editorBuilding.value);
      if (!type) return;
      candidate = createBuilding(x, y, type);
    } else {
      const kind = editorUnit.value;
      const terrain = kind === 'harpoon' ? 'water' : 'land';

      candidate = kind === 'worker'
        ? createWorker(x, y, faction.color)
        : createUnit(x, y, faction.color, terrain, { weapon: kind });
    }

    if (editorIdExists(candidate.id)) {
      editorMessage.value = 'Идентификатор занят. Повторите размещение.';
      return;
    }
    candidate.color = faction.color;
    store.commit('game/EDITOR_ENTITY', assignFaction(candidate, faction));

    if (!entities.value.some(item => item.id === candidate.id)) {
      editorMessage.value = 'Размещение невозможно: проверьте местность и свободное место.';
    }
  };

  const paintTerrain = (x: number, y: number) => {
    if (!isEditing.value || !isInsideMap(x, y)) return;

    const entity = entities.value.find(item => item.kind === 'building'
      ? buildingOccupiesTile(item, x, y)
      : Math.round(item.x) === x && Math.round(item.y) === y);
    const resource = resourceSources.value.find(item => item.x === x && item.y === y);
    const object = entity ?? resource;
    const tool = editorTool.value;

    editorMessage.value = '';

    if (tool === 'edit') {
      editorSelection.value = object?.id ?? null;
      if (entity?.factionId !== undefined) {
        editorFaction.value = entity.factionId;
      }
      return;
    }

    if (tool === 'remove') {
      if (object) store.commit('game/EDITOR_REMOVE', object.id);
      editorSelection.value = null;
      return;
    }

    if (tool === 'move') {
      if (!editorSelection.value) {
        editorSelection.value = object?.id ?? null;
        editorMessage.value = 'Выберите новое место.';
      } else {
        moveEditorObject(x, y);
      }
      return;
    }

    if (object) {
      editorMessage.value = 'Клетка занята.';
      return;
    }

    if (tool === 'terrain') {
      store.commit('game/PAINT_TERRAIN', { x, y, terrain: terrainBrush.value });
    } else if (tool === 'bridge' || tool === 'removeBridge') {
      if (getTerrainAt(x, y) !== 'water') {
        editorMessage.value = 'Мост можно разместить только на воде.';
        return;
      }

      const enabled = tool === 'bridge';
      store.commit('game/EDITOR_BRIDGE', { x, y, enabled });
      const hasBridge = map.value.bridges.some(bridge => bridge.x === x && bridge.y === y);
      if (hasBridge !== enabled) {
        editorMessage.value = 'Не удалось изменить мост.';
      }
    } else if (tool === 'resource') {
      placeEditorResource(x, y);
    } else {
      placeEditorEntity(x, y);
    }
  };
  const isCustomScene = ref(false);
  let sceneInitialized = false;
  const scenarioTime = ref(0);
  const gameMessage = ref('Нажмите «Запустить сценарий», чтобы начать игру.');
  const factionPlacementMessage = ref('');
  const isGameOver = computed(() => finishedStatuses.includes(gameStatus.value));
  const canSpawnFactionUnits = computed(() =>
    !isEditing.value && gameStatus.value === 'ready');
  const canConfigureRelations = computed(() =>
    gameStatus.value === 'ready');
  // Gameplay orders are accepted only while a scene is actually simulated: the
  // editor scene ('ready') and a running scenario. A pause must not buffer a
  // burst of orders that would fire all at once on resume.
  const canCommand = computed(() => !isEditing.value &&
    (gameStatus.value === 'ready' || gameStatus.value === 'running'));
  const ordersBlocked = () => !canCommand.value;
  const AI_RECRUIT_INTERVAL = 6;
  let scenarioAttackTimer = 0;
  let aiRecruitTimer = 0;
  const factionParticipantCount = computed(() => factions.value.length);
  const factionUnitCounts = computed<Record<FactionId, number>>(
  () => store.getters['game/factionUnitCounts'],
);
  const selectedEntities = computed<Entity[]>(() =>
    store.getters['game/selectedEntities']);
  const selectedUnits = computed(() =>
    selectedEntities.value.filter(
      (entity): entity is Unit => entity.kind === 'unit'));
  const effects = computed(() => gameState.value.effects);
  const combatVisuals = computed(() => gameState.value.combatVisuals);
  const selectedBuilding = computed(() =>
    selectedEntities.value.find(
      (entity): entity is Building => entity.kind === 'building'));
  const isOwnBuilding = (building: Building): boolean =>
    building.factionId !== undefined && building.factionId === playerFactionId.value;
  const canControlSelectedBuilding = computed(() => Boolean(
    selectedBuilding.value &&
    selectedBuilding.value.hp > 0 &&
    isOwnBuilding(selectedBuilding.value),
  ));
  const canSpawnCombatFromSelected = computed(() => Boolean(
    selectedBuilding.value &&
    canControlSelectedBuilding.value &&
    canSpawnCombatFromBuilding(selectedBuilding.value),
  ));
  const canSpawnWorkerFromSelected = computed(() => Boolean(
    selectedBuilding.value &&
    canControlSelectedBuilding.value &&
    canSpawnWorkerFromBuilding(selectedBuilding.value),
  ));
  const selectedAllowedWeapons = computed(() => (
    selectedBuilding.value && canControlSelectedBuilding.value
      ? allowedWeaponsForBuilding(selectedBuilding.value)
      : []
  ));
  const selectedProducerCount = computed(() => selectedBuilding.value
    ? producerCount(entities.value, selectedBuilding.value.id)
    : 0);
  const selectedBoat = computed(() =>
    selectedUnits.value.find(unit => unit.movementType === 'water'));
  const passengerCount = computed(() => selectedBoat.value
    ? passengersOf(entities.value, selectedBoat.value.id).length
    : 0);
  const disembarkSelected = () => {
    if (ordersBlocked()) return;
    if (selectedBoat.value) {
      enqueue({ type: 'DISEMBARK_REQUESTED', boatId: selectedBoat.value.id });
    }
  };

  const unitStatus = (unit: Unit): string => {
    const effect = effects.value[unit.id];
    if (unit.transportId) return 'На борту';
    if (unit.boardingTargetId) return 'Идёт к лодке';
    if ((effect?.healing ?? 0) > 0) return 'Лечится';
    if (effect?.engaged) return 'В бою';
    if (unit.pose?.moving) return 'Перемещается';
    if (isWorker(unit)) {
      const labels = {
        idle: 'Ожидает приказ',
        movingToResource: 'Идёт к ресурсу',
        gathering: 'Добывает',
        movingToWarehouse: 'Несёт ресурс на склад',
        unloading: 'Разгружает',
      };
      return labels[unit.worker.state];
    }
    if (unit.stance === 'hold') return 'Держит позицию';
    return 'Ожидает приказ';
  };

  const spawnWeapon = ref<WeaponType>('spear');
  const looseFormation = ref(false);
  const holdSelected = () => {
    if (ordersBlocked()) return;
    selectedUnits.value
      .forEach(entity => enqueue({ type: 'HOLD_REQUESTED', entityId: entity.id }));
  };

  const attackMoveMode = ref(false);
  const spawnMessage = ref('');
  const healMessage = ref('');
  const isAttacking = (id: string) => entities.value.some(entity => entity.id === id &&
    (entity.activeCommand?.type === 'ATTACK' ||
      effects.value[id]?.engaged)) || (effects.value[id]?.strike ?? 0) > 0;
  const healSelected = () => {
    if (ordersBlocked()) {
      healMessage.value = 'Пауза: лечение недоступно.';
      return;
    }
    selectedUnits.value
      .forEach(entity => enqueue({ type: 'HEAL_REQUESTED', entityId: entity.id }));
    healMessage.value =
      'Лечение: 2 с без врагов в радиусе 3 клеток; перерыв 12 с.';
  };

  const cameraX = ref(0);
  const cameraY = ref(0);
  const zoom = ref(1);
  const MIN_ZOOM = 0.35;
  const MAX_ZOOM = 2.5;
  const viewportW = ref(0);
  const viewportH = ref(0);
  const mapTiles = computed(() => gameState.value.mapTiles);
  const destroyEntity = (id: string): boolean => {
    const exists = entities.value.some((entity) => entity.id === id);
    if (!exists) {
      return false;
    }
    enqueue({
      type: 'ENTITY_REMOVED',
      entityId: id,
    });
    return true;
  };

  const applyDamage = (id: string, amount: number): boolean => {
    const exists = entities.value.some((entity) => entity.id === id);
    if (!exists || !Number.isFinite(amount) || amount < 0) {
      return false;
    }
    enqueue({
      type: 'DAMAGE_REQUESTED',
      entityId: id,
      amount,
    });
    return true;
  };

  const selfDestruct = (id: string): boolean => {
    if (ordersBlocked()) return false;
    const unit = entities.value.find((entity) => entity.id === id);
    if (!unit || unit.kind !== 'unit' || !unit.isSelected) return false;
    return destroyEntity(id);
  };
  interface Marker {
    id: number;
    x: number;
    y: number;
    born: number;
  }
  const markers = ref<Marker[]>([]);
  let markerSeq = 0;
  const keys: Record<string, boolean> = {};
  let isPanning = false;
  let panLastX = 0;
  let panLastY = 0;
  let rafId: number | null = null;
  let lastTime = 0;
  let initialized = false;
  const enqueue = (event: GameEventPayload) => store.dispatch('game/enqueueEvent', event);
  const processFrame = (deltaSeconds: number) => store.dispatch('game/processFrame', {
    deltaSeconds,
    autoCombat: gameStatus.value === 'running',
  });
  const screenToIso = (sx: number, sy: number): Vec2 => ({
    x: cameraX.value + (sx - viewportW.value / 2) / zoom.value,
    y: cameraY.value + (sy - viewportH.value / 2) / zoom.value,
  });
  const isoToScreen = (ix: number, iy: number): Vec2 => ({
    x: (ix - cameraX.value) * zoom.value + viewportW.value / 2,
    y: (iy - cameraY.value) * zoom.value + viewportH.value / 2,
  });
  const worldToScreen = (wx: number, wy: number): Vec2 => {
    const iso = worldToIso(wx, wy);
    return isoToScreen(iso.x, iso.y);
  };

  const screenToWorld = (sx: number, sy: number): Vec2 => {
    const iso = screenToIso(sx, sy);
    return isoToWorld(iso.x, iso.y);
  };

  const panByScreen = (dx: number, dy: number) => {
    cameraX.value -= dx / zoom.value;
    cameraY.value -= dy / zoom.value;
  };

  const zoomAt = (sx: number, sy: number, factor: number) => {
    const oldZoom = zoom.value;
    const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, oldZoom * factor));
    if (nextZoom === oldZoom) return;
    const pointBeforeZoom = screenToIso(sx, sy);
    zoom.value = nextZoom;
    cameraX.value = pointBeforeZoom.x - (sx - viewportW.value / 2) / nextZoom;
    cameraY.value = pointBeforeZoom.y - (sy - viewportH.value / 2) / nextZoom;
  };

  const resetCamera = () => {
    const bounds = gameState.value.map.bounds;
    const center = worldToIso(
      (bounds.minX + bounds.maxX) / 2,
      (bounds.minY + bounds.maxY) / 2,
    );
    cameraX.value = center.x;
    cameraY.value = center.y;
    zoom.value = 1;
  };

  const updateCameraFromKeys = (deltaSeconds: number) => {
    const speed = (600 * deltaSeconds) / zoom.value;
    if (keys.w || keys.arrowup)
      cameraY.value -= speed;
    if (keys.s || keys.arrowdown)
      cameraY.value += speed;
    if (keys.a || keys.arrowleft)
      cameraX.value -= speed;
    if (keys.d || keys.arrowright)
      cameraX.value += speed;
  };

  const hitTest = (entity: Entity, sx: number, sy: number): boolean => {
    const footprintOffset = entity.kind === 'building' ? (entity.sizeTiles - 1) / 2 : 0;
    const position = worldToScreen(entity.x + footprintOffset, entity.y + footprintOffset);
    if (entity.kind === 'unit') {
      const bodyCenterY = position.y - 23 * zoom.value;
      return Math.hypot(sx - position.x, sy - bodyCenterY) <=
        Math.max(18, entity.radius) * zoom.value;
    }
    const halfWidth = 34 * entity.sizeTiles * zoom.value;
    const top = position.y - (60 + (entity.sizeTiles - 1) * 20) * zoom.value;
    const bottom = position.y + 16 * entity.sizeTiles * zoom.value;
    return Math.abs(sx - position.x) <= halfWidth && sy >= top && sy <= bottom;
  };

  const getEntityAt = (sx: number, sy: number): Entity | null => {
    const frontToBack = [...visibleEntities.value].sort((a, b) => {
      const depth = (e: Entity) => e.x + e.y + (e.kind === 'building'
        ? e.sizeTiles - 1 : 0);
      return depth(b) - depth(a);
    });
    for (const entity of frontToBack) {
      if (hitTest(entity, sx, sy)) return entity;
    }
    return null;
  };

  const getResourceAt = (sx: number, sy: number): ResourceSource | null => {
    const target = screenToWorld(sx, sy);
    return resourceSources.value.find(source =>
      source.amount > 0 && tileVisibility(source.x, source.y) === TileVisibility.Visible &&
      Math.hypot(source.x - target.x, source.y - target.y) <= 0.65) ?? null;
  };

  const selectionIds = (additive: boolean) =>
    new Set(additive ? selectedEntities.value.map(entity => entity.id) : []);
  const selectAt = (sx: number, sy: number, additive = false): void => {
    const hit = getEntityAt(sx, sy);
    const selectedIds = selectionIds(additive);
    if (hit) {
      if (additive && selectedIds.has(hit.id)) {
        selectedIds.delete(hit.id);
      } else {
        selectedIds.add(hit.id);
      }
    }
    store.commit('game/SET_SELECTION', [...selectedIds]);
  };

  const selectInBox = (sx1: number, sy1: number, sx2: number,
    sy2: number, additive = false): void => {
    const selectedIds = selectionIds(additive);
    const minX = Math.min(sx1, sx2);
    const maxX = Math.max(sx1, sx2);
    const minY = Math.min(sy1, sy2);
    const maxY = Math.max(sy1, sy2);
    for (const entity of visibleEntities.value) {
      if (entity.kind !== 'unit' || entity.transportId) {
        continue;
      }
      const position = worldToScreen(entity.x, entity.y);
      const bodyCenterY = position.y - 23 * zoom.value;
      const insideBox = position.x >= minX &&
        position.x <= maxX &&
        bodyCenterY >= minY &&
        bodyCenterY <= maxY;
      if (insideBox) {
        selectedIds.add(entity.id);
      }
    }
    store.commit('game/SET_SELECTION', [...selectedIds]);
  };

  const isTileOccupied = (tileX: number, tileY: number): boolean =>
    entities.value.some((entity) => {
    if (entity.kind === 'building') return buildingOccupiesTile(entity, tileX, tileY);
    return Math.round(entity.x) === tileX && Math.round(entity.y) === tileY;
  });
  const canPlaceBuilding = (type: BuildingType, x: number, y: number): boolean => {
    const anchorX = Math.round(x);
    const anchorY = Math.round(y);
    for (let dx = 0; dx < type.sizeTiles; dx++) {
      for (let dy = 0; dy < type.sizeTiles; dy++) {
        const tileX = anchorX + dx;
        const tileY = anchorY + dy;
        if (!isInsideMap(tileX, tileY) || getTerrainAt(tileX, tileY) !== 'land' ||
          isTileOccupied(tileX, tileY))
          return false;
      }
    }
    const candidate = { x: anchorX, y: anchorY, sizeTiles: type.sizeTiles };
    return !entities.value.some((entity) => entity.kind === 'unit' &&
      distanceFromBuildingFootprint(entity.x, entity.y, candidate) < 0.8);
  };

  const placeBuilding = (type: BuildingType, x: number, y: number): Building | null => {
    const anchorX = Math.round(x);
    const anchorY = Math.round(y);
    if (ordersBlocked()) return null;
    if (!canPlaceBuilding(type, anchorX, anchorY)) {
      spawnMessage.value = 'Нельзя построить здание в этом месте.';
      return null;
    }
    const missing = missingCost(
      nationResourceStocks.value[playerFactionId.value],
      BUILDING_COSTS[type.id] ?? {},
    );
    if (missing) {
      spawnMessage.value = `Недостаточно ресурсов: ${missing}`;
      return null;
    }
    spawnMessage.value = '';
    const building = createBuilding(anchorX, anchorY, type);
    // A building the player raised belongs to the player: without a faction it
    // would count as its own group and the scenario could never be decided.
    const owner = factions.value.find(
      (faction) => faction.id === playerFactionId.value,
    );
    enqueue({
      type: 'ENTITY_ADDED',
      purchase: true,
      entity: owner ? assignFaction(building, owner) : building,
    });
    return building;
  };

  const GROUP_UNIT_SPACING = 0.8;
  const isTileBlockedForUnit = (unit: Unit, x: number, y: number): boolean => !isInsideMap(x, y) ||
    !canTraverseTerrain(x, y, unit.movementType) ||
    entities.value.some((entity) =>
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
    // Spiral candidates cover the map while keeping nearby destinations first.
    for (let step = 1; step <= 600; step++) {
      const angle = step * 2.39996;
      const radius = 0.8 * Math.sqrt(step);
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
  const findGroupDestinations = (target: Vec2, units: Unit[]): (Vec2 | null)[] => {
    const selectedUnitIds = new Set(units.map((unit) => unit.id));
    const reservedDestinations: Vec2[] = [];
    const candidates = createGroupDestinationCandidates(target);
    return units.map((unit) => {
      for (const candidate of candidates) {
        const spacing = looseFormation.value ? 1.5 : GROUP_UNIT_SPACING;
        const tileX = Math.round(candidate.x);
        const tileY = Math.round(candidate.y);
        if (isTileBlockedForUnit(unit, tileX, tileY)) continue;
        const overlapsAnotherUnit = entities.value.some((entity) => entity.kind === 'unit' &&
          !selectedUnitIds.has(entity.id) &&
          distanceBetween(entity, candidate) < spacing);
        if (overlapsAnotherUnit) continue;
        const overlapsReservedDestination = reservedDestinations.some((destination) =>
          distanceBetween(destination, candidate) < spacing);
        if (overlapsReservedDestination) continue;
        // A free tile is not enough: each unit must be able to reach its own
        // destination.
        const path = findPath(unit.x, unit.y, candidate.x, candidate.y,
          (x, y) => isTileBlockedForUnit(unit, x, y));
        if (path.length === 0) continue;
        reservedDestinations.push(candidate);
        return candidate;
      }
      return null;
    });
  };

  const commandMoveTo = (sx: number, sy: number, queued = false, withAttack = false) => {
    if (ordersBlocked()) return;
    const aggressive = withAttack || attackMoveMode.value;
    attackMoveMode.value = false;
    const hit = getEntityAt(sx, sy);
    const resource = getResourceAt(sx, sy);
    if (!hit && resource && !aggressive) {
      const workers = selectedUnits.value.filter(unit =>
        isWorker(unit) && !unit.transportId && unit.health > 0);
      if (workers.length) {
        workers.forEach(unit => enqueue({
          type: 'GATHER_REQUESTED',
          entityId: unit.id,
          resourceId: resource.id,
        }));
        return;
      }
    }
    const currentDiplomacy = diplomacy();
    if (hit?.kind === 'unit' && hit.movementType === 'water') {
      const boarding = entities.value.filter((e): e is Unit => e.kind === 'unit' &&
        e.isSelected && !e.transportId && e.movementType === 'land' &&
        isFriendly(e, hit, currentDiplomacy));
      if (boarding.length) {
        boarding.forEach(e => enqueue({ type: 'BOARD_REQUESTED', entityId: e.id,
          boatId: hit.id }));
        return;
      }
    }
    if (hit && !aggressive) {
      const attackers = entities.value.filter(
        (entity): entity is Unit =>
          entity.kind === 'unit' &&
          entity.isSelected &&
          !entity.transportId &&
          !isWorker(entity) &&
          entity.hp > 0 &&
          isEnemy(entity, hit, currentDiplomacy),
      );
      if (attackers.length > 0) {
        attackers.forEach((unit) =>
          enqueue({
            type: 'ATTACK_REQUESTED',
            entityId: unit.id,
            targetId: hit.id,
            queued,
          }));
        return;
      }
    }
    const target = screenToWorld(sx, sy);
    const movingUnits = selectedUnits.value.filter(unit => !unit.transportId);
    const selectedBuildings = entities.value.filter((entity): entity is Building =>
      entity.kind === 'building' &&
      entity.isSelected);
    const unitDestinations = findGroupDestinations(target, movingUnits);
    movingUnits.forEach((unit, index) => {
      const destination = unitDestinations[index];
      if (!destination) return;
      enqueue({
        type: 'MOVE_REQUESTED',
        entityId: unit.id,
        target: destination,
        queued,
        attackMove: aggressive && !isWorker(unit),
      });
    });
    selectedBuildings.forEach((building) => {
      enqueue({
        type: 'MOVE_REQUESTED',
        entityId: building.id,
        target,
      });
    });
    markers.value.push({ id: ++markerSeq, x: target.x, y: target.y, born: performance.now() });
  };

  const cleanupMarkers = () => {
    const now = performance.now();
    markers.value = markers.value.filter((marker) => now - marker.born < 900);
  };

  const isPlayerEntity = (entity: Entity): boolean =>
    entity.factionId !== undefined
      ? entity.factionId === playerFactionId.value
      : entity.groupId === PLAYER_GROUP;

  /** Cheapest fighter a standing building can both train and pay for. */
  const affordableWeapon = (
    building: Building,
    stock: ResourceStock | undefined,
  ): WeaponType | undefined => {
    const weapons = allowedWeaponsForBuilding(building);
    const preferred = defaultWeapon(
      building.color,
      building.spawnType === 'water',
    );
    const ordered = weapons.includes(preferred)
      ? [preferred, ...weapons.filter(item => item !== preferred)]
      : [...weapons];
    return ordered.find(item => !missingCost(stock, UNIT_COSTS[item]));
  };

  /** Whether a standing building can still put a fighter on the field. */
  const buildingCanFieldFighter = (building: Building): boolean =>
    canSpawnCombatFromBuilding(building) &&
    affordableWeapon(building, building.factionId === undefined
      ? undefined
      : nationResourceStocks.value[building.factionId]) !== undefined;

  // Living fighters AND standing buildings keep a faction in the game.
  // Multiple independent factions use pairwise diplomacy to decide whether
  // any rivals of the player still remain on the map.
  const evaluateOutcome = () => {
    const active = entities.value.filter(
      (entity) => entity.hp > 0,
    );

    const currentDiplomacy = diplomacy();
    const playerEntities = active.filter(isPlayerEntity);
    const playerEntity = playerEntities[0];

    if (!playerEntity) {
      gameStatus.value = 'lost';
      gameMessage.value = active.length === 0
        ? 'Поражение. Ваши бойцы и постройки уничтожены, ничего вашего не осталось.'
        : 'Поражение. Ваши бойцы и постройки уничтожены.';
      return;
    }

    const hasLivingRivals = active.some(
      (entity) => isEnemy(
        playerEntity,
        entity,
        currentDiplomacy,
      ),
    );

    if (!hasLivingRivals) {
      gameStatus.value = 'won';
      gameMessage.value =
        'Победа! На поле не осталось действующих противников.';

      return;
    }

    // Workers and affordable recruitment keep the war alive.
    const warCanGoOn = (entity: Entity): boolean =>
      entity.kind === 'unit' ||
      (
        entity.kind === 'building' &&
        buildingCanFieldFighter(entity)
      );

    if (!active.some(warCanGoOn)) {
      gameStatus.value = 'draw';
      gameMessage.value =
        'Ничья. Бойцов и рабочих не осталось, а выставить новых нечем: воевать некому.';
    }
  };

  const selectTargets = createTargetSelector(() => playerFactionId.value);

  const assignAiScenarioTargets = () => {
    const orders = selectTargets(entities.value, diplomacy(), scenarioTime.value);

    for (const order of orders) {
      enqueue({ type: 'ATTACK_REQUESTED', ...order });
    }
  };

  const recruitAiUnits = () => {
    if (isEditing.value || gameStatus.value !== 'running') return;
    const occupied = plannedEntities();
    for (const faction of factions.value) {
      if (faction.id === playerFactionId.value) continue;
      const stock = nationResourceStocks.value[faction.id];
      if (!stock) continue;
      const buildings = entities.value.filter(
        (entity): entity is Building =>
          entity.kind === 'building' &&
          entity.factionId === faction.id &&
          entity.hp > 0 &&
          canSpawnCombatFromBuilding(entity) &&
          producerCount(entities.value, entity.id) < PRODUCER_LIMIT,
      );
      for (const building of buildings) {
        const weapon = affordableWeapon(building, stock);
        if (!weapon) continue;
        const terrain = building.spawnType ?? 'land';
        if (!findSpawnPosition(occupied, building, terrain)) continue;
        enqueue({
          type: 'SPAWN_REQUESTED',
          buildingId: building.id,
          weapon,
          factionId: faction.id,
        });
        break;
      }
    }
  };

  const loop = (time: number) => {
    if (!lastTime)
      lastTime = time;
    const deltaSeconds = Math.min((time - lastTime) / 1000, 0.1);
    lastTime = time;
    updateCameraFromKeys(deltaSeconds);
    if (canCommand.value) {
      processFrame(deltaSeconds);
      cleanupMarkers();
    }
    if (!isEditing.value && gameStatus.value === 'running') {
      scenarioTime.value += deltaSeconds;
      scenarioAttackTimer += deltaSeconds;
      if (scenarioAttackTimer >= 0.8) {
        scenarioAttackTimer = 0;
        assignAiScenarioTargets();
      }
      aiRecruitTimer += deltaSeconds;
      if (aiRecruitTimer >= AI_RECRUIT_INTERVAL) {
        aiRecruitTimer = 0;
        recruitAiUnits();
      }
      evaluateOutcome();
    }
    rafId = requestAnimationFrame(loop);
  };

  const togglePause = () => {
    if (isEditing.value) return;
    if (gameStatus.value === 'running') {
      gameStatus.value = 'paused';
      gameMessage.value = 'Игра приостановлена: приказы не принимаются. Пробел — продолжить.';
    } else if (gameStatus.value === 'paused') {
      gameStatus.value = 'running';
      // Hint text shown while orders were blocked must not outlive the pause.
      spawnMessage.value = '';
      healMessage.value = '';
      gameMessage.value = 'Игра продолжается.';
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const tag = (event.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (event.code === 'Space') {
      event.preventDefault();
      togglePause();
      return;
    }
    keys[event.key.toLowerCase()] = true;
  };

  const onKeyUp = (event: KeyboardEvent) => {
    keys[event.key.toLowerCase()] =
      false;
  };

  const onBlur = () => {
    for (const key in keys)
      keys[key] = false;
    isPanning = false;
  };

  const resetSceneControls = () => {
    scenarioTime.value = 0;
    scenarioAttackTimer = 0;
    aiRecruitTimer = 0;
    factionPlacementMessage.value = '';
    spawnMessage.value = '';
    healMessage.value = '';
    attackMoveMode.value = false;
    markers.value = [];
    resetCamera();
  };

  const resetEditorState = () => {
    isCustomScene.value = true;
    isEditing.value = true;
    gameStatus.value = 'ready';

    editorSelection.value = null;
    editorFaction.value = playerFactionId.value;
    editorTool.value = 'terrain';
    terrainBrush.value = 'land';
  };

  const openEditor = () => {
    resetEditorState();
    editorMessage.value = '';
    store.commit('game/SET_SELECTION', []);
    resetSceneControls();
    gameMessage.value = 'Редактирование текущей карты.';
  };

  const createCustomScene = (sections: number): boolean => {
    if (!isValidSectionCount(sections)) return false;
    editorSelection.value = null;
    editorFaction.value = 1;
    const map = createMap(sections);
    store.commit('game/CREATE_CUSTOM_SCENE', map);
    store.commit('game/CONFIGURE_RANDOM', random);
    sceneInitialized = true;
    isCustomScene.value = true;
    isEditing.value = true;
    gameStatus.value = 'ready';
    resetSceneControls();
    gameMessage.value = 'Редактирование пользовательской карты.';
    return true;
  };

  const saveScenario = (): boolean => {
    if (!isEditing.value || !isCustomScene.value) return false;
    try {
      const text = serializeScenario(gameState.value);
      const blob = new Blob([text], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'scenario.json';
      try {
        document.body.appendChild(link);
        link.click();
      } finally {
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      editorMessage.value = 'Файл сценария подготовлен к скачиванию.';
      return true;
    } catch (error) {
      editorMessage.value = error instanceof Error ? error.message : 'Ошибка сохранения.';
      return false;
    }
  };

  const saveGame = (): boolean => {
    if (isEditing.value || !['running', 'paused'].includes(gameStatus.value)) return false;
    try {
      if (gameState.value.events.length) {
        store.commit('game/PROCESS_FRAME', { deltaSeconds: 0, autoCombat: false });
      }
      const text = serializeGame(gameState.value, saveCombatState(gameState.value), {
        scenarioTime: scenarioTime.value,
        scenarioAttackTimer,
        aiRecruitTimer,
      });
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'game.json';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      gameMessage.value = 'Игра сохранена.';
      return true;
    } catch (error) {
      gameMessage.value = error instanceof Error ? error.message : 'Ошибка сохранения игры.';
      return false;
    }
  };

  const loadGame = async (file: File): Promise<boolean> => {
    try {
      const saved = parseGame(await file.text());
      store.commit('game/LOAD_SCENARIO', saved.scenario);
      store.commit('game/CONFIGURE_RANDOM', random);
      store.commit('game/LOAD_GAME_DATA', saved);
      sceneInitialized = true;
      isEditing.value = false;
      isCustomScene.value = false;
      resetSceneControls();
      scenarioTime.value = saved.scenarioTime;
      scenarioAttackTimer = saved.scenarioAttackTimer;
      aiRecruitTimer = saved.aiRecruitTimer;
      gameStatus.value = 'paused';
      gameMessage.value = 'Игра загружена. Нажмите пробел, чтобы продолжить.';
      return true;
    } catch (error) {
      gameMessage.value = error instanceof Error ? error.message : 'Ошибка загрузки игры.';
      return false;
    }
  };

  const loadScenario = async (file: File): Promise<boolean> => {
    if (!isEditing.value) return false;
    try {
      const scenario = parseScenario(await file.text());
      if (!isEditing.value) return false;
      store.commit('game/LOAD_SCENARIO', scenario);
      store.commit('game/CONFIGURE_RANDOM', random);
      sceneInitialized = true;
      resetEditorState();
      resourceSequence = 0;
      store.commit('game/SET_SELECTION', []);
      resetSceneControls();
      gameMessage.value = 'Редактирование загруженного сценария.';
      editorMessage.value = 'Сценарий загружен.';
      return true;
    } catch (error) {
      editorMessage.value = error instanceof Error ? error.message : 'Ошибка загрузки.';
      return false;
    }
  };

  const loadStandardScene = () => {
    store.commit('game/CREATE_CUSTOM_SCENE', createDefaultMap());
    store.commit('game/CONFIGURE_RANDOM', random);
    for (const entity of createStartingEntities()) {
      enqueue({ type: 'ENTITY_ADDED', entity });
    }
    for (const resource of createStartingResources()) {
      if (getTerrainAt(resource.x, resource.y) === 'land') {
        enqueue({ type: 'RESOURCE_ADDED', resource });
      }
    }
    sceneInitialized = true;
    isCustomScene.value = false;
    isEditing.value = false;
    gameStatus.value = 'ready';
    resetSceneControls();
    gameMessage.value = 'Нажмите «Запустить сценарий», чтобы начать игру.';
  };

  const init = () => {
    if (initialized) return;
    initialized = true;
    if (!sceneInitialized) loadStandardScene();
    setActiveMap(gameState.value.map);

    lastTime = 0;
    rafId = requestAnimationFrame(loop);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
  };

  const destroy = () => {
    if (rafId !== null)
      cancelAnimationFrame(rafId);
    rafId = null;
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    initialized = false;
  };

  const marketExchangeError = (exchange: MarketExchange): string => validateMarketExchange(
    exchange,
    entities.value,
    nationResourceStocks.value,
    playerFactionId.value,
    canCommand.value,
    gameState.value.completedMarketExchanges,
  );

  const exchangeAtMarket = (exchange: MarketExchange): string => {
    const request = { ...exchange, id: `event-market-${gameState.value.nextEventId}` };
    const error = marketExchangeError(request);
    if (error) return error;
    enqueue({
      type: 'MARKET_EXCHANGE_REQUESTED',
      exchange: request,
      factionId: playerFactionId.value,
    });
    return '';
  };

  const spawnCharacter = (role: 'combat' | 'worker'): boolean => {
    if (ordersBlocked()) {
      spawnMessage.value = 'Пауза: набор недоступен.';
      return false;
    }
    const building = selectedBuilding.value;
    const worker = role === 'worker';
    if (!building || building.hp <= 0) {
      spawnMessage.value = worker
        ? 'Выберите здание для создания рабочего.'
        : 'Выберите здание для создания персонажа.';
      return false;
    }
    if (!isOwnBuilding(building)) {
      spawnMessage.value = worker
        ? 'Нельзя создавать рабочих в чужом здании.'
        : 'Нельзя создавать персонажей в чужом здании.';
      return false;
    }
    const weapon = building.spawnType === 'water' ? 'harpoon' : spawnWeapon.value;
    if (!canBuildingSpawn(building, role, worker ? undefined : weapon)) {
      if (worker) {
        spawnMessage.value = building.spawnType === 'water'
          ? 'Причал спускает только лодки.'
          : 'Выбранное здание не может нанимать рабочих.';
      } else {
        spawnMessage.value = building.typeId === 'warehouse'
          ? 'Склад может нанимать только рабочих.'
          : 'Выбранное здание не может создать этого персонажа.';
      }
      return false;
    }
    if (selectedProducerCount.value >= PRODUCER_LIMIT) {
      spawnMessage.value = 'Лимит: 20 живых юнитов.';
      return false;
    }
    const terrain = worker ? 'land' : building.spawnType ?? 'land';
    if (!findSpawnPosition(plannedEntities(), building, terrain)) {
      spawnMessage.value = 'Рядом со зданием нет свободного места.';
      return false;
    }
    if (building.factionId === undefined) {
      spawnMessage.value = 'Не найдены запасы нации.';
      return false;
    }
    const missing = missingCost(
      nationResourceStocks.value[building.factionId],
      worker ? UNIT_COSTS.worker : UNIT_COSTS[weapon],
    );
    if (missing) {
      spawnMessage.value = `Недостаточно ресурсов: ${missing}`;
      return false;
    }
    spawnMessage.value = '';
    enqueue(worker
      ? { type: 'SPAWN_REQUESTED', buildingId: building.id, role: 'worker' }
      : { type: 'SPAWN_REQUESTED', buildingId: building.id, weapon });
    return true;
  };

  const spawnUnit = (): boolean => {
    return spawnCharacter('combat');
  };

  const spawnWorker = (): boolean => {
    return spawnCharacter('worker');
  };

  const plannedEntities = (): Entity[] =>
  store.getters['game/plannedEntities'];

  const addFaction = () => {
    if (isEditing.value || gameStatus.value !== 'ready') return;
    const faction = createAdditionalFaction(gameState.value.nextFactionId);
    const base = findFactionBase(faction, plannedEntities());
    if (!base) {
      factionPlacementMessage.value = 'На карте нет места для двух домов и двух бойцов.';
      return;
    }
    store.commit('game/ADD_FACTION', { faction, base });
    factionPlacementMessage.value = '';
    return faction.id;
  };

  const updateFaction = (id: FactionId, changes: FactionChanges) => {
  if (changes.isEnemy !== undefined && !canConfigureRelations.value) {
    if (changes.name === undefined) return;
    changes = { name: changes.name };
  }
  store.commit('game/UPDATE_FACTION', { id, changes });
};

  const canUseDiplomacy = computed(() =>
    !isEditing.value && gameStatus.value === 'running',
  );

  const diplomacyMessage = computed(() =>
    gameState.value.diplomacyMessage,
  );

  const changeDiplomacy = (
    recipientId: FactionId,
    relation: FactionRelation,
  ): boolean => {
    if (!canUseDiplomacy.value) return false;

    const proposerId = playerFactionId.value;
    const requiredRelation = relation === 'allied' ? 'rival' : 'allied';

    if (proposerId === recipientId ||
      getRelation(proposerId, recipientId) !== requiredRelation) {
      return false;
    }

    enqueue({
      type: relation === 'allied' ? 'ALLIANCE_REQUESTED' : 'RIVALRY_DECLARED',
      proposerId,
      recipientId,
    });

    return true;
  };

  const proposeAlliance = (id: FactionId) => changeDiplomacy(id, 'allied');
  const declareRivalry = (id: FactionId) => changeDiplomacy(id, 'rival');

  const removeFaction = (id: FactionId) => {
    if (isEditing.value || gameStatus.value !== 'ready') return;
    if (id === playerFactionId.value) return;
    if (!factions.value.some((faction) => faction.id === id)) return;
    const hasEntities = entities.value.some((entity) => entity.factionId === id);
    store.commit('game/REMOVE_FACTION', id);
    // Flush removals immediately in the editor and defer them while frozen.
    if (hasEntities && canCommand.value) void processFrame(0);
  };

  const spawnFactionUnit = (factionId: FactionId): boolean => {
    if (isEditing.value || gameStatus.value !== 'ready') {
      factionPlacementMessage.value =
        'Во время игры персонажей можно создавать только из выбранного здания.';
      return false;
    }
    const faction = factions.value.find(item => item.id === factionId);
    if (!faction) return false;
    const occupied = plannedEntities();
    const base = occupied.find(
      (entity) => entity.kind === 'building' && entity.factionId === factionId,
    );
    const origin = base
      ? { x: base.x + 1, y: base.y + 1 }
      : isoToWorld(cameraX.value, cameraY.value);
    const unit = findFactionUnit(faction, origin, occupied);
    if (!unit) {
      factionPlacementMessage.value = 'Рядом нет свободного места для бойца.';
      return false;
    }
    const missing = missingCost(
      nationResourceStocks.value[factionId],
      UNIT_COSTS[unit.weapon ?? 'spear'],
    );
    if (missing) {
      factionPlacementMessage.value = `Недостаточно ресурсов: ${missing}`;
      return false;
    }
    enqueue({
      type: 'ENTITY_ADDED',
      entity: unit,
      placement: 'factionUnit',
      purchase: true,
    });
    factionPlacementMessage.value = '';
    return true;
  };

  const startScenario = () => {
    if (isCustomScene.value) {
      if (!isEditing.value) return;
      if (!entities.value.some(isPlayerEntity)) {
        gameMessage.value = 'Добавьте объекты игрока перед запуском.';
        return;
      }
      isEditing.value = false;
    }
    // Preserve the editor scene when starting/restarting a scenario.
    // If a faction has no surviving units, restore its starting squad near its
    // base.
    // The loop freezes the queue once the outcome is known, so orders clicked on
    // the victory screen would otherwise hit the fresh scenario all at once.
    if (finishedStatuses.includes(gameStatus.value)) {
      store.commit('game/RESET_STATISTICS');
      store.dispatch('game/discardEvents');
      factions.value.forEach(faction => {
        const occupied = plannedEntities();
        const hasLivingUnit = occupied.some(entity =>
          entity.kind === 'unit' &&
          entity.factionId === faction.id);
        if (hasLivingUnit) return;
        const base = occupied.find((entity): entity is Building =>
          entity.kind === 'building' && entity.factionId === faction.id);
        const origin = base
          ? { x: base.x + 1, y: base.y + 1 }
          : { x: faction.id % 2 ? -5 : 5, y: 0 };
        for (let index = 0; index < 2; index++) {
          const unit = findFactionUnit(
            faction,
            { x: origin.x + index, y: origin.y + 1 },
            occupied,
          );
          if (!unit) continue;
          occupied.push(unit);
          enqueue({ type: 'ENTITY_ADDED', entity: unit });
        }
      });
    }
    scenarioTime.value = 0;
    scenarioAttackTimer = 0;
    aiRecruitTimer = 0;
    factionPlacementMessage.value = '';
    gameStatus.value = 'running';
    gameMessage.value = 'Уничтожьте отряды и постройки противника. Пробел — пауза.';
  };

  const cameraWorld = computed(() => {
    const world = isoToWorld(cameraX.value, cameraY.value);
    return { x: Math.round(world.x * 10) / 10, y: Math.round(world.y * 10) / 10 };
  });
  const zoomDisplay = computed(() => Math.round(zoom.value * 100) / 100);
  const entityCount = computed(() => entities.value.length);
  const beginPan = (x: number, y: number) => {
    isPanning = true;
    panLastX = x;
    panLastY = y;
  };

  const movePan = (x: number, y: number) => {
    if (!isPanning) return;
    panByScreen(x - panLastX, y - panLastY);
    panLastX = x;
    panLastY = y;
  };

  const endPan = () => { isPanning = false; };
  return {
    cameraX, cameraY, zoom,
    canCommand, isEditing, isCustomScene,
    openEditor, createCustomScene, loadStandardScene, terrainBrush, paintTerrain,
    saveScenario, loadScenario, saveGame, loadGame,
    editorTool, editorFaction, editorUnit, editorBuilding, editorResource,
    editorAmount, editorMessage, editorSelection, editorStock,
    editorAddFaction, editorUpdateFaction, editorSelectedFaction,
    editorSelectedEntity, editorSelectedResource,
    editorUpdateHealth, editorUpdateOwner, editorUpdateResource,
    viewportW, viewportH,
    entities, markers, mapTiles, effects, combatVisuals, selectedBuilding,
    map, playerMapMemory, fogEnabled, tileVisibility, visibleEntities,
    rememberedBuildings,
    canControlSelectedBuilding, canSpawnCombatFromSelected,
    canSpawnWorkerFromSelected, selectedAllowedWeapons,
    resourceSources, nationResourceStocks, gatheredResources, destroyedObjects, getResourceAt,
    economyMessage: computed(() => gameState.value.economyMessage),
    selectedProducerCount, PRODUCER_LIMIT,
    factions, factionRelations, playerFactionId, factionParticipantCount,
    factionUnitCounts, gameStatus, canSpawnFactionUnits, canConfigureRelations,
    getRelation, evaluateOutcome, recruitAiUnits,
    canUseDiplomacy, diplomacyMessage,
    proposeAlliance, declareRivalry,
    scenarioTime, gameMessage, factionPlacementMessage,
    isGameOver,
    addFaction, removeFaction, updateFaction, spawnFactionUnit, startScenario,
    togglePause,
    selectedBoat, passengerCount, disembarkSelected, BOAT_CAPACITY, unitStatus,
    spawnWeapon,
    looseFormation, holdSelected, attackMoveMode, healSelected, healMessage,
    spawnMessage,
    isAttacking,
    selectedEntities,
    applyDamage, destroyEntity, selfDestruct,
    cameraWorld, zoomDisplay, entityCount,
    screenToIso, isoToScreen, worldToScreen, screenToWorld,
    selectAt, selectInBox, commandMoveTo,
    zoomAt, resetCamera, spawnUnit, spawnWorker, canPlaceBuilding, placeBuilding,
    exchangeAtMarket, marketExchangeError,
    beginPan, movePan, endPan,
    init, destroy,
  };
};
