// Moving workers (docs/TECH.md section 25.4, GDD 6.2: "you can still place any worker by hand"): the
// governor only places idle citizens and never moves a working one, so a camp that filled first keeps
// its crew when its resource piles up. Now and then the AI moves a couple of gatherers from a resource
// it has plenty of (or that is capped) to one it is short of, where a finished building has room.
// Levels are free stock (beyond the savings and the prices of the top wants) over a comfortable amount.
// How often it looks is planning depth by difficulty (Easy never does).

import { BUILDINGS } from '../../../data/buildings';
import { RESOURCES, type Resource } from '../../../data/resources';
import { countJobs } from '../../economy';
import type { Building, Squad } from '../../types';
import type { EconCtx } from './ctx';

/**
 * Comfortable free stock (beyond savings) per resource: under it a resource is short, at SPARE times it
 * is plentiful. Timber is wanted by nearly everything; stone and metal far less early on.
 */
const COMFORT: Record<Resource, number> = { food: 150, timber: 200, stone: 80, metal: 80, wealth: 100, knowledge: 100, oil: 80 };
const SPARE = 1.5;
/** Most gatherers moved per look. */
const MOVE = 2;

export class Workers {
  private nextAt = 0;
  /** Per resource index: gatherers at work, and the finished building with the most room. */
  private readonly working = new Int32Array(RESOURCES.length);
  private readonly room = new Int32Array(RESOURCES.length);
  private readonly roomAt: (Building | null)[] = RESOURCES.map(() => null);

  run(ctx: EconCtx): void {
    const every = ctx.rebalanceEvery;
    if (every <= 0 || ctx.time < this.nextAt || !ctx.canIssue) return;
    this.nextAt = ctx.time + every;
    this.count(ctx);
    const ps = ctx.ps;
    const bank = ctx.bank;
    let need = -1;
    let needFree = Infinity;
    let spare = -1;
    let spareFree = -Infinity;
    for (let i = 0; i < RESOURCES.length; i++) {
      const r = RESOURCES[i]!;
      if (r === 'knowledge') continue;
      const level = (bank.res[r] - bank.keep[r] - bank.wish[r]) / COMFORT[r];
      if (this.roomAt[i] !== null && level < 1 && !ps.capped[r] && level < needFree) {
        need = i;
        needFree = level;
      }
      if (this.working[i]! > 0 && (level >= SPARE || ps.capped[r])) {
        const score = ps.capped[r] ? 1e9 + level : level;
        if (score > spareFree) {
          spare = i;
          spareFree = score;
        }
      }
    }
    if (need < 0 || spare < 0 || need === spare) return;
    const to = this.roomAt[need]!;
    const ids = this.pick(ctx, RESOURCES[spare]!, to, Math.min(MOVE, this.room[need]!));
    if (ids.length > 0) ctx.issue({ kind: 'work', player: ctx.player, squadIds: ids, building: to.id });
  }

  /** Gatherers and room per resource at the player's finished gather buildings. */
  private count(ctx: EconCtx): void {
    this.working.fill(0);
    this.room.fill(0);
    this.roomAt.fill(null);
    const list = ctx.world.buildings;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.owner !== ctx.player || b.state !== 'done' || b.resource === null || b.resource === 'knowledge') continue;
      const def = BUILDINGS[b.type];
      if (def.gathers === null) continue;
      const k = RESOURCES.indexOf(b.resource);
      const jobs = countJobs(ctx.world, b, 'gather');
      this.working[k]! += jobs;
      const open = def.workers - jobs;
      if (open > this.room[k]!) {
        this.room[k] = open;
        this.roomAt[k] = b;
      }
    }
  }

  /** Up to `n` citizens gathering `from`, nearest to `to` first. */
  private pick(ctx: EconCtx, from: Resource, to: Building, n: number): number[] {
    const out: number[] = [];
    const list = ctx.view.citizenSquads;
    const world = ctx.world;
    while (out.length < n) {
      let best: Squad | null = null;
      let bestD = Infinity;
      for (let i = 0; i < list.length; i++) {
        const sq = list[i]!;
        const job = sq.job;
        if (!ctx.usable(sq) || job === null || job.kind !== 'gather' || out.includes(sq.id)) continue;
        if (world.getBuilding(job.building)?.resource !== from) continue;
        const d = (sq.anchor.x - to.x) ** 2 + (sq.anchor.z - to.z) ** 2;
        if (d < bestD) {
          bestD = d;
          best = sq;
        }
      }
      if (best === null) break;
      out.push(best.id);
    }
    return out;
  }
}
