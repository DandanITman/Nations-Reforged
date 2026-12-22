// Rare resources for the AI (docs/TECH.md section 31, GDD 6.3): wealth gates ages, cities and caravans,
// and a merchant on a rare site is its steady source. Each think it reads every site it has explored:
// in its own land and free, held by one of its merchants, shared by others' merchants, or outside every
// territory (where its land should grow: border forts in reach.ts and new city sites in sites.ts reach
// for those). It trains merchants (at markets, or wherever its nation trains them) up to the free sites
// in its land, sends them with workRare and sends idle ones again. With no free site left, an idle
// merchant joins a site with room that pays it at least RARE_SHARE_MIN (own land first, then no one's,
// an ally's, enemy land last), and a few more merchants are trained for such sites (not on enemy land).
// It keeps one merchant of its own per site, so they never pile up on one. A site whose orders keep
// failing is left alone for a while. Only what its player has explored counts.

import { STANDALONE } from '../../../data/forts';
import { cityRadiusOf } from '../../cities';
import { MERCHANTS_PER_RARE, rareMerchantWealth } from '../../../data/rares';
import { allied, inDanger } from '../../cities/sides';
import { rareSiteInfo, trainProblem } from '../../economy';
import type { MapData, RareSite } from '../../map/types';
import type { Building, City, Squad } from '../../types';
import type { EconCtx } from './ctx';
import {
  EXTRA_QUEUE,
  RARE_FORT_AGE,
  RARE_FORT_BACK,
  RARE_FORT_INSET,
  RARE_PENDING,
  RARE_REST,
  RARE_RETRIES,
  RARE_RETRY_S,
  RARE_SENDS,
  RARE_SHARE_MIN,
  RARE_SHARE_TRAIN,
} from './tuning';
import { unitDef } from './view';

// What a site is to the player this think (Rares.state values).
/** Not explored: unknown to the player. */
export const SITE_UNKNOWN = 0;
/** In its own land, with nobody's merchants on it. */
export const SITE_FREE = 1;
/** In its own land (or an ally's or another's), one of its merchants works it or walks there. */
export const SITE_HELD = 2;
/** Outside every territory: its land could grow to it. */
export const SITE_OUTSIDE = 3;
/** In another player's land (or the neutral side's). */
export const SITE_FOREIGN = 4;
/** In its own land, but its orders there kept failing: left alone for a while. */
export const SITE_RESTING = 5;
/** In its own land, others' merchants on it and none of its own. */
export const SITE_SHARED = 6;

/** Land a shared site lies on, in the order the AI joins them (own, no one's, an ally's, enemy). */
const LAND_OWN = 0;
const LAND_NONE = 1;
const LAND_ALLY = 2;
const LAND_ENEMY = 3;

const NO_SITES: readonly RareSite[] = [];

/** A border fort's push must cover a site's whole territory cell: half a cell's diagonal and a margin (m). */
export const FORT_PUSH = STANDALONE.borderTerritory - 8;
/** The farthest a border fort is tried from a site (reach.ts tries RARE_FORT_BACK toward the city, m). */
const FORT_REACH = Math.min(FORT_PUSH, Math.max(...RARE_FORT_BACK));

/**
 * How far (x, z) lies beyond the reach of a border fort placed inside city `c`'s land (its centre
 * RARE_FORT_INSET inside the radius, at most FORT_REACH from the site): 0 or less when a fort can take
 * it (the search's farthest spot toward the city then lies inside the land).
 */
export function fortGap(c: City, x: number, z: number): number {
  return Math.hypot(c.x - x, c.z - z) - (cityRadiusOf(c) - RARE_FORT_INSET + FORT_REACH);
}

/** The map's rare sites (none on maps made before rare resources). */
export function raresOf(map: MapData): readonly RareSite[] {
  return (map.rares as readonly RareSite[] | undefined) ?? NO_SITES;
}

