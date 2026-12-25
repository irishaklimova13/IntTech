import { computed, ref } from 'vue';
import { getTileVisibility, isEntityVisible, TileVisibility } from '../game/map/visibility';
import { useStore, type Store } from 'vuex';
import { isoToWorld, worldToIso, type Vec2 } from '../game/map/iso';
import {
  allowedWeaponsForBuilding,
  canSpawnCombatFromBuilding,
  canSpawnWorkerFromBuilding,
  PRODUCER_LIMIT,
  producerCount,
} from '../game/combat/unitActions';
import { parseScenario } from '../game/scenarios/savedScenario';
import { parseGame } from '../game/scenarios/savedGame';
import type { VictoryRule } from '../game/scenarios/victory';
import type { FactionRelation } from '../game/diplomacy/relations';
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
import {
  getTerrainAt,
  isInsideMap,
  setActiveMap,
} from '../game/map/terrain';
import { createMap, isValidSectionCount } from '../game/map/mapModel';
import type { RootState, GameEventPayload } from '../store/game';
import { MAX_FRAME_DELTA } from '../game/core/frame';
import type { MarketExchange } from '../game/resources/market';
import {
  buildingOccupiesTile,
  getBuildingType,
} from '../game/entities/buildings';
import { passengersOf, BOAT_CAPACITY } from '../game/movement/transports';
import type { WeaponType } from '../game/combat/weapons';
import { assignFaction } from '../game/nations/factions';
import type { FactionChanges, FactionId } from '../game/nations/types';
import {
  createResourceSource,
  type ResourceSource,
} from '../game/resources/resources';

