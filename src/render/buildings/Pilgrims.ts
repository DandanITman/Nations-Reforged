// The pilgrims of a Khmer Temple Mountain. Some come from the houses round it: they climb the temple stair, kneel,
// go in at the sanctuary door, come out again and walk home. Others go between the temple and its courtyards along the
// causeways (TemplePaths.ts). Each courtyard brings three more, as it brings more wealth (sim/nations/western.ts).
// Render only: rounds are planned once, out of and in at doors, and walked by the match clock (strolls.ts).

import type { Vec2 } from '../../core/math';
import { heightAt } from '../../sim/map/heightfield';
import { GRANARY, raided } from '../../sim/nations/western';
import type { Building } from '../../sim/types';
import type { World } from '../../sim/World';
import { yard } from './courtyard';
import { wayIn, type Standing } from './Errands';
import type { BuildingModel } from './models';
import { stroll, strollTime, type StrollLoad, type StrollPoint } from './strolls';
import { edge, TREAD, type TemplePaths } from './TemplePaths';
import type { Townspeople } from './townspeople';

/** A point of a way toward the sanctuary: people keep `lane` m to the right of it, both ways. */
interface Spot {
  x: number;
  y: number;
  z: number;
  lane: number;
  /** They kneel here on the way to the temple, this far aside (m). */
  kneel?: number;
  /** Open ground: planned again when it is built over. */
  ground?: boolean;
}

interface Round {
  way: Spot[];
  points: StrollPoint[];
  /** What every second one carries up. The offering stays in the temple. */
  load: StrollLoad;
  time: number;
  people: number;
}

/** The way up to the temple's paving from outside: `up` when it needs a causeway of `length` m. */
export interface Ramp {
  foot: Spot;
  top: Spot;
  up: boolean;
  length: number;
  rise: number;
}

interface Plan {
  /** Which courts lie between, as one number. */
  key: number;
  model: BuildingModel;
  rounds: (Round | null)[];
  look: number;
  calm: boolean;
  /** A temple: the sides with courts, the others in the order people would come up them, and the one they use. */
  taken: number;
  sides: number[];
  side: number;
  ramp?: Ramp;
  /** The way from the granary to the farm its rice comes from, and that farm. */
  rice?: Round | null;
  farm?: Building;
}

const PACE = 1.15;
const PAD = 0.08;
/** Paving this high over the ground is a step nobody minds (m). */
const STEP = 0.3;
/** The sanctuary's terrace, and its walls from the temple's middle: front, side, back (kit/civicServices.ts temple()). */
const TOP = 2.92;
const WALL = [1.03, 1.44, 1.5];
const HALF = [4.075, 4.195, 4.075];
const LANE = 0.36;
/** Ways from the houses with people on them: at least, and at most; how many on each; how far they live (m). */
const FEW = 2;
const PAIR = 2;
/** Carriers between the granary and a farm at most, and the farms they try. */
const CARRIERS = 5;
const FARMS = 3;
/** Those between each courtyard and the temple. */
const EACH = 3;
const MOST = 4;
const FAR = 70;
/** Seconds between two looks at a plan. */
const LOOK = 3;
/** Nobody more is added past this many townspeople on screen. */
const CROWD = 95;
const EMPTY: StrollLoad = () => 'walker';

/** World point `along` m out from the temple's middle on side `f` (quarter turns from its front), `aside` to the right. */
function out(t: Standing, f: number, along: number, aside: number, y: number, lane = LANE): Spot {
  // The sanctuary stands a little back from the middle, and its side doors with it.
  const a = t.rot + f * Math.PI / 2, s = Math.sin(a), c = Math.cos(a);
  return { x: t.x + s * along + c * aside, y: t.y + y, z: t.z + c * along - s * aside, lane };
}

