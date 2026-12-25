<template>
  <div
    class="outcome"
    role="dialog"
    aria-modal="true"
    aria-label="Итог сценария"
  >
    <div class="ui-panel outcome__card" :class="`outcome__card--${game.gameStatus.value}`">
      <strong>Сценарий завершён</strong>
      <p>{{ game.gameMessage.value }}</p>

      <section class="outcome__statistics" aria-label="Статистика сеанса">
        <strong>Статистика сеанса</strong>
        <div
          v-for="faction in game.factions.value"
          :key="faction.id"
          class="outcome__faction"
        >
          <strong class="outcome__wide">{{ faction.name }}</strong>
          <span v-for="resource in RESOURCE_TYPES" :key="resource">
            {{ RESOURCE_NAMES[resource] }}:
            {{ game.gatheredResources.value[faction.id]?.[resource] ?? 0 }}
          </span>
          <span class="outcome__wide">
            Уничтожено персонажей: {{ game.destroyedObjects.value[faction.id]?.units ?? 0 }}
          </span>
          <span class="outcome__wide">
            Уничтожено зданий: {{ game.destroyedObjects.value[faction.id]?.buildings ?? 0 }}
          </span>
        </div>
      </section>

      <button
        class="ui-button ui-button--primary"
        type="button"
        @click="game.startScenario"
      >
        Играть заново
      </button>
      <button
        class="ui-button ui-button--secondary"
        type="button"
        @click="game.openEditor"
      >
        Редактировать текущую карту
      </button>
      <button
        class="ui-button ui-button--secondary"
        type="button"
        @click="emit('newMap')"
      >Создать новую карту</button>
      <button
        class="ui-button ui-button--secondary"
        type="button"
        @click="emit('standard')"
      >
        Вернуться к стандартной карте
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { RESOURCE_NAMES, RESOURCE_TYPES } from '../../game/resources/resources';
import type { useRtsGame } from '../../composables/useRtsGame';

type RtsGame = ReturnType<typeof useRtsGame>;

defineProps<{ game: RtsGame }>();

const emit = defineEmits<{ newMap: []; standard: [] }>();
</script>

<style lang="scss" scoped>
.outcome {
  position: absolute;
  inset: 0;
  z-index: 30;
  display: grid;
  place-items: center;
  background: rgb(15 23 42 / 66%);

  &__card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: min(300px, calc(100vw - 48px));
    max-height: 92%;
    padding: 16px;
    overflow-y: auto;
    text-align: center;
  }

  &__card p {
    margin: 0 0 4px;
    color: var(--ui-text-secondary);
    font-size: 12px;
    line-height: 1.45;
  }

  &__statistics {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px 10px;
    border: 1px solid var(--ui-border-subtle);
    border-radius: 6px;
    background: rgb(15 23 42 / 60%);
    color: var(--ui-text-secondary);
    font-size: 11px;
    line-height: 1.4;
    text-align: left;
  }

  &__statistics .outcome__faction {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 2px 8px;
  }

  &__statistics .outcome__wide {
    grid-column: span 2;
  }

  &__statistics .outcome__faction > strong {
    color: var(--ui-text);
  }

  &__card .ui-button {
    padding: 8px 10px;
    border-radius: 6px;
  }

  &__card--draw {
    border-color: var(--ui-warning);
  }

  &__card--won {
    border-color: var(--ui-positive);
  }

  &__card--lost {
    border-color: var(--ui-negative);
  }
}
</style>
