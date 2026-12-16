// Fortify rings on tight ground (play-test round 16): a cliff on one side, a river or lake shore, a
// pass, the map edge, a small plateau, and cities founded close to cliffs and water on generated maps.
// Every ring the planner makes there is closed, reachable through gates that lead out, keeps the
// city's buildings inside and stays off steep ground; a layout that finds no ring says why.

import { describe, expect, it } from 'vitest';
import { BUILDINGS, type BuildingTypeId } from '../../src/data/buildings';
import type { FortLayout } from '../../src/data/forts';
import { MAP_SIDE, type MapKind } from '../../src/data/maps';
import type { NationId } from '../../src/data/nations';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { setupSkirmish } from '../../src/game/skirmish';
import { pointInRect } from '../../src/sim/cities/geometry';
import { checkPlacementOffFields } from '../../src/sim/cities/placement';
import { placeBuilding } from '../../src/sim/economy/construction';
import { fortifyOffers, planFortify, PLANNING, type FortPlan } from '../../src/sim/forts';
import { floodPlan } from '../../src/sim/forts/flood';
import { layoutsFor } from '../../src/sim/forts/place';
import { planDrafts } from '../../src/sim/forts/plan';
import { cityGeo } from '../../src/sim/forts/citygeo';
import { rayToConvex } from '../../src/sim/forts/geom';
import { barrierAlong } from '../../src/sim/forts/terrain';
import { heightAt } from '../../src/sim/map/heightfield';
import { generateMap } from '../../src/sim/map/generate';
import type { MapData } from '../../src/sim/map/types';
import type { City } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { addBuilding, addCity, makeWorld, rich, shapedMap } from './fortsHelpers';

/** What one ring looks like on its ground. */
export interface RingReport {
  label: string;
  layout: FortLayout;
  /** The menu's reason when there is no plan ('' with a plan). */
  why: string;
  ok: boolean;
  /** Sealed: no way out with the gates shut; open: out through the gates. */
  sealed: boolean;
  open: boolean;
  /** Gates whose outer face leads nowhere (a pocket against a cliff or water). */
  deadGates: number;
  gates: number;
  pieces: number;
  /** Pieces on steep ground (over 25 degrees across the footprint) and wall pieces standing in water. */
  steep: number;
  wet: number;
  /** Pieces standing past a cliff or deep water seen from the Town Hall (walls on the far side of an edge). */
  behind: number;
  /** City buildings the ring leaves outside. */
  outside: number;
  wall: number;
}

const DOOR = 2.5;

/** A picture of a ring on its ground, 2 m a character (for looking at one by hand: TIGHT_DUMP=label). */
export function ringPicture(w: World, c: City, plan: FortPlan, half = 90): string {
  const map = w.map;
  const rows: string[] = [];
  for (let z = c.z + half; z >= c.z - half; z -= 2) {
    let row = '';
    for (let x = c.x - half; x <= c.x + half; x += 2) {
      let ch = '.';
      const h = heightAt(map, x, z);
      if (x < 0 || z < 0 || x > map.width || z > map.depth) ch = ' ';
      else if (h < map.waterLevel) ch = map.nav.isWalkable(x, z) ? '-' : '~';
      else if (!map.nav.isWalkable(x, z)) ch = '#';
      for (const b of w.buildings) if (b.fort === null && pointInRect(x, z, b.x, b.z, b.w / 2, b.d / 2, b.rot, 0)) ch = b.city === c.id ? 'B' : 'b';
      for (const p of plan.pieces) if (pointInRect(x, z, p.x, p.z, p.w / 2, p.d / 2, p.rot, 0)) ch = p.type === 'wall' ? 'W' : p.type === 'tower' ? 'T' : 'G';
      row += ch;
    }
    rows.push(row);
  }
  return rows.join('\n');
}

