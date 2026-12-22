// The AI's defenses (docs/TECH.md section 25.4): Fortify the cities the military names (board.fortify)
// and the capital by personality timing (England early), Tight first and Roomy later (or Castle-and-
// Town for England), a nation special when the land offers it, priced and sized by the sim's cheap
// Fortify estimate (TECH 31: the AI never plans a ring; the sim does when the order applies, at most
// one order per think); wall upgrades on new eras for the
// wall-eager; gate and tower traps by nation; and the town bell: rung when the player's citizens are
// hit near a city and no army of its own is near, released once the enemy is gone. Play-test round 3:
// from the Medieval age a city whose wall ring is finished digs a ditch round it, and floods it into a
// moat when the sim offers one, each when the bank can pay. Play-test round 5: the capital buys its
// guard animals (sim/guards) once a wall ring of it stands. Also round 5: from the Classical age a city
// whose ring is finished puts a bolt thrower on a tower or two (castle upgrades, sim/forts/upgrades).

import { eraOfAge } from '../../../data/ages';
import { TOWN_BELL } from '../../../data/alerts';
import { BUILDINGS } from '../../../data/buildings';
import { FORT_STYLES, LAYOUTS, NATION_SPECIALS, RING_MARGIN, WALL_LIMIT, type FortLayout } from '../../../data/forts';
import { TRAP_LIMIT, trapsFor, type TrapDef } from '../../../data/traps';
import type { Cost, Resource } from '../../../data/resources';
import { DITCH } from '../../../data/forts';
import { PIECE_UPGRADES } from '../../../data/castle';
import {
  fortifyEstimate,
  hasDitch,
  moatOffer,
  pieceUpgrades,
  planDitch,
  rearmOffer,
  trapProblem,
  upgradeCost,
  upgradeOffer,
  upgradeProblem,
} from '../../forts';
import { guardOffer } from '../../guards';
import { inDanger } from '../../cities/sides';
import type { Building } from '../../types';
import { costValue } from './budget';
import { enemyNear, ownNear } from './builds';
import type { EconCtx } from './ctx';
import {
  ARMY_NEAR,
  BELL_CALM,
  BELL_EPISODE,
  BELL_PAD,
  BELL_REACTION,
  ESTIMATE_AGAIN,
  ESTIMATE_FRESH,
  FORTIFY_MARGIN,
  FORTIFY_WAIT,
  PLAN_AGAIN,
  PLAN_ROUGH,
  TRAP_SHARE,
  WALL_TIME_BASE,
  WALL_TIME_SPAN,
  WALL_UPGRADE_EAGER,
} from './tuning';
import { TI, type CityView } from './view';

const LAYOUT_KEYS: readonly FortLayout[] = ['tight', 'roomy', 'teikaku', 'renkaku', 'cataract', 'castleTown', 'squareFort'];

/**
 * A Fortify estimate (sim/forts fortifyEstimate) for a city and layout: its price and wall length, or
 * that the land offers no ring there (or something else blocks it).
 */
interface Estimate {
  at: number;
  /**
   * Made in a think that also ordered a building: the city changes when that order applies, so the
   * ring is not ordered on this estimate (it is made again first).
   */
  early: boolean;
  era: number;
  /** City level when estimated (a new level raises the wall limit and grows the ring). */
  level: number;
  ok: boolean;
  /** The estimate said the wall limit is reached. */
  limit: boolean;
  /**
   * A nation special the whole stock could not pay when the military asked for walls: Tight is tried
   * instead for a while (PLAN_AGAIN), so an urgent ring is not held back by a dearer layout.
   */
  dear: boolean;
  cost: Cost;
  wall: number;
}

/** A city's town bell state. */
interface BellState {
  /** First and latest hit on its citizens in the current attack, or -1. */
  first: number;
  last: number;
  /** Since when no enemy is near while the bell rings, or -1. */
  calm: number;
}

