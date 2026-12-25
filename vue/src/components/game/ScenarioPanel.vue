<template>
  <aside
    class="factions-overlay"
    aria-label="Управление фракциями"
    @mousedown.stop
    @mouseup.stop
    @wheel.stop
  >
    <button
      class="ui-button factions-overlay__factions-toggle"
      :class="{ 'factions-overlay__factions-toggle--open': isOpen }"
      type="button"
      @click="toggleFactions"
    >
      <span class="factions-overlay__toggle-icon">≡</span>
      <span>Фракции ({{ game.factionParticipantCount.value }})</span>
    </button>

    <section v-if="isOpen" class="ui-panel factions-overlay__factions-drawer">
      <div class="factions-overlay__factions-list">
        <div
          v-for="faction in game.factions.value"
          :key="faction.id"
          class="factions-overlay__faction-card"
        >
          <div class="factions-overlay__faction-header">
            <div class="factions-overlay__faction-title">
              <span
                class="ui-owner-dot"
                :style="{ background: faction.color }"
              ></span>

              <strong>{{ faction.name }}</strong>

              <span
                class="factions-overlay__faction-role"
                :class="factionRole(faction.id).className"
              >
                {{ factionRole(faction.id).label }}
              </span>
            </div>

            <span class="factions-overlay__faction-units">
              Юнитов: {{ game.factionUnitCounts.value[faction.id] ?? 0 }}
            </span>
          </div>

          <div class="factions-overlay__faction-resources">
            <span
              v-for="resource in RESOURCE_TYPES"
              :key="resource"
              :title="RESOURCE_NAMES[resource]"
            >
              {{ RESOURCE_ICONS[resource] }}
              {{ game.nationResourceStocks.value[faction.id]?.[resource] ?? 0 }}
            </span>
          </div>

          <div
            v-if="game.gameStatus.value === 'ready'"
            class="factions-overlay__faction-actions"
          >
            <button
              class="ui-button factions-overlay__faction-btn"
              type="button"
              :disabled="!game.canSpawnFactionUnits.value"
              :title="spawnFactionTitle"
              @click="game.spawnFactionUnit(faction.id)"
            >
              + Юнит
            </button>

            <button
              v-if="faction.id !== game.playerFactionId.value"
              class="ui-button factions-overlay__faction-btn"
              type="button"
              :disabled="!game.canConfigureRelations.value"
              title="Настроить исходные отношения"
              @click="toggleFactionRole(faction.id)"
            >
              {{ isRival(faction.id) ? 'Союз' : 'Вражда' }}
            </button>

            <button
              v-if="faction.id !== game.playerFactionId.value"
              class="ui-button factions-overlay__faction-remove"
              type="button"
              aria-label="Удалить фракцию"
              title="Удалить фракцию"
              @click="game.removeFaction(faction.id)"
            >
              ×
            </button>
          </div>

          <div
            v-else-if="faction.id !== game.playerFactionId.value"
            class="factions-overlay__faction-actions"
          >
            <button
              v-if="isRival(faction.id) || isAllied(faction.id)"
              class="ui-button factions-overlay__faction-btn factions-overlay__diplomacy-btn"
              :class="isRival(faction.id) ? 'factions-overlay__diplomacy-btn--alliance' : 'factions-overlay__diplomacy-btn--rivalry'"
              type="button"
              :disabled="!game.canUseDiplomacy.value"
              @click="requestDiplomacy(faction.id)"
            >
              {{ isRival(faction.id) ? 'Предложить союз' : 'Объявить вражду' }}
            </button>
          </div>
        </div>
      </div>

      <div
        v-if="game.diplomacyMessage.value"
        class="factions-overlay__diplomacy-message"
        role="status"
      >
        <strong>Дипломатия</strong>
        <span>{{ game.diplomacyMessage.value }}</span>
      </div>

      <button
        v-if="game.gameStatus.value === 'ready'"
        class="ui-button factions-overlay__add-faction"
        type="button"
        @click="game.addFaction"
      >
        + Добавить фракцию
      </button>
    </section>
  </aside>

  <div
    v-if="statusBanner"
    class="factions-overlay__game-message"
    role="status"
    :class="`factions-overlay__game-message--${game.gameStatus.value}`"
  >
    {{ statusBanner }}
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { useRtsGame } from '../../composables/useRtsGame';
import type { FactionId } from '../../game/nations/types';
import { RESOURCE_NAMES, RESOURCE_ICONS, RESOURCE_TYPES } from '../../game/resources/resources';

type RtsGame = ReturnType<typeof useRtsGame>;

const props = defineProps<{ game: RtsGame }>();

const isOpen = ref(false);
const toggleFactions = () => {
  isOpen.value = !isOpen.value;
};

const spawnFactionTitle = computed(() =>
  props.game.canSpawnFactionUnits.value
    ? 'Добавить юнита на карту до запуска сценария'
    : 'Создание персонажей недоступно',
);

const statusBanner = computed(() =>
  props.game.factionPlacementMessage.value ||
  (props.game.gameStatus.value !== 'running'
    ? props.game.gameMessage.value
    : ''),
);

const relationToPlayer = (factionId: FactionId) =>
  props.game.getRelation(
    props.game.playerFactionId.value,
    factionId,
  );

const isRival = (factionId: FactionId): boolean =>
  relationToPlayer(factionId) === 'rival';

const isAllied = (factionId: FactionId): boolean =>
  relationToPlayer(factionId) === 'allied';

const factionRoles = {
  player: { label: 'Вы', className: 'factions-overlay__faction-role--player' },
  rival: { label: 'Враг', className: 'factions-overlay__faction-role--enemy' },
  allied: { label: 'Союзник', className: 'factions-overlay__faction-role--ally' },
  unknown: { label: 'Неизвестно', className: '' },
};

