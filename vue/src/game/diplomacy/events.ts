
import type { Entity } from '../entities/entities';
import type { CombatDiplomacy } from '../combat/hostility';
import type { FactionId } from '../nations/types';
import { factionTeamId } from '../nations/factions';
import { evaluateAlliance } from './alliance';
import type { AllianceReason } from './alliance';
import {
  setFactionRelation,
  type FactionRelation,
} from './relations';

export type DiplomacyEvent = {
  type: 'ALLIANCE_REQUESTED' | 'RIVALRY_DECLARED';
  proposerId: FactionId;
  recipientId: FactionId;
};

const allianceMessages: Record<AllianceReason, string> = {
  invalidFaction: 'Некорректный запрос союза.',
  alreadyAllied: 'Нации уже являются союзниками.',
  strongerEnemy: 'Союз принят: существует более сильный враг.',
  strongerRecipient: 'Союз отклонён: получатель сильнее.',
  equalOrWeaker: 'Союз принят: получатель не сильнее инициатора.',
};

const updateLegacyTeam = (
  entities: Entity[],
  diplomacy: CombatDiplomacy,
  playerFactionId: FactionId,
  first: FactionId,
  second: FactionId,
  relation: FactionRelation,
): void => {
  if (first !== playerFactionId && second !== playerFactionId) {
    return;
  }

  const otherId = first === playerFactionId ? second : first;

  const faction = diplomacy.factions.find(
    (item) => item.id === otherId,
  );

  if (!faction) return;

  faction.isEnemy = relation === 'rival';

  const groupId = factionTeamId(faction);

  for (const entity of entities) {
    if (entity.factionId === otherId) {
      entity.groupId = groupId;
    }
  }
};

export const applyDiplomacyEvent = (
  event: DiplomacyEvent,
  entities: Entity[],
  diplomacy: CombatDiplomacy,
  playerFactionId: FactionId,
): string => {
  const { proposerId, recipientId } = event;
  const { factions, factionRelations } = diplomacy;

  const proposer = factions.find(
    (item) => item.id === proposerId,
  );

  const recipient = factions.find(
    (item) => item.id === recipientId,
  );

  if (!proposer || !recipient || proposerId === recipientId) {
    return 'Некорректный дипломатический запрос.';
  }

  let relation: FactionRelation = 'rival';
  let message = 'Объявлена вражда.';

  if (event.type === 'ALLIANCE_REQUESTED') {
    const decision = evaluateAlliance(
      entities,
      factions,
      factionRelations,
      proposerId,
      recipientId,
    );

    message = allianceMessages[decision.reason];

    if (!decision.accepted) {
      return `${recipient.name}: ${message}`;
    }

    relation = 'allied';
  }

  const updated = setFactionRelation(
    factionRelations,
    factions,
    proposerId,
    recipientId,
    relation,
  );

  if (!updated) {
    return 'Не удалось изменить отношения.';
  }

  updateLegacyTeam(
    entities,
    diplomacy,
    playerFactionId,
    proposerId,
    recipientId,
    relation,
  );

  return `${proposer.name} — ${recipient.name}: ${message}`;
};
