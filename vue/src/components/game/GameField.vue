<template>
  <div
    ref="viewportRef"
    class="viewport"
    :class="{ 'viewport--paused': game.gameStatus.value === 'paused' || game.isEditing.value }"
    @mousedown="onMouseDown"
    @mousemove="onMouseMove"
    @mouseup="onMouseUp"
    @mouseleave="onMouseLeave"
    @wheel="onWheel"
    @contextmenu.prevent
  >
    <div class="viewport__grid" :style="gridStyle"></div>

    <div class="viewport__world" :style="worldStyle">
      <div
        v-for="tile in terrainViews"
        :key="`tile-${tile.x}-${tile.y}`"
        class="viewport__terrain-tile"
        :class="{ 'viewport__terrain-tile--explored': tile.visibility === TileVisibility.Explored }"
        :style="terrainTileStyle(tile.x, tile.y, tile.color)"
      ></div>

      <div
        v-for="decoration in decorViews"
        :key="decoration.id"
        class="viewport__landscape-decor"
        :class="`viewport__landscape-decor--${decoration.kind}`"
        :style="positionStyle(decoration.left, decoration.top)"
      >
        <LandscapeDecor
          :kind="decoration.kind"
          :variant="decoration.variant"
        />
      </div>

      <div
        v-for="resource in resourceViews"
        :key="`resource-${resource.id}`"
        class="viewport__resource-source"
        :style="positionStyle(resource.left, resource.top)"
      >
        <span
          class="viewport__resource-icon"
          :class="`viewport__resource-icon--${resource.type}`"
        >{{ RESOURCE_ICONS[resource.type] }}</span>
        <span class="viewport__resource-label">{{
          RESOURCE_NAMES[resource.type]
        }}: {{ resource.amount }}</span>
      </div>

      <svg
        class="viewport__paths-layer"
        width="100%"
        height="100%"
      >
        <g v-for="path in unitPaths" :key="`path-${path.id}`">
          <path
            :d="path.d"
            fill="none"
            stroke="#22c55e"
            stroke-width="2"
            stroke-dasharray="5,5"
            opacity="0.6"
          />
          <circle
            :cx="path.target.x"
            :cy="path.target.y"
            r="5"
            fill="#22c55e"
            opacity="0.8"
          />
        </g>
        <g v-for="target in queuedTargets" :key="target.id">
          <circle
            :cx="target.x"
            :cy="target.y"
            r="6"
            fill="#f59e0b"
            stroke="#fff"
            stroke-width="1"
            opacity="0.95"
          />
        </g>
      </svg>

      <div
        v-for="marker in markerViews"
        :key="`marker-${marker.id}`"
        class="viewport__marker"
        :style="positionStyle(marker.left, marker.top)"
      ></div>

      <div
        v-if="buildingPreview"
        class="viewport__building-preview"
        :class="buildingPreview.valid ? 'viewport__building-preview--valid' : 'viewport__building-preview--invalid'"
        :style="buildingPreview.style"
      ></div>

      <div
        v-for="visual in combatVisualViews"
        :key="`combat-${visual.id}`"
        class="viewport__combat-visual"
        :class="`viewport__combat-visual--${visual.kind}`"
        :style="combatVisualStyle(visual)"
      >
        <CombatRemains
          v-if="visual.kind !== 'projectile'"
          :kind="visual.kind"
          :color="visual.color"
          :seed="visual.id"
          :ultimate="visual.ultimate"
        />
        <svg
          v-else
          class="viewport__projectile"
          aria-hidden="true"
        >
          <g :transform="projectileTransform(visual)">
            <path
              d="M-16 0 H2 M-2 -2 L3 0 L-2 2"
              fill="none"
              stroke="#e5d8b1"
              stroke-width="1.6"
            />
            <path
              d="M-15 -2 L-12 0 L-15 2"
              fill="none"
              stroke="#7b5640"
              stroke-width="1.3"
            />
          </g>
        </svg>
      </div>

      <div
        v-if="rallyView"
        class="viewport__rally-point"
        :style="rallyPointStyle"
      >
        <svg viewBox="0 0 28 38" aria-label="Точка сбора">
          <ellipse
            cx="10"
            cy="34"
            rx="9"
            ry="3"
            fill="none"
            stroke="currentColor"
            stroke-dasharray="2 2"
          />
          <path
            d="M10 34 V5"
            stroke="#e8dcc1"
            stroke-width="2"
          />
          <path d="M11 5 L25 9 L11 17 Z" fill="currentColor" />
        </svg>
      </div>

      <div
        v-for="building in rememberedViews"
        :key="`memory-${building.id}`"
        class="viewport__entity viewport__remembered-building"
        :style="positionStyle(building.left, building.top)"
      >
        <HouseSprite
          :is-selected="false"
          :size-tiles="building.sizeTiles"
          :smoke="false"
          :hit="false"
          :color="building.color"
        />
      </div>

      <div
        v-for="view in entityViews"
        :key="view.id"
        class="viewport__entity"
        :style="entityStyle(view)"
      >
        <UnitSprite
          v-if="view.ent.kind === 'unit'"
          :color="view.ent.color"
          :pose="view.ent.pose"
          :weapon="view.ent.weapon"
          :movement-type="view.ent.movementType"
          :holding="view.ent.stance === 'hold'"
          :is-selected="view.ent.isSelected"
          :hit="(effects[view.id]?.hit ?? 0) > 0"
          :strike="(effects[view.id]?.strike ?? 0) > 0"
          :facing-direction="facingDirection(view.id)"
          :healing="(effects[view.id]?.healing ?? 0) > 0"
          :ultimate="(effects[view.id]?.ultimate ?? 0) > 0"
        />
        <HouseSprite
          v-else
          :is-selected="view.ent.isSelected"
          :size-tiles="view.ent.sizeTiles"
          :smoke="(effects[view.id]?.smoke ?? 0) > 0"
          :hit="(effects[view.id]?.hit ?? 0) > 0"
          :color="view.ent.color"
        />
        <span
          v-if="view.ent.kind === 'unit' && view.ent.role === 'worker'"
          class="viewport__entity-role"
        >Рабочий</span>
        <span
          v-if="view.ent.kind === 'building' && view.ent.typeId === 'warehouse'"
          class="viewport__entity-role"
        >Склад</span>
        <div
          v-if="showHealth(view.ent)"
          class="viewport__health"
          :class="{ 'viewport__health--building': view.ent.kind === 'building' }"
          :title="`${view.ent.hp} / ${view.ent.maxHp} HP`"
        >
          <div :style="healthStyle(view.ent)"></div>
        </div>
      </div>
    </div>

    <div class="viewport__selection-box" :style="selectionBoxStyle"></div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import type { CSSProperties } from 'vue';
