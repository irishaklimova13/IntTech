<template>
  <div class="rts-container">
    <GameControls
      :game="game"
      :building-types="BUILDING_TYPES"
      :is-build-menu-open="isBuildMenuOpen"
      :selected-building-type="selectedBuildingType"
      @toggle-build-menu="toggleBuildMenu"
      @select-building="selectBuildingType"
    />
    <ScenarioPanel :game="game" />
    <GameField
      :game="game"
      :selected-building-type="selectedBuildingType"
      @cancel-building="cancelBuilding"
    />
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { useRtsGame } from '../composables/useRtsGame';
import type { BuildingType } from '../game/entities/entities';
import { BUILDING_TYPES } from '../game/entities/buildings';
import GameControls from '../components/game/GameControls.vue';
import GameField from '../components/game/GameField.vue';
import ScenarioPanel from '../components/game/ScenarioPanel.vue';

const game = useRtsGame();
const isBuildMenuOpen = ref(false);
const selectedBuildingType = ref<BuildingType | null>(null);

const cancelBuilding = () => {
  selectedBuildingType.value = null;
};

const toggleBuildMenu = () => {
  isBuildMenuOpen.value = !isBuildMenuOpen.value;
  if (!isBuildMenuOpen.value) cancelBuilding();
};

const selectBuildingType = (type: BuildingType) => {
  selectedBuildingType.value = type;
};
</script>

<style scoped>
.rts-container {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100vh;
  overflow: hidden;
  background: #162b27;
  color: #f8fafc;
  font-family: ui-monospace, Menlo, Consolas, monospace;
  user-select: none;
}
</style>
