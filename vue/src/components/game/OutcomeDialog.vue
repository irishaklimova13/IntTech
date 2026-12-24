<template>
  <div class="outcome" role="dialog" aria-modal="true" aria-label="Итог сценария">
    <div class="outcome-card" :class="`outcome-${game.gameStatus.value}`">
      <strong>Сценарий завершён</strong>
      <p>{{ game.gameMessage.value }}</p>

      <section class="statistics" aria-label="Статистика сеанса">
        <strong>Статистика сеанса</strong>
        <div
          v-for="faction in game.factions.value"
          :key="faction.id"
          class="faction"
        >
          <strong class="wide">{{ faction.name }}</strong>
          <span v-for="resource in resourceTypes" :key="resource">
            {{ RESOURCE_NAMES[resource] }}:
            {{ game.gatheredResources.value[faction.id]?.[resource] ?? 0 }}
          </span>
          <span class="wide">
            Уничтожено персонажей: {{ game.destroyedObjects.value[faction.id]?.units ?? 0 }}
          </span>
          <span class="wide">
            Уничтожено зданий: {{ game.destroyedObjects.value[faction.id]?.buildings ?? 0 }}
          </span>
        </div>
      </section>

      <button class="again" type="button" @click="game.startScenario">
        Играть заново
      </button>
      <button type="button" @click="game.openEditor">
        Редактировать текущую карту
      </button>
      <button type="button" @click="emit('newMap')">Создать новую карту</button>
      <button type="button" @click="emit('standard')">
        Вернуться к стандартной карте
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { ResourceType } from '../../game/entities/entities';
import { RESOURCE_NAMES } from '../../game/resources/resources';
import type { useRtsGame } from '../../composables/useRtsGame';

type RtsGame = ReturnType<typeof useRtsGame>;

defineProps<{ game: RtsGame }>();

const resourceTypes = Object.keys(RESOURCE_NAMES) as ResourceType[];

// Swapping maps wipes the current one, so the page is asked to confirm.
const emit = defineEmits<{ newMap: []; standard: [] }>();
</script>

<style scoped>
.outcome {
  position: absolute;
  inset: 0;
  z-index: 30;
  display: grid;
  place-items: center;
  background: rgba(15, 23, 42, 0.66);
}

.outcome-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 300px;
  max-height: 92%;
  padding: 16px;
  overflow-y: auto;
  border: 1px solid #475569;
  border-radius: 8px;
  background: rgba(23, 35, 52, 0.97);
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.45);
  text-align: center;
}

.outcome-card p {
  margin: 0 0 4px;
  color: #cbd5e1;
  font-size: 12px;
  line-height: 1.45;
}

.statistics {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  border: 1px solid #334155;
  border-radius: 6px;
  background: rgba(15, 23, 42, 0.6);
  color: #cbd5e1;
  font-size: 11px;
  line-height: 1.4;
  text-align: left;
}

.statistics .faction {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px 8px;
}

.statistics .wide {
  grid-column: span 2;
}

.statistics .faction > strong {
  color: #f8fafc;
}

.outcome-card button {
  padding: 8px 10px;
  border: 1px solid #475569;
  border-radius: 6px;
  background: #334155;
  color: #f8fafc;
  font: inherit;
  cursor: pointer;
}

.outcome-card button:hover {
  border-color: #94a3b8;
  background: #3e4f66;
}

.outcome-card .again {
  border-color: #14b8a6;
  background: #0f766e;
  font-weight: 600;
}

.outcome-card .again:hover {
  background: #115e59;
}

.outcome-draw {
  border-color: #eab308;
}

.outcome-won {
  border-color: #22c55e;
}

.outcome-lost {
  border-color: #ef4444;
}
</style>
