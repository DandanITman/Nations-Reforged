// Territory grid (docs/TECH.md sections 22.2 and 23.2, GDD 7.1 and 8.7): each 8 m cell belongs to a city
// whose radius covers the cell centre, or to nobody. Play-test round 13 (Rise of Nations borders): where
// several cities cover a cell, the one with the larger (radius minus distance) wins, ties to the city that
// held it before, so a Temple or a new age pushes a rival's border back; a city always keeps the cells
// within CITY_CORE of its centre. Finished border forts push their owner's ground
// STANDALONE.borderTerritory around them into ground no city holds (a fort never takes a city's ground,
// so it cannot steal enemy land; between forts the nearest wins); ruined cities hold no ground.

import { CITY_CORE, TERRITORY_RADIUS } from '../../data/buildings';
import { STANDALONE } from '../../data/forts';
import type { MapData } from '../map/types';
import type { Building, City } from '../types';

/** True when `b` pushes territory now: a finished border fort. */
export const pushesTerritory = (b: Building): boolean => b.type === 'border_fort' && b.state === 'done';

/** Territory grid: which player owns each 8 m cell (-1 nobody). Rebuilt when cities change. */
export class Territory {
  readonly cell = 8;
  readonly cols: number;
  readonly rows: number;
  /** Owner player id per cell, or -1. Row-major: index = cz * cols + cx. */
  readonly owner: Int8Array;
  /** City id that owns each cell, or -1. Same indexing as `owner`. */
  readonly city: Int32Array;
  /** Bumped on every rebuild, so render and UI know to redraw borders. */
  version = 0;

  /** Squared distance to the winning fort per cell (rebuild scratch). */
  private readonly best: Float64Array;
  /** Strength of the winning city per cell: radius minus distance, CORE_BOOST more inside its core (rebuild scratch). */
  private readonly strength: Float64Array;
  /** City of each cell before this rebuild (ties go to it). */
  private readonly prevCity: Int32Array;
  /** Cells each player owns (index player id + 1, so -1 fits), set by rebuild. */
  private readonly cells = new Int32Array(130);
  /** 1 where a city holds the cell, 2 where a fort of a city does (rebuild scratch): forts never take a city cell. */
  private readonly held: Uint8Array;
  /** Owner and city of each cell after the forts of a city pushed (rebuild scratch, read where `held` is 2). */
  private readonly fortOwner: Int8Array;
  private readonly fortCity: Int32Array;
  /** Hash of the cities and border forts at the last rebuild (see sync); NaN before the first. */
  private signature = Number.NaN;

  constructor(map: MapData) {
    this.cols = Math.ceil(map.width / this.cell);
    this.rows = Math.ceil(map.depth / this.cell);
    this.owner = new Int8Array(this.cols * this.rows).fill(-1);
    this.city = new Int32Array(this.cols * this.rows).fill(-1);
    this.best = new Float64Array(this.cols * this.rows);
    this.strength = new Float64Array(this.cols * this.rows);
    this.prevCity = new Int32Array(this.cols * this.rows).fill(-1);
    this.held = new Uint8Array(this.cols * this.rows);
    this.fortOwner = new Int8Array(this.cols * this.rows);
    this.fortCity = new Int32Array(this.cols * this.rows);
  }

