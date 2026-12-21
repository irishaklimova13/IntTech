import { strict as assert } from 'node:assert';
import { advanceFrame } from './src/game/core/frame';
import { test } from 'node:test';
import { getBuildingType } from './src/game/entities/buildings';
import { createBuilding } from './src/game/entities/entities';
import { canBuildingSpawn } from './src/game/combat/spawning';
import { BUILDING_COSTS, missingCost } from './src/game/resources/costs';
import { createResourceStock } from './src/game/resources/resources';
import {
  exchangeResources,
  marketExchangeResult,
  validateMarketExchange,
  type MarketExchange,
} from './src/game/resources/market';

test('рынок доступен для строительства с заданной стоимостью', () => {
  const type = getBuildingType('market');
  assert.ok(type);
  assert.equal(type.name, 'Рынок');
  assert.ok(Object.keys(BUILDING_COSTS.market).length);
  assert.notEqual(missingCost(createResourceStock(), BUILDING_COSTS.market), '');
  const market = createBuilding(3, 4, type);
  assert.equal(market.typeId, 'market');
  assert.equal(market.sizeTiles, type.sizeTiles);
});

test('рынок не создаёт бойцов и рабочих', () => {
  const type = getBuildingType('market');
  assert.ok(type);
  const market = createBuilding(3, 4, type);
  assert.equal(canBuildingSpawn(market, 'combat'), false);
  assert.equal(canBuildingSpawn(market, 'worker'), false);
});

const marketType = getBuildingType('market');
assert.ok(marketType);
const market = createBuilding(3, 4, marketType);
market.factionId = 1;
const exchange: MarketExchange = {
  id: 'exchange-1',
  marketId: market.id,
  from: 'wood',
  to: 'stone',
  amount: 100,
};

test('обмен списывает ресурс и начисляет результат с комиссией только один раз', () => {
  const stocks = { 1: { wood: 200, stone: 10, ore: 0, gold: 0 } };
  const completed: string[] = [];
  assert.equal(marketExchangeResult(100, 'wood', 'stone'), 45);
  assert.equal(exchangeResources(exchange, [market], stocks, 1, true, completed), '');
  assert.equal(stocks[1].wood, 100);
  assert.equal(stocks[1].stone, 55);
  assert.notEqual(exchangeResources(exchange, [market], stocks, 1, true, completed), '');
  assert.equal(stocks[1].wood, 100);
  assert.equal(stocks[1].stone, 55);
});

test('недопустимые операции не изменяют запасы', () => {
  const invalid = [
    { ...exchange, amount: 0 },
    { ...exchange, amount: 1 },
    { ...exchange, amount: 1.5 },
    { ...exchange, amount: Infinity },
    { ...exchange, amount: 201 },
    { ...exchange, to: 'wood' },
    { ...exchange, from: 'invalid' },
    { ...exchange, marketId: 'missing' },
  ] as MarketExchange[];
  for (const request of invalid) {
    const stocks = { 1: { wood: 200, stone: 10, ore: 0, gold: 0 } };
    assert.notEqual(exchangeResources(request, [market], stocks, 1, true, []), '');
    assert.deepEqual(stocks[1], { wood: 200, stone: 10, ore: 0, gold: 0 });
  }
});

test('обмен запрещён на чужом рынке и когда действия заблокированы', () => {
  const stocks = { 1: { wood: 200, stone: 10, ore: 0, gold: 0 } };
  assert.notEqual(exchangeResources(exchange, [market], stocks, 2, true, []), '');
  assert.notEqual(exchangeResources(exchange, [market], stocks, 1, false, []), '');
  assert.deepEqual(stocks[1], { wood: 200, stone: 10, ore: 0, gold: 0 });
});

test('проверка обмена для интерфейса не изменяет ресурсы', () => {
  const stocks = { 1: { wood: 200, stone: 10, ore: 0, gold: 0 } };
  const completed: string[] = [];
  assert.equal(validateMarketExchange(exchange, [market], stocks, 1, true, completed), '');
  assert.deepEqual(stocks[1], { wood: 200, stone: 10, ore: 0, gold: 0 });
  assert.deepEqual(completed, []);
  assert.notEqual(
    validateMarketExchange({ ...exchange, amount: 201 }, [market], stocks, 1, true, completed),
    '',
  );
});

test('обмен из очереди выполняется в кадре только один раз', () => {
  const stocks = { 1: { wood: 200, stone: 10, ore: 0, gold: 0 } };
  const completed: string[] = [];
  const messages: string[] = [];
  const resources = {
    sources: [], stocks, playerFactionId: 1, completedMarketExchanges: completed,
    report: (message: string) => messages.push(message),
  };
  const event = { type: 'MARKET_EXCHANGE_REQUESTED' as const, id: 1, exchange, factionId: 1 };
  assert.equal(stocks[1].wood, 200);
  advanceFrame([market], [event, event], 0, undefined, resources);
  assert.equal(stocks[1].wood, 100);
  assert.equal(stocks[1].stone, 55);
  assert.deepEqual(completed, [exchange.id]);
  assert.equal(messages[0], 'Обмен выполнен.');
  assert.equal(messages[1], 'Операция уже выполнена.');
});

test('кадр повторно проверяет запасы перед обменом', () => {
  const stocks = { 1: { wood: 50, stone: 10, ore: 0, gold: 0 } };
  const completed: string[] = [];
  let message = '';
  advanceFrame([market], [{
    type: 'MARKET_EXCHANGE_REQUESTED', id: 1, exchange, factionId: 1,
  }], 0, undefined, {
    sources: [], stocks, playerFactionId: 1, completedMarketExchanges: completed,
    report: (value) => { message = value; },
  });
  assert.equal(message, 'Недостаточно ресурсов.');
  assert.deepEqual(stocks[1], { wood: 50, stone: 10, ore: 0, gold: 0 });
  assert.deepEqual(completed, []);
});


test('курс зависит от выбранной пары ресурсов и учитывает комиссию', () => {
  assert.equal(marketExchangeResult(100, 'wood', 'stone'), 45);
  assert.equal(marketExchangeResult(100, 'wood', 'gold'), 9);
  assert.equal(marketExchangeResult(100, 'gold', 'wood'), 900);
  assert.equal(marketExchangeResult(100, 'stone', 'ore'), 45);
  assert.equal(marketExchangeResult(100, 'ore', 'gold'), 45);
  assert.equal(marketExchangeResult(11, 'wood', 'gold'), 0);
});
