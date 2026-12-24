export type WeaponType = 'spear' | 'axe' | 'mace' | 'bow' | 'crossbow' | 'harpoon';

export type CombatType = 'melee' | 'ranged';

export interface WeaponProfile {
  name: string;
  weapon: string;
  combatType: CombatType;
  role: string;
  range: number;
  strength: number;
  health: number;
  speed: number;
  attackSpeed: number;
}

export const COMBAT_TYPE_LABELS: Readonly<Record<CombatType, string>> = {
  melee: 'Ближний бой',
  ranged: 'Дальний бой',
};

export const WEAPONS: Readonly<Record<WeaponType, WeaponProfile>> = {
  spear: {
    name: 'Копейщик',
    weapon: 'Копьё',
    combatType: 'melee',
    role: 'Держит дистанцию в ближнем бою',
    range: 1.7,
    strength: 12,
    health: 100,
    speed: 2.5,
    attackSpeed: 1,
  },
  axe: {
    name: 'Секироносец',
    weapon: 'Секира',
    combatType: 'melee',
    role: 'Сильный удар в ближнем бою',
    range: 1.2,
    strength: 24,
    health: 110,
    speed: 2.2,
    attackSpeed: 0.8,
  },
  mace: {
    name: 'Щитоносец',
    weapon: 'Булава и щит',
    combatType: 'melee',
    role: 'Выдерживает больше урона',
    range: 1.2,
    strength: 10,
    health: 180,
    speed: 1.9,
    attackSpeed: 1,
  },
  bow: {
    name: 'Лучник',
    weapon: 'Лук',
    combatType: 'ranged',
    role: 'Быстрый боец дальнего боя',
    range: 4.5,
    strength: 11,
    health: 70,
    speed: 3.1,
    attackSpeed: 1.25,
  },
  crossbow: {
    name: 'Арбалетчик',
    weapon: 'Арбалет',
    combatType: 'ranged',
    role: 'Дальний мощный, но медленный выстрел',
    range: 5.5,
    strength: 27,
    health: 90,
    speed: 2.1,
    attackSpeed: 0.55,
  },
  harpoon: {
    name: 'Дозорная лодка',
    weapon: 'Гарпун',
    combatType: 'ranged',
    role: 'Передвигается и сражается на воде',
    range: 3.2,
    strength: 18,
    health: 120,
    speed: 2.5,
    attackSpeed: 0.85,
  },
};

export const LAND_WEAPONS = (Object.keys(WEAPONS) as WeaponType[]).filter(
  (weapon) => weapon !== 'harpoon',
);

export const getCombatType = (weapon?: WeaponType): CombatType =>
  weapon ? WEAPONS[weapon].combatType : 'melee';

export const rangedWeapon = (weapon?: WeaponType): boolean =>
  getCombatType(weapon) === 'ranged';

const COLOR_DEFAULT_WEAPONS: Readonly<Record<string, WeaponType>> = {
  '#dc2626': 'axe',
  '#16a34a': 'mace',
  '#9333ea': 'bow',
  '#f97316': 'crossbow',
};

export const defaultWeapon = (color: string, water = false): WeaponType =>
  water ? 'harpoon' : (COLOR_DEFAULT_WEAPONS[color.toLowerCase()] ?? 'spear');
