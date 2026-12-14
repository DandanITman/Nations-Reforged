// Play-test round 16 (citybuild): building a city in a tight place. A scenario that founds a level 5 city on
// tight sites (hand made on a test heightfield: a ledge between a cliff and a river, a small plateau, a forest
// glade, a corner by the map edge, a narrow pass; and real ones on the Mountain Passes, Nile Valley, Lakelands
// and Desert maps) and fills it the way a player would: farms on the slots, then the usual buildings, each at
// the nearest spot to the Town Hall that takes it (facing the hall or turned a quarter, as the ghost does). It
// records how many fit, why the ground inside the city is refused, how far a refused click lies from a spot
// that works, whether the ghost's snap finds one, whether a second city fits nearby, and that no building or
// patch of the city gets sealed off. The numbers go to docs/feedback16-notes.md (## citybuild).

import { describe, expect, it } from 'vitest';
import { BUILDINGS, CITY_MIN_SPACING, type BuildingTypeId } from '../../src/data/buildings';
import { checkPlacement, claimFarmSlot, cityBorderRadius, farmSiteAt, planFarmSlots, unlockedFarmSlots } from '../../src/sim/cities';
import * as cities from '../../src/sim/cities';
import { placeBuilding } from '../../src/sim/economy/construction';
import { foundCity } from '../../src/sim/economy/growth';
import { rebuildTerritory } from '../../src/sim/economy/players';
import { econOf } from '../../src/sim/economy/state';
import { generateMap } from '../../src/sim/map/generate';
import { TerrainKind, type MapData } from '../../src/sim/map/types';
import { buildNavGrid } from '../../src/sim/nav/buildNav';
import type { City } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

const P = 0;
/** The usual buildings of a full city after the Town Hall and the farms (22; farms add up to 8). */
const WANT: readonly BuildingTypeId[] = [
  'market',
  'library',
  'barracks',
  'temple',
  'house',
  'house',
  'forge',
  'barracks',
  'stable',
  'house',
  'house',
  'university',
  'siege_works',
  'house',
  'house',
  'barracks',
  'stable',
  'house',
  'house',
  'siege_works',
  'house',
  'house',
];
/** Refusal reasons by kind. */
const KIND: Record<string, string> = {
  'Ground is too steep': 'slope',
  'Cannot build on water': 'water',
  'Too close to water': 'water',
  'Trees in the way': 'tree',
  'Too close to the forest': 'tree',
  'Rocks in the way': 'deposit',
  'Too close to a deposit': 'deposit',
  'Too close to a rare resource': 'deposit',
  'Too close to another building': 'clearance',
  'Must be in your territory': 'territory',
  'Too far from your cities': 'territory',
  'In enemy territory': 'territory',
  'Outside the map': 'edge',
  'Too close to the map edge': 'edge',
  'Keep the farm fields clear': 'field',
  'Would block the way': 'lane',
  'Leaves no way in': 'lane',
  'Would shut in a building': 'lane',
};
const KINDS = ['slope', 'water', 'tree', 'deposit', 'clearance', 'lane', 'territory', 'edge', 'field', 'other'];
/** A refused click with a spot that works this close is one the ghost should snap (m). */
const NEAR = 6;
/** Grid step of the refusal survey (m). */
const STEP = 3;

// ---- Sites ----

/** A hand made 400 m test map: heights and kinds from `ground`, trees from `trees`, the nav grid built from them. */
function handMap(ground: (x: number, z: number) => { h: number; kind?: number }, trees: (x: number, z: number) => boolean = () => false): MapData {
  const map = flatMap(400);
  for (let iz = 0; iz < map.hd; iz++) {
    for (let ix = 0; ix < map.hw; ix++) {
      const g = ground(ix * map.heightRes, iz * map.heightRes);
      map.heights[iz * map.hw + ix] = g.h;
      map.kinds[iz * map.hw + ix] = g.kind ?? (g.h < map.waterLevel ? TerrainKind.Deep : TerrainKind.Grass);
    }
  }
  for (let z = 6; z < 394; z += 7) {
    for (let x = 6; x < 394; x += 7) {
      const jx = x + ((Math.imul(x * 31 + z, 2654435761) >>> 0) % 300) / 100;
      const jz = z + ((Math.imul(z * 17 + x, 2246822519) >>> 0) % 300) / 100;
      if (trees(jx, jz)) map.trees.push({ x: jx, z: jz, scale: 1, kind: 0, rot: 0 });
    }
  }
  buildNavGrid(map, { shallowMax: 0.6 });
  return map;
}

