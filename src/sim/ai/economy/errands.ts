// Civil errands (docs/TECH.md sections 25.3 and 25.4): priests after the relics for a relic-minded
// personality (Egypt), with or without Relic victory, housed in its temples outside the capital; and a
// scout the military left idle sent to explore ruins it has seen (their rewards include wealth, which only
// trade, gold and ruins give), away from enemies it can see. Scouting the land is the military's (TECH
// 25.5): the economy never sends a scout anywhere else. Treaties with the Free Cities its caravans go to. Only relics and ruins on explored ground are
// known, and squads under a recent direct order (the military's) are left alone.

import { hostile } from '../../cities';
import { freeCityRoute } from '../../economy/trade';
import { carriedBy, squadTask } from '../../objectives';
import { TREATIES, treatyProblem } from '../../objectives/freeCities';
import type { Building, Squad } from '../../types';
import { enemyNear } from './builds';
import type { EconCtx } from './ctx';
import { ERRAND_GAP, RELIC_PRIESTS, SCOUT_IDLE, TREATY_SPARE, TREATY_SQUADS } from './tuning';
import { unitDef } from './view';

/** A ruin with visible enemy soldiers this close, or a seen hostile Town Hall, tower or fort this close, is not visited (m). */
const RUIN_SAFE = 50;
const RUIN_SHY = 95;
/** A relic or ruin a squad was sent for is not sent for again for this long (s): it may be out of reach. */
const TRY_AGAIN = 120;
/** Treaties in the order they pay: the guarantee adds half to every delivery's wealth, a level 15%. */
const TREATY_ORDER = ['protect', 'embassy', 'develop'] as const;

export class Errands {
  private nextAt = 0;
  /** Temples of the player outside a capital (finished), this look. */
  private readonly temples: Building[] = [];
  /** Relics and ruins (by id): when a priest or scout was last sent for them (they may be out of reach). */
  private readonly triedAt = new Map<number, number>();
  private readonly ruinAt = new Map<number, number>();

  run(ctx: EconCtx): void {
    if (ctx.time < this.nextAt) return;
    this.nextAt = ctx.time + ERRAND_GAP;
    if (ctx.personality.relics) this.relics(ctx);
    this.ruins(ctx);
    this.treaties(ctx);
  }

  /** One treaty from spare wealth, with a Free City a caravan of its own walks to (the rules let only Persia sign). */
  private treaties(ctx: EconCtx): void {
    const { world, player } = ctx;
    if (!ctx.canIssue || ctx.board.threat !== null || ctx.view.fighters < TREATY_SQUADS || !ctx.bank.fits(TREATY_SPARE)) return;
    for (const policy of TREATY_ORDER) {
      const { cost } = TREATIES[policy];
      if (!ctx.bank.fits(cost)) continue;
      for (const o of world.objectives) {
        const city = o.kind === 'cityState' ? world.getCity(o.city) : undefined;
        if (!city?.freeCity || (freeCityRoute(world, player, city.id)?.caravan ?? -1) < 0) continue;
        // Under another's guarantee an embassy earns too little.
        if (policy === 'embassy' && city.freeCity.protector >= 0) continue;
        if (treatyProblem(world, player, city, policy) !== '') continue;
        if (ctx.issue({ kind: 'freeCity', player, objective: o.id, policy })) ctx.bank.take(cost);
        return;
      }
    }
  }

