// Civil scouts (docs/TECH.md section 25.5, GDD 10.5): the AI's scouts keep its map fresh. While no
// enemy city is known a scout rides for the unexplored ground farthest from home (where enemies start),
// then for the nearest unexplored ground, the land around its own cities first (TECH 31: rare sites and
// city sites count once explored, and its land grows toward them); once all is explored it watches the
// known enemy cities in turn from outside their reach. It keeps away from known Town Halls and towers,
// runs from enemy soldiers, and explores ruins it passes. Scouts cannot join armies, so they are driven
// by move orders; the Auto Scout army (detachments.ts) adds riders later.

import type { Squad } from '../../types';
import { dist, type Mil } from './ctx';
import { RUIN_REACH, SCOUT_FAR, SCOUT_FLEE, SCOUT_FLEE_R, SCOUT_GRID, SCOUT_KEEP, SCOUT_HOME_FIRST, SCOUT_HOME_R, SCOUT_NEAR, SCOUT_SHY } from './tuning';

/** Most scouts driven at once. */
const MAX_SCOUTS = 2;
/** A run from enemies is kept this long (s). */
const FLEE_KEEP = 6;
/** A scout with no way straight out runs up to three of these turns to a side (radians), and not to the map's edge (m). */
const FLEE_TURN = 0.7;
const EDGE = 12;
/** A move order shows on the squad after this long at most (s). */
const ORDER_LAG = 1.5;
/** After this many runs without a new spot seen, the scout rides past the soldiers and towers in its way for DASH s. */
const SCARES = 3;
const DASH = 30;
/** Scouts' spots stay this far apart (m). */
const SPREAD = 90;
/** A scout stays on a ruin this long at most (s). */
const RUIN_KEEP = 40;
/** Enemy soldiers this close to a ruin keep the scout away (m). */
const RUIN_SAFE = 50;
/** A watch post by an enemy city is kept this long (s), then the next city's. */
const POST_KEEP = 60;
/** A watch post stands this far beyond the reach kept from the city's hall and wall towers (m). */
const POST_OUT = 10;
/** Each visit to a city watches it from a side this much further round (radians). */
const POST_TURN = 1.1;

interface Spot {
  /** The scout squad it belongs to. */
  id: number;
  x: number;
  z: number;
  /** Sim time it was given. */
  at: number;
  fleeing: boolean;
  /** A watch post by a known enemy city (nothing left to explore). */
  post: boolean;
  /** Ruin objective id it explores, or -1. */
  ruin: number;
  /** Runs since it last saw a new spot, and until when it rides past whoever is in its way. */
  scares: number;
  braveTo: number;
}

export class Scouting {
  /** One spot per driven scout. */
  private readonly spots: Spot[] = [];
  /** Grid spots given up on (unreachable or stuck), by grid index. */
  private readonly skip = new Set<number>();
  private readonly ruinsTried = new Set<number>();
  private cols = 0;
  private rows = 0;
  /** Watch posts given so far (picks the next city and side). */
  private posts = 0;

  constructor(private readonly m: Mil) {}

  update(): void {
    const m = this.m;
    const scouts = m.forces.scouts;
    // Forget the spots of scouts that are gone.
    let w = 0;
    for (let k = 0; k < this.spots.length; k++) {
      const spot = this.spots[k]!;
      let alive = false;
      for (let i = 0; i < scouts.length && !alive; i++) if (scouts[i]!.id === spot.id) alive = true;
      if (alive) this.spots[w++] = spot;
    }
    this.spots.length = w;
    const n = Math.min(MAX_SCOUTS, scouts.length);
    for (let i = 0; i < n; i++) {
      const sq = scouts[i]!;
      if (sq.garrison >= 0 || sq.retreating) continue;
      this.drive(sq);
    }
  }

