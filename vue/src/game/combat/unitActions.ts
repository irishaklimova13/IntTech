import { canTraverseTerrain } from '../map/terrain';
import { WEAPONS, rangedWeapon, type WeaponType } from './weapons';
import {
  createUnit,
  createWorker,
  isWorker,
  type Building,
  type Entity,
  type Unit,
} from '../entities/entities';
import { findNearestTerrainTile, getTerrainAt } from '../map/terrain';
import { findPath, type Point } from '../movement/pathfinding';
import {
  buildingOccupiesTile,
  distanceFromBuildingFootprint,
} from '../entities/buildings';
import type { CombatVisualEvent } from './combatVisuals';

export const isEnemy = (a: Entity, b: Entity) =>
  (a.groupId ?? a.color) !== (b.groupId ?? b.color);

export const buildingContains = buildingOccupiesTile;

export const PRODUCER_LIMIT = 20;
export const producerCount = (entities: Entity[], id: string) =>
  entities.filter(e => e.kind === 'unit' && e.producerId === id && e.hp > 0).length;

export function spawnFromBuilding(
  entities: Entity[],
  building: Building,
  weapon?: WeaponType,
  role: 'combat' | 'worker' = 'combat',
): Unit | null {
  if (!entities.includes(building) || building.hp <= 0) return null;
  if (producerCount(entities, building.id) >= PRODUCER_LIMIT) return null;
  const movement = building.spawnType ?? 'land';
  if (role === 'worker' && movement !== 'land') return null;
  const centerX = building.x + (building.sizeTiles - 1) / 2;
  const centerY = building.y + (building.sizeTiles - 1) / 2;
  const points: Point[] = [];
  const radius = Math.ceil(building.sizeTiles / 2) + 2;
  for (let dx = -radius; dx <= radius; dx++) {
    for (let dy = -radius; dy <= radius; dy++) {
      points.push({ x: Math.round(centerX) + dx, y: Math.round(centerY) + dy });
    }
  }
  points.sort((a, b) =>
    Math.hypot(a.x - centerX, a.y - centerY) -
    Math.hypot(b.x - centerX, b.y - centerY),
  );
  const place = points.find(p => canTraverseTerrain(p.x, p.y, movement) && !entities.some(e =>
    e.kind === 'building' ? distanceFromBuildingFootprint(p.x, p.y, e) < 0.8 : !e.transportId &&
      Math.hypot(e.x - p.x, e.y - p.y) < 0.85,
  ));
  if (!place) return null;
  const chosen = movement === 'water' ? 'harpoon' : weapon;
  const spec = chosen ? WEAPONS[chosen] : undefined;
  const unit = role === 'worker'
    ? createWorker(place.x, place.y, building.color)
    : createUnit(place.x, place.y, building.color, movement, spec ? {
      weapon: chosen, strength: spec.strength, maxHealth: spec.health, health: spec.health,
      movementSpeed: spec.speed, attackSpeed: spec.attackSpeed,
    } : {});
  unit.groupId = building.groupId;
  unit.factionId = building.factionId;
  unit.producerId = building.id;
  entities.push(unit);
  return unit;
}

interface Attack {
  targetId: string;
  repath: number;
  windup: number;
  stuck: number;
  defensive: boolean;
  anchor: Point;
}
export interface UnitEffects {
  hit: number; rest: number; smoke: number; strike: number; ultimate: number;
  facingLeft: boolean; healing: number; engaged: boolean;
}

