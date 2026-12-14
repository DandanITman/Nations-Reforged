// Rare resources on the map (GDD 6.3, docs/TECH.md section 31): every map kind for 2, 3 and 4 players
// on every map size (a short set by default, every size and seed with SOAK=1), and the classic map.
// One site per start inside its level 1 territory, beside its forest or a deposit, off its farm fields
// and out of the Town Hall door's front; 1 to 2 more per player 90 to 160 m out on its side (on its own
// dry land, no long walk round, nearer it on foot); 2 to 4 contested ones in the middle third, on the
// map's heart; all on walkable flat dry ground clear of everything else, neutral land included;
// per-player sets mirrored and contested sets fair (never on one player's bank, on foot too where the
// layout is uneven); varied kinds; deterministic.

import { describe, expect, it } from 'vitest';
import { BUILDINGS, FARMS_PER_LEVEL } from '../../src/data/buildings';
import { STANDALONE } from '../../src/data/forts';
import { MAP_KINDS, MAP_SIDE, type MapKind, type MapSize } from '../../src/data/maps';
import type { NationId } from '../../src/data/nations';
import type { PlayerInfo } from '../../src/data/players';
import { RARE_KINDS, RARE_RADIUS, type RareKind } from '../../src/data/rares';
import { checkPlacement } from '../../src/sim/cities';
import { mineSpotBeside } from '../../src/sim/cities/deposits';
import { rectDistance } from '../../src/sim/cities/geometry';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { generateMapWithInfo, type MapGenInfo, type RareSetInfo } from '../../src/sim/map/generate';
import { heightAt } from '../../src/sim/map/heightfield';
import { angleGap, facingTo, toLocal, type StartFrame } from '../../src/sim/map/kinds/layout';
import { SITE_RADIUS } from '../../src/sim/map/kinds/sites';
import { predictFields } from '../../src/sim/map/rareFarms';
import { placeRares } from '../../src/sim/map/rares';
import { dryLand, Walker } from '../../src/sim/map/rareWalk';
import type { MapData, RareSite } from '../../src/sim/map/types';
import { floodFill } from '../../src/sim/nav/connectivity';
import { World } from '../../src/sim/World';

const SIZES: MapSize[] = ['small', 'normal', 'large'];
const PLAYERS = [2, 3, 4];
const SEEDS = [1, 2];
const CLASSIC_SEEDS = [1, 2, 3, 4, 5, 6];
const SLOW = 240_000;
const NATIONS: NationId[] = ['japan', 'egypt', 'england', 'japan'];
const R = RARE_RADIUS;
const DEG = Math.PI / 180;

type Gen = { map: MapData; info: MapGenInfo };
const gen = (kind: MapKind, players: number, size: MapSize, seed: number): Gen =>
  generateMapWithInfo(seed, { width: MAP_SIDE[size], depth: MAP_SIDE[size], kind, players });

interface Combo {
  /** Map kind, or null for the classic map. */
  kind: MapKind | null;
  players: number;
  seed: number;
  g: Gen;
  label: string;
}

/** Maps generated once and shared by the tests below. */
const cache = new Map<string, Gen>();

function cached(label: string, make: () => Gen): Gen {
  let g = cache.get(label);
  if (g === undefined) {
    g = make();
    cache.set(label, g);
  }
  return g;
}

/**
 * The maps of a check. Full: every kind, player count, size and seed, and 6 classic maps. Short (the
 * default run): each kind for each player count once on the first seed, the sizes taken in turn (so
 * every kind meets every size and every player count meets every size), and 3 classic maps.
 */
function* combos(full: boolean): Generator<Combo> {
  for (const kind of MAP_KINDS) {
    const k = MAP_KINDS.indexOf(kind);
    for (const players of PLAYERS) {
      const sizes = full ? SIZES : [SIZES[(k + players) % SIZES.length]!];
      for (const size of sizes) {
        for (const seed of full ? SEEDS : SEEDS.slice(0, 1)) {
          const label = `${kind} ${players}p ${size} seed ${seed}`;
          yield { kind, players, seed, g: cached(label, () => gen(kind, players, size, seed)), label };
        }
      }
    }
  }
  for (const seed of full ? CLASSIC_SEEDS : CLASSIC_SEEDS.slice(0, 3)) {
    const label = `classic seed ${seed}`;
    yield { kind: null, players: 2, seed, g: cached(label, () => generateMapWithInfo(seed)), label };
  }
}

