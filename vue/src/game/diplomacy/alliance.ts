import type { Entity } from '../entities/entities';
import type { Faction, FactionId } from '../nations/types';
import {
  getFactionRelation,
  areFactionsRivals,
  type FactionRelations,
} from './relations';
import { getFactionStrength } from './strength';

export type AllianceReason =
  | 'invalidFaction'
  | 'alreadyAllied'
  | 'strongerEnemy'
  | 'strongerRecipient'
  | 'equalOrWeaker';

export interface AllianceDecision {
  accepted: boolean;
  reason: AllianceReason;
}

export const evaluateAlliance = (
  entities: readonly Entity[],
  factions: readonly Faction[],
  relations: FactionRelations,
  proposerId: FactionId,
  recipientId: FactionId,
): AllianceDecision => {
  const relation = getFactionRelation(
    relations, factions, proposerId, recipientId,
  );

  if (!relation || proposerId === recipientId) {
    return { accepted: false, reason: 'invalidFaction' };
  }

  if (relation === 'allied') {
    return { accepted: false, reason: 'alreadyAllied' };
  }

  const proposerStrength = getFactionStrength(entities, proposerId);
  const recipientStrength = getFactionStrength(entities, recipientId);

  const hasStrongerEnemy = factions.some(({ id }) =>
    id !== proposerId &&
    id !== recipientId &&
    areFactionsRivals(relations, factions, recipientId, id) &&
    getFactionStrength(entities, id) > recipientStrength,
  );

  if (hasStrongerEnemy) {
    return { accepted: true, reason: 'strongerEnemy' };
  }

  if (recipientStrength > proposerStrength) {
    return { accepted: false, reason: 'strongerRecipient' };
  }

  return { accepted: true, reason: 'equalOrWeaker' };
};
