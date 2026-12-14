import { WEAPONS, defaultWeapon, type WeaponType } from '../combat/weapons';
import type { UnitPose } from '../presentation/unitPresentation';
import type { FactionId } from '../nations/types';
import { UNIT_CHARACTERISTICS_BY_COLOR, WORKER_CHARACTERISTICS } from './unitTypes';

export type TerrainType = 'land' | 'water';
export type MovementType = TerrainType;

export type UnitRole = 'combat' | 'worker';

export type ResourceType = 'wood' | 'stone' | 'ore' | 'gold';

export type WorkerState =
  | 'idle'
  | 'movingToResource'
  | 'gathering'
  | 'movingToWarehouse'
  | 'unloading';

export interface WorkerCargo {
  resourceType: ResourceType | null;
  amount: number;
}

export interface WorkerData {
  state: WorkerState;
  cargo: WorkerCargo;
  resourceId: string | null;
  warehouseId: string | null;
  gatherProgress: number;
}

export interface PathNode {
  x: number;
  y: number;
}

export interface ICommand {
  type: 'MOVE' | 'ATTACK' | 'ATTACK_MOVE' | 'HEAL' | 'BUILD';
  x: number;
  y: number;
  targetId?: string;
}

export interface BuildingType {
  id: string;
  name: string;
  sizeTiles: number;
  color: string;
  maxHp: number;
  height3d: number;
}

export interface BaseEntity {
  id: string;
  x: number;
  y: number;
  isSelected: boolean;
  health: number;
  maxHealth: number;
  hp: number;
  maxHp: number;
  color: string;
  groupId?: string | number;
  factionId?: FactionId;
  commandsQueue: ICommand[];
  activeCommand: ICommand | null;
}

export interface Unit extends BaseEntity {
  kind: 'unit';
  role?: UnitRole;
  worker?: WorkerData;
  weapon?: WeaponType;
  stance?: 'defensive' | 'hold';
  pose?: UnitPose;
  producerId?: string;
  transportId?: string;
  boardingTargetId?: string;
  avoidance?: { side: number; blocked: number; wait: number };
  strength: number;
  movementSpeed: number;
  attackSpeed: number;
  speed: number;
  radius: number;
  movementType: MovementType;
  path: PathNode[];
  attackDamage: number;
  attackRange: number;
}

export interface Building extends BaseEntity {
  kind: 'building';
  rallyPoint?: PathNode;
  spawnType?: MovementType;
  typeId: string;
  name: string;
  sizeTiles: number;
  height3d: number;
  speed: number;
  path: PathNode[];
}

export type Entity = Unit | Building;

let nextId = 1;

export const updateEntityIdCounter = (entities: Entity[]): void => {
  for (const entity of entities) {
    const match = /^(unit|building)_(\d+)$/.exec(entity.id);

    if (!match) continue;

    const id = Number(match[2]);

    if (Number.isSafeInteger(id) && id < Number.MAX_SAFE_INTEGER) {
      nextId = Math.max(nextId, id + 1);
    }
  }
};

// Keep the existing hp/maxHp names as the single storage used by legacy code.
const healthAliases = {
  hp: 100,
  maxHp: 100,

  get health(): number {
    return this.hp;
  },

  set health(value: number) {
    if (Number.isFinite(value)) {
      this.hp = Math.max(0, Math.min(this.maxHp, value));
    }
  },

  get maxHealth(): number {
    return this.maxHp;
  },

  set maxHealth(value: number) {
    if (!Number.isFinite(value)) return;

    this.maxHp = Math.max(0, value);
    this.health = this.hp;
  },
};

const healthAccessors = Object.fromEntries(
  ['health', 'maxHealth'].map((key) => [
    key,
    Object.getOwnPropertyDescriptor(healthAliases, key)!,
  ]),
);

export interface UnitCharacteristics {
  weapon?: WeaponType;
  health?: number;
  maxHealth?: number;
  strength?: number;
  movementSpeed?: number;
  attackSpeed?: number;
}

const nonNegative = (
  value: number | undefined,
  fallback: number,
): number => {
  if (value !== undefined && Number.isFinite(value)) return Math.max(0, value);

  return fallback;
};

const unitStatAccessor = (key: 'speed' | 'strength') => ({
  enumerable: true,
  configurable: true,
  get(this: Unit): number {
    return this[key];
  },
  set(this: Unit, value: number) {
    this[key] = nonNegative(value, this[key]);
  },
});

const unitAccessors = {
  movementSpeed: unitStatAccessor('speed'),
  attackDamage: unitStatAccessor('strength'),
};

