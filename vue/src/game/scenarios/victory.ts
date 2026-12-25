import type { ResourceType } from '../entities/entities';
import { RESOURCE_TYPES } from '../resources/resources';

export type VictoryRule =
  | { mode: 'units' | 'total' }
  | { mode: 'economy'; resource: ResourceType; amount: number };

export const DEFAULT_VICTORY_RULE: VictoryRule = { mode: 'total' };

export const isVictoryRule = (value: unknown): value is VictoryRule => {
  if (!value || typeof value !== 'object' || !('mode' in value)) return false;
  if (value.mode === 'units' || value.mode === 'total') return true;
  return value.mode === 'economy' && 'resource' in value && 'amount' in value &&
    RESOURCE_TYPES.includes(value.resource as ResourceType) &&
    typeof value.amount === 'number' && Number.isSafeInteger(value.amount) && value.amount > 0;
};