export class Rares {
  /** Per site (map.rares index): its SITE_ state this think. */
  state = new Uint8Array(0);
  /** Own free sites, sites held, explored sites outside every territory and those a border fort can reach (this think). */
  free = 0;
  held = 0;
  outside = 0;
  reachable = 0;
  /** Sites with room an idle merchant would join (not free, none of its own, paying RARE_SHARE_MIN), and of them those not on enemy land (this think). */
  joinable = 0;
  joinSafe = 0;
  /** Per site: one of its merchants holds it (any land), this think. */
  mine = new Uint8Array(0);
  /** Per site: the land class (LAND_ constants) and what one more merchant of its own would earn there, or 0 when it would not join (this think). */
  private land = new Uint8Array(0);
  private earn = new Float64Array(0);
  /** Own merchants with no job (not just sent), this think. */
  private readonly idle: Squad[] = [];
  /** Own merchants an enemy army stands by, this think: they go home. */
  private readonly inPeril: Squad[] = [];
  /** Per site: when a merchant was last sent there, how often lately, and until when it rests. */
  private sentAt = new Float64Array(0);
  private sends = new Uint8Array(0);
  private restUntil = new Float64Array(0);
  /** Merchants sent lately (squad id: sim time), until their job shows. */
  private readonly pending = new Map<number, number>();
  /** Own buildings (sites too) of types that train merchants, this think. */
  private trainersPlaced = 0;

  /**
   * Nothing of the player trains merchants yet, and free sites in its land (or ones a border fort can
   * take, from the age forts come in) want them: the build order adds a Market.
   */
  get wantTrainer(): boolean {
    return this.trainersPlaced === 0 && (this.free > 0 || this.reachable > 0);
  }

