// The people who bring in what the eastern nations' buildings earn (sim/nations/errands.ts): customers of an
// insula's shop and of the Gate Fair, porters with the goods of a workshop, the trapper on his trapline and the
// apothecary who goes out to a wounded squad. For the Persians: the carpet weaver at her loom, the gardener of the
// Paradise Garden and those who come to see the attractions. They come out of a door, walk on open ground and go in at a door.
// Render only: rounds are timed by the match clock, so whoever arrives does so as the +N rises there.

import { heightAt } from '../../sim/map/heightfield';
import { easternPorter } from '../../sim/nations/easternManufacture';
import { amount, home } from '../../sim/nations/easternRules';
import { errandsOf, errandTime, innOf, type Errand } from '../../sim/nations/errands';
import { getUnitType } from '../../data/units';
import { civilTypeId } from '../../sim/economy/skirmish';
import { treeStanding } from '../../sim/economy/trees';
import type { Building } from '../../sim/types';
import type { World } from '../../sim/World';
import type { Vec2 } from '../../core/math';
import type { BuildingModel } from './models';
import { legOf, stroll, strollTime, type StrollPoint } from './strolls';
import type { TownRole, Townspeople } from './townspeople';

/** What a building's drawn state tells about where it stands (BuildingRenderer). */
export interface Standing {
  b: Building;
  model: BuildingModel;
  owner: number;
  x: number;
  y: number;
  z: number;
  rot: number;
  cos: number;
  sin: number;
  d: number;
  kz: number;
}

/** A point on open ground: the way is planned again when it is built over. */
type Step = StrollPoint & { ground?: boolean };

const PACE = 1.35;
/** A leg is cut into pieces this long (m), so feet follow the ground. */
const PIECE = 2;
/** Farthest a customer comes from (m), and the most people on one round. */
const FAR = 60;
const MOST = 3;
/** Seconds of the longest round: a gate far round the wall is too far. */
const LONG = 240;
/** Seconds between two looks at whether the way is still open. */
const LOOK = 4;
/** Rounds planned in one frame at most: each one searches paths. */
const PLANS = 1;
const SERVED = 5;
const AT_TRAP = 6;
/** Seconds somebody sits or stands in the garden, looks at another sight, or waters a bed. */
const REST = 26;
const LOOKS = 9;
const POUR = 6;
/** Where the weaver kneels before the loom of a house (kit/services.ts), in the model. */
const LOOM = { x: -0.38, y: 0.06, z: 1.98 };
/** An inn's caravans pay when they come this near (sim/nations/easternTrade.ts). */
const INN = 28;
const CARAVAN = getUnitType(civilTypeId('persians', 'caravan')).walkSpeed;

interface Round {
  points: Step[];
  /** The point where the goods are handed over, and when in the round (s). */
  at: number;
  pays: number;
  people: number;
  /** Seconds between two of them: a long way shows only every second or third arrival. */
  gap: number;
  /** Ground that must stay free, when it is not the points themselves. */
  free?: Step[];
}

interface Plan {
  additions: readonly string[] | undefined;
  size: number;
  practice: string | undefined;
  model: BuildingModel;
  errands: Errand[];
  rounds: (Round | null)[];
  /** The other end of the ways: gone or lost, they are planned again. */
  ends: (Building | null)[];
  look: number;
  /** Per round without a way: when to try again, so that one does not use up the budget of the others. */
  retry: number[];
  /** A Chinese workshop: the progress shown. An apothecary: the match time of the last frame. */
  shown: number;
  /** The apothecary: the squad he goes to, his way there, how far he is on it and which way he walks. */
  /** A weaver: 1 on the way to the inn with a carpet, -1 on the way back, 0 at the loom. */
  patient: number;
  way: Step[];
  gone: number;
}

const weaves = (b: Building): boolean => b.type === 'house' && !!b.additions?.includes('pe_carpet');

type Slice = number[];
const slices = new WeakMap<BuildingModel, Slice>();