import type { useRtsGame } from '../../composables/useRtsGame';
import type {
  BuildingType,
  Entity,
  Unit,
} from '../../game/entities/entities';
import type { CombatVisual } from '../../game/combat/combatVisuals';
import { isBuildingVisible, TileVisibility } from '../../game/map/visibility';
import { TILE_H, TILE_W, worldToIso } from '../../game/map/iso';
import { isBridgeTile } from '../../game/map/terrain';
import { landscapeDecor, tileColor } from '../../game/map/landscape';
import CombatRemains from '../combat/CombatRemains.vue';
import HouseSprite from '../entities/HouseSprite.vue';
import UnitSprite from '../entities/UnitSprite.vue';
import LandscapeDecor from '../map/LandscapeDecor.vue';
import { RESOURCE_NAMES, RESOURCE_ICONS } from '../../game/resources/resources';

type RtsGame = ReturnType<typeof useRtsGame>;

const props = defineProps<{
  game: RtsGame;
  selectedBuildingType: BuildingType | null;
}>();

const emit = defineEmits<{ cancelBuilding: [] }>();

const {
  cameraX,
  cameraY,
  zoom,
  viewportW,
  viewportH,
  visibleEntities,
  markers,
  mapTiles,
  effects,
  combatVisuals,
  selectedBuilding,
} = props.game;

const viewportRef = ref<HTMLDivElement | null>(null);
const previewTile = ref<{ x: number; y: number } | null>(null);

const gridSvg = [
  `<svg xmlns='http://www.w3.org/2000/svg'`,
  ` width='${TILE_W}' height='${TILE_H}'>`,
  `<path d='M0,0 L${TILE_W},${TILE_H} M0,${TILE_H} L${TILE_W},0'`,
  ` stroke='#334d66' stroke-width='1' fill='none'/>`,
  `</svg>`,
].join('');