/** Small bumps (about 0.6 m) so no site is perfectly flat. */
const bumps = (x: number, z: number): number => 0.35 * Math.sin(x * 0.11) + 0.25 * Math.cos(z * 0.13 + x * 0.05);


interface Site {
  name: string;
  hand: boolean;
  map: () => MapData;
  /** Town Hall spot and facing; null: find the tightest spot on the map that takes a Town Hall. */
  x: number;
  z: number;
  rot: number;
}

const HAND: Site[] = [
  {
    // A ledge between a cliff (north) and a river (south) that bends up to the cliff at both ends.
    name: 'ledge',
    hand: true,
    x: 200,
    z: 203,
    rot: 0,
    map: () =>
      handMap((x, z) => {
        const bend = Math.max(0, Math.abs(x - 200) - 55) * 1.2;
        const river = 228 - bend;
        if (z < 182) return { h: 5 + (182 - z) * 3, kind: TerrainKind.Cliff };
        if (z > river) return { h: -2 };
        return { h: 3 + (river - z) * 0.08 + bumps(x, z) };
      }),
  },
  {
    // A small plateau (84 m across the top) in a lake, cliffs all round, one ramp down to the south.
    name: 'plateau',
    hand: true,
    x: 200,
    z: 200,
    rot: 0,
    map: () =>
      handMap((x, z) => {
        const r = Math.hypot(x - 200, z - 200);
        if (r <= 42) return { h: 23 + bumps(x, z) * 1.5 };
        if (z > 200 && Math.abs(x - 200) < 6 && r < 112) return { h: 23 - (r - 42) * 0.3 };
        if (r <= 47) return { h: 23 - (r - 42) * 5, kind: TerrainKind.Cliff };
        return { h: -3 };
      }),
  },
  {
    // A glade in a forest: trees every 7 m outside 26 m of the hall.
    name: 'glade',
    hand: true,
    x: 200,
    z: 200,
    rot: 0,
    map: () =>
      handMap(
        (x, z) => ({ h: 5 + bumps(x, z), kind: Math.hypot(x - 200, z - 200) > 26 ? TerrainKind.Forest : TerrainKind.Grass }),
        (x, z) => Math.hypot(x - 200, z - 200) > 26,
      ),
  },
  {
    // A corner by the map edge with a hillside (16 degrees) rising beyond 70 m.
    name: 'edge',
    hand: true,
    x: 30,
    z: 32,
    rot: Math.PI / 4,
    map: () => handMap((x, z) => ({ h: 5 + Math.max(0, Math.hypot(x, z) - 70) * 0.29 + bumps(x, z) })),
  },
  {
    // A pass: a 26 m valley floor running east to west, flanks at 20 degrees, then cliffs.
    name: 'pass',
    hand: true,
    x: 200,
    z: 200,
    rot: Math.PI / 2,
    map: () =>
      handMap((x, z) => {
        const off = Math.abs(z - 200) - 13;
        if (off <= 0) return { h: 5 + x * 0.02 + bumps(x, z) };
        if (off < 20) return { h: 5 + x * 0.02 + off * 0.36 + bumps(x, z) * 0.5 };
        return { h: 5 + x * 0.02 + 7.2 + (off - 20) * 3, kind: TerrainKind.Cliff };
      }),
  },
  {
    // Control: open flat ground (only the buildings make it tight).
    name: 'open',
    hand: true,
    x: 200,
    z: 200,
    rot: 0,
    map: () => handMap((x, z) => ({ h: 5 + bumps(x, z) })),
  },
];