/** Seconds between wall upgrade looks per city and between trap looks. */
const UPGRADE_LOOK = 20;
const TRAP_LOOK = 5;
/** Seconds between ditch and moat looks per city (planning a ditch takes a few ms). */
const DITCH_LOOK = 30;
/** Seconds between mounted engine looks, and the most towers per city the AI arms with one (round 5). */
const MOUNT_LOOK = 30;
const MOUNTS_PER_CITY = 2;
/** Seconds between looks at own Watch Forts for arrow slits and fire arrows (play-test round 10). */
const WATCH_LOOK = 30;
/** Seconds between looks at the capital's guard animals (play-test round 5). */
const GUARD_LOOK = 15;

export class Defense {
  private readonly estimates = new Map<number, Estimate>();
  /** One fresh estimate and one ring order per think. */
  private estimated = false;
  private ordered = false;
  /** City id: sim time its last ring was ordered. */
  private readonly orderedAt = new Map<number, number>();
  /** Scratch: an estimate's price with the margin. */
  private readonly withMargin: Cost = {};
  private readonly bells = new Map<number, BellState>();
  private readonly upgradeAt = new Map<number, number>();
  private readonly ditchAt = new Map<number, number>();
  private trapAt = 0;
  private mountAt = 0;
  private watchAt = 0;
  private guardAt = -Infinity;
  /** Scratch rough ring price. */
  private readonly rough: Cost = {};
  /** Estimate key of the ring whose price save() keeps back this think, or -1; and that price. */
  private savedKey = -1;
  private readonly saved: Cost = {};

  // ---- Town bell ----

  /** A citizen of the player was hit at (x, z) (from the event log). */
  noteHit(ctx: EconCtx, x: number, z: number): void {
    const view = ctx.view;
    const reach = TOWN_BELL.radius + 10;
    for (let i = 0; i < view.count; i++) {
      const c = view.cities[i]!.city;
      if ((c.x - x) ** 2 + (c.z - z) ** 2 > reach * reach) continue;
      const st = this.bellOf(c.id);
      if (st.last < 0 || ctx.time - st.last > BELL_EPISODE) st.first = ctx.time;
      st.last = ctx.time;
    }
  }

  /** Ring the bell where citizens are attacked and no army is near; release it when the enemy is gone. */
  bell(ctx: EconCtx): void {
    const view = ctx.view;
    const delay = ctx.difficulty.reaction * BELL_REACTION;
    for (let i = 0; i < view.count; i++) {
      const cv = view.cities[i]!;
      const hall = cv.hall;
      if (hall === null || hall.state !== 'done' || !ctx.canIssue) continue;
      const c = cv.city;
      const st = this.bellOf(c.id);
      // Count nearby reinforcements when deciding to shelter, but a squad camping
      // outside the bell's reach cannot keep a city closed after the raid ends.
      const enemy = enemyNear(ctx, hall.x, hall.z, TOWN_BELL.radius + (c.bell ? 0 : BELL_PAD));
      const own = ownNear(ctx, hall.x, hall.z, ARMY_NEAR);
      if (!c.bell) {
        if (st.last < 0 || ctx.time - st.last > 6 || ctx.time - st.first < delay) continue;
        if (own >= Math.max(1, enemy)) continue;
        if (ctx.issue({ kind: 'ringBell', player: ctx.player, city: c.id, on: true })) st.calm = -1;
        continue;
      }
      // Back to work once the enemy is gone or an army half as strong again stands between.
      if (own < enemy * 1.5 || ctx.time - st.last < BELL_CALM) {
        st.calm = -1;
        continue;
      }
      if (st.calm < 0) st.calm = ctx.time;
      if (ctx.time - st.calm < BELL_CALM) continue;
      if (ctx.issue({ kind: 'ringBell', player: ctx.player, city: c.id, on: false })) {
        st.calm = -1;
        st.first = -1;
        st.last = -1;
      }
    }
  }

  private bellOf(city: number): BellState {
    let st = this.bells.get(city);
    if (st === undefined) {
      st = { first: -1, last: -1, calm: -1 };
      this.bells.set(city, st);
    }
    return st;
  }

  // ---- Walls ----

