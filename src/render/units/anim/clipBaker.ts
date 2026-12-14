// Clip sets baked ahead, off the main thread (play-test round 10, perf). Baking a unit type's clip set
// (combatSet.ts: dozens of arm IK solves) takes 20 to 60 ms, so a type's first squad on the field
// used to stall a frame that long. The renderer now asks a worker (clipWorker.ts) for the sets of the
// types that may show up soon: what the buildings are training, each player's line units for this
// age and the next, their extra units and their civil units. A set the worker has not delivered yet
// is still baked at once on the main thread, as before. Without workers (tests) nothing changes.

import { EXTRA_UNITS, ROSTER, unitForAge } from '../../../data/roster';
import { getUnitType, UNIT_TYPES, type UnitTypeDef, type UnitLine } from '../../../data/units';
import type { NationId } from '../../../data/nations';
import type { World } from '../../../sim/World';
import type { CombatSet } from './combatSet';

/** Types drawn by other renderers (guard animals), which have no clip set. */
const drawnElsewhere = (t: UnitTypeDef): boolean => t.mount === 'beast';

const nationLists = new Map<string, readonly string[]>();

/**
 * Unit types a player of `nation` at `age` may field soon: every line's unit for this age and the
 * next, the extra units of those ages and the civil units. Cached per nation and age.
 */
export function likelyTypes(nation: NationId, age: number): readonly string[] {
  const key = `${nation}:${age}`;
  let list = nationLists.get(key);
  if (list !== undefined) return list;
  const out: string[] = [];
  const add = (id: string | null): void => {
    if (id === null || out.includes(id)) return;
    const t = UNIT_TYPES.find((u) => u.id === id);
    if (t !== undefined && !drawnElsewhere(t)) out.push(id);
  };
  const lines = Object.keys(ROSTER[nation]) as UnitLine[];
  for (const line of lines) add(unitForAge(nation, line, age));
  for (const t of UNIT_TYPES) if (t.nation === nation && t.role !== 'military' && t.role !== 'guard') add(t.id);
  for (const e of EXTRA_UNITS) if (age >= e.minAge - 1 && age <= e.maxAge) add(UNIT_TYPES.find((u) => u.id === e.id)?.nation === nation ? e.id : null);
  for (const line of lines) add(unitForAge(nation, line, age + 1));
  list = out;
  nationLists.set(key, list);
  return list;
}

/** What the worker sends back. */
interface Baked {
  id: string;
  set: CombatSet | null;
}

/** Seconds between looks for types to bake. */
const LOOK_EVERY = 1;

export class ClipBaker {
  private worker: Worker | null = null;
  /** Sets the worker delivered and the renderer has not taken yet. */
  private readonly ready = new Map<string, CombatSet>();
  /** Types asked for (or no longer needed). */
  private readonly asked = new Set<string>();
  private wait = 0;
  /** Sets delivered so far (tests and debug). */
  delivered = 0;

  constructor() {
    if (typeof Worker === 'undefined') return;
    try {
      const w = new Worker(new URL('./clipWorker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<Baked>): void => {
        const { id, set } = e.data;
        if (set === null || !this.asked.has(id)) return;
        this.ready.set(id, set);
        this.delivered++;
      };
      // A worker that cannot start or fails leaves every set to the main thread, as before.
      w.onerror = (): void => {
        w.terminate();
        if (this.worker === w) this.worker = null;
      };
      this.worker = w;
    } catch {
      this.worker = null;
    }
  }

  /** True while a worker bakes sets. */
  get active(): boolean {
    return this.worker !== null;
  }

  /** The set of `id` the worker baked, once (undefined when not delivered). */
  take(id: string): CombatSet | undefined {
    const s = this.ready.get(id);
    if (s !== undefined) this.ready.delete(id);
    // Baked here or taken: a late delivery is dropped.
    this.asked.add(id);
    return s;
  }

  /**
   * Every LOOK_EVERY seconds: ask for the sets of the types in training queues first, then each
   * player's likely types. `has` says which types the renderer already has a set for.
   */
  foresee(world: World, dt: number, has: (id: string) => boolean): void {
    const w = this.worker;
    if (w === null) return;
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = LOOK_EVERY;
    const buildings = world.buildings;
    for (let i = 0; i < buildings.length; i++) {
      const q = buildings[i]!.queue;
      for (let k = 0; k < q.length; k++) this.ask(w, q[k]!.typeId, has);
    }
    for (const p of world.players) {
      if (p.neutral === true) continue;
      const ps = world.playerStates[p.id];
      if (ps === undefined) continue;
      const list = likelyTypes(p.nation, ps.age);
      for (let i = 0; i < list.length; i++) this.ask(w, list[i]!, has);
    }
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    this.ready.clear();
  }

  private ask(w: Worker, id: string, has: (id: string) => boolean): void {
    if (this.asked.has(id)) return;
    this.asked.add(id);
    if (has(id)) return;
    const t = getUnitType(id);
    if (drawnElsewhere(t)) return;
    w.postMessage(id);
  }
}
