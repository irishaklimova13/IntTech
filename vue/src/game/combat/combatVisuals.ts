export interface CombatVisualEvent {
  kind: 'hit' | 'death' | 'ultimate' | 'projectile';
  ultimate?: boolean;
  fromX?: number;
  fromY?: number;
  x: number;
  y: number;
  color: string;
}
export interface CombatVisual extends CombatVisualEvent {
  id: number;
  ttl: number;
  duration: number
}

const durations = { projectile: 0.2, death: 15, ultimate: 0.22, hit: 0.6 };

export function createCombatVisuals(items: CombatVisual[]) {
  let sequence = 0;
  return {
    add(event: CombatVisualEvent) {
      // Prefer dropping a short splash before removing older remains in huge battles.
      if (items.length >= 256) {
        const splash = items.findIndex(e => e.kind !== 'death');
        items.splice(splash < 0 ? 0 : splash, 1);
      }
      const duration = durations[event.kind];
      items.push({ ...event, id: ++sequence, ttl: duration, duration });
    },
    tick(dt: number) {
      for (let i = items.length - 1; i >= 0; i--) {
        items[i]!.ttl -= dt;
        if (items[i]!.ttl <= 0.000001) items.splice(i, 1);
      }
    },
  };
}