/** From the foot of the temple stair on side `f` up to and in at the sanctuary door. */
function climb(t: Standing, f: number, kneel: number): Spot[] {
  const side = f % 2 ? 1 : f;
  const e = HALF[side]!, wall = WALL[side]!;
  const door = f === 1 ? 0.15 : f === 3 ? -0.15 : 0;
  return [
    out(t, f, e + 0.3, 0, PAD),
    out(t, f, e + 0.09, 0, 0.34),
    out(t, f, e - 1.23, 0, TOP + 0.02),
    { ...out(t, f, wall + 0.65, 0, TOP), kneel },
    out(t, f, wall + 0.3, door, TOP, 0.2),
    out(t, f, wall - 0.2, door, TOP, 0.12),
  ];
}

/** Which side of `host` faces `b`, in quarter turns from its front; -1 when it stands at an angle. */
function sideOf(host: Standing, b: Standing): number {
  const q = (Math.atan2(b.x - host.x, b.z - host.z) - host.rot) / (Math.PI / 2);
  const r = Math.round(q);
  return Math.abs(q - r) < 0.03 ? ((r % 4) + 4) % 4 : -1;
}

/** Out of a door of `s` to the front edge of its ground, `seed` picks one of two doors; `inside` false for a counter or an open yard. */
function doorway(s: Standing, seed: number): Spot[] {
  const at = (x: number, z: number, y: number, lane = 0.12): Spot =>
    ({ x: s.x + s.sin * z + s.cos * x, y: s.y + y, z: s.z + s.cos * z - s.sin * x, lane });
  if (s.b.type === 'house') {
    // Khmer houses are two huts on posts, each with its own steps.
    const x = seed % 2 ? 1.16 : -1.16;
    return [at(x, 0.4, 0.93, 0), at(x, 0.62, 0.9), at(x, 1.42, 0.26), at(x, 1.62, PAD), at(0, s.d / 2 - 0.1, PAD, LANE)];
  }
  const way = wayIn(s.model, 0);
  // Over the paving round what stands in the yard, where the grid finds a way.
  const last = way.length - 2;
  const yard = last > 0 ? across(s, 0, way[last]! + 0.6) : null;
  if (yard) return [at(0, way[last]! * s.kz, way[last + 1]!, 0), ...yard];
  const pts: Spot[] = [];
  for (let i = way.length - 2; i >= 0; i -= 2) {
    // Only where the floor changes: a straight stretch needs its two ends.
    if (i > 0 && i + 2 < way.length && way[i + 1] === way[i - 1] && way[i + 1] === way[i + 3]) continue;
    pts.push(at(0, way[i]! * s.kz, way[i + 1]!, i + 2 === way.length ? 0 : i === 0 ? LANE : 0.2));
  }
  return pts;
}

/** Cell of courtyard.ts yard() (m). */
const GRID = 0.4;
const yards = new WeakMap<BuildingModel, ReturnType<typeof yard>>();

/** Across the paving of court `s`, from the middle of side `f` (or from its middle line at `z`) round what stands there to its front; null when it is walled off. */
function across(s: Standing, f: number, z?: number): Spot[] | null {
  let g = yards.get(s.model);
  if (!g) yards.set(s.model, g = yard(s.model));
  const { y, cols, x0, z0 } = g;
  const step = GRID, rows = y.length / cols;
  const near = (x: number, z: number): number => {
    let best = -1, bestD = 1.3;
    for (let k = 0; k < y.length; k++) {
      const d = y[k]! > 0 ? Math.hypot(x0 + (k % cols) * step - x, z0 + Math.floor(k / cols) * step - z) : Infinity;
      if (d < bestD) { best = k; bestD = d; }
    }
    return best;
  };
  const { w, d } = s.model;
  const from = near(f === 1 ? w / 2 : f === 3 ? -w / 2 : 0, z ?? (f === 2 ? -d / 2 : 0)), to = near(0, d / 2);
  if (from < 0 || to < 0) return null;
  const prev = new Int32Array(y.length).fill(-1);
  prev[from] = from;
  const queue = [from];
  for (let i = 0; i < queue.length && prev[to] < 0; i++) {
    const k = queue[i]!, x = k % cols, z = Math.floor(k / cols);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const n = k + dx + dz * cols;
      if (x + dx < 0 || x + dx >= cols || z + dz < 0 || z + dz >= rows || prev[n]! >= 0 || y[n]! <= 0) continue;
      prev[n] = k;
      queue.push(n);
    }
  }
  if (prev[to]! < 0) return null;
  const cells = [to];
  while (cells[0] !== from) cells.unshift(prev[cells[0]!]!);
  const pts: Spot[] = [];
  for (let i = 0; i < cells.length; i++) {
    const k = cells[i]!;
    if (i > 0 && i + 1 < cells.length && cells[i + 1]! - k === k - cells[i - 1]!) continue;
    const lx = x0 + (k % cols) * step, lz = (z0 + Math.floor(k / cols) * step) * s.kz;
    pts.push({ x: s.x + s.sin * lz + s.cos * lx, y: s.y + y[k]!, z: s.z + s.cos * lz - s.sin * lx, lane: 0.18 });
  }
  return pts;
}