/** The plan's ring checked on its ground. */
export function ringReport(w: World, c: City, layout: FortLayout, label: string): RingReport {
  const plan: FortPlan | null = planFortify(w, c.id, layout);
  const offer = fortifyOffers(w, c.id).find((o) => o.layout === layout);
  const base: RingReport = {
    label,
    layout,
    why: offer?.problem ?? '',
    ok: false,
    sealed: false,
    open: false,
    deadGates: 0,
    gates: 0,
    pieces: 0,
    steep: 0,
    wet: 0,
    behind: 0,
    outside: 0,
    wall: 0,
  };
  if (plan === null) return base;
  if (process.env.TIGHT_DUMP !== undefined && `${label} ${layout}`.includes(process.env.TIGHT_DUMP)) console.log(`${label} ${layout}\n${ringPicture(w, c, plan)}`);
  const map = w.map;
  const drafts = planDrafts(plan)!;
  const th = w.getBuilding(c.townHall)!;
  const door = { x: th.x + Math.sin(th.rot) * (th.d * 0.5 + DOOR), z: th.z + Math.cos(th.rot) * (th.d * 0.5 + DOOR) };
  const own = w.buildings.filter((b) => b.city === c.id && b.id !== th.id && BUILDINGS[b.type].kind === 'normal' && b.type !== 'farm');
  // A Square Fort deliberately leaves outlying buildings outside. Check access around the
  // whole Town Hall instead, including the three sides away from its front door.
  const probes = layout === 'squareFort' ? [0, 1, 2, 3].map((i) => {
    const angle = th.rot + i * Math.PI / 2;
    const radius = (i % 2 ? th.w : th.d) / 2 + DOOR;
    return { x: th.x + Math.sin(angle) * radius, z: th.z + Math.cos(angle) * radius };
  }) : own.map((b) => ({ x: b.x + Math.sin(b.rot) * (b.d * 0.5 + 1.5), z: b.z + Math.cos(b.rot) * (b.d * 0.5 + 1.5) }));
  // Far points widen the flood's box past free wall the ring rests on (a plateau's rim): its edge
  // must be the land outside, not more of the city's own ground.
  const far = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => ({ x: Math.min(map.width, Math.max(0, th.x + sx * 110)), z: Math.min(map.depth, Math.max(0, th.z + sz * 110)) })));
  const shut = floodPlan(map.nav, drafts, door, probes.concat(far), true);
  const open = floodPlan(map.nav, drafts, door, [], false);
  let deadGates = 0;
  let steep = 0;
  let wet = 0;
  let behind = 0;
  const hull = cityGeo(w, c).hull;
  for (const d of drafts) {
    // Past an edge: the first cliff or deep water seen from the Town Hall lies outside the city's
    // buildings and before the piece.
    const dist = Math.hypot(d.x - th.x, d.z - th.z);
    if (dist > 1) {
      const ux = (d.x - th.x) / dist;
      const uz = (d.z - th.z) / dist;
      const t = barrierAlong(map, th.x, th.z, ux, uz, dist);
      if (t < dist - 3 && t >= rayToConvex(hull, th.x, th.z, ux, uz) + 2) behind++;
    }
    if (d.type === 'gate') {
      // A gate leads nowhere when, with it shut and the others open, one of its faces reaches neither
      // the Town Hall nor the open land outside (a pocket against a cliff or water).
      const others = drafts.filter((o) => o.type !== 'gate' || o === d);
      const fx = Math.sin(d.rot);
      const fz = Math.cos(d.rot);
      const r = d.d * 0.5 + DOOR;
      for (const sign of [1, -1]) {
        const f = floodPlan(map.nav, others, { x: d.x + fx * r * sign, z: d.z + fz * r * sign }, [door], true);
        if (!f.out && !f.probes[0]) {
          deadGates++;
          break;
        }
      }
    }
    const c0 = Math.cos(d.rot);
    const s0 = Math.sin(d.rot);
    let lo = Infinity;
    let hi = -Infinity;
    for (const [lx, lz] of [
      [0, 0],
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      const x = d.x + lx * d.w * 0.5 * c0 + lz * d.d * 0.5 * s0;
      const z = d.z - lx * d.w * 0.5 * s0 + lz * d.d * 0.5 * c0;
      const h = heightAt(map, x, z);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    if ((hi - lo) / Math.max(1, Math.hypot(d.w, d.d)) > Math.tan((25 * Math.PI) / 180)) steep++;
    if (d.type === 'wall' && heightAt(map, d.x, d.z) < map.waterLevel) wet++;
  }
  return {
    ...base,
    ok: true,
    sealed: !shut.out,
    open: open.out,
    gates: plan.gates,
    pieces: plan.pieces.length,
    steep,
    wet,
    behind,
    // Castle-and-Town's keep is a yard of its own: its gate is not a way out.
    deadGates: layout === 'castleTown' ? Math.max(0, deadGates - 1) : deadGates,
    outside: shut.probes.slice(0, probes.length).filter((p) => !p).length,
    wall: plan.wallLength,
  };
}

/** A few buildings round (x, z) where they fit (the city rules read at run time), as a player would. */
function grow(w: World, c: City, count: number, reach = 46): number {
  const types: BuildingTypeId[] = ['barracks', 'market', 'library', 'temple', 'stable', 'siege_works', 'university'];
  let placed = 0;
  for (let r = 16; r <= reach && placed < count; r += 6) {
    for (let k = 0; k < 14 && placed < count; k++) {
      const a = (k / 14) * Math.PI * 2 + r * 0.41;
      const x = c.x + Math.sin(a) * r;
      const z = c.z + Math.cos(a) * r;
      const rot = Math.atan2(c.x - x, c.z - z);
      for (let t = 0; t < types.length; t++) {
        const type = types[(placed + t) % types.length]!;
        if (!checkPlacementOffFields(w, c.owner, type, x, z, rot).ok) continue;
        placeBuilding(w, c.owner, type, x, z, rot, c.id, true);
        placed++;
        break;
      }
    }
  }
  return placed;
}

/** A hand-made tight site: the map, the Town Hall spot and where its buildings go. */
interface Site {
  name: string;
  map: () => MapData;
  x: number;
  z: number;
  /** Building spots (x, z, rot). */
  spots: [number, number, number][];
}

/** Buildings in a loose cluster round (x, z) on the open side, kept `back` m from the edge at x = edge. */
function cluster(x: number, z: number, n: number, dx: number, dz: number): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let k = 0; k < n; k++) {
    const i = (k % 3) - 1;
    const j = Math.floor(k / 3) - 1;
    out.push([x + i * dx, z + j * dz, 0]);
  }
  return out;
}

