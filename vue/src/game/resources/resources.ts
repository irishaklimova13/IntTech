import type { ResourceType } from '../entities/entities';
import type { FactionId } from '../nations/types';

export interface ResourceSource {
  id: string;
  type: ResourceType;
  x: number;
  y: number;
  amount: number;
}

export type ResourceStock = Record<ResourceType, number>;

export type NationResourceStocks = Partial<Record<FactionId, ResourceStock>>;

export const RESOURCE_NAMES: Readonly<Record<ResourceType, string>> = {
  wood: 'Дерево',
  stone: 'Камень',
  ore: 'Руда',
  gold: 'Золото',
};

export const RESOURCE_TYPES: readonly ResourceType[] = Object.keys(RESOURCE_NAMES) as ResourceType[];
export const RESOURCE_ICONS: Readonly<Record<ResourceType, string>> = {
  wood: '🌲',
  stone: '🪨',
  ore: '⛏',
  gold: '🟡',
};

export const createResourceStock = (): ResourceStock => ({
  wood: 0,
  stone: 0,
  ore: 0,
  gold: 0,
});

export const createResourceSource = (
  id: string,
  type: ResourceType,
  x: number,
  y: number,
  amount: number,
): ResourceSource => ({
  id,
  type,
  x,
  y,
  amount: Number.isFinite(amount) ? Math.max(0, Math.floor(amount)) : 0,
});

export const takeResource = (source: ResourceSource, amount: number): number => {
  if (!Number.isFinite(amount) || amount <= 0) {
    return 0;
  }

  const extracted = Math.min(source.amount, Math.floor(amount));
  source.amount -= extracted;
  return extracted;
};

export const isResourceDepleted = (source: ResourceSource): boolean =>
  source.amount <= 0;

export const addNationResource = (
  stocks: NationResourceStocks,
  nationId: FactionId,
  type: ResourceType,
  amount: number,
): void => {
  if (!Number.isFinite(amount) || amount <= 0) {
    return;
  }

  const stock = (stocks[nationId] ??= createResourceStock());
  stock[type] += Math.floor(amount);
};