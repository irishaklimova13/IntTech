import { strict as assert } from 'node:assert';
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
  assert.equal(marketExchangeResult(100), 90);
  assert.equal(exchangeResources(exchange, [market], stocks, 1, true, completed), '');
  assert.equal(stocks[1].wood, 100);
  assert.equal(stocks[1].stone, 100);
  assert.notEqual(exchangeResources(exchange, [market], stocks, 1, true, completed), '');
  assert.equal(stocks[1].wood, 100);
  assert.equal(stocks[1].stone, 100);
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