  private drive(sq: Squad): void {
    const m = this.m;
    const time = m.world.time;
    let spot = this.findSpot(sq.id);
    // Run from enemy soldiers close by, and out of the reach of known Town Halls and towers.
    const brave = spot !== undefined && time < spot.braveTo;
    const e = brave ? null : this.nearestEnemy(sq.anchor.x, sq.anchor.z, SCOUT_FLEE_R);
    const k = e === null && !brave ? this.nearestDanger(sq.anchor.x, sq.anchor.z, SCOUT_SHY - 10) : -1;
    if (e !== null || k >= 0) {
      if (spot !== undefined && spot.fleeing && time - spot.at < FLEE_KEEP) return;
      const fx = e !== null ? e.anchor.x : m.seen.danger[k]!;
      const fz = e !== null ? e.anchor.z : m.seen.danger[k + 1]!;
      // A Free City by the only bridge (or one hall on each side) kept it riding up and back all match, and the enemy was never found.
      if (spot !== undefined && ++spot.scares >= SCARES) {
        spot.scares = 0;
        spot.braveTo = time + DASH;
        return;
      }
      this.away(sq, Math.atan2(sq.anchor.x - fx, sq.anchor.z - fz));
      if (this.move(sq, pickX, pickZ, 0)) {
        spot = this.spotOf(sq);
        spot.x = pickX;
        spot.z = pickZ;
        spot.at = time;
        spot.fleeing = true;
        spot.post = false;
        spot.ruin = -1;
      }
      return;
    }
    // Exploring a ruin: stay until it is done.
    if (spot !== undefined && spot.ruin >= 0) {
      const o = m.world.getObjective(spot.ruin);
      if (o !== undefined && !o.used && time - spot.at < RUIN_KEEP) return;
      spot.ruin = -1;
    }
    if (this.ruin(sq)) return;
    // Keep riding to the spot while it is unexplored and safe, for a while at most; keep a watch post
    // a while.
    if (spot !== undefined && !spot.fleeing && this.nearestDanger(spot.x, spot.z, SCOUT_SHY) < 0) {
      if (spot.post && time - spot.at < POST_KEEP) return;
      const there = dist(sq.anchor.x, sq.anchor.z, spot.x, spot.z) < SCOUT_NEAR;
      const seen = m.world.vision.explored(m.me, spot.x, spot.z);
      // A ride that ended short of its spot found no way there: that spot is given up (it was picked again at every
      // think, and the scout stood still for good).
      const riding = sq.order.kind === 'move' || time - spot.at < ORDER_LAG;
      if (!spot.post && !there && !seen && time - spot.at < SCOUT_KEEP && riding) return;
      if (seen) spot.scares = 0;
      if (!spot.post && !seen) this.skip.add(this.gridIndex(spot.x, spot.z));
    }
    let post = false;
    if (!this.pick(sq)) {
      if (!this.watchPost(sq)) return;
      post = true;
    }
    if (this.move(sq, pickX, pickZ, 1)) {
      spot = this.spotOf(sq);
      spot.x = pickX;
      spot.z = pickZ;
      spot.at = time;
      spot.fleeing = false;
      spot.post = post;
      spot.ruin = -1;
    }
  }

  /** Where it runs to (into pickX / pickZ): straight away, or as near to it as the map's edge and the water allow. */
  private away(sq: Squad, angle: number): void {
    const map = this.m.world.map;
    for (let k = 0; k <= 6; k++) {
      const a = angle + (k % 2 === 0 ? 1 : -1) * Math.ceil(k / 2) * FLEE_TURN;
      pickX = sq.anchor.x + Math.sin(a) * SCOUT_FLEE;
      pickZ = sq.anchor.z + Math.cos(a) * SCOUT_FLEE;
      if (pickX > EDGE && pickZ > EDGE && pickX < map.width - EDGE && pickZ < map.depth - EDGE && map.nav.isWalkable(pickX, pickZ)) return;
    }
  }

  /**
   * Nothing left to explore: a post (into pickX / pickZ) that watches the next known enemy city from
   * outside the reach of its hall and towers, from another side each visit. False when none is known.
   */
  private watchPost(sq: Squad): boolean {
    const m = this.m;
    const cities = m.seen.cities;
    const n = cities.length;
    if (n === 0) return false;
    const nav = m.world.map.nav;
    const home = m.forces.capital;
    for (let k = 0; k < n; k++) {
      const turn = this.posts++;
      const c = cities[turn % n]!;
      if (!c.live || c.neutral) continue;
      const hx = home !== null ? home.x : sq.anchor.x;
      const hz = home !== null ? home.z : sq.anchor.z;
      const a = Math.atan2(hx - c.x, hz - c.z) + Math.floor(turn / n) * POST_TURN;
      const out = c.wallR + SCOUT_SHY + POST_OUT;
      nav.mover = m.me;
      const ok = nav.nearestWalkableInto(c.x + Math.sin(a) * out, c.z + Math.cos(a) * out, 30, postSpot);
      nav.mover = -1;
      if (!ok || this.nearestDanger(postSpot.x, postSpot.z, SCOUT_SHY) >= 0) continue;
      pickX = postSpot.x;
      pickZ = postSpot.z;
      return true;
    }
    return false;
  }

  /** Explore a known ruin near the scout; true when it was sent. */
  private ruin(sq: Squad): boolean {
    const m = this.m;
    const world = m.world;
    const list = world.objectives;
    for (let i = 0; i < list.length; i++) {
      const o = list[i]!;
      if (o.kind !== 'ruins' || o.used || this.ruinsTried.has(o.id)) continue;
      if (dist(o.x, o.z, sq.anchor.x, sq.anchor.z) > RUIN_REACH || !world.vision.explored(m.me, o.x, o.z)) continue;
      if (this.nearestEnemy(o.x, o.z, RUIN_SAFE) !== null || this.nearestDanger(o.x, o.z, SCOUT_SHY) >= 0) continue;
      if (!m.issue({ kind: 'exploreRuin', squadIds: [sq.id], objective: o.id }, 1)) return false;
      this.ruinsTried.add(o.id);
      const spot = this.spotOf(sq);
      spot.x = o.x;
      spot.z = o.z;
      spot.at = world.time;
      spot.fleeing = false;
      spot.post = false;
      spot.ruin = o.id;
      return true;
    }
    return false;
  }

