import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStore } from 'vuex';

import { useRtsGame } from '../../src/composables/useRtsGame';
import gameModule, {
  type GameEventPayload,
  type GameState,
} from '../../src/store/game';
import {
  createBuilding,
  createUnit,
  type BuildingType,
  type Entity,
  type MovementType,
} from '../../src/game/entities/entities';
import { canTraverseTerrain, isInsideMap } from '../../src/game/map/terrain';
import { type FactionRelation } from '../../src/game/diplomacy/relations';

const DUELIST = 'unit-duelist';
const MARAUDER = 'unit-marauder';
const CAMP = 'building-camp';
const HEALTH = 100000;

/**
 * A storehouse that survives a couple of hits and burns down within a few
 * seconds. It stands in for every wall the tests raise, and a storehouse never
 * recruits, so the last wall standing is the only thing keeping a scenario alive.
 */
const STORE: BuildingType = {
  id: 'warehouse',
  name: 'Склад',
  sizeTiles: 1,
  color: '#3b82f6',
  maxHp: 240,
  height3d: 28,
};

interface Point {
  x: number;
  y: number;
}

const colour = (factionId: number) => (factionId === 1 ? '#3b82f6' : '#dc2626');

/**
 * Orders and the scenario AI are driven by the requestAnimationFrame loop, so the
 * tests run the real loop with minimal window stubs and advance frames by hand.
 */
const createScene = () => {
  const scope = globalThis as Record<string, unknown>;
  const handlers = new Map<string, (event: { code?: string }) => void>();
  let pending: ((time: number) => void) | null = null;

  const previous = {
    window: scope.window,
    requestAnimationFrame: scope.requestAnimationFrame,
    cancelAnimationFrame: scope.cancelAnimationFrame,
  };

  scope.window = {
    addEventListener: (type: string, handler: (event: { code?: string }) => void) => {
      handlers.set(type, handler);
    },
    removeEventListener: (type: string) => {
      handlers.delete(type);
    },
  };
  scope.requestAnimationFrame = (callback: (time: number) => void) => {
    pending = callback;
    return 1;
  };
  scope.cancelAnimationFrame = () => {
    pending = null;
  };

  const store = createStore({ modules: { game: gameModule } });
  const rts = useRtsGame(() => 0.5, store);

  let clock = 0;

  const state = (): GameState => (store.state as { game: GameState }).game;

  const frame = () => {
    clock += 16;
    const callback = pending;
    pending = null;
    callback?.(clock);
  };

  const frames = (count: number) => {
    for (let index = 0; index < count; index += 1) {
      frame();
    }
  };

  const enqueue = (event: GameEventPayload) => {
    store.commit('game/ENQUEUE_EVENT', event);
    frame();
  };

  /** Queues an order and lets it wait for the next frame, so timing stays in one place. */
  const commit = (event: GameEventPayload) => {
    store.commit('game/ENQUEUE_EVENT', event);
  };

  /** An empty map: every soldier and every wall on it belongs to the test. */
  const clear = () => {
    frame(); // init only queues the starting scene
    state().entities.forEach((entity) => {
      enqueue({ type: 'ENTITY_REMOVED', entityId: entity.id });
    });
    assert.equal(state().entities.length, 0, 'the scene should be empty');
  };

  /** Unkillable by accident, so only an explicit kill or a siege can end it. */
  const addUnit = (
    position: Point,
    id: string,
    factionId: number,
    movementType: MovementType = 'land',
  ) => {
    const unit = createUnit(position.x, position.y, colour(factionId), movementType, {
      health: HEALTH,
      maxHealth: HEALTH,
    });

    unit.id = id;
    unit.factionId = factionId;

    enqueue({ type: 'ENTITY_ADDED', entity: unit });
    assert.ok(state().entities.some((entity) => entity.id === id), `${id} was refused by the map`);

    return id;
  };

  const addCamp = (
    position: Point,
    id: string,
    factionId: number,
    type: BuildingType = STORE,
  ) => {
    const building = createBuilding(position.x, position.y, { ...type, color: colour(factionId) });

    building.id = id;
    building.factionId = factionId;

    enqueue({ type: 'ENTITY_ADDED', entity: building });
    assert.ok(state().entities.some((entity) => entity.id === id), `${id} was refused by the map`);

    return id;
  };

  const find = (id: string) => state().entities.find((entity) => entity.id === id);
  const health = (id: string) => find(id)?.hp ?? 0;

  const kill = (id: string) => {
    assert.equal(rts.applyDamage(id, 999999), true, `${id} is on the map`);
    frame();
  };

  const select = (ids: string[]) => store.commit('game/SET_SELECTION', ids);

  /** Diplomacy lives in the store: the scenario only asks for a relation to be set. */
  const relate = (first: number, second: number, relation: FactionRelation) => {
    store.commit('game/SET_FACTION_RELATION', { first, second, relation });
    frame();
  };

  const start = () => {
    rts.startScenario();
    frame();
    assert.equal(rts.gameStatus.value, 'running', 'the scenario started');
  };

  /** Runs the loop until the scenario is decided; false means nothing decided it. */
  const runUntilDecided = (limit = 2400) => {
    for (let index = 0; index < limit && rts.gameStatus.value === 'running'; index += 1) {
      frame();
    }

    return rts.gameStatus.value !== 'running';
  };

  const shutdown = () => {
    rts.destroy();
    scope.window = previous.window;
    scope.requestAnimationFrame = previous.requestAnimationFrame;
    scope.cancelAnimationFrame = previous.cancelAnimationFrame;
  };

  return {
    rts, state, frame, frames, enqueue, commit, clear, addUnit, addCamp,
    find, health, kill, select, relate, start, runUntilDecided, shutdown,
  };
};