/** The causeway between court `s` and `host`, from the court's end. */
function passage(s: Standing, host: Standing): Spot[] {
  const a = Math.atan2(host.x - s.x, host.z - s.z), sin = Math.sin(a), cos = Math.cos(a);
  const from = edge(s.b, a), to = Math.hypot(host.x - s.x, host.z - s.z) - edge(host.b, a);
  return [
    { x: s.x + sin * (from + 0.05), y: s.y + TREAD, z: s.z + cos * (from + 0.05), lane: LANE },
    { x: s.x + sin * (to - 0.05), y: host.y + TREAD, z: s.z + cos * (to - 0.05), lane: LANE },
  ];
}

/** Up the way with an offering and home again, on the right-hand side both times; `first` and `last` are the waits at the ends. */
function round(way: Spot[], people: number, first: number, last: number, indoors: boolean): Round {
  const points: StrollPoint[] = [];
  const n = way.length;
  const put = (i: number, dir: 1 | -1): void => {
    const p = way[i]!, a = way[Math.max(0, i - 1)]!, b = way[Math.min(n - 1, i + 1)]!;
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    // To the right of the way they walk.
    const rx = -(b.z - a.z) / l * dir, rz = (b.x - a.x) / l * dir;
    const kneels = dir > 0 && p.kneel !== undefined;
    const lane = kneels ? p.kneel! : p.lane;
    const q: StrollPoint = { x: p.x + rx * lane, y: p.y, z: p.z + rz * lane };
    if (kneels) {
      q.wait = 6;
      q.role = 'pray';
      q.face = Math.atan2(b.x - a.x, b.z - a.z);
    }
    points.push(q);
  };
  for (let i = 0; i < n; i++) put(i, 1);
  points[0]!.wait = first;
  if (indoors) points[0]!.inside = true;
  else points[0]!.role = 'talk';
  points[n - 1]!.wait = last;
  points[n - 1]!.inside = true;
  for (let i = n - 2; i > 0; i--) put(i, -1);
  return { way, points, load: (leg) => leg < n - 1 ? 'basket' : 'walker', time: strollTime(points, PACE), people };
}

export class Pilgrims {
  private readonly plans = new WeakMap<Building, Plan>();
  private now = 0;
  private budget = 0;

  constructor(private readonly world: World, private readonly people: Townspeople,
              private readonly standing: (id: number) => Standing | undefined) {}

  /** The side of temple `t` court `s` stands on. */
  static side(t: Standing, s: Standing): number {
    return Math.max(0, sideOf(t, s));
  }

  begin(now: number): void {
    this.now = now;
    this.budget = 1;
  }

  private plan(s: Standing, key: number): Plan {
    let p = this.plans.get(s.b);
    if (!p || p.key !== key || p.model !== s.model) this.plans.set(s.b, p = { key, model: s.model, rounds: [], look: 0, calm: true, taken: -1, sides: [], side: 0 });
    return p;
  }

  private due(p: Plan): boolean {
    if (this.now < p.look && this.now >= p.look - LOOK) return false;
    p.look = this.now + LOOK;
    return true;
  }

  /** No pilgrims while the temple is raided: the wealth stops too. */
  calm(t: Standing): boolean {
    const p = this.plan(t, 0);
    if (this.due(p)) p.calm = !raided(this.world, t.b);
    return p.calm;
  }

