import { computed, ref } from 'vue';
import { useStore, type Store } from 'vuex';
import { isoToWorld, worldToIso, type Vec2 } from '../game/map/iso';
import { PRODUCER_LIMIT, producerCount,
  isEnemy } from '../game/combat/unitActions';
import {
  createBuilding,
  createUnit,
  isWorker,
  type Entity,
  type Unit,
  type Building,
  type BuildingType,
} from '../game/entities/entities';
import { findPath } from '../game/movement/pathfinding';
import {
  canTraverseTerrain,
  findNearestTerrainTile,
  getTerrainAt,
  isInsideMap,
  MAP_RADIUS,
} from '../game/map/terrain';
import type { GameState, GameEventPayload } from '../store/game';
import { buildingOccupiesTile,
  distanceFromBuildingFootprint } from '../game/entities/buildings';

import { passengersOf, BOAT_CAPACITY } from '../game/movement/transports';
import type { WeaponType } from '../game/combat/weapons';
import { createStartingEntities, createStartingResources } from '../game/scenarios/startingScene';
import type { ResourceSource } from '../game/resources/resources';

export const useRtsGame = (random: () => number = Math.random, suppliedStore?
  : Store<any>) => {
  const store = suppliedStore ?? useStore();
  const gameState = computed(() => (store.state as { game: GameState }).game);
  const entities = computed(() => gameState.value.entities);
  const resourceSources = computed(() => gameState.value.resourceSources);
  const nationResourceStocks = computed(() => gameState.value.nationResourceStocks);

  type Faction = { id: number; name: string; color: string; isEnemy: boolean };
  type GameStatus = 'ready' | 'running' | 'paused' | 'won' | 'lost';
  const factions = ref<Faction[]>([
    { id: 1, name: 'Игрок', color: '#3b82f6', isEnemy: false },
    { id: 2, name: 'Противник', color: '#dc2626', isEnemy: true },
  ]);
  const gameStatus = ref<GameStatus>('ready');
  const scenarioTime = ref(0);
  const gameMessage = ref('Нажмите «Запустить сценарий», чтобы начать игру.');
  const isGameOver = computed(() => gameStatus.value === 'won' ||
    gameStatus.value === 'lost');
  // Gameplay orders are accepted only while a scene is actually simulated: the
  // editor scene ('ready') and a running scenario. A pause must not buffer a
  // burst of orders that would fire all at once on resume.
  const canCommand = computed(() => gameStatus.value === 'ready' ||
    gameStatus.value === 'running');
  const ordersBlocked = () => !canCommand.value;
  let nextFactionId = 3;
  let scenarioAttackTimer = 0;

  const factionParticipantCount = computed(() => factions.value.length);
  const factionUnitCounts = computed<Record<number, number>>(() => {
    const counts: Record<number, number> = {};
    for (const faction of factions.value) counts[faction.id] = 0;
    for (const entity of entities.value) {
      if (entity.kind !== 'unit') continue;
      const factionId = entity.factionId;
      if (factionId !== undefined &&
        counts[factionId] !== undefined) counts[factionId] += 1;
    }
    return counts;
  });

  const selectedUnits = computed(() =>
    entities.value.filter((entity): entity is Unit =>
      entity.kind === 'unit' && entity.isSelected),
  );

  const effects = computed(() => gameState.value.effects);
  const combatVisuals = computed(() => gameState.value.combatVisuals);
  const selectedBuilding = computed(() =>
    entities.value.find(
      (entity): entity is Building =>
        entity.kind === 'building' && entity.isSelected,
    ),
  );
  const selectedProducerCount = computed(() =>
    selectedBuilding.value
      ? producerCount(entities.value, selectedBuilding.value.id)
      : 0,
  );
  const selectedBoat = computed(() =>
    entities.value.find(
      (entity): entity is Unit =>
        entity.kind === 'unit' && entity.isSelected &&
          entity.movementType === 'water',
    ),
  );
  const passengerCount = computed(() =>
    selectedBoat.value
      ? passengersOf(entities.value, selectedBoat.value.id).length
      : 0,
  );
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
      const labels = { idle: 'Ожидает приказ', movingToResource: 'Идёт к ресурсу', gathering: 'Добывает', movingToWarehouse: 'Несёт ресурс на склад', unloading: 'Разгружает' };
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
      .forEach(entity => enqueue({ type: 'HOLD_REQUESTED', entityId
        : entity.id }));
  };
  const attackMoveMode = ref(false);
  const spawnMessage = ref('');
  const healMessage = ref('');
  const isAttacking = (id: string) =>
    entities.value.some(entity =>
      entity.id === id &&
      (entity.activeCommand?.type === 'ATTACK' || effects.value[id]?.engaged),
    ) || (effects.value[id]?.strike ?? 0) > 0;
  const healSelected = () => {
    if (ordersBlocked()) {
      healMessage.value = 'Пауза: лечение недоступно.';
      return;
    }
    selectedUnits.value
      .forEach(entity => enqueue({ type: 'HEAL_REQUESTED', entityId
        : entity.id }));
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

  const selectedEntities = computed(() =>
    entities.value.filter(entity => entity.isSelected),
  );

  const destroyEntity = (id: string): boolean => {
    const exists = entities.value.some(
      (entity) => entity.id === id,
    );

    if (!exists) {
      return false;
    }

    enqueue({
      type: 'ENTITY_REMOVED',
      entityId: id,
    });

    return true;
  };

  const applyDamage = (
    id: string,
    amount: number,
  ): boolean => {
    const exists = entities.value.some(
      (entity) => entity.id === id,
    );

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

  interface Marker { id: number; x: number; y: number; born: number }
  const markers = ref<Marker[]>([]);
  let markerSeq = 0;

  const keys: Record<string, boolean> = {};
  let isPanning = false;
  let panLastX = 0;
  let panLastY = 0;
  let rafId: number | null = null;
  let lastTime = 0;
  let initialized = false;

  const enqueue = (event: GameEventPayload) => store.dispatch(
    'game/enqueueEvent', event);
  const processFrame = (deltaSeconds: number) => store.dispatch(
    'game/processFrame', deltaSeconds);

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
    cameraX.value = 0;
    cameraY.value = 0;
    zoom.value = 1;
  };

  const updateCameraFromKeys = (deltaSeconds: number) => {
    const speed = (600 * deltaSeconds) / zoom.value;
    if (keys.w || keys.arrowup) cameraY.value -= speed;
    if (keys.s || keys.arrowdown) cameraY.value += speed;
    if (keys.a || keys.arrowleft) cameraX.value -= speed;
    if (keys.d || keys.arrowright) cameraX.value += speed;
  };

  const hitTest = (entity: Entity, sx: number, sy: number): boolean => {
    const footprintOffset = entity.kind === 'building' ? (
      entity.sizeTiles - 1) / 2 : 0;
    const position = worldToScreen(entity.x + footprintOffset,
      entity.y + footprintOffset);
    if (entity.kind === 'unit') {
      const bodyCenterY = position.y - 23 * zoom.value;
      return Math.hypot(sx - position.x, sy - bodyCenterY) <= Math.max(18,
        entity.radius) * zoom.value;
    }
    const halfWidth = 34 * entity.sizeTiles * zoom.value;
    const top = position.y - (60 + (entity.sizeTiles - 1) * 20) * zoom.value;
    const bottom = position.y + 16 * entity.sizeTiles * zoom.value;
    return Math.abs(sx - position.x) <= halfWidth && sy >= top && sy <= bottom;
  };

  const getEntityAt = (sx: number, sy: number): Entity | null => {
    const frontToBack = entities.value.filter(e => e.kind !== 'unit' ||
      !e.transportId).sort((a,
      b) => {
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
      source.amount > 0 && Math.hypot(source.x - target.x, source.y - target.y) <= 0.65,
    ) ?? null;
  };

  const selectionIds = (additive: boolean) => new Set(
    additive ? selectedEntities.value.map(entity => entity.id) : [],
  );

  const selectAt = (
    sx: number,
    sy: number,
    additive = false,
  ): void => {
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

  const selectInBox = (
    sx1: number,
    sy1: number,
    sx2: number,
    sy2: number,
    additive = false,
  ): void => {
    const selectedIds = selectionIds(additive);

    const minX = Math.min(sx1, sx2);
    const maxX = Math.max(sx1, sx2);
    const minY = Math.min(sy1, sy2);
    const maxY = Math.max(sy1, sy2);

    for (const entity of entities.value) {
      if (entity.kind !== 'unit' || entity.transportId) {
        continue;
      }

      const position = worldToScreen(entity.x, entity.y);
      const bodyCenterY = position.y - 23 * zoom.value;

      const insideBox =
        position.x >= minX &&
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
      if (entity.kind === 'building') return buildingOccupiesTile(entity, tileX,
        tileY);
      return Math.round(entity.x) === tileX && Math.round(entity.y) === tileY;
    });

  const canPlaceBuilding = (type: BuildingType, x: number, y: number)
    : boolean => {
    const anchorX = Math.round(x);
    const anchorY = Math.round(y);
    for (let dx = 0; dx < type.sizeTiles; dx++) {
      for (let dy = 0; dy < type.sizeTiles; dy++) {
        const tileX = anchorX + dx;
        const tileY = anchorY + dy;
        if (!isInsideMap(tileX, tileY) || getTerrainAt(tileX,
          tileY) !== 'land' ||
            isTileOccupied(tileX, tileY)) return false;
      }
    }
    const candidate = { x: anchorX, y: anchorY, sizeTiles: type.sizeTiles };
    return !entities.value.some((entity) =>
      entity.kind === 'unit' &&
      distanceFromBuildingFootprint(entity.x, entity.y, candidate) < 0.8
    );
  };

  const placeBuilding = (type: BuildingType, x: number, y: number)
    : Building | null => {
    const anchorX = Math.round(x);
    const anchorY = Math.round(y);
    if (ordersBlocked()) return null;
    if (!canPlaceBuilding(type, anchorX, anchorY)) return null;
    const building = createBuilding(anchorX, anchorY, type);
    // A building the player raised belongs to the player: without a faction it
    // would count as its own group and the scenario could never be decided.
    const owner = factions.value.find(faction => faction.id === 1) ??
      factions.value.find(faction => !faction.isEnemy);
    enqueue({ type: 'ENTITY_ADDED',
      entity: owner ? assignFaction(building, owner) : building });
    return building;
  };

  const GROUP_UNIT_SPACING = 0.8;

  const isTileBlockedForUnit = (unit: Unit, x: number, y: number): boolean =>
    !isInsideMap(x, y) ||
    !canTraverseTerrain(x, y, unit.movementType) ||
    entities.value.some((entity) =>
      entity.kind === 'building' && distanceFromBuildingFootprint(x, y,
        entity) < 0.8
    );

  const createGroupDestinationCandidates = (target: Vec2): Vec2[] => {
    const searchCenter = {
      x: Math.max(-MAP_RADIUS, Math.min(MAP_RADIUS, target.x)),
      y: Math.max(-MAP_RADIUS, Math.min(MAP_RADIUS, target.y)),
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
      addCandidate({ x: Math.round(searchCenter.x), y: Math.round(
        searchCenter.y) });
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

  const distanceBetween = (a: Vec2, b: Vec2) =>
    Math.hypot(a.x - b.x, a.y - b.y);

  const findGroupDestinations = (target: Vec2, units: Unit[]): (
    Vec2 | null)[] => {
    const selectedUnitIds = new Set(units.map((unit) => unit.id));
    const reservedDestinations: Vec2[] = [];
    const candidates = createGroupDestinationCandidates(target);

    return units.map((unit) => {
      for (const candidate of candidates) {
        const spacing = looseFormation.value ? 1.5 : GROUP_UNIT_SPACING;
        const tileX = Math.round(candidate.x);
        const tileY = Math.round(candidate.y);
        if (isTileBlockedForUnit(unit, tileX, tileY)) continue;

        const overlapsAnotherUnit = entities.value.some((entity) =>
          entity.kind === 'unit' &&
          !selectedUnitIds.has(entity.id) &&
          distanceBetween(entity, candidate) < spacing
        );
        if (overlapsAnotherUnit) continue;

        const overlapsReservedDestination = reservedDestinations.some(
          (destination) =>
            distanceBetween(destination, candidate) < spacing
        );
        if (overlapsReservedDestination) continue;

        // A free tile is not enough: each unit must be able to reach its own
        // destination.
        const path = findPath(
          unit.x,
          unit.y,
          candidate.x,
          candidate.y,
          (x, y) => isTileBlockedForUnit(unit, x, y),
        );
        if (path.length === 0) continue;

        reservedDestinations.push(candidate);
        return candidate;
      }

      return null;
    });
  };

  const commandMoveTo = (sx: number, sy: number, queued = false, withAttack =
    false) => {
    if (ordersBlocked()) return;
    const aggressive = withAttack || attackMoveMode.value;
    attackMoveMode.value = false;
    const hit = getEntityAt(sx, sy);
    const resource = getResourceAt(sx, sy);
    if (!hit && resource && !aggressive) {
      const workers = entities.value.filter(unit =>
        isWorker(unit) && unit.isSelected && !unit.transportId && unit.health > 0,
      );
      if (workers.length) {
        workers.forEach(unit => enqueue({
          type: 'GATHER_REQUESTED', entityId: unit.id, resourceId: resource.id,
        }));
        return;
      }
    }
    if (hit?.kind === 'unit' && hit.movementType === 'water') {
      const boarding = entities.value.filter((e): e is Unit =>
        e.kind === 'unit' &&
        e.isSelected && !e.transportId && e.movementType === 'land' && !isEnemy(
          e,hit));
      if (boarding.length) {
        boarding.forEach(e => enqueue({ type: 'BOARD_REQUESTED', entityId: e.id,
          boatId: hit.id }));
        return;
      }
    }
    if (hit && !aggressive && entities.value.some(e => e.kind === 'unit' &&
      e.isSelected &&
      isEnemy(e, hit))) {
      entities.value.filter((e): e is Unit => e.kind === 'unit' &&
        e.isSelected && isEnemy(e,
        hit)).forEach(unit =>
        enqueue({ type: 'ATTACK_REQUESTED', entityId: unit.id, targetId: hit.id,
          queued }));
      return;
    }
    const target = screenToWorld(sx, sy);
    const selectedUnits = entities.value.filter(
      (entity): entity is Unit => entity.kind === 'unit' &&
        !entity.transportId &&
        entity.isSelected,
    );
    const selectedBuildings = entities.value.filter(
      (entity): entity is Building => entity.kind === 'building' &&
        entity.isSelected,
    );

    const unitDestinations = findGroupDestinations(target, selectedUnits);
    selectedUnits.forEach((unit, index) => {
      const destination = unitDestinations[index];
      if (!destination) return;
      enqueue({
        type: 'MOVE_REQUESTED',
        entityId: unit.id,
        target: destination,
        queued, attackMove: aggressive && !isWorker(unit),
      });
    });

    selectedBuildings.forEach((building) => {
      enqueue({
        type: 'MOVE_REQUESTED',
        entityId: building.id,
        target,
      });
    });

    markers.value.push({ id: ++markerSeq, x: target.x, y: target.y, born
      : performance.now() });
  };

  const cleanupMarkers = () => {
    const now = performance.now();
    markers.value = markers.value.filter((marker) => now - marker.born < 900);
  };

  const factionOf = (entity: Entity) => factions.value.find(
    faction => faction.id === (entity.factionId ?? Number(entity.groupId)),
  );

  const PLAYER_GROUP = 'player';
  const ENEMY_GROUP = 'enemy';

  // A group is one side of the battle: every friendly faction shares PLAYER_GROUP,
  // every hostile faction shares ENEMY_GROUP. Living soldiers AND standing
  // buildings keep a group in the fight, so razing an enemy camp is part of
  // finishing him exactly like destroying his last soldier.
  const groupKeyOf = (entity: Entity): string => {
  const faction = factionOf(entity);

    if (faction) return factionTeamId(faction);

  // Entities whose faction no longer exists still occupy the map.
      return String(entity.groupId ?? `unaffiliated-${entity.id}`);
    };

  const livingGroups = () => new Set(entities.value.map(groupKeyOf));

  const evaluateOutcome = () => {
    const groups = livingGroups();
    // Two or more groups still hold the map, so the scenario keeps running.
    if (groups.size > 1) return;
    if (groups.has(PLAYER_GROUP)) {
      gameStatus.value = 'won';
      gameMessage.value = 'Победа! Отряды и постройки противника уничтожены.';
      return;
    }
    gameStatus.value = 'lost';
    gameMessage.value = groups.size === 0
      ? 'Поражение. Ваши бойцы и постройки уничтожены, ничего вашего не осталось.'
      : 'Поражение. Ваши бойцы и постройки уничтожены.';
  };

  const loop = (time: number) => {
    if (!lastTime) lastTime = time;
    const deltaSeconds = Math.min((time - lastTime) / 1000, 0.1);
    lastTime = time;
    updateCameraFromKeys(deltaSeconds);
    if (gameStatus.value !== 'paused' && gameStatus.value !== 'won' &&
      gameStatus.value !== 'lost') {
      processFrame(deltaSeconds);
      cleanupMarkers();
    }
    if (gameStatus.value === 'running') {
      scenarioTime.value += deltaSeconds;
      scenarioAttackTimer += deltaSeconds;
      if (scenarioAttackTimer >= 0.8) {
        scenarioAttackTimer = 0;
        const aliveUnits = entities.value.filter((entity): entity is Unit =>
          entity.kind === 'unit' && !entity.transportId);
        for (const unit of aliveUnits) {
          if (isWorker(unit)) continue;
          const unitFaction = factionOf(unit);
          if (!unitFaction) continue;
          const target = aliveUnits
            .filter(other => other.id !== unit.id && factionOf(
              other)?.isEnemy !== unitFaction.isEnemy)
            .sort((a, b) => distanceBetween(a, unit) - distanceBetween(b,
              unit))[0];
          if (target && unit.activeCommand?.type !== 'ATTACK') {
            enqueue({ type: 'ATTACK_REQUESTED', entityId: unit.id, targetId
              : target.id });
          }
        }
      }
      evaluateOutcome();
    }
    rafId = requestAnimationFrame(loop);
  };

  const togglePause = () => {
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
  const onKeyUp = (event: KeyboardEvent) => { keys[event.key.toLowerCase()] =
    false; };
  const onBlur = () => {
    for (const key in keys) keys[key] = false;
    isPanning = false;
  };

  const init = () => {
    if (initialized) return;
    initialized = true;
    store.dispatch('game/clear');
    store.commit('game/CONFIGURE_RANDOM', random);
    const initialEntities = createStartingEntities();
    initialEntities.forEach((entity) => {
      entity.factionId = entity.color.toLowerCase() === '#dc2626' ? 2 : 1;
      entity.groupId = entity.factionId === 1 ? 'player' : 'enemy';
      enqueue({ type: 'ENTITY_ADDED', entity });
    });
    createStartingResources().forEach(resource => {
      if (isInsideMap(resource.x, resource.y) && getTerrainAt(resource.x, resource.y) === 'land') {
        enqueue({ type: 'RESOURCE_ADDED', resource });
      }
    });
    gameStatus.value = 'ready';
    scenarioTime.value = 0;

    lastTime = 0;
    rafId = requestAnimationFrame(loop);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
  };

  const destroy = () => {
    if (rafId !== null) cancelAnimationFrame(rafId);
    rafId = null;
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    initialized = false;
  };

  const spawnUnit = () => {
    if (ordersBlocked()) {
      spawnMessage.value = 'Пауза: набор недоступен.';
      return;
    }
    const building = selectedBuilding.value;
    if (!building) return;
    spawnMessage.value = selectedProducerCount.value >= PRODUCER_LIMIT
      ? 'Лимит: 20 живых юнитов.' : '';
    enqueue({ type: 'SPAWN_REQUESTED', buildingId: building.id, weapon
      : spawnWeapon.value });
  };

  const spawnWorker = () => {
    if (ordersBlocked()) {
      spawnMessage.value = 'Пауза: набор недоступен.';
      return;
    }
    const building = selectedBuilding.value;
    if (!building || building.spawnType === 'water') return;
    if (selectedProducerCount.value >= PRODUCER_LIMIT) {
      spawnMessage.value = 'Лимит: 20 живых юнитов.';
      return;
    }
    spawnMessage.value = '';
    enqueue({ type: 'SPAWN_REQUESTED', buildingId: building.id, role: 'worker' });
  };

  const factionBaseCandidates = [
    { x: 0, y: -9 }, { x: 9, y: -8 }, { x: 0, y: 9 }, { x: -9, y: 8 },
    { x: 9, y: 9 }, { x: -9, y: -9 }, { x: 0, y: 6 }, { x: 0, y: -6 },
  ];

  const factionTeamId = (faction: Faction) => faction.isEnemy ? ENEMY_GROUP
    : PLAYER_GROUP;
  const assignFaction = <T extends Entity>(entity: T, faction: Faction): T => {
    entity.factionId = faction.id;
    entity.groupId = factionTeamId(faction);
    return entity;
  };

  const findFactionBase = () => factionBaseCandidates.find(({ x, y }) => {
    const tiles = [{ x, y }, { x: x + 2, y }, { x: x + 1, y: y + 1 }, { x
      : x + 2, y: y + 1 }];
    return tiles.every(tile => isInsideMap(tile.x, tile.y) && getTerrainAt(
      tile.x,
      tile.y) === 'land' &&
      !entities.value.some(entity => entity.kind === 'building' &&
        buildingOccupiesTile(entity,
        tile.x, tile.y)));
  });

  const createFactionBase = (faction: Faction) => {
    const base = findFactionBase();
    if (!base) return;
    const buildings = [
      createBuilding(base.x, base.y, { id: 'house', name: 'Дом', sizeTiles: 1,
        color: faction.color }),
      createBuilding(base.x + 2, base.y, { id: 'house', name: 'Дом', sizeTiles
        : 1,
        color: faction.color }),
    ];
    buildings.forEach(building => enqueue({ type: 'ENTITY_ADDED', entity
      : assignFaction(
      building, faction) }));
    const unitPositions = [{ x: base.x + 1, y: base.y + 1 }, { x: base.x + 2, y
      : base.y + 1 }];
    unitPositions.forEach((position, index) => {
      const unit = createUnit(position.x, position.y, faction.color, 'land',
        index === 1 ? {
        weapon: 'bow' } : {});
      enqueue({ type: 'ENTITY_ADDED', entity: assignFaction(unit, faction) });
    });
  };

  const addFaction = () => {
    const id = nextFactionId++;
    const palette = ['#f97316', '#06b6d4', '#eab308', '#ec4899', '#a3e635'];
    const faction: Faction = { id,
      name: `Фракция ${id}`,
      color: palette[(id - 3) % palette.length]!,
      isEnemy: true,
    };
    factions.value.push(faction);
    createFactionBase(faction);
    return id;
  };

  const updateFaction = (id: number, changes: Partial<Pick<Faction,
    'name' | 'isEnemy'>>) => {
    const faction = factions.value.find(item => item.id === id);
    if (!faction || id === 1 && changes.isEnemy) return;
    Object.assign(faction, changes);
    const teamId = factionTeamId(faction);
    entities.value.filter(entity => entity.factionId === id).forEach(entity => {
      entity.groupId = teamId; });
  };

  const removeFaction = (id: number) => {
    if (id === 1) return;
    const factionEntities = entities.value.filter(entity =>
      entity.factionId === id);
    factionEntities.forEach(entity => enqueue({ type: 'ENTITY_REMOVED', entityId
      : entity.id }));
    factions.value = factions.value.filter(faction => faction.id !== id);
    // Apply queued removals immediately so deleted factions disappear in the
    // editor.
    // Removing a faction runs a zero-length frame to flush the queued removals.
    // While orders are blocked (paused or decided) that frame would also execute
    // orders buffered before the freeze, so the removal simply waits for resume.
    if (factionEntities.length && canCommand.value) void processFrame(0);
  };

  const spawnFactionUnit = (factionId: number) => {
    const faction = factions.value.find(item => item.id === factionId);
    if (!faction) return;
    const base = entities.value.find((entity): entity is Building =>
      entity.kind === 'building' && entity.factionId === factionId);
    const origin = base ? { x: base.x + 1, y: base.y + 1 } : isoToWorld(
      cameraX.value,
      cameraY.value);
    const position = findNearestTerrainTile(origin.x, origin.y, 'land', (x,
      y) =>
      entities.value.some(entity => entity.kind === 'building' &&
        buildingOccupiesTile(entity,
        x, y)));
    if (!position) return;
    const unit = createUnit(position.x, position.y, faction.color);
    enqueue({ type: 'ENTITY_ADDED', entity: assignFaction(unit, faction) });
  };

  const startScenario = () => {
    // Preserve the editor scene when starting/restarting a scenario.
    // If a faction has no surviving units, restore its starting squad near its
    // base.
    // The loop freezes the queue once the outcome is known, so orders clicked on
    // the victory screen would otherwise hit the fresh scenario all at once.
    if (gameStatus.value === 'won' || gameStatus.value === 'lost') {
      store.dispatch('game/discardEvents');
      factions.value.forEach(faction => {
        const hasLivingUnit = entities.value.some(entity =>
          entity.kind === 'unit' &&
          entity.factionId === faction.id);
        if (hasLivingUnit) return;
        const base = entities.value.find((entity): entity is Building =>
          entity.kind === 'building' && entity.factionId === faction.id);
        const origin = base ? { x: base.x + 1, y: base.y + 1 } : { x
          : faction.id % 2 ? -5 : 5,
          y: 0 };
        for (let index = 0; index < 2; index++) {
          const position = findNearestTerrainTile(origin.x + index,
            origin.y + 1, 'land', (x, y) =>
            entities.value.some(entity => entity.kind === 'building' &&
              buildingOccupiesTile(
              entity, x, y)));
          if (!position) continue;
          const unit = createUnit(position.x, position.y, faction.color);
          enqueue({ type: 'ENTITY_ADDED', entity: assignFaction(unit,
            faction) });
        }
      });
    }
    scenarioTime.value = 0;
    scenarioAttackTimer = 0;
    gameStatus.value = 'running';
    gameMessage.value = 'Уничтожьте отряды и постройки противника. Пробел — пауза.';
  };

  const cameraWorld = computed(() => {
    const world = isoToWorld(cameraX.value, cameraY.value);
    return { x: Math.round(world.x * 10) / 10, y: Math.round(
      world.y * 10) / 10 };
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
    canCommand,
    viewportW, viewportH,
    entities, markers, mapTiles, effects, combatVisuals, selectedBuilding,
    resourceSources, nationResourceStocks, getResourceAt,
      selectedProducerCount, PRODUCER_LIMIT,
    factions, factionParticipantCount, factionUnitCounts, gameStatus,
      scenarioTime, gameMessage,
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
    beginPan, movePan, endPan,
    init, destroy,
  };
};