type Scene = ReturnType<typeof createScene>;

/** Free land tiles at least `clearance` tiles away from everything on the map. */
const freeTiles = (entities: Entity[], count: number, clearance = 3): Point[] => {
  const tiles: Point[] = [];

  for (let y = -12; y <= 12 && tiles.length < count; y += 1) {
    for (let x = -12; x <= 12 && tiles.length < count; x += 1) {
      if (!isInsideMap(x, y) || !canTraverseTerrain(x, y, 'land')) {
        continue;
      }

      if (entities.some((entity) => Math.hypot(entity.x - x, entity.y - y) < clearance)
        || tiles.some((tile) => Math.hypot(tile.x - x, tile.y - y) < 2)) {
        continue;
      }

      tiles.push({ x, y });
    }
  }

  assert.equal(tiles.length, count, `${count} free land tiles are needed`);

  return tiles;
};

/**
 * A camp spot `steps` tiles from the fighter with nothing but open land in
 * between: a camp across the river would be a target the AI must refuse, not a
 * siege the test can wait for.
 */
const campBeside = (scene: Scene, from: Point, steps: number): Point => {
  const directions = [[steps, 0], [-steps, 0], [0, steps], [0, -steps]];

  for (const [dx, dy] of directions) {
    const path = Array.from({ length: steps + 1 }, (_, step) => ({
      x: from.x + (dx * step) / steps,
      y: from.y + (dy * step) / steps,
    }));
    const target = path[path.length - 1]!;
    const crowded = scene.state().entities
      .some(entity => Math.hypot(entity.x - target.x, entity.y - target.y) < 2);

    if (isInsideMap(target.x, target.y)
      && !crowded
      && path.every(tile => canTraverseTerrain(tile.x, tile.y, 'land'))) {
      return target;
    }
  }

  throw new Error(`no open land ${steps} tiles away from ${from.x},${from.y}`);
};

/** A river tile nobody can walk a camp up to. */
const riverTile = (entities: Entity[]): Point => {
  for (let y = -12; y <= 12; y += 1) {
    for (let x = -12; x <= 12; x += 1) {
      if (canTraverseTerrain(x, y, 'water')
        && !entities.some(entity => Math.hypot(entity.x - x, entity.y - y) < 8)) {
        return { x, y };
      }
    }
  }

  throw new Error('no free river tile found');
};

const createArena = () => {
  const scene = createScene();
  scene.rts.init();
  scene.clear();

  return scene;
};

test('a lone soldier storms an empty camp without being ordered to', () => {
  const scene = createArena();
  const [home] = freeTiles(scene.state().entities, 1);

  scene.addUnit(home!, DUELIST, 1);
  scene.addCamp(campBeside(scene, home!, 2), CAMP, 2);
  scene.start();

  assert.equal(scene.runUntilDecided(), true, 'the siege ends the scenario, it does not stall');
  assert.equal(scene.rts.gameStatus.value, 'won');
  assert.equal(scene.find(CAMP), undefined, 'the camp is what lost the enemy the scenario');

  scene.shutdown();
});

