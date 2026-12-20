
import type { Entity } from '../entities/entities';
import type { Faction, FactionId } from './types';

export const PLAYER_GROUP = 'player';
export const ENEMY_GROUP = 'enemy';

export const factionTeamId = (faction: Faction) =>
  faction.isEnemy ? ENEMY_GROUP : PLAYER_GROUP;

export const assignFaction = <T extends Entity>(
  entity: T,
  faction: Faction,
): T => {
  entity.factionId = faction.id;
  entity.groupId = factionTeamId(faction);

  return entity;
};

export const playerFaction: Readonly<Faction> = {
  id: 1,
  name: 'Игрок',
  color: '#3b82f6',
  isEnemy: false,
};

export const opponentFaction: Readonly<Faction> = {
  id: 2,
  name: 'Противник',
  color: '#dc2626',
  isEnemy: true,
};

const firstAdditionalFactionId =
  Math.max(playerFaction.id, opponentFaction.id) + 1;

const additionalColors = [
  '#f97316',
  '#06b6d4',
  '#eab308',
  '#ec4899',
  '#a3e635',
];

const GOLDEN_ANGLE = 137.508;
const SATURATION = 0.7;
const LIGHTNESS = 0.55;

const hueToHex = (hue: number): string => {
  const amplitude =
    SATURATION * Math.min(LIGHTNESS, 1 - LIGHTNESS);

  const channel = (offset: number): string => {
    const k = (offset + hue / 30) % 12;

    const value = LIGHTNESS - amplitude *
      Math.max(-1, Math.min(k - 3, 9 - k, 1));

    return Math.round(255 * value)
      .toString(16)
      .padStart(2, '0');
  };

  return `#${channel(0)}${channel(8)}${channel(4)}`;
};

const generateFactionColor = (id: FactionId): string => {
  const index = id - firstAdditionalFactionId;
  const predefinedColor = additionalColors[index];

  if (predefinedColor !== undefined) {
    return predefinedColor;
  }

  const hue = (index * GOLDEN_ANGLE) % 360;

  return hueToHex(hue);
};

export const createInitialFactions = () => ({
  factions: [
    { ...playerFaction },
    { ...opponentFaction },
  ],
  playerFactionId: playerFaction.id,
  nextFactionId: firstAdditionalFactionId,
});

export const createAdditionalFaction = (
  id: FactionId,
): Faction => ({
  id,
  name: `Фракция ${id}`,
  color: generateFactionColor(id),
  isEnemy: true,
});
