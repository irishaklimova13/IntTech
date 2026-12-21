<template>
  <section class="market-panel" aria-label="Обмен ресурсов">
    <div class="market-fields">
      <label>
        Отдаю
        <select v-model="from">
          <option v-for="(name, type) in RESOURCE_NAMES" :key="type" :value="type">
            {{ name }}
          </option>
        </select>
      </label>
      <label>
        Получаю
        <select v-model="to">
          <option v-for="(name, type) in RESOURCE_NAMES" :key="type" :value="type">
            {{ name }}
          </option>
        </select>
      </label>
      <label>
        Количество
        <input v-model.number="amount" type="number" min="1" step="1" />
      </label>
      <button type="button" :disabled="Boolean(error)" @click="confirmExchange">
        Обменять
      </button>
    </div>
    <div class="market-details">
      Курс: 1:{{ MARKET_RATES[from][to] }} · Комиссия: {{ MARKET_COMMISSION * 100 }}% ·
      Получите: {{ received }}
    </div>
    <div v-if="message || error" class="market-message" role="status">
      {{ message || error }}
    </div>
  </section>
</template>

<script lang="ts">
let exchangeSequence = 0;
</script>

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
  id: 'preview',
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

const confirmExchange = () => {
  if (error.value) {
    return;
  }
  const result = props.game.exchangeAtMarket({
    ...exchange.value,
    id: `market-${++exchangeSequence}`,
  });
  if (result) {
    message.value = result;
    return;
  }
  amount.value = '';
  message.value = 'Запрос на обмен отправлен.';
};
</script>

<style scoped>
.market-panel {
  min-width: 360px;
  padding: 6px 8px;
  border: 1px solid #475569;
  border-radius: 6px;
  background: #1e293b;
  font-size: 11px;
}

.market-fields {
  display: flex;
  align-items: end;
  gap: 6px;
}

label {
  display: flex;
  flex-direction: column;
  gap: 3px;
  color: #cbd5e1;
}

select, input, button {
  height: 27px;
  border: 1px solid #475569;
  border-radius: 4px;
  background: #2b3d54;
  color: #f8fafc;
  font: inherit;
}

input {
  width: 75px;
}

button {
  padding: 0 8px;
  cursor: pointer;
}

button:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}

.market-details, .market-message {
  margin-top: 4px;
}

.market-details {
  color: #cbd5e1;
}

.market-message {
  color: #fcd34d;
}
</style>
