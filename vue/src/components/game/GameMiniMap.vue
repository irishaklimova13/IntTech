<template>
  <svg
    class="mini-map"
    viewBox="-13 -13 26 26"
    role="img"
    aria-label="Мини-карта"
    @click="centerCamera"
  >
    <rect x="-13" y="-13" width="26" height="26" class="map-background" />
    <rect
      v-for="tile in mapTiles"
      :key="`${tile.x}:${tile.y}`"
      :x="tile.x - 0.5"
      :y="tile.y - 0.5"
      width="1"
      height="1"
      :class="`tile-${tile.terrain}`"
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
import type { Entity } from '../../game/entities/entities';
import type { MapTile } from '../../game/map/terrain';

const props = defineProps<{
  cameraWorld: { x: number; y: number };
  entities: Entity[];
  mapTiles: MapTile[];
}>();

const emit = defineEmits<{
  center: [x: number, y: number];
}>();

const visibleEntities = computed(() => props.entities.filter((entity) =>
  entity.kind !== 'unit' || !entity.transportId));

const centerCamera = (event: MouseEvent) => {
  const target = event.currentTarget as SVGSVGElement;
  const point = target.createSVGPoint();
  point.x = event.clientX;
  point.y = event.clientY;
  const matrix = target.getScreenCTM()?.inverse();
  if (!matrix) return;
  const mapPoint = point.matrixTransform(matrix);
  emit('center', mapPoint.x, mapPoint.y);
};
</script>

<style scoped>
.mini-map {
  position: absolute;
  right: 16px;
  top: 16px;
  z-index: 15;
  width: 156px;
  height: 156px;
  border: 2px solid #64748b;
  border-radius: 6px;
  background: #172b27;
  box-shadow: 0 5px 15px rgba(0, 0, 0, 0.35);
  cursor: pointer;
}

.map-background {
  fill: #203d35;
}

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