  private relics(ctx: EconCtx): void {
    const world = ctx.world;
    const view = ctx.view;
    const temples = this.temples;
    temples.length = 0;
    let planned = false;
    const list = world.buildings;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.owner !== ctx.player || (b.type !== 'temple' && !b.additions?.includes('ha_medicine')) || b.state === 'razed') continue;
      const city = world.getCity(b.city);
      if (city === undefined || city.capital) continue;
      if (b.state === 'done') temples.push(b);
      else planned = true;
    }
    // Nowhere to house them yet: leave the relics where they are.
    if (temples.length === 0 && !planned) return;
    let free = 0;
    for (const r of world.relics) {
      if (r.carrier < 0 && r.temple < 0 && world.vision.explored(ctx.player, r.x, r.z)) free++;
    }
    for (let i = 0; i < view.priestSquads.length; i++) {
      if (!ctx.canIssue) return;
      const sq = view.priestSquads[i]!;
      if (!ctx.usable(sq) || sq.garrison >= 0) continue;
      const carried = carriedBy(world, sq.id);
      const task = squadTask(world, sq.id);
      if (carried !== undefined) {
        if (temples.length === 0 || task?.kind === 'house') continue;
        const t = nearest(temples, sq.anchor.x, sq.anchor.z);
        if (t !== null) ctx.issue({ kind: 'houseRelic', squadIds: [sq.id], building: t.id });
        continue;
      }
      if (task !== null || ctx.time - sq.manualAt < SCOUT_IDLE) continue;
      const relic = this.freeRelic(ctx, sq);
      if (relic >= 0 && ctx.issue({ kind: 'pickRelic', squadIds: [sq.id], relic })) this.triedAt.set(relic, ctx.time);
    }
    // More priests while known relics wait (one at a time).
    const type = unitDef(view.priestType);
    if (type === undefined || !ctx.canIssue) return;
    const want = Math.min(RELIC_PRIESTS, free);
    if (view.priests + view.queuedPriests >= want || !ctx.bank.fits(type.cost)) return;
    let at: Building | null = null;
    for (let i = 0; i < view.temples.length; i++) {
      const t = view.temples[i]!;
      if (t.queue.length === 0) at = t;
    }
    if (at === null) return;
    if (ctx.issue({ kind: 'train', player: ctx.player, building: at.id, typeId: type.id, count: 1 })) ctx.bank.take(type.cost);
  }

  /** The nearest known relic on the ground that none of the player's other priests is after, or -1. */
  private freeRelic(ctx: EconCtx, sq: Squad): number {
    const world = ctx.world;
    let best = -1;
    let bestD = Infinity;
    for (const r of world.relics) {
      if (r.carrier >= 0 || r.temple >= 0 || !world.vision.explored(ctx.player, r.x, r.z)) continue;
      if (ctx.time - (this.triedAt.get(r.id) ?? -Infinity) < TRY_AGAIN) continue;
      if (this.claimed(ctx, sq, 'pick', r.id)) continue;
      const d = (r.x - sq.anchor.x) ** 2 + (r.z - sq.anchor.z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = r.id;
      }
    }
    return best;
  }

  /** A scout of the player idle for a while goes to explore the nearest seen ruins that look safe. */
  private ruins(ctx: EconCtx): void {
    const world = ctx.world;
    const scouts = ctx.view.scoutSquads;
    for (let i = 0; i < scouts.length; i++) {
      if (!ctx.canIssue) return;
      const sq = scouts[i]!;
      if (!ctx.usable(sq) || sq.garrison >= 0 || sq.moving || sq.path.length > 0) continue;
      if (ctx.time - sq.manualAt < SCOUT_IDLE || squadTask(world, sq.id) !== null) continue;
      let best = -1;
      let bestD = Infinity;
      for (const o of world.objectives) {
        if (o.kind !== 'ruins' || o.used || !world.vision.explored(ctx.player, o.x, o.z)) continue;
        if (ctx.time - (this.ruinAt.get(o.id) ?? -Infinity) < TRY_AGAIN) continue;
        if (this.claimed(ctx, sq, 'explore', o.id)) continue;
        const d = (o.x - sq.anchor.x) ** 2 + (o.z - sq.anchor.z) ** 2;
        if (d >= bestD || !safe(ctx, o.x, o.z)) continue;
        bestD = d;
        best = o.id;
      }
      if (best >= 0 && ctx.issue({ kind: 'exploreRuin', squadIds: [sq.id], objective: best })) this.ruinAt.set(best, ctx.time);
      return;
    }
  }

  /** True when another squad of the player already has a task of `kind` on `target`. */
  private claimed(ctx: EconCtx, self: Squad, kind: 'pick' | 'explore', target: number): boolean {
    const list = kind === 'pick' ? ctx.view.priestSquads : ctx.view.scoutSquads;
    for (let i = 0; i < list.length; i++) {
      const sq = list[i]!;
      if (sq === self) continue;
      const t = squadTask(ctx.world, sq.id);
      if (t !== null && t.kind === kind && t.target === target) return true;
    }
    return false;
  }
}

/** True when no enemy the player can see is near (x, z): soldiers within RUIN_SAFE, a Town Hall, tower or fort within RUIN_SHY. */
function safe(ctx: EconCtx, x: number, z: number): boolean {
  if (enemyNear(ctx, x, z, RUIN_SAFE) > 0) return false;
  const world = ctx.world;
  const p = ctx.player;
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.owner === p || b.state === 'razed') continue;
    if (b.type !== 'town_hall' && b.type !== 'tower' && b.type !== 'border_fort' && b.type !== 'river_fort' && b.type !== 'siege_fort') continue;
    if ((b.x - x) ** 2 + (b.z - z) ** 2 > RUIN_SHY * RUIN_SHY) continue;
    if (hostile(world, p, b.owner) && world.vision.buildingSeen(p, b)) return false;
  }
  return true;
}

function nearest(list: readonly Building[], x: number, z: number): Building | null {
  let best: Building | null = null;
  let bestD = Infinity;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    const d = (b.x - x) ** 2 + (b.z - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = b;
    }
  }
  return best;
}