  /**
   * Recompute ownership from the cities and the finished border forts among `buildings` (any list
   * of buildings; others are skipped). A city covers the cells whose centre lies within its
   * `radius` (TERRITORY_RADIUS of its level when the radius is not set; nothing when ruined). Where
   * several cities cover a cell, the larger (radius minus distance) wins; on an exact tie the city
   * that held the cell before this rebuild keeps it, else the lower city id. A city always wins the
   * cells within CITY_CORE of its centre (the nearer centre between two cores). A border fort covers
   * STANDALONE.borderTerritory for its owner and its city (-1 for a fort outside every own city: its
   * ground is the player's but no city's), only in cells no city holds; between forts the nearest
   * centre wins, except that a player's fort outside every city never takes a cell from a fort of one
   * of its own cities: there it holds the cell for that city at its own distance.
   */
  rebuild(cities: readonly City[], buildings: readonly Building[] = []): void {
    const { owner, city, best, held, strength, prevCity } = this;
    prevCity.set(city);
    owner.fill(-1);
    city.fill(-1);
    best.fill(Infinity);
    strength.fill(-Infinity);
    held.fill(0);
    for (let k = 0; k < cities.length; k++) {
      const c = cities[k]!;
      this.coverCity(c.x, c.z, cityRadiusOf(c), c.owner, c.id);
    }
    for (let i = 0; i < owner.length; i++) if (owner[i] !== -1) held[i] = 1;
    // Forts of a city first, then forts outside every city.
    const { fortOwner, fortCity } = this;
    for (let pass = 0; pass < 2; pass++) {
      if (pass === 1) {
        for (let i = 0; i < owner.length; i++) {
          if (held[i] !== 0 || owner[i] === -1) continue;
          held[i] = 2;
          fortOwner[i] = owner[i]!;
          fortCity[i] = city[i]!;
        }
      }
      for (let k = 0; k < buildings.length; k++) {
        const b = buildings[k]!;
        if (pushesTerritory(b) && (b.city >= 0) === (pass === 0)) this.cover(b.x, b.z, STANDALONE.borderTerritory, b.owner, b.city);
      }
    }
    const cells = this.cells;
    cells.fill(0);
    for (let i = 0; i < owner.length; i++) {
      const o = owner[i]! + 1;
      if (o >= 0 && o < cells.length) cells[o]!++;
    }
    this.signature = signatureOf(cities, buildings);
    this.version++;
  }

  /** A city's claim on the cells within `r` of (x, z): radius minus distance against the other cities (see rebuild). */
  private coverCity(x: number, z: number, r: number, who: number, cityId: number): void {
    if (!(r > 0)) return;
    const { cell, cols, rows, owner, city, strength, prevCity } = this;
    const r2 = r * r;
    const core2 = CITY_CORE * CITY_CORE;
    const x0 = Math.max(0, Math.floor((x - r) / cell));
    const x1 = Math.min(cols - 1, Math.floor((x + r) / cell));
    const z0 = Math.max(0, Math.floor((z - r) / cell));
    const z1 = Math.min(rows - 1, Math.floor((z + r) / cell));
    for (let cz = z0; cz <= z1; cz++) {
      const dz = (cz + 0.5) * cell - z;
      for (let cx = x0; cx <= x1; cx++) {
        const dx = (cx + 0.5) * cell - x;
        const d2 = dx * dx + dz * dz;
        if (d2 > r2) continue;
        const i = cz * cols + cx;
        const d = Math.sqrt(d2);
        // Inside the core a city outranks any border push; between two cores the nearer centre wins.
        const s = d2 <= core2 ? CORE_BOOST - d : r - d;
        const b = strength[i]!;
        const was = prevCity[i]!;
        const holder = city[i]!;
        // A tie goes to the city that held the cell before, else to the lower id.
        if (s > b || (s === b && holder !== was && (cityId === was || cityId < holder))) {
          strength[i] = s;
          owner[i] = who;
          city[i] = cityId;
        }
      }
    }
  }

  /** A border fort's claim on the cells within `r` of (x, z) that no city holds and no nearer fort does (see rebuild). */
  private cover(x: number, z: number, r: number, who: number, cityId: number): void {
    if (!(r > 0)) return;
    const { cell, cols, rows, owner, city, best, held, fortOwner, fortCity } = this;
    const r2 = r * r;
    const x0 = Math.max(0, Math.floor((x - r) / cell));
    const x1 = Math.min(cols - 1, Math.floor((x + r) / cell));
    const z0 = Math.max(0, Math.floor((z - r) / cell));
    const z1 = Math.min(rows - 1, Math.floor((z + r) / cell));
    for (let cz = z0; cz <= z1; cz++) {
      const dz = (cz + 0.5) * cell - z;
      for (let cx = x0; cx <= x1; cx++) {
        const dx = (cx + 0.5) * cell - x;
        const d2 = dx * dx + dz * dz;
        if (d2 > r2) continue;
        const i = cz * cols + cx;
        if (held[i] === 1) continue;
        const b = best[i]!;
        if (held[i] === 2 && cityId < 0 && fortOwner[i] === who) {
          // Its own city's fort pushed here: the cell stays that city's, held at the nearer distance.
          if (d2 < b) {
            best[i] = d2;
            owner[i] = who;
            city[i] = fortCity[i]!;
          }
          continue;
        }
        if (d2 < b) {
          best[i] = d2;
          owner[i] = who;
          city[i] = cityId;
        }
      }
    }
  }

