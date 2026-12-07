<template>
  <section class="faction-panel" aria-label="Управление фракциями">
    <strong>Фракции:</strong>
    <span class="faction-participants">
      Участников: {{ game.factionParticipantCount.value }}
    </span>

    <div
      v-for="faction in game.factions.value"
      :key="faction.id"
      class="faction-item"
    >
      <span class="faction-dot" :style="{ background: faction.color }"></span>
      <span>{{ faction.name }}</span>
      <span class="faction-role">
        {{ faction.isEnemy ? 'Враг' : 'Союзник' }}
      </span>
      <span class="faction-count">
        Юнитов: {{ game.factionUnitCounts.value[faction.id] ?? 0 }}
      </span>
      <button
        class="faction-action"
        type="button"
        @click="game.spawnFactionUnit(faction.id)"
      >
        + Юнит
      </button>
      <button
        class="faction-action"
        type="button"
        :disabled="faction.id === game.playerFactionId.value"
        @click="toggleFactionRole(faction.id, faction.isEnemy)"
      >
        {{ faction.isEnemy ? 'Сделать союзником' : 'Сделать врагом' }}
      </button>
      <button
        v-if="faction.id !== game.playerFactionId.value"
        class="faction-remove"
        type="button"
        aria-label="Удалить фракцию"
        @click="game.removeFaction(faction.id)"
      >
        ×
      </button>
    </div>

    <button class="add-faction" type="button" @click="game.addFaction">
      + Добавить фракцию
    </button>
    <span class="scenario-clock">
      {{ gameStatusLabel }} · {{ scenarioTimeLabel }}
    </span>
    <button class="scenario-button" type="button" @click="game.startScenario">
      ▶ Запустить сценарий
    </button>
    <button
      class="scenario-button"
      type="button"
      :disabled="!canTogglePause"
      @click="game.togglePause"
    >
      {{ game.gameStatus.value === 'paused' ? '▶ Продолжить' : '⏸ Пауза' }}
    </button>
  </section>

  <div
    v-if="game.factionPlacementMessage.value ||
      (game.gameStatus.value !== 'running' && game.gameMessage.value)"
    class="game-message"
    role="status"
    :class="`message-${game.gameStatus.value}`"
  >
    {{ game.factionPlacementMessage.value || game.gameMessage.value }}
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { useRtsGame } from '../../composables/useRtsGame';
import type { FactionId } from '../../game/nations/types';

type RtsGame = ReturnType<typeof useRtsGame>;

const props = defineProps<{ game: RtsGame }>();

const statusLabels = {
  ready: 'Ожидание',
  running: 'Игра идёт',
  paused: 'Пауза',
  won: 'Победа',
  lost: 'Поражение',
} as const;

const gameStatusLabel = computed(() =>
  statusLabels[props.game.gameStatus.value]);

const scenarioTimeLabel = computed(() => {
  const totalSeconds = Math.floor(props.game.scenarioTime.value);
  const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, '0');
  const seconds = (totalSeconds % 60).toString().padStart(2, '0');
  return `${minutes}:${seconds}`;
});

const canTogglePause = computed(() => {
  const status = props.game.gameStatus.value;
  return status === 'running' || status === 'paused';
});

const toggleFactionRole = (factionId: FactionId, isEnemy: boolean) => {
  props.game.updateFaction(factionId, { isEnemy: !isEnemy });
};
</script>

<style scoped>
.faction-panel {
  z-index: 8;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  padding: 7px 14px;
  border-bottom: 1px solid #40564c;
  background: #172b27;
  color: #e2e8f0;
  font-size: 12px;
  gap: 7px;
}

.faction-item {
  display: flex;
  align-items: center;
  padding: 3px 6px;
  border-radius: 5px;
  background: #263b34;
  gap: 5px;
}

.faction-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
}

.faction-role,
.scenario-clock {
  color: #b6c8bd;
}

.faction-action,
.faction-remove,
.add-faction,
.scenario-button {
  padding: 4px 7px;
  border: 1px solid #526b5d;
  border-radius: 4px;
  background: #344b40;
  color: #f8fafc;
  font: inherit;
  cursor: pointer;
}

.faction-action:disabled,
.scenario-button:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

.faction-remove {
  color: #fca5a5;
  font-size: 16px;
  line-height: 12px;
}

.add-faction {
  border-color: #2563eb;
  background: #1d4ed8;
}

.scenario-button {
  background: #0f766e;
  font-weight: 600;
}

.game-message {
  position: absolute;
  top: 150px;
  left: 50%;
  z-index: 20;
  padding: 8px 14px;
  border: 1px solid #64748b;
  border-radius: 6px;
  background: rgba(15, 23, 42, 0.9);
  color: #f8fafc;
  font-size: 13px;
  white-space: nowrap;
  pointer-events: none;
  transform: translateX(-50%);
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
