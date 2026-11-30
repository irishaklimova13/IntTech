<template>
  <div class="build-menu">
    <button
      class="btn-build"
      :class="{ active: isOpen }"
      type="button"
      @click="emit('toggle')"
    >
      Строительство
    </button>

    <div v-if="isOpen" class="build-options">
      <button
        v-for="type in buildingTypes"
        :key="type.id"
        type="button"
        :class="{ selected: selectedType?.id === type.id }"
        :disabled="ordersBlocked"
        @click="emit('select', type)"
      >
        <span>{{ type.name }}</span>
        <small>{{ type.sizeTiles }}×{{ type.sizeTiles }}</small>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { BuildingType } from '../../game/entities/entities';

defineProps<{
  buildingTypes: readonly BuildingType[];
  isOpen: boolean;
  selectedType: BuildingType | null;
  ordersBlocked?: boolean;
}>();

const emit = defineEmits<{
  toggle: [];
  select: [type: BuildingType];
}>();
</script>

<style scoped>
.build-menu {
  position: relative;
}

.btn-build {
  width: auto;
  height: 30px;
  padding: 0 10px;
  border: 2px solid #475569;
  border-radius: 4px;
  background: #0f766e;
  color: #f8fafc;
  font: inherit;
  font-weight: bold;
  cursor: pointer;
}

.btn-build:hover {
  border-color: #f8fafc;
  transform: scale(1.15);
}

.btn-build.active {
  border-color: #5eead4;
}

.build-options {
  position: absolute;
  top: 38px;
  left: 50%;
  z-index: 30;
  min-width: 190px;
  padding: 8px;
  border: 1px solid #475569;
  border-radius: 6px;
  background: #1e293b;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.45);
  transform: translateX(-50%);
}

.build-options button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  height: 34px;
  margin: 2px 0;
  padding: 0 9px;
  border: 2px solid #475569;
  border-radius: 4px;
  background: #334155;
  color: #e2e8f0;
  font: inherit;
  cursor: pointer;
}

.build-options button:disabled {
  cursor: not-allowed;
  opacity: .45;
}

.build-options button.selected {
  border-color: #4ade80;
  background: #166534;
}

.build-options small {
  color: #cbd5e1;
}
</style>