  /**
   * Rebuild only when a city was added, removed, moved, changed owner, radius or ruin, or a border
   * fort was finished, razed or changed owner since the last rebuild. Cheap enough to call every
   * tick. Returns true when it rebuilt.
   */
  sync(cities: readonly City[], buildings: readonly Building[] = []): boolean {
    if (signatureOf(cities, buildings) === this.signature) return false;
    this.rebuild(cities, buildings);
    return true;
  }

  /** Owner of the ground at (x, z), or -1. */
  ownerAt(x: number, z: number): number {
    const cx = Math.floor(x / this.cell);
    const cz = Math.floor(z / this.cell);
    if (cx < 0 || cz < 0 || cx >= this.cols || cz >= this.rows) return -1;
    return this.owner[cz * this.cols + cx]!;
  }

  /** Cells `player` owns (city and border fort land) at the last rebuild. */
  landOf(player: number): number {
    const i = player + 1;
    return i >= 0 && i < this.cells.length ? this.cells[i]! : 0;
  }

  /**
   * How far (x, z) lies past the edge of `player`'s land (m): 0 inside it, else the distance to the
   * nearest own cell's square; Infinity when no own cell lies within `max`.
   */
  gapTo(player: number, x: number, z: number, max: number): number {
    if (this.ownerAt(x, z) === player) return 0;
    const { cell, cols, rows, owner } = this;
    // Round 13 verify: ceil - 1, so a cell whose far edge lies exactly `max` away is searched too
    // (floor left it out, and a Town Hall exactly FOUND_REACH past the land was refused).
    const x0 = Math.max(0, Math.ceil((x - max) / cell) - 1);
    const x1 = Math.min(cols - 1, Math.floor((x + max) / cell));
    const z0 = Math.max(0, Math.ceil((z - max) / cell) - 1);
    const z1 = Math.min(rows - 1, Math.floor((z + max) / cell));
    let best = Infinity;
    for (let cz = z0; cz <= z1; cz++) {
      const lz = cz * cell;
      const dz = z < lz ? lz - z : z > lz + cell ? z - lz - cell : 0;
      for (let cx = x0; cx <= x1; cx++) {
        if (owner[cz * cols + cx] !== player) continue;
        const lx = cx * cell;
        const dx = x < lx ? lx - x : x > lx + cell ? x - lx - cell : 0;
        const d2 = dx * dx + dz * dz;
        if (d2 < best) best = d2;
      }
    }
    const d = Math.sqrt(best);
    return d <= max ? d : Infinity;
  }

  /** Id of the city whose territory covers (x, z), or -1. */
  cityAt(x: number, z: number): number {
    const cx = Math.floor(x / this.cell);
    const cz = Math.floor(z / this.cell);
    if (cx < 0 || cz < 0 || cx >= this.cols || cz >= this.rows) return -1;
    return this.city[cz * this.cols + cx]!;
  }
}

/** Strength of a cell inside a city's core: above any radius minus distance. */
const CORE_BOOST = 1e6;

/** A city's territory radius: its `radius`, or the level's base radius when unset; 0 when ruined. */
export function cityRadiusOf(c: City): number {
  if (c.ruined || c.migration) return 0;
  if (c.radius > 0) return c.radius;
  return TERRITORY_RADIUS[Math.max(1, Math.min(5, c.level))] ?? 0;
}

/** 32-bit hash of what decides territory (ids, owners, centres and radii; border forts). Allocation free. */
function signatureOf(cities: readonly City[], buildings: readonly Building[]): number {
  let h = 0x811c9dc5 ^ cities.length;
  for (let k = 0; k < cities.length; k++) {
    const c = cities[k]!;
    h = Math.imul(h ^ c.id, 0x01000193);
    h = Math.imul(h ^ (c.owner + 1), 0x01000193);
    h = Math.imul(h ^ Math.round(c.x * 16), 0x01000193);
    h = Math.imul(h ^ Math.round(c.z * 16), 0x01000193);
    h = Math.imul(h ^ Math.round(cityRadiusOf(c) * 16), 0x01000193);
  }
  for (let k = 0; k < buildings.length; k++) {
    const b = buildings[k]!;
    if (!pushesTerritory(b)) continue;
    h = Math.imul(h ^ b.id, 0x01000193);
    h = Math.imul(h ^ (b.owner + 1), 0x01000193);
    h = Math.imul(h ^ (b.city + 1), 0x01000193);
  }
  return h >>> 0;
}
