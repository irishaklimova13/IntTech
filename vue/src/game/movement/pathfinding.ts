
export interface Point {
  x: number;
  y: number;
}

interface SearchNode extends Point {
  g: number;
  f: number;
  parent: SearchNode | null;
}

interface TerrainCandidate extends Point {
  distance: number;
}

type BlockedCheck = (x: number, y: number) => boolean;

const GRID_EPSILON = 1e-10;
const TARGET_SEARCH_RADIUS = 20;

const MOVEMENT_DIRECTIONS = [
  { dx: 1, dy: 0, cost: 1 },
  { dx: -1, dy: 0, cost: 1 },
  { dx: 0, dy: 1, cost: 1 },
  { dx: 0, dy: -1, cost: 1 },
  { dx: 1, dy: 1, cost: Math.SQRT2 },
  { dx: 1, dy: -1, cost: Math.SQRT2 },
  { dx: -1, dy: 1, cost: Math.SQRT2 },
  { dx: -1, dy: -1, cost: Math.SQRT2 },
];

const tileKey = (x: number, y: number): string =>
  `${x},${y}`;

const sameTile = (first: Point, second: Point): boolean =>
  first.x === second.x && first.y === second.y;

const roundPoint = (x: number, y: number): Point => ({
  x: Math.round(x),
  y: Math.round(y),
});

/**
 * Octile distance for eight movement directions.
 */
const heuristic = (point: Point, target: Point): number => {
  const dx = Math.abs(point.x - target.x);
  const dy = Math.abs(point.y - target.y);

  return Math.max(dx, dy) +
    (Math.SQRT2 - 1) * Math.min(dx, dy);
};

/**
 * Checks whether a direct segment crosses blocked tiles.
 */
const hasClearLine = (
  from: Point,
  to: Point,
  isBlocked: BlockedCheck,
): boolean => {
  const current = roundPoint(from.x, from.y);
  const target = roundPoint(to.x, to.y);

  const dx = to.x - from.x;
  const dy = to.y - from.y;

  const stepX = Math.sign(dx);
  const stepY = Math.sign(dy);

  const deltaX = dx === 0
    ? Infinity
    : 1 / Math.abs(dx);

  const deltaY = dy === 0
    ? Infinity
    : 1 / Math.abs(dy);

  let nextX = dx === 0
    ? Infinity
    : (current.x + stepX * 0.5 - from.x) / dx;

  let nextY = dy === 0
    ? Infinity
    : (current.y + stepY * 0.5 - from.y) / dy;

  while (!sameTile(current, target)) {
    const crossX = current.x === target.x
      ? Infinity
      : nextX;

    const crossY = current.y === target.y
      ? Infinity
      : nextY;

    if (Math.abs(crossX - crossY) <= GRID_EPSILON) {
      if (
        isDiagonalBlocked(
          current,
          stepX,
          stepY,
          isBlocked,
        )
      ) {
        return false;
      }

      current.x += stepX;
      current.y += stepY;

      nextX += deltaX;
      nextY += deltaY;
    } else if (crossX < crossY) {
      current.x += stepX;
      nextX += deltaX;
    } else {
      current.y += stepY;
      nextY += deltaY;
    }

    if (isBlocked(current.x, current.y)) {
      return false;
    }
  }

  return !isBlocked(target.x, target.y);
};

const selectBestNode = (
  open: Map<string, SearchNode>,
): SearchNode | null => {
  let best: SearchNode | null = null;

  for (const node of open.values()) {
    if (!best || node.f < best.f) {
      best = node;
    }
  }

  return best;
};

const reconstructPath = (target: SearchNode): Point[] => {
  const path: Point[] = [];
  let node: SearchNode | null = target;

  while (node) {
    path.push({ x: node.x, y: node.y });
    node = node.parent;
  }

  return path.reverse().slice(1);
};

const isDiagonalBlocked = (
  current: Point,
  dx: number,
  dy: number,
  isBlocked: BlockedCheck,
): boolean => {
  if (dx === 0 || dy === 0) {
    return false;
  }

  return isBlocked(current.x + dx, current.y) ||
    isBlocked(current.x, current.y + dy);
};

const updateNeighbor = (
  open: Map<string, SearchNode>,
  current: SearchNode,
  point: Point,
  target: Point,
  cost: number,
): void => {
  const key = tileKey(point.x, point.y);
  const nextG = current.g + cost;
  const existing = open.get(key);

  if (existing && nextG >= existing.g) {
    return;
  }

  const nextF = nextG + heuristic(point, target);

  if (existing) {
    existing.g = nextG;
    existing.f = nextF;
    existing.parent = current;
    return;
  }

  open.set(key, {
    ...point,
    g: nextG,
    f: nextF,
    parent: current,
  });
};

