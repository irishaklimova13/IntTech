export type FactionId = number;

export interface Faction {
  id: FactionId;
  name: string;
  color: string;
  isEnemy: boolean;
}

export type FactionChanges = Partial<Pick<Faction, 'name' | 'isEnemy'>>;
