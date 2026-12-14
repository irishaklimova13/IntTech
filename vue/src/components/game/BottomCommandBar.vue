<template>
  <footer
    class="bottom-hud hud-bar"
    aria-label="Командная панель"
    @mousedown.stop
    @mouseup.stop
    @wheel.stop
  >
    <SelectedEntitiesPanel
      :entities="game.selectedEntities.value"
      :unit-status="game.unitStatus"
      :orders-blocked="ordersBlocked"
      :producer-count="game.selectedProducerCount.value"
      :producer-limit="game.PRODUCER_LIMIT"
      @self-destruct="game.selfDestruct"
    />
    <div class="command-center">
      <div class="command-buttons">
        <template v-if="game.selectedBuilding.value">
          <template v-if="game.canControlSelectedBuilding.value">
            <div
              v-if="game.canSpawnCombatFromSelected.value"
              class="recruit-group"
            >
              <select
                v-if="!isWaterProducer"
                class="weapon-select"
                :value="game.spawnWeapon.value"
                aria-label="Тип бойца"
                @change="changeWeapon"
              >
                <option
                  v-for="weapon in game.selectedAllowedWeapons.value"
                  :key="weapon"
                  :value="weapon"
                >
                  {{ WEAPONS[weapon].name }} — {{ formatCost(UNIT_COSTS[weapon]) }}
                </option>
              </select>
              <button
                class="cmd-tile accent"
                type="button"
                :disabled="ordersBlocked || producerAtLimit"
                @click="game.spawnUnit()"
              >
                <span class="cmd-icon">
                  {{ isWaterProducer ? '⛵' : '⚔' }}
                </span>
                <span class="cmd-label">{{ spawnButtonLabel }}</span>
                <small>{{ spawnCost }}</small>
              </button>
            </div>
            <button
              v-if="game.canSpawnWorkerFromSelected.value"
              class="cmd-tile accent"
              type="button"
              :disabled="ordersBlocked || producerAtLimit"
              @click="game.spawnWorker()"
            >
              <span class="cmd-icon">⛏</span>
              <span class="cmd-label">Рабочий</span>
              <small>{{ formatCost(UNIT_COSTS.worker) }}</small>
            </button>
          </template>
          <span v-else class="context-note">
            Чужое здание — найм недоступен
          </span>
        </template>
        <template v-if="hasSelectedCombatUnits">
          <button
            v-for="command in combatCommands"
            :key="command.label"
            class="cmd-tile"
            type="button"
            :class="{ active: command.active }"
            :aria-pressed="command.active"
            :disabled="ordersBlocked && !command.allowPaused"
            :title="command.title"
            @click="command.run()"
          >
            <span class="cmd-icon">{{ command.icon }}</span>
            <span class="cmd-label">{{ command.label }}</span>
          </button>
        </template>
        <button
          v-if="game.selectedBoat.value"
          class="cmd-tile"
          type="button"
          :disabled="ordersBlocked || !game.passengerCount.value"
          title="Высадка до четырёх бойцов на свободный берег рядом"
          @click="game.disembarkSelected"
        >
          <span class="cmd-icon">⚓</span>
          <span class="cmd-label">
            Высадить ({{ game.passengerCount.value }}/{{ game.BOAT_CAPACITY }})
          </span>
        </button>
        <button
          v-if="hasSelectedWorkers && !hasSelectedCombatUnits"
          class="cmd-tile"
          type="button"
          :disabled="ordersBlocked"
          title="Остановить текущее действие"
          @click="game.holdSelected"
        >
          <span class="cmd-icon">■</span>
          <span class="cmd-label">Стоп</span>
        </button>
        <BuildingPanel
          :building-types="buildingTypes"
          :is-open="isBuildMenuOpen"
          :selected-type="selectedBuildingType"
          :orders-blocked="ordersBlocked"
          @toggle="emit('toggle-build-menu')"
          @select="emit('select-building', $event)"
        />
      </div>
      <div v-if="feedbackLine" class="feedback-line" role="status">
        {{ feedbackLine }}
      </div>
    </div>
  <GameMiniMap
    :camera-world="game.cameraWorld.value"
    :entities="game.visibleEntities.value"
    :map="game.map.value"
    :tile-visibility="game.tileVisibility"
    :remembered-buildings="game.rememberedBuildings.value"
    @center="centerCamera"
  />
  </footer>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { UNIT_COSTS, formatCost } from '../../game/resources/costs';
import type { useRtsGame } from '../../composables/useRtsGame';
import { WEAPONS, type WeaponType } from '../../game/combat/weapons';
import { isWorker, type BuildingType } from '../../game/entities/entities';
import { worldToIso } from '../../game/map/iso';
import SelectedEntitiesPanel from '../entities/SelectedEntitiesPanel.vue';
import BuildingPanel from './BuildingPanel.vue';
import GameMiniMap from './GameMiniMap.vue';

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

