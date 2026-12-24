import type { CombatSnapshot } from '../combat/unitActions';
import type { GameEvent, GameState } from '../../store/game';
import { createSavedScenario, parseScenario, type SavedScenario } from './savedScenario';

export interface SavedGame {
  version: 1;
  scenarioOpening: string;
  isCustomScene: boolean;
  scenario: SavedScenario;
  combat: CombatSnapshot;
  events: GameEvent[];
  nextEventId: number;
  countedStatisticsEvents: number[];
  completedMarketExchanges: string[];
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
    scenario: createSavedScenario(state),
    combat,
    events: state.events,
    nextEventId: state.nextEventId,
    countedStatisticsEvents: state.countedStatisticsEvents,
    completedMarketExchanges: state.completedMarketExchanges,
    ...timers,
  };
  return JSON.stringify(game, null, 2);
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

export function parseGame(text: string): SavedGame {
  const value: unknown = JSON.parse(text);
  if (!isRecord(value) || value.version !== 1 || !isRecord(value.scenario) ||
      !Array.isArray(value.events) || !isNumber(value.nextEventId) ||
      !Number.isSafeInteger(value.nextEventId) || value.nextEventId < 1 ||
      !Array.isArray(value.countedStatisticsEvents) ||
      !Array.isArray(value.completedMarketExchanges) || !isNumber(value.scenarioTime) ||
      !isNumber(value.scenarioAttackTimer) || !isNumber(value.aiRecruitTimer) ||
      value.scenarioTime < 0 || value.scenarioAttackTimer < 0 || value.aiRecruitTimer < 0) {
    throw new Error('Некорректный файл сохранения игры.');
  }
  const nextEventId = value.nextEventId;
  if (value.events.length !== 0 || !value.countedStatisticsEvents.every(id =>
      Number.isSafeInteger(id) && id > 0 && id < nextEventId) ||
      !value.completedMarketExchanges.every(id => typeof id === 'string')) {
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
