<template>
  <svg
    class="mini-map"
    :viewBox="mapViewBox"
    role="img"
    aria-label="Мини-карта"
    @click="centerCamera"
  >
    <rect v-bind="mapFrame" class="mini-map__map-background" />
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
      class="mini-map__entity-dot"
    />
    <circle
      :cx="cameraWorld.x"
      :cy="cameraWorld.y"
      r="1.2"
      class="mini-map__camera-marker"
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
  const last = props.mapTiles[props.mapTiles.length - 1];
  return {
    minX: first?.x ?? 0,
    maxX: last?.x ?? 0,
    minY: first?.y ?? 0,
    maxY: last?.y ?? 0,
  };
});

const mapFrame = computed(() => {
  const { minX, maxX, minY, maxY } = mapBounds.value;
  return { x: minX - 1, y: minY - 1, width: maxX - minX + 2, height: maxY - minY + 2 };
});

const mapViewBox = computed(() => {
  const { x, y, width, height } = mapFrame.value;
  return `${x} ${y} ${width} ${height}`;
});

const tileClass = (tile: MapTile): string[] => {
  const visibility = props.tileVisibility?.(tile.x, tile.y) ?? TileVisibility.Visible;
  const terrain = visibility === TileVisibility.Unknown ? 'unknown' : tile.terrain;
  return [
    'mini-map__tile',
    `mini-map__tile--${terrain}`,
    visibility === TileVisibility.Explored ? 'mini-map__tile--explored' : '',
  ];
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

<style lang="scss" scoped>
.mini-map {
  width: 72px;
  height: 72px;
  flex-shrink: 0;
  border: 2px solid var(--ui-border);
  border-radius: 7px;
  background: #172b27;
  box-shadow: 0 4px 12px rgb(0 0 0 / 35%);
  cursor: pointer;

  @media (min-width: 768px) {
    width: 112px;
    height: 112px;
  }

  &__map-background {
    fill: var(--map-background);
  }

  &__tile--unknown {
    fill: var(--map-unknown);
  }

  &__tile--explored {
    filter: brightness(var(--map-explored-brightness));
  }

  &__tile--land {
    fill: #54744c;
  }

  &__tile--water {
    fill: #397e7e;
  }

  &__entity-dot {
    stroke: var(--ui-deep);
    stroke-width: 0.12;
  }

  &__camera-marker {
    fill: none;
    stroke: var(--ui-text);
    stroke-width: 0.2;
  }
}
</style>
