import type { WeaponType } from '../combat/weapons';
import type { ResourceType } from '../entities/entities';
import { RESOURCE_NAMES, type ResourceStock } from './resources';

export type ResourceCost = Partial<Record<ResourceType, number>>;

export const STARTING_RESOURCES: ResourceStock = {
  wood: 200,
  stone: 100,
  ore: 100,
  gold: 100,
};

export const BUILDING_COSTS: Record<string, ResourceCost> = {
  house: { wood: 40 },
  workshop: { wood: 70, stone: 30 },
  fortress: { wood: 100, stone: 100, ore: 50 },
  warehouse: { wood: 60, stone: 20 },
  market: { wood: 60, stone: 20 },
};

export const UNIT_COSTS: Record<WeaponType | 'worker', ResourceCost> = {
  worker: { wood: 10, gold: 10 },
  spear: { wood: 10, ore: 10 },
  axe: { wood: 10, ore: 20 },
  mace: { wood: 10, ore: 25 },
  bow: { wood: 20, gold: 10 },
  crossbow: { wood: 20, ore: 15 },
  harpoon: { wood: 40, ore: 10 },
};

export const formatCost = (cost: ResourceCost): string =>
  (Object.keys(cost) as ResourceType[])
    .map(type => `${RESOURCE_NAMES[type]}: ${cost[type]}`)
    .join(', ');

export const missingCost = (
  stock: ResourceStock | undefined,
  cost: ResourceCost,
): string => {
  const missing: string[] = [];
  for (const type of Object.keys(cost) as ResourceType[]) {
    const shortage = (cost[type] ?? 0) - (stock?.[type] ?? 0);
    if (shortage > 0) {
      missing.push(`${RESOURCE_NAMES[type]} (не хватает ${shortage})`);
    }
  }
  return missing.join(', ');
};

export const spendCost = (
  stock: ResourceStock,
  cost: ResourceCost,
): void => {
  for (const type of Object.keys(cost) as ResourceType[]) {
    stock[type] -= cost[type] ?? 0;
  }
};
