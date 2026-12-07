<template>
  <header class="hud-bar">
    <div class="stats">
      <span>
        Камера:
        <strong>({{ cameraWorld.x }}, {{ cameraWorld.y }})</strong>
      </span>
      <span>Зум: <strong>{{ game.zoomDisplay.value }}x</strong></span>
      <span>Сущностей: <strong>{{ game.entityCount.value }}</strong></span>
    </div>

    <div class="resource-stocks">
      <div
        v-for="faction in game.factions.value"
        :key="faction.id"
        class="faction-resources"
      >
        <strong :style="{ color: faction.color }">
          {{ faction.name }}
        </strong>

        <span
          v-for="resource in resourceTypes"
          :key="resource"
          class="resource-item"
        >
          {{ resourceIcons[resource] }}
          {{ RESOURCE_NAMES[resource] }}:
          <strong>
            {{ game.nationResourceStocks.value[faction.id]?.[resource] ?? 0 }}
          </strong>
        </span>
      </div>
    </div>

    <div
      v-if="selectedWorkers.length"
      class="worker-info"
    >
      <div
        v-for="worker in selectedWorkers"
        :key="worker.id"
        class="worker-row"
      >
        <strong>Рабочий</strong>

        <span>{{ game.unitStatus(worker) }}</span>

        <span>
          Груз:
          {{
            worker.worker.cargo.resourceType
              ? RESOURCE_NAMES[worker.worker.cargo.resourceType]
              : 'Пусто'
          }}
          {{ worker.worker.cargo.amount }}/{{ WORKER_CARGO_CAPACITY }}
        </span>
      </div>
    </div>

    <div class="actions">
      <template v-if="game.selectedBuilding.value">
        <span class="spawn-label">{{ producerLabel }}</span>

        <select
          v-if="game.selectedBuilding.value.spawnType !== 'water'"
          :value="game.spawnWeapon.value"
          aria-label="Тип бойца"
          @change="changeWeapon"
        >
          <option
            v-for="weapon in LAND_WEAPONS"
            :key="weapon"
            :value="weapon"
          >
            {{ WEAPONS[weapon].name }}
          </option>
        </select>

        <button
          class="btn-reset"
          type="button"
          :disabled="ordersBlocked || game.selectedProducerCount.value >= game.PRODUCER_LIMIT"
          @click="game.spawnUnit()"
        >
          {{ spawnButtonLabel }}
        </button>

        <button
          v-if="game.selectedBuilding.value.spawnType !== 'water'"
          class="btn-reset"
          type="button"
          :disabled="ordersBlocked || game.selectedProducerCount.value >= game.PRODUCER_LIMIT"
          @click="game.spawnWorker()"
        >
          Нанять рабочего
        </button>
      </template>

      <span v-else class="spawn-label">
        Выберите здание для спавна
      </span>

      <span role="status">{{ game.spawnMessage.value }}</span>

      <button
        v-if="game.selectedBoat.value"
        class="btn-reset"
        type="button"
        :disabled="ordersBlocked || !game.passengerCount.value"
        :title="tooltips.disembark"
        @click="game.disembarkSelected"
      >
        Высадить ({{ game.passengerCount.value }}/{{ game.BOAT_CAPACITY }})
      </button>

      <button
        class="btn-reset"
        type="button"
        :disabled="ordersBlocked"
        :title="tooltips.hold"
        @click="game.holdSelected"
      >
        Держать позицию
      </button>

      <button
        class="btn-reset"
        type="button"
        :aria-pressed="game.looseFormation.value"
        @click="toggleLooseFormation"
      >
        {{ formationLabel }}
      </button>

      <button
        class="btn-reset"
        type="button"
        :disabled="ordersBlocked"
        :title="tooltips.heal"
        @click="game.healSelected"
      >
        Выпить лекарство
      </button>

      <span class="heal-message" role="status">
        {{ game.healMessage.value }}
      </span>

      <button
        class="btn-reset"
        type="button"
        title="Следующий приказ движения будет с атакой"
        :aria-pressed="game.attackMoveMode.value"
        :class="{ 'mode-active': game.attackMoveMode.value }"
        @click="toggleAttackMove"
      >
        Идти с атакой
      </button>

      <BuildingPanel
        :building-types="buildingTypes"
        :is-open="isBuildMenuOpen"
        :selected-type="selectedBuildingType"
        :orders-blocked="ordersBlocked"
        @toggle="emit('toggle-build-menu')"
        @select="emit('select-building', $event)"
      />

      <button
        class="btn-reset"
        type="button"
        @click="game.resetCamera"
      >
        Центр
      </button>
    </div>

    <div class="hints">
      <span>{{ buildHint }}</span> ·

      <span>
        ПКМ по своей лодке — Посадка ·
        ПКМ со зданием — Точка сбора
      </span> ·

      <span>Зажать ЛКМ — Рамка</span> ·

      <span>
        ПКМ — Идти / атаковать · Ctrl+ПКМ — Идти с атакой
      </span> ·

      <span>Shift + ПКМ — Очередь</span> ·

      <span>Суша / вода — разные юниты</span> ·

      <span>WASD — Камера</span> ·

      <span class="resource-hint">
        Выберите рабочего и нажмите ПКМ по ресурсу — Добыча
      </span>
    </div>
  </header>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { useRtsGame } from '../../composables/useRtsGame';

