import type { Faction, FactionId } from '../nations/types';

export type FactionRelation = 'allied' | 'rival';
export type FactionRelations = Partial<Record<`${FactionId}:${FactionId}`, FactionRelation>>;

const pairKey = (first: FactionId, second: FactionId): keyof FactionRelations =>
  first < second ? `${first}:${second}` : `${second}:${first}`;

const hasFaction = (factions: readonly Faction[], id: FactionId): boolean =>
  factions.some((faction) => faction.id === id);

export const getFactionRelation = (
  relations: FactionRelations,
  factions: readonly Faction[],
  first: FactionId,
  second: FactionId,
): FactionRelation | undefined => {
  if (!hasFaction(factions, first) || !hasFaction(factions, second)) return undefined;
  if (first === second) return 'allied';
  return relations[pairKey(first, second)] ?? 'rival';
};

export const areFactionsAllied = (
  relations: FactionRelations,
  factions: readonly Faction[],
  first: FactionId,
  second: FactionId,
): boolean => getFactionRelation(relations, factions, first, second) === 'allied';

export const areFactionsRivals = (
  relations: FactionRelations,
  factions: readonly Faction[],
  first: FactionId,
  second: FactionId,
): boolean => getFactionRelation(relations, factions, first, second) === 'rival';

export const setFactionRelation = (
  relations: FactionRelations,
  factions: readonly Faction[],
  first: FactionId,
  second: FactionId,
  relation: FactionRelation,
): boolean => {
  if (first === second || !hasFaction(factions, first) || !hasFaction(factions, second)) {
    return false;
  }
  if (relation !== 'allied' && relation !== 'rival') return false;
  relations[pairKey(first, second)] = relation;
  return true;
};

export const initializeFactionRelations = (
  relations: FactionRelations,
  factions: readonly Faction[],
  id: FactionId,
): void => {
  if (!hasFaction(factions, id)) return;
  for (const faction of factions) {
    if (faction.id !== id) relations[pairKey(id, faction.id)] ??= 'rival';
  }
};

export const removeFactionRelations = (relations: FactionRelations, id: FactionId): void => {
  for (const key of Object.keys(relations) as (keyof FactionRelations)[]) {
    if (key.split(':').includes(String(id))) delete relations[key];
  }
};