const REAL_KINDS = ['mountainPasses', 'nileValley', 'lakelands', 'desert'] as const;
const realMap = (kind: (typeof REAL_KINDS)[number]) => (): MapData => generateMap(7, { width: 520, depth: 520, kind, players: 2 });
const REAL: Site[] = [];
for (const kind of REAL_KINDS) {
  REAL.push({ name: `${kind} start`, hand: false, map: realMap(kind), x: -1, z: 0, rot: 0 });
  REAL.push({ name: `${kind} tight`, hand: false, map: realMap(kind), x: -2, z: 0, rot: 0 });
}

// ---- Measuring ----

/** A fresh world on `map` whose player 0 is in the Industrial age (every building open). */
function worldOn(map: MapData): World {
  const world = new World(map, { players: PLAYERS, seed: 1 });
  world.player(P).age = 4;
  world.player(P).cityLimit = 9;
  return world;
}

/** Found a level 5 city of player 0 with its Town Hall at (x, z) facing rot. */
function foundAt(world: World, x: number, z: number, rot: number): City {
  const th = placeBuilding(world, P, 'town_hall', x, z, rot, -1, true);
  const city = foundCity(world, econOf(world), th, true);
  city.level = 5;
  city.radius = cityBorderRadius(world, city);
  rebuildTerritory(world);
  city.farmSlots = planFarmSlots(world, city);
  return city;
}

/** The tightest spot of a real map that still takes a Town Hall: most cells within 50 m not open ground. */
function tightSpot(map: MapData): { x: number; z: number; rot: number } {
  const world = worldOn(map);
  const nav = map.nav;
  let best = { x: map.starts[0]!.x, z: map.starts[0]!.z, rot: 0 };
  let bestScore = -1;
  for (let z = 40; z <= map.depth - 40; z += 12) {
    for (let x = 40; x <= map.width - 40; x += 12) {
      if (map.starts.some((s) => Math.hypot(s.x - x, s.z - z) < 130)) continue;
      const rot = Math.atan2(map.width / 2 - x, map.depth / 2 - z);
      if (!checkPlacement(world, P, 'town_hall', x, z, rot).ok) continue;
      let closed = 0;
      let all = 0;
      for (let dz = -50; dz <= 50; dz += 4) {
        for (let dx = -50; dx <= 50; dx += 4) {
          if (dx * dx + dz * dz > 2500) continue;
          all++;
          const cx = nav.cellX(x + dx);
          const cz = nav.cellZ(z + dz);
          if (!nav.inBounds(cx, cz) || nav.speed[nav.index(cx, cz)] !== 255) closed++;
        }
      }
      const share = closed / all;
      // Tight but a city: between a quarter and three fifths of the ground closed.
      if (share > 0.6 || share <= bestScore) continue;
      bestScore = share;
      best = { x, z, rot };
    }
  }
  return best;
}

interface Survey {
  /** Grid points on the city's own land that its people can walk to. */
  points: number;
  refused: number;
  byKind: Record<string, number>;
  /** Refused points with a spot that works within NEAR m (facing the hall or turned a quarter). */
  near: number;
  /** Of those, where the snap (when there is one) found a spot. */
  snapped: number;
  /** Distances (m) from refused points to the nearest spot that works (Infinity: none within 20 m). */
  dist: number[];
}

/** Snap function of the build cursor, when there is one (sim/cities snapPlacement). */
type Snap = (world: World, owner: number, type: BuildingTypeId, x: number, z: number, rot: number) => { x: number; z: number; rot: number } | null;
const snapFn = (cities as unknown as { snapPlacement?: Snap }).snapPlacement;

/** Walkable cells reached from the hall's door (4-connected flood fill, as the owner). */
function reached(world: World, city: City): Uint8Array {
  const nav = world.map.nav;
  const hall = world.getBuilding(city.townHall)!;
  const out = new Uint8Array(nav.cols * nav.rows);
  const prev = nav.mover;
  nav.mover = P;
  const door = { x: hall.x + Math.sin(hall.rot) * 9, z: hall.z + Math.cos(hall.rot) * 9 };
  const start = nav.nearestWalkable(door, 20);
  if (start !== null) {
    const queue = [nav.index(nav.cellX(start.x), nav.cellZ(start.z))];
    out[queue[0]!] = 1;
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q]!;
      const cx = i % nav.cols;
      const cz = (i - cx) / nav.cols;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = cx + dx;
        const nz = cz + dz;
        if (!nav.cellWalkable(nx, nz)) continue;
        const j = nav.index(nx, nz);
        if (out[j] === 1) continue;
        out[j] = 1;
        queue.push(j);
      }
    }
  }
  nav.mover = prev;
  return out;
}

