<template>
  <div class="rts-container">
    <div class="rts-container__editor-switch">
      <button v-if="!game.isEditing.value" @click="openEditor">Редактор карт</button>
      <MapEditor
        v-else
        :game="game"
        @close="confirmStandardMap"
      />
    </div>
    <GameControls v-if="!game.isEditing.value" :game="game" />

    <div class="rts-container__play-area">
      <ScenarioPanel v-if="!game.isEditing.value" :game="game" />
      <GameField
        :game="game"
        :selected-building-type="selectedBuildingType"
        @cancel-building="cancelBuilding"
      />
      <OutcomeDialog
        v-if="game.isGameOver.value"
        :game="game"
        @new-map="confirmNewMap"
        @standard="confirmStandardMap"
      />
    </div>

    <BottomCommandBar
      v-if="!game.isEditing.value"
      :game="game"
      :building-types="BUILDING_TYPES"
      :is-build-menu-open="isBuildMenuOpen"
      :selected-building-type="selectedBuildingType"
      @toggle-build-menu="toggleBuildMenu"
      @select-building="selectBuildingType"
    />
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import MapEditor from '../components/game/MapEditor.vue';
import { useRtsGame } from '../composables/useRtsGame';
import type { BuildingType } from '../game/entities/entities';
import { BUILDING_TYPES } from '../game/entities/buildings';
import BottomCommandBar from '../components/game/BottomCommandBar.vue';
import GameControls from '../components/game/GameControls.vue';
import GameField from '../components/game/GameField.vue';
import OutcomeDialog from '../components/game/OutcomeDialog.vue';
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
  isBuildMenuOpen.value = false;
};
const openEditor = () => {
  cancelBuilding();
  isBuildMenuOpen.value = false;
  game.openEditor();
};

const confirmNewMap = () => {
  if (window.confirm('Заменить текущую карту новой?')) {
    game.createCustomScene(game.map.value.sections);
  }
};

const confirmStandardMap = () => {
  if (window.confirm('Вернуться к стандартной карте? Изменения будут потеряны.')) {
    game.loadStandardScene();
  }
};
</script>

<style lang="scss" scoped>
.rts-container {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100vh;
  overflow: hidden;
  background: #162b27;
  color: var(--ui-text);
  font-family: ui-monospace, Menlo, Consolas, monospace;
  user-select: none;

  &__editor-switch {
    padding: 8px;
    background: #24352b;
  }

  &__play-area {
    position: relative;
    display: flex;
    flex: 1;
    min-height: 0;
    flex-direction: column;
  }
}
</style>