test('enemy soldiers are attacked before the camp behind them', () => {
  const scene = createArena();
  const [home] = freeTiles(scene.state().entities, 1);
  const foe = { x: home!.x + 1, y: home!.y };

  scene.addUnit(home!, DUELIST, 1);
  scene.addUnit(foe, MARAUDER, 2);
  scene.addCamp(campBeside(scene, home!, 2), CAMP, 2);
  scene.start();

  scene.frames(200);

  assert.ok(scene.health(MARAUDER) < HEALTH, 'the duelist beats on the enemy soldier');
  assert.equal(scene.health(CAMP), STORE.maxHp, 'while a defender lives, the walls are not it');

  scene.kill(MARAUDER);

  assert.equal(scene.runUntilDecided(), true, 'the survivor turns to the camp');
  assert.equal(scene.rts.gameStatus.value, 'won');
  assert.equal(scene.find(CAMP), undefined);

  scene.shutdown();
});

test('a camp the fighters can not walk up to is never a target', () => {
  const scene = createArena();
  const [shore] = freeTiles(scene.state().entities, 1);

  scene.addCamp(shore!, CAMP, 2);
  scene.addUnit(riverTile(scene.state().entities), 'unit-boat', 1, 'water');
  scene.start();

  scene.frames(600); // 10 seconds: a boat can not storm the shore

  assert.equal(scene.health(CAMP), STORE.maxHp, 'nobody attacked the camp from the water');
  assert.equal(scene.rts.gameStatus.value, 'running', 'and watching it does not win the map');

  scene.shutdown();
});

test('right click on an enemy camp is an attack order on that camp', () => {
  const scene = createArena();
  const [home] = freeTiles(scene.state().entities, 1);
  const camp = campBeside(scene, home!, 5);

  scene.addUnit(home!, DUELIST, 1);
  scene.addCamp(camp, CAMP, 2);
  scene.start();

  scene.select([DUELIST]);
  const screen = scene.rts.worldToScreen(camp.x, camp.y);

  scene.rts.gameStatus.value = 'paused';
  scene.rts.commandMoveTo(screen.x, screen.y);
  assert.equal(scene.state().events.length, 0, 'a paused scenario accepts no order');

  // A camp five tiles off is beyond what a fighter acquires on his own, and the
  // scenario AI gives targets to its own factions only, so within one frame the
  // clicked order is the single possible author of the command below.
  scene.rts.gameStatus.value = 'running';
  scene.rts.commandMoveTo(screen.x, screen.y);
  scene.frame();

  assert.equal(scene.find(DUELIST)?.activeCommand?.type, 'ATTACK');
  assert.equal(scene.find(DUELIST)?.activeCommand?.targetId, CAMP);

  scene.frames(150);
  assert.ok(scene.health(CAMP) < STORE.maxHp, 'and he starts knocking it down');

  scene.shutdown();
});

test('the last player building falls to a siege and the scenario is lost', () => {
  const scene = createArena();
  const [home] = freeTiles(scene.state().entities, 1);
  const foe = { x: home!.x + 1, y: home!.y };

  scene.addUnit(foe, MARAUDER, 2);
  scene.addUnit(home!, DUELIST, 1);
  scene.addCamp(campBeside(scene, home!, 3), CAMP, 1);
  scene.start();

  scene.kill(DUELIST);

  assert.equal(scene.rts.gameStatus.value, 'running', 'a standing house is still the player');

  assert.equal(scene.runUntilDecided(), true, 'the enemy soldier knocks it down');
  assert.equal(scene.rts.gameStatus.value, 'lost');
  assert.match(scene.rts.gameMessage.value, /Поражение/);
  assert.equal(scene.find(CAMP), undefined);

  scene.shutdown();
});

test('annihilating both squads with nothing else on the map is a defeat', () => {
  const scene = createArena();
  const [home] = freeTiles(scene.state().entities, 1);

  scene.addUnit(home!, DUELIST, 1);
  scene.addUnit({ x: home!.x + 1, y: home!.y }, MARAUDER, 2);
  scene.start();

  scene.rts.applyDamage(DUELIST, 999999);
  scene.rts.applyDamage(MARAUDER, 999999);
  scene.frame();

  assert.equal(scene.state().entities.length, 0, 'no soldier and no wall is left');
  assert.equal(scene.rts.gameStatus.value, 'lost', 'the player has nothing left to win with');
  assert.match(scene.rts.gameMessage.value, /ничего вашего не осталось/);

  scene.shutdown();
});

const RAIDERS = 'unit-raider';
const FLOODED = 'building-flooded-camp';
const OWN = 'building-own-camp';
const ALLY = 'building-ally-camp';

/** A keep wide enough for its anchor corner to sit far away from its own walls. */
const KEEP: BuildingType = { ...STORE, sizeTiles: 3, maxHp: 120, height3d: 60 };