/** True when (x, z) lies on a cell of `land`. */
function onLand(world: World, land: Uint8Array, x: number, z: number): boolean {
  const nav = world.map.nav;
  const cx = nav.cellX(x);
  const cz = nav.cellZ(z);
  return nav.inBounds(cx, cz) && land[nav.index(cx, cz)] === 1;
}

/** Survey the city's walkable land for `type` facing the hall on a STEP m grid. */
function survey(world: World, city: City, land: Uint8Array, type: BuildingTypeId): Survey {
  const hall = world.getBuilding(city.townHall)!;
  const r = city.radius;
  const pts: { x: number; z: number; ok: boolean; refused: boolean }[] = [];
  const s: Survey = { points: 0, refused: 0, byKind: {}, near: 0, snapped: 0, dist: [] };
  for (const k of KINDS) s.byKind[k] = 0;
  for (let z = hall.z - r; z <= hall.z + r; z += STEP) {
    for (let x = hall.x - r; x <= hall.x + r; x += STEP) {
      if (world.territory.cityAt(x, z) !== city.id || !onLand(world, land, x, z)) continue;
      const rot = Math.atan2(hall.x - x, hall.z - z);
      const check = checkPlacement(world, P, type, x, z, rot);
      // A quarter turn counts as a spot that works too (Q and E, or the ghost's own turn).
      const ok = check.ok || checkPlacement(world, P, type, x, z, rot + Math.PI / 2).ok;
      pts.push({ x, z, ok, refused: !check.ok });
      s.points++;
      if (!check.ok) {
        s.refused++;
        s.byKind[KIND[check.reason] ?? 'other']!++;
      }
    }
  }
  // Distance from each refused point (facing the hall) to the nearest point that works.
  const good = pts.filter((p) => p.ok);
  for (const p of pts) {
    if (!p.refused) continue;
    let d = Infinity;
    for (const g of good) d = Math.min(d, Math.hypot(g.x - p.x, g.z - p.z));
    s.dist.push(d <= 20 ? d : Infinity);
    if (d > NEAR) continue;
    s.near++;
    if (snapFn !== undefined && snapFn(world, P, type, p.x, p.z, Math.atan2(hall.x - p.x, hall.z - p.z)) !== null) s.snapped++;
  }
  return s;
}

/** Farms on the city's open slots (the first thing a player builds). */
function placeFarms(world: World, city: City): number {
  let farms = 0;
  for (let i = 0; i < unlockedFarmSlots(city) && i < city.farmSlots.length; i++) {
    const s = city.farmSlots[i]!;
    if (s.building !== -1) continue;
    if (!checkPlacement(world, P, 'farm', s.x, s.z, s.rot).ok) continue;
    const site = farmSiteAt(world, P, s.x, s.z, s.rot);
    if (typeof site === 'string') continue;
    const b = placeBuilding(world, P, 'farm', site.x, site.z, site.rot, city.id, true);
    claimFarmSlot(world, site, b);
    farms++;
  }
  return farms;
}

/**
 * Place the WANT buildings still `left`, each at the nearest spot (2 m grid) to the hall within `reach` m
 * on the city's walkable land that takes it, facing the hall or turned a quarter. Returns how many went up.
 */
