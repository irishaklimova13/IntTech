
import type { Entity } from '../entities/entities';
import type { Faction, FactionId } from '../nations/types';
import {
  areFactionsAllied,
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
  const proposer = factions.find(
    (faction) => faction.id === proposerId,
  );

  const recipient = factions.find(
    (faction) => faction.id === recipientId,
  );

  if (!proposer || !recipient || proposerId === recipientId) {
    return {
      accepted: false,
      reason: 'invalidFaction',
    };
  }

  if (
    areFactionsAllied(
      relations,
      factions,
      proposerId,
      recipientId,
    )
  ) {
    return {
      accepted: false,
      reason: 'alreadyAllied',
    };
  }

  const proposerStrength = getFactionStrength(
    entities,
    proposerId,
  );

  const recipientStrength = getFactionStrength(
    entities,
    recipientId,
  );

  const hasStrongerEnemy = factions.some((faction) => {
    if (
      faction.id === proposerId ||
      faction.id === recipientId
    ) {
      return false;
    }

    const isRival = areFactionsRivals(
      relations,
      factions,
      recipientId,
      faction.id,
    );

    return isRival &&
      getFactionStrength(entities, faction.id) > recipientStrength;
  });

  if (hasStrongerEnemy) {
    return {
      accepted: true,
      reason: 'strongerEnemy',
    };
  }

  if (recipientStrength > proposerStrength) {
    return {
      accepted: false,
      reason: 'strongerRecipient',
    };
  }

  return {
    accepted: true,
    reason: 'equalOrWeaker',
  };
};
