<template>
  <aside
    class="factions-overlay"
    aria-label="Управление фракциями"
    @mousedown.stop
    @mouseup.stop
    @wheel.stop
  >
    <button
      class="factions-toggle"
      :class="{ open: isOpen }"
      type="button"
      @click="isOpen = !isOpen"
    >
      <span class="toggle-icon">≡</span>
      <span>Фракции ({{ game.factionParticipantCount.value }})</span>
    </button>

    <section v-if="isOpen" class="factions-drawer">
      <div class="factions-list">
        <div
          v-for="faction in game.factions.value"
          :key="faction.id"
          class="faction-card"
        >
          <div class="faction-header">
            <div class="faction-title">
              <span
                class="faction-dot"
                :style="{ background: faction.color }"
              ></span>

              <strong>{{ faction.name }}</strong>

              <span
                class="faction-role"
                :class="factionRole(faction.id).className"
              >
                {{ factionRole(faction.id).label }}
              </span>
            </div>

            <span class="faction-units">
              Юнитов: {{ game.factionUnitCounts.value[faction.id] ?? 0 }}
            </span>
          </div>

          <div class="faction-resources">
            <span
              v-for="resource in resourceTypes"
              :key="resource"
              :title="RESOURCE_NAMES[resource]"
            >
              {{ resourceIcons[resource] }}
              {{ game.nationResourceStocks.value[faction.id]?.[resource] ?? 0 }}
            </span>
          </div>

          <div
            v-if="game.gameStatus.value === 'ready'"
            class="faction-actions"
          >
            <button
              class="faction-btn"
              type="button"
              :disabled="!game.canSpawnFactionUnits.value"
              :title="spawnFactionTitle"
              @click="game.spawnFactionUnit(faction.id)"
            >
              + Юнит
            </button>

            <button
              v-if="faction.id !== game.playerFactionId.value"
              class="faction-btn"
              type="button"
              :disabled="!game.canConfigureRelations.value"
              title="Настроить исходные отношения"
              @click="toggleFactionRole(faction.id)"
            >
              {{ isRival(faction.id) ? 'Союз' : 'Вражда' }}
            </button>

            <button
              v-if="faction.id !== game.playerFactionId.value"
              class="faction-remove"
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
            class="faction-actions"
          >
            <button
              v-if="isRival(faction.id) || isAllied(faction.id)"
              class="faction-btn diplomacy-btn"
              :class="isRival(faction.id) ? 'alliance-btn' : 'rivalry-btn'"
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
        class="diplomacy-message"
        role="status"
      >
        <strong>Дипломатия</strong>
        <span>{{ game.diplomacyMessage.value }}</span>
      </div>

      <button
        v-if="game.gameStatus.value === 'ready'"
        class="add-faction"
        type="button"
        @click="game.addFaction"
      >
        + Добавить фракцию
      </button>
    </section>
  </aside>

  <div
    v-if="statusBanner"
    class="game-message"
    role="status"
    :class="`message-${game.gameStatus.value}`"
  >
    {{ statusBanner }}
  </div>

  <section
    v-if="game.isGameOver.value"
    class="session-statistics"
    aria-label="Статистика сеанса"
  >
    <h2>Статистика сеанса</h2>
    <div
      v-for="faction in game.factions.value"
      :key="faction.id"
      class="statistics-faction"
    >
      <strong>{{ faction.name }}</strong>
      <div
        v-for="resource in resourceTypes"
        :key="resource"
      >
        {{ RESOURCE_NAMES[resource] }}:
        {{ game.gatheredResources.value[faction.id]?.[resource] ?? 0 }}
      </div>
      <div>
        Уничтожено персонажей: {{ game.destroyedObjects.value[faction.id]?.units ?? 0 }}
      </div>
      <div>
        Уничтожено зданий: {{ game.destroyedObjects.value[faction.id]?.buildings ?? 0 }}
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { useRtsGame } from '../../composables/useRtsGame';
import type { ResourceType } from '../../game/entities/entities';
import type { FactionId } from '../../game/nations/types';
import { RESOURCE_NAMES } from '../../game/resources/resources';

type RtsGame = ReturnType<typeof useRtsGame>;

const props = defineProps<{ game: RtsGame }>();

const isOpen = ref(false);

const resourceTypes = Object.keys(RESOURCE_NAMES) as ResourceType[];