function placeWanted(world: World, city: City, land: Uint8Array, left: BuildingTypeId[], reach: number): number {
  const hall = world.getBuilding(city.townHall)!;
  const r = Math.min(reach, city.radius);
  const spots: { x: number; z: number; d: number }[] = [];
  for (let z = Math.ceil(hall.z - r); z <= hall.z + r; z += 2) {
    for (let x = Math.ceil(hall.x - r); x <= hall.x + r; x += 2) {
      const d = Math.hypot(x - hall.x, z - hall.z);
      if (d > r || world.territory.cityAt(x, z) !== city.id || !onLand(world, land, x, z)) continue;
      spots.push({ x, z, d });
    }
  }
  spots.sort((a, b) => a.d - b.d || a.x - b.x || a.z - b.z);
  let placed = 0;
  const failed = new Set<BuildingTypeId>();
  for (let k = 0; k < left.length; k++) {
    const type = left[k]!;
    if (failed.has(type)) continue;
    let done = false;
    for (const p of spots) {
      const face = Math.atan2(hall.x - p.x, hall.z - p.z);
      for (const rot of [face, face + Math.PI / 2]) {
        if (!checkPlacement(world, P, type, p.x, p.z, rot).ok) continue;
        placeBuilding(world, P, type, p.x, p.z, rot, city.id, true);
        done = true;
        break;
      }
      if (done) break;
    }
    if (!done) {
      failed.add(type);
      continue;
    }
    placed++;
    left.splice(k--, 1);
  }
  return placed;
}

/** Solid buildings of player 0 with no walkable cell reached from the hall door next to them. */
function sealedBuildings(world: World, after: Uint8Array): number {
  const nav = world.map.nav;
  let sealed = 0;
  for (const b of world.buildings) {
    if (b.owner !== P || !BUILDINGS[b.type].solid) continue;
    let open = false;
    const ext = Math.max(b.w, b.d) * 0.75 + 3;
    for (let z = b.z - ext; z <= b.z + ext && !open; z += 1) {
      for (let x = b.x - ext; x <= b.x + ext && !open; x += 1) {
        const cx = nav.cellX(x);
        const cz = nav.cellZ(z);
        if (!nav.inBounds(cx, cz) || after[nav.index(cx, cz)] !== 1) continue;
        if (cities.buildingAt(world, x, z, 2.5) === b) open = true;
      }
    }
    if (!open) sealed++;
  }
  return sealed;
}

/** Town Hall spots for a second city, 120 to 190 m out: how many of them work. */
function secondCity(world: World, city: City): { tried: number; ok: number } {
  let tried = 0;
  let ok = 0;
  for (let r = CITY_MIN_SPACING; r <= 190; r += 10) {
    const n = Math.ceil((2 * Math.PI * r) / 10);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const x = city.x + Math.sin(a) * r;
      const z = city.z + Math.cos(a) * r;
      if (x < 0 || z < 0 || x > world.map.width || z > world.map.depth) continue;
      tried++;
      if (checkPlacement(world, P, 'town_hall', x, z, a + Math.PI).ok) ok++;
    }
  }
  return { tried, ok };
}

/** After WANT: these, each up to EXTRA_MAX, while they fit (small first). */
const EXTRA: readonly BuildingTypeId[] = ['watch_fort', 'barracks'];
const EXTRA_MAX = 12;

/** Buildings are packed within this many m of the hall first (a compact town), then anywhere. */
const COMPACT = 50;

interface Row {
  name: string;
  hand: boolean;
  farms: number;
  /** WANT buildings placed within COMPACT m of the hall, and in all. */
  compact: number;
  placed: number;
  total: number;
  /** Buildings past WANT that still fit (EXTRA, each up to EXTRA_MAX). */
  extra: number;
  sealed: number;
  /** Walkable cells reached from the door before the buildings but not after. */
  cutOff: number;
  /** Barracks survey of the city with only its hall and farms. */
  empty: Survey;
  /** Barracks survey of the full city. */
  full: Survey;
  second: { tried: number; ok: number };
}