export function createUnitActions(
  initialEntities: Entity[], effects: Record<string, UnitEffects>,
  onVisual: (event: CombatVisualEvent) => void = () => {},
  random: () => number = Math.random,
) {
  let entities = initialEntities;
  const medicines = new Map<string, {
    cooldown: number;
    drinking: number;
    hp: number;
    safe: number;
    pending: boolean;
  }>();
  const medicine = (u: Unit) => {
    let state = medicines.get(u.id);
    if (!state) {
      state = {
        cooldown: 0,
        drinking: 0,
        hp: u.hp,
        safe: 0,
        pending: false,
      };
      medicines.set(u.id, state);
    }
    return state;
  };
  const orders = new Map<string, Attack>();
  const slots = new Map<string, { targetId: string; point: Point }>();
  const ultimateCooldowns = new Map<string, number>();
  const cooldowns = new Map<string, number>();
  const disengaged = new Map<string, number>();
  const marches = new Map<string, Point>();
  const peaceful = new Map<string, Point>();
  const ignored = new Map<string, number>();
  let clock = 0;
  let scanIn = 0;
  const effect = (id: string) => effects[id] ?? (effects[id] = {
    hit: 0,
    rest: 0,
    smoke: 0,
    strike: 0,
    ultimate: 0,
    facingLeft: false,
    healing: 0,
    engaged: false,
  });
  const blocked = (u: Unit, x: number, y: number) => !canTraverseTerrain(x, y, u.movementType) ||
    entities.some(e => e.kind === 'building' &&
      distanceFromBuildingFootprint(x, y, e) < 0.8 - 0.0001);
  const distance = (u: Unit, target: Entity) => target.kind === 'unit'
    ? Math.hypot(u.x - target.x, u.y - target.y)
    : distanceFromBuildingFootprint(u.x, u.y, target);
  const clearShot = (u: Unit, target: Entity) => {
    if (!rangedWeapon(u.weapon)) return true;
    const n = Math.ceil(Math.hypot(target.x - u.x, target.y - u.y) * 5);
    for (let i = 1; i < n; i++) {
      const x = u.x + (target.x - u.x) * i / n, y = u.y + (target.y - u.y) * i / n;
      if (entities.some(e => e.kind === 'building' &&
        e.id !== target.id &&
        buildingContains(e, Math.round(x), Math.round(y)))) return false;
    }
    return true;
  };
  const inRange = (u: Unit, target: Entity) => distance(u, target) <= (u.attackRange ?? 1.15) &&
    clearShot(u, target);
  const approach = (u: Unit, target: Entity, reserve = false): Point[] => {
    const available = (p: Point) => canTraverseTerrain(p.x, p.y, u.movementType) &&
      !entities.some(e => e.kind === 'building' &&
        distanceFromBuildingFootprint(p.x, p.y, e) < 0.8) &&
      inRange({ ...u, ...p }, target) &&
      !entities.some(e => e.kind === 'unit' &&
        !e.transportId &&
        e.id !== u.id &&
        e.hp > 0 &&
        Math.hypot(e.x - p.x, e.y - p.y) < 0.8) &&
      ![...slots].some(([id, slot]) => id !== u.id &&
        Math.hypot(slot.point.x - p.x, slot.point.y - p.y) < 0.8);
    const candidates: Point[] = [];
    if (target.kind === 'unit') {
      // Eight melee positions, separated by more than the collision diameter.
      for (let i = 0; i < 8; i++) {
        const angle = i * Math.PI / 4;
        const radius = rangedWeapon(u.weapon) ? u.attackRange * .8 : 1.1;
        candidates.push({
          x: target.x + Math.cos(angle) * radius,
          y: target.y + Math.sin(angle) * radius,
        });
      }
    } else {
      const left = Math.round(target.x) - 0.5;
      const top = Math.round(target.y) - 0.5;
      const right = left + target.sizeTiles;
      const bottom = top + target.sizeTiles;
      for (let i = 0; i <= target.sizeTiles * 2; i++) {
        const offset = i / 2;
        candidates.push({ x: left - 0.9, y: top + offset }, { x: right + 0.9, y: top + offset },
          { x: left + offset, y: top - 0.9 }, { x: left + offset, y: bottom + 0.9 });
      }
    }
    candidates.sort((a, b) => Math.hypot(u.x - a.x, u.y - a.y) - Math.hypot(u.x - b.x, u.y - b.y));
    const previous = slots.get(u.id);
    if (previous?.targetId === target.id &&
      available(previous.point)) candidates.unshift(previous.point);
    for (const p of candidates) {
      if (!available(p)) continue;
      const path = findPath(u.x, u.y, p.x, p.y, (x, y) => {
        if (x === Math.round(p.x) && y === Math.round(p.y)) return false;
        if (x === Math.round(u.x) && y === Math.round(u.y)) return false;
        return blocked(u, x, y);
      });
      if (path.length) {
        if (reserve) slots.set(u.id, { targetId: target.id, point: p });
        return path;
      }
    }
    if (reserve) slots.delete(u.id);
    return [];
  };
  const finish = (u: Unit, rest = false, resume = true) => {
    slots.delete(u.id);
    orders.delete(u.id); u.path = []; effect(u.id).strike = 0;
    effect(u.id).rest = rest ? 1.2 : 0;
    if (rest && u.hp < u.maxHp) { medicine(u).pending = true; medicine(u).safe = 0; }
    const goal = marches.get(u.id);
    if (resume && goal) {
      u.path = findPath(u.x, u.y, goal.x, goal.y, (x, y) => blocked(u, x, y));
      effect(u.id).rest = 0;
      if (!u.path.length) marches.delete(u.id);
    }
  };
  // A move order always wins over automatic retaliation, including during a swing.
  const cancel = (u: Unit) => {
    medicine(u).drinking = 0;
    medicine(u).pending = false;
    effect(u.id).healing = 0;
    marches.delete(u.id);
    peaceful.delete(u.id);
    finish(u);
    disengaged.set(u.id, 1.5);
  };
  const begin = (u: Unit, target: Entity, defensive: boolean) => {
    if (isWorker(u)) return false;
    if (u.transportId ||
      (target.kind === 'unit' && target.transportId) ||
      u.hp <= 0 ||
      target.hp <= 0 ||
      !isEnemy(u, target)) return false;
    const current = orders.get(u.id);
    if (current?.targetId === target.id) { if (!defensive) current.defensive = false; return true; }
    medicine(u).drinking = 0; medicine(u).pending = false; effect(u.id).healing = 0;
    finish(u, false, false);
    orders.set(u.id, { targetId: target.id, repath: 0, windup: -1, stuck: 0,
      defensive, anchor: { x: u.x, y: u.y } });
    return true;
  };
  const defend = (victim: Entity, attacker: Unit) => {
    for (const candidate of entities) {
      if (candidate.kind !== 'unit' ||
        isWorker(candidate) ||
        candidate.transportId ||
        candidate.hp <= 0 ||
        isEnemy(candidate, victim) ||
        !isEnemy(candidate, attacker) ||
        candidate.path.length ||
        orders.has(candidate.id) ||
        (medicines.get(candidate.id)?.drinking ?? 0) > 0 ||
        (disengaged.get(candidate.id) ?? 0) > 0 ||
        peaceful.has(candidate.id)) continue;
      if ((candidate.stance !== 'hold' || inRange(candidate, attacker)) &&
        (candidate.id === victim.id || distance(candidate, victim) <= 3)) {
        begin(candidate, attacker, true);
      }
    }
  };
  const attack = (u: Unit, target: Entity) => {
    if (isWorker(u)) return false;
    u.stance = 'defensive';
    if (u.transportId ||
      (target.kind === 'unit' && target.transportId) ||
      u.hp <= 0 ||
      target.hp <= 0 ||
      !isEnemy(u, target)) return false;
    marches.delete(u.id); peaceful.delete(u.id);
    const accepted = begin(u, target, false);
    if (accepted) { disengaged.delete(u.id); defend(target, u); }
    return accepted;
  };
  const attackMove = (u: Unit, target: Point) => {
    if (isWorker(u)) return false;
    u.stance = 'defensive';
    cancel(u);
    const goal = findNearestTerrainTile(target.x, target.y, u.movementType,
      (x, y) => blocked(u, x, y));
    if (!goal) return false;
    const path = findPath(u.x, u.y, goal.x, goal.y, (x, y) => blocked(u, x, y));
    if (!path.length) return false;
    marches.set(u.id, goal);
    disengaged.delete(u.id);
    u.path = path;
    return true;
  };
  const move = (u: Unit, target: Point) => {
    u.stance = isWorker(u) ? 'hold' : 'defensive';
    cancel(u);
    const validClick = !blocked(u, Math.round(target.x), Math.round(target.y)) &&
      !entities.some(e => e.kind === 'building' &&
        distanceFromBuildingFootprint(target.x, target.y, e) < 0.8);
    const goal = validClick
      ? { ...target }
      : findNearestTerrainTile(
        target.x,
        target.y,
        u.movementType,
        (x, y) => blocked(u, x, y),
      );
    if (!goal) return false;
    const path = findPath(u.x, u.y, goal.x, goal.y, (x, y) => blocked(u, x, y));
    if (!path.length) return false;
    peaceful.set(u.id, goal);
    disengaged.set(u.id, 1.5);
    u.path = path;
    return true;
  };
  const enemiesNearby = (u: Unit) => entities.some(e => e.kind === 'unit' &&
    !e.transportId &&
    e.hp > 0 &&
    isEnemy(u, e) &&
    distance(u, e) <= 3);
  const heal = (u: Unit) => {
    const state = medicine(u);
    if (u.transportId ||
      u.hp <= 0 ||
      u.hp >= u.maxHp ||
      state.cooldown > 0 ||
      state.drinking > 0 ||
      enemiesNearby(u)) return false;
    cancel(u);
    state.drinking = 2; state.hp = u.hp;
    effect(u.id).healing = 0.01;
    return true;
  };
  const tick = (dt: number) => {
    clock += dt;
    scanIn -= dt;
    const ids = new Set(entities.map(e => e.id));
    for (const [id, state] of medicines) {
      const unit = entities.find((e): e is Unit => e.kind === 'unit' && e.id === id);
      if (!unit || unit.hp <= 0) { medicines.delete(id); continue; }
      state.cooldown = Math.max(0, state.cooldown - dt);
      const safe = !orders.has(id) && !unit.path.length && !enemiesNearby(unit);
      if (state.drinking > 0) {
        if (!safe || unit.hp < state.hp) { state.drinking = 0; effect(id).healing = 0; continue; }
        state.drinking = Math.max(0, state.drinking - dt);
        effect(id).healing = (2 - state.drinking) / 2;
        if (state.drinking <= 0.000001) {
          unit.hp = Math.min(unit.maxHp, unit.hp + unit.maxHp * 0.35);
          state.drinking = 0; state.cooldown = 12; state.pending = false; effect(id).healing = 0;
        }
      } else if (state.pending) {
        state.safe = safe ? state.safe + dt : 0;
        if (state.safe >= 3 && state.cooldown <= 0) heal(unit);
      }
    }
    for (const [id, slot] of slots) if (!ids.has(id) || !ids.has(slot.targetId)) slots.delete(id);
    for (const id of Object.keys(effects)) {
      if (!ids.has(id)) { delete effects[id]; continue; }
      const fx = effects[id]!;
      for (const key of ['hit', 'rest', 'smoke', 'strike', 'ultimate'] as const) {
        fx[key] = Math.max(0, fx[key] - dt);
      }
    }
    for (const timers of [cooldowns, disengaged, ultimateCooldowns]) {
      for (const [id, remaining] of timers) {
        if (!ids.has(id)) timers.delete(id);
        else timers.set(id, Math.max(0, remaining - dt));
      }
    }
    for (const [id, goal] of peaceful) {
      const unit = entities.find((e): e is Unit => e.kind === 'unit' && e.id === id);
      if (!unit) { peaceful.delete(id); continue; }
      if (unit.path.length === 0) {
        if (Math.hypot(unit.x - goal.x, unit.y - goal.y) < 0.3) peaceful.delete(id);
        else unit.path = findPath(unit.x, unit.y, goal.x, goal.y, (x, y) => blocked(unit, x, y));
      }
    }
    for (const id of marches.keys()) {
      const unit = entities.find((e): e is Unit => e.kind === 'unit' && e.id === id);
      if (!unit || (unit.path.length === 0 && !orders.has(id))) marches.delete(id);
    }
    for (const [key, until] of ignored) if (until <= clock) ignored.delete(key);
    if (scanIn <= 0) {
      scanIn = 0.25;
      for (const unit of entities) {
        if (unit.kind !== 'unit' ||
          isWorker(unit) ||
          unit.transportId ||
          unit.hp <= 0 ||
          orders.has(unit.id) ||
          (medicines.get(unit.id)?.drinking ?? 0) > 0 ||
          peaceful.has(unit.id) ||
          (disengaged.get(unit.id) ?? 0) > 0 ||
          (unit.path.length && !marches.has(unit.id))) continue;
        const enemies = entities.filter((e): e is Unit => e.kind === 'unit' &&
          !e.transportId &&
          e.hp > 0 &&
          isEnemy(unit, e) &&
          distance(unit, e) <= Math.max(3, unit.attackRange) &&
          (unit.stance !== 'hold' || inRange(unit, e)) &&
          !ignored.has(unit.id + ':' + e.id));
        enemies.sort((a, b) => distance(unit, a) - distance(unit, b));
        for (const enemy of enemies) {
          if (inRange(unit, enemy) || approach(unit, enemy).length) {
            begin(unit, enemy, true); break;
          }
          ignored.set(unit.id + ':' + enemy.id, clock + 3);
        }
      }
    }
    // Collect impacts before applying them: equal duelists can land a final hit together.
    const impacts: { attacker: Unit; target: Entity; damage: number; ultimate: boolean }[] = [];
    for (const [id, order] of orders) {
      const unit = entities.find((e): e is Unit => e.id === id && e.kind === 'unit');
      const target = entities.find(e => e.id === order.targetId);
      if (!unit || unit.hp <= 0) { slots.delete(id); orders.delete(id); continue; }
      if (!target || target.hp <= 0 || !isEnemy(unit, target)) { finish(unit, true); continue; }
      if (order.defensive && Math.hypot(target.x - order.anchor.x, target.y - order.anchor.y) > 5) {
        ignored.set(id + ':' + target.id, clock + 3);
        finish(unit); continue;
      }
      effect(id).facingLeft = (target.x - unit.x) - (target.y - unit.y) < 0;
      order.repath -= dt;
      if (!inRange(unit, target)) {
        if (unit.stance === 'hold') { finish(unit); continue; }
        order.windup = -1;
        effect(id).strike = 0;
        if (order.repath <= 0) { unit.path = approach(unit, target, true); order.repath = 0.4; }
        order.stuck = unit.path.length ? 0 : order.stuck + dt;
        if (order.stuck > 2) { ignored.set(id + ':' + target.id, clock + 3); finish(unit); }
        continue;
      }
      unit.path = [];
      if (order.windup >= 0) {
        order.windup -= dt;
        if (order.windup > 0) continue;
        const baseDamage = Math.max(0, unit.strength ?? unit.attackDamage ?? 20);
        const ultimate = baseDamage > 0 && (ultimateCooldowns.get(id) ?? 0) <= 0 && random() < 0.02;
        if (ultimate) ultimateCooldowns.set(id, 30);
        impacts.push({ attacker: unit, target, ultimate,
          damage: ultimate ? (target.kind === 'unit' ? target.hp : baseDamage * 3) : baseDamage });
        order.windup = -1;
      } else if ((cooldowns.get(id) ?? 0) <= 0) {
        const period = 1 / Math.max(0.05, unit.attackSpeed ?? 1);
        order.windup = Math.min(0.22, period / 2);
        effect(id).strike = Math.min(0.45, period);
        cooldowns.set(id, period);
      }
    }
    const ultimateVictims = new Set<string>();
    for (const { attacker, target, damage, ultimate } of impacts) {
      if (ultimate) {
        effect(attacker.id).ultimate = 0.3;
        onVisual({ kind: 'ultimate', x: target.x, y: target.y, color: attacker.color });
        if (target.kind === 'unit') ultimateVictims.add(target.id);
      }
      if (rangedWeapon(attacker.weapon) &&
        damage > 0) onVisual({ kind: 'projectile', x: target.x, y: target.y,
        fromX: attacker.x, fromY: attacker.y, color: attacker.color });
      target.hp = Math.max(0, target.hp - damage);
      effect(target.id).hit = 0.35;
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
    for (const e of entities) if (e.kind === 'unit') effect(e.id).engaged = orders.has(e.id);
    for (let i = entities.length - 1; i >= 0; i--) {
      const entity = entities[i]!;
      if (entity.hp > 0) continue;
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
  return {
    attack,
    attackMove,
    move,
    heal,
    cancel,
    hold: (u: Unit) => {
      cancel(u);
      disengaged.delete(u.id);
      u.stance = 'hold';
    },
    setEntities: (next: Entity[]) => {
      entities = next;
    },
    isBusy: (id: string) =>
      orders.has(id) ||
      marches.has(id) ||
      (medicines.get(id)?.drinking ?? 0) > 0,
    tick,
    effect,
    isAttacking: (id: string) => orders.has(id),
    getAttackSlot: (id: string) => slots.get(id)?.point,
  };
}