const ordersBlocked = computed(() => !props.game.canCommand.value);

const combatCommands = computed(() => [
  {
    label: 'В атаку',
    icon: '⚔',
    title: 'Следующий приказ движения будет с атакой',
    active: props.game.attackMoveMode.value,
    run: toggleAttackMove,
  },
  {
    label: 'Держать',
    icon: '🛡',
    title: 'Оставаться на месте и атаковать доступных врагов',
    run: () => props.game.holdSelected(),
  },
  {
    label: 'Лекарство',
    icon: '✚',
    title: '35% HP за 2 с. Враги должны быть дальше 3 клеток. Перерыв 12 с.',
    run: () => props.game.healSelected(),
  },
  {
    label: formationLabel.value,
    icon: '⫶',
    active: props.game.looseFormation.value,
    allowPaused: true,
    run: toggleLooseFormation,
  },
]);

const producerAtLimit = computed(
  () => props.game.selectedProducerCount.value >= props.game.PRODUCER_LIMIT,
);

const hasSelectedWorkers = computed(() =>
  props.game.selectedEntities.value.some(isWorker),
);

const hasSelectedCombatUnits = computed(() =>
  props.game.selectedEntities.value.some(
    (entity) => entity.kind === 'unit' && !isWorker(entity),
  ),
);

const isWaterProducer = computed(() =>
  props.game.selectedBuilding.value?.spawnType === 'water',
);

const spawnButtonLabel = computed(() => isWaterProducer.value ? 'Лодка' : 'Нанять');

const spawnCost = computed(() =>
  formatCost(UNIT_COSTS[isWaterProducer.value ? 'harpoon' : props.game.spawnWeapon.value]),
);

const formationLabel = computed(() =>
  props.game.looseFormation.value ? 'Рассыпной' : 'Обычный',
);

const feedbackLine = computed(() => {
  if (props.game.spawnMessage.value) return props.game.spawnMessage.value;
  if (props.game.economyMessage.value) return props.game.economyMessage.value;
  if (props.selectedBuildingType) {
    return `Строительство: ${props.selectedBuildingType.name} — ЛКМ поставить · ПКМ/Esc отмена`;
  }
  if (props.game.healMessage.value) return props.game.healMessage.value;
  if (hasSelectedWorkers.value && !hasSelectedCombatUnits.value) {
    return 'ПКМ рабочим по ресурсу — начать добычу · ПКМ по карте — движение';
  }
  return '';
});

const changeWeapon = (event: Event) => {
  props.game.spawnWeapon.value = (event.target as HTMLSelectElement).value as WeaponType;
};

const toggleAttackMove = () => {
  props.game.attackMoveMode.value = !props.game.attackMoveMode.value;
};

const toggleLooseFormation = () => {
  props.game.looseFormation.value = !props.game.looseFormation.value;
};

const centerCamera = (worldX: number, worldY: number) => {
  const iso = worldToIso(worldX, worldY);
  props.game.cameraX.value = iso.x;
  props.game.cameraY.value = iso.y;
};
</script>

<style scoped>
.bottom-hud {
  z-index: 25;
  gap: 14px;
  height: 128px;
  padding: 8px 14px;
  border-top: 1px solid #334155;
}

.command-center {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 7px;
}

.command-buttons {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.recruit-group {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 6px;
  border: 1px solid #334155;
  border-radius: 8px;
  background: #1e2d40;
}

.weapon-select,
:deep(.cmd-tile) {
  border: 1px solid #475569;
  background: #2b3d54;
  color: #f8fafc;
  font: inherit;
  font-size: 12px;
}

.weapon-select {
  height: 34px;
  padding: 0 8px;
  border-radius: 5px;
}

:deep(.cmd-tile) {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: 84px;
  height: 62px;
  padding: 6px 10px;
  border-radius: 7px;
  cursor: pointer;
}

:deep(.cmd-tile):hover:not(:disabled) {
  border-color: #93c5fd;
  background: #364b67;
}

:deep(.cmd-tile):disabled {
  cursor: not-allowed;
  opacity: 0.4;
}

.cmd-tile.accent {
  border-color: #3b82f6;
  background: #1e3a5f;
}

.cmd-tile.accent:hover:not(:disabled) {
  background: #254b7a;
}

.cmd-tile.active {
  border-color: #4ade80;
  background: #166534;
}

:deep(.cmd-icon) {
  font-size: 18px;
  line-height: 1;
}

:deep(.cmd-label) {
  font-size: 12px;
  white-space: nowrap;
}

.context-note {
  padding: 6px 10px;
  border: 1px solid #475569;
  border-radius: 6px;
  background: #1e293b;
  color: #94a3b8;
  font-size: 12px;
}

.feedback-line {
  color: #86efac;
  font-size: 11px;
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}
</style>