/** A wall that outlives every order a test can click at it. */
const BASTION: BuildingType = { ...STORE, maxHp: 5000 };

/**
 * A `size` by `size` plot of open land and the tile diagonally beside it. That tile
 * lies close to the far wall and far from the anchor corner of the footprint, which
 * is precisely where a pursuit limit measured to the wrong point goes wrong.
 */
const keepSpot = (scene: Scene, size: number): { fort: Point; siege: Point } => {
  const open = (x: number, y: number) => isInsideMap(x, y)
    && canTraverseTerrain(x, y, 'land')
    && !scene.state().entities.some((e) => Math.hypot(e.x - x, e.y - y) < 3);

  for (let y = -11; y <= 11 - size; y += 1) {
    for (let x = -11; x <= 11 - size; x += 1) {
      const fort = { x, y };
      const siege = { x: x + size + 1, y: y + size + 1 };
      const plot: Point[] = [siege];

      for (let dy = 0; dy < size; dy += 1) {
        for (let dx = 0; dx < size; dx += 1) {
          plot.push({ x: x + dx, y: y + dy });
        }
      }

      if (plot.every((tile) => open(tile.x, tile.y))) {
        return { fort, siege };
      }
    }
  }

  throw new Error(`no open ${size}x${size} plot left on the map`);
};

/** A water tile ringed by water, `min`..`max` tiles from the spot, or nothing. */
const deepWater = (
  entities: Entity[],
  from: Point,
  min: number,
  max: number,
): Point | null => {
  for (let y = -12; y <= 12; y += 1) {
    for (let x = -12; x <= 12; x += 1) {
      const step = Math.hypot(x - from.x, y - from.y);
      const ringed = [[1, 0], [-1, 0], [0, 1], [0, -1]]
        .every(([dx, dy]) => canTraverseTerrain(x + dx, y + dy, 'water'));

      if (step >= min && step <= max && ringed && canTraverseTerrain(x, y, 'water')
        && !entities.some((entity) => Math.hypot(entity.x - x, entity.y - y) < 2)) {
        return { x, y };
      }
    }
  }

  return null;
};

/** A shore tile with a camp site of open water beside it, unreachable from the land. */
const floodedShore = (entities: Entity[]): { shore: Point; water: Point } => {
  for (let y = -12; y <= 12; y += 1) {
    for (let x = -12; x <= 12; x += 1) {
      if (!isInsideMap(x, y) || !canTraverseTerrain(x, y, 'land')
        || entities.some((entity) => Math.hypot(entity.x - x, entity.y - y) < 3)) {
        continue;
      }

      const water = deepWater(entities, { x, y }, 2, 3);
      if (water) {
        return { shore: { x, y }, water };
      }
    }
  }

  throw new Error('no shore with deep water beside it');
};

test('a soldier storms a 3x3 keep without ever being ordered to', () => {
  const scene = createArena();
  const spot = keepSpot(scene, KEEP.sizeTiles);

  scene.addCamp(spot.fort, CAMP, 2, KEEP);
  scene.addUnit(spot.siege, DUELIST, 1);
  scene.start();

  assert.equal(scene.runUntilDecided(), true, 'the keep is taken, not stared at');
  assert.equal(scene.rts.gameStatus.value, 'won');
  assert.equal(scene.find(CAMP), undefined, 'the keep lost its owner the scenario');

  scene.shutdown();
});

test('a camp nobody can walk up to gives way to a camp that can be stormed', () => {
  const scene = createArena();
  const spot = floodedShore(scene.state().entities);

  scene.addUnit(spot.shore, RAIDERS, 2);
  scene.addCamp(spot.water, FLOODED, 1);
  scene.addCamp(campBeside(scene, spot.shore, 6), CAMP, 1);
  scene.start();

  scene.frames(2000);

  assert.ok(scene.health(CAMP) < STORE.maxHp, 'the raider storms the camp he can reach');
  assert.equal(scene.health(FLOODED), STORE.maxHp, 'a camp standing in the river is left alone');

  scene.shutdown();
});

test('friendly walls are spared while the enemy wall next to them burns', () => {
  const scene = createArena();
  const [home] = freeTiles(scene.state().entities, 1);

  scene.addUnit(home!, DUELIST, 1);
  scene.addCamp(campBeside(scene, home!, 2), CAMP, 2);
  scene.addCamp(campBeside(scene, home!, 2), OWN, 1);
  scene.start();

  assert.equal(scene.runUntilDecided(), true, 'the enemy camp decides the scenario');
  assert.equal(scene.rts.gameStatus.value, 'won');
  assert.equal(scene.health(OWN), STORE.maxHp, 'nobody touched the friendly wall');

  scene.shutdown();
});

