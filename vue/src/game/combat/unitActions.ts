import { distanceFromBuildingFootprint } from '../entities/buildings';
import {
  isWorker,
  type Entity,
  type Unit,
  type Building,
} from '../entities/entities';
import {
  canTraverseTerrain,
  findNearestTerrainTile,
} from '../map/terrain';
import { findPath, type Point } from '../movement/pathfinding';
import type { CombatVisualEvent } from './combatVisuals';
import {
  combatDistance,
  entityCenter,
  isEnemy,
  isFriendly,
  type CombatDiplomacy,
} from './hostility';
import {
  allowedWeaponsForBuilding,
  buildingContains,
  canBuildingSpawn,
  canSpawnCombatFromBuilding,
  canSpawnWorkerFromBuilding,
  findSpawnPosition,
  isWaterProducer,
  PRODUCER_LIMIT,
  producerCount,
  spawnFromBuilding,
} from './spawning';
import { rangedWeapon } from './weapons';

export {
  allowedWeaponsForBuilding,
  buildingContains,
  canBuildingSpawn,
  canSpawnCombatFromBuilding,
  canSpawnWorkerFromBuilding,
  combatDistance,
  entityCenter,
  findSpawnPosition,
  isEnemy,
  isFriendly,
  isWaterProducer,
  PRODUCER_LIMIT,
  producerCount,
  spawnFromBuilding,
  type CombatDiplomacy,
};

interface AttackOrder {
  targetId: string;
  repath: number;
  windup: number;
  stuck: number;
  defensive: boolean;
  anchor: Point;
}

interface MedicineState {
  cooldown: number;
  drinking: number;
  hp: number;
  safe: number;
  pending: boolean;
}

interface CombatImpact {
  attacker: Unit;
  target: Entity;
  damage: number;
  ultimate: boolean;
}

export interface UnitEffects {
  hit: number;
  rest: number;
  smoke: number;
  strike: number;
  ultimate: number;
  facingLeft: boolean;
  healing: number;
  engaged: boolean;
}

const BUILDING_CLEARANCE = 0.8;
const UNIT_CLEARANCE = 0.8;
const EPSILON = 0.0001;
const MELEE_SLOT_RADIUS = 1.1;
const BUILDING_APPROACH_OFFSET = 0.9;
const DEFAULT_ATTACK_RANGE = 1.15;
const AGGRO_SCAN_INTERVAL = 0.25;
const AGGRO_RANGE = 3;
const DEFENSE_RADIUS = 3;
const LEASH_DISTANCE = 5;
const REPATH_INTERVAL = 0.4;
const STUCK_TIMEOUT = 2;
const IGNORE_DURATION = 3;
const SIEGE_RETRY_DELAY = 12;
const REST_DURATION = 1.2;
const DISENGAGE_DURATION = 1.5;
const MEDICINE_DURATION = 2;
const MEDICINE_COOLDOWN = 12;
const MEDICINE_HEAL_RATIO = 0.35;
const MEDICINE_SAFE_DELAY = 3;
const ULTIMATE_CHANCE = 0.02;
const ULTIMATE_COOLDOWN = 30;
const ULTIMATE_EFFECT_DURATION = 0.3;
const HIT_EFFECT_DURATION = 0.35;
const MAX_WINDUP = 0.22;
const MIN_ATTACK_SPEED = 0.05;
const STRIKE_ANIMATION_MAX = 0.45;

const EFFECT_TIMERS = ['hit', 'rest', 'smoke', 'strike', 'ultimate'] as const;

const resolveAttackDamage = (unit: Unit): number => {
  const value = Number.isFinite(unit.strength)
    ? unit.strength
    : (unit.attackDamage ?? 20);
  return Math.max(0, value);
};

const resolveAttackPeriod = (unit: Unit): number | null => {
  if (
    unit.attackSpeed !== undefined &&
    (!Number.isFinite(unit.attackSpeed) || unit.attackSpeed <= 0)
  ) {
    return null;
  }

  return 1 / Math.max(MIN_ATTACK_SPEED, unit.attackSpeed ?? 1);
};