/** A check on the short set by default, and on the full sweep under SOAK. */
function sweep(name: string, check: (full: boolean) => void): void {
  it(name, () => check(false));
  it.skipIf(!process.env.SOAK)(`${name} (every size and seed)`, { timeout: 600_000 }, () => check(true));
}

/** Start frames: the kits' on the version 1 maps; facing the centre, the second mirrored, on the classic map. */
function framesOf({ map, info }: Gen): StartFrame[] {
  if (info.starts.length > 0) return info.starts.map((s) => ({ x: s.x, z: s.z, rot: s.rot, hand: s.hand }));
  return map.starts.map((s, k) => ({ x: s.x, z: s.z, rot: facingTo(s.x, s.z, map.width / 2, map.depth / 2), hand: k % 2 === 0 ? 1 : -1 }));
}

/** The open maps (play-test round 8): their heart is the open middle round the gold mine. */
const OPEN_KINDS: readonly MapKind[] = ['openPlains', 'rollingHills', 'lakelands', 'desert'];

/** Uneven layouts (the 3 player triangle of Twin Rivers, the classic map): contested sets are fair on foot too. */
const uneven = (kind: MapKind | null, players: number): boolean => kind === null || (kind === 'twinRivers' && players === 3);
/** Dry land id of the nav cell at (x, z). */
const landAt = (map: MapData, land: Int32Array, x: number, z: number): number => land[map.nav.index(map.nav.cellX(x), map.nav.cellZ(z))]!;

const setsOf = (info: MapGenInfo, role: RareSetInfo['role']): RareSetInfo[] => info.rares.filter((s) => s.role === role);
const sitesOf = (map: MapData, set: RareSetInfo): RareSite[] => set.ids.map((id) => map.rares[id]!);
const dist = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);
/** Local angle of (x, z) from a frame's facing (0 = straight ahead). */
const localAngle = (f: StartFrame, x: number, z: number): number => {
  const l = toLocal(f, x, z, { x: 0, z: 0 });
  return Math.atan2(l.x, l.z);
};

/** Every start's site of a per-player set lies at the same local offset, give or take `shift` m. */
function expectMirrored(frames: StartFrame[], sites: RareSite[], shift: number, label: string): void {
  const l0 = toLocal(frames[0]!, sites[0]!.x, sites[0]!.z, { x: 0, z: 0 });
  sites.forEach((s, k) => {
    const l = toLocal(frames[k]!, s.x, s.z, { x: 0, z: 0 });
    expect(Math.hypot(l.x - l0.x, l.z - l0.z), `${label} player ${k}`).toBeLessThanOrEqual(shift + 1e-6);
  });
}

/** The map's heart: the island, the high valley, the basin, the open middle or the band between the rivers. */
function onHeart(kind: MapKind, { map, info }: Gen, x: number, z: number): boolean {
  if (kind === 'nileValley') return Math.hypot(x - info.island!.x, z - info.island!.z) < info.island!.radius - R;
  if (kind === 'mountainPasses') return Math.hypot(x - info.hub!.x, z - info.hub!.z) < info.hub!.radius - R;
  if (kind === 'goldenBasin') return Math.hypot(x - info.basin!.x, z - info.basin!.z) < info.basin!.radius - R;
  if (OPEN_KINDS.includes(kind)) {
    // The open middle round the gold mine: 40 to 85 m, its edge 110 m short of the starts.
    const cx = map.width / 2;
    const cz = map.depth / 2;
    const heart = Math.max(40, Math.min(85, Math.hypot(map.starts[0]!.x - cx, map.starts[0]!.z - cz) - 110));
    return Math.hypot(x - cx, z - cz) < heart - R;
  }
  // Between the rivers: on the left of one and the right of the other, well off both.
  const sides = info.rivers.map((r) => sideOf(r.xs, r.zs, r.halfWidth, x, z));
  return sides[0]!.sign === -sides[1]!.sign && sides.every((s) => s.gap > R + 4);
}

