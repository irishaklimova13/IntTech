import type { Entity } from '../entities/entities';
import type { Faction, FactionId } from './types';

export const PLAYER_GROUP = 'player';
export const ENEMY_GROUP = 'enemy';

export const factionTeamId = (faction: Faction) =>
  faction.isEnemy ? ENEMY_GROUP : PLAYER_GROUP;

export const assignFaction = <T extends Entity>(entity: T, faction: Faction): T => {
  entity.factionId = faction.id;
  entity.groupId = factionTeamId(faction);
  return entity;
};

export const playerFaction: Readonly<Faction> = {
  id: 1, name: 'Игрок', color: '#3b82f6', isEnemy: false,
};

export const opponentFaction: Readonly<Faction> = {
  id: 2, name: 'Противник', color: '#dc2626', isEnemy: true,
};

const firstAdditionalFactionId = Math.max(playerFaction.id, opponentFaction.id) + 1;
const additionalColors = ['#f97316', '#06b6d4', '#eab308', '#ec4899', '#a3e635'];

export const createInitialFactions = () => ({
  factions: [{ ...playerFaction }, { ...opponentFaction }],
  playerFactionId: playerFaction.id,
  nextFactionId: firstAdditionalFactionId,
});

export const createAdditionalFaction = (id: FactionId): Faction => ({
  id,
  name: `Фракция ${id}`,
  color: additionalColors[(id - firstAdditionalFactionId) % additionalColors.length]!,
  isEnemy: true,
});