/** The model cut open along its middle line: segments z0, y0, z1, y1. */
function slice(model: BuildingModel): Slice {
  let out = slices.get(model);
  if (out) return out;
  slices.set(model, out = []);
  const x = 0.07;
  const p = model.geometry.getAttribute('position').array;
  const idx = model.geometry.index?.array;
  const n = idx?.length ?? p.length / 3;
  for (let k = 0; k < n; k += 3) {
    const at = out.length;
    for (let e = 0; e < 3; e++) {
      const a = 3 * (idx?.[k + e] ?? k + e);
      const b = 3 * (idx?.[k + (e + 1) % 3] ?? k + (e + 1) % 3);
      const ax = p[a]! - x, bx = p[b]! - x;
      if (ax < 0 === bx < 0) continue;
      const t = ax / (ax - bx);
      out.push(p[a + 2]! + t * (p[b + 2]! - p[a + 2]!), p[a + 1]! + t * (p[b + 1]! - p[a + 1]!));
    }
    if (out.length !== at + 4) out.length = at;
  }
  return out;
}

/**
 * The walk from the front edge of a model to its door or counter along the middle, as z and floor height by turns, up the
 * steps on the way. It ends `gap` m before what stands in the way.
 */
export function wayIn(model: BuildingModel, gap: number): number[] {
  const s = slice(model);
  const step = 0.25;
  const out: number[] = [];
  let floor = 0.02;
  let stop = -model.d / 2 + 1;
  for (let z = model.d / 2; z > stop + gap; z -= step) {
    let high = floor - 0.6;
    for (let i = 0; i < s.length; i += 4) {
      const z0 = s[i]!, y0 = s[i + 1]!, z1 = s[i + 2]!, y1 = s[i + 3]!;
      if (Math.min(z0, z1) <= z && Math.max(z0, z1) >= z && z0 !== z1) {
        const y = y0 + (y1 - y0) * (z - z0) / (z1 - z0);
        if (y > high && y < floor + 0.5) high = y;
      }
    }
    if (high > floor - 0.6) floor = high;
    out.push(z, floor);
    // The next thing at knee to head height that stands across the way.
    for (let i = 0; i < s.length; i += 4) {
      const z0 = s[i]!, y0 = s[i + 1]!, z1 = s[i + 2]!, y1 = s[i + 3]!;
      const front = Math.max(z0, z1);
      if (front > z || front <= stop) continue;
      if (Math.min(y0, y1) < floor + 1.5 && Math.max(y0, y1) > floor + 0.6) stop = front;
    }
  }
  return out;
}

export class Errands {
  /** Nobody walks farther than this from the building he works for (m). */
  static readonly reach = FAR;

  static wants(world: World, b: Building): boolean {
    const nation = world.players[b.owner]?.nation;
    if (nation === 'persians') return b.practice === 'garden' || !!b.additions?.some((a) => a === 'pe_carpet' || a === 'pe_garden' || a === 'pe_mint' || a === 'pe_stable');
    return nation === 'chinese' ? easternPorter(b) > 0 : nation === 'byzantines' || nation === 'kievan_rus' ? !!b.additions || b.practice === 'fur' || b.type === 'market' : false;
  }

  /** How far the nearest caravan is from an inn, for the weavers of its city: looked up twice a second. */
  private readonly callers = new WeakMap<Building, { at: number; d: number; near: boolean }>();
  private readonly plans = new WeakMap<Building, Plan>();
  private budget = 0;
  private now = 0;

  constructor(private readonly world: World, private readonly people: Townspeople,
              private readonly standing: (id: number) => Standing | undefined) {}

  begin(now: number): void {
    this.now = now;
    this.budget = PLANS;
  }