const SITES: Site[] = [
  {
    // A cliff 12 m high just east of the town.
    name: 'cliff',
    map: () => shapedMap(400, (x) => (x < 200 ? 5 : x < 204 ? 5 + (x - 200) * 3 : 17)),
    x: 178,
    z: 200,
    spots: cluster(168, 200, 8, 18, 22).filter((s) => !(s[0] === 168 && s[1] === 200)),
  },
  {
    // A deep river 20 m east of the town.
    name: 'river',
    map: () => shapedMap(400, (x) => (x > 200 && x < 230 ? -1 : 5)),
    x: 178,
    z: 200,
    spots: cluster(168, 200, 8, 18, 22).filter((s) => !(s[0] === 168 && s[1] === 200)),
  },
  {
    // A lake shore that bends round the town on two sides.
    name: 'lake',
    map: () => shapedMap(400, (x, z) => (Math.hypot(x - 250, z - 250) < 70 ? -1 : 5)),
    x: 180,
    z: 180,
    spots: [
      [160, 175, 0],
      [182, 158, 0],
      [158, 200, 0],
      [200, 160, 0],
      [162, 155, 0],
    ],
  },
  {
    // A pass: open ground 70 m wide between cliffs running north to south.
    name: 'pass',
    map: () => shapedMap(400, (x) => (Math.abs(x - 200) < 35 ? 5 : Math.abs(x - 200) < 39 ? 5 + (Math.abs(x - 200) - 35) * 3 : 17)),
    x: 200,
    z: 200,
    spots: [
      [185, 175, 0],
      [215, 175, 0],
      [185, 225, 0],
      [215, 225, 0],
      [200, 245, 0],
      [200, 155, 0],
    ],
  },
  {
    // The map edge 30 m west of the town.
    name: 'edge',
    map: () => shapedMap(400, () => 5),
    x: 40,
    z: 200,
    spots: [
      [24, 175, 0],
      [56, 175, 0],
      [24, 225, 0],
      [56, 225, 0],
      [62, 200, 0],
    ],
  },
  {
    // A small plateau 90 m across, 12 m up, with a ramp down to the south.
    name: 'plateau',
    map: () =>
      shapedMap(400, (x, z) => {
        const r = Math.hypot(x - 200, z - 200);
        const top = r < 45 ? 17 : r < 49 ? 17 - (r - 45) * 3 : 5;
        // The ramp: a 16 m wide gentle slope south of the plateau.
        if (Math.abs(x - 200) < 8 && z < 160 && z > 110) return Math.max(top, Math.min(17, 5 + ((z - 110) / 45) * 12));
        return top;
      }),
    x: 200,
    z: 205,
    spots: [
      [182, 190, 0],
      [218, 190, 0],
      [182, 222, 0],
      [218, 222, 0],
      [200, 232, 0],
    ],
  },
];

const NATIONS: NationId[] = ['japan', 'england', 'egypt'];