function runSite(site: Site): Row {
  const map = site.map();
  let { x, z, rot } = site;
  if (x === -1) {
    const s = map.starts[0]!;
    x = s.x;
    z = s.z;
    rot = Math.atan2(map.width / 2 - x, map.depth / 2 - z);
  } else if (x === -2) {
    ({ x, z, rot } = tightSpot(map));
  }
  const world = worldOn(map);
  const city = foundAt(world, x, z, rot);
  const land = reached(world, city);
  const farms = placeFarms(world, city);
  const empty = survey(world, city, land, 'barracks');
  const left = WANT.slice();
  const compact = placeWanted(world, city, land, left, COMPACT);
  const placed = compact + placeWanted(world, city, land, left, Infinity);
  // Then as many more as still fit (the city's room for buildings).
  let extra = 0;
  for (const type of EXTRA) {
    const more: BuildingTypeId[] = new Array<BuildingTypeId>(EXTRA_MAX).fill(type);
    extra += placeWanted(world, city, land, more, Infinity);
  }
  const after = reached(world, city);
  const nav = world.map.nav;
  let cutOff = 0;
  for (let i = 0; i < land.length; i++) if (land[i] === 1 && after[i] === 0 && nav.cellWalkable(i % nav.cols, Math.floor(i / nav.cols))) cutOff++;
  const full = survey(world, city, land, 'barracks');
  const second = secondCity(world, city);
  return { name: site.name, hand: site.hand, farms, compact, placed, total: farms + placed, extra, sealed: sealedBuildings(world, after), cutOff, empty, full, second };
}

const pct = (a: number, b: number): string => (b > 0 ? `${Math.round((100 * a) / b)}%` : '-');
function median(list: number[]): string {
  const v = list.filter((d) => Number.isFinite(d)).sort((a, b) => a - b);
  return v.length === 0 ? '-' : v[Math.floor(v.length / 2)]!.toFixed(1);
}
function kinds(s: Survey): string {
  return KINDS.filter((k) => s.byKind[k]! > 0)
    .map((k) => `${k} ${pct(s.byKind[k]!, s.points)}`)
    .join(', ');
}

function report(rows: Row[]): string {
  const out: string[] = [];
  out.push(
    `site | farms | buildings within ${COMPACT} m | buildings | total | room for more | sealed | cut off | bare city: refused | by kind | refused with a spot within ${NEAR} m | snapped | median gap | full city: refused | near | snapped | second city spots`,
  );
  for (const r of rows) {
    out.push(
      [
        r.name,
        r.farms,
        r.compact,
        r.placed,
        r.total,
        r.extra,
        r.sealed,
        r.cutOff,
        pct(r.empty.refused, r.empty.points),
        kinds(r.empty),
        pct(r.empty.near, r.empty.refused),
        pct(r.empty.snapped, r.empty.near),
        median(r.empty.dist),
        pct(r.full.refused, r.full.points),
        pct(r.full.near, r.full.refused),
        pct(r.full.snapped, r.full.near),
        `${r.second.ok}/${r.second.tried}`,
      ].join(' | '),
    );
  }
  return out.join('\n');
}

/**
 * Buildings and farms that fit (total plus room for more) on the tight hand sites with the rules before
 * round 16 (measured on the pre-round copy): the new rules must fit at least 30 percent more.
 */
const BEFORE: Readonly<Record<string, number>> = { ledge: 29, plateau: 25, glade: 20 };

/** What every site must keep: nothing shut in or cut off, and a refused spot with room nearby snaps. */
function expectSound(r: Row): void {
  expect(r.sealed, `${r.name} sealed`).toBe(0);
  expect(r.cutOff, `${r.name} cut off`).toBe(0);
  expect(r.empty.snapped, `${r.name} snapped`).toBeGreaterThanOrEqual(0.9 * r.empty.near);
}

describe('cities in tight places (play-test round 16)', () => {
  it('measures hand made tight sites', () => {
    const rows = HAND.map(runSite);
    process.stdout.write(`\nHAND\n${report(rows)}\n`);
    for (const r of rows) {
      expectSound(r);
      const before = BEFORE[r.name];
      if (before !== undefined) expect(r.total + r.extra, `${r.name} fit`).toBeGreaterThanOrEqual(Math.ceil(1.3 * before));
    }
  }, 240_000);

  it('measures real map sites', () => {
    const rows = REAL.map(runSite);
    process.stdout.write(`\nREAL\n${report(rows)}\n`);
    for (const r of rows) expectSound(r);
  }, 240_000);
});
