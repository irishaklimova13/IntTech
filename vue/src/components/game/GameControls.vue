<template>
  <header class="top-hud">
    <div class="top-hud__hud-left">
      <div class="top-hud__player-badge">
        <span
          class="top-hud__player-dot"
          :style="{ background: playerFaction?.color ?? '#3b82f6' }"
        ></span>
        <strong>{{ playerFaction?.name ?? 'Игрок' }}</strong>
      </div>

      <div class="top-hud__resource-strip" aria-label="Ресурсы игрока">
        <span
          v-for="resource in RESOURCE_TYPES"
          :key="resource"
          class="top-hud__resource-pill"
          :title="RESOURCE_NAMES[resource]"
        >
          <span class="top-hud__resource-icon">{{ RESOURCE_ICONS[resource] }}</span>
          <strong>{{ playerResources[resource] ?? 0 }}</strong>
        </span>
      </div>
    </div>

    <div class="top-hud__hud-right">
      <span
        class="top-hud__status-chip"
        :class="`top-hud__status-chip--${game.gameStatus.value}`"
        :title="gameStatusLabel"
      >
        <span class="top-hud__status-dot"></span>
        <span>{{ scenarioTimeLabel }}</span>
      </span>

      <button
        v-if="game.gameStatus.value === 'ready'"
        class="ui-button ui-button--primary top-hud__btn-start"
        type="button"
        @click="game.startScenario"
      >
        ▶ Старт
      </button>

      <button
        class="ui-button top-hud__icon-btn"
        type="button"
        :disabled="!canTogglePause"
        :title="pauseButtonTitle"
        :aria-label="pauseButtonTitle"
        @click="game.togglePause"
      >
        {{ game.gameStatus.value === 'paused' ? '▶' : '⏸' }}
      </button>

      <div class="top-hud__popover-anchor">
        <button
          class="ui-button top-hud__icon-btn"
          :class="{ 'top-hud__icon-btn--active': openPopover === 'settings' }"
          type="button"
          title="Камера и параметры"
          aria-label="Камера и параметры"
          @click="togglePopover('settings')"
        >
          ⚙
        </button>

        <div v-if="openPopover === 'settings'" class="ui-panel top-hud__hud-popover">
          <div class="top-hud__popover-title">Камера и сцена</div>
          <div class="top-hud__meta-row">
            <span>Камера</span>
            <strong>({{ cameraWorld.x }}, {{ cameraWorld.y }})</strong>
          </div>
          <div class="top-hud__meta-row">
            <span>Зум</span>
            <strong>{{ game.zoomDisplay.value }}x</strong>
          </div>
          <div class="top-hud__meta-row">
            <span>Сущностей</span>
            <strong>{{ game.entityCount.value }}</strong>
          </div>
          <div class="top-hud__popover-actions">
            <VictorySettings v-if="game.gameStatus.value === 'ready'" :game="game" />
            <label>
              <input
                type="checkbox"
                :checked="game.showFog.value"
                @change="game.toggleFog"
              />
              Туман войны
            </label>
            <label>
              Слот
              <select class="ui-field" v-model.number="saveSlot">
                <option
                  v-for="slot in 3"
                  :key="slot"
                  :value="slot"
                >Слот {{ slot }}</option>
              </select>
            </label>
            <button
              class="ui-button ui-button--secondary top-hud__popover-btn"
              type="button"
              :disabled="!canTogglePause"
              @click="saveToSlot"
            >
              Сохранить в слот
            </button>
            <button
              class="ui-button ui-button--secondary top-hud__popover-btn"
              type="button"
              @click="loadFromSlot"
            >
              Загрузить из слота
            </button>
            <p v-if="storageMessage" role="status">{{ storageMessage }}</p>
            <button
              class="ui-button ui-button--secondary top-hud__popover-btn"
              type="button"
              :disabled="!canTogglePause"
              @click="exportGame"
            >
              Скачать файл игры
            </button>
            <label class="ui-button ui-button--secondary top-hud__popover-btn top-hud__load-game">
              Загрузить файл игры
              <input
                type="file"
                accept=".json,application/json"
                @change="loadGameFile"
              >
            </label>
            <button
              class="ui-button ui-button--secondary top-hud__popover-btn"
              type="button"
              @click="game.resetCamera"
            >
              Центрировать камеру
            </button>
            <button
              class="ui-button ui-button--secondary top-hud__popover-btn"
              :class="{ 'top-hud__popover-btn--pressed': game.looseFormation.value }"
              type="button"
              @click="game.toggleLooseFormation"
            >
              {{ formationLabel }}
            </button>
          </div>
        </div>
      </div>

      <div class="top-hud__popover-anchor">
        <button
          class="ui-button top-hud__icon-btn"
          :class="{ 'top-hud__icon-btn--active': openPopover === 'help' }"
          type="button"
          title="Управление и подсказки"
          aria-label="Управление и подсказки"
          @click="togglePopover('help')"
        >
          ?
        </button>

        <div v-if="openPopover === 'help'" class="ui-panel top-hud__hud-popover top-hud__help-popover">
          <div class="top-hud__popover-title">Управление</div>
          <ul class="top-hud__help-list">
            <li><strong>ЛКМ / рамка</strong> — выбор юнитов и зданий</li>
            <li><strong>ПКМ по карте</strong> — движение</li>
            <li><strong>ПКМ по врагу / зданию</strong> — атака</li>
            <li><strong>Ctrl + ПКМ</strong> — идти с атакой</li>
            <li><strong>Shift + ПКМ</strong> — очередь приказов</li>
            <li><strong>ПКМ рабочим по ресурсу</strong> — добыча</li>
            <li><strong>На склад</strong> — досрочно доставить груз</li>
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
import VictorySettings from './VictorySettings.vue';
import type { useRtsGame } from '../../composables/useRtsGame';
import {
  RESOURCE_NAMES,
  RESOURCE_ICONS,
  RESOURCE_TYPES,
} from '../../game/resources/resources';