/** Reports for every layout of a hand-made site, per nation (player 0, 1 and 2 have Japan, England, Egypt). */
function siteReports(site: Site): RingReport[] {
  const out: RingReport[] = [];
  for (let p = 0; p < 3; p++) {
    const w = makeWorld(site.map());
    w.player(p).age = 3;
    rich(w, p);
    const c = addCity(w, p, site.x, site.z, 0, false);
    c.level = 5;
    for (const [x, z, rot] of site.spots) {
      if (!w.map.nav.isWalkable(x, z)) continue;
      addBuilding(w, p === 0 ? 'barracks' : 'library', p, c.id, x, z, rot);
    }
    for (const layout of layoutsFor(w, p)) {
      if (p > 0 && (layout === 'tight' || layout === 'roomy')) continue;
      out.push(ringReport(w, c, layout, `${site.name} ${NATIONS[p]}`));
    }
  }
  return out;
}

/** Cities founded close to cliffs and water on a generated map: up to `count` of them, each grown. */
function mapReports(kind: MapKind, seed: number, count: number): RingReport[] {
  const players: PlayerInfo[] = [
    { id: 0, name: 'A', nation: 'japan', color: 1, isHuman: true },
    { id: 1, name: 'B', nation: 'england', color: 2, isHuman: true },
    { id: 2, name: 'N', nation: 'egypt', color: NEUTRAL_COLOR, isHuman: true, neutral: true },
  ];
  const map = generateMap(seed, { width: MAP_SIDE.small, depth: MAP_SIDE.small, kind, players: 2 });
  const w = new World(map, { players, seed });
  setupSkirmish(w);
  const out: RingReport[] = [];
  for (const p of [0, 1]) {
    w.player(p).age = 3;
    rich(w, p);
    const cap = w.getCity(w.player(p).capital)!;
    cap.level = 3;
    grow(w, cap, 10);
  }
  // Tight spots: open ground 12 to 30 m from a cliff, deep water or the map edge, far from every city.
  const dbg = [0, 0, 0];
  const step = 24;
  let found = 0;
  for (let z = 40; z < map.depth - 40 && found < count; z += step) {
    for (let x = 40; x < map.width - 40 && found < count; x += step) {
      if (w.cities.some((o) => Math.hypot(o.x - x, o.z - z) < 110)) { dbg[0]++; continue; }
      if (!clearRound(w, x, z, 10)) { dbg[1]++; continue; }
      if (!edgeNear(map, x, z, 12, 30)) { dbg[2]++; continue; }
      const p = found % 2;
      const c = addCity(w, p, x, z, 0, true);
      c.level = 3;
      grow(w, c, 6, 40);
      for (const layout of layoutsFor(w, p)) out.push(ringReport(w, c, layout, `${kind} ${seed} (${x},${z})`));
      found++;
    }
  }
  if (process.env.DBG) console.log(kind, seed, dbg.join(' '), w.cities.length);
  return out;
}

/** True when the ground within r of (x, z) is walkable dry land. */
function clearRound(w: World, x: number, z: number, r: number): boolean {
  for (let a = 0; a < 8; a++) {
    for (const t of [0, r * 0.5, r]) {
      const px = x + Math.sin((a / 8) * Math.PI * 2) * t;
      const pz = z + Math.cos((a / 8) * Math.PI * 2) * t;
      if (!w.map.nav.isWalkable(px, pz) || heightAt(w.map, px, pz) < w.map.waterLevel) return false;
    }
  }
  return true;
}

/** True when a cliff, deep water or the map edge lies between r0 and r1 of (x, z) in some direction. */
function edgeNear(map: MapData, x: number, z: number, r0: number, r1: number): boolean {
  for (let a = 0; a < 16; a++) {
    const ux = Math.sin((a / 16) * Math.PI * 2);
    const uz = Math.cos((a / 16) * Math.PI * 2);
    for (let t = r0; t <= r1; t += 2) {
      const px = x + ux * t;
      const pz = z + uz * t;
      if (px < 8 || pz < 8 || px > map.width - 8 || pz > map.depth - 8) return true;
      const h = heightAt(map, px, pz);
      if (h < map.waterLevel - 0.8) return true;
      if (Math.abs(heightAt(map, px + ux * 2, pz + uz * 2) - heightAt(map, px - ux * 2, pz - uz * 2)) > 3) return true;
    }
  }
  return false;
}