const gridStyle = computed(() => {
  const tileWidth = TILE_W * zoom.value;
  const tileHeight = TILE_H * zoom.value;
  const offsetX = viewportW.value / 2 - cameraX.value * zoom.value
    - tileWidth / 2;
  const offsetY = viewportH.value / 2 - cameraY.value * zoom.value
    - tileHeight / 2;
  return {
    backgroundImage: `url("data:image/svg+xml;utf8,${encodeURIComponent(gridSvg)}")`,
    backgroundSize: `${tileWidth}px ${tileHeight}px`,
    backgroundPosition: `${offsetX}px ${offsetY}px`,
  };
});

const worldStyle = computed(() => ({ transform: `scale(${zoom.value})` }));

const terrainViews = computed(() => mapTiles.value.map(tile => {
  const visibility = props.game.tileVisibility(tile.x, tile.y);
  return {
    ...tile,
    visibility,
    color: visibility === TileVisibility.Unknown ? 'var(--map-unknown)' : tileColor(tile.x, tile.y),
  };
}));

const terrainTileStyle = (
  x: number,
  y: number,
  color: string | undefined,
): CSSProperties => {
  const { left, top } = screenPosition(x, y);
  return { ...positionStyle(left, top), backgroundColor: color };
};

const screenPosition = (x: number, y: number) => {
  const iso = worldToIso(x, y);
  return {
    left: iso.x - cameraX.value + viewportW.value / 2,
    top: iso.y - cameraY.value + viewportH.value / 2,
  };
};

const positionStyle = (left: number, top: number): CSSProperties => ({
  left: `${left}px`,
  top: `${top}px`,
});

const resourceViews = computed(() => props.game.resourceSources.value
  .filter(resource => resource.amount > 0 &&
    props.game.tileVisibility(resource.x, resource.y) === TileVisibility.Visible)
  .map(resource => ({
    ...resource,
    ...screenPosition(resource.x, resource.y),
  })));

const decoration = computed(() =>
  props.game.map.value.tiles.length > 0 ? landscapeDecor() : []);
const decorViews = computed(() => decoration.value
  .filter(item => props.game.tileVisibility(item.x, item.y) === TileVisibility.Visible)
  .map((item) => ({
    ...item,
    ...screenPosition(item.x, item.y),
  })));

const rallyView = computed(() => {
  const point = selectedBuilding.value?.rallyPoint;
  return point ? screenPosition(point.x, point.y) : null;
});

const rallyPointStyle = computed<CSSProperties>(() => ({
  ...positionStyle(rallyView.value?.left ?? 0, rallyView.value?.top ?? 0),
  color: selectedBuilding.value?.color,
}));

const entityViews = computed(() => visibleEntities.value
  .map((ent) => {
    const offset = ent.kind === 'building' ? (ent.sizeTiles - 1) / 2 : 0;
    return { id: ent.id, ent, ...screenPosition(ent.x + offset, ent.y + offset) };
  })
  .sort((first, second) => first.top - second.top));

const rememberedViews = computed(() => {
  const memory = props.game.playerMapMemory.value;
  if (!props.game.fogEnabled.value || !memory) return [];
  return Object.values(memory.buildings)
    .filter(building => !isBuildingVisible(props.game.map.value, memory.tiles, building))
    .map(building => {
      const offset = (building.sizeTiles - 1) / 2;
      return { ...building, ...screenPosition(building.x + offset, building.y + offset) };
    });
});

const buildingPreview = computed(() => {
  const type = props.selectedBuildingType;
  const tile = previewTile.value;
  if (!type || !tile) return null;
  const offset = (type.sizeTiles - 1) / 2;
  const position = screenPosition(tile.x + offset, tile.y + offset);
  return {
    valid: props.game.canPlaceBuilding(type, tile.x, tile.y),
    style: {
      ...positionStyle(position.left, position.top),
      width: `${TILE_W * type.sizeTiles}px`,
      height: `${TILE_H * type.sizeTiles}px`,
    },
  };
});