  /** Everybody on an errand for building `s`. */
  draw(s: Standing, color: number, eyeSq: number): void {
    const { world, now } = this;
    const { b } = s;
    let plan = this.plans.get(b);
    if (!plan || plan.additions !== b.additions || plan.size !== (b.additions?.length ?? 0) || plan.practice !== b.practice || plan.model !== s.model) {
      this.plans.set(b, plan = {
        additions: b.additions, size: b.additions?.length ?? 0, practice: b.practice, model: s.model, errands: errandsOf(world, b, []),
        rounds: [], ends: [], look: 0, retry: [], shown: 0, patient: plan?.patient ?? 0, way: plan?.way ?? [], gone: plan?.gone ?? 0,
      });
    }
    if (now >= plan.look || now < plan.look - LOOK) this.look(s, plan);
    const nation = world.players[s.owner]!.nation;
    for (let i = 0; i < plan.errands.length; i++) {
      const e = plan.errands[i]!;
      const r = plan.rounds[i];
      if (!r || e.rate(world, b) <= 0) continue;
      const loaded: TownRole = e.kind === 'trapper' ? 'pelts' : e.kind === 'gardener' ? 'can' : e.kind === 'guest' || e.kind === 'neighbour' ? 'walker' : e.res === 'food' ? 'basket' : 'sack';
      for (let k = 0; k < r.people; k++) {
        stroll(this.people, r.points, errandTime(b, now), r.pays + k * r.gap, PACE, nation, color, b.id * 29 + i * 7 + k, (leg) => (e.kind === 'porter') === (leg < r.at) ? loaded : 'walker', eyeSq);
      }
    }
    this.porter(s, plan, color, eyeSq);
    if (nation === 'persians') this.weaver(s, plan, color, eyeSq);
    else this.apothecary(s, plan, color, eyeSq);
  }

  /** Plan the rounds that are missing, and drop those whose way was built over. */
  private look(s: Standing, plan: Plan): void {
    let missing = false, failed = false;
    for (let i = 0; i < Math.max(plan.errands.length, 1); i++) {
      const e = plan.errands[i];
      const loom = !e && weaves(s.b);
      if (!e && !loom && !easternPorter(s.b)) continue;
      const r = plan.rounds[i];
      const end = plan.ends[i];
      if (r && (!end || this.standsFor(end, s.b)) && this.open(r.free ?? r.points, s.owner)) continue;
      plan.rounds[i] = null;
      if (this.now < (plan.retry[i] ?? 0)) {
        failed = true;
        continue;
      }
      if (this.budget <= 0) {
        missing = true;
        continue;
      }
      this.budget--;
      const to = e?.kind === 'trapper' || e?.kind === 'gardener' ? null : e?.kind === 'customer' || e?.kind === 'neighbour' ? this.neighbour(s) :
        this.standing((loom || e?.kind === 'guest' ? innOf(this.world, s.b) : home(this.world, s.b))?.id ?? -1) ?? null;
      plan.ends[i] = to?.b ?? null;
      plan.rounds[i] = !e ? to && this.carry(s, to) : e.kind === 'trapper' ? this.trapline(s, e.every) : e.kind === 'gardener' ? this.beds(s) :
        to && (e.kind === 'guest' || e.kind === 'neighbour' ? this.see(to, s, e) : e.kind === 'customer' ? this.visit(to, s, e.every) : this.haul(s, to, e.every));
      if (!plan.rounds[i]) {
        plan.retry[i] = this.now + 5 * LOOK;
        failed = true;
      }
    }
    if (!missing) plan.look = this.now + (failed ? 5 : 1) * LOOK;
  }

  private standsFor(end: Building, b: Building): boolean {
    return end.state === 'done' && end.owner === b.owner && this.world.getBuilding(end.id) === end;
  }

  /** The nearest house, or the hall, the customers of `s` live in. */
  private neighbour(s: Standing): Standing | null {
    let best: Standing | null = null;
    let bestD = FAR;
    for (const b of this.world.buildings) {
      if (b === s.b || b.owner !== s.owner || b.city !== s.b.city || b.state !== 'done' || (b.type !== 'house' && b.type !== 'town_hall')) continue;
      const d = Math.hypot(b.x - s.x, b.z - s.z);
      const o = d < bestD ? this.standing(b.id) : undefined;
      if (!o) continue;
      best = o;
      bestD = d;
    }
    return best;
  }