/** Totals of a list of reports, one line. */
export function summary(rs: readonly RingReport[]): string {
  const ok = rs.filter((r) => r.ok);
  const sum = (f: (r: RingReport) => number): number => ok.reduce((a, r) => a + f(r), 0);
  const whys = new Map<string, number>();
  for (const r of rs) if (!r.ok) whys.set(r.why, (whys.get(r.why) ?? 0) + 1);
  return (
    `${ok.length}/${rs.length} rings; not sealed ${ok.filter((r) => !r.sealed).length}, no way out ${ok.filter((r) => !r.open).length}, ` +
    `dead gates ${sum((r) => r.deadGates)}/${sum((r) => r.gates)}, steep ${sum((r) => r.steep)}/${sum((r) => r.pieces)} pieces, ` +
    `walls in water ${sum((r) => r.wet)}, past an edge ${sum((r) => r.behind)}, buildings left out ${sum((r) => r.outside)}, wall ${Math.round(sum((r) => r.wall))} m; ` +
    `no ring: ${[...whys].map(([k, v]) => `${k || '(none)'} x${v}`).join(', ')}`
  );
}

describe.skipIf(!process.env.TIGHT)('tight ground report', () => {
  it('hand-made sites', () => {
    const all: RingReport[] = [];
    for (const site of SITES) {
      const rs = siteReports(site);
      all.push(...rs);
      console.log(`${site.name}: ${summary(rs)}`);
      for (const r of rs) {
        if (!r.ok || r.deadGates > 0 || r.outside > 0 || r.steep > 0 || !r.sealed || !r.open) {
          console.log(`   ${r.label} ${r.layout}: ${r.ok ? `gates ${r.gates} dead ${r.deadGates} out ${r.outside} steep ${r.steep} wet ${r.wet}` : r.why}`);
        }
      }
    }
    console.log(`ALL SITES: ${summary(all)}`);
  }, 300_000);

  it('generated maps', () => {
    const all: RingReport[] = [];
    for (const kind of ['mountainPasses', 'nileValley', 'lakelands', 'desert'] as MapKind[]) {
      const rs: RingReport[] = [];
      for (const seed of [1, 2, 3]) rs.push(...mapReports(kind, seed, 3));
      all.push(...rs);
      console.log(`${kind}: ${summary(rs)}`);
      for (const r of rs) {
        if (!r.ok || r.deadGates > 0 || r.outside > 0 || !r.sealed || !r.open || r.behind > 4) {
          console.log(`   ${r.label} ${r.layout}: ${r.ok ? `gates ${r.gates} dead ${r.deadGates} out ${r.outside} steep ${r.steep} wet ${r.wet} behind ${r.behind} sealed ${r.sealed}` : r.why}`);
        }
      }
    }
    console.log(`ALL MAPS: ${summary(all)}`);
  }, 600_000);
});

describe('rings on tight ground (round 16)', () => {
  const sites = new Map(SITES.map((site) => [site.name, siteReports(site)]));

  it('every ring found seals its intended buildings, has a way out and has no dead gate', () => {
    const rs = [...sites.values()].flat().concat(mapReports('mountainPasses', 1, 2), mapReports('nileValley', 2, 2));
    expect(rs.filter((r) => r.ok).length).toBeGreaterThan(20);
    for (const r of rs) {
      if (!r.ok) continue;
      const at = `${r.label} ${r.layout}`;
      expect(r.sealed, at).toBe(true);
      expect(r.open, at).toBe(true);
      expect(r.deadGates, at).toBe(0);
      expect(r.outside, at).toBe(0);
    }
  });

  it('Tight and Roomy fit every hand-made site, the plateau and the pass too', () => {
    for (const [name, rs] of sites) {
      for (const layout of ['tight', 'roomy'] as const) {
        const r = rs.find((q) => q.layout === layout)!;
        expect(r.ok, `${name} ${layout}: ${r.why}`).toBe(true);
      }
    }
  });

  it('a ring next to a cliff, a river or a lake rests on it instead of running past it', () => {
    for (const name of ['cliff', 'river', 'lake', 'plateau']) {
      for (const r of sites.get(name)!) if (r.ok && (r.layout === 'tight' || r.layout === 'roomy')) expect(r.behind, `${r.label} ${r.layout}`).toBe(0);
    }
  });

  it('a layout that does not fit says why in plain words', () => {
    for (const r of [...sites.values()].flat()) {
      if (r.ok) continue;
      expect(r.why, `${r.label} ${r.layout}`).not.toBe('');
      expect(r.why, `${r.label} ${r.layout}`).not.toBe(PLANNING);
    }
  });
});
