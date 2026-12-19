import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { getBuildingType } from './src/game/entities/buildings';
import { createBuilding } from './src/game/entities/entities';
import { canBuildingSpawn } from './src/game/combat/spawning';
import { BUILDING_COSTS, missingCost } from './src/game/resources/costs';
import { createResourceStock } from './src/game/resources/resources';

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
