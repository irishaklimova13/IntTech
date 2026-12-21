<template>
  <header class="top-hud">
    <div class="hud-left">
      <div class="player-badge">
        <span
          class="player-dot"
          :style="{ background: playerFaction?.color ?? '#3b82f6' }"
        ></span>
        <strong>{{ playerFaction?.name ?? 'Игрок' }}</strong>
      </div>

      <div class="resource-strip" aria-label="Ресурсы игрока">
        <span
          v-for="resource in resourceTypes"
          :key="resource"
          class="resource-pill"
          :title="RESOURCE_NAMES[resource]"
        >
          <span class="resource-icon">{{ resourceIcons[resource] }}</span>
          <strong>{{ playerResources[resource] ?? 0 }}</strong>
        </span>
      </div>
    </div>

    <div class="hud-right">
      <span
        class="status-chip"
        :class="`status-${game.gameStatus.value}`"
        :title="gameStatusLabel"
      >
        <span class="status-dot"></span>
        <span>{{ scenarioTimeLabel }}</span>
      </span>

      <button
        v-if="canStartScenario"
        class="btn-start"
        type="button"
        @click="game.startScenario"
      >
        {{ startButtonLabel }}
      </button>

      <button
        class="icon-btn"
        type="button"
        :disabled="!canTogglePause"
        :title="pauseButtonTitle"
        :aria-label="pauseButtonTitle"
        @click="game.togglePause"
      >
        {{ game.gameStatus.value === 'paused' ? '▶' : '⏸' }}
      </button>

      <div class="popover-anchor">
        <button
          class="icon-btn"
          :class="{ active: openPopover === 'settings' }"
          type="button"
          title="Камера и параметры"
          aria-label="Камера и параметры"
          @click="togglePopover('settings')"
        >
          ⚙
        </button>

        <div v-if="openPopover === 'settings'" class="hud-popover">
          <div class="popover-title">Камера и сцена</div>
          <div class="meta-row">
            <span>Камера</span>
            <strong>({{ cameraWorld.x }}, {{ cameraWorld.y }})</strong>
          </div>
          <div class="meta-row">
            <span>Зум</span>
            <strong>{{ game.zoomDisplay.value }}x</strong>
          </div>
          <div class="meta-row">
            <span>Сущностей</span>
            <strong>{{ game.entityCount.value }}</strong>
          </div>
          <div class="popover-actions">
            <button
              class="popover-btn"
              type="button"
              :disabled="!canTogglePause"
              @click="game.saveGame"
            >
              Сохранить игру
            </button>
            <label class="popover-btn load-game">
              Загрузить игру
              <input
                type="file"
                accept=".json,application/json"
                @change="loadGameFile"
              >
            </label>
            <button
              class="popover-btn"
              type="button"
              @click="game.resetCamera"
            >
              Центрировать камеру
            </button>
            <button
              class="popover-btn"
              :class="{ pressed: game.looseFormation.value }"
              type="button"
              @click="toggleLooseFormation"
            >
              {{ formationLabel }}
            </button>
          </div>
        </div>
      </div>

      <div class="popover-anchor">
        <button
          class="icon-btn"
          :class="{ active: openPopover === 'help' }"
          type="button"
          title="Управление и подсказки"
          aria-label="Управление и подсказки"
          @click="togglePopover('help')"
        >
          ?
        </button>

        <div v-if="openPopover === 'help'" class="hud-popover help-popover">
          <div class="popover-title">Управление</div>
          <ul class="help-list">
            <li><strong>ЛКМ / рамка</strong> — выбор юнитов и зданий</li>
            <li><strong>ПКМ по карте</strong> — движение</li>
            <li><strong>ПКМ по врагу / зданию</strong> — атака</li>
            <li><strong>Ctrl + ПКМ</strong> — идти с атакой</li>
            <li><strong>Shift + ПКМ</strong> — очередь приказов</li>
            <li><strong>ПКМ рабочим по ресурсу</strong> — добыча</li>
            <li><strong>ПКМ по своей лодке</strong> — посадка</li>
            <li><strong>WASD / колёсико</strong> — камера и масштаб</li>
            <li><strong>Пробел</strong> — пауза / продолжить</li>
          </ul>
        </div>
      </div>
    </div>
  </header>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { useRtsGame } from '../../composables/useRtsGame';
import type { ResourceType } from '../../game/entities/entities';
import { RESOURCE_NAMES, createResourceStock } from '../../game/resources/resources';

type RtsGame = ReturnType<typeof useRtsGame>;

const props = defineProps<{
  game: RtsGame;
}>();

const openPopover = ref<'settings' | 'help' | null>(null);

const togglePopover = (target: 'settings' | 'help') => {
  openPopover.value = openPopover.value === target ? null : target;
};

const resourceTypes: readonly ResourceType[] = ['wood', 'stone', 'ore', 'gold'];

const resourceIcons: Record<ResourceType, string> = {
  wood: '🌲',
  stone: '🪨',
  ore: '⛏',
  gold: '🟡',
};

