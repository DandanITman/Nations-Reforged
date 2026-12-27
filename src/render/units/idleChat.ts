// Citizens with nothing to do (play-test round 18): two who stand side by side turn to each other and talk for a
// while, a third one joins in, then each minds his own business (anim/clipsRest.ts). Render only, from sim time
// and places: nobody walks, and the "idle citizens" button still counts them.

import { hash01 } from '../../core/rng';
import type { Squad } from '../../sim/types';
import type { World } from '../../sim/World';

/** Two within this distance (m) talk. */
const REACH = 2.9;
/** Seconds between two looks at who stands beside whom. */
const EVERY = 0.5;
/** A round of a group (s): the talk, then the rest of it apart. */
const ROUND = 34;
const TALK = 23;

/** A citizen who stands about without a job or an order. */
export const resting = (sq: Squad): boolean =>
  sq.type.role === 'citizen' && sq.job === null && !sq.moving && !sq.engaged && !sq.retreating && !sq.destroyed &&
  sq.garrison < 0 && sq.order.kind === 'hold';

export class IdleChat {
  /** Who each one turns to, and the first of his group (its clock), by squad id. */
  private readonly partner = new Map<number, Squad>();
  private readonly group = new Map<number, number>();
  private readonly free: Squad[] = [];
  private slot = -1;

  /** Once a frame, before the squads are drawn. */
  update(world: World): void {
    const slot = Math.floor(world.time / EVERY);
    if (slot === this.slot) return;
    this.slot = slot;
    const { free, partner, group } = this;
    partner.clear();
    group.clear();
    free.length = 0;
    for (const sq of world.squads) if (resting(sq)) free.push(sq);
    for (const joins of [false, true]) {
      for (const a of free) {
        if (partner.has(a.id)) continue;
        const b = this.beside(a, joins);
        if (b === undefined) continue;
        partner.set(a.id, b);
        if (!joins) partner.set(b.id, a);
        const first = group.get(b.id) ?? a.id;
        group.set(a.id, first);
        group.set(b.id, first);
      }
    }
  }

  /** Who `sq` talks to at sim time `now`, or undefined (alone, or done talking for now). */
  talksTo(sq: Squad, now: number): Squad | undefined {
    const first = this.group.get(sq.id);
    return first !== undefined && (now + hash01(first * 57 + 5) * ROUND) % ROUND < TALK ? this.partner.get(sq.id) : undefined;
  }

  /** The nearest one of the same side in reach who is (or is not) in a talk already. */
  private beside(a: Squad, taken: boolean): Squad | undefined {
    let best: Squad | undefined;
    let bestD = REACH * REACH;
    for (const b of this.free) {
      if (b === a || b.owner !== a.owner || this.partner.has(b.id) !== taken) continue;
      const d = (b.anchor.x - a.anchor.x) ** 2 + (b.anchor.z - a.anchor.z) ** 2;
      if (d >= bestD) continue;
      best = b;
      bestD = d;
    }
    return best;
  }
}
