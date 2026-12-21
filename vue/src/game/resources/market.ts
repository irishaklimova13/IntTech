import type { Entity, ResourceType } from '../entities/entities';
import type { FactionId } from '../nations/types';
import { RESOURCE_NAMES, type NationResourceStocks } from './resources';

export const MARKET_RATES: Record<ResourceType, Record<ResourceType, number>> = {
  wood: { wood: 1, stone: 0.5, ore: 0.25, gold: 0.1 },
  stone: { wood: 2, stone: 1, ore: 0.5, gold: 0.2 },
  ore: { wood: 4, stone: 2, ore: 1, gold: 0.5 },
  gold: { wood: 10, stone: 5, ore: 2, gold: 1 },
};
export const MARKET_COMMISSION = 0.1;

export interface MarketExchange {
  id: string;
  marketId: string;
  from: ResourceType;
  to: ResourceType;
  amount: number;
}

export const marketExchangeResult = (
  amount: number,
  from: ResourceType,
  to: ResourceType,
): number => Math.floor(amount * MARKET_RATES[from][to] * (1 - MARKET_COMMISSION));

export const validateMarketExchange = (
  exchange: MarketExchange,
  entities: Entity[],
  stocks: NationResourceStocks,
  playerId: FactionId,
  canCommand: boolean,
  completed: string[],
): string => {
  if (!canCommand) {
    return 'Обмен недоступен в текущем состоянии игры.';
  }
  if (
    !exchange.id ||
    completed.includes(exchange.id)
  ) {
    return 'Операция уже выполнена.';
  }

  const market = entities.find(entity => entity.id === exchange.marketId);
  if (
    !market ||
    market.kind !== 'building' ||
    market.typeId !== 'market' ||
    market.hp <= 0
  ) {
    return 'Выберите действующий рынок.';
  }
  if (market.factionId !== playerId) {
    return 'Нельзя торговать на чужом рынке.';
  }
  if (
    !Object.prototype.hasOwnProperty.call(RESOURCE_NAMES, exchange.from) ||
    !Object.prototype.hasOwnProperty.call(RESOURCE_NAMES, exchange.to)
  ) {
    return 'Выберите существующие ресурсы.';
  }
  if (exchange.from === exchange.to) {
    return 'Выберите разные ресурсы.';
  }
  if (
    !Number.isSafeInteger(exchange.amount) ||
    exchange.amount <= 0
  ) {
    return 'Введите положительное целое количество ресурсов.';
  }
  const received = marketExchangeResult(exchange.amount, exchange.from, exchange.to);
  if (received < 1) {
    return 'Количество слишком мало для обмена.';
  }
  const stock = stocks[playerId];
  if (
    !stock ||
    !Number.isSafeInteger(stock[exchange.from]) ||
    stock[exchange.from] < exchange.amount
  ) {
    return 'Недостаточно ресурсов.';
  }
  if (!Number.isSafeInteger(stock[exchange.to] + received)) {
    return 'Превышен лимит ресурсов.';
  }

  return '';
};

export const exchangeResources = (
  exchange: MarketExchange,
  entities: Entity[],
  stocks: NationResourceStocks,
  playerId: FactionId,
  canCommand: boolean,
  completed: string[],
): string => {
  const error = validateMarketExchange(
    exchange,
    entities,
    stocks,
    playerId,
    canCommand,
    completed,
  );
  if (error) {
    return error;
  }

  const stock = stocks[playerId];
  if (!stock) {
    return 'Недостаточно ресурсов.';
  }
  stock[exchange.from] -= exchange.amount;
  stock[exchange.to] += marketExchangeResult(exchange.amount, exchange.from, exchange.to);
  completed.push(exchange.id);
  return '';
};