/** Side of the directed polyline that (x, z) lies on, and its gap to the water's edge there. */
function sideOf(xs: Float64Array, zs: Float64Array, half: Float64Array, x: number, z: number): { sign: number; gap: number } {
  let best = Infinity;
  let k = 0;
  for (let i = 0; i < xs.length; i++) {
    const d = Math.hypot(xs[i]! - x, zs[i]! - z);
    if (d < best) {
      best = d;
      k = i;
    }
  }
  const j = Math.min(k + 1, xs.length - 1);
  const i0 = j - 1;
  const cross = (xs[j]! - xs[i0]!) * (z - zs[i0]!) - (zs[j]! - zs[i0]!) * (x - xs[i0]!);
  return { sign: Math.sign(cross), gap: best - half[k]! };
}

/** Every player's skirmish start (capital, farm slots, territory). */
function startWorld(map: MapData, n: number, seed: number): World {
  const players: PlayerInfo[] = Array.from({ length: n }, (_, i) => ({ id: i, name: `P${i}`, nation: NATIONS[i]!, color: 0x404040 + i * 0x202020, isHuman: i === 0 }));
  const w = new World(map, { players, seed });
  for (let p = 0; p < n; p++) setupSkirmishPlayer(w, p);
  return w;
}

describe('rare sites', { timeout: SLOW }, () => {
  sweep('every map has them: one per start, 1 to 2 more per player, 2 to 4 contested; ids are indices', (full) => {
    for (const { g, label } of combos(full)) {
      const { map, info } = g;
      const n = map.starts.length;
      map.rares.forEach((r, i) => {
        expect(r.id, label).toBe(i);
        expect(RARE_KINDS, label).toContain(r.kind);
      });
      // Every site in exactly one set.
      const seen = new Set<number>();
      for (const s of info.rares) {
        expect(s.ids.length, label).toBeGreaterThan(0);
        for (const id of s.ids) {
          expect(seen.has(id), `${label} site ${id}`).toBe(false);
          seen.add(id);
        }
      }
      expect(seen.size, label).toBe(map.rares.length);
      const starts = setsOf(info, 'start');
      expect(starts, label).toHaveLength(1);
      expect(starts[0]!.ids, label).toHaveLength(n);
      const near = setsOf(info, 'near');
      expect(near.length, label).toBeGreaterThanOrEqual(1);
      expect(near.length, label).toBeLessThanOrEqual(2);
      for (const s of near) expect(s.ids, label).toHaveLength(n);
      let contested = 0;
      for (const s of setsOf(info, 'contested')) {
        expect(s.ids.length, label).toBeLessThanOrEqual(n);
        contested += s.ids.length;
      }
      expect(contested, label).toBeGreaterThanOrEqual(2);
      expect(contested, label).toBeLessThanOrEqual(4);
    }
  });

  sweep('stand on walkable, flat, dry ground every start reaches, off the flood and clear of everything else', (full) => {
    for (const { g, label } of combos(full)) {
      const { map, info } = g;
      const nav = map.nav;
      const mark = new Uint8Array(nav.cols * nav.rows);
      floodFill(nav, nav.cellX(map.starts[0]!.x), nav.cellZ(map.starts[0]!.z), mark);
      const flooded = new Set(map.flood?.vertices ?? []);
      let flat = 0;
      let total = 0;
      for (const r of map.rares) {
        const at = `${label} site ${r.id}`;
        // Walkable ground every start reaches under the site and a ring round it, dry and flat.
        const reach = R + 2;
        let lo = Infinity;
        let hi = -Infinity;
        for (let dz = -reach; dz <= reach; dz += 1) {
          for (let dx = -reach; dx <= reach; dx += 1) {
            const d2 = dx * dx + dz * dz;
            if (d2 > reach * reach) continue;
            const i = nav.index(nav.cellX(r.x + dx), nav.cellZ(r.z + dz));
            expect(nav.speed[i], `${at} at ${dx},${dz}`).toBeGreaterThan(0);
            expect(mark[i], at).toBe(1);
            const h = heightAt(map, r.x + dx, r.z + dz);
            lo = Math.min(lo, h);
            hi = Math.max(hi, h);
          }
        }
        expect(lo, at).toBeGreaterThan(map.waterLevel + 0.3);
        // At most 14 degrees across (the steepest a building stands on), most at most 10.
        expect(hi - lo, at).toBeLessThan(Math.tan(14 * DEG) * 2 * reach + 1e-6);
        if (hi - lo <= Math.tan(10 * DEG) * 2 * reach) flat++;
        total++;
        for (let a = 0; a < 360; a += 15) expect(heightAt(map, r.x + Math.sin(a * DEG) * (R + 4), r.z + Math.cos(a * DEG) * (R + 4)), at).toBeGreaterThan(map.waterLevel);
        // Off the dam's flood.
        let wet = Infinity;
        for (const v of flooded) wet = Math.min(wet, Math.hypot((v % map.hw) * map.heightRes - r.x, Math.floor(v / map.hw) * map.heightRes - r.z));
        expect(wet, at).toBeGreaterThan(R + 2);
        // Clear of each other, trees, rocks, deposits, objective sites, fords and passes.
        for (const o of map.rares) if (o !== r) expect(dist(o, r), at).toBeGreaterThanOrEqual(30);
        expect(Math.min(...map.trees.map((t) => dist(t, r))), at).toBeGreaterThan(R + 1.5);
        expect(Math.min(...map.rocks.map((k) => dist(k, r) - k.radius)), at).toBeGreaterThan(R + 1.5);
        for (const d of map.deposits) expect(dist(d, r) - d.radius - R, `${at} ${d.kind}`).toBeGreaterThanOrEqual(8 - 1e-6);
        for (const s of map.sites) {
          // A city-state's and a pass fort's territory and the dam's ends reach further than their own ground.
          const gap =
            s.kind === 'cityState'
              ? 90
              : s.kind === 'neutralFort'
                ? STANDALONE.borderTerritory + 8
                : s.kind === 'dam'
                  ? SITE_RADIUS.dam + 16
                  : SITE_RADIUS[s.kind] + 4;
          expect(dist(s, r), `${at} ${s.kind}`).toBeGreaterThanOrEqual(gap + R - 1e-6);
        }
        for (const c of info.crossings) expect(dist(c, r), at).toBeGreaterThanOrEqual(24 + R - 1e-6);
        for (const f of info.island?.fords ?? []) expect(dist(f, r), at).toBeGreaterThanOrEqual(14 + R - 1e-6);
        for (const p of info.passes) expect(dist(p, r), at).toBeGreaterThanOrEqual(p.halfLength + 24 + R - 1e-6);
        expect(r.x > R + 16 && r.z > R + 16 && r.x < map.width - R - 16 && r.z < map.depth - R - 16, at).toBe(true);
      }
      expect(flat / total, label).toBeGreaterThanOrEqual(0.5);
    }
  });

  sweep('put one site 40 to 60 m from each start, beside its forest or a deposit, out of the door front, the same for every start', (full) => {
    for (const { g, label } of combos(full)) {
      const { map, info } = g;
      const frames = framesOf(g);
      const sites = sitesOf(map, setsOf(info, 'start')[0]!);
      sites.forEach((s, k) => {
        const at = `${label} start ${k}`;
        const f = frames[k]!;
        const d = dist(s, f);
        expect(d, at).toBeGreaterThanOrEqual(40);
        expect(d, at).toBeLessThanOrEqual(60);
        // The level 1 territory (70 m) covers the whole site.
        expect(d + R, at).toBeLessThan(70);
        // Never in front of the Town Hall door, which faces the map centre.
        const ang = localAngle(f, s.x, s.z);
        expect(Math.abs(ang), at).toBeGreaterThanOrEqual(45 * DEG - 1e-9);
        // Beside the start forest or one of the start's deposits, clear of them by 8 m.
        const kit: { x: number; z: number }[] = map.deposits.filter((x) => x.kind !== 'gold' && dist(x, f) <= 62);
        if (info.starts.length > 0) {
          const w = info.starts[k]!.woodcutter;
          kit.push(w);
          const camp = Math.hypot(BUILDINGS.woodcutter.w, BUILDINGS.woodcutter.d) / 2;
          expect(dist(w, s) - camp - R, at).toBeGreaterThanOrEqual(8 - 1e-6);
        }
        expect(kit.length, at).toBeGreaterThanOrEqual(2);
        const gap = Math.min(...kit.map((x) => angleGap(ang, localAngle(f, x.x, x.z))));
        expect(gap, at).toBeLessThan(35 * DEG);
      });
      expectMirrored(frames, sites, 8, label);
    }
  });

  sweep('keep the start sites off the farm fields planFarmSlots will lay out', (full) => {
    for (const { g, label } of combos(full)) {
      const { map } = g;
      for (const [k, f] of framesOf(g).entries()) {
        const fields = predictFields(map, f.x, f.z, f.rot);
        expect(fields.length, `${label} start ${k}`).toBe(FARMS_PER_LEVEL[FARMS_PER_LEVEL.length - 1]);
        for (const r of map.rares) for (const fd of fields) expect(rectDistance(r.x, r.z, fd.x, fd.z, 7, 7, fd.rot), `${label} start ${k}`).toBeGreaterThanOrEqual(R + 3 - 1e-6);
      }
    }
  });

  sweep('put 1 to 2 more per player 90 to 160 m out on its side of the map, the same for every player', (full) => {
    for (const { kind, g, label } of combos(full)) {
      const { map, info } = g;
      const frames = framesOf(g);
      // Dry walks from every start: no wading across a ford.
      const walkers = frames.map((f) => new Walker(map.nav, f.x, f.z, true));
      for (const set of setsOf(info, 'near')) {
        const sites = sitesOf(map, set);
        sites.forEach((s, k) => {
          const at = `${label} player ${k}`;
          const own = dist(s, frames[k]!);
          expect(own, at).toBeGreaterThanOrEqual(90);
          expect(own, at).toBeLessThanOrEqual(160);
          // On its own side: off the heart, reached on dry ground without a long walk round, and
          // nearer its own start both as the crow flies and on foot.
          if (kind !== null) expect(onHeart(kind, g, s.x, s.z), at).toBe(false);
          const walk = walkers[k]!.to(s.x, s.z);
          expect(walk, at).toBeLessThanOrEqual(own * 1.25 + 10 + 1e-3);
          frames.forEach((f, j) => {
            if (j === k) return;
            expect(dist(s, f), at).toBeGreaterThanOrEqual(own + 25);
            expect(walkers[j]!.to(s.x, s.z), at).toBeGreaterThanOrEqual(walk + 25);
          });
        });
        expectMirrored(frames, sites, 12, label);
      }
    }
  });

  sweep('put 2 to 4 contested ones in the middle third, on the heart of the map, fair for every start', (full) => {
    for (const { kind, players, g, label } of combos(full)) {
      const { map, info } = g;
      const frames = framesOf(g);
      const side = Math.min(map.width, map.depth);
      const land = dryLand(map.nav);
      const wade = uneven(kind, players) ? frames.map((f) => new Walker(map.nav, f.x, f.z, false)) : null;
      let onTheHeart = 0;
      for (const set of setsOf(info, 'contested')) {
        const sites = sitesOf(map, set);
        for (const s of sites) {
          expect(Math.max(Math.abs(s.x - map.width / 2), Math.abs(s.z - map.depth / 2)), label).toBeLessThanOrEqual(side / 6 + 1e-6);
          for (const f of frames) expect(dist(s, f), label).toBeGreaterThanOrEqual(120);
          if (kind !== null && onHeart(kind, g, s.x, s.z)) onTheHeart++;
        }
        // Every start's nearest site of the set is about as far, and on its own dry land for every
        // start or for none (never on one player's bank of a river).
        const nearest = frames.map((f) => sites.reduce((a, b) => (dist(b, f) < dist(a, f) ? b : a)));
        const far = frames.map((f, k) => dist(nearest[k]!, f));
        expect(Math.max(...far) / Math.min(...far), label).toBeLessThanOrEqual(1.1 + 1e-9);
        const own = frames.map((f, k) => landAt(map, land, nearest[k]!.x, nearest[k]!.z) === landAt(map, land, f.x, f.z));
        expect(new Set(own).size, `${label} dry land ${own.join()}`).toBe(1);
        // On an uneven layout the walks are about as long too.
        if (wade !== null) {
          const walks = wade.map((w) => Math.min(...sites.map((s) => w.to(s.x, s.z))));
          expect(Math.max(...walks) / Math.min(...walks), `${label} walks ${walks.map((x) => x.toFixed(0)).join()}`).toBeLessThanOrEqual(1.1 + 1e-6);
        }
      }
      if (kind !== null) expect(onTheHeart, label).toBeGreaterThanOrEqual(2);
    }
  });

  sweep('vary the kinds by the seed: no kind more than twice on a map of up to 12 sites, a 2 player set one kind', (full) => {
    for (const { players, g, label } of combos(full)) {
      const { map, info } = g;
      const total = map.rares.length;
      const counts = new Map<RareKind, number>();
      for (const r of map.rares) counts.set(r.kind, (counts.get(r.kind) ?? 0) + 1);
      const most = Math.max(...counts.values());
      expect(most, label).toBeLessThanOrEqual(total <= 12 ? 2 : Math.ceil(total / RARE_KINDS.length));
      expect(counts.size, label).toBeGreaterThanOrEqual(Math.min(RARE_KINDS.length, Math.ceil(total / 2)));
      for (const set of info.rares) {
        const kinds = sitesOf(map, set).map((s) => s.kind);
        // A whole player set shares its kind when there are 2 players; bigger sets split into pairs at most.
        if (players === 2 && set.role !== 'contested') expect(new Set(kinds).size, label).toBe(1);
        for (const k of new Set(kinds)) expect(kinds.filter((x) => x === k).length, label).toBeLessThanOrEqual(Math.max(2, total <= 12 ? 2 : 3));
      }
    }
  });

  it('are deterministic: the same seed and options give the same sites; other seeds others', () => {
    for (const kind of MAP_KINDS) {
      const a = cached(`${kind} 2p normal seed 1`, () => gen(kind, 2, 'normal', 1));
      const b = gen(kind, 2, 'normal', 1);
      expect(b.map.rares, kind).toEqual(a.map.rares);
      expect(b.info.rares, kind).toEqual(a.info.rares);
      const c = cached(`${kind} 2p normal seed 2`, () => gen(kind, 2, 'normal', 2));
      expect(c.map.rares, kind).not.toEqual(a.map.rares);
    }
    const a = cached('classic seed 1', () => generateMapWithInfo(1));
    expect(generateMapWithInfo(1).map.rares).toEqual(a.map.rares);
    expect(cached('classic seed 2', () => generateMapWithInfo(2)).map.rares).not.toEqual(a.map.rares);
    // The kinds follow the seed.
    const kinds = new Set([1, 2, 3, 4].map((seed) => cached(`goldenBasin 2p small seed ${seed}`, () => gen('goldenBasin', 2, 'small', seed)).map.rares.map((r) => r.kind).join()));
    expect(kinds.size).toBeGreaterThan(1);
  });

  it('come from their own seeded stream: placing them again on the finished map gives the same sites', () => {
    const { map, info } = cached('nileValley 2p normal seed 1', () => gen('nileValley', 2, 'normal', 1));
    const frames = info.starts.map((s) => ({ x: s.x, z: s.z, rot: s.rot, hand: s.hand }));
    const plan = { frames, woods: info.starts.map((s) => s.woodcutter), avoid: [], heart: null, salt: 77 };
    const before = { trees: map.trees.length, deposits: map.deposits.length, sites: map.sites.length, speed: map.nav.speed.slice() };
    const once = placeRares(map, plan);
    expect(placeRares(map, plan)).toEqual(once);
    expect(once.sites.length).toBeGreaterThanOrEqual(2 + 2 + 2);
    expect(map.trees.length).toBe(before.trees);
    expect(map.deposits.length).toBe(before.deposits);
    expect(map.sites.length).toBe(before.sites);
    expect(Array.from(map.nav.speed)).toEqual(Array.from(before.speed));
    // No starts, no sites.
    expect(placeRares(map, { ...plan, frames: [], woods: [] })).toEqual({ sites: [], sets: [] });
  });
});