  /**
   * Before the build order spends: keep back the price of a ring the military asks for (its last
   * estimate, with the margin), so the bank saves up for it; what is short is wished for (gatherers
   * bring it in). It makes no estimate itself.
   */
  save(ctx: EconCtx): void {
    this.savedKey = -1;
    if (ctx.barracksDue) return;
    const fortify = ctx.board.fortify;
    const era = Math.min(4, eraOfAge(ctx.ps.age));
    for (let i = 0; i < fortify.length; i++) {
      const cv = ctx.view.cityOf(fortify[i]!);
      if (cv === null || cv.city.ruined || cv.hall === null || cv.hall.state !== 'done' || ctx.stormed(cv)) continue;
      const layout = this.layoutFor(ctx, cv, era);
      if (layout === null) continue;
      const key = cv.city.id * 8 + LAYOUT_KEYS.indexOf(layout);
      const est = this.estimates.get(key);
      if (est === undefined || !est.ok || est.era !== era || est.level !== cv.city.level) continue;
      if (overLimit(cv, est, WALL_LIMIT[Math.max(1, Math.min(5, cv.city.level))] ?? 0)) continue;
      if (ctx.bank.holds >= ctx.holdsMax) return;
      const cost = this.margin(est.cost);
      const saved = this.saved;
      for (const k in saved) delete saved[k as Resource];
      for (const k in cost) saved[k as Resource] = cost[k as Resource];
      ctx.bank.hold(saved);
      if (!ctx.bank.has(saved)) ctx.bank.wishFor(saved);
      this.savedKey = key;
      return;
    }
  }

  /** Fortify the cities the military names, then the capital by personality timing; then wall upgrades. */
  walls(ctx: EconCtx): void {
    this.estimated = false;
    this.ordered = false;
    const view = ctx.view;
    const fortify = ctx.board.fortify;
    for (let i = 0; i < fortify.length; i++) {
      if (!ctx.canIssue) return;
      const cv = view.cityOf(fortify[i]!);
      if (cv !== null && this.tryFortify(ctx, cv, true)) return;
    }
    const eager = ctx.personality.wallEagerness;
    const from = WALL_TIME_BASE + (1 - eager) * WALL_TIME_SPAN;
    if (ctx.time >= from) {
      for (let i = 0; i < view.count; i++) {
        const cv = view.cities[i]!;
        // The capital by timing; England walls up its other cities a little later too.
        if (cv !== view.capital && !(eager >= 0.8 && ctx.time >= from + 300)) continue;
        if (ctx.canIssue && this.tryFortify(ctx, cv, false)) return;
      }
    }
    if (eager >= WALL_UPGRADE_EAGER) this.upgrade(ctx);
    this.earthworks(ctx);
    this.guards(ctx);
    this.mounts(ctx);
    this.watchArrows(ctx);
  }

