// The computer Mongols on the move (docs/TECH.md section 25.4): a camp packs up when the grass of its
// pastures is eaten down, or when a much stronger army comes near and there is still time. Through the same
// orders a player gives: the rally flag, then Pack and move. Never as a seasonal camp: that one goes back
// by itself every five minutes, in the middle of an attack too. The first stop of a match is opening.ts's.

import { hostile } from '../../cities';
import { packProblem } from '../../nations/migration';
import { grassLeft } from '../../nations/pasture';
import type { City } from '../../types';
import { enemyNear, ownNear } from './builds';
import type { EconCtx } from './ctx';
import type { Builder } from './spots';
import { CAMP_FAR, CAMP_FLEE, CAMP_GAP, CAMP_MIN_FOE, CAMP_NEAR, CAMP_RETRY, CAMP_SEEN, CAMP_STEPS, CAMP_WORN, PACK_ROOM } from './tuning';
import type { CityView } from './view';

export class Camps {
  private nextAt = 0;
  /** The city on the road, or -1: its searches start again where it lands. */
  private moving = -1;
  /** Places still to try for the camp that wants to move, the best last. */
  private spots: { x: number; z: number }[] = [];
  private wants = -1;

  /** True while a camp is on the road: its buildings are on the wagons, so nothing is missing. */
  run(ctx: EconCtx, builder: Builder): boolean {
    if (ctx.view.nation !== 'mongols') return false;
    if (this.moving >= 0) {
      if (ctx.world.getCity(this.moving)?.migration) return true;
      builder.forgetCity(this.moving);
      this.moving = -1;
    }
    if (ctx.time < this.nextAt || !ctx.canIssue) return false;
    for (const cv of ctx.view.cities) if (this.tryMove(ctx, cv)) return true;
    return false;
  }

  private tryMove(ctx: EconCtx, cv: CityView): boolean {
    const { city, hall } = cv;
    if (hall === null || hall.state !== 'done' || city.migration || city.fortLayout) return false;
    const { world, player } = ctx;
    const foe = strongerFoe(ctx, hall.x, hall.z);
    if (foe === null && !(worn(ctx, city) && atRest(ctx, city))) return false;
    if (this.wants !== city.id || this.spots.length === 0) {
      this.wants = city.id;
      // Near the mines and woodcutters that stay behind, or away from the enemy.
      const left = world.buildings.filter((b) => b.city === city.id && (b.type === 'mine' || b.type === 'woodcutter'));
      const worth = (p: { x: number; z: number }): number =>
        foe !== null ? Math.hypot(p.x - foe.x, p.z - foe.z) : -left.reduce((n, b) => n + Math.hypot(b.x - p.x, b.z - p.z), 0);
      this.spots = Array.from({ length: 2 * CAMP_STEPS }, (_, k) => {
        const a = (k * 2 * Math.PI) / CAMP_STEPS;
        const r = foe !== null ? CAMP_FLEE : k < CAMP_STEPS ? CAMP_NEAR : CAMP_FAR;
        return { x: hall.x + Math.sin(a) * r, z: hall.z + Math.cos(a) * r };
      }).sort((a, b) => worth(a) - worth(b));
    }
    // One place a think: each needs a layout for the whole camp and a road for the wagons.
    const goal = this.spots.pop()!;
    if (packProblem(world, player, city, goal) !== '') {
      if (this.spots.length === 0) this.nextAt = ctx.time + CAMP_RETRY;
      return false;
    }
    ctx.issue({ kind: 'setRally', player, building: hall.id, x: goal.x, z: goal.z });
    ctx.issue({ kind: 'moveCamp', player, city: city.id, seasonal: false });
    this.moving = city.id;
    this.spots.length = 0;
    this.nextAt = ctx.time + CAMP_GAP;
    return true;
  }
}

/** The herds have eaten the pastures in use down (yield follows the grass, nations/pasture.ts). */
function worn(ctx: EconCtx, city: City): boolean {
  let n = 0;
  let grass = 0;
  for (const b of ctx.world.buildings) {
    if (b.city !== city.id || b.type !== 'farm' || b.workers.length === 0) continue;
    n++;
    grass += grassLeft(ctx.world, b);
  }
  return n >= 3 && grass < n * CAMP_WORN;
}

/** No attack is on its way, coming in or being trained here. */
function atRest(ctx: EconCtx, city: City): boolean {
  const { phase, threat } = ctx.board;
  return phase !== 'attack' && phase !== 'defend' && threat === null && !ctx.view.trainers.some((b) => b.city === city.id && b.queue.length > 0);
}

/** Where a much stronger enemy army in sight stands, while it is still far enough off to pack; else null. */
function strongerFoe(ctx: EconCtx, x: number, z: number): { x: number; z: number } | null {
  const foes = enemyNear(ctx, x, z, CAMP_SEEN);
  if (foes < CAMP_MIN_FOE || foes < 2 * ownNear(ctx, x, z, CAMP_SEEN) || enemyNear(ctx, x, z, PACK_ROOM) > 0) return null;
  let at: { x: number; z: number } | null = null;
  let near = Infinity;
  for (const sq of ctx.world.squads) {
    if (sq.destroyed || sq.garrison >= 0 || sq.type.role !== 'military') continue;
    const d = Math.hypot(sq.anchor.x - x, sq.anchor.z - z);
    if (d >= near || !hostile(ctx.world, ctx.player, sq.owner) || !ctx.world.vision.squadVisible(ctx.player, sq)) continue;
    near = d;
    at = sq.anchor;
  }
  return at;
}
