// Find a soldier by id without allocating (effects and audio place sounds and sparks on soldiers).
// Plain TypeScript, no three.js.

import { lerpAngle } from '../../core/math';
import type { Soldier, Squad } from '../../sim/types';

/** The part of World the finder reads. */
export interface SquadSource {
  readonly squads: readonly Squad[];
  /**
   * The squad of soldier `id`, also once the squad was destroyed and left `squads` (World has it).
   * Without it the finder scans `squads`, so the dead of a destroyed squad are not found.
   */
  squadOfSoldier?(id: number): Squad | undefined;
}

/**
 * Soldier ids are handed out in order, one squad at a time, so each squad holds a rising id range.
 * A lookup asks the source for the squad (or checks each squad's range), then indexes straight in
 * (or scans that one squad).
 */
export class SoldierFinder {
  /** Result of the last successful `find`. */
  squad: Squad | null = null;
  soldier: Soldier | null = null;
  index = -1;
  /** Interpolated position and facing from the last `place`. */
  x = 0;
  z = 0;
  facing = 0;

  constructor(private readonly source: SquadSource) {}

  /** Look up soldier `id`. Returns false (and leaves the last result) when it is not in any squad. */
  find(id: number): boolean {
    if (id < 0) return false;
    const source = this.source;
    if (source.squadOfSoldier !== undefined) {
      const sq = source.squadOfSoldier(id);
      return sq !== undefined && this.take(sq, id);
    }
    const squads = source.squads;
    for (let s = 0; s < squads.length; s++) {
      const sq = squads[s]!;
      const list = sq.soldiers;
      const n = list.length;
      if (n === 0 || id < list[0]!.id || id > list[n - 1]!.id) continue;
      if (this.take(sq, id)) return true;
    }
    return false;
  }

  /** Find soldier `id` and set x, z and facing interpolated by `alpha`. */
  place(id: number, alpha: number): boolean {
    if (!this.find(id)) return false;
    const so = this.soldier!;
    this.x = so.prevPos.x + (so.pos.x - so.prevPos.x) * alpha;
    this.z = so.prevPos.z + (so.pos.z - so.prevPos.z) * alpha;
    this.facing = lerpAngle(so.prevFacing, so.facing, alpha);
    return true;
  }

  /** Set the result to soldier `id` of `sq` (index straight in, else scan). False when not there. */
  private take(sq: Squad, id: number): boolean {
    const list = sq.soldiers;
    const n = list.length;
    if (n === 0) return false;
    let i = id - list[0]!.id;
    if (i < 0 || i >= n || list[i]!.id !== id) {
      i = -1;
      for (let k = 0; k < n; k++) {
        if (list[k]!.id === id) {
          i = k;
          break;
        }
      }
      if (i < 0) return false;
    }
    this.squad = sq;
    this.soldier = list[i]!;
    this.index = i;
    return true;
  }
}