const resourceIcons: Record<ResourceType, string> = {
  wood: '🌲',
  stone: '🪨',
  ore: '⛏',
  gold: '🟡',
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
  player: { label: 'Вы', className: 'role-player' },
  rival: { label: 'Враг', className: 'role-enemy' },
  allied: { label: 'Союзник', className: 'role-ally' },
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

<style scoped>
.factions-overlay,
.factions-drawer,
.factions-list,
.faction-card,
.diplomacy-message {
  display: flex;
  flex-direction: column;
}

.faction-header,
.faction-title,
.faction-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.faction-units,
.faction-resources {
  color: #cbd5e1;
  font-size: 11px;
}

.factions-overlay {
  position: absolute;
  top: 12px;
  bottom: 12px;
  left: 12px;
  z-index: 25;
  align-items: flex-start;
  gap: 8px;
  pointer-events: none;
}

.factions-toggle {
  flex-shrink: 0;
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border: 1px solid #475569;
  border-radius: 7px;
  background: rgba(23, 35, 52, 0.92);
  color: #f8fafc;
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.35);
  cursor: pointer;
}

.factions-toggle:hover,
.factions-toggle.open {
  border-color: #93c5fd;
  background: rgba(30, 46, 68, 0.96);
}

.toggle-icon {
  font-size: 15px;
  line-height: 1;
}

.factions-drawer {
  width: 310px;
  min-height: 0;
  flex: 0 1 auto;
  box-sizing: border-box;
  overflow: hidden;
  gap: 8px;
  padding: 10px;
  border: 1px solid #475569;
  border-radius: 8px;
  background: rgba(23, 35, 52, 0.96);
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.48);
  font-size: 12px;
  pointer-events: auto;
}

.factions-list {
  gap: 8px;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.faction-card {
  flex-shrink: 0;
  gap: 6px;
  padding: 8px;
  border: 1px solid #334155;
  border-radius: 6px;
  background: #1e2d40;
}

.faction-header {
  justify-content: space-between;
}

.faction-title {
  min-width: 0;
  flex-wrap: wrap;
}

.faction-dot {
  display: inline-block;
  flex-shrink: 0;
  width: 9px;
  height: 9px;
  border-radius: 50%;
}

.faction-role {
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 11px;
}

.role-player {
  background: rgba(59, 130, 246, 0.25);
  color: #93c5fd;
}

.role-ally {
  background: rgba(34, 197, 94, 0.22);
  color: #86efac;
}

.role-enemy {
  background: rgba(239, 68, 68, 0.22);
  color: #fca5a5;
}

.faction-units {
  flex-shrink: 0;
}

.faction-resources {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.faction-btn,
.faction-remove,
.add-faction {
  padding: 4px 8px;
  border: 1px solid #475569;
  border-radius: 5px;
  background: #334155;
  color: #f8fafc;
  font: inherit;
  cursor: pointer;
}

.faction-btn:hover:not(:disabled) {
  border-color: #94a3b8;
  background: #3f5069;
}

.faction-btn:disabled,
.faction-remove:disabled,
.add-faction:disabled {
  cursor: not-allowed;
  opacity: 0.4;
}

.faction-remove {
  margin-left: auto;
  color: #fca5a5;
  font-weight: 700;
}

.diplomacy-btn {
  width: 100%;
  padding: 6px 8px;
}

.alliance-btn {
  border-color: #166534;
  background: rgba(22, 101, 52, 0.25);
  color: #86efac;
}

.alliance-btn:hover:not(:disabled) {
  border-color: #4ade80;
  background: rgba(22, 101, 52, 0.45);
}

.rivalry-btn {
  border-color: #991b1b;
  background: rgba(153, 27, 27, 0.25);
  color: #fca5a5;
}

.rivalry-btn:hover:not(:disabled) {
  border-color: #f87171;
  background: rgba(153, 27, 27, 0.45);
}

.diplomacy-message {
  flex-shrink: 0;
  gap: 4px;
  padding: 8px;
  border: 1px solid #475569;
  border-radius: 6px;
  background: rgba(15, 23, 42, 0.8);
  color: #cbd5e1;
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.diplomacy-message strong {
  color: #93c5fd;
}

.add-faction {
  flex-shrink: 0;
  width: 100%;
  border-color: #2563eb;
  background: #1d4ed8;
  font-weight: 600;
}

.add-faction:hover:not(:disabled) {
  background: #1e40af;
}

.game-message {
  position: absolute;
  top: 12px;
  left: 50%;
  z-index: 24;
  padding: 7px 14px;
  border: 1px solid #64748b;
  border-radius: 7px;
  background: rgba(15, 23, 42, 0.92);
  color: #f8fafc;
  font-size: 13px;
  white-space: nowrap;
  pointer-events: none;
  transform: translateX(-50%);
}

.session-statistics {
  position: absolute;
  top: 90px;
  right: 20px;
  z-index: 20;
  max-height: 65vh;
  overflow-y: auto;
  padding: 16px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.95);
  color: #f8fafc;
}

.session-statistics h2 {
  margin: 0 0 12px;
  font-size: 18px;
}

.statistics-faction {
  margin-top: 12px;
}

.message-won {
  border-color: #22c55e;
}

.message-lost {
  border-color: #ef4444;
}

.message-paused {
  border-color: #eab308;
}
</style>