const combatVisualViews = computed(() => combatVisuals.value
  .filter(visual => props.game.tileVisibility(visual.x, visual.y) === TileVisibility.Visible &&
    props.game.tileVisibility(visual.fromX ?? visual.x, visual.fromY ?? visual.y) ===
      TileVisibility.Visible)
  .map((visual) => {
    const position = screenPosition(visual.x, visual.y);
    const from = worldToIso(
      visual.fromX ?? visual.x,
      visual.fromY ?? visual.y,
    );
    const target = worldToIso(visual.x, visual.y);
    const progress = 1 - visual.ttl / visual.duration;
    return {
      ...visual,
      ...position,
      arrowX: (from.x - target.x) * (1 - progress),
      arrowY: (from.y - target.y) * (1 - progress),
      arrowAngle: Math.atan2(target.y - from.y, target.x - from.x)
        * 180 / Math.PI,
    };
  }));

type CombatVisualView = CombatVisual & {
  left: number;
  top: number;
  arrowX: number;
  arrowY: number;
  arrowAngle: number;
};

const combatVisualStyle = (visual: CombatVisualView): CSSProperties => ({
  ...positionStyle(visual.left, visual.top),
  opacity: visual.kind === 'death' ? Math.min(1, visual.ttl / 2) : 1,
});

const projectileTransform = (visual: CombatVisualView): string =>
  `translate(${visual.arrowX} ${visual.arrowY - 20}) rotate(${visual.arrowAngle})`;

const markerViews = computed(() => markers.value.map((marker) => ({
  id: marker.id,
  ...screenPosition(marker.x, marker.y),
})));

const unitPaths = computed(() => visibleEntities.value
  .filter((entity): entity is Unit =>
    entity.kind === 'unit' && entity.isSelected && entity.path.length > 0)
  .map((unit) => {
    const points = [{ x: unit.x, y: unit.y }, ...unit.path]
      .map((point) => screenPosition(point.x, point.y));
    const d = points
      .map((point, index) =>
        `${index === 0 ? 'M' : 'L'} ${point.left} ${point.top}`)
      .join(' ');
    const lastPoint = points[points.length - 1]!;
    return {
      id: unit.id,
      d,
      target: { x: lastPoint.left, y: lastPoint.top },
    };
  }));

const queuedTargets = computed(() => visibleEntities.value
  .filter((entity): entity is Unit => entity.kind === 'unit' && entity.isSelected)
  .flatMap((unit) => unit.commandsQueue
    .filter((command) => command.type === 'MOVE')
    .map((command, index) => {
      const position = screenPosition(command.x, command.y);
      return {
        id: `${unit.id}-queued-${index}`,
        x: position.left,
        y: position.top,
      };
    })));

const facingDirection = (unitId: string): number | undefined =>
  props.game.isAttacking(unitId)
    ? effects.value[unitId]?.facingDirection
    : undefined;

const showHealth = (entity: Entity): boolean =>
  entity.isSelected || entity.hp < entity.maxHp;

const healthStyle = (entity: Entity): CSSProperties => ({
  width: `${100 * entity.hp / entity.maxHp}%`,
  backgroundColor: entity.color,
});

const entityStyle = (
  view: (typeof entityViews.value)[number],
): CSSProperties => ({
  ...positionStyle(view.left, view.top),
  zIndex: view.ent.kind === 'unit'
    && view.ent.movementType === 'water'
    && isBridgeTile(view.ent.x, view.ent.y)
    ? 0
    : 2,
});

const isSelecting = ref(false);
const selectionStart = ref({ x: 0, y: 0 });
const selectionEnd = ref({ x: 0, y: 0 });
let pressedButton = -1;

const selectionBoxStyle = computed<CSSProperties>(() => {
  if (!isSelecting.value) return { display: 'none' };
  const start = selectionStart.value;
  const end = selectionEnd.value;
  return {
    display: 'block',
    left: `${Math.min(start.x, end.x)}px`,
    top: `${Math.min(start.y, end.y)}px`,
    width: `${Math.abs(start.x - end.x)}px`,
    height: `${Math.abs(start.y - end.y)}px`,
  };
});

const localCoordinates = (event: MouseEvent) => {
  const bounds = viewportRef.value?.getBoundingClientRect();
  if (!bounds) return { x: 0, y: 0 };
  return {
    x: event.clientX - bounds.left,
    y: event.clientY - bounds.top,
  };
};