  /** From the front edge of a building in to its door, in the world. */
  private entrance(s: Standing, gap: number): Step[] {
    const way = wayIn(s.model, gap);
    const out: Step[] = [];
    for (let i = 0; i < way.length; i += 2) {
      // Only where the floor changes: a straight stretch needs its two ends.
      if (i > 0 && i + 2 < way.length && way[i + 1] === way[i - 1] && way[i + 1] === way[i + 3]) continue;
      const z = way[i]! * s.kz;
      out.push({ x: s.x + z * s.sin, y: s.y + way[i + 1]!, z: s.z + z * s.cos });
    }
    return out;
  }

  /** Points on open ground between two places, both left out; null when there is no way. */
  private walk(owner: number, from: Vec2, to: Vec2): Step[] | null {
    const { map } = this.world;
    const { nav } = map;
    const mover = nav.mover, heavy = nav.heavy, expanded = nav.lastExpanded;
    nav.mover = owner;
    nav.heavy = false;
    // The ground nearest the goal, not on the walker's side of it: a door on the far side of a building is reached round it.
    const path = nav.findPathLimited(from, nav.nearestWalkable(to, 4) ?? to, 4000);
    nav.mover = mover;
    nav.heavy = heavy;
    nav.lastExpanded = expanded;
    if (!path?.length || Math.hypot(path.at(-1)!.x - to.x, path.at(-1)!.z - to.z) > 4) return null;
    const out: Step[] = [];
    let p = from;
    for (const q of path) {
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      const n = Math.max(1, Math.ceil(d / PIECE));
      for (let i = 1; i <= n; i++) {
        const x = p.x + (q.x - p.x) * i / n, z = p.z + (q.z - p.z) * i / n;
        out.push({ x, y: heightAt(map, x, z), z });
      }
      p = q;
    }
    return out;
  }

  private open(points: readonly Step[], owner: number): boolean {
    const { nav } = this.world.map;
    const mover = nav.mover;
    nav.mover = owner;
    const free = points.every((p) => !p.ground || nav.isWalkable(p.x, p.z));
    nav.mover = mover;
    return free;
  }

  /** Out of one building's door and up to another's: the points, and where the second one's own ground begins. */
  private between(a: Standing, b: Standing, gap: number, inn = this.entrance(b, gap)): Step[] | null {
    const out = weaves(a.b) ? [this.spot(a, LOOM.x, LOOM.z, LOOM.y), this.spot(a, LOOM.x, LOOM.z + 1)] : this.entrance(a, 0).reverse();
    const way = this.walk(a.owner, out.at(-1)!, inn[0]!);
    if (!way) return null;
    out[0]!.inside = true;
    const { nav } = this.world.map;
    const mover = nav.mover;
    nav.mover = a.owner;
    for (const p of way) if (nav.isWalkable(p.x, p.z)) p.ground = true;
    nav.mover = mover;
    return [...out, ...way, ...inn];
  }

  /** Fit a round into whole arrivals: the rest of the time is spent indoors. */
  private fit(points: Step[], at: number, late: number, every: number): Round | null {
    const time = strollTime(points, PACE);
    if (time > LONG) return null;
    const gap = every * Math.ceil((time + 2) / every / MOST);
    const people = Math.ceil((time + 2) / gap);
    points[0]!.wait = people * gap - time;
    let pays = late;
    for (let i = 0; i < at; i++) pays += (points[i]!.wait ?? 0) + legOf(points[i]!, points[i + 1]!) / PACE;
    return { points, at, pays, people, gap };
  }

  /** There and back the same way; the last point of `way` is where the business is. */
  private back(way: Step[]): Step[] {
    return [...way, ...way.slice(1, -1).reverse().map((p) => ({ ...p }))];
  }

