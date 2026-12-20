<template>
  <svg
    class="mini-map"
    :viewBox="mapViewBox"
    role="img"
    aria-label="Мини-карта"
    @click="centerCamera"
  >
    <rect
      :x="mapBounds.minX - 1"
      :y="mapBounds.minY - 1"
      :width="mapBounds.maxX - mapBounds.minX + 2"
      :height="mapBounds.maxY - mapBounds.minY + 2"
      class="map-background"
    />
    <rect
      v-for="tile in mapTiles"
      :key="`${tile.x}:${tile.y}`"
      :x="tile.x - 0.5"
      :y="tile.y - 0.5"
      width="1"
      height="1"
      :class="tileClass(tile)"
    />
    <circle
      v-for="building in rememberedBuildings ?? []"
      :key="`memory-${building.id}`"
      :cx="building.x"
      :cy="building.y"
      r="0.65"
      :fill="building.color"
      opacity="0.45"
    />
    <circle
      v-for="entity in visibleEntities"
      :key="entity.id"
      :cx="entity.x"
      :cy="entity.y"
      :r="entity.kind === 'building' ? 0.65 : 0.35"
      :fill="entity.color"
      class="entity-dot"
    />
    <circle
      :cx="cameraWorld.x"
      :cy="cameraWorld.y"
      r="1.2"
      class="camera-marker"
    />
  </svg>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { TileVisibility } from '../../game/map/visibility';
import type { RememberedBuilding } from '../../game/map/mapMemory';
import type { Entity } from '../../game/entities/entities';
import type { MapTile } from '../../game/map/terrain';

const props = defineProps<{
  cameraWorld: { x: number; y: number };
  entities: Entity[];
  mapTiles: MapTile[];
  tileVisibility?: (x: number, y: number) => TileVisibility;
  rememberedBuildings?: RememberedBuilding[];
}>();

const emit = defineEmits<{
  center: [x: number, y: number];
}>();

const mapBounds = computed(() => {
  const first = props.mapTiles[0];
  if (!first) {
    return { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  }

  const bounds = {
    minX: first.x,
    maxX: first.x,
    minY: first.y,
    maxY: first.y,
  };

  for (const tile of props.mapTiles) {
    bounds.minX = Math.min(bounds.minX, tile.x);
    bounds.maxX = Math.max(bounds.maxX, tile.x);
    bounds.minY = Math.min(bounds.minY, tile.y);
    bounds.maxY = Math.max(bounds.maxY, tile.y);
  }

  return bounds;
});

const mapViewBox = computed(() => {
  const { minX, maxX, minY, maxY } = mapBounds.value;
  return `${minX - 1} ${minY - 1} ${maxX - minX + 2} ${maxY - minY + 2}`;
});

const tileClass = (tile: MapTile): string => {
  const visibility = props.tileVisibility?.(tile.x, tile.y) ?? TileVisibility.Visible;
  if (visibility === TileVisibility.Unknown) return 'tile-unknown';
  return `tile-${tile.terrain}${visibility === TileVisibility.Explored ? ' explored' : ''}`;
};

const visibleEntities = computed(() => props.entities.filter((entity) =>
  entity.kind !== 'unit' || !entity.transportId));

const centerCamera = (event: MouseEvent) => {
  if (!props.mapTiles.length) return;
  const target = event.currentTarget as SVGSVGElement;
  const point = target.createSVGPoint();
  point.x = event.clientX;
  point.y = event.clientY;
  const matrix = target.getScreenCTM()?.inverse();
  if (!matrix) return;
  const mapPoint = point.matrixTransform(matrix);
  const { minX, maxX, minY, maxY } = mapBounds.value;
  const x = Math.max(minX, Math.min(maxX, mapPoint.x));
  const y = Math.max(minY, Math.min(maxY, mapPoint.y));
  emit('center', x, y);
};
</script>

<style scoped>
.mini-map {
  width: 112px;
  height: 112px;
  flex-shrink: 0;
  border: 2px solid #475569;
  border-radius: 7px;
  background: #172b27;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35);
  cursor: pointer;
}

.map-background {
  fill: #203d35;
}

.tile-unknown { fill: #16191d; }
.explored { filter: brightness(0.45); }

.tile-land {
  fill: #54744c;
}

.tile-water {
  fill: #397e7e;
}

.entity-dot {
  stroke: #0f172a;
  stroke-width: 0.12;
}

.camera-marker {
  fill: none;
  stroke: #f8fafc;
  stroke-width: 0.2;
}
</style>
