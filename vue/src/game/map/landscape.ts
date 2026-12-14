import { getTerrainAt, getMapBounds, isBridgeTile } from './terrain';

const NEIGHBORS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const LAND_DECOR = ['grass', 'flowers', 'fern', 'bush'] as const;

type DecorKind = 'tree' | 'grass' | 'reeds' | 'ripples' |
  'bridge' | 'flowers' | 'fern' | 'bush';

interface DecorItem {
  id: string;
  x: number;
  y: number;
  kind: DecorKind;
  variant: number;
}

export const tileVariation = (x: number, y: number) =>
  ((x + 31) * 73856093 ^ (y + 31) * 19349663) >>> 0;

const hasNeighborTerrain = (x: number, y: number, terrain: 'land' | 'water') =>
  NEIGHBORS.some(([dx, dy]) => getTerrainAt(x + dx, y + dy) === terrain);

export const tileColor = (x: number, y: number) => {
  const n = tileVariation(x, y);
  if (getTerrainAt(x, y) === 'water') {
    const shallow = ['#4d9390', '#529a93', '#579b90'];
    const deep = ['#367878', '#397e7e', '#3c8180'];
    return (hasNeighborTerrain(x, y, 'land') ? shallow : deep)[n % 3];
  }
  const shore = ['#899569', '#91986c', '#7f9267'];
  const land = ['#506e49', '#54744c', '#57754e', '#506f48', '#59764f'];
  return hasNeighborTerrain(x, y, 'water') ? shore[n % 3] : land[n % 5];
};

const addTileDecor = (decor: DecorItem[], x: number, y: number): void => {
  const n = tileVariation(x, y);
  const terrain = getTerrainAt(x, y);
  const shore = hasNeighborTerrain(x, y, 'water');

  if (isBridgeTile(x, y)) {
    decor.push({ id: `b${x}:${y}`, x, y, kind: 'bridge', variant: 0 });
  }
  if (terrain === 'water' && n % 3 === 0) {
    decor.push({ id: `w${x}:${y}`, x, y, kind: 'ripples', variant: n % 3 });
  }
  if (terrain === 'land' && (shore || n % 7 === 0)) {
    const kind = shore ? 'reeds' : LAND_DECOR[n % 4]!;
    decor.push({ id: `g${x}:${y}`, x, y, kind, variant: n % 3 });
  }
};

const addBorderTrees = (decor: DecorItem[]): void => {
  const { minX, maxX, minY, maxY } = getMapBounds();
  const seen = new Set<string>();
  const addTree = (x: number, y: number): void => {
    const id = `t${x}:${y}`;
    if (seen.has(id)) return;
    seen.add(id);
    decor.push({ id, x, y, kind: 'tree', variant: tileVariation(x, y) % 3 });
  };

  // Trees stay outside the playable footprint.
  for (let x = minX - 1; x <= maxX + 1; x += 2) {
    addTree(x, minY - 1);
    addTree(x, maxY + 1);
  }
  for (let y = minY - 1; y <= maxY + 1; y += 2) {
    addTree(minX - 1, y);
    addTree(maxX + 1, y);
  }
};

export function landscapeDecor(): DecorItem[] {
  const decor: DecorItem[] = [];
  const { minX, maxX, minY, maxY } = getMapBounds();
  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
      addTileDecor(decor, x, y);
    }
  }
  addBorderTrees(decor);
  return decor;
}
