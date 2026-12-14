<template>
  <div class="editor-panel">
    <strong>Редактор карты</strong>
    <label>Секций на сторону
      <input v-model.number="sections" type="number" :min="MIN_SECTIONS" :max="MAX_SECTIONS" />
    </label>
    <button @click="createMap">Новая карта</button>
    <button :class="{ active: game.terrainBrush.value === 'land' }"
      @click="selectTerrain('land')">Суша</button>
    <button :class="{ active: game.terrainBrush.value === 'water' }"
      @click="selectTerrain('water')">Вода</button>
    <button @click="game.resetCamera()">Центр карты</button>
    <button @click="emit('close')">Стандартная карта</button>
    <span>{{ game.mapTiles.value.length }} клеток</span>

    <select v-model="game.editorTool.value" @change="game.editorSelection.value = null">
      <option value="terrain">Местность</option>
      <option value="unit">Персонажи</option>
      <option value="building">Здания</option>
      <option value="resource">Ресурсы</option>
      <option value="edit">Изменить объект</option>
      <option value="move">Перемещение</option>
      <option value="remove">Удаление</option>
    </select>

    <select v-model="game.editorFaction.value">
      <option v-for="f in game.factions.value" :key="f.id" :value="f.id">{{ f.name }}</option>
    </select>
    <button @click="game.editorAddFaction()">Добавить нацию</button>

    <template v-if="selectedFaction">
      <input :value="selectedFaction.name" @change="renameFaction" aria-label="Название нации" />
      <label v-if="selectedFaction.id !== game.playerFactionId.value">
        <input type="checkbox" :checked="selectedFaction.isEnemy" @change="changeEnemy" />
        Противник
      </label>
    </template>

    <template v-if="game.editorTool.value === 'edit'">
      <label v-if="game.editorSelectedEntity.value">Здоровье
        <input type="number" min="1" :max="game.editorSelectedEntity.value.maxHealth"
          :value="game.editorSelectedEntity.value.health" @change="changeHealth" />
        <button @click="applyOwner">Применить владельца</button>
      </label>
      <label v-if="game.editorSelectedResource.value">Количество
        <input type="number" min="1" :value="game.editorSelectedResource.value.amount"
          @change="changeAmount" />
      </label>
    </template>

    <select v-if="game.editorTool.value === 'unit'" v-model="game.editorUnit.value">
      <option value="worker">Рабочий</option>
      <option value="spear">Копейщик</option>
      <option value="bow">Лучник</option>
      <option value="harpoon">Лодка</option>
    </select>

    <select v-if="game.editorTool.value === 'building'" v-model="game.editorBuilding.value">
      <option v-for="b in BUILDING_TYPES" :key="b.id" :value="b.id">{{ b.name }}</option>
    </select>

    <template v-if="game.editorTool.value === 'resource'">
      <select v-model="game.editorResource.value">
        <option v-for="(name, key) in RESOURCE_NAMES" :key="key" :value="key">{{ name }}</option>
      </select>
      <input v-model.number="game.editorAmount.value" type="number" min="1" />
    </template>

    <label v-for="(name, key) in RESOURCE_NAMES" :key="key">
      {{ name }}
      <input type="number" min="0" :value="selectedFactionStock?.[key] ?? 0"
        @change="changeStock(key, $event)" />
    </label>

    <button @click="game.saveScenario()">Сохранить сценарий</button>
    <button @click="openScenarioFile" :disabled="isLoading">Загрузить сценарий</button>

    <input
      ref="scenarioFile"
      type="file"
      accept=".json,application/json"
      hidden
      @change="loadScenarioFile"
    />

    <button @click="game.startScenario()" :disabled="isLoading">Запустить сценарий</button>
    <span>{{ game.editorMessage.value }}</span>
    <span>{{ message || 'ЛКМ — рисовать, средняя кнопка — камера, колесо — масштаб' }}</span>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { BUILDING_TYPES } from '../../game/entities/buildings';
import { RESOURCE_NAMES } from '../../game/resources/resources';
import type { ResourceType, TerrainType } from '../../game/entities/entities';
import type { useRtsGame } from '../../composables/useRtsGame';
import {
  MIN_SECTIONS,
  MAX_SECTIONS,
  SECTION_SIZE,
  isValidSectionCount,
} from '../../game/map/mapModel';

const props = defineProps<{ game: ReturnType<typeof useRtsGame> }>();
const emit = defineEmits<{ close: [] }>();

const sections = ref(
  Math.sqrt(props.game.mapTiles.value.length) / SECTION_SIZE,
);
const scenarioFile = ref<HTMLInputElement | null>(null);
const isLoading = ref(false);
const message = ref('');

const selectedFaction = computed(() => props.game.factions.value.find(
  faction => faction.id === props.game.editorFaction.value));

const selectedFactionStock = computed(() =>
  props.game.nationResourceStocks.value[props.game.editorFaction.value]);

const renameFaction = (event: Event) => {
  const name = (event.target as HTMLInputElement).value.trim();
  if (name) props.game.editorUpdateFaction({ name });
};

const changeEnemy = (event: Event) => {
  props.game.editorUpdateFaction({ isEnemy: (event.target as HTMLInputElement).checked });
};

const changeHealth = (event: Event) => {
  props.game.editorUpdateHealth(Number((event.target as HTMLInputElement).value));
};

const applyOwner = () => {
  props.game.editorUpdateOwner();
};

const changeAmount = (event: Event) => {
  props.game.editorUpdateResource(Number((event.target as HTMLInputElement).value));
};

const selectTerrain = (terrain: TerrainType) => {
  props.game.editorTool.value = 'terrain';
  props.game.terrainBrush.value = terrain;
};

const changeStock = (type: ResourceType, event: Event) => {
  props.game.editorStock(type, Number((event.target as HTMLInputElement).value));
};

const createMap = () => {
  if (!isValidSectionCount(sections.value)) {
    message.value = `Введите целое число от ${MIN_SECTIONS} до ${MAX_SECTIONS}.`;
    return;
  }

  if (!window.confirm('Заменить текущую карту?')) return;

  props.game.createCustomScene(sections.value);
  message.value = '';
};

const openScenarioFile = () => {
  scenarioFile.value?.click();
};

const loadScenarioFile = async (event: Event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];

  input.value = '';

  if (!file || isLoading.value) return;
  if (!window.confirm('Заменить текущую карту сохранённым сценарием?')) return;

  isLoading.value = true;

  try {
    const loaded = await props.game.loadScenario(file);

    if (loaded) {
      sections.value = Math.sqrt(props.game.mapTiles.value.length) / SECTION_SIZE;
      message.value = '';
    }
  } finally {
    isLoading.value = false;
  }
};
</script>

<style scoped>
.editor-panel { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
input { width: 65px; }
button { padding: 6px 10px; cursor: pointer; }
.active { background: #a7f3d0; color: #14532d; }
</style>