  /** Those between court `s` and the temple, by the courts in between (`chain`, from the court to the temple). */
  court(s: Standing, chain: readonly Standing[], color: number, eyeSq: number): void {
    let key = 1;
    for (const c of chain) key = key * 8191 + c.b.id * 16 + (c.model.variant & 15);
    const p = this.plan(s, key);
    if (!p.rounds.length) p.rounds.push(this.link(s, chain));
    this.draw(p.rounds[0]!, s, color, eyeSq);
  }

  private link(s: Standing, chain: readonly Standing[]): Round | null {
    const open = s.b.type === 'market';
    // Its front faces its neighbour. A house that stands otherwise is visited at its edge.
    const first = chain[0]!;
    // They stop at the gate of an Elephant Yard to look: nobody walks among the elephants.
    const door = sideOf(s, first) === 0 && s.b.type !== 'stable' ? doorway(s, s.b.id) : [];
    const way: Spot[] = [...door];
    let from = s;
    for (const host of chain) {
      way.push(...passage(from, host));
      const f = sideOf(host, from);
      if (f < 0) break;
      if (host !== chain.at(-1)) {
        const yard = host.b.type === 'stable' ? null : across(host, f);
        // No way round the building there: they turn at its edge.
        if (!yard) break;
        way.push(...yard);
      } else way.push(...climb(host, f, LANE));
      from = host;
    }
    const up = from === chain.at(-1);
    const r = round(way, EACH, door.length && !open ? 3.5 : 4, 3, door.length > 0 && !open);
    if (!up) {
      const end = r.points[way.length - 1]!;
      delete end.inside;
      end.role = 'talk';
      end.wait = 4;
    }
    return r;
  }

  /** The causeway up to temple `t` from outside, on a side no court stands on (`taken`, bit by side), if its paving
   * stands high over the ground there. */
  approach(t: Standing, taken: number): Ramp | undefined {
    const p = this.plan(t, 0);
    if (p.taken !== taken) {
      p.taken = taken;
      p.rounds.length = 0;
      p.sides = this.sides(t, taken);
      p.side = 0;
      p.ramp = undefined;
    }
    return p.ramp;
  }

  /** Those who come to temple `t` from the houses round it. */
  visitors(t: Standing, paths: TemplePaths, color: number, eyeSq: number): void {
    const p = this.plan(t, 0);
    const add = t.b.additions;
    const want = Math.min(MOST, FEW + (add?.includes('kh_monastery') ? 1 : 0));
    for (let i = 0; i < want; i++) {
      const r = p.rounds[i];
      if (r === undefined || p.look - this.now > LOOK - 0.05 && (r === null || !this.open(r, t.owner))) {
        if (this.budget-- <= 0) break;
        const side = p.sides[p.side];
        if (side === undefined) return;
        p.rounds[i] = this.arrival(t, side, i, paths);
        if (i === 0) {
          // No way there: they try the next side.
          if (p.rounds[0] === null && p.side + 1 < p.sides.length) {
            p.side++;
            p.rounds.length = 0;
            return;
          }
          const ramp = this.ramp(t, side);
          p.ramp = p.rounds[0] && ramp.up ? ramp : undefined;
        }
      }
      this.draw(p.rounds[i] ?? null, t, color, eyeSq, i);
    }
  }

  /** With Rice granaries: people fetch rice from the nearest farm at work and carry it in at the granary's door, each
   * there as the food its bonus gave shows (western.ts rice()). */
  carriers(t: Standing, paths: TemplePaths, color: number, eyeSq: number): void {
    if (!t.b.additions?.includes('kh_grain')) return;
    const p = this.plan(t, 0);
    const { farm } = p;
    if (p.rice === undefined || p.look - this.now > LOOK - 0.05 && !(p.rice && farm && this.works(t, farm) && this.open(p.rice, t.owner))) {
      if (this.budget-- <= 0) return;
      p.rice = null;
      const farms = this.world.buildings.filter((b) => this.works(t, b)).sort((a, b) => Math.hypot(a.x - t.x, a.z - t.z) - Math.hypot(b.x - t.x, b.z - t.z) || a.id - b.id);
      for (let i = 0; i < farms.length && i < FARMS && !p.rice; i++) p.rice = this.harvest(t, p.farm = farms[i]!, paths);
    }
    const r = p.rice;
    for (let k = 0; r && k < r.people; k++) {
      stroll(this.people, r.points, this.now + t.b.id * 7, r.time * k / r.people, PACE, 'khmer', color, t.b.id * 43 + k, r.load, eyeSq);
    }
  }

