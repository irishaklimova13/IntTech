<template>
  <div class="editor-panel">
    <strong>Редактор карты</strong>
    <label>Секций на сторону
      <input
        v-model.number="sections"
        type="number"
        :min="MIN_SECTIONS"
        :max="MAX_SECTIONS"
      />
    </label>
    <button @click="createMap">Новая карта</button>
    <button
      class="editor-panel__tool"
      :class="{ 'editor-panel__tool--active': game.editorTool.value === 'terrain' && game.terrainBrush.value === 'land' }"
      @click="game.selectEditorTerrain('land')"
    >Суша</button>
    <button
      class="editor-panel__tool"
      :class="{ 'editor-panel__tool--active': game.editorTool.value === 'terrain' && game.terrainBrush.value === 'water' }"
      @click="game.selectEditorTerrain('water')"
    >Вода</button>
    <button
      class="editor-panel__tool"
      :class="{ 'editor-panel__tool--active': game.editorTool.value === 'bridge' }"
      @click="game.setEditorTool('bridge')"
    >Мост</button>
    <button
      class="editor-panel__tool"
      :class="{ 'editor-panel__tool--active': game.editorTool.value === 'removeBridge' }"
      @click="game.setEditorTool('removeBridge')"
    >Удалить мост</button>
    <button @click="game.resetCamera()">Центр карты</button>
    <button @click="emit('close')">Стандартная карта</button>
    <span>{{ game.mapTiles.value.length }} клеток</span>

    <select v-model="editorTool">
      <option value="terrain">Местность</option>
      <option value="bridge">Мост</option>
      <option value="removeBridge">Удалить мост</option>
      <option value="unit">Персонажи</option>
      <option value="building">Здания</option>
      <option value="resource">Ресурсы</option>
      <option value="edit">Изменить объект</option>
      <option value="move">Перемещение</option>
      <option value="remove">Удаление</option>
    </select>

    <select v-model="editorFaction">
      <option
        v-for="f in game.factions.value"
        :key="f.id"
        :value="f.id"
      >{{ f.name }}</option>
    </select>
    <button @click="game.editorAddFaction()">Добавить нацию</button>

    <template v-if="selectedFaction">
      <input
        :value="selectedFaction.name"
        @change="renameFaction"
        aria-label="Название нации"
      />
      <label v-if="selectedFaction.id !== game.playerFactionId.value">
        <input
          type="checkbox"
          :checked="selectedFaction.isEnemy"
          @change="changeEnemy"
        />
        Противник
      </label>
    </template>

    <template v-if="game.editorTool.value === 'edit'">
      <label v-if="game.editorSelectedEntity.value">Здоровье
        <input
          type="number"
          min="1"
          :max="game.editorSelectedEntity.value.maxHealth"
          :value="game.editorSelectedEntity.value.health"
          @change="game.editorUpdateHealth(readNumber($event))"
        />
        <button @click="game.editorUpdateOwner()">Применить владельца</button>
      </label>
      <label v-if="game.editorSelectedResource.value">Количество
        <input
          type="number"
          min="1"
          :value="game.editorSelectedResource.value.amount"
          @change="game.editorUpdateResource(readNumber($event))"
        />
      </label>
    </template>

    <select v-if="game.editorTool.value === 'unit'" v-model="editorUnit">
      <option value="worker">Рабочий</option>
      <option value="spear">Копейщик</option>
      <option value="bow">Лучник</option>
      <option value="harpoon">Лодка</option>
    </select>

    <select v-if="game.editorTool.value === 'building'" v-model="editorBuilding">
      <option
        v-for="b in BUILDING_TYPES"
        :key="b.id"
        :value="b.id"
      >{{ b.name }}</option>
    </select>

    <template v-if="game.editorTool.value === 'resource'">
      <select v-model="editorResource">
        <option
          v-for="(name, key) in RESOURCE_NAMES"
          :key="key"
          :value="key"
        >{{ name }}</option>
      </select>
      <input
        v-model.number="editorAmount"
        type="number"
        min="1"
      />
    </template>

    <label v-for="(name, key) in RESOURCE_NAMES" :key="key">
      {{ name }}
      <input
        type="number"
        min="0"
        :value="selectedFactionStock?.[key] ?? 0"
        @change="game.editorStock(key, readNumber($event))"
      />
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

    <VictorySettings :game="game" />
    <button @click="game.startScenario()" :disabled="isLoading">Запустить сценарий</button>
    <span>{{ game.editorMessage.value }}</span>
    <span>{{ message || 'ЛКМ — рисовать, средняя кнопка — камера, колесо — масштаб' }}</span>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import VictorySettings from './VictorySettings.vue';
import { BUILDING_TYPES } from '../../game/entities/buildings';
import { RESOURCE_NAMES } from '../../game/resources/resources';
import type { useRtsGame } from '../../composables/useRtsGame';
import {
  MIN_SECTIONS,
  MAX_SECTIONS,
  isValidSectionCount,
} from '../../game/map/mapModel';

const props = defineProps<{ game: ReturnType<typeof useRtsGame> }>();
const emit = defineEmits<{ close: [] }>();

const sections = ref(props.game.map.value.sections);
const scenarioFile = ref<HTMLInputElement | null>(null);
const openScenarioFile = () => scenarioFile.value?.click();
const isLoading = ref(false);
const message = ref('');

const editorTool = computed({ get: () => props.game.editorTool.value, set: props.game.setEditorTool });
const editorFaction = computed({ get: () => props.game.editorFaction.value, set: props.game.setEditorFaction });
const editorUnit = computed({ get: () => props.game.editorUnit.value, set: props.game.setEditorUnit });
const editorBuilding = computed({ get: () => props.game.editorBuilding.value, set: props.game.setEditorBuilding });
const editorResource = computed({ get: () => props.game.editorResource.value, set: props.game.setEditorResource });
const editorAmount = computed({ get: () => props.game.editorAmount.value, set: props.game.setEditorAmount });

const selectedFaction = props.game.editorSelectedFaction;

const selectedFactionStock = computed(() =>
  props.game.nationResourceStocks.value[props.game.editorFaction.value]);

const renameFaction = (event: Event) => {
  const name = (event.target as HTMLInputElement).value.trim();
  if (name) props.game.editorUpdateFaction({ name });
};

const changeEnemy = (event: Event) => {
  props.game.editorUpdateFaction({ isEnemy: (event.target as HTMLInputElement).checked });
};

const readNumber = (event: Event): number =>
  Number((event.target as HTMLInputElement).value);

const createMap = () => {
  if (!isValidSectionCount(sections.value)) {
    message.value = `Введите целое число от ${MIN_SECTIONS} до ${MAX_SECTIONS}.`;
    return;
  }

  if (!window.confirm('Заменить текущую карту?')) return;

  props.game.createCustomScene(sections.value);
  message.value = '';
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
      sections.value = props.game.map.value.sections;
      message.value = '';
    }
  } finally {
    isLoading.value = false;
  }
};
</script>

<style lang="scss" scoped>
.editor-panel {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;

  &__tool--active {
    background: #a7f3d0;
    color: #14532d;
  }
}

input:not([type="checkbox"]) {
  width: 65px;
}

button {
  padding: 6px 10px;
  cursor: pointer;
}
</style>