const statusLabels = {
  ready: 'Ожидание',
  running: 'Игра идёт',
  paused: 'Пауза',
  won: 'Победа',
  lost: 'Поражение',
  draw: 'Ничья',
} as const;

const playerFaction = computed(() =>
  props.game.factions.value.find(
    (faction) => faction.id === props.game.playerFactionId.value,
  ),
);

const playerResources = computed(() => {
  const factionId = props.game.playerFactionId.value;
  return props.game.nationResourceStocks.value[factionId] ?? createResourceStock();
});

const cameraWorld = computed(() => props.game.cameraWorld.value);

const gameStatusLabel = computed(
  () => statusLabels[props.game.gameStatus.value],
);

const scenarioTimeLabel = computed(() => {
  const totalSeconds = Math.floor(props.game.scenarioTime.value);
  const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, '0');
  const seconds = (totalSeconds % 60).toString().padStart(2, '0');
  return `${minutes}:${seconds}`;
});

const canStartScenario = computed(() =>
  props.game.gameStatus.value === 'ready' || props.game.isGameOver.value);

const startButtonLabel = computed(() =>
  props.game.gameStatus.value === 'ready' ? '▶ Старт' : '↻ Заново',
);

const canTogglePause = computed(() => {
  const status = props.game.gameStatus.value;
  return status === 'running' || status === 'paused';
});

const pauseButtonTitle = computed(() =>
  props.game.gameStatus.value === 'paused' ? 'Продолжить (Пробел)' : 'Пауза (Пробел)',
);

const formationLabel = computed(() =>
  props.game.looseFormation.value ? 'Строй: рассыпной' : 'Строй: обычный',
);

const toggleLooseFormation = () => {
  props.game.looseFormation.value = !props.game.looseFormation.value;
};

const loadGameFile = async (event: Event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  if (!window.confirm('Заменить текущую игру сохранённой?')) return;
  await props.game.loadGame(file);
};
</script>

<style scoped>
.top-hud {
  position: relative;
  z-index: 30;
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  height: 44px;
  padding: 0 14px;
  border-bottom: 1px solid #334155;
  background: #172334;
  color: #f8fafc;
  font-size: 13px;
  gap: 12px;
}

.hud-left,
.hud-right {
  display: flex;
  align-items: center;
  gap: 10px;
}

.player-badge {
  display: flex;
  align-items: center;
  gap: 7px;
  padding-right: 10px;
  border-right: 1px solid #334155;
  white-space: nowrap;
}

.player-dot {
  width: 11px;
  height: 11px;
  border-radius: 50%;
  box-shadow: 0 0 0 2px rgba(248, 250, 252, 0.2);
}

.resource-strip {
  display: flex;
  align-items: center;
  gap: 14px;
}

.resource-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: #e2e8f0;
  white-space: nowrap;
}

.resource-icon {
  font-size: 14px;
}

.status-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 9px;
  border: 1px solid #334155;
  border-radius: 6px;
  background: #0f172a;
  color: #e2e8f0;
  font-variant-numeric: tabular-nums;
}

.status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #94a3b8;
}

.status-running .status-dot {
  background: #22c55e;
}

.status-paused .status-dot {
  background: #eab308;
}

.status-won .status-dot {
  background: #4ade80;
}

.status-lost .status-dot {
  background: #ef4444;
}

.btn-start {
  height: 28px;
  padding: 0 11px;
  border: 1px solid #14b8a6;
  border-radius: 6px;
  background: #0f766e;
  color: #f8fafc;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

.btn-start:hover {
  background: #115e59;
}

.icon-btn {
  display: inline-grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border: 1px solid #475569;
  border-radius: 6px;
  background: #243449;
  color: #f8fafc;
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}

.icon-btn:hover:not(:disabled),
.icon-btn.active {
  border-color: #93c5fd;
  background: #334863;
}

.icon-btn:disabled {
  cursor: not-allowed;
  opacity: 0.4;
}

.popover-anchor {
  position: relative;
}

.hud-popover {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  z-index: 40;
  width: 230px;
  padding: 12px;
  border: 1px solid #475569;
  border-radius: 8px;
  background: rgba(23, 35, 52, 0.97);
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.45);
  color: #e2e8f0;
  font-size: 12px;
}

.help-popover {
  width: 290px;
}

.popover-title {
  margin-bottom: 8px;
  color: #f8fafc;
  font-weight: 700;
}

.meta-row {
  display: flex;
  justify-content: space-between;
  padding: 3px 0;
  color: #cbd5e1;
}

.popover-actions {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 10px;
}

.popover-btn {
  padding: 6px 8px;
  border: 1px solid #475569;
  border-radius: 5px;
  background: #334155;
  color: #f8fafc;
  font: inherit;
  cursor: pointer;
}

.popover-btn:hover {
  border-color: #94a3b8;
  background: #3e4f66;
}

.popover-btn:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}

.load-game input {
  display: none;
}

.popover-btn.pressed {
  border-color: #4ade80;
  background: #166534;
}

.help-list {
  margin: 0;
  padding-left: 16px;
  line-height: 1.65;
  color: #cbd5e1;
}

.help-list strong {
  color: #f8fafc;
}
</style>