const factionRole = (id: FactionId) => factionRoles[
  id === props.game.playerFactionId.value
    ? 'player'
    : relationToPlayer(id) ?? 'unknown'
];

const requestDiplomacy = (id: FactionId) =>
  isRival(id)
    ? props.game.proposeAlliance(id)
    : props.game.declareRivalry(id);

const toggleFactionRole = (factionId: FactionId) => {
  props.game.updateFaction(factionId, {
    isEnemy: !isRival(factionId),
  });
};
</script>

<style lang="scss" scoped>
.factions-overlay {
  position: absolute;
  top: 12px;
  bottom: 12px;
  left: 12px;
  z-index: 25;
  align-items: flex-start;
  gap: 8px;
  pointer-events: none;

  &,
  &__factions-drawer,
  &__factions-list,
  &__faction-card,
  &__diplomacy-message {
    display: flex;
    flex-direction: column;
  }

  &__faction-header,
  &__faction-title,
  &__faction-actions {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  &__faction-units,
  &__faction-resources {
    color: var(--ui-text-secondary);
    font-size: 11px;
  }

  &__factions-toggle {
    flex-shrink: 0;
    pointer-events: auto;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 6px 12px;
    border-radius: 7px;
    background: rgb(23 35 52 / 92%);
    font-size: 13px;
    font-weight: 600;
    box-shadow: 0 6px 16px rgb(0 0 0 / 35%);
  }

  &__factions-toggle:hover,
  &__factions-toggle.factions-overlay__factions-toggle--open {
    border-color: var(--ui-accent);
    background: rgb(30 46 68 / 96%);
  }

  &__toggle-icon {
    font-size: 15px;
    line-height: 1;
  }

  &__factions-drawer {
    width: min(310px, calc(100vw - 24px));
    min-height: 0;
    flex: 0 1 auto;
    box-sizing: border-box;
    overflow: hidden;
    gap: 8px;
    padding: 10px;
    background: rgb(23 35 52 / 96%);
    box-shadow: 0 12px 28px rgb(0 0 0 / 48%);
    font-size: 12px;
    pointer-events: auto;
  }

  &__factions-list {
    gap: 8px;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  &__faction-card {
    flex-shrink: 0;
    gap: 6px;
    padding: 8px;
    border: 1px solid var(--ui-border-subtle);
    border-radius: 6px;
    background: var(--ui-panel);
  }

  &__faction-header {
    justify-content: space-between;
  }

  &__faction-title {
    min-width: 0;
    flex-wrap: wrap;
  }

  &__faction-role {
    padding: 1px 6px;
    border-radius: 4px;
    font-size: 11px;
  }

  &__faction-role--player {
    background: rgb(59 130 246 / 25%);
    color: var(--ui-accent);
  }

  &__faction-role--ally {
    background: rgb(34 197 94 / 22%);
    color: var(--ui-success-text);
  }

  &__faction-role--enemy {
    background: rgb(239 68 68 / 22%);
    color: var(--ui-danger-text);
  }

  &__faction-units {
    flex-shrink: 0;
  }

  &__faction-resources {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }

  &__faction-btn,
  &__faction-remove,
  &__add-faction {
    padding: 4px 8px;
  }

  &__faction-remove {
    margin-left: auto;
    color: var(--ui-danger-text);
    font-weight: 700;
  }

  &__add-faction {
    flex-shrink: 0;
    width: 100%;
    border-color: #2563eb;
    background: #1d4ed8;
    font-weight: 600;
  }

  &__faction-btn:hover:not(:disabled) {
    border-color: var(--ui-text-muted);
    background: #3f5069;
  }

  &__diplomacy-btn {
    width: 100%;
    padding: 6px 8px;
  }

  &__diplomacy-btn--alliance {
    border-color: var(--ui-success-bg);
    background: rgb(22 101 52 / 25%);
    color: var(--ui-success-text);
  }

  &__diplomacy-btn--alliance:hover:not(:disabled) {
    border-color: var(--ui-success);
    background: rgb(22 101 52 / 45%);
  }

  &__diplomacy-btn--rivalry {
    border-color: #991b1b;
    background: rgb(153 27 27 / 25%);
    color: var(--ui-danger-text);
  }

  &__diplomacy-btn--rivalry:hover:not(:disabled) {
    border-color: var(--ui-danger-border);
    background: rgb(153 27 27 / 45%);
  }

  &__diplomacy-message {
    flex-shrink: 0;
    gap: 4px;
    padding: 8px;
    border: 1px solid var(--ui-border);
    border-radius: 6px;
    background: rgb(15 23 42 / 80%);
    color: var(--ui-text-secondary);
    line-height: 1.4;
    overflow-wrap: anywhere;
  }

  &__diplomacy-message strong {
    color: var(--ui-accent);
  }

  &__add-faction:hover:not(:disabled) {
    background: #1e40af;
  }

  &__game-message {
    position: absolute;
    top: 12px;
    left: 50%;
    z-index: 24;
    padding: 7px 14px;
    border: 1px solid #64748b;
    border-radius: 7px;
    background: rgb(15 23 42 / 92%);
    color: var(--ui-text);
    font-size: 13px;
    white-space: nowrap;
    pointer-events: none;
    transform: translateX(-50%);
  }

  &__game-message--won {
    border-color: var(--ui-positive);
  }

  &__game-message--lost {
    border-color: var(--ui-negative);
  }

  &__game-message--paused {
    border-color: var(--ui-warning);
  }
}
</style>