  /**
   * Play-test round 10: an own finished Watch Fort gets arrow slits, then fire arrows, when the bank
   * can pay beside its savings: one order per look, one look every WATCH_LOOK seconds.
   */
  watchArrows(ctx: EconCtx): void {
    if (this.ordered || !ctx.canIssue || ctx.time < this.watchAt) return;
    this.watchAt = ctx.time + WATCH_LOOK;
    const world = ctx.world;
    const list = world.buildings;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.type !== 'watch_fort' || b.owner !== ctx.player || b.state !== 'done') continue;
      for (const id of ['arrowSlits', 'fireArrows'] as const) {
        if (upgradeProblem(world, ctx.player, b, id) !== null) continue;
        const cost = upgradeCost(world, b, id);
        if (!ctx.bank.fits(cost) || ctx.slip()) return;
        if (ctx.issue({ kind: 'upgradePiece', player: ctx.player, building: b.id, upgrade: id })) {
          ctx.bank.take(cost);
          ctx.spend.econ += costValue(cost);
        }
        return;
      }
    }
  }

  /**
   * Play-test round 5: from the Classical age, a city whose wall ring is finished puts a bolt thrower on
   * a tower (the one nearest the map centre first), up to MOUNTS_PER_CITY, when the bank can pay beside
   * its savings: one order per think, one look every MOUNT_LOOK seconds.
   */
  mounts(ctx: EconCtx): void {
    if (this.ordered || ctx.ps.age < PIECE_UPGRADES.ballista.minAge || ctx.time < this.mountAt) return;
    this.mountAt = ctx.time + MOUNT_LOOK;
    const view = ctx.view;
    for (let i = 0; i < view.count; i++) {
      if (!ctx.canIssue) return;
      const cv = view.cities[i]!;
      if (cv.pieces === 0 || cv.city.ruined) continue;
      let open = 0;
      for (const t of ['wall', 'gate', 'tower'] as const) open += cv.placed[TI[t]]! - cv.done[TI[t]]!;
      if (open > 0) continue;
      const tower = this.mountTower(ctx, cv.city.id);
      if (tower === null) continue;
      const cost = upgradeCost(ctx.world, tower, 'ballista');
      if (upgradeProblem(ctx.world, ctx.player, tower, 'ballista') !== null || !ctx.bank.fits(cost)) continue;
      if (ctx.slip()) return;
      if (ctx.issue({ kind: 'upgradePiece', player: ctx.player, building: tower.id, upgrade: 'ballista' })) {
        ctx.bank.take(cost);
        ctx.spend.econ += costValue(cost);
      }
      return;
    }
  }

  /** A city's finished unarmed tower nearest the map centre, or null once MOUNTS_PER_CITY towers have an engine. */
  private mountTower(ctx: EconCtx, city: number): Building | null {
    const world = ctx.world;
    const cx = world.map.width / 2;
    const cz = world.map.depth / 2;
    let armed = 0;
    let best: Building | null = null;
    let bestD = Infinity;
    const list = world.buildings;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.type !== 'tower' || b.owner !== ctx.player || b.city !== city || b.state !== 'done') continue;
      const u = pieceUpgrades(world, b);
      if (u !== undefined && (u.mount !== null || u.job === 'ballista' || u.job === 'stoneThrower')) {
        armed++;
        continue;
      }
      if (u !== undefined && u.job !== null) continue;
      const d = (b.x - cx) ** 2 + (b.z - cz) ** 2;
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    return armed >= MOUNTS_PER_CITY ? null : best;
  }

  /** Play-test round 5: buy the capital's guard animals (sim/guards) once its walls stand and the bank can pay. */
  private guards(ctx: EconCtx): void {
    const cv = ctx.view.capital;
    if (this.ordered || !ctx.canIssue || cv === null || ctx.time - this.guardAt < GUARD_LOOK) return;
    this.guardAt = ctx.time;
    const o = guardOffer(ctx.world, cv.city.id);
    if (o === null || o.problem !== null || !ctx.bank.fits(o.cost)) return;
    if (ctx.slip()) return;
    if (ctx.issue({ kind: 'buyGuards', player: ctx.player, city: cv.city.id })) {
      ctx.bank.take(o.cost);
      ctx.spend.econ += costValue(o.cost);
    }
  }

  /**
   * Play-test round 3: from the Medieval age, dig a ditch round a city whose wall ring is finished, then
   * flood it into a moat when the sim offers one; when the bank can pay, one order per think.
   */
  private earthworks(ctx: EconCtx): void {
    if (this.ordered || ctx.ps.age < DITCH.moatAge) return;
    const view = ctx.view;
    for (let i = 0; i < view.count; i++) {
      if (!ctx.canIssue) return;
      const cv = view.cities[i]!;
      const c = cv.city;
      if (cv.pieces === 0 || c.ruined || cv.hall === null || cv.hall.state !== 'done') continue;
      // The ring must stand first: no wall, gate or tower site left.
      let open = 0;
      for (const t of ['wall', 'gate', 'tower'] as const) open += cv.placed[TI[t]]! - cv.done[TI[t]]!;
      if (open > 0) continue;
      if (ctx.time - (this.ditchAt.get(c.id) ?? -Infinity) < DITCH_LOOK) continue;
      this.ditchAt.set(c.id, ctx.time);
      if (ctx.stormed(cv)) continue;
      // Planned afresh (never the UI's cached offer), so every run of a game decides alike.
      const dig = hasDitch(ctx.world, c.id) ? null : planDitch(ctx.world, c);
      if (dig !== null && dig.problem === null && ctx.bank.fits(dig.cost)) {
        if (ctx.slip()) return;
        if (ctx.issue({ kind: 'digDitch', player: ctx.player, city: c.id })) {
          ctx.bank.take(dig.cost);
          ctx.spend.econ += costValue(dig.cost);
        }
        return;
      }
      const moat = moatOffer(ctx.world, c.id);
      if (moat !== null && moat.problem === null && ctx.bank.fits(moat.cost)) {
        if (ctx.slip()) return;
        if (ctx.issue({ kind: 'floodMoat', player: ctx.player, city: c.id })) {
          ctx.bank.take(moat.cost);
          ctx.spend.econ += costValue(moat.cost);
        }
        return;
      }
    }
  }

  /**
   * Decide on a ring for one city from the sim's Fortify estimate (price and wall length, at most one
   * fresh estimate per think) and order it once it fits the wall limit and the bank: one ring order per
   * think, never in a think that ordered another building (the ring changes when that applies). The
   * sim plans the ring when the order applies; the AI never plans one itself. True when ordered.
   */
  private tryFortify(ctx: EconCtx, cv: CityView, urgent: boolean): boolean {
    const c = cv.city;
    const hall = cv.hall;
    if (this.ordered || ctx.barracksDue || c.ruined || hall === null || hall.state !== 'done' || ctx.stormed(cv)) return false;
    // A ring around a hamlet is wasted: wait for a few buildings unless the military asks.
    if (!urgent && c.level < 2) return false;
    // A ring ordered here lately applies first (or was refused).
    if (ctx.time - (this.orderedAt.get(c.id) ?? -Infinity) < FORTIFY_WAIT) return false;
    const era = Math.min(4, eraOfAge(ctx.ps.age));
    const layout = this.layoutFor(ctx, cv, era);
    if (layout === null) return false;
    const key = c.id * 8 + LAYOUT_KEYS.indexOf(layout);
    const limit = WALL_LIMIT[Math.max(1, Math.min(5, c.level))] ?? 0;
    let est = this.estimates.get(key);
    const same = est !== undefined && est.era === era && est.level === c.level;
    if (est === undefined || !same || ctx.time - est.at > ESTIMATE_AGAIN) {
      if (est !== undefined && same && est.ok) {
        // A ring over the wall limit waits for the city's next level; one that fitted is estimated
        // again only once its price is in the bank.
        if (overLimit(cv, est, limit)) return false;
        if (!affords(ctx, this.margin(est.cost), urgent, this.savedKey === key)) return false;
      }
      if (this.estimated) return false;
      if ((est === undefined || !est.ok) && !this.roughlyAffordable(ctx, cv, layout, era)) return false;
      est = this.estimate(ctx, cv, layout, key, era, urgent);
    }
    if (!est.ok || overLimit(cv, est, limit) || !affords(ctx, this.margin(est.cost), urgent, this.savedKey === key)) return false;
    if (ctx.changed) return false;
    // The ring's price follows the city: the order goes out on a fresh estimate of the city as it stands.
    if (est.early || ctx.time - est.at > ESTIMATE_FRESH) {
      if (this.estimated) return false;
      est = this.estimate(ctx, cv, layout, key, era, urgent);
      if (!est.ok || overLimit(cv, est, limit) || !affords(ctx, this.margin(est.cost), urgent, this.savedKey === key)) return false;
    }
    if (ctx.slip()) return false;
    if (!ctx.issue({ kind: 'fortify', player: ctx.player, city: c.id, layout })) return false;
    this.ordered = true;
    this.orderedAt.set(c.id, ctx.time);
    if (this.savedKey === key) {
      ctx.bank.release(this.saved);
      this.savedKey = -1;
    }
    ctx.bank.take(est.cost);
    ctx.spend.econ += costValue(est.cost);
    // The ring changes the city: estimate again before the next ring.
    this.estimates.delete(key);
    return true;
  }

  /** Ask the sim for a Fortify estimate (one per think) and remember its price and length. */
  private estimate(ctx: EconCtx, cv: CityView, layout: FortLayout, key: number, era: number, urgent: boolean): Estimate {
    this.estimated = true;
    const e = fortifyEstimate(ctx.world, cv.city.id, layout);
    const why = e === null ? 'blocked' : problemKind(e.problem);
    let est = this.estimates.get(key);
    if (est === undefined) {
      est = { at: 0, early: false, era: 0, level: 0, ok: false, limit: false, dear: false, cost: {}, wall: 0 };
      this.estimates.set(key, est);
    }
    est.at = ctx.time;
    est.early = ctx.changed;
    est.era = era;
    est.level = cv.city.level;
    est.ok = e !== null && why !== 'blocked';
    est.limit = why === 'limit';
    est.wall = e?.wallLength ?? 0;
    // A copy: the sim may hand out shared or cached objects.
    const cost = est.cost;
    for (const k in cost) delete cost[k as Resource];
    if (e !== null) for (const k in e.cost) cost[k as Resource] = e.cost[k as Resource];
    est.dear = urgent && est.ok && layout !== 'tight' && layout !== 'roomy' && !ctx.bank.has(this.margin(cost));
    return est;
  }

  /** `cost` x FORTIFY_MARGIN (scratch): the sim plans the ring again when the order applies. */
  private margin(cost: Cost): Cost {
    const out = this.withMargin;
    for (const k in out) delete out[k as Resource];
    for (const k in cost) {
      const v = cost[k as Resource];
      if (v !== undefined && v > 0) out[k as Resource] = v * FORTIFY_MARGIN;
    }
    return out;
  }

  /**
   * The ring to add to a city now, or null: a nation special first when the land offers it (not yet
   * refused there), else Tight; around a Tight ring, later and for the wall-eager or traders, Roomy
   * (England: Castle-and-Town first).
   */
  private layoutFor(ctx: EconCtx, cv: CityView, era: number): FortLayout | null {
    const c = cv.city;
    const nation = ctx.world.players[ctx.player]!.nation;
    if (nation === 'kievan_rus' || (nation === 'byzantines' && (!c.capital || c.fortLayout))) return null;
    if (c.fortLayout === null) {
      if (cv.pieces > 0) return null;
      const specials = NATION_SPECIALS[nation];
      for (let i = 0; i < specials.length; i++) {
        const l = specials[i]!;
        if (l === 'castleTown' || LAYOUTS[l].minEra > era || this.refused(ctx, c.id, l, era)) continue;
        return l;
      }
      return this.refused(ctx, c.id, 'tight', era) ? null : 'tight';
    }
    if (c.fortLayout !== 'tight' || era < 2 || c.level < 3) return null;
    const p = ctx.personality;
    if (p.style !== 'trader' && p.wallEagerness < 0.5) return null;
    if (nation === 'england' && !this.refused(ctx, c.id, 'castleTown', era)) return 'castleTown';
    return this.refused(ctx, c.id, 'roomy', era) ? null : 'roomy';
  }

  /** True when the last estimate of this layout in this era found no ring (specials: for the era; Tight and Roomy: for a while). */
  private refused(ctx: EconCtx, city: number, layout: FortLayout, era: number): boolean {
    const info = this.estimates.get(city * 8 + LAYOUT_KEYS.indexOf(layout));
    if (info === undefined || info.era !== era) return false;
    if (info.ok) return info.dear && ctx.time - info.at <= PLAN_AGAIN;
    if (layout !== 'tight' && layout !== 'roomy') return true;
    return ctx.time - info.at <= PLAN_AGAIN;
  }

  /**
   * True when the bank holds PLAN_ROUGH of a rough ring price in every resource the style's walls use
   * (the ring's length from the spread of the city's buildings), so hopeless estimates are not made. When
   * it falls short, the rough price is wished for (gatherers move to it).
   */
  private roughlyAffordable(ctx: EconCtx, cv: CityView, layout: FortLayout, era: number): boolean {
    // Fixed-price offers don't scale with the spread of the city.
    if (layout === 'squareFort' || (layout === 'renkaku' && cv.city.capital)) return true;
    const c = cv.city;
    let r = 12;
    const list = ctx.world.buildings;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.city !== c.id || b.state === 'razed' || BUILDINGS[b.type].kind !== 'normal') continue;
      const d = Math.hypot(b.x - c.x, b.z - c.z) + Math.max(b.w, b.d) * 0.5;
      if (d > r) r = d;
    }
    const margin = layout === 'roomy' ? RING_MARGIN.roomy : RING_MARGIN.tight;
    const meters = 2 * Math.PI * (r + margin) * 0.6;
    const nation = ctx.world.players[ctx.player]!.nation;
    const perMeter = FORT_STYLES[nation][era - 1]!.costPerMeter;
    const rough = this.rough;
    let ok = true;
    for (const k in rough) delete rough[k as Resource];
    for (const k in perMeter) {
      const v = perMeter[k as Resource];
      if (v === undefined || v <= 0) continue;
      rough[k as Resource] = v * meters;
      if (ctx.bank.res[k as Resource] < v * meters * PLAN_ROUGH) ok = false;
    }
    // Short of it: gatherers should bring in the wall's stone and timber (workers.ts reads the wish).
    if (!ok) ctx.bank.wishFor(rough);
    return ok;
  }

  /** Arm new towers, upgrade older walls or buy England's Medieval steps, one city per think. */
  private upgrade(ctx: EconCtx): void {
    const view = ctx.view;
    for (let i = 0; i < view.count; i++) {
      if (!ctx.canIssue) return;
      const cv = view.cities[i]!;
      const c = cv.city;
      if (cv.pieces === 0) continue;
      if (ctx.time - (this.upgradeAt.get(c.id) ?? -Infinity) < UPGRADE_LOOK) continue;
      this.upgradeAt.set(c.id, ctx.time);
      const offer = upgradeOffer(ctx.world, c.id);
      if (offer === null || offer.problem !== null || (!offer.armOnly && ctx.stormed(cv))) continue;
      // A raid can leave the whole workforce sheltered. Put crews on the towers that
      // can defend them now, even when that means dipping into expansion savings.
      const urgent = offer.armOnly && c.bell && cv.built('tower') > 0;
      if (urgent ? !ctx.bank.has(offer.cost) : !ctx.bank.fits(offer.cost)) continue;
      if (ctx.slip()) return;
      if (ctx.issue({ kind: 'upgradeWalls', player: ctx.player, city: c.id })) {
        ctx.bank.take(offer.cost);
        ctx.spend.econ += costValue(offer.cost);
      }
      return;
    }
  }

  // ---- Traps ----

  /** Gate and tower traps by nation on finished pieces, up to a share of each city's limit; re-arm spent ones. */
  traps(ctx: EconCtx): void {
    if (ctx.time < this.trapAt || !ctx.canIssue) return;
    this.trapAt = ctx.time + TRAP_LOOK;
    if (this.rearm(ctx)) return;
    const view = ctx.view;
    const nation = ctx.world.players[ctx.player]!.nation;
    let gate: TrapDef | null = null;
    let tower: TrapDef | null = null;
    let looked = false;
    for (let i = 0; i < view.count; i++) {
      const cv = view.cities[i]!;
      if (cv.pieces === 0) continue;
      if (!looked) {
        looked = true;
        const list = trapsFor(nation, ctx.ps.age);
        gate = bestTrap(list, 'gate');
        tower = bestTrap(list, 'tower');
        if (gate === null && tower === null) return;
      }
      const c = cv.city;
      const limit = Math.floor((TRAP_LIMIT[Math.max(1, Math.min(5, c.level))] ?? 0) * TRAP_SHARE);
      if (this.trapsIn(ctx, c.id) >= limit || ctx.stormed(cv)) continue;
      const host = this.freeHost(ctx, c.id, gate !== null ? 'gate' : null, tower !== null ? 'tower' : null);
      if (host === null) continue;
      const def = host.type === 'gate' ? gate! : tower!;
      if (!ctx.bank.fits(def.cost) || trapProblem(ctx.world, ctx.player, def.id, host.x, host.z, host.id) !== null) continue;
      if (ctx.slip()) return;
      if (ctx.issue({ kind: 'placeTrap', player: ctx.player, trap: def.id, x: host.x, z: host.z, host: host.id })) {
        ctx.bank.take(def.cost);
        ctx.spend.econ += costValue(def.cost);
      }
      return;
    }
  }

  /** Re-arm one spent trap when it can be paid. */
  private rearm(ctx: EconCtx): boolean {
    const traps = ctx.world.traps;
    for (let i = 0; i < traps.length; i++) {
      const t = traps[i]!;
      if (t.owner !== ctx.player || t.state !== 'spent' || inDanger(ctx.world, ctx.player, t.x, t.z)) continue;
      const offer = rearmOffer(ctx.world, ctx.player, t.id);
      if (offer === null || offer.problem !== null || !ctx.bank.fits(offer.cost)) continue;
      if (ctx.issue({ kind: 'rearmTrap', player: ctx.player, trap: t.id })) ctx.bank.take(offer.cost);
      return true;
    }
    return false;
  }

  /** Own traps on hosts of a city. */
  private trapsIn(ctx: EconCtx, city: number): number {
    let n = 0;
    const traps = ctx.world.traps;
    for (let i = 0; i < traps.length; i++) {
      const t = traps[i]!;
      if (t.owner !== ctx.player || t.host < 0) continue;
      if (ctx.world.getBuilding(t.host)?.city === city) n++;
    }
    return n;
  }

  /** A finished gate (first) or tower of the city with no trap, the tower nearest the map centre. */
  private freeHost(ctx: EconCtx, city: number, gate: 'gate' | null, tower: 'tower' | null): Building | null {
    const world = ctx.world;
    const cx = world.map.width / 2;
    const cz = world.map.depth / 2;
    let best: Building | null = null;
    let bestScore = Infinity;
    const list = world.buildings;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.owner !== ctx.player || b.city !== city || b.state !== 'done') continue;
      if (b.type !== gate && b.type !== tower) continue;
      if (hasTrap(ctx, b.id)) continue;
      const score = (b.type === 'gate' ? 0 : 1e9) + (b.x - cx) ** 2 + (b.z - cz) ** 2;
      if (score < bestScore) {
        bestScore = score;
        best = b;
      }
    }
    return best;
  }
}

