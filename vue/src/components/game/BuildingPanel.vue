<template>
  <div class="build-menu">
    <button
      class="ui-button command-button build-menu__btn-build"
      :class="{ 'build-menu__btn-build--active': isOpen }"
      type="button"
      :disabled="ordersBlocked"
      @click="emit('toggle')"
    >
      <span class="command-button__icon">⌂</span>
      <span class="command-button__label">Строить</span>
    </button>

    <div v-if="isOpen" class="ui-panel build-menu__build-options">
      <div class="build-menu__build-header">Выберите здание</div>
      <button
        class="ui-button build-menu__build-option"
        v-for="type in buildingTypes"
        :key="type.id"
        type="button"
        :class="{ 'build-menu__build-option--selected': selectedType?.id === type.id }"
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

<style lang="scss" scoped>
.build-menu {
  position: relative;

  &__btn-build.build-menu__btn-build--active {
    border-color: #5eead4;
    background: var(--ui-action-hover);
  }

  &__build-options {
    position: absolute;
    bottom: calc(100% + 10px);
    left: 50%;
    z-index: 40;
    min-width: 205px;
    padding: 8px;
    box-shadow: 0 -10px 26px rgb(0 0 0 / 45%);
    transform: translateX(-50%);
  }

  &__build-header {
    margin-bottom: 6px;
    padding: 0 2px;
    color: var(--ui-text-muted);
    font-size: 11px;
    font-weight: 600;
  }

  &__build-option {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    height: 32px;
    margin: 3px 0;
    padding: 0 9px;
    color: var(--ui-text-soft);
    font-size: 12px;
  }

  &__build-option:disabled {
    opacity: 0.45;
  }

  &__build-option:hover:not(:disabled) {
    border-color: var(--ui-accent);
    background: #3f5169;
  }

  &__build-option.build-menu__build-option--selected {
    border-color: var(--ui-success);
    background: var(--ui-success-bg);
  }

  &__build-options small {
    color: var(--ui-text-secondary);
  }
}
</style>
