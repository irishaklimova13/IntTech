
import type { Entity } from '../entities/entities';
import type { CombatDiplomacy } from '../combat/hostility';
import type { FactionId } from '../nations/types';
import { factionTeamId } from '../nations/factions';
import { evaluateAlliance } from './alliance';
import type { AllianceReason } from './alliance';
import { setFactionRelation, type FactionRelation } from './relations';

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

export const changeRelation = (
  diplomacy: CombatDiplomacy,
  entities: Entity[],
  playerId: FactionId,
  first: FactionId,
  second: FactionId,
  relation: FactionRelation,
): boolean => {
  const { factions, factionRelations } = diplomacy;
  if (!setFactionRelation(factionRelations, factions, first, second, relation)) return false;
  if (first !== playerId && second !== playerId) return true;

  const otherId = first === playerId ? second : first;
  const other = factions.find(item => item.id === otherId)!;
  other.isEnemy = relation === 'rival';
  const groupId = factionTeamId(other);
  for (const entity of entities) {
    if (entity.factionId === otherId) entity.groupId = groupId;
  }
  return true;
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

    if (!decision.accepted) return `${recipient.name}: ${message}`;

    relation = 'allied';
  }

  const updated = changeRelation(
    diplomacy, entities, playerFactionId, proposerId, recipientId, relation,
  );

  if (!updated) return 'Не удалось изменить отношения.';

  return `${proposer.name} — ${recipient.name}: ${message}`;
};