  /**
   * The next spot into pickX / pickZ: unexplored, walkable, away from known enemy structures and other
   * scouts' spots. Far from home first while no enemy city is known, then the nearest (around its own
   * cities before the rest).
   */
  private pick(sq: Squad): boolean {
    const m = this.m;
    const world = m.world;
    const map = world.map;
    const nav = map.nav;
    const vision = world.vision;
    const home = m.forces.capital;
    const hx = home !== null ? home.x : sq.anchor.x;
    const hz = home !== null ? home.z : sq.anchor.z;
    const far = m.seen.anyEnemyCity() ? 0 : SCOUT_FAR;
    this.cols = Math.max(1, Math.floor(map.width / SCOUT_GRID));
    this.rows = Math.max(1, Math.floor(map.depth / SCOUT_GRID));
    // Other scouts' spots (they spread out).
    others.length = 0;
    for (let k = 0; k < this.spots.length; k++) {
      const s = this.spots[k]!;
      if (s.id !== sq.id && !s.fleeing) others.push(s.x, s.z);
    }
    let best = Infinity;
    let found = false;
    nav.mover = m.me;
    const cities = m.forces.cities;
    for (let gz = 0; gz < this.rows; gz++) {
      for (let gx = 0; gx < this.cols; gx++) {
        const x = (gx + 0.5) * SCOUT_GRID;
        const z = (gz + 0.5) * SCOUT_GRID;
        if (this.skip.has(gz * this.cols + gx) || vision.explored(m.me, x, z) || !nav.isWalkable(x, z)) continue;
        let bad = this.nearestDanger(x, z, SCOUT_SHY) >= 0;
        for (let k = 0; k < others.length && !bad; k += 2) if (dist(others[k]!, others[k + 1]!, x, z) < SPREAD) bad = true;
        if (bad) continue;
        let score = dist(sq.anchor.x, sq.anchor.z, x, z) - far * dist(hx, hz, x, z);
        // Once an enemy city is known, the land around its own cities comes first.
        if (far === 0) {
          let nearHome = false;
          for (let i = 0; i < cities.length && !nearHome; i++) if (dist(cities[i]!.x, cities[i]!.z, x, z) <= SCOUT_HOME_R) nearHome = true;
          if (!nearHome) score += SCOUT_HOME_FIRST;
        }
        if (score < best) {
          best = score;
          pickX = x;
          pickZ = z;
          found = true;
        }
      }
    }
    nav.mover = -1;
    return found;
  }

  /** Index (into perception.danger) of the nearest known enemy hall or tower within r, or -1. */
  private nearestDanger(x: number, z: number, r: number): number {
    const danger = this.m.seen.danger;
    let best = -1;
    let bestD = r;
    for (let k = 0; k < danger.length; k += 2) {
      const d = dist(danger[k]!, danger[k + 1]!, x, z);
      if (d <= bestD) {
        bestD = d;
        best = k;
      }
    }
    return best;
  }

  private gridIndex(x: number, z: number): number {
    return Math.floor(z / SCOUT_GRID) * this.cols + Math.floor(x / SCOUT_GRID);
  }

  /** Nearest visible enemy military squad within r, or null. */
  private nearestEnemy(x: number, z: number, r: number): Squad | null {
    const vis = this.m.seen.visible;
    let best: Squad | null = null;
    let bestD = r;
    for (let i = 0; i < vis.length; i++) {
      const e = vis[i]!;
      if (e.type.role !== 'military') continue;
      const d = dist(e.anchor.x, e.anchor.z, x, z);
      if (d <= bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  private move(sq: Squad, x: number, z: number, reserve: number): boolean {
    const map = this.m.world.map;
    const cx = Math.min(map.width - 2, Math.max(2, x));
    const cz = Math.min(map.depth - 2, Math.max(2, z));
    return this.m.issue({ kind: 'move', squadIds: [sq.id], target: { x: cx, z: cz }, facing: null, frontage: null }, reserve);
  }

  private findSpot(id: number): Spot | undefined {
    for (let k = 0; k < this.spots.length; k++) if (this.spots[k]!.id === id) return this.spots[k];
    return undefined;
  }

  private spotOf(sq: Squad): Spot {
    let s = this.findSpot(sq.id);
    if (s === undefined) {
      s = { id: sq.id, x: 0, z: 0, at: 0, fleeing: false, post: false, ruin: -1, scares: 0, braveTo: 0 };
      this.spots.push(s);
    }
    return s;
  }
}

let pickX = 0;
let pickZ = 0;
const others: number[] = [];
const postSpot = { x: 0, z: 0 };
