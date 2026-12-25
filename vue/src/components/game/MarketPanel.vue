<template>
  <section class="market-panel" aria-label="Обмен ресурсов">
    <div class="market-panel__market-fields">
      <label>
        Отдаю
        <select class="ui-field" v-model="from">
          <option
            v-for="(name, type) in RESOURCE_NAMES"
            :key="type"
            :value="type"
          >
            {{ name }}
          </option>
        </select>
      </label>
      <label>
        Получаю
        <select class="ui-field" v-model="to">
          <option
            v-for="(name, type) in RESOURCE_NAMES"
            :key="type"
            :value="type"
          >
            {{ name }}
          </option>
        </select>
      </label>
      <label>
        Количество
        <input
          class="ui-field"
          v-model.number="amount"
          type="number"
          min="1"
          step="1"
        />
      </label>
      <button
        class="ui-button"
        type="button"
        :disabled="Boolean(error)"
        @click="confirmExchange"
      >
        Обменять
      </button>
    </div>
    <div class="market-panel__market-details">
      Курс: 1:{{ MARKET_RATES[from][to] }} · Комиссия: {{ MARKET_COMMISSION * 100 }}% ·
      Получите: {{ received }}
    </div>
    <div
      v-if="message || error"
      class="market-panel__market-message"
      role="status"
    >
      {{ message || error }}
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { useRtsGame } from '../../composables/useRtsGame';
import type { ResourceType } from '../../game/entities/entities';
import {
  MARKET_COMMISSION,
  MARKET_RATES,
  marketExchangeResult,
} from '../../game/resources/market';
import { RESOURCE_NAMES } from '../../game/resources/resources';

const props = defineProps<{
  game: ReturnType<typeof useRtsGame>;
  marketId: string;
}>();

const from = ref<ResourceType>('wood');
const to = ref<ResourceType>('stone');
const amount = ref<number | string>('');
const message = ref('');

const exchange = computed(() => ({
  marketId: props.marketId,
  from: from.value,
  to: to.value,
  amount: Number(amount.value),
}));
const error = computed(() => props.game.marketExchangeError(exchange.value));
const received = computed(() => {
  if (
    !Number.isSafeInteger(exchange.value.amount) ||
    exchange.value.amount <= 0
  ) {
    return 0;
  }
  return marketExchangeResult(
    exchange.value.amount,
    exchange.value.from,
    exchange.value.to,
  );
});

watch([from, to, amount, () => props.marketId], () => { message.value = ''; }, {
  flush: 'sync',
});

const confirmExchange = async () => {
  if (error.value) {
    return;
  }
  const result = await props.game.exchangeAtMarket(exchange.value);
  if (result) {
    message.value = result;
    return;
  }
  amount.value = '';
  message.value = 'Запрос на обмен отправлен.';
};
</script>

<style lang="scss" scoped>
.market-panel {
  min-width: 0;
  max-width: 100%;
  padding: 6px 8px;
  border: 1px solid var(--ui-border);
  border-radius: 6px;
  background: var(--ui-surface);
  font-size: 11px;

  @media (min-width: 768px) {
    min-width: 360px;
  }

  &__market-fields {
    display: flex;
    align-items: end;
    flex-wrap: wrap;
    gap: 6px;
  }

  &__market-details,
  &__market-message {
    margin-top: 4px;
  }

  &__market-details {
    color: var(--ui-text-secondary);
  }

  &__market-message {
    color: #fcd34d;
  }
}

label {
  display: flex;
  flex-direction: column;
  gap: 3px;
  color: var(--ui-text-secondary);
}

.ui-field, .ui-button {
  height: 27px;
  border-radius: 4px;
  background: var(--ui-control);
}

input {
  width: 75px;
}

.ui-button {
  padding: 0 8px;
}

.ui-button:disabled {
  opacity: 0.5;
}
</style>