test('the scenario ends once every rival is gone and only allies are left', () => {
  const scene = createArena();
  const ally = scene.rts.addFaction();
  assert.ok(ally !== undefined, 'a third faction joined the map');

  scene.relate(1, ally!, 'allied');

  const [home] = freeTiles(scene.state().entities, 1);

  scene.addUnit(home!, DUELIST, 1);
  scene.addCamp(campBeside(scene, home!, 2), CAMP, 2);
  scene.addCamp(campBeside(scene, home!, 2), ALLY, ally!);
  scene.start();

  assert.equal(scene.runUntilDecided(), true, 'the last rival wall decides the outcome');
  assert.equal(scene.rts.gameStatus.value, 'won', 'an ally standing is no reason to go on');
  assert.equal(scene.health(ALLY), STORE.maxHp, 'the allied wall was never attacked');

  scene.shutdown();
});

test('a repeated order does not cost the blow that is already on its way', () => {
  const hitFrames = (clickAgain: boolean) => {
    const scene = createArena();
    const [home] = freeTiles(scene.state().entities, 1);

    scene.addCamp(campBeside(scene, home!, 2), CAMP, 2, BASTION);
    scene.addUnit(home!, DUELIST, 1);
    scene.start();

    const order = () => scene.commit({
      type: 'ATTACK_REQUESTED',
      entityId: DUELIST,
      targetId: CAMP,
    });
    order();

    const hits: number[] = [];
    let before = scene.health(CAMP);

    for (let frame = 1; frame <= 150; frame += 1) {
      scene.frame();

      const wall = scene.health(CAMP);
      if (wall < before) {
        hits.push(frame);
      }
      before = wall;

      // The player is impatient and clicks the burning wall over and over again.
      if (clickAgain && frame >= 3 && frame <= 30) {
        order();
      }
    }

    scene.shutdown();
    return hits;
  };

  const once = hitFrames(false);
  const repeated = hitFrames(true);

  assert.ok(once.length >= 2, `the wall was hit ${once.length} times in 150 frames`);
  assert.deepEqual(repeated, once, 'a repeated order must not reset the prepared blow');
});

const FAR = 'building-far-camp';

test('a fighter told to hold storms a wall within reach and keeps his ground', () => {
  const scene = createArena();
  const [home] = freeTiles(scene.state().entities, 1);

  scene.addUnit(home!, DUELIST, 1);
  scene.addCamp(campBeside(scene, home!, 2), CAMP, 2);
  scene.addCamp(campBeside(scene, home!, 7), FAR, 2);
  scene.start();

  scene.select([DUELIST]);
  scene.rts.holdSelected();
  scene.frames(600);

  assert.ok(scene.health(CAMP) < STORE.maxHp, 'a wall within reach is fair game even on hold');
  assert.equal(scene.health(FAR), STORE.maxHp, 'he does not leave his ground for another wall');

  const holder = scene.find(DUELIST);
  assert.ok(holder && Math.hypot(holder.x - home!.x, holder.y - home!.y) < 1,
    'he stayed where he was told');

  scene.shutdown();
});

test('an attack move burns the camp on the road and still walks to its goal', () => {
  const scene = createArena();
  const [home] = freeTiles(scene.state().entities, 1);
  const camp = campBeside(scene, home!, 5);
  const goal = campBeside(scene, camp, 5);

  scene.addUnit(home!, DUELIST, 1);
  scene.addCamp(camp, CAMP, 2);
  // A rival wall far down the road keeps the scenario running: once the last enemy
  // falls the loop freezes, and a frozen loop never finishes a march.
  scene.addCamp(campBeside(scene, goal, 6), FAR, 2);
  scene.start();

  scene.select([DUELIST]);
  const screen = scene.rts.worldToScreen(goal.x, goal.y);
  scene.rts.commandMoveTo(screen.x, screen.y, false, true);
  scene.frames(2600);

  assert.equal(scene.find(CAMP), undefined, 'the camp on the road did not outlast the march');
  assert.equal(scene.health(FAR), STORE.maxHp, 'a wall beyond his reach is no reason to stop');

  const soldier = scene.find(DUELIST);
  const away = soldier ? Math.hypot(soldier.x - goal.x, soldier.y - goal.y) : -1;
  assert.ok(away >= 0 && away < 1.5, `the march ended at ${away} tiles from the goal`);

  scene.shutdown();
});