export const useRtsGame = (random: () => number = Math.random, suppliedStore?: Store<RootState>) => {
  const store = suppliedStore ?? useStore<RootState>();
  const gameState = computed(() => store.state.game);
  const entities = computed(() => gameState.value.entities);
  const resourceSources = computed(() => gameState.value.resourceSources);
  const nationResourceStocks = computed(() => gameState.value.nationResourceStocks);
  const gatheredResources = computed(() => gameState.value.gatheredResources);
  const destroyedObjects = computed(() => gameState.value.destroyedObjects);

  const factions = computed(() => gameState.value.factions);
  const factionRelations = computed(() => gameState.value.factionRelations);
  const playerFactionId = computed(() => gameState.value.playerFactionId);
  const getRelation = (first: FactionId, second: FactionId): FactionRelation | undefined =>
    store.getters['game/factionRelation'](first, second);
  const gameStatus = computed(() => gameState.value.gameStatus);
  const isEditing = computed(() => gameState.value.isEditing);
  const map = computed(() => gameState.value.map);
  const playerMapMemory = computed(() => gameState.value.factionMapMemory[playerFactionId.value]);
  const fogEnabled = computed<boolean>(() => store.getters['game/fogEnabled']);
  const showFog = computed(() => gameState.value.showFog);
  const toggleFog = () => store.dispatch('game/toggleFog');
  const victoryRule = computed(() => gameState.value.victoryRule);
  const setVictoryRule = (rule: VictoryRule) => store.dispatch('game/setVictoryRule', rule);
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
  const setEditorTool = (tool: EditorTool) => {
    editorTool.value = tool;
    editorSelection.value = null;
  };
  const selectEditorTerrain = (terrain: TerrainType) => {
    editorTool.value = 'terrain';
    terrainBrush.value = terrain;
  };
  const setEditorFaction = (id: FactionId) => { editorFaction.value = id; };
  const setEditorUnit = (unit: typeof editorUnit.value) => { editorUnit.value = unit; };
  const setEditorBuilding = (building: string) => { editorBuilding.value = building; };
  const setEditorResource = (resource: ResourceType) => { editorResource.value = resource; };
  const setEditorAmount = (amount: number) => { editorAmount.value = amount; };
  let resourceSequence = 0;
  const editorStock = (type: ResourceType, amount: number) => {
    if (!isEditing.value) return;
    store.dispatch('game/editStock', { id: editorFaction.value, type, amount });
  };
  const editorAddFaction = async () => {
    if (!isEditing.value) return;
    const id = gameState.value.nextFactionId;
    await store.dispatch('game/requestAddFaction', true);
    if (gameState.value.nextFactionId !== id) editorFaction.value = id;
  };
  const editorUpdateFaction = (changes: FactionChanges) => {
    if (!isEditing.value) return;
    store.dispatch('game/updateFaction', { id: editorFaction.value, changes });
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

    store.dispatch('game/editEntity', { ...entity, health, hp: health });
  };

  const editorUpdateOwner = () => {
    const entity = editorSelectedEntity.value;
    const faction = editorSelectedFaction.value;
    if (!isEditing.value || !entity || !faction) return;

    const candidate = { ...entity, color: faction.color };
    store.dispatch('game/editEntity', assignFaction(candidate, faction));
  };
  const editorUpdateResource = (amount: number) => {
    const source = editorSelectedResource.value;
    if (!isEditing.value || !source) return;
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      editorMessage.value = 'Введите положительное целое число.';
      return;
    }
    store.dispatch('game/editResource', { ...source, amount });
  };
  const moveEditorObject = async (x: number, y: number) => {
    const entity = editorSelectedEntity.value;
    const resource = editorSelectedResource.value;

    if (entity) {
      await store.dispatch('game/editEntity', { ...entity, x, y });
    }
    if (resource) {
      await store.dispatch('game/editResource', { ...resource, x, y });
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

  const placeEditorResource = async (x: number, y: number) => {
    let id: string;
    do {
      id = `editor_resource_${++resourceSequence}`;
    } while (editorIdExists(id));
    const source = createResourceSource(
      id, editorResource.value, x, y, editorAmount.value,
    );

    await store.dispatch('game/editResource', source);

    if (!resourceSources.value.some(item => item.id === id)) {
      editorMessage.value = 'Источник не размещён.';
    }
  };

  const placeEditorEntity = async (x: number, y: number) => {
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
    await store.dispatch('game/editEntity', assignFaction(candidate, faction));

    if (!entities.value.some(item => item.id === candidate.id)) {
      editorMessage.value = 'Размещение невозможно: проверьте местность и свободное место.';
    }
  };

  const paintTerrain = async (x: number, y: number) => {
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
      if (object) await store.dispatch('game/removeEditorObject', object.id);
      editorSelection.value = null;
      return;
    }

    if (tool === 'move') {
      if (!editorSelection.value) {
        editorSelection.value = object?.id ?? null;
        editorMessage.value = 'Выберите новое место.';
      } else {
        await moveEditorObject(x, y);
      }
      return;
    }

    if (object) {
      editorMessage.value = 'Клетка занята.';
      return;
    }

    if (tool === 'terrain') {
      await store.dispatch('game/paintTerrain', { x, y, terrain: terrainBrush.value });
    } else if (tool === 'bridge' || tool === 'removeBridge') {
      if (getTerrainAt(x, y) !== 'water') {
        editorMessage.value = 'Мост можно разместить только на воде.';
        return;
      }

      const enabled = tool === 'bridge';
      await store.dispatch('game/editBridge', { x, y, enabled });
      const hasBridge = map.value.bridges.some(bridge => bridge.x === x && bridge.y === y);
      if (hasBridge !== enabled) {
        editorMessage.value = 'Не удалось изменить мост.';
      }
    } else if (tool === 'resource') {
      await placeEditorResource(x, y);
    } else {
      await placeEditorEntity(x, y);
    }
  };
  const isCustomScene = computed(() => gameState.value.isCustomScene);
  let sceneInitialized = false;
  const scenarioTime = computed(() => gameState.value.scenarioTime);
  const gameMessage = computed({
    get: () => gameState.value.gameMessage,
    set: (gameMessage: string) => store.dispatch('game/updateSession', { gameMessage }),
  });
  const factionPlacementMessage = computed(() => gameState.value.factionPlacementMessage);
  const isGameOver = computed<boolean>(() => store.getters['game/isGameOver']);
  const canSpawnFactionUnits = computed(() =>
    !isEditing.value && gameStatus.value === 'ready');
  const canConfigureRelations = computed(() =>
    gameStatus.value === 'ready');
  const canCommand = computed<boolean>(() => store.getters['game/canCommand']);
  const ordersBlocked = () => !canCommand.value;
  const factionParticipantCount = computed(() => factions.value.length);
  const factionUnitCounts = computed<Record<FactionId, number>>(
    () => store.getters['game/factionUnitCounts'],
  );
  const selectedEntities = computed<Entity[]>(() =>
    store.getters['game/selectedEntities']);
  const selectedUnits = computed<Unit[]>(() => store.getters['game/selectedUnits']);
  const effects = computed(() => gameState.value.effects);
  const combatVisuals = computed(() => gameState.value.combatVisuals);
  const selectedBuilding = computed<Building | undefined>(() => store.getters['game/selectedBuilding']);
  const playerFaction = computed(() => store.getters['game/playerFaction'] as RootState['game']['factions'][number] | undefined);
  const playerResources = computed(() => store.getters['game/playerResources'] as NonNullable<RootState['game']['nationResourceStocks'][number]>);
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
  const setSpawnWeapon = (weapon: WeaponType) => { spawnWeapon.value = weapon; };
  const toggleLooseFormation = () => { looseFormation.value = !looseFormation.value; };
  const holdSelected = () => {
    if (ordersBlocked()) return;
    selectedUnits.value
      .forEach(entity => enqueue({ type: 'HOLD_REQUESTED', entityId: entity.id }));
  };

  const deliverSelected = () => {
    if (ordersBlocked()) return;
    selectedUnits.value.filter(unit => isWorker(unit) && unit.factionId === playerFactionId.value)
      .forEach(unit => enqueue({ type: 'DELIVER_RESOURCES_REQUESTED', entityId: unit.id }));
  };

  const attackMoveMode = ref(false);
  const toggleAttackMove = () => { attackMoveMode.value = !attackMoveMode.value; };
  const spawnMessage = computed({
    get: () => gameState.value.spawnMessage,
    set: (spawnMessage: string) => store.dispatch('game/updateSession', { spawnMessage }),
  });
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
  const mapTiles = computed(() => map.value.tiles);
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
    if (!unit || !unit.isSelected || unit.factionId !== playerFactionId.value) return false;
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

  const centerCamera = (worldX: number, worldY: number) => {
    const iso = worldToIso(worldX, worldY);
    cameraX.value = iso.x;
    cameraY.value = iso.y;
  };

  const setViewportSize = (width: number, height: number) => {
    viewportW.value = width;
    viewportH.value = height;
  };

  const resetCamera = () => {
    const bounds = gameState.value.map.bounds;
    centerCamera((bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2);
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
    store.dispatch('game/setSelection', [...selectedIds]);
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
    store.dispatch('game/setSelection', [...selectedIds]);
  };

  const canPlaceBuilding = (type: BuildingType, x: number, y: number): boolean =>
    store.getters['game/canPlaceBuilding'](type, x, y);

  const placeBuilding = async (type: BuildingType, x: number, y: number): Promise<Building | null> => {
    if (ordersBlocked()) return null;
    const eventId = gameState.value.nextEventId;
    await store.dispatch('game/requestBuilding', { type, x, y });
    const event = gameState.value.events.find(item => item.id === eventId);
    return event?.type === 'ENTITY_ADDED' && event.entity.kind === 'building' ? event.entity : null;
  };

  const commandMoveTo = async (sx: number, sy: number, queued = false, withAttack = false) => {
    if (ordersBlocked()) return;
    const aggressive = withAttack || attackMoveMode.value;
    attackMoveMode.value = false;
    const target = screenToWorld(sx, sy);
    const start = gameState.value.events.length;
    await store.dispatch('game/requestCommand', {
      target, hitId: getEntityAt(sx, sy)?.id, resourceId: getResourceAt(sx, sy)?.id,
      queued, aggressive, looseFormation: looseFormation.value,
    });
    if (gameState.value.events.slice(start).every(event => event.type === 'MOVE_REQUESTED')) {
      markers.value.push({ id: ++markerSeq, x: target.x, y: target.y, born: performance.now() });
    }
  };

  const cleanupMarkers = () => {
    const now = performance.now();
    markers.value = markers.value.filter((marker) => now - marker.born < 900);
  };

  const loop = (time: number) => {
    if (!lastTime)
      lastTime = time;
    const deltaSeconds = Math.min((time - lastTime) / 1000, MAX_FRAME_DELTA);
    lastTime = time;
    updateCameraFromKeys(deltaSeconds);
    if (canCommand.value) {
      processFrame(deltaSeconds);
      cleanupMarkers();
    }
    rafId = requestAnimationFrame(loop);
  };

  const togglePause = () => {
    if (gameStatus.value === 'paused' && !isEditing.value) healMessage.value = '';
    store.dispatch('game/togglePause');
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
    healMessage.value = '';
    attackMoveMode.value = false;
    markers.value = [];
    resetCamera();
  };

  const resetEditorState = (gameMessage: string) => {
    store.dispatch('game/resetSession', { gameStatus: 'ready', isCustomScene: true, isEditing: true, gameMessage });
    editorSelection.value = null;
    editorFaction.value = playerFactionId.value;
    editorTool.value = 'terrain';
    terrainBrush.value = 'land';
  };

  const openEditor = () => {
    resetEditorState('Редактирование текущей карты.');
    editorMessage.value = '';
    store.dispatch('game/setSelection', []);
    resetSceneControls();
  };

  const createCustomScene = async (sections: number): Promise<boolean> => {
    if (!isValidSectionCount(sections)) return false;
    editorSelection.value = null;
    editorFaction.value = 1;
    const map = createMap(sections);
    await store.dispatch('game/createCustomScene', map);
    await store.dispatch('game/configureRandom', random);
    sceneInitialized = true;
    await store.dispatch('game/resetSession', { gameStatus: 'ready', isCustomScene: true, isEditing: true,
      gameMessage: 'Редактирование пользовательской карты.' });
    resetSceneControls();
    return true;
  };

  const downloadJson = (text: string, filename: string) => {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    try {
      document.body.appendChild(link);
      link.click();
    } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };

  const saveScenario = (): boolean => {
    if (!isEditing.value || !isCustomScene.value) return false;
    try {
      downloadJson(store.getters['game/serializedScenario'], 'scenario.json');
      editorMessage.value = 'Файл сценария подготовлен к скачиванию.';
      return true;
    } catch (error) {
      editorMessage.value = error instanceof Error ? error.message : 'Ошибка сохранения.';
      return false;
    }
  };

  const saveGame = async (slot?: number): Promise<boolean> => {
    if (isEditing.value || !['running', 'paused'].includes(gameStatus.value)) return false;
    try {
      const data: string = await store.dispatch('game/serializeCurrentGame');
      if (slot === undefined) downloadJson(data, 'game.json');
      else localStorage.setItem(`inttech.game.${slot}`, data);
      gameMessage.value = slot === undefined ? 'Файл игры сохранён.' : `Игра сохранена в слот ${slot}.`;
      return true;
    } catch (error) {
      gameMessage.value = error instanceof Error ? error.message : 'Ошибка сохранения игры.';
      return false;
    }
  };

  const loadGame = async (file: File | number): Promise<boolean> => {
    try {
      const text = typeof file === 'number' ? localStorage.getItem(`inttech.game.${file}`) : await file.text();
      if (!text) throw new Error('Этот слот пуст.');
      const saved = parseGame(text);
      await store.dispatch('game/restoreGame', { saved, random });
      sceneInitialized = true;
      resetSceneControls();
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
      await store.dispatch('game/loadScenario', scenario);
      await store.dispatch('game/configureRandom', random);
      sceneInitialized = true;
      resetEditorState('Редактирование загруженного сценария.');
      resourceSequence = 0;
      store.dispatch('game/setSelection', []);
      resetSceneControls();
      editorMessage.value = 'Сценарий загружен.';
      return true;
    } catch (error) {
      editorMessage.value = error instanceof Error ? error.message : 'Ошибка загрузки.';
      return false;
    }
  };

  const loadStandardScene = () => {
    void store.dispatch('game/loadStandardScene', random);
    sceneInitialized = true;
    resetSceneControls();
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

  const marketExchangeError = (exchange: MarketExchange): string =>
    store.getters['game/marketExchangeError'](exchange);

  const exchangeAtMarket = async (exchange: MarketExchange): Promise<string> => {
    const error: string = store.getters['game/marketExchangeError'](exchange);
    if (!error) await store.dispatch('game/requestMarketExchange', exchange);
    return error;
  };

  const spawnCharacter = async (role: 'combat' | 'worker'): Promise<boolean> => {
    if (ordersBlocked()) {
      spawnMessage.value = 'Пауза: набор недоступен.';
      return false;
    }
    await store.dispatch('game/requestSpawn', { buildingId: selectedBuilding.value?.id, role, weapon: spawnWeapon.value });
    return !spawnMessage.value;
  };

  const spawnUnit = () => spawnCharacter('combat');
  const spawnWorker = () => spawnCharacter('worker');

  const addFaction = async () => {
    const id = gameState.value.nextFactionId;
    await store.dispatch('game/requestAddFaction', false);
    if (gameState.value.nextFactionId !== id) return id;
  };

  const updateFaction = (id: FactionId, changes: FactionChanges) =>
    store.dispatch('game/updateFaction', { id, changes });

  const canUseDiplomacy = computed(() =>
    !isEditing.value && gameStatus.value === 'running',
  );

  const diplomacyMessage = computed(() =>
    gameState.value.diplomacyMessage,
  );

  const changeDiplomacy = async (recipientId: FactionId, relation: FactionRelation): Promise<boolean> => {
    if (!canUseDiplomacy.value) return false;
    const eventId = gameState.value.nextEventId;
    await store.dispatch('game/requestDiplomacy', { recipientId, relation });
    return gameState.value.nextEventId !== eventId;
  };

  const proposeAlliance = (id: FactionId) => changeDiplomacy(id, 'allied');
  const declareRivalry = (id: FactionId) => changeDiplomacy(id, 'rival');

  const removeFaction = (id: FactionId) => { void store.dispatch('game/removeFaction', id); };

  const spawnFactionUnit = async (factionId: FactionId): Promise<boolean> => {
    const eventId = gameState.value.nextEventId;
    await store.dispatch('game/requestFactionUnit', { factionId, origin: isoToWorld(cameraX.value, cameraY.value) });
    return gameState.value.nextEventId !== eventId;
  };

  const startScenario = async () => {
    if (await store.dispatch('game/startScenario', random)) resetSceneControls();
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
    setEditorTool, selectEditorTerrain, setEditorFaction, setEditorUnit,
    setEditorBuilding, setEditorResource, setEditorAmount,
    editorAddFaction, editorUpdateFaction, editorSelectedFaction,
    editorSelectedEntity, editorSelectedResource,
    editorUpdateHealth, editorUpdateOwner, editorUpdateResource,
    viewportW, viewportH,
    entities, markers, mapTiles, effects, combatVisuals, selectedBuilding,
    map, playerMapMemory, fogEnabled, showFog, toggleFog, victoryRule, setVictoryRule, tileVisibility, visibleEntities,
    rememberedBuildings,
    canControlSelectedBuilding, canSpawnCombatFromSelected,
    canSpawnWorkerFromSelected, selectedAllowedWeapons,
    resourceSources, nationResourceStocks, gatheredResources, destroyedObjects, getResourceAt,
    economyMessage: computed(() => gameState.value.economyMessage),
    selectedProducerCount, PRODUCER_LIMIT,
    factions, factionRelations, playerFactionId, factionParticipantCount,
    factionUnitCounts, playerFaction, playerResources, gameStatus, canSpawnFactionUnits, canConfigureRelations,
    getRelation,
    canUseDiplomacy, diplomacyMessage,
    proposeAlliance, declareRivalry,
    scenarioTime, gameMessage, factionPlacementMessage,
    isGameOver,
    addFaction, removeFaction, updateFaction, spawnFactionUnit, startScenario,
    togglePause,
    selectedBoat, passengerCount, disembarkSelected, BOAT_CAPACITY, unitStatus,
    spawnWeapon, setSpawnWeapon,
    looseFormation, toggleLooseFormation, holdSelected, deliverSelected, attackMoveMode, toggleAttackMove, healSelected, healMessage,
    spawnMessage,
    isAttacking,
    selectedEntities,
    applyDamage, destroyEntity, selfDestruct,
    cameraWorld, zoomDisplay, entityCount,
    screenToIso, isoToScreen, worldToScreen, screenToWorld,
    selectAt, selectInBox, commandMoveTo,
    zoomAt, resetCamera, centerCamera, setViewportSize, spawnUnit, spawnWorker, canPlaceBuilding, placeBuilding,
    exchangeAtMarket, marketExchangeError,
    beginPan, movePan, endPan,
    init, destroy,
  };
};