  /** The granaries of `t` add to what farm `b` brings in now. */
  private works(t: Standing, b: Building): boolean {
    return b.type === 'farm' && b.state === 'done' && b.owner === t.owner && b.city === t.b.city && b.workers.length > 0 && Math.hypot(b.x - t.x, b.z - t.z) < FAR;
  }

  /** Out at the granary's door, down its steps, to the edge of the field, and back with a sack. */
  private harvest(t: Standing, farm: Building, paths: TemplePaths): Round | null {
    const { map } = this.world;
    const at = (z: number, y: number): StrollPoint => {
      const x = t.x + t.cos * GRANARY.x + t.sin * z, wz = t.z + t.cos * z - t.sin * GRANARY.x;
      return { x, y: Math.max(t.y + y, heightAt(map, x, wz)), z: wz };
    };
    const door = [at(GRANARY.z - 0.5, PAD), at(GRANARY.z - 0.05, PAD), at(GRANARY.z + 1.5, -1.12)];
    const a = Math.atan2(t.x - farm.x, t.z - farm.z), sin = Math.abs(Math.sin(a - farm.rot)), cos = Math.abs(Math.cos(a - farm.rot));
    const rim = Math.min(farm.w / 2 / Math.max(sin, 0.01), farm.d / 2 / Math.max(cos, 0.01)) + 0.5;
    const field = { x: farm.x + Math.sin(a) * rim, z: farm.z + Math.cos(a) * rim };
    const way = this.walk(t.owner, door[2]!, field, paths);
    if (!way) return null;
    const out: StrollPoint[] = [...door, ...way.map(({ x, y, z }) => ({ x, y, z }))];
    const n = out.length;
    Object.assign(out[n - 1]!, { wait: 5, role: 'kneel', face: a + Math.PI });
    const points = [...out, ...out.slice(1, -1).reverse().map((q) => ({ ...q }))];
    points[0]!.inside = true;
    // Whole arrivals: the rest of the time they are in the granary.
    const time = strollTime(points, PACE) + 2;
    const people = Math.min(CARRIERS, Math.ceil(time / GRANARY.every));
    const whole = people * GRANARY.every * Math.ceil(time / people / GRANARY.every);
    points[0]!.wait = whole - time + 2;
    return { way, points, load: (leg) => leg >= n - 1 ? 'sack' : 'walker', time: whole, people };
  }

  /** Up from the ground to the temple's paving on side `f`: a short causeway where the paving stands high. */
  private ramp(t: Standing, f: number): Ramp {
    const start = (f % 2 ? t.b.w : t.b.d) / 2 - 0.09;
    const top = out(t, f, start + 0.05, 0, TREAD);
    const { map } = this.world;
    let foot = out(t, f, start + 1, 0, 0);
    const rise = t.y + PAD - heightAt(map, foot.x, foot.z);
    const length = Math.min(4, Math.max(1.8, Math.abs(rise) * 1.7));
    const up = Math.abs(rise) > STEP;
    if (up) foot = out(t, f, start + length, 0, 0);
    foot.y = heightAt(map, foot.x, foot.z) + (up ? TREAD : 0);
    return { foot, top, up, length, rise: Math.abs(rise) };
  }

  /** The sides free of courts: the lowest step first, the front rather than another. */
  private sides(t: Standing, taken: number): number[] {
    const cost = (f: number): number => Math.max(STEP, this.ramp(t, f).rise) + (f ? 1.5 : 0);
    return [0, 1, 3, 2].filter((f) => !(taken & (1 << f))).sort((a, b) => cost(a) - cost(b));
  }

