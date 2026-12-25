import type { Unit } from '../entities/entities';

export type CompassDirection =
  | 'E'
  | 'SE'
  | 'S'
  | 'SW'
  | 'W'
  | 'NW'
  | 'N'
  | 'NE';

export const COMPASS_DIRECTIONS: readonly CompassDirection[] = [
  'E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE',
];

export interface UnitPose {
  moving: boolean;
  phase: number;
  facingX: number;
  facingY: number;
  direction: number;
}

const DIRECTION_COUNT = 8;
const SECTOR_ANGLE = Math.PI / 4;
const MIN_VECTOR = 0.001;
const GAIT_FREQUENCY = 8;
const DEFAULT_DIRECTION = 1;
const ISO_Y_SCALE = 0.5;

const DEFAULT_POSE: UnitPose = {
  moving: false,
  phase: 0,
  facingX: 1,
  facingY: 0.5,
  direction: DEFAULT_DIRECTION,
};

export const normalizeDirection = (direction: number): number =>
  ((Math.round(direction) % DIRECTION_COUNT) + DIRECTION_COUNT) % DIRECTION_COUNT;

export const directionName = (direction: number): CompassDirection =>
  COMPASS_DIRECTIONS[normalizeDirection(direction)] ?? 'SE';

export const directionFromVector = (dx: number, dy: number): number => {
  const isoX = dx - dy;
  const isoY = dx + dy;
  if (Math.hypot(isoX, isoY) <= MIN_VECTOR) {
    return DEFAULT_DIRECTION;
  }
  return normalizeDirection(Math.atan2(isoY, isoX) / SECTOR_ANGLE);
};

export const faceDirection = (unit: Unit, dx: number, dy: number): void => {
  const sx = dx - dy;
  const sy = (dx + dy) * ISO_Y_SCALE;
  const length = Math.hypot(sx, sy);
  if (length <= MIN_VECTOR) {
    return;
  }
  const pose = unit.pose ?? DEFAULT_POSE;
  unit.pose = {
    ...pose,
    facingX: sx / length,
    facingY: sy / length,
    direction: directionFromVector(dx, dy),
  };
};

export function updateUnitPose(
  unit: Unit,
  previous: { x: number; y: number; path: unknown[] } | undefined,
): void {
  const pose = unit.pose ?? DEFAULT_POSE;
  const dx = previous ? unit.x - previous.x : 0;
  const dy = previous ? unit.y - previous.y : 0;
  const distance = Math.hypot(dx, dy);
  const moving = distance > MIN_VECTOR &&
    (Boolean(previous?.path.length) || unit.path.length > 0);

  if (moving) {
    const sx = dx - dy;
    const sy = (dx + dy) * ISO_Y_SCALE;
    const length = Math.hypot(sx, sy);
    unit.pose = {
      moving: true,
      phase: (pose.phase + distance * GAIT_FREQUENCY) % (Math.PI * 2),
      facingX: sx / length,
      facingY: sy / length,
      direction: directionFromVector(dx, dy),
    };
  } else {
    unit.pose = { ...pose, moving: false };
  }
}