  private visit(from: Standing, shop: Standing, every: number): Round | null {
    const way = this.between(from, shop, 0.7);
    if (!way) return null;
    const last = way.at(-1)!;
    last.wait = SERVED;
    last.role = 'talk';
    last.face = shop.rot + Math.PI;
    return this.fit(this.back(way), way.length - 1, SERVED - 1, every);
  }

  /** A point of a building's model, or on the open ground before it. */
  private spot(s: Standing, x: number, z: number, y?: number): Step {
    const lz = z * s.kz;
    const wx = s.x + x * s.cos + lz * s.sin, wz = s.z - x * s.sin + lz * s.cos;
    return { x: wx, y: y === undefined ? heightAt(this.world.map, wx, wz) : s.y + y, z: wz };
  }

  /** Somebody who comes to see an attraction. In the garden a neighbour sits down on the rim of the water, and the
   * inn's guest stands and talks beside it. */
  private see(from: Standing, sight: Standing, e: Errand): Round | null {
    const garden = sight.b.type === 'temple', sits = e.kind === 'neighbour';
    const inn = garden ? [this.spot(sight, sits ? -0.5 : -1.5, sits ? 5.6 : 6)] : this.entrance(sight, 0.9);
    if (garden) inn.push(sits ? this.spot(sight, -0.5, 4.68) : this.spot(sight, -1.25, 5.45));
    const way = this.between(from, sight, 0, inn);
    if (!way) return null;
    const last = way.at(-1)!;
    last.wait = garden ? REST : LOOKS;
    last.role = sits ? 'sit' : 'talk';
    last.face = sight.rot + (sits ? 0 : garden ? 2.4 : Math.PI);
    return this.fit(this.back(way), way.length - 1, last.wait - 1, e.every);
  }

  /** The gardener's round: she fills the can at the end of the channel, waters the front and the side of one half of
   * the garden, then of the other. Where a house stands wall to wall she keeps to the front. */
  private beds(s: Standing): Round | null {
    for (const sides of [true, false]) {
      const points: Step[] = [], free: Step[] = [];
      const go = (x: number, z: number, role?: TownRole, face = 0) => {
        const p = this.spot(s, x, z);
        // Close to the edge, where no squad may stand: the ground a step out has to be free.
        free.push({ ...this.spot(s, x + (Math.abs(x) > 4.5 ? Math.sign(x) * 1.3 : 0), z + (z > 4.5 ? 1.3 : 0)), ground: true });
        if (role) Object.assign(p, { role, wait: POUR, face: s.rot + face });
        points.push(p);
      };
      for (const k of [1, -1]) {
        go(0.55, 4.85, 'fill', Math.PI);
        if (k < 0) go(0.42, 6.3), go(-2.2, 6.3);
        go(k * 2.5, 4.95, 'water', Math.PI);
        if (sides) go(k * 5, 4.95), go(k * 5, 2.6, 'water', -k * Math.PI / 2), go(k * 5, 4.95);
        if (k < 0) go(-2.2, 6.3), go(0.42, 6.3);
      }
      if (this.open(free, s.owner)) return { points, at: 0, pays: 0, people: 1, gap: 0, free };
    }
    return null;
  }

  private haul(from: Standing, to: Standing, every: number): Round | null {
    const way = this.between(from, to, 0);
    if (!way) return null;
    way.at(-1)!.wait = 3;
    way.at(-1)!.inside = true;
    return this.fit(this.back(way), way.length - 1, 0, every);
  }

  /** One way only: his next load is ready when the bar is full again. */
  private carry(from: Standing, to: Standing): Round | null {
    const points = this.between(from, to, 0);
    return points && { points, at: points.length - 1, pays: 0, people: 1, gap: 0 };
  }