  private arrival(t: Standing, side: number, i: number, paths: TemplePaths): Round | null {
    const { world } = this;
    const homes: { s: Standing; d: number }[] = [];
    for (const b of world.buildings) {
      if (b.owner !== t.owner || b.state !== 'done' || b.annexOf !== undefined || (b.type !== 'house' && b.type !== 'town_hall')) continue;
      const d = Math.hypot(b.x - t.x, b.z - t.z) + (b.type === 'house' ? 0 : 20);
      const s = d < FAR ? this.standing(b.id) : undefined;
      if (s) homes.push({ s, d });
    }
    if (!homes.length) return null;
    homes.sort((a, b) => a.d - b.d || a.s.b.id - b.s.b.id);
    const home = homes[i % homes.length]!.s;
    const door = doorway(home, i);
    const up = climb(t, side, (i % 3 - 1) * 0.55);
    const ramp = this.ramp(t, side);
    if (!ramp.up) {
      const way = this.walk(t.owner, door.at(-1)!, ramp.foot, paths);
      return way && round([...door, ...way, ...up], PAIR, 5 + 3 * i, 4, true);
    }
    const end = (side % 2 ? t.b.w : t.b.d) / 2 + ramp.length;
    const way = this.walk(t.owner, door.at(-1)!, out(t, side, end + 0.9, 0, 0), paths);
    if (!way) return null;
    // Round the foot of the causeway, not through its rails.
    const a = t.rot + side * Math.PI / 2, sin = Math.sin(a), cos = Math.cos(a);
    const aside = (p: Spot): number => (p.x - t.x) * cos - (p.z - t.z) * sin;
    const free = way.filter((p) => Math.abs(aside(p)) > 2.3 || (p.x - t.x) * sin + (p.z - t.z) * cos > end + 0.5);
    let before = free.length - 1;
    while (before > 0 && Math.abs(aside(free[before]!)) < 2.3) before--;
    if (free.length < way.length && before >= 0) {
      const corner = out(t, side, end + 0.9, Math.sign(aside(free[before]!)) * 2.4, 0);
      corner.y = heightAt(world.map, corner.x, corner.z);
      free.splice(before + 1, 0, corner);
    }
    return round([...door, ...free, ramp.foot, ramp.top, ...up], PAIR, 5 + 3 * i, 4, true);
  }

  /** Points on open ground from one place to another, the first left out; null when there is no way or a causeway lies across it. */
  private walk(owner: number, from: Vec2, to: Vec2, paths: TemplePaths): Spot[] | null {
    const { map } = this.world;
    const { nav } = map;
    const { mover, heavy, lastExpanded } = nav;
    nav.mover = owner;
    nav.heavy = false;
    const path = nav.findPathLimited(from, to, 4000);
    const pts: Spot[] = [];
    let p = from;
    for (const q of path ?? []) {
      const n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / 2));
      for (let i = 1; i <= n; i++) {
        const x = p.x + (q.x - p.x) * i / n, z = p.z + (q.z - p.z) * i / n;
        pts.push({ x, y: heightAt(map, x, z), z, lane: LANE, ground: nav.isWalkable(x, z) });
      }
      p = q;
    }
    nav.mover = mover;
    nav.heavy = heavy;
    nav.lastExpanded = lastExpanded;
    return pts.length && Math.hypot(p.x - to.x, p.z - to.z) < 4 && !pts.some((q) => paths.covers(q.x, q.z)) ? pts : null;
  }

  private open(r: Round, owner: number): boolean {
    const { nav } = this.world.map;
    const { mover } = nav;
    nav.mover = owner;
    const free = r.way.every((p) => !p.ground || nav.isWalkable(p.x, p.z));
    nav.mover = mover;
    return free;
  }

  private draw(r: Round | null, s: Standing, color: number, eyeSq: number, i = 0): void {
    if (!r) return;
    for (let k = 0; k < r.people && this.people.visible < CROWD; k++) {
      stroll(this.people, r.points, this.now, r.time * k / r.people + s.b.id * 11 + i * 37, PACE, 'khmer', color, s.b.id * 37 + i * 5 + k,
        k % 2 ? EMPTY : r.load, eyeSq);
    }
  }
}
