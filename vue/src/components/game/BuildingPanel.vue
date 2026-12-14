<template>
  <div class="build-menu">
    <button
      class="cmd-tile btn-build"
      :class="{ active: isOpen }"
      type="button"
      :disabled="ordersBlocked"
      @click="emit('toggle')"
    >
      <span class="cmd-icon">⌂</span>
      <span class="cmd-label">Строить</span>
    </button>

    <div v-if="isOpen" class="build-options">
      <div class="build-header">Выберите здание</div>
      <button
        v-for="type in buildingTypes"
        :key="type.id"
        type="button"
        :class="{ selected: selectedType?.id === type.id }"
        :disabled="ordersBlocked"
        @click="emit('select', type)"
      >
        <span>{{ type.name }}</span>
        <small>
          {{ type.sizeTiles }}×{{ type.sizeTiles }} · {{ buildingCosts[type.id] }}
        </small>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { BUILDING_COSTS, formatCost } from '../../game/resources/costs';
import type { BuildingType } from '../../game/entities/entities';

const props = defineProps<{
  buildingTypes: readonly BuildingType[];
  isOpen: boolean;
  selectedType: BuildingType | null;
  ordersBlocked?: boolean;
}>();

const buildingCosts = computed(() => Object.fromEntries(
  props.buildingTypes.map(type => [type.id, formatCost(BUILDING_COSTS[type.id] ?? {})]),
));

const emit = defineEmits<{
  toggle: [];
  select: [type: BuildingType];
}>();
</script>

<style scoped>
.build-menu {
  position: relative;
}

.cmd-tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: 84px;
  height: 62px;
  padding: 6px 10px;
  border: 1px solid #475569;
  border-radius: 7px;
  background: #2b3d54;
  color: #f8fafc;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.cmd-tile:hover:not(:disabled) {
  border-color: #93c5fd;
  background: #364b67;
}

.cmd-tile:disabled {
  cursor: not-allowed;
  opacity: 0.4;
}

.btn-build.active {
  border-color: #5eead4;
  background: #115e59;
}

.cmd-icon {
  font-size: 18px;
  line-height: 1;
}

.cmd-label {
  font-size: 12px;
  white-space: nowrap;
}

.build-options {
  position: absolute;
  bottom: calc(100% + 10px);
  left: 50%;
  z-index: 40;
  min-width: 205px;
  padding: 8px;
  border: 1px solid #475569;
  border-radius: 8px;
  background: rgba(23, 35, 52, 0.97);
  box-shadow: 0 -10px 26px rgba(0, 0, 0, 0.45);
  transform: translateX(-50%);
}

.build-header {
  margin-bottom: 6px;
  padding: 0 2px;
  color: #94a3b8;
  font-size: 11px;
  font-weight: 600;
}

.build-options button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  height: 32px;
  margin: 3px 0;
  padding: 0 9px;
  border: 1px solid #475569;
  border-radius: 5px;
  background: #334155;
  color: #e2e8f0;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.build-options button:hover:not(:disabled) {
  border-color: #93c5fd;
  background: #3f5169;
}

.build-options button:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

.build-options button.selected {
  border-color: #4ade80;
  background: #166534;
}

.build-options small {
  color: #cbd5e1;
}
</style>