const buildApproachCandidates = (unit: Unit, target: Entity): Point[] => {
  const candidates: Point[] = [];
  const isRanged = rangedWeapon(unit.weapon);

  if (target.kind === 'unit') {
    // Eight evenly spaced positions separated by more than the collision diameter.
    const radius = isRanged ? unit.attackRange * 0.8 : MELEE_SLOT_RADIUS;
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4;
      candidates.push({
        x: target.x + Math.cos(angle) * radius,
        y: target.y + Math.sin(angle) * radius,
      });
    }
    return candidates;
  }

  if (isRanged) {
    const center = entityCenter(target);
    const halfSize = target.sizeTiles / 2;
    const rings = [
      halfSize + Math.max(BUILDING_APPROACH_OFFSET, unit.attackRange * 0.75),
      halfSize + Math.max(BUILDING_APPROACH_OFFSET, unit.attackRange * 0.45),
    ];

    for (const radius of rings) {
      for (let i = 0; i < 12; i++) {
        const angle = (i * Math.PI) / 6;
        candidates.push({
          x: center.x + Math.cos(angle) * radius,
          y: center.y + Math.sin(angle) * radius,
        });
      }
    }
  }

  const left = Math.round(target.x) - 0.5;
  const top = Math.round(target.y) - 0.5;
  const right = left + target.sizeTiles;
  const bottom = top + target.sizeTiles;

  for (let i = 0; i <= target.sizeTiles * 2; i++) {
    const offset = i / 2;
    candidates.push(
      { x: left - BUILDING_APPROACH_OFFSET, y: top + offset },
      { x: right + BUILDING_APPROACH_OFFSET, y: top + offset },
      { x: left + offset, y: top - BUILDING_APPROACH_OFFSET },
      { x: left + offset, y: bottom + BUILDING_APPROACH_OFFSET },
    );
  }

  return candidates;
};

/** A tile the fighter may not stand on: water for infantry, any building footprint. */
const blocksTile = (
  entities: Entity[],
  unit: Pick<Unit, 'movementType'>,
  x: number,
  y: number,
): boolean =>
  !canTraverseTerrain(x, y, unit.movementType) ||
  entities.some(
    (entity) =>
      entity.kind === 'building' &&
      distanceFromBuildingFootprint(x, y, entity) < BUILDING_CLEARANCE - EPSILON,
  );

/** Whether a shot from the fighter to the target flies free of every other wall. */
const shotIsClear = (entities: Entity[], unit: Unit, target: Entity): boolean => {
  if (!rangedWeapon(unit.weapon)) {
    return true;
  }

  const aim = entityCenter(target);
  const steps = Math.ceil(Math.hypot(aim.x - unit.x, aim.y - unit.y) * 5);

  for (let i = 1; i < steps; i++) {
    const x = unit.x + ((aim.x - unit.x) * i) / steps;
    const y = unit.y + ((aim.y - unit.y) * i) / steps;
    const obstructed = entities.some(
      (entity) =>
        entity.kind === 'building' &&
        entity.id !== target.id &&
        buildingContains(entity, Math.round(x), Math.round(y)),
    );
    if (obstructed) {
      return false;
    }
  }

  return true;
};

/** Whether the fighter can bring a blow down on the target from where he stands. */
const canStrike = (entities: Entity[], unit: Unit, target: Entity): boolean =>
  combatDistance(unit, target) <= (unit.attackRange ?? DEFAULT_ATTACK_RANGE) &&
  shotIsClear(entities, unit, target);

type AttackSlots = ReadonlyMap<string, { targetId: string; point: Point }>;

const slotIsFree = (
  entities: Entity[],
  slots: AttackSlots,
  unit: Unit,
  target: Entity,
  point: Point,
): boolean =>
  !blocksTile(entities, unit, point.x, point.y) &&
  canStrike(entities, { ...unit, ...point }, target) &&
  !entities.some(
    (entity) =>
      entity.kind === 'unit' &&
      !entity.transportId &&
      entity.id !== unit.id &&
      entity.hp > 0 &&
      Math.hypot(entity.x - point.x, entity.y - point.y) < UNIT_CLEARANCE,
  ) &&
  ![...slots].some(
    ([id, slot]) =>
      id !== unit.id &&
      Math.hypot(slot.point.x - point.x, slot.point.y - point.y) < UNIT_CLEARANCE,
  );

interface AttackRoute {
  point: Point;
  path: Point[];
}

/**
 * The nearest tile the fighter can both stand on and strike from, together with the
 * road to it, or nothing when the target cannot be attacked at all.
 */