const defineEntityAliases = <T extends Entity>(entity: T): T => {
  if (!Number.isFinite(entity.maxHp) && Number.isFinite(entity.maxHealth)) {
    entity.maxHp = Math.max(0, entity.maxHealth);
  }
  if (!Number.isFinite(entity.hp) && Number.isFinite(entity.health)) {
    entity.hp = Math.max(0, Math.min(entity.maxHp, entity.health));
  }
  Object.defineProperties(entity, healthAccessors);

  if (entity.kind === 'unit') {
    if (!Number.isFinite(entity.speed) && Number.isFinite(entity.movementSpeed)) {
      entity.speed = Math.max(0, entity.movementSpeed);
    }
    if (!Number.isFinite(entity.strength) && Number.isFinite(entity.attackDamage)) {
      entity.strength = Math.max(0, entity.attackDamage);
    }
    Object.defineProperties(entity, unitAccessors);
  }

  return entity;
};

// Object spread copies accessor values, so frame copies must restore the aliases.
export const restoreEntityCharacteristics = defineEntityAliases;

const resolveHealth = (
  health: number | undefined,
  maxHealth: number | undefined,
  defaultMaxHealth: number,
) => {
  const resolvedMaxHealth = nonNegative(maxHealth, defaultMaxHealth);

  return {
    hp: Math.min(nonNegative(health, resolvedMaxHealth), resolvedMaxHealth),
    maxHp: resolvedMaxHealth,
  };
};

export const createUnit = (
  x: number,
  y: number,
  color = '#3b82f6',
  movementType: MovementType = 'land',
  characteristics: UnitCharacteristics = {},
): Unit => {
  const resolvedCharacteristics = {
    ...UNIT_CHARACTERISTICS_BY_COLOR[color.toLowerCase()],
    ...characteristics,
  };

  const weapon = resolvedCharacteristics.weapon ?? defaultWeapon(
    color,
    movementType === 'water',
  );

  const health = resolveHealth(
    resolvedCharacteristics.health,
    resolvedCharacteristics.maxHealth,
    100,
  );

  const strength = nonNegative(resolvedCharacteristics.strength, 10);

  return defineEntityAliases({
    weapon,
    stance: 'defensive',
    id: `unit_${nextId++}`,
    kind: 'unit',
    x,
    y,
    color,
    strength,
    attackSpeed: nonNegative(resolvedCharacteristics.attackSpeed, 1),
    speed: nonNegative(resolvedCharacteristics.movementSpeed, 2.5),
    movementSpeed: 0,
    radius: 14,
    movementType,
    attackDamage: strength,
    attackRange: WEAPONS[weapon].range,
    ...health,
    health: health.hp,
    maxHealth: health.maxHp,
    isSelected: false,
    path: [],
    commandsQueue: [],
    activeCommand: null,
  } as Unit);
};

export const createFighter = (
  x: number,
  y: number,
  color: string,
  weapon: WeaponType,
): Unit => {
  const profile = WEAPONS[weapon];
  return createUnit(x, y, color, weapon === 'harpoon' ? 'water' : 'land', {
    weapon,
    health: profile.health,
    maxHealth: profile.health,
    strength: profile.strength,
    movementSpeed: profile.speed,
    attackSpeed: profile.attackSpeed,
  });
};

export const createWorker = (
  x: number,
  y: number,
  color = '#3b82f6',
): Unit => {
  const unit = createUnit(
    x,
    y,
    color,
    'land',
    WORKER_CHARACTERISTICS,
  );

  unit.role = 'worker';
  unit.weapon = undefined;
  unit.stance = 'hold';
  unit.attackRange = 0;
  unit.attackSpeed = 0;

  unit.worker = {
    state: 'idle',
    cargo: {
      resourceType: null,
      amount: 0,
    },
    resourceId: null,
    warehouseId: null,
    gatherProgress: 0,
  };

  return unit;
};

export const isWorker = (
  entity: Entity,
): entity is Unit & { role: 'worker'; worker: WorkerData } => {
  return (
    entity.kind === 'unit' &&
    entity.role === 'worker' &&
    entity.worker !== undefined
  );
};

/** A camp is described by its type, yet health still arrives by its old names. */
type BuildingCharacteristics = Partial<BuildingType> & { health?: number; maxHealth?: number };

export const createBuilding = (
  x: number,
  y: number,
  characteristics: BuildingCharacteristics | string = {},
): Building => {
  const options: BuildingCharacteristics = typeof characteristics === 'string'
    ? { color: characteristics }
    : characteristics;

  const health = resolveHealth(
    options.health,
    options.maxHealth ?? options.maxHp,
    500,
  );

  return defineEntityAliases({
    id: `building_${nextId++}`,
    kind: 'building',
    typeId: options.id ?? 'house',
    name: options.name ?? 'Дом',
    x,
    y,
    color: options.color ?? '#475569',
    sizeTiles: options.sizeTiles ?? 1,
    height3d: options.height3d ?? 28,
    ...health,
    health: health.hp,
    maxHealth: health.maxHp,
    isSelected: false,
    speed: 4,
    path: [],
    commandsQueue: [],
    activeCommand: null,
  } as Building);
};

export const movementSpeed = (unit: Unit): number => {
  const healthRatio = Math.max(
    0,
    Math.min(1, unit.hp / Math.max(1, unit.maxHp)),
  );

  return unit.speed * (0.5 + 0.5 * healthRatio);
};