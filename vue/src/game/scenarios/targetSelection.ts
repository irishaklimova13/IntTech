import { canReachTarget } from '../combat/attackPositions';
import { combatDistance, isEnemy, type CombatDiplomacy } from '../combat/hostility';
import {
  isWorker,
  type Building,
  type Entity,
  type Unit,
} from '../entities/entities';

export interface TargetOrder {
  entityId: string;
  targetId: string;
}

const CACHE_SECONDS = 4;
const CACHE_LIMIT = 400;

const closestTo = (
  unit: Unit,
  candidates: Entity[],
): Entity | undefined => candidates
  .slice()
  .sort((first, second) => combatDistance(unit, first) - combatDistance(unit, second))[0];

export const createTargetSelector = (playerFactionId: () => number) => {
  const sieges = new Map<string, { until: number; ok: boolean }>();

  const campIsAttackable = (
    unit: Unit,
    camp: Building,
    alive: Entity[],
    now: number,
  ): boolean => {
    const key = `${unit.movementType}:${unit.weapon}:${unit.attackRange}:` +
      `${Math.round(unit.x)},${Math.round(unit.y)}>${camp.id}@${camp.x},${camp.y}`;
    const known = sieges.get(key);

    if (known && known.until > now) {
      return known.ok;
    }

    if (sieges.size > CACHE_LIMIT) {
      sieges.clear();
    }

    const ok = canReachTarget(unit, camp, alive);
    sieges.set(key, { ok, until: now + CACHE_SECONDS });
    return ok;
  };

  return (
    entities: Entity[],
    diplomacy: CombatDiplomacy,
    now: number,
  ): TargetOrder[] => {
    const alive = entities.filter(
      (entity) => entity.hp > 0 && (entity.kind !== 'unit' || entity.transportId === undefined),
    );
    const units = alive.filter((entity): entity is Unit => entity.kind === 'unit');
    const camps = alive.filter((entity): entity is Building => entity.kind === 'building');
    const orders: TargetOrder[] = [];

    for (const unit of units) {
      if (
        isWorker(unit) ||
        unit.stance === 'hold' ||
        unit.factionId === undefined ||
        unit.factionId === playerFactionId()
      ) {
        continue;
      }

      if (unit.activeCommand?.type === 'ATTACK' && unit.activeCommand.targetId) {
        const held = alive.find((entity) => entity.id === unit.activeCommand?.targetId);
        if (held && isEnemy(unit, held, diplomacy)) {
          continue;
        }
      }

      const rival = closestTo(unit, units.filter(
        (other) => other.id !== unit.id &&
          isEnemy(unit, other, diplomacy) &&
          canReachTarget(unit, other, alive),
      ));
      const target = rival ?? closestTo(unit, camps.filter(
        (camp) => isEnemy(unit, camp, diplomacy) &&
          campIsAttackable(unit, camp, alive, now),
      ));

      if (target) {
        orders.push({ entityId: unit.id, targetId: target.id });
      }
    }

    return orders;
  };
};