const approachRoute = (
  entities: Entity[],
  slots: AttackSlots,
  unit: Unit,
  target: Entity,
  kept?: Point,
): AttackRoute | null => {
  const candidates = buildApproachCandidates(unit, target).sort(
    (first, second) =>
      Math.hypot(unit.x - first.x, unit.y - first.y) -
      Math.hypot(unit.x - second.x, unit.y - second.y),
  );

  if (kept && slotIsFree(entities, slots, unit, target, kept)) {
    candidates.unshift(kept);
  }

  for (const point of candidates) {
    if (!slotIsFree(entities, slots, unit, target, point)) {
      continue;
    }

    const path = findPath(unit.x, unit.y, point.x, point.y, (x, y) => {
      if (x === Math.round(point.x) && y === Math.round(point.y)) return false;
      if (x === Math.round(unit.x) && y === Math.round(unit.y)) return false;
      return blocksTile(entities, unit, x, y);
    });

    if (path.length > 0) {
      return { point, path };
    }
  }

  return null;
};

// The attack positions of other fighters belong to the fighter who claimed them: a
// hypothetical reach check walks the map without reserving a single tile.
const NO_SLOTS: AttackSlots = new Map();

/**
 * Whether a fighter can really attack a building, either from where he stands or
 * from a tile he can walk to. Soldiers watching a camp across a river besiege
 * nothing: they only hold a target nobody will ever storm, and the scenario would
 * never end.
 */
export const canReachBuilding = (
  unit: Unit,
  building: Building,
  entities: Entity[],
): boolean =>
  canStrike(entities, unit, building) ||
  approachRoute(entities, NO_SLOTS, unit, building) !== null;

export function createUnitActions(
  initialEntities: Entity[],
  effects: Record<string, UnitEffects>,
  onVisual: (event: CombatVisualEvent) => void = () => {},
  random: () => number = Math.random,
  initialDiplomacy?: CombatDiplomacy,
) {
  let entities = initialEntities;
  let diplomacy = initialDiplomacy;

  const medicines = new Map<string, MedicineState>();
  const orders = new Map<string, AttackOrder>();
  const slots = new Map<string, { targetId: string; point: Point }>();
  const ultimateCooldowns = new Map<string, number>();
  const cooldowns = new Map<string, number>();
  const disengaged = new Map<string, number>();
  const marches = new Map<string, Point>();
  const peaceful = new Map<string, Point>();
  const ignored = new Map<string, number>();
  let clock = 0;
  let scanIn = 0;

  const hostile = (first: Entity, second: Entity) =>
    isEnemy(first, second, diplomacy);

  const friendly = (first: Entity, second: Entity) =>
    isFriendly(first, second, diplomacy);

  const medicine = (unit: Unit): MedicineState => {
    let state = medicines.get(unit.id);
    if (!state) {
      state = {
        cooldown: 0,
        drinking: 0,
        hp: unit.hp,
        safe: 0,
        pending: false,
      };
      medicines.set(unit.id, state);
    }
    return state;
  };

  const effect = (id: string): UnitEffects =>
    effects[id] ?? (effects[id] = {
      hit: 0,
      rest: 0,
      smoke: 0,
      strike: 0,
      ultimate: 0,
      facingLeft: false,
      healing: 0,
      engaged: false,
    });

  const isTileBlocked = (unit: Unit, x: number, y: number): boolean =>
    blocksTile(entities, unit, x, y);

  const hasClearShot = (unit: Unit, target: Entity): boolean =>
    shotIsClear(entities, unit, target);

  const inRange = (unit: Unit, target: Entity): boolean =>
    canStrike(entities, unit, target);

  const approach = (unit: Unit, target: Entity, reserve = false): Point[] => {
    const kept = slots.get(unit.id);
    const route = approachRoute(
      entities,
      slots,
      unit,
      target,
      kept?.targetId === target.id ? kept.point : undefined,
    );

    if (!route) {
      if (reserve) {
        slots.delete(unit.id);
      }

      return [];
    }

    if (reserve) {
      slots.set(unit.id, { targetId: target.id, point: route.point });
    }

    return route.path;
  };

  const finish = (unit: Unit, rest = false, resume = true) => {
    slots.delete(unit.id);
    orders.delete(unit.id);
    unit.path = [];
    effect(unit.id).strike = 0;
    effect(unit.id).rest = rest ? REST_DURATION : 0;

    if (rest && unit.hp < unit.maxHp) {
      medicine(unit).pending = true;
      medicine(unit).safe = 0;
    }

    const goal = marches.get(unit.id);
    if (resume && goal) {
      unit.path = findPath(unit.x, unit.y, goal.x, goal.y, (x, y) => isTileBlocked(unit, x, y));
      effect(unit.id).rest = 0;
      if (!unit.path.length) {
        marches.delete(unit.id);
      }
    }
  };

  // A move order always wins over automatic retaliation, including during a swing.
  const cancel = (unit: Unit) => {
    medicine(unit).drinking = 0;
    medicine(unit).pending = false;
    effect(unit.id).healing = 0;
    marches.delete(unit.id);
    peaceful.delete(unit.id);
    finish(unit);
    disengaged.set(unit.id, DISENGAGE_DURATION);
  };

  const canEngage = (unit: Unit, target: Entity): boolean =>
    !isWorker(unit) &&
    !unit.transportId &&
    !(target.kind === 'unit' && target.transportId) &&
    unit.hp > 0 &&
    target.hp > 0 &&
    hostile(unit, target);

  const begin = (unit: Unit, target: Entity, defensive: boolean): boolean => {
    if (!canEngage(unit, target)) {
      return false;
    }

    const current = orders.get(unit.id);
    if (current?.targetId === target.id) {
      if (!defensive) {
        current.defensive = false;
      }
      return true;
    }

    medicine(unit).drinking = 0;
    medicine(unit).pending = false;
    effect(unit.id).healing = 0;
    finish(unit, false, false);
    orders.set(unit.id, {
      targetId: target.id,
      repath: 0,
      windup: -1,
      stuck: 0,
      defensive,
      anchor: { x: unit.x, y: unit.y },
    });
    return true;
  };

  const defend = (victim: Entity, attacker: Unit) => {
    for (const candidate of entities) {
      if (
        candidate.kind !== 'unit' ||
        isWorker(candidate) ||
        candidate.transportId ||
        candidate.hp <= 0 ||
        !friendly(candidate, victim) ||
        !hostile(candidate, attacker) ||
        candidate.path.length > 0 ||
        orders.has(candidate.id) ||
        (medicines.get(candidate.id)?.drinking ?? 0) > 0 ||
        (disengaged.get(candidate.id) ?? 0) > 0 ||
        peaceful.has(candidate.id)
      ) {
        continue;
      }

      const canRespond = candidate.stance !== 'hold' || inRange(candidate, attacker);
      const nearVictim =
        candidate.id === victim.id || combatDistance(candidate, victim) <= DEFENSE_RADIUS;

      if (canRespond && nearVictim) {
        begin(candidate, attacker, true);
      }
    }
  };

  const attack = (unit: Unit, target: Entity): boolean => {
    if (isWorker(unit)) {
      return false;
    }

    unit.stance = 'defensive';
    if (!canEngage(unit, target)) {
      return false;
    }

    marches.delete(unit.id);
    peaceful.delete(unit.id);
    const accepted = begin(unit, target, false);
    if (accepted) {
      disengaged.delete(unit.id);
      defend(target, unit);
    }
    return accepted;
  };

  const attackMove = (unit: Unit, target: Point): boolean => {
    if (isWorker(unit)) {
      return false;
    }

    unit.stance = 'defensive';
    cancel(unit);
    const goal = findNearestTerrainTile(
      target.x,
      target.y,
      unit.movementType,
      (x, y) => isTileBlocked(unit, x, y),
    );
    if (!goal) {
      return false;
    }

    const path = findPath(unit.x, unit.y, goal.x, goal.y, (x, y) => isTileBlocked(unit, x, y));
    if (!path.length) {
      return false;
    }

    marches.set(unit.id, goal);
    disengaged.delete(unit.id);
    unit.path = path;
    return true;
  };

  const move = (unit: Unit, target: Point): boolean => {
    unit.stance = isWorker(unit) ? 'hold' : 'defensive';
    cancel(unit);
    const validClick =
      !isTileBlocked(unit, Math.round(target.x), Math.round(target.y)) &&
      !entities.some(
        (entity) =>
          entity.kind === 'building' &&
          distanceFromBuildingFootprint(target.x, target.y, entity) < BUILDING_CLEARANCE,
      );

    const goal = validClick
      ? { ...target }
      : findNearestTerrainTile(
          target.x,
          target.y,
          unit.movementType,
          (x, y) => isTileBlocked(unit, x, y),
        );
    if (!goal) {
      return false;
    }

    const path = findPath(unit.x, unit.y, goal.x, goal.y, (x, y) => isTileBlocked(unit, x, y));
    if (!path.length) {
      return false;
    }

    peaceful.set(unit.id, goal);
    disengaged.set(unit.id, DISENGAGE_DURATION);
    unit.path = path;
    return true;
  };

  const enemiesNearby = (unit: Unit): boolean =>
    entities.some(
      (entity) =>
        entity.kind === 'unit' &&
        !entity.transportId &&
        entity.hp > 0 &&
        hostile(unit, entity) &&
        combatDistance(unit, entity) <= AGGRO_RANGE,
    );

  /** Enemy buildings within reach of an idle fighter, the closest one first. */
  const campsNearby = (unit: Unit, range: number): Entity[] =>
    entities
      .filter(
        (entity): entity is Building =>
          entity.kind === 'building' &&
          entity.hp > 0 &&
          hostile(unit, entity) &&
          combatDistance(unit, entity) <= range &&
          // A fighter told to hold never leaves his ground, yet a wall standing
          // within reach of his weapon is fair game.
          (unit.stance !== 'hold' || inRange(unit, entity)) &&
          !ignored.has(`${unit.id}:${entity.id}`),
      )
      .sort((first, second) => combatDistance(unit, first) - combatDistance(unit, second));

  const heal = (unit: Unit): boolean => {
    const state = medicine(unit);
    if (
      unit.transportId ||
      unit.hp <= 0 ||
      unit.hp >= unit.maxHp ||
      state.cooldown > 0 ||
      state.drinking > 0 ||
      enemiesNearby(unit)
    ) {
      return false;
    }

    cancel(unit);
    state.drinking = MEDICINE_DURATION;
    state.hp = unit.hp;
    effect(unit.id).healing = 0.01;
    return true;
  };

  const updateMedicine = (dt: number) => {
    for (const [id, state] of medicines) {
      const unit = entities.find(
        (entity): entity is Unit => entity.kind === 'unit' && entity.id === id,
      );
      if (!unit || unit.hp <= 0) {
        medicines.delete(id);
        continue;
      }

      state.cooldown = Math.max(0, state.cooldown - dt);
      const safe = !orders.has(id) && unit.path.length === 0 && !enemiesNearby(unit);

      if (state.drinking > 0) {
        if (!safe || unit.hp < state.hp) {
          state.drinking = 0;
          effect(id).healing = 0;
          continue;
        }

        state.drinking = Math.max(0, state.drinking - dt);
        effect(id).healing = (MEDICINE_DURATION - state.drinking) / MEDICINE_DURATION;

        if (state.drinking <= 0.000001) {
          unit.hp = Math.min(unit.maxHp, unit.hp + unit.maxHp * MEDICINE_HEAL_RATIO);
          state.drinking = 0;
          state.cooldown = MEDICINE_COOLDOWN;
          state.pending = false;
          effect(id).healing = 0;
        }
      } else if (state.pending) {
        state.safe = safe ? state.safe + dt : 0;
        if (state.safe >= MEDICINE_SAFE_DELAY && state.cooldown <= 0) {
          heal(unit);
        }
      }
    }
  };

  const decayEffectsAndTimers = (dt: number, activeIds: ReadonlySet<string>) => {
    for (const [id, slot] of slots) {
      if (!activeIds.has(id) || !activeIds.has(slot.targetId)) {
        slots.delete(id);
      }
    }

    for (const id of Object.keys(effects)) {
      if (!activeIds.has(id)) {
        delete effects[id];
        continue;
      }
      const fx = effects[id]!;
      for (const key of EFFECT_TIMERS) {
        fx[key] = Math.max(0, fx[key] - dt);
      }
    }

    for (const timers of [cooldowns, disengaged, ultimateCooldowns]) {
      for (const [id, remaining] of timers) {
        if (!activeIds.has(id)) {
          timers.delete(id);
        } else {
          timers.set(id, Math.max(0, remaining - dt));
        }
      }
    }

    for (const [key, until] of ignored) {
      if (until <= clock) {
        ignored.delete(key);
      }
    }
  };

  const updateMovementOrders = () => {
    for (const [id, goal] of peaceful) {
      const unit = entities.find(
        (entity): entity is Unit => entity.kind === 'unit' && entity.id === id,
      );
      if (!unit) {
        peaceful.delete(id);
        continue;
      }

      if (unit.path.length === 0) {
        if (Math.hypot(unit.x - goal.x, unit.y - goal.y) < 0.3) {
          peaceful.delete(id);
        } else {
          unit.path = findPath(
            unit.x,
            unit.y,
            goal.x,
            goal.y,
            (x, y) => isTileBlocked(unit, x, y),
          );
        }
      }
    }

    for (const id of marches.keys()) {
      const unit = entities.find(
        (entity): entity is Unit => entity.kind === 'unit' && entity.id === id,
      );
      if (!unit || (unit.path.length === 0 && !orders.has(id))) {
        marches.delete(id);
      }
    }
  };

  const scanIdleTargets = () => {
    for (const unit of entities) {
      if (
        unit.kind !== 'unit' ||
        isWorker(unit) ||
        unit.transportId ||
        unit.hp <= 0 ||
        orders.has(unit.id) ||
        (medicines.get(unit.id)?.drinking ?? 0) > 0 ||
        peaceful.has(unit.id) ||
        (disengaged.get(unit.id) ?? 0) > 0 ||
        (unit.path.length > 0 && !marches.has(unit.id))
      ) {
        continue;
      }

      const scanRange = Math.max(AGGRO_RANGE, unit.attackRange);
      const soldiers = entities
        .filter(
          (entity): entity is Unit =>
            entity.kind === 'unit' &&
            !entity.transportId &&
            entity.hp > 0 &&
            hostile(unit, entity) &&
            combatDistance(unit, entity) <= scanRange &&
            (unit.stance !== 'hold' || inRange(unit, entity)) &&
            !ignored.has(`${unit.id}:${entity.id}`),
        )
        .sort((first, second) => combatDistance(unit, first) - combatDistance(unit, second));
      // Defenders are fought first: a camp is stormed only once nobody guards it.
      const camps = soldiers.length > 0 ? [] : campsNearby(unit, scanRange);

      for (const enemy of [...soldiers, ...camps]) {
        if (inRange(unit, enemy) || approach(unit, enemy).length > 0) {
          begin(unit, enemy, true);
          break;
        }
        // Walls do not run away, so a road that failed once is not worth walking
        // through the whole map again on the very next scan.
        const retry = enemy.kind === 'building' ? SIEGE_RETRY_DELAY : IGNORE_DURATION;
        ignored.set(`${unit.id}:${enemy.id}`, clock + retry);
      }
    }
  };

  const processAttackOrders = (dt: number): CombatImpact[] => {
    // Collect impacts before applying them: equal duelists can land a final hit together.
    const impacts: CombatImpact[] = [];

    for (const [id, order] of orders) {
      const unit = entities.find(
        (entity): entity is Unit => entity.id === id && entity.kind === 'unit',
      );
      const target = entities.find((entity) => entity.id === order.targetId);

      if (!unit || unit.hp <= 0) {
        slots.delete(id);
        orders.delete(id);
        continue;
      }

      if (!target || target.hp <= 0 || !hostile(unit, target)) {
        finish(unit, !target || target.hp <= 0);
        continue;
      }

      const aim = entityCenter(target);
      // The leash measures how far the prey wandered: it follows the centre of the
      // target, because a fighter hammering the far wall of a keep stands right next
      // to it while the anchor corner of the footprint is leagues away.
      if (
        order.defensive &&
        Math.hypot(aim.x - order.anchor.x, aim.y - order.anchor.y) > LEASH_DISTANCE
      ) {
        ignored.set(`${id}:${target.id}`, clock + IGNORE_DURATION);
        finish(unit);
        continue;
      }

      effect(id).facingLeft = (aim.x - unit.x) - (aim.y - unit.y) < 0;
      order.repath -= dt;

      if (!inRange(unit, target)) {
        if (unit.stance === 'hold') {
          finish(unit);
          continue;
        }
        order.windup = -1;
        effect(id).strike = 0;
        if (order.repath <= 0) {
          unit.path = approach(unit, target, true);
          order.repath = REPATH_INTERVAL;
        }
        order.stuck = unit.path.length > 0 ? 0 : order.stuck + dt;
        if (order.stuck > STUCK_TIMEOUT) {
          ignored.set(`${id}:${target.id}`, clock + IGNORE_DURATION);
          finish(unit);
        }
        continue;
      }

      unit.path = [];
      if (order.windup >= 0) {
        order.windup -= dt;
        if (order.windup > 0) {
          continue;
        }
        const baseDamage = resolveAttackDamage(unit);
        const ultimate =
          baseDamage > 0 &&
          (ultimateCooldowns.get(id) ?? 0) <= 0 &&
          random() < ULTIMATE_CHANCE;
        if (ultimate) {
          ultimateCooldowns.set(id, ULTIMATE_COOLDOWN);
        }
        const damage = ultimate
          ? (target.kind === 'unit' ? target.hp : baseDamage * 3)
          : baseDamage;
        impacts.push({ attacker: unit, target, damage, ultimate });
        order.windup = -1;
      } else if ((cooldowns.get(id) ?? 0) <= 0) {
        const period = resolveAttackPeriod(unit);
        if (period === null) {
          continue;
        }
        order.windup = Math.min(MAX_WINDUP, period / 2);
        effect(id).strike = Math.min(STRIKE_ANIMATION_MAX, period);
        cooldowns.set(id, period);
      }
    }

    return impacts;
  };

  const applyCombatImpacts = (impacts: CombatImpact[]): Set<string> => {
    const ultimateVictims = new Set<string>();

    for (const { attacker, target, damage, ultimate } of impacts) {
      const aim = entityCenter(target);

      if (ultimate) {
        effect(attacker.id).ultimate = ULTIMATE_EFFECT_DURATION;
        onVisual({ kind: 'ultimate', x: aim.x, y: aim.y, color: attacker.color });
        if (target.kind === 'unit') {
          ultimateVictims.add(target.id);
        }
      }

      if (rangedWeapon(attacker.weapon) && damage > 0) {
        onVisual({
          kind: 'projectile',
          x: aim.x,
          y: aim.y,
          fromX: attacker.x,
          fromY: attacker.y,
          color: attacker.color,
        });
      }

      target.hp = Math.max(0, target.hp - damage);
      effect(target.id).hit = HIT_EFFECT_DURATION;

      if (damage > 0 && target.kind === 'unit') {
        onVisual({
          kind: 'hit',
          x: target.x,
          y: target.y,
          color: target.color,
        });
      }

      defend(target, attacker);
    }

    return ultimateVictims;
  };

  const removeDestroyedEntities = (ultimateVictims: ReadonlySet<string>) => {
    for (let i = entities.length - 1; i >= 0; i--) {
      const entity = entities[i]!;
      if (entity.hp > 0) {
        continue;
      }
      if (entity.kind === 'unit') {
        onVisual({
          kind: 'death',
          x: entity.x,
          y: entity.y,
          color: entity.color,
          ultimate: ultimateVictims.has(entity.id),
        });
      }
      entities.splice(i, 1);
    }
  };

  const tick = (dt: number) => {
    clock += dt;
    scanIn -= dt;

    const activeIds = new Set(entities.map((entity) => entity.id));
    updateMedicine(dt);
    decayEffectsAndTimers(dt, activeIds);
    updateMovementOrders();

    if (scanIn <= 0) {
      scanIn = AGGRO_SCAN_INTERVAL;
      scanIdleTargets();
    }

    const impacts = processAttackOrders(dt);
    const ultimateVictims = applyCombatImpacts(impacts);

    for (const entity of entities) {
      if (entity.kind === 'unit') {
        effect(entity.id).engaged = orders.has(entity.id);
      }
    }

    removeDestroyedEntities(ultimateVictims);
  };

  return {
    attack,
    attackMove,
    move,
    heal,
    cancel,
    hold: (unit: Unit) => {
      cancel(unit);
      disengaged.delete(unit.id);
      unit.stance = 'hold';
    },
    setEntities: (next: Entity[]) => {
      entities = next;
    },
    setDiplomacy: (next?: CombatDiplomacy) => {
      diplomacy = next;
    },
    isBusy: (id: string) =>
      orders.has(id) ||
      marches.has(id) ||
      (medicines.get(id)?.drinking ?? 0) > 0,
    tick,
    effect,
    isAttacking: (id: string, targetId?: string) => orders.has(id) &&
      (targetId === undefined || orders.get(id)?.targetId === targetId),
    getAttackSlot: (id: string) => slots.get(id)?.point,
  };
}