  /** Out of the lodge, round some traps at the feet of trees, and home. */
  private trapline(s: Standing, every: number): Round | null {
    const { world } = this;
    const { trees, nav } = world.map;
    const door = this.entrance(s, 0).reverse();
    const start = door.at(-1)!;
    const spot = { x: 0, z: 0 };
    for (const reach of [22, 17, 13, 9]) {
      const traps: Step[] = [];
      const near: { x: number; z: number; d: number }[] = [];
      for (let i = 0; i < trees.length; i++) {
        const t = trees[i]!;
        const d = Math.hypot(t.x - start.x, t.z - start.z);
        if (d < reach && d > 4 && treeStanding(world, i)) near.push({ x: t.x, z: t.z, d });
      }
      near.sort((p, q) => q.d - p.d || p.x - q.x);
      for (const t of near) {
        // Beside the trunk, on the side of the lodge, and well apart from the last one.
        const x = t.x + (start.x - t.x) / t.d * 1.3, z = t.z + (start.z - t.z) / t.d * 1.3;
        if (!nav.nearestWalkableInto(x, z, 1.5, spot)) continue;
        const gap = Math.min(...traps.map((p) => Math.hypot(p.x - spot.x, p.z - spot.z)));
        if (gap < 5 || gap > 14 && traps.length) continue;
        traps.push({ x: spot.x, y: heightAt(world.map, spot.x, spot.z), z: spot.z, wait: AT_TRAP, role: 'kneel', face: Math.atan2(t.x - spot.x, t.z - spot.z) });
        if (traps.length === 3) break;
      }
      if (!traps.length) continue;
      door[0]!.inside = true;
      const points = door.map((p) => ({ ...p }));
      let ok = true;
      for (const t of [...traps, start]) {
        const way = this.walk(s.owner, points.at(-1)!, t);
        if (!way) { ok = false; break; }
        way.pop();
        for (const p of way) p.ground = nav.isWalkable(p.x, p.z);
        points.push(...way, t === start ? { ...start } : t);
      }
      if (!ok) continue;
      const at = points.indexOf(traps[0]!);
      points.push(...door.slice(1, -1).reverse().map((p) => ({ ...p })));
      const time = strollTime(points, PACE);
      if (time > every - 2) continue;
      points[0]!.wait = every - time;
      return { points, at, pays: every, people: 1, gap: every };
    }
    return null;
  }

  /** The porter of a Chinese workshop reaches the hall as the batch is done. */
  private porter(s: Standing, plan: Plan, color: number, eyeSq: number): void {
    const cycle = easternPorter(s.b);
    const r = plan.rounds[0];
    if (!cycle || !r) return;
    const progress = amount(s.b, 'cnProgress');
    // Whole seconds in the sim: run on between them, and stand while the work stands.
    const frac = this.now - Math.floor(this.now);
    plan.shown = progress < plan.shown - 1.5 ? progress + frac : Math.max(plan.shown, Math.min(progress + frac, plan.shown + 0.1));
    let length = 0;
    for (let i = 1; i < r.points.length; i++) length += Math.hypot(r.points[i]!.x - r.points[i - 1]!.x, r.points[i]!.z - r.points[i - 1]!.z);
    const pace = Math.max(PACE, length / (cycle - 3));
    const gone = length - (cycle - plan.shown) * pace;
    if (gone <= 0 || pace > 2.4) return;
    this.along(r.points, gone, 1, s, color, 'sack', eyeSq, plan.shown >= progress + 0.99 ? 0 : 1);
  }