import {
  isWorker,
  type BuildingType,
  type ResourceType,
} from '../../game/entities/entities';

import type { WeaponType } from '../../game/combat/weapons';
import { LAND_WEAPONS, WEAPONS } from '../../game/combat/weapons';

import { RESOURCE_NAMES } from '../../game/resources/resources';

import {
  WORKER_CARGO_CAPACITY,
} from '../../game/entities/unitTypes';

import BuildingPanel from './BuildingPanel.vue';

type RtsGame = ReturnType<typeof useRtsGame>;

const props = defineProps<{
  game: RtsGame;
  buildingTypes: readonly BuildingType[];
  isBuildMenuOpen: boolean;
  selectedBuildingType: BuildingType | null;
}>();

const emit = defineEmits<{
  'toggle-build-menu': [];
  'select-building': [type: BuildingType];
}>();

const cameraWorld = computed(() => props.game.cameraWorld.value);

const resourceTypes: readonly ResourceType[] = [
  'wood',
  'stone',
  'ore',
  'gold',
];

const resourceIcons: Record<ResourceType, string> = {
  wood: '🌲',
  stone: '🪨',
  ore: '⛏',
  gold: '🟡',
};

const selectedWorkers = computed(() =>
  props.game.selectedEntities.value.filter(isWorker),
);

const tooltips = {
  disembark: 'Высадка до четырёх бойцов '
    + 'на свободный берег рядом',
  hold: 'Оставаться на месте и атаковать '
    + 'только доступных врагов',
  heal: '35% HP за 2 с. Враги должны быть дальше 3 клеток. '
    + 'Перерыв 12 с.',
};

// Orders are refused while the simulation is frozen, so the buttons say so.
const ordersBlocked = computed(() => !props.game.canCommand.value);

const formationLabel = computed(() =>
  props.game.looseFormation.value
    ? 'Рассыпной строй'
    : 'Обычный строй',
);

const producerLabel = computed(() => {
  const building = props.game.selectedBuilding.value;

  if (!building) return '';

  const name = building.spawnType === 'water'
    ? 'Причал'
    : building.name;

  return `${name} · ${props.game.selectedProducerCount.value}`
    + `/${props.game.PRODUCER_LIMIT}`;
});

const spawnButtonLabel = computed(() =>
  props.game.selectedBuilding.value?.spawnType === 'water'
    ? 'Спустить лодку'
    : 'Нанять бойца',
);

const buildHint = computed(() =>
  props.selectedBuildingType
    ? 'ЛКМ — Построить · ПКМ/Esc — Отмена'
    : 'ЛКМ — Выбрать',
);

const changeWeapon = (event: Event) => {
  const select = event.target as HTMLSelectElement;
  props.game.spawnWeapon.value = select.value as WeaponType;
};

const toggleLooseFormation = () => {
  props.game.looseFormation.value =
    !props.game.looseFormation.value;
};

const toggleAttackMove = () => {
  props.game.attackMoveMode.value =
    !props.game.attackMoveMode.value;
};
</script>

<style scoped>
.hud-bar {
  z-index: 10;
  display: flex;
  flex-shrink: 0;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  min-height: 60px;
  padding: 10px 20px;
  border-bottom: 2px solid #334155;
  background: #1e293b;
  font-size: 14px;
  gap: 10px;
}

.stats,
.actions,
.hints {
  display: flex;
  align-items: center;
  white-space: nowrap;
}

.stats span {
  margin-right: 15px;
}

.actions {
  gap: 8px;
  flex-wrap: wrap;
}

.actions select {
  padding: 5px;
  border: 1px solid #69806b;
  border-radius: 4px;
  background: #34443c;
  color: #e6e9d9;
  font: inherit;
}

.hints {
  color: #94a3b8;
  font-size: 12px;
  gap: 4px;
  flex-wrap: wrap;
  white-space: normal;
}

.spawn-label {
  margin-right: 4px;
  color: #cbd5e1;
  font-size: 13px;
}

.btn-reset {
  width: auto;
  height: 30px;
  padding: 0 12px;
  border: 2px solid #475569;
  border-radius: 4px;
  background: #475569;
  color: #fff;
  font: inherit;
  font-weight: bold;
  cursor: pointer;
}

.btn-reset:hover {
  border-color: #f8fafc;
  background: #334155;
}

.btn-reset:disabled {
  cursor: not-allowed;
  opacity: 0.4;
}

.mode-active {
  background: #166534;
}

.heal-message {
  max-width: 250px;
  color: #86efac;
  font-size: 11px;
  white-space: normal;
}

.resource-stocks {
  display: flex;
  flex-wrap: wrap;
  width: 100%;
  gap: 8px;
}

.faction-resources {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  padding: 6px 12px;
  border: 1px solid #475569;
  border-radius: 5px;
  background: #0f172a;
  color: #e2e8f0;
  font-size: 13px;
}

.resource-item {
  white-space: nowrap;
}

.worker-info {
  display: flex;
  flex-wrap: wrap;
  width: 100%;
  max-height: 100px;
  overflow-y: auto;
  gap: 8px;
}

.worker-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  padding: 6px 12px;
  border: 1px solid #475569;
  border-radius: 5px;
  background: #334155;
  color: #e2e8f0;
  font-size: 13px;
}

.resource-hint {
  color: #86efac;
}
</style>
