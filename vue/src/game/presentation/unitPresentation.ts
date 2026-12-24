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

export type PrismFaceKind = 'front' | 'back' | 'left' | 'right';

export interface ProjectedFace {
  kind: PrismFaceKind;
  points: string;
  centerX: number;
  centerY: number;
  depth: number;
}

export interface UnitPrismGeometry {
  faces: ProjectedFace[];
  topPoints: string;
  topCenterX: number;
  topCenterY: number;
  frontX: number;
  frontY: number;
  rightX: number;
  rightY: number;
  leftX: number;
  leftY: number;
}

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
const FACE_VISIBILITY_EPSILON = 0.02;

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

/** Maps a world-space vector to one of 8 isometric-aligned compass sectors. */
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

interface PrismDimensions {
  halfLength: number;
  halfWidth: number;
  height: number;
  centerX: number;
  baseY: number;
}

const LAND_PRISM: PrismDimensions = {
  halfLength: 7.5,
  halfWidth: 7.5,
  height: 15,
  centerX: 24,
  baseY: 38,
};

const WATER_PRISM: PrismDimensions = {
  halfLength: 14,
  halfWidth: 7.5,
  height: 8,
  centerX: 24,
  baseY: 41,
};

const formatPoints = (pts: ReadonlyArray<[number, number]>): string =>
  pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

/** Projects a 3D cuboid rotated to one of 8 yaw directions into isometric SVG space. */
export const projectUnitPrism = (
  direction: number,
  water = false,
): UnitPrismGeometry => {
  const dim = water ? WATER_PRISM : LAND_PRISM;
  const yaw = normalizeDirection(direction) * SECTOR_ANGLE;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);

  const project = (lx: number, ly: number, lz: number): [number, number] => {
    const rx = lx * cos - ly * sin;
    const ry = lx * sin + ly * cos;
    return [dim.centerX + rx, dim.baseY + ry * ISO_Y_SCALE - lz];
  };

  const { halfLength: hl, halfWidth: hw, height: h } = dim;
  const bfl = project(hl, -hw, 0);
  const bfr = project(hl, hw, 0);
  const bbr = project(-hl, hw, 0);
  const bbl = project(-hl, -hw, 0);

  const tfl = project(hl, -hw, h);
  const tfr = project(hl, hw, h);
  const tbr = project(-hl, hw, h);
  const tbl = project(-hl, -hw, h);

  const rawFaces: Array<{
    kind: PrismFaceKind;
    corners: [number, number][];
    normalY: number;
  }> = [
    { kind: 'front', corners: [bfl, bfr, tfr, tfl], normalY: sin },
    { kind: 'back', corners: [bbr, bbl, tbl, tbr], normalY: -sin },
    { kind: 'right', corners: [bfr, bbr, tbr, tfr], normalY: cos },
    { kind: 'left', corners: [bbl, bfl, tfl, tbl], normalY: -cos },
  ];

  const faces: ProjectedFace[] = rawFaces
    .filter((face) => face.normalY > FACE_VISIBILITY_EPSILON)
    .map((face) => {
      const cx = face.corners.reduce((sum, [x]) => sum + x, 0) / 4;
      const cy = face.corners.reduce((sum, [, y]) => sum + y, 0) / 4;
      return {
        kind: face.kind,
        points: formatPoints(face.corners),
        centerX: cx,
        centerY: cy,
        depth: face.normalY,
      };
    })
    .sort((first, second) => first.depth - second.depth);

  const [topCenterX, topCenterY] = project(0, 0, h);
  const [frontX, frontY] = project(hl, 0, h * 0.55);
  const [rightX, rightY] = project(0, hw, h * 0.5);
  const [leftX, leftY] = project(0, -hw, h * 0.5);

  return {
    faces,
    topPoints: formatPoints([tfl, tfr, tbr, tbl]),
    topCenterX,
    topCenterY,
    frontX,
    frontY,
    rightX,
    rightY,
    leftX,
    leftY,
  };
};