const onMouseDown = (event: MouseEvent) => {
  const point = localCoordinates(event);
  pressedButton = event.button;
  selectionStart.value = point;
  selectionEnd.value = point;
  if (event.button === 0 && props.game.isEditing.value) {
    paintAt(point);
  } else if (event.button === 0 && !props.selectedBuildingType) {
    isSelecting.value = true;
  } else if (event.button === 1) {
    props.game.beginPan(point.x, point.y);
    event.preventDefault();
  }
};

const tileAt = (point: { x: number; y: number }) => {
  const world = props.game.screenToWorld(point.x, point.y);
  return { x: Math.round(world.x), y: Math.round(world.y) };
};

const paintAt = (point: { x: number; y: number }) => {
  const tile = tileAt(point);
  props.game.paintTerrain(tile.x, tile.y);
};

const onMouseMove = (event: MouseEvent) => {
  const point = localCoordinates(event);
  const tool = props.game.editorTool.value;
  const painting = tool === 'terrain' || tool === 'bridge' || tool === 'removeBridge';
  if (props.game.isEditing.value && painting && pressedButton === 0 && (event.buttons & 1)) {
    paintAt(point);
  }
  if (props.selectedBuildingType) {
    previewTile.value = tileAt(point);
  }
  if (isSelecting.value) selectionEnd.value = point;
  if (pressedButton === 1) props.game.movePan(point.x, point.y);
};

const buildAt = (point: { x: number; y: number }) => {
  if (!props.selectedBuildingType) return;
  const tile = tileAt(point);
  props.game.placeBuilding(props.selectedBuildingType, tile.x, tile.y);
};

const finishSelection = (event: MouseEvent, point: { x: number; y: number }) => {
  if (!isSelecting.value) return;
  isSelecting.value = false;
  const start = selectionStart.value;
  const moved = Math.hypot(point.x - start.x, point.y - start.y) > 4;
  if (moved) {
    props.game.selectInBox(start.x, start.y, point.x, point.y, event.shiftKey);
  } else {
    props.game.selectAt(point.x, point.y, event.shiftKey);
  }
};

const onMouseUp = (event: MouseEvent) => {
  const point = localCoordinates(event);
  if (event.button === 1) {
    props.game.endPan();
  } else if (props.game.isEditing.value) {
    isSelecting.value = false;
  } else if (event.button === 0 && props.selectedBuildingType) {
    buildAt(point);
  } else if (event.button === 0) {
    finishSelection(event, point);
  } else if (event.button === 2 && props.selectedBuildingType) {
    emit('cancelBuilding');
  } else if (event.button === 2) {
    props.game.commandMoveTo(point.x, point.y, event.shiftKey, event.ctrlKey);
  }
  pressedButton = -1;
};

const onMouseLeave = (event: MouseEvent) => {
  if (pressedButton === 1) onMouseUp(event);
  isSelecting.value = false;
  previewTile.value = null;
  pressedButton = -1;
};

const onWheel = (event: WheelEvent) => {
  event.preventDefault();
  const point = localCoordinates(event);
  props.game.zoomAt(point.x, point.y, event.deltaY < 0 ? 1.15 : 0.87);
};

const cancelBuildingWithEscape = (event: KeyboardEvent) => {
  if (event.key === 'Escape') emit('cancelBuilding');
};

let resizeObserver: ResizeObserver | null = null;

const updateSize = () => {
  const viewport = viewportRef.value;
  if (!viewport) return;
  props.game.setViewportSize(viewport.clientWidth, viewport.clientHeight);
};

onMounted(() => {
  const viewport = viewportRef.value;
  if (!viewport) return;
  updateSize();
  resizeObserver = new ResizeObserver(updateSize);
  resizeObserver.observe(viewport);
  props.game.init();
  window.addEventListener('keydown', cancelBuildingWithEscape);
});

onUnmounted(() => {
  resizeObserver?.disconnect();
  props.game.destroy();
  window.removeEventListener('keydown', cancelBuildingWithEscape);
});
</script>