/** True when the ring would pass the city's wall limit (the estimate said so, or its length does). */
function overLimit(cv: CityView, est: Estimate, limit: number): boolean {
  return est.limit || cv.wall + est.wall > limit + 1e-6;
}

/**
 * How an estimate's problem bears on the AI: none; money (its own price check decides); the wall
 * limit (wait for the next city level); anything else blocks the layout for now.
 */
function problemKind(problem: string | null): 'none' | 'money' | 'limit' | 'blocked' {
  if (problem === null) return 'none';
  if (problem.startsWith('Not enough')) return 'money';
  if (problem === 'Wall limit reached') return 'limit';
  return 'blocked';
}

/**
 * True when the bank pays `cost`: from the whole stock for a city the military names (holding the
 * price back as savings while it cannot, unless save() already does), else beside the savings.
 */
function affords(ctx: EconCtx, cost: Cost, urgent: boolean, saved: boolean): boolean {
  const bank = ctx.bank;
  if (!urgent) return bank.fits(cost);
  if (bank.has(cost)) return true;
  if (!saved && bank.holds < ctx.holdsMax) {
    bank.hold(cost);
    bank.wishFor(cost);
  }
  return false;
}

function hasTrap(ctx: EconCtx, host: number): boolean {
  const traps = ctx.world.traps;
  for (let i = 0; i < traps.length; i++) if (traps[i]!.host === host) return true;
  return false;
}

/** The nation's own trap of a trigger first, then the newest shared one. */
function bestTrap(list: readonly TrapDef[], trigger: 'gate' | 'tower'): TrapDef | null {
  let best: TrapDef | null = null;
  for (const t of list) {
    if (t.trigger !== trigger) continue;
    if (best === null || (t.nation !== null && best.nation === null) || (t.nation === best.nation && t.age > best.age)) best = t;
  }
  return best;
}