describe('rare sites, cost', () => {
  it.skipIf(!process.env.PERF)('are placed in well under 100 ms on a large 4 player map', () => {
    const { map, info } = gen('goldenBasin', 4, 'large', 3);
    const frames = info.starts.map((s) => ({ x: s.x, z: s.z, rot: s.rot, hand: s.hand }));
    const plan = { frames, woods: info.starts.map((s) => s.woodcutter), avoid: info.crossings.map((c) => ({ x: c.x, z: c.z, r: 24 })), heart: null, salt: 3 };
    placeRares(map, plan);
    const t0 = performance.now();
    for (let i = 0; i < 5; i++) placeRares(map, { ...plan, salt: 3 + i });
    expect((performance.now() - t0) / 5).toBeLessThan(60);
  });
});

// Last: it builds the skirmish starts on the shared maps (their nav grids gain the capitals), then drops them.
describe('rare sites, built on', { timeout: SLOW }, () => {
  sweep('the start sites lie in their capital territory from the first minute, off the farm slots, with the start kit still buildable', (full) => {
    for (const { players, seed, g, label } of combos(full)) {
      cache.delete(label);
      const { map, info } = g;
      const foreseen = framesOf(g).map((f) => predictFields(map, f.x, f.z, f.rot));
      const w = startWorld(map, players, seed);
      const sites = sitesOf(map, setsOf(info, 'start')[0]!);
      for (let p = 0; p < players; p++) {
        const at = `${label} player ${p}`;
        const s = sites[p]!;
        const city = w.getCity(w.player(p).capital)!;
        // The whole site, edge included, is the player's.
        expect(w.territory.ownerAt(s.x, s.z), at).toBe(p);
        for (let a = 0; a < 360; a += 15) expect(w.territory.ownerAt(s.x + Math.sin(a * DEG) * R, s.z + Math.cos(a * DEG) * R), at).toBe(p);
        // The farm slots: all of them still, none on the site, and just where the map foresaw them.
        expect(city.farmSlots.length, at).toBeGreaterThanOrEqual(FARMS_PER_LEVEL[FARMS_PER_LEVEL.length - 1]!);
        for (const f of city.farmSlots) expect(rectDistance(s.x, s.z, f.x, f.z, 7, 7, f.rot), at).toBeGreaterThanOrEqual(R);
        for (const f of foreseen[p]!) expect(city.farmSlots.some((x) => Math.hypot(x.x - f.x, x.z - f.z) < 0.01), `${at} field at ${f.x.toFixed(1)},${f.z.toFixed(1)}`).toBe(true);
        // The woodcutter camp at its planned spot and mines on the start deposits still fit.
        const th = w.getBuilding(city.townHall)!;
        if (info.starts.length > 0) {
          const wc = info.starts[p]!.woodcutter;
          expect(checkPlacement(w, p, 'woodcutter', wc.x, wc.z, Math.atan2(th.x - wc.x, th.z - wc.z)).reason, at).toBe('');
        }
        for (const d of map.deposits) {
          if (d.kind === 'gold' || dist(d, th) > 55) continue;
          expect(mineSpotBeside(w, p, d, Math.atan2(th.x - d.x, th.z - d.z), { x: 0, z: 0, rot: 0 }), `${at} ${d.kind}`).toBe(true);
        }
      }
    }
  });
});