type RtsGame = ReturnType<typeof useRtsGame>;

const props = defineProps<{
  game: RtsGame;
}>();

const openPopover = ref<'settings' | 'help' | null>(null);

const togglePopover = (target: 'settings' | 'help') => {
  openPopover.value = openPopover.value === target ? null : target;
};

const statusLabels = {
  ready: 'Ожидание',
  running: 'Игра идёт',
  paused: 'Пауза',
  won: 'Победа',
  lost: 'Поражение',
  draw: 'Ничья',
} as const;

const playerFaction = props.game.playerFaction;
const playerResources = props.game.playerResources;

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

const saveSlot = ref(1);
const storageMessage = ref('');
const saveToSlot = async () => {
  if (!window.confirm(`Сохранить текущую игру в слот ${saveSlot.value}? Старое сохранение будет заменено.`)) return;
  await props.game.saveGame(saveSlot.value);
  storageMessage.value = props.game.gameMessage.value;
};
const loadFromSlot = async () => {
  if (!window.confirm('Заменить текущую игру сохранённой?')) return;
  await props.game.loadGame(saveSlot.value);
  storageMessage.value = props.game.gameMessage.value;
};
const exportGame = async () => {
  await props.game.saveGame();
  storageMessage.value = props.game.gameMessage.value;
};

const loadGameFile = async (event: Event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  if (!window.confirm('Заменить текущую игру сохранённой?')) return;
  await props.game.loadGame(file);
  storageMessage.value = props.game.gameMessage.value;
};
</script>

<style lang="scss" scoped>
.top-hud {
  position: relative;
  z-index: 30;
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  min-height: 44px;
  flex-wrap: wrap;
  padding: 6px 10px;
  border-bottom: 1px solid var(--ui-border-subtle);
  background: var(--ui-hud);
  color: var(--ui-text);
  font-size: 13px;
  gap: 12px;

  @media (min-width: 768px) {
    height: 44px;
    flex-wrap: nowrap;
    padding: 0 14px;
  }

  &__hud-left,
  &__hud-right {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;

    @media (min-width: 768px) {
      gap: 10px;
      flex-wrap: nowrap;
    }
  }

  &__player-badge {
    display: flex;
    align-items: center;
    gap: 7px;
    padding-right: 10px;
    border-right: 1px solid var(--ui-border-subtle);
    white-space: nowrap;
  }

  &__player-dot {
    width: 11px;
    height: 11px;
    border-radius: 50%;
    box-shadow: 0 0 0 2px rgb(248 250 252 / 20%);
  }

  &__resource-strip {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;

    @media (min-width: 768px) {
      gap: 14px;
      flex-wrap: nowrap;
    }
  }

  &__resource-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: var(--ui-text-soft);
    white-space: nowrap;
  }

  &__resource-icon {
    font-size: 14px;
  }

  &__status-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 9px;
    border: 1px solid var(--ui-border-subtle);
    border-radius: 6px;
    background: var(--ui-deep);
    color: var(--ui-text-soft);
    font-variant-numeric: tabular-nums;
  }

  &__status-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--ui-text-muted);
  }

  &__status-chip--running .top-hud__status-dot {
    background: var(--ui-positive);
  }

  &__status-chip--paused .top-hud__status-dot {
    background: var(--ui-warning);
  }

  &__status-chip--won .top-hud__status-dot {
    background: var(--ui-success);
  }

  &__status-chip--lost .top-hud__status-dot {
    background: var(--ui-negative);
  }

  &__btn-start,
  &__icon-btn {
    height: 28px;
    border-radius: 6px;
  }

  &__btn-start {
    padding: 0 11px;
  }

  &__icon-btn {
    display: inline-grid;
    place-items: center;
    width: 28px;
    background: #243449;
    font-weight: 700;
  }

  &__icon-btn:hover:not(:disabled),
  &__icon-btn.top-hud__icon-btn--active {
    border-color: var(--ui-accent);
    background: #334863;
  }

  &__popover-anchor {
    position: relative;
  }

  &__hud-popover {
    position: absolute;
    top: calc(100% + 8px);
    right: 0;
    z-index: 40;
    width: min(250px, 85vw);
    max-height: 75vh;
    overflow-y: auto;
    padding: 12px;
    color: var(--ui-text-soft);
    font-size: 12px;
  }

  &__help-popover {
    width: min(290px, 85vw);
  }

  &__popover-title {
    margin-bottom: 8px;
    color: var(--ui-text);
    font-weight: 700;
  }

  &__meta-row {
    display: flex;
    justify-content: space-between;
    padding: 3px 0;
    color: var(--ui-text-secondary);
  }

  &__popover-actions {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 10px;
  }

  &__popover-btn {
    padding: 6px 8px;
  }

  &__popover-btn:disabled {
    opacity: 0.5;
  }

  &__load-game input {
    display: none;
  }

  &__popover-btn.top-hud__popover-btn--pressed {
    border-color: var(--ui-success);
    background: var(--ui-success-bg);
  }

  &__help-list {
    margin: 0;
    padding-left: 16px;
    line-height: 1.65;
    color: var(--ui-text-secondary);
  }

  &__help-list strong {
    color: var(--ui-text);
  }
}
</style>