  /** The free site in its land nearest to (x, z), or -1. */
  nearestFree(map: MapData, x: number, z: number): number {
    const sites = raresOf(map);
    let best = -1;
    let bestD = Infinity;
    for (let k = 0; k < sites.length && k < this.state.length; k++) {
      if (this.state[k] !== SITE_FREE) continue;
      const d = (sites[k]!.x - x) ** 2 + (sites[k]!.z - z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    }
    return best;
  }

  /** Read the sites and the player's merchants (once per think, after the view). */
  read(ctx: EconCtx): void {
    const world = ctx.world;
    const p = ctx.player;
    const sites = raresOf(world.map);
    const n = sites.length;
    if (this.state.length !== n) {
      this.state = new Uint8Array(n);
      this.mine = new Uint8Array(n);
      this.land = new Uint8Array(n);
      this.earn = new Float64Array(n);
      this.sentAt = new Float64Array(n).fill(-Infinity);
      this.sends = new Uint8Array(n);
      this.restUntil = new Float64Array(n);
    }
    this.trainersPlaced = ctx.view.merchantTrainersPlaced;
    const state = this.state;
    const territory = world.territory;
    const vision = world.vision;
    for (let k = 0; k < n; k++) {
      const s = sites[k]!;
      if (!vision.explored(p, s.x, s.z)) {
        state[k] = SITE_UNKNOWN;
        continue;
      }
      // No merchant goes to a site an enemy army stands by.
      if (inDanger(world, p, s.x, s.z)) this.restUntil[k] = Math.max(this.restUntil[k]!, ctx.time + 10);
      const owner = territory.ownerAt(s.x, s.z);
      if (owner === p) state[k] = ctx.time < this.restUntil[k]! ? SITE_RESTING : SITE_FREE;
      else state[k] = owner === -1 ? SITE_OUTSIDE : SITE_FOREIGN;
      this.land[k] = owner === p ? LAND_OWN : owner === -1 ? LAND_NONE : allied(world, p, owner) ? LAND_ALLY : LAND_ENEMY;
    }
    this.mine.fill(0);
    // Sites its merchants work or walk to; merchants with no job are idle (unless just sent).
    this.idle.length = 0;
    this.inPeril.length = 0;
    const list = ctx.view.merchantSquads;
    for (let i = 0; i < list.length; i++) {
      const sq = list[i]!;
      const job = sq.job;
      if (ctx.usable(sq) && sq.garrison < 0 && inDanger(world, p, sq.anchor.x, sq.anchor.z)) {
        this.inPeril.push(sq);
        continue;
      }
      if (job !== null && job.kind === 'rare') {
        this.pending.delete(sq.id);
        if (job.site >= 0 && job.site < n) {
          this.mine[job.site] = 1;
          // A site outside every territory stays OUTSIDE: border forts still reach for it.
          if (state[job.site] !== SITE_OUTSIDE) state[job.site] = SITE_HELD;
        }
        continue;
      }
      if (job !== null || !ctx.usable(sq) || sq.garrison >= 0) continue;
      const sent = this.pending.get(sq.id);
      if (sent !== undefined && ctx.time - sent < RARE_PENDING) continue;
      this.pending.delete(sq.id);
      this.idle.push(sq);
    }
    // Forget sent merchants that are gone.
    if (this.pending.size > 0) {
      for (const id of this.pending.keys()) {
        const sq = world.getSquad(id);
        if (sq === undefined || sq.destroyed) this.pending.delete(id);
      }
    }
    this.free = 0;
    this.held = 0;
    this.outside = 0;
    this.reachable = 0;
    this.joinable = 0;
    this.joinSafe = 0;
    const forts = ctx.ps.age >= RARE_FORT_AGE;
    for (let k = 0; k < n; k++) {
      // Others' merchants on a site in its land: shared, not free (the truth of the sim; the site is explored).
      const info = state[k] === SITE_FREE ? rareSiteInfo(world, k) : null;
      if (info !== null && info.merchants > 0) state[k] = SITE_SHARED;
      const st = state[k]!;
      if (this.mine[k] === 1) this.held++;
      if (st === SITE_FREE) this.free++;
      else if (st === SITE_OUTSIDE) {
        this.outside++;
        if (forts && this.inReach(ctx, sites[k]!)) this.reachable++;
      }
      this.earn[k] = this.joinEarn(ctx, k);
      if (this.earn[k]! > 0) {
        this.joinable++;
        if (this.land[k] !== LAND_ENEMY) this.joinSafe++;
      }
    }
  }

  /**
   * What one more merchant of its own would earn on site `k` (wealth per minute) when it would join it: a
   * site with room it has explored, not free (free sites go first), none of its own merchants there, not
   * resting, paying at least RARE_SHARE_MIN. 0 otherwise.
   */
  private joinEarn(ctx: EconCtx, k: number): number {
    const st = this.state[k]!;
    if (st === SITE_UNKNOWN || st === SITE_FREE || st === SITE_RESTING || this.mine[k] === 1) return 0;
    if (ctx.time < this.restUntil[k]!) return 0;
    const info = rareSiteInfo(ctx.world, k);
    if (info === null || info.merchants >= MERCHANTS_PER_RARE) return 0;
    const earn = rareMerchantWealth(info.merchants + 1, this.land[k] === LAND_ENEMY);
    return earn >= RARE_SHARE_MIN ? earn : 0;
  }

  /** A border fort inside one of its cities' land (finished hall) can take the site. */
  private inReach(ctx: EconCtx, s: RareSite): boolean {
    const view = ctx.view;
    for (let i = 0; i < view.count; i++) {
      const cv = view.cities[i]!;
      if (cv.hall !== null && cv.hall.state === 'done' && fortGap(cv.city, s.x, s.z) <= 0) return true;
    }
    return false;
  }

  /** Send idle merchants to the nearest free sites (else to sites to share), then train one more merchant when a site needs one. */
  run(ctx: EconCtx): void {
    if (this.state.length === 0) return;
    ctx.sendHome(this.inPeril);
    const sent = this.send(ctx);
    this.train(ctx, sent);
  }

  /**
   * Send up to RARE_SENDS idle merchants, each to the nearest free site; with none left, to the site to
   * share in the best land class (own, no one's, an ally's, enemy), nearest first. Returns how many were sent.
   */
  private send(ctx: EconCtx): number {
    const sites = raresOf(ctx.world.map);
    const state = this.state;
    let sent = 0;
    for (let i = 0; i < this.idle.length && sent < RARE_SENDS && this.free + this.joinable > 0; i++) {
      if (!ctx.canIssue) break;
      const sq = this.idle[i]!;
      let best = -1;
      let bestD = Infinity;
      let bestLand = Infinity;
      for (let k = 0; k < sites.length; k++) {
        const free = state[k] === SITE_FREE;
        if (!free && (this.free > 0 || this.earn[k]! <= 0)) continue;
        const land = free ? LAND_OWN : this.land[k]!;
        if (land > bestLand) continue;
        const s = sites[k]!;
        const d = (s.x - sq.anchor.x) ** 2 + (s.z - sq.anchor.z) ** 2;
        if (land < bestLand || d < bestD) {
          bestD = d;
          bestLand = land;
          best = k;
        }
      }
      if (best < 0 || !ctx.issue({ kind: 'workRare', player: ctx.player, squadIds: [sq.id], site: best })) break;
      sent++;
      if (state[best] === SITE_FREE) this.free--;
      else {
        this.joinable--;
        if (this.land[best] !== LAND_ENEMY) this.joinSafe--;
        this.earn[best] = 0;
      }
      if (state[best] !== SITE_OUTSIDE) state[best] = SITE_HELD;
      this.mine[best] = 1;
      this.held++;
      this.pending.set(sq.id, ctx.time);
      this.noteSend(ctx, best);
    }
    return sent;
  }

  /** Count a send to site `k`; one sent to too often lately rests (an order there keeps failing). */
  private noteSend(ctx: EconCtx, k: number): void {
    if (ctx.time - this.sentAt[k]! > RARE_RETRY_S) this.sends[k] = 0;
    this.sentAt[k] = ctx.time;
    this.sends[k] = this.sends[k]! + 1;
    if (this.sends[k]! >= RARE_RETRIES) {
      this.restUntil[k] = ctx.time + RARE_REST;
      this.sends[k] = 0;
    }
  }

  /**
   * One merchant per think while the sites left outnumber the merchants that will take them: idle ones
   * not sent this think, ones whose order has not shown yet (sent this think or lately), queued ones. The
   * sites are the free ones in its land, and while it has fewer than RARE_SHARE_TRAIN merchants (queued
   * ones too) the sites to share not on enemy land, one merchant each, up to that count.
   */
  private train(ctx: EconCtx, sent: number): void {
    const view = ctx.view;
    const covered = this.idle.length + this.inPeril.length - sent + (this.pending.size - sent) + view.queuedMerchants;
    const have = view.merchantSquads.length + view.queuedMerchants;
    const share = Math.max(0, Math.min(this.joinSafe, RARE_SHARE_TRAIN - have));
    if (this.free + share <= covered) return;
    const ps = ctx.ps;
    if (ps.pop >= ps.popCap) return;
    const type = unitDef(view.merchantType);
    if (type === undefined) return;
    const at = this.trainer(ctx, type.id);
    if (at === null) return;
    // Cheap (food and timber) and the steady wealth: before the savings of lesser wants, and its price
    // is kept back from citizens and buildings until it can be paid.
    if (!ctx.bank.has(type.cost)) {
      ctx.bank.keepBack(type.cost, 1);
      ctx.merchantWaits = true;
      return;
    }
    if (!ctx.canIssue || ctx.slip()) return;
    if (ctx.issue({ kind: 'train', player: ctx.player, building: at.id, typeId: type.id, count: 1 })) ctx.bank.take(type.cost);
  }

  /** A finished own building that trains merchants now, with the shortest queue (at most EXTRA_QUEUE waiting). */
  private trainer(ctx: EconCtx, typeId: string): Building | null {
    const list = ctx.view.merchantTrainers;
    let best: Building | null = null;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.queue.length > EXTRA_QUEUE || (best !== null && b.queue.length >= best.queue.length)) continue;
      if (trainProblem(ctx.world, b, typeId) !== '') continue;
      best = b;
    }
    return best;
  }
}