<style lang="scss" scoped>
.viewport {
  position: relative;
  flex: 1;
  overflow: hidden;
  background: var(--map-background);
  cursor: crosshair;
  touch-action: none;

  &--paused :deep(*),
  &--paused :deep(*)::before,
  &--paused :deep(*)::after {
    animation-play-state: paused !important;
  }

  &__grid,
  &__world {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  &__world {
    transform-origin: center center;
    will-change: transform;
  }

  &__terrain-tile {
    position: absolute;
    width: 64px;
    height: 32px;
    border: 1px solid rgb(15 23 42 / 45%);
    box-sizing: border-box;
    clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%);
    transform: translate(-50%, -50%);
  }

  &__terrain-tile--explored {
    filter: brightness(var(--map-explored-brightness));
  }

  &__remembered-building {
    opacity: 0.55;
    filter: grayscale(0.8);
    pointer-events: none;
  }

  &__landscape-decor {
    position: absolute;
    z-index: 0;
    pointer-events: none;
  }

  &__landscape-decor.viewport__landscape-decor--bridge {
    z-index: 1;
  }

  &__landscape-decor.viewport__landscape-decor--tree {
    z-index: 2;
  }

  &__resource-source {
    position: absolute;
    z-index: 3;
    width: 0;
    height: 0;
    pointer-events: none;
  }

  &__resource-icon {
    position: absolute;
    left: -13px;
    top: -13px;
    width: 26px;
    height: 26px;
    display: grid;
    place-items: center;
    border: 1px solid #e5e7eb;
    border-radius: 50%;
    background: #24352b;
    font-size: 17px;
  }

  &__resource-icon--stone {
    background: #52525b;
  }

  &__resource-icon--ore {
    background: #475569;
  }

  &__resource-icon--gold {
    background: #854d0e;
  }

  &__resource-label,
  &__entity-role {
    position: absolute;
    left: 0;
    top: 14px;
    transform: translateX(-50%);
    white-space: nowrap;
    padding: 2px 4px;
    border-radius: 3px;
    background: #172033;
    color: #fff;
    font-size: 10px;
    pointer-events: none;
  }

  &__entity-role {
    top: 6px;
  }

  &__paths-layer {
    position: absolute;
    inset: 0;
    z-index: 1;
    overflow: visible;
    pointer-events: none;
  }

  &__marker {
    position: absolute;
    width: 20px;
    height: 10px;
    border: 2px solid var(--ui-positive);
    border-radius: 50%;
    animation: marker-fade 0.9s ease-out forwards;
    transform: translate(-50%, -50%);
  }

  &__building-preview {
    position: absolute;
    z-index: 3;
    box-sizing: border-box;
    clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%);
    opacity: 0.72;
    transform: translate(-50%, -50%);
  }

  &__building-preview.viewport__building-preview--valid {
    outline: 2px solid var(--ui-success-text);
    background: rgb(34 197 94 / 55%);
  }

  &__building-preview.viewport__building-preview--invalid {
    outline: 2px solid var(--ui-danger-text);
    background: rgb(239 68 68 / 60%);
  }

  &__combat-visual {
    position: absolute;
    z-index: 1;
    pointer-events: none;
  }

  &__combat-visual.viewport__combat-visual--hit,
  &__combat-visual.viewport__combat-visual--projectile {
    z-index: 5;
  }

  &__combat-visual--projectile,
  &__projectile {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: visible;
    pointer-events: none;
  }

  &__rally-point {
    position: absolute;
    z-index: 3;
    width: 28px;
    height: 38px;
    pointer-events: none;
    transform: translate(-10px, -34px);
  }

  &__entity {
    position: absolute;
    z-index: 2;
    width: 0;
    height: 0;
  }

  &__health {
    position: absolute;
    top: -48px;
    left: -18px;
    width: 36px;
    height: 4px;
    overflow: hidden;
    border: 1px solid var(--ui-text-muted);
    border-radius: 3px;
    background: #172033;
  }

  &__health > div {
    height: 100%;
  }

  &__health--building {
    top: -72px;
  }

  &__selection-box {
    position: absolute;
    z-index: 100;
    border: 1px solid var(--ui-selection);
    background-color: rgb(59 130 246 / 25%);
    pointer-events: none;
  }
}

@keyframes marker-fade {
  from {
    opacity: 1;
    transform: translate(-50%, -50%) scale(1);
  }

  to {
    opacity: 0;
    transform: translate(-50%, -50%) scale(2.6);
  }
}
</style>
