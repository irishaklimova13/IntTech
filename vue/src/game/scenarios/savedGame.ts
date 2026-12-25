import type { CombatSnapshot } from '../combat/unitActions';
import type { GameEvent, GameState } from '../../store/game';
import { createSavedScenario, parseScenario, validateEntityShape, type SavedScenario } from './savedScenario';
import { RESOURCE_NAMES } from '../resources/resources';
import { WEAPONS } from '../combat/weapons';

export interface SavedGame {
  version: 1;
  scenarioOpening: string;
  showFog?: boolean;
  isCustomScene: boolean;
  scenario: SavedScenario;
  combat: CombatSnapshot;
  events: GameEvent[];
  nextEventId: number;
  countedStatisticsEvents: number[];
  scenarioTime: number;
  scenarioAttackTimer: number;
  aiRecruitTimer: number;
}

export function serializeGame(
  state: GameState,
  combat: CombatSnapshot,
  timers: Pick<SavedGame, 'scenarioTime' | 'scenarioAttackTimer' |
  'aiRecruitTimer' | 'scenarioOpening' | 'isCustomScene'>,
): string {
  const game: SavedGame = {
    version: 1,
    showFog: state.showFog,
    scenario: createSavedScenario(state),
    combat,
    events: state.events,
    nextEventId: state.nextEventId,
    countedStatisticsEvents: state.countedStatisticsEvents,
    ...timers,
  };
  return JSON.stringify(game);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const isPoint = (value: unknown): boolean =>
  isRecord(value) && isNumber(value.x) && isNumber(value.y);

const isEntries = (value: unknown, check: (entry: unknown) => boolean): boolean =>
  Array.isArray(value) && value.every(entry =>
    Array.isArray(entry) && entry.length === 2 &&
    typeof entry[0] === 'string' && check(entry[1]));

function validateCombat(value: unknown): asserts value is CombatSnapshot {
  if (!isRecord(value) || !isNumber(value.clock) || !isNumber(value.scanIn)) {
    throw new Error('Некорректное состояние боя.');
  }
  const isMedicine = (item: unknown) => isRecord(item) &&
    isNumber(item.cooldown) && isNumber(item.drinking) && isNumber(item.hp) &&
    isNumber(item.safe) && typeof item.pending === 'boolean';
  const isOrder = (item: unknown) => isRecord(item) && typeof item.targetId === 'string' &&
    isNumber(item.repath) && isNumber(item.windup) && isNumber(item.stuck) &&
    typeof item.defensive === 'boolean' && isPoint(item.anchor);
  const isSlot = (item: unknown) => isRecord(item) &&
    typeof item.targetId === 'string' && isPoint(item.point);
  if (!isEntries(value.medicines, isMedicine) || !isEntries(value.orders, isOrder) ||
      !isEntries(value.slots, isSlot) || !isEntries(value.ultimateCooldowns, isNumber) ||
      !isEntries(value.cooldowns, isNumber) || !isEntries(value.disengaged, isNumber) ||
      !isEntries(value.marches, isPoint) || !isEntries(value.peaceful, isPoint) ||
      !isEntries(value.ignored, isNumber)) {
    throw new Error('Некорректное состояние боя.');
  }
}

const isId = (value: unknown): boolean => typeof value === 'string' && value.length > 0;
const isAmount = (value: unknown): boolean =>
  isNumber(value) && Number.isSafeInteger(value) && value >= 0;
const isResource = (value: unknown): boolean =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(RESOURCE_NAMES, value);
const optionalBoolean = (value: unknown): boolean =>
  value === undefined || typeof value === 'boolean';

const validEvent = (event: unknown, nextId: number): boolean => {
  if (!isRecord(event) || !isNumber(event.id) || !Number.isSafeInteger(event.id) ||
      event.id <= 0 || event.id >= nextId) return false;

  switch (event.type) {
    case 'ENTITY_ADDED':
      validateEntityShape(event.entity, true);
      return optionalBoolean(event.purchase) &&
        (event.placement === undefined || event.placement === 'factionBase' ||
          event.placement === 'factionUnit');
    case 'ENTITY_REMOVED':
    case 'HOLD_REQUESTED':
    case 'DELIVER_RESOURCES_REQUESTED':
      return isId(event.entityId);
    case 'DAMAGE_REQUESTED':
      return isId(event.entityId) && isNumber(event.amount) && event.amount >= 0;
    case 'MOVE_REQUESTED':
      return isId(event.entityId) && isPoint(event.target) &&
        optionalBoolean(event.queued) && optionalBoolean(event.attackMove);
    case 'SPAWN_REQUESTED':
      return isId(event.buildingId) &&
        (event.weapon === undefined ||
          (typeof event.weapon === 'string' && Object.prototype.hasOwnProperty.call(WEAPONS, event.weapon))) &&
        (event.role === undefined || event.role === 'combat' || event.role === 'worker') &&
        (event.factionId === undefined || isAmount(event.factionId));
    case 'ATTACK_REQUESTED':
      return isId(event.entityId) && isId(event.targetId) && optionalBoolean(event.queued);
    case 'BOARD_REQUESTED':
      return isId(event.entityId) && isId(event.boatId);
    case 'DISEMBARK_REQUESTED':
      return isId(event.boatId);
    case 'RALLY_REQUESTED':
      return isId(event.buildingId) && isPoint(event.target);
    case 'HEAL_REQUESTED':
      return isId(event.entityId) && optionalBoolean(event.queued);
    case 'OBJECT_DESTROYED':
      return isAmount(event.factionId) && (event.kind === 'unit' || event.kind === 'building');
    case 'RESOURCE_GATHERED':
      return isAmount(event.factionId) && isResource(event.resourceType) && isAmount(event.amount);
    case 'GATHER_REQUESTED':
      return isId(event.entityId) && isId(event.resourceId);
    case 'MARKET_EXCHANGE_REQUESTED': {
      const exchange = event.exchange;
      return isAmount(event.factionId) && isRecord(exchange) &&
        isId(exchange.marketId) && isResource(exchange.from) &&
        isResource(exchange.to) && isAmount(exchange.amount);
    }
    case 'RESOURCE_ADDED': {
      const resource = event.resource;
      return isRecord(resource) && isId(resource.id) && isResource(resource.type) &&
        Number.isSafeInteger(resource.x) && Number.isSafeInteger(resource.y) &&
        isAmount(resource.amount);
    }
    case 'RESOURCE_REMOVED':
      return isId(event.resourceId);
    case 'ALLIANCE_REQUESTED':
    case 'RIVALRY_DECLARED':
      return isAmount(event.proposerId) && isAmount(event.recipientId);
    default:
      return false;
  }
};

export function parseGame(text: string): SavedGame {
  const value: unknown = JSON.parse(text);
  if (!isRecord(value) || value.version !== 1 || !isRecord(value.scenario) ||
      !Array.isArray(value.events) || !isNumber(value.nextEventId) ||
      !Number.isSafeInteger(value.nextEventId) || value.nextEventId < 1 ||
      !Array.isArray(value.countedStatisticsEvents) ||
      !isNumber(value.scenarioTime) ||
      !isNumber(value.scenarioAttackTimer) || !isNumber(value.aiRecruitTimer) ||
      value.scenarioTime < 0 || value.scenarioAttackTimer < 0 || value.aiRecruitTimer < 0) {
    throw new Error('Некорректный файл сохранения игры.');
  }
  if (value.showFog !== undefined && typeof value.showFog !== 'boolean') {
    throw new Error('Некорректное состояние тумана войны.');
  }
  const nextEventId = value.nextEventId;
  if (!value.events.every(event => validEvent(event, nextEventId)) ||
      new Set(value.events.map(event => event.id)).size !== value.events.length ||
      !value.countedStatisticsEvents.every(id =>
        Number.isSafeInteger(id) && id > 0 && id < nextEventId)) {
    throw new Error('Некорректные данные событий.');
  }
  if (typeof value.scenarioOpening !== 'string' ||
      !value.scenarioOpening ||
      typeof value.isCustomScene !== 'boolean') {
    throw new Error('Отсутствует начальное состояние сценария.');
  }
  parseScenario(value.scenarioOpening, true);
  validateCombat(value.combat);
  const scenario = parseScenario(JSON.stringify(value.scenario), true);
  return { ...value, scenario } as unknown as SavedGame;
}
