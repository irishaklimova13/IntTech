<template>
  <footer
    class="bottom-hud"
    aria-label="Командная панель"
    @mousedown.stop
    @mouseup.stop
    @wheel.stop
  >
    <SelectedEntitiesPanel
      :entities="game.selectedEntities.value"
      :player-faction-id="game.playerFactionId.value"
      :unit-status="game.unitStatus"
      :orders-blocked="ordersBlocked"
      :producer-count="game.selectedProducerCount.value"
      :producer-limit="game.PRODUCER_LIMIT"
      @self-destruct="game.selfDestruct"
    />

    <div class="bottom-hud__command-center">
      <div class="bottom-hud__command-buttons">
        <template v-if="game.selectedBuilding.value">
          <template v-if="game.canControlSelectedBuilding.value">
            <MarketPanel
              v-if="game.selectedBuilding.value.typeId === 'market'"
              :game="game"
              :market-id="game.selectedBuilding.value.id"
            />
            <div
              v-if="game.canSpawnCombatFromSelected.value"
              class="bottom-hud__recruit-group"
            >
              <select
                v-if="game.selectedBuilding.value.spawnType !== 'water'"
                class="ui-field bottom-hud__weapon-select"
                :value="game.spawnWeapon.value"
                aria-label="Тип бойца"
                @change="changeWeapon"
              >
                <option
                  v-for="weapon in game.selectedAllowedWeapons.value"
                  :key="weapon"
                  :value="weapon"
                >
                  {{ WEAPONS[weapon].name }} ({{
                    WEAPONS[weapon].combatType === 'ranged' ? 'дальний' : 'ближний'
                  }}) — {{ formatCost(UNIT_COSTS[weapon]) }}
                </option>
              </select>

              <button
                class="ui-button command-button command-button--accent"
                type="button"
                :disabled="ordersBlocked || producerAtLimit"
                @click="game.spawnUnit()"
              >
                <span class="command-button__icon">
                  {{ game.selectedBuilding.value.spawnType === 'water' ? '⛵' : '⚔' }}
                </span>
                <span class="command-button__label">{{ spawnButtonLabel }}</span>
                <small>{{ spawnCost }}</small>
              </button>
            </div>

            <button
              v-if="game.canSpawnWorkerFromSelected.value"
              class="ui-button command-button command-button--accent"
              type="button"
              :disabled="ordersBlocked || producerAtLimit"
              @click="game.spawnWorker()"
            >
              <span class="command-button__icon">⛏</span>
              <span class="command-button__label">Рабочий</span>
              <small>{{ formatCost(UNIT_COSTS.worker) }}</small>
            </button>
          </template>

          <span v-else class="bottom-hud__context-note">
            {{ game.selectedBuilding.value.typeId === 'market'
              ? 'Чужой рынок — торговля недоступна'
              : 'Чужое здание — найм недоступен' }}
          </span>
        </template>

        <template v-if="hasSelectedCombatUnits">
          <button
            class="ui-button command-button"
            :class="{ 'command-button--active': game.attackMoveMode.value }"
            type="button"
            :disabled="ordersBlocked"
            title="Следующий приказ движения будет с атакой"
            :aria-pressed="game.attackMoveMode.value"
            @click="game.toggleAttackMove"
          >
            <span class="command-button__icon">⚔</span>
            <span class="command-button__label">В атаку</span>
          </button>

          <button
            class="ui-button command-button"
            type="button"
            :disabled="ordersBlocked"
            title="Оставаться на месте и атаковать доступных врагов"
            @click="game.holdSelected"
          >
            <span class="command-button__icon">🛡</span>
            <span class="command-button__label">Держать</span>
          </button>

          <button
            class="ui-button command-button"
            type="button"
            :disabled="ordersBlocked"
            title="35% HP за 2 с. Враги должны быть дальше 3 клеток. Перерыв 12 с."
            @click="game.healSelected"
          >
            <span class="command-button__icon">✚</span>
            <span class="command-button__label">Лекарство</span>
          </button>

          <button
            class="ui-button command-button"
            :class="{ 'command-button--active': game.looseFormation.value }"
            type="button"
            :aria-pressed="game.looseFormation.value"
            @click="game.toggleLooseFormation"
          >
            <span class="command-button__icon">⫶</span>
            <span class="command-button__label">{{ formationLabel }}</span>
          </button>
        </template>

        <button
          v-if="game.selectedBoat.value"
          class="ui-button command-button"
          type="button"
          :disabled="ordersBlocked || !game.passengerCount.value"
          title="Высадка до четырёх бойцов на свободный берег рядом"
          @click="game.disembarkSelected"
        >
          <span class="command-button__icon">⚓</span>
          <span class="command-button__label">
            Высадить ({{ game.passengerCount.value }}/{{ game.BOAT_CAPACITY }})
          </span>
        </button>

        <button
          v-if="hasWorkerCargo"
          class="ui-button command-button"
          type="button"
          :disabled="ordersBlocked"
          title="Досрочно отнести собранные ресурсы на склад"
          @click="game.deliverSelected"
        >
          <span class="command-button__icon">↪</span>
          <span class="command-button__label">На склад</span>
        </button>

        <button
          v-if="hasSelectedWorkers && !hasSelectedCombatUnits"
          class="ui-button command-button"
          type="button"
          :disabled="ordersBlocked"
          title="Остановить текущее действие"
          @click="game.holdSelected"
        >
          <span class="command-button__icon">■</span>
          <span class="command-button__label">Стоп</span>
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

      <div
        v-if="feedbackLine"
        class="bottom-hud__feedback-line"
        role="status"
      >
        {{ feedbackLine }}
      </div>
    </div>

  <GameMiniMap
    :camera-world="game.cameraWorld.value"
    :entities="game.visibleEntities.value"
    :map-tiles="game.mapTiles.value"
    :tile-visibility="game.tileVisibility"
    :remembered-buildings="game.rememberedBuildings.value"
    @center="game.centerCamera"
  />

  </footer>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { UNIT_COSTS, formatCost } from '../../game/resources/costs';
import type { useRtsGame } from '../../composables/useRtsGame';
import { WEAPONS, type WeaponType } from '../../game/combat/weapons';
import { isWorker, type BuildingType } from '../../game/entities/entities';
import SelectedEntitiesPanel from '../entities/SelectedEntitiesPanel.vue';
import BuildingPanel from './BuildingPanel.vue';
import GameMiniMap from './GameMiniMap.vue';
import MarketPanel from './MarketPanel.vue';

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

const producerAtLimit = computed(
  () => props.game.selectedProducerCount.value >= props.game.PRODUCER_LIMIT,
);

const hasSelectedWorkers = computed(() =>
  props.game.selectedEntities.value.some(isWorker),
);

const hasWorkerCargo = computed(() => props.game.selectedEntities.value.some(entity =>
  isWorker(entity) && entity.factionId === props.game.playerFactionId.value &&
  entity.worker.cargo.amount > 0 && !entity.transportId,
));

const hasSelectedCombatUnits = computed(() =>
  props.game.selectedEntities.value.some(
    (entity) => entity.kind === 'unit' && !isWorker(entity),
  ),
);

const spawnButtonLabel = computed(() =>
  props.game.selectedBuilding.value?.spawnType === 'water'
    ? 'Лодка'
    : 'Нанять',
);

const spawnCost = computed(() => {
  const weapon = props.game.selectedBuilding.value?.spawnType === 'water'
    ? 'harpoon'
    : props.game.spawnWeapon.value;
  return formatCost(UNIT_COSTS[weapon]);
});

const formationLabel = computed(() =>
  props.game.looseFormation.value ? 'Рассыпной' : 'Обычный',
);

const feedbackLine = computed(() => {
  if (props.game.spawnMessage.value) return props.game.spawnMessage.value;
  if (props.game.economyMessage.value) return props.game.economyMessage.value;
  if (props.selectedBuildingType) {
    return `Строительство: ${props.selectedBuildingType.name} — ЛКМ поставить · ПКМ/Esc отмена`;
  }
  if (props.game.healMessage.value) {
    return props.game.healMessage.value;
  }
  if (hasSelectedWorkers.value && !hasSelectedCombatUnits.value) {
    return 'ПКМ рабочим по ресурсу — начать добычу · ПКМ по карте — движение';
  }
  return '';
});

const changeWeapon = (event: Event) => {
  const select = event.target as HTMLSelectElement;
  props.game.setSpawnWeapon(select.value as WeaponType);
};

</script>

<style lang="scss" scoped>
.bottom-hud {
  position: relative;
  z-index: 25;
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
  padding: 6px 8px;
  border-top: 1px solid var(--ui-border-subtle);
  background: var(--ui-hud);
  color: var(--ui-text);

  @media (min-width: 768px) {
    flex-wrap: nowrap;
    gap: 14px;
    height: 128px;
    padding: 8px 14px;
  }

  &__command-center {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 7px;
  }

  &__command-buttons {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 4px;

    @media (min-width: 768px) {
      gap: 8px;
    }
  }

  &__recruit-group {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 6px;
    border: 1px solid var(--ui-border-subtle);
    border-radius: 8px;
    background: var(--ui-panel);
  }

  &__weapon-select {
    height: 34px;
    padding: 0 8px;
    font-size: 12px;
  }

  &__context-note {
    padding: 6px 10px;
    border: 1px solid var(--ui-border);
    border-radius: 6px;
    background: var(--ui-surface);
    color: var(--ui-text-muted);
    font-size: 12px;
  }

  &__feedback-line {
    color: var(--ui-success-text);
    font-size: 11px;
    text-align: center;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
  }
}

.command-button.command-button--accent {
  border-color: var(--ui-selection);
  background: #1e3a5f;
}

.command-button.command-button--accent:hover:not(:disabled) {
  background: #254b7a;
}

.command-button.command-button--active {
  border-color: var(--ui-success);
  background: var(--ui-success-bg);
}
</style>