const expandNeighbors = (
  current: SearchNode,
  target: Point,
  open: Map<string, SearchNode>,
  closed: Set<string>,
  isBlocked: BlockedCheck,
): void => {
  for (const { dx, dy, cost } of MOVEMENT_DIRECTIONS) {
    const point = {
      x: current.x + dx,
      y: current.y + dy,
    };

    const key = tileKey(point.x, point.y);

    if (closed.has(key) || isBlocked(point.x, point.y)) {
      continue;
    }

    if (isDiagonalBlocked(current, dx, dy, isBlocked)) {
      continue;
    }

    updateNeighbor(open, current, point, target, cost);
  }
};

/**
 * Finds a route to a specific tile, excluding the start tile.
 */
const findPathToTile = (
  start: Point,
  target: Point,
  isBlocked: BlockedCheck,
): Point[] => {
  if (sameTile(start, target)) {
    return [target];
  }

  const open = new Map<string, SearchNode>();
  const closed = new Set<string>();

  const first: SearchNode = {
    ...start,
    g: 0,
    f: heuristic(start, target),
    parent: null,
  };

  open.set(tileKey(start.x, start.y), first);

  while (open.size > 0) {
    const current = selectBestNode(open);

    if (!current) {
      break;
    }

    if (sameTile(current, target)) {
      return reconstructPath(current);
    }

    const key = tileKey(current.x, current.y);

    open.delete(key);
    closed.add(key);

    expandNeighbors(
      current,
      target,
      open,
      closed,
      isBlocked,
    );
  }

  return [];
};

const findFurthestVisible = (
  from: Point,
  path: Point[],
  index: number,
  isBlocked: BlockedCheck,
): number => {
  for (
    let candidate = path.length - 1;
    candidate >= index;
    candidate--
  ) {
    if (hasClearLine(from, path[candidate]!, isBlocked)) {
      return candidate;
    }
  }

  return index;
};

/**
 * Removes intermediate tiles when a direct segment is clear.
 */
const smoothPath = (
  start: Point,
  path: Point[],
  isBlocked: BlockedCheck,
): Point[] => {
  if (path.length <= 1) {
    return path;
  }

  const smoothed: Point[] = [];
  let from = start;
  let index = 0;

  while (index < path.length) {
    const visibleIndex = findFurthestVisible(
      from,
      path,
      index,
      isBlocked,
    );

    const next = path[visibleIndex]!;

    smoothed.push(next);
    from = next;
    index = visibleIndex + 1;
  }

  return smoothed;
};

const collectTargetCandidates = (
  target: Point,
  isBlocked: BlockedCheck,
): TerrainCandidate[] => {
  const candidates: TerrainCandidate[] = [];
  const radius = TARGET_SEARCH_RADIUS;

  for (let dx = -radius; dx <= radius; dx++) {
    for (let dy = -radius; dy <= radius; dy++) {
      if (dx === 0 && dy === 0) {
        continue;
      }

      const x = target.x + dx;
      const y = target.y + dy;

      if (isBlocked(x, y)) {
        continue;
      }

      candidates.push({
        x,
        y,
        distance: dx * dx + dy * dy,
      });
    }
  }

  return candidates.sort((a, b) =>
    a.distance - b.distance ||
    a.x - b.x ||
    a.y - b.y,
  );
};

const findAlternativePath = (
  start: Point,
  actualStart: Point,
  target: Point,
  isBlocked: BlockedCheck,
): Point[] => {
  const candidates = collectTargetCandidates(target, isBlocked);

  for (const candidate of candidates) {
    const path = findPathToTile(start, candidate, isBlocked);

    if (path.length > 0) {
      return smoothPath(actualStart, [start, ...path], isBlocked);
    }
  }

  return [];
};

const findExactTargetPath = (
  start: Point,
  actualStart: Point,
  requestedTarget: Point,
  exactTarget: Point,
  isBlocked: BlockedCheck,
): Point[] => {
  if (hasClearLine(actualStart, exactTarget, isBlocked)) {
    return [exactTarget];
  }

  const path = findPathToTile(start, requestedTarget, isBlocked);

  if (path.length === 0) {
    return [];
  }

  path[path.length - 1] = exactTarget;

  return smoothPath(actualStart, [start, ...path], isBlocked);
};

/**
 * Finds a route to the requested point or a reachable alternative.
 */
export const findPath = (
  startX: number,
  startY: number,
  targetX: number,
  targetY: number,
  isBlocked: BlockedCheck,
): Point[] => {
  const start = roundPoint(startX, startY);
  const actualStart = { x: startX, y: startY };
  const requestedTarget = roundPoint(targetX, targetY);
  const exactTarget = { x: targetX, y: targetY };

  if (!isBlocked(requestedTarget.x, requestedTarget.y)) {
    return findExactTargetPath(
      start,
      actualStart,
      requestedTarget,
      exactTarget,
      isBlocked,
    );
  }

  return findAlternativePath(
    start,
    actualStart,
    requestedTarget,
    isBlocked,
  );
};