  /** Somebody `gone` metres along a way. */
  private along(points: readonly Step[], gone: number, dir: number, s: Standing, color: number, role: TownRole, eyeSq: number, moving: number): void {
    let left = gone;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!, b = points[i]!;
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      if (left > d && i < points.length - 1) {
        left -= d;
        continue;
      }
      const k = d > 0 ? Math.min(1, left / d) : 1;
      const face = Math.atan2(b.x - a.x, b.z - a.z) + (dir < 0 ? Math.PI : 0);
      this.people.add(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k, face,
        this.world.players[s.owner]!.nation, color, s.b.id * 31 + 5, role, dir * gone, moving, eyeSq);
      return;
    }
  }

  /** Metres a caravan that is coming to the inn still has to go before it pays, or -1: none is on its way in. */
  private caller(inn: Building): number {
    let c = this.callers.get(inn);
    if (!c) this.callers.set(inn, c = { at: -1, d: Infinity, near: false });
    if (this.now - c.at >= 0.5 || this.now < c.at) {
      let d = Infinity;
      for (const sq of this.world.squads) {
        if (sq.guest && !sq.destroyed && sq.owner === inn.owner) d = Math.min(d, Math.hypot(sq.anchor.x - inn.x, sq.anchor.z - inn.z));
      }
      c.near = d < c.d && d > INN;
      c.d = d;
      c.at = this.now;
    }
    return c.near ? c.d - INN : -1;
  }

  /** At the loom, until a caravan is on its way to the inn: then a finished carpet goes there, to arrive as it pays. */
  private weaver(s: Standing, plan: Plan, color: number, eyeSq: number): void {
    if (!weaves(s.b)) return;
    const { now } = this;
    const dt = Math.min(0.1, Math.max(0, now - plan.shown));
    plan.shown = now;
    const way = plan.rounds[0]?.points;
    const inn = plan.ends[0];
    if (!way || !inn) plan.patient = plan.gone = 0;
    else {
      let length = 0;
      for (let i = 1; i < way.length; i++) length += Math.hypot(way[i]!.x - way[i - 1]!.x, way[i]!.z - way[i - 1]!.z);
      if (!plan.patient) {
        const left = this.caller(inn);
        if (left >= 0 && left / CARAVAN <= length / PACE) plan.patient = 1;
      }
      plan.gone += plan.patient * PACE * dt;
      // A moment indoors to hand it over.
      if (plan.gone > length + 4 * PACE) plan.patient = -1;
      if (plan.gone < 0) plan.patient = plan.gone = 0;
      if (plan.patient) {
        if (plan.gone < length) this.along(way, plan.gone, plan.patient, s, color, plan.patient > 0 ? 'rug' : 'walker', eyeSq, 1);
        return;
      }
    }
    const p = this.spot(s, LOOM.x, LOOM.z, LOOM.y);
    this.people.add(p.x, p.y, p.z, s.rot + Math.PI, 'persians', color, s.b.id * 31 + 5, 'weave', 0, 0, eyeSq);
  }

  /** He walks out to the squad the shop tends, stays by it, and goes home when it is well. */
  private apothecary(s: Standing, plan: Plan, color: number, eyeSq: number): void {
    const { world, now } = this;
    const id = amount(s.b, 'byPatient');
    if (!id && plan.gone <= 0) return;
    const sq = id ? world.getSquad(id - 1) : undefined;
    const dt = Math.min(0.1, Math.max(0, now - plan.shown));
    plan.shown = now;
    if (sq && plan.gone <= 0 && plan.patient !== id && this.budget > 0) {
      this.budget--;
      const door = this.entrance(s, 0).reverse();
      const way = this.walk(s.owner, door.at(-1)!, sq.anchor);
      plan.way = way ? [...door, ...way] : [];
      plan.patient = id;
    }
    if (!plan.way.length) return;
    let length = -1.6;
    for (let i = 1; i < plan.way.length; i++) length += Math.hypot(plan.way[i]!.x - plan.way[i - 1]!.x, plan.way[i]!.z - plan.way[i - 1]!.z);
    const end = plan.way.at(-1)!;
    const there = sq !== undefined && plan.patient === id && Math.hypot(sq.anchor.x - end.x, sq.anchor.z - end.z) < 6;
    const before = plan.gone;
    plan.gone = Math.max(0, Math.min(length, plan.gone + (there ? 1 : -1) * 1.7 * dt));
    if (plan.gone <= 0) {
      plan.patient = 0;
      return;
    }
    const tending = there && plan.gone >= length;
    this.along(plan.way, plan.gone, there ? 1 : -1, s, color, tending ? 'seller' : 'walker', eyeSq, plan.gone !== before || !tending ? 1 : 0);
  }
}
