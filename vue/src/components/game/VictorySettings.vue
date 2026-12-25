<template>
  <div class="victory-settings">
    <label>
      Условие победы
      <select class="ui-field" v-model="mode">
        <option value="units">Уничтожить персонажей</option>
        <option value="total">Уничтожить персонажей и здания</option>
        <option value="economy">Накопить ресурс</option>
      </select>
    </label>
    <template v-if="rule.mode === 'economy'">
      <select
        class="ui-field"
        v-model="resource"
        aria-label="Целевой ресурс"
      >
        <option
          v-for="type in RESOURCE_TYPES"
          :key="type"
          :value="type"
        >
          {{ RESOURCE_NAMES[type] }}
        </option>
      </select>
      <label>
        Запас
        <input
          class="ui-field"
          type="number"
          min="1"
          step="1"
          v-model.number="amount"
        />
      </label>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { useRtsGame } from '../../composables/useRtsGame';
import type { ResourceType } from '../../game/entities/entities';
import type { VictoryRule } from '../../game/scenarios/victory';
import { RESOURCE_NAMES, RESOURCE_TYPES } from '../../game/resources/resources';

const props = defineProps<{ game: ReturnType<typeof useRtsGame> }>();
const rule = props.game.victoryRule;
const mode = computed({
  get: () => rule.value.mode,
  set: (mode: VictoryRule['mode']) => props.game.setVictoryRule(
    mode === 'economy' ? { mode, resource: 'gold', amount: 500 } : { mode },
  ),
});
const resource = computed({
  get: () => rule.value.mode === 'economy' ? rule.value.resource : 'gold',
  set: (resource: ResourceType) => {
    if (rule.value.mode === 'economy') props.game.setVictoryRule({ ...rule.value, resource });
  },
});
const amount = computed({
  get: () => rule.value.mode === 'economy' ? rule.value.amount : 500,
  set: (amount: number) => {
    if (rule.value.mode === 'economy' && Number.isSafeInteger(amount) && amount > 0) {
      props.game.setVictoryRule({ ...rule.value, amount });
    }
  },
});
</script>

<style lang="scss" scoped>
.victory-settings {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;

  label {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px;
  }

  input {
    width: 75px;
  }

  select {
    max-width: 100%;
  }
}
</style>
