// Fortify (docs/TECH.md section 23.3): the planner, specials and their terrain tests, placing a ring,
// gates on the nav grid, upgrades, the wall limit, upkeep, border walls and the signal chain.

import { describe, expect, it } from 'vitest';
import { towerShotCues } from '../../src/audio/siegeCues';
import { projectileOf } from '../../src/render/effects/weapons';
import { structureShots } from '../../src/sim/combat/structureFire';
import { ofKind as combatEvents, run } from './combatHelpers';
import { BUILDINGS, type BuildingTypeId } from '../../src/data/buildings';
import {
  BATTERY_SPACING,
  FORT_STYLES,
  type FortLayout,
  GATES,
  MAX_SEGMENT,
  RENKAKU_PALACE,
  STANDALONE,
  STEP_INTEGRITY,
  UPGRADE_SHARE,
  UPKEEP_PER_100M,
  UPKEEP_PER_TOWER,
  WALL_LIMIT,
} from '../../src/data/forts';
import { RESOURCES, type Cost } from '../../src/data/resources';
import { planFarmSlots } from '../../src/sim/cities';
import { transferBuilding } from '../../src/sim/economy/ownership';
import { builderCapFor } from '../../src/sim/economy/work';
import { rectDistance, rectsOverlap } from '../../src/sim/cities/geometry';
import {
  applyFortCommand,
  borderWallOffer,
  chainOf,
  fortifyOffers,
  planFortify,
  stepForts,
  upgradeOffer,
  type FortifyOffer,
  type FortPlan,
} from '../../src/sim/forts';
import { floodPlan } from '../../src/sim/forts/flood';
import { planDrafts } from '../../src/sim/forts/plan';
import { razeBuilding } from '../../src/sim/structures';
import type { Building, City, SimEvent } from '../../src/sim/types';
import { SIM_DT, type World } from '../../src/sim/World';
import { stepEarthworks, syncEarthworks, takeRaisedGround } from '../../src/sim/forts/earthwork';
import { addBuilding, addCity, flat, fortTicks, makeWorld, ofKind, rich, shapedMap } from './fortsHelpers';

const PIECES = new Set<BuildingTypeId>(['wall', 'gate', 'tower']);
const piecesOf = (w: World, city: number): Building[] => w.buildings.filter((b) => b.city === city && PIECES.has(b.type));

function eventsOf<K extends SimEvent['kind']>(w: World, kind: K, after = 0): Extract<SimEvent, { kind: K }>[] {
  const out: Extract<SimEvent, { kind: K }>[] = [];
  w.events.forEachSince(after, (e) => {
    if (e.kind === kind) out.push(e as Extract<SimEvent, { kind: K }>);
  });
  return out;
}

/**
 * The Fortify offers once every plan they ask for is made (TECH 31: fortifyOffers shows estimates while
 * the plans are made in slices).
 */
function readyOffers(w: World, city: number): FortifyOffer[] {
  for (const o of fortifyOffers(w, city)) if (o.pending === true) planFortify(w, city, o.layout);
  return fortifyOffers(w, city);
}

/** A city at (x, z) with a few buildings placed clear of each other, then its farm slots. */
function town(w: World, owner: number, x: number, z: number): City {
  const c = addCity(w, owner, x, z, 0, false);
  addBuilding(w, 'barracks', owner, c.id, x + 18, z - 4);
  addBuilding(w, 'market', owner, c.id, x - 16, z - 6);
  addBuilding(w, 'library', owner, c.id, x + 2, z - 20);
  c.farmSlots = planFarmSlots(w, c);
  return c;
}

/** The pieces of a plan seal the city: with gates shut the inside never reaches the outside, with them open it does. */
function checkSealed(w: World, c: City, plan: FortPlan): void {
  const th = w.getBuilding(c.townHall)!;
  const door = { x: th.x + Math.sin(th.rot) * (th.d * 0.5 + 2.5), z: th.z + Math.cos(th.rot) * (th.d * 0.5 + 2.5) };
  const drafts = planDrafts(plan)!;
  // A spot in front of every normal building is inside.
  const probes = w.buildings
    .filter((b) => b.city === c.id && BUILDINGS[b.type].kind === 'normal' && b.type !== 'farm')
    .map((b) => ({ x: b.x + Math.sin(b.rot) * (b.d * 0.5 + 1.5), z: b.z + Math.cos(b.rot) * (b.d * 0.5 + 1.5) }));
  const shut = floodPlan(w.map.nav, drafts, door, probes, true);
  expect(shut.out).toBe(false);
  expect(shut.probes.every((p) => p)).toBe(true);
  const open = floodPlan(w.map.nav, drafts, door, probes, false);
  expect(open.out).toBe(true);
  expect(open.gates.every((g) => g)).toBe(true);
}

/** No piece overlaps a building, a deposit or a farm (free slots are planned again on placing). */
function checkClear(w: World, plan: FortPlan): void {
  for (const p of plan.pieces) {
    expect(p.x).toBeGreaterThan(0);
    expect(p.z).toBeGreaterThan(0);
    expect(p.x).toBeLessThan(w.map.width);
    expect(p.z).toBeLessThan(w.map.depth);
    if (p.type === 'wall') expect(p.w).toBeLessThanOrEqual(MAX_SEGMENT + 1e-6);
    for (const b of w.buildings) {
      expect(rectsOverlap(p.x, p.z, p.w / 2, p.d / 2, p.rot, b.x, b.z, b.w / 2, b.d / 2, b.rot, 0)).toBe(false);
    }
    for (const d of w.map.deposits) expect(rectDistance(d.x, d.z, p.x, p.z, p.w / 2, p.d / 2, p.rot)).toBeGreaterThan(d.radius);
  }
}

const spend = (before: Record<string, number>, after: Record<string, number>): Cost => {
  const c: Cost = {};
  for (const r of RESOURCES) if (Math.abs(before[r]! - after[r]!) > 1e-6) c[r] = Math.round((before[r]! - after[r]!) * 1000) / 1000;
  return c;
};

describe('planner', () => {
  it('rings the city with the right gate counts, sealed but for its gates, clear of everything', () => {
    for (const [owner, age] of [
      [0, 1],
      [0, 3],
      [1, 3],
      [2, 1],
    ] as const) {
      const w = makeWorld(flat(400));
      w.player(owner).age = age;
      const c = town(w, owner, 150, 220);
      w.map.deposits.push({ id: 0, kind: 'stone', x: 150, z: 250, radius: 4 });
      for (const layout of ['tight', 'roomy'] as const) {
        const plan = planFortify(w, c.id, layout);
        expect(plan, `${owner} ${age} ${layout}`).not.toBeNull();
        expect(plan!.gates).toBeGreaterThanOrEqual(GATES[layout].min);
        expect(plan!.gates).toBeLessThanOrEqual(GATES[layout].max);
        expect(plan!.towers).toBeGreaterThan(2);
        expect(plan!.pieces.length).toBe(plan!.towers + plan!.gates + plan!.pieces.filter((p) => p.type === 'wall').length);
        checkSealed(w, c, plan!);
        checkClear(w, plan!);
        // Gates and towers face out (their front looks away from the city).
        for (const p of plan!.pieces) {
          if (p.type === 'wall') continue;
          expect(Math.sin(p.rot) * (p.x - 150) + Math.cos(p.rot) * (p.z - 220)).toBeGreaterThan(0);
        }
      }
      const tight = planFortify(w, c.id, 'tight')!;
      const roomy = planFortify(w, c.id, 'roomy')!;
      expect(tight.wallLength).toBeLessThan(roomy.wallLength);
    }
  });

  it('prices a plan from the style: meters, towers and gates; build time counts towers and gates as 12 m', () => {
    const w = makeWorld(flat(400));
    const c = town(w, 1, 200, 200);
    const plan = planFortify(w, c.id, 'tight')!;
    const st = FORT_STYLES.england[0]!;
    const want = (r: 'timber' | 'stone'): number =>
      Math.round((st.costPerMeter[r] ?? 0) * plan.wallLength + (st.towerCost[r] ?? 0) * plan.towers + (st.gateCost[r] ?? 0) * plan.gates);
    expect(Math.abs((plan.cost.timber ?? 0) - want('timber'))).toBeLessThanOrEqual(1);
    expect(Math.abs((plan.cost.stone ?? 0) - want('stone'))).toBeLessThanOrEqual(1);
    expect(plan.buildTime).toBeCloseTo(st.buildPerMeter * (plan.wallLength + 12 * (plan.towers + plan.gates)), 0);
    // Towers and gates come first in the list (citizens build them first).
    const firstWall = plan.pieces.findIndex((p) => p.type === 'wall');
    expect(plan.pieces.slice(firstWall).every((p) => p.type === 'wall')).toBe(true);
  });

  it('keeps a full crew on the faster Medieval castle walls and finishes the planned ring', () => {
    const w = makeWorld(flat());
    const c = addCity(w, 1, 200, 200);
    w.player(1).age = 3;
    rich(w, 1);
    for (let i = 0; i < 8; i++) w.spawnSquad(1, 'en_citizen', { x: 193 + 2 * i, z: 209 }, 0);
    const plan = planFortify(w, c.id, 'tight')!;
    applyFortCommand(w, { kind: 'fortify', player: 1, city: c.id, layout: 'tight' });
    const pieces = piecesOf(w, c.id);
    expect(pieces.length).toBeGreaterThan(0);
    expect(pieces.reduce((sum, b) => sum + b.fort!.buildTime, 0)).toBeCloseTo(plan.buildTime);
    for (const b of pieces) {
      expect(b.fort!.buildTime).toBeCloseTo(b.type === 'wall' ? 3 * b.w : 36);
      if (b.type !== 'wall') expect(builderCapFor(b)).toBe(4);
    }
    // This eight-citizen ring took 100 seconds before the reduction, including walking.
    for (let i = 0; i < 85 / SIM_DT && pieces.some(b => b.state === 'site'); i++) w.step();
    expect(pieces.every(b => b.state === 'done')).toBe(true);
  });

  it('puts gates toward other own cities', () => {
    const w = makeWorld(flat(500));
    const a = town(w, 0, 150, 250);
    addCity(w, 0, 380, 250);
    const plan = planFortify(w, a.id, 'tight')!;
    const east = plan.pieces.filter((p) => p.type === 'gate' && p.x > 165);
    expect(east.length).toBeGreaterThan(0);
  });

  it('is deterministic and cached', () => {
    const w1 = makeWorld(flat(400));
    const w2 = makeWorld(flat(400));
    const c1 = town(w1, 0, 160, 200);
    const c2 = town(w2, 0, 160, 200);
    const p1 = planFortify(w1, c1.id, 'roomy')!;
    const p2 = planFortify(w2, c2.id, 'roomy')!;
    expect(JSON.stringify(p1)).toBe(JSON.stringify(p2));
    expect(planFortify(w1, c1.id, 'roomy')).toBe(p1);
  });
});

describe('specials', () => {
  const offer = (w: World, c: City, layout: string) => readyOffers(w, c.id).find((o) => o.layout === layout)!;

  it('are offered only when the terrain fits', () => {
    const w = makeWorld(flat(400));
    w.player(0).age = 3;
    w.player(1).age = 3;
    w.player(2).age = 3;
    const jp = addCity(w, 0, 100, 100);
    const en = addCity(w, 1, 300, 100);
    const eg = addCity(w, 2, 100, 300);
    expect(fortifyOffers(w, jp.id).map((o) => o.layout)).toEqual(['tight', 'roomy', 'teikaku', 'renkaku']);
    expect(fortifyOffers(w, eg.id).map((o) => o.layout)).toEqual(['tight', 'roomy', 'cataract']);
    expect(offer(w, jp, 'teikaku').problem).toBe('Needs a cliff or river edge');
    expect(offer(w, jp, 'teikaku').plan).toBeNull();
    expect(offer(w, jp, 'renkaku').plan?.earthwork).toBeDefined();
    expect(offer(w, eg, 'cataract').problem).toBe('Needs nearby water');
    // Castle-and-Town needs no terrain, only the Medieval Age. Before its plan is made the menu prices it
    // by the estimate and says so; a special whose terrain test fails asks for no plan.
    w.player(1).age = 3;
    const quick = fortifyOffers(w, en.id).find((o) => o.layout === 'castleTown')!;
    expect(quick.pending).toBe(true);
    expect(quick.plan).toBeNull();
    expect(quick.estimate).not.toBeNull();
    expect(fortifyOffers(w, jp.id).find((o) => o.layout === 'teikaku')!.pending).toBe(false);
    expect(offer(w, en, 'castleTown').plan).not.toBeNull();
    expect(offer(w, en, 'castleTown').pending).toBe(false);
    w.player(1).age = 2;
    expect(offer(w, en, 'castleTown').problem).toBe('Needs the Medieval Age');
  });

  it('Teikaku backs onto a river edge with less wall than Roomy', () => {
    const w = makeWorld(shapedMap(400, (x) => (x > 160 && x < 185 ? -1 : 5)));
    w.player(0).age = 3;
    const c = addCity(w, 0, 120, 200);
    const tk = planFortify(w, c.id, 'teikaku');
    const roomy = planFortify(w, c.id, 'roomy')!;
    expect(tk).not.toBeNull();
    expect(tk!.wallLength).toBeLessThan(roomy.wallLength);
    expect(tk!.pieces.length).toBeLessThan(roomy.pieces.length);
    // Nothing stands in the river; the ring reaches the bank.
    expect(tk!.pieces.every((p) => p.x < 161)).toBe(true);
    expect(Math.max(...tk!.pieces.map((p) => p.x))).toBeGreaterThan(150);
    checkSealed(w, c, tk!);
    // Too early for a Medieval special: the plan shows, greyed.
    w.player(0).age = 2;
    const early = readyOffers(w, c.id).find((o) => o.layout === 'teikaku')!;
    expect(early.problem).toBe('Needs the Medieval Age');
    expect(early.plan).not.toBeNull();
  });

  it('Teikaku also uses a cliff', () => {
    const w = makeWorld(shapedMap(400, (x) => (x < 160 ? 5 : x < 164 ? 5 + (x - 160) * 5 : 25)));
    w.player(0).age = 3;
    const c = addCity(w, 0, 115, 200);
    const tk = planFortify(w, c.id, 'teikaku');
    expect(tk).not.toBeNull();
    checkSealed(w, c, tk!);
  });

  it('builds a Japanese palace with discounted walls at the capital from Classical onward', () => {
    const w = makeWorld(flat());
    const c = addCity(w,0,100,100), second = addCity(w,0,300,300);
    const hall = w.getBuilding(c.townHall)!;
    const ps = w.player(0);
    rich(w,0,1000);
    expect(offer(w,c,'renkaku').problem).toBe('Needs the Classical Age');
    ps.age = 2;
    expect(offer(w,second,'renkaku').problem).toBe('Needs the Medieval Age');
    const plan = offer(w,c,'renkaku').plan!;
    expect(plan.palace).toBe(true);
    expect(plan.pieces.length).toBeGreaterThan(0);
    expect(plan.cost).toEqual({timber:80,stone:100});
    const order = () => applyFortCommand(w,{kind:'fortify',player:0,city:c.id,layout:'renkaku'});
    const base = hall.maxIntegrity;
    hall.integrity = base * .5;
    order();
    order();
    expect(ps.resources).toMatchObject({timber:920,stone:900});
    expect(hall.palace).toBe(true);
    expect(hall.maxIntegrity).toBe(base+RENKAKU_PALACE.integrity);
    expect(hall.integrity).toBe(hall.maxIntegrity*.5);
    const pieces = piecesOf(w,c.id);
    expect(pieces.reduce((n,b)=>n+b.fort!.buildTime,0)).toBeCloseTo(plan.buildTime);
    for (const r of ['timber','stone'] as const) {
      expect(pieces.reduce((n,b)=>n+(b.fort!.paid[r] ?? 0),0)).toBeCloseTo(RENKAKU_PALACE.walls.cost[r]);
    }
    transferBuilding(w,hall,1);
    expect(hall.palace).toBeUndefined();
    expect(hall.integrity).toBe(base*.5);
  });

  it('adds the palace to a fortified capital without replacing or charging for its old walls', () => {
    const w = makeWorld(flat()), c = addCity(w,0,200,200);
    w.player(0).age = 3;
    rich(w,0);
    applyFortCommand(w,{kind:'fortify',player:0,city:c.id,layout:'tight'});
    const first = piecesOf(w,c.id);
    expect(first.length).toBeGreaterThan(0);
    expect(offer(w,c,'renkaku').plan).toMatchObject({cost:RENKAKU_PALACE.cost,pieces:[]});
    applyFortCommand(w,{kind:'fortify',player:0,city:c.id,layout:'renkaku'});
    expect(w.getBuilding(c.townHall)!.palace).toBe(true);
    expect(c.fortLayout).toBe('tight');
    expect(piecesOf(w,c.id)).toEqual(first);
  });

  it('Renkaku strings 2 or 3 enclosures along a ridge', () => {
    const w = makeWorld(shapedMap(400, (_x, z) => 5 + 12 * Math.max(0, 1 - Math.abs(z - 200) / 40)));
    w.player(0).age = 3;
    const c = addCity(w, 0, 200, 200);
    const rk = planFortify(w, c.id, 'renkaku');
    expect(rk).not.toBeNull();
    // Cross walls each have a gate; the outer ring has its own.
    expect(rk!.gates).toBeGreaterThanOrEqual(GATES.tight.min + 1);
    // Long along the ridge (x), narrow across it (z).
    const xs = rk!.pieces.map((p) => p.x);
    const zs = rk!.pieces.map((p) => p.z);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(1.5 * (Math.max(...zs) - Math.min(...zs)));
    checkSealed(w, c, rk!);
  });

  it('builds a single approach on a flat riverbank as workers make progress', () => {
    const bank = () => shapedMap(400, x => x > 280 ? -1 : 5);
    const w = makeWorld(bank());
    const c = addCity(w, 2, 200, 200);
    c.level = 3;
    rich(w, 2);
    const plan = planFortify(w, c.id, 'cataract')!;
    expect(plan, offer(w, c, 'cataract').problem ?? '').not.toBeNull();
    expect(plan.earthwork).toBeDefined();
    expect(plan.gates).toBe(1);
    checkSealed(w, c, plan);
    expect(c.earthwork).toBeUndefined();
    const center = (200 / w.map.heightRes) * (w.map.hw + 1);
    applyFortCommand(w, { kind: 'fortify', player: 2, city: c.id, layout: 'cataract' });
    stepEarthworks(w);
    expect(w.map.heights[center]).toBe(5);
    expect(takeRaisedGround(w)).toBeUndefined();
    const parts = piecesOf(w, c.id);
    parts[0]!.progress = 6;
    stepEarthworks(w);
    expect(w.map.heights[center]).toBeGreaterThan(5);
    for (const p of parts) p.state = 'done';
    stepEarthworks(w);
    expect(w.map.heights[center]).toBe(9.5);
    expect(takeRaisedGround(w)).toContain(center);
    expect(w.map.heights[center + 100 / w.map.heightRes]).toBe(-1);
    const guest = makeWorld(bank());
    addCity(guest, 2, 200, 200).earthwork = { ...c.earthwork! };
    syncEarthworks(guest);
    syncEarthworks(guest);
    expect(guest.map.heights).toEqual(w.map.heights);
  });

  it('Cataract follows a hilltop and runs spur walls down to the water', () => {
    const w = makeWorld(shapedMap(400, (x, z) => (x > 280 ? -1 : 5 + 10 * Math.max(0, 1 - Math.hypot(x - 200, z - 200) / 70))));
    const c = addCity(w, 2, 200, 200);
    c.level = 3;
    const ct = planFortify(w, c.id, 'cataract');
    expect(ct).not.toBeNull();
    const tight = planFortify(w, c.id, 'tight')!;
    const reach = Math.max(...tight.pieces.map((p) => Math.hypot(p.x - 200, p.z - 200)));
    // Spur pieces run far beyond the ring toward the lake on the east.
    expect(ct!.pieces.some((p) => p.type === 'wall' && p.x > 200 + reach + 20)).toBe(true);
    checkSealed(w, c, ct!);
  });

  it('Castle-and-Town puts a keep with a gate into a Roomy ring', () => {
    const w = makeWorld(flat(400));
    w.player(1).age = 3;
    const c = addCity(w, 1, 200, 200);
    const ct = planFortify(w, c.id, 'castleTown')!;
    const roomy = planFortify(w, c.id, 'roomy')!;
    expect(ct.gates).toBeGreaterThan(roomy.gates);
    expect(ct.towers).toBeGreaterThan(roomy.towers);
    checkSealed(w, c, ct);
  });
});

describe('fortify', () => {
  it('pays and places every piece as a site that blocks at once (gates do not)', () => {
    const w = makeWorld(flat(400));
    const c = town(w, 0, 150, 200);
    rich(w, 0);
    const plan = planFortify(w, c.id, 'tight')!;
    // Cells a gate holds stay open: a short wall beside a gate may have its centre in one.
    const gateCells = new Set<number>();
    for (const d of planDrafts(plan)!) if (d.type === 'gate') for (const i of d.seal) gateCells.add(i);
    const before = { ...w.player(0).resources };
    const seq = w.events.lastSeq;
    applyFortCommand(w, { kind: 'fortify', player: 0, city: c.id, layout: 'tight' });
    expect(spend(before, w.player(0).resources)).toEqual(plan.cost);
    const pieces = piecesOf(w, c.id);
    expect(pieces.length).toBe(plan.pieces.length);
    const st = FORT_STYLES.japan[0]!;
    for (const b of pieces) {
      expect(b.state).toBe('site');
      expect(b.owner).toBe(0);
      expect(b.fort).not.toBeNull();
      expect(b.fort!.layout).toBe('tight');
      expect(b.fort!.material).toBe(st.material);
      expect(b.era).toBe(1);
      expect(b.integrity).toBeCloseTo(b.maxIntegrity * 0.1, 6);
      if (b.type === 'wall') {
        expect(b.maxIntegrity).toBe(Math.round(st.integrityPerMeter * b.w));
        expect(b.d).toBe(st.wallThickness);
        expect(b.fort!.buildTime).toBeCloseTo(st.buildPerMeter * b.w, 6);
      }
      if (b.type === 'tower') {
        expect(b.maxIntegrity).toBe(st.towerIntegrity);
        expect(b.fort!.weapon).toBeNull();
      }
      const nav = w.map.nav;
      const blocked = !nav.isWalkable(b.x, b.z);
      if (b.type !== 'gate' && gateCells.has(nav.index(nav.cellX(b.x), nav.cellZ(b.z)))) continue;
      expect(blocked, `${b.type} ${b.w.toFixed(2)} at ${b.x.toFixed(1)},${b.z.toFixed(1)}`).toBe(b.type !== 'gate');
    }
    expect(c.fortLayout).toBe('tight');
    expect(c.fortEra).toBe(1);
    const ev = eventsOf(w, 'fortifyPlaced', seq);
    expect(ev.length).toBe(1);
    expect(ev[0]!.pieces).toBe(pieces.length);
    // No free farm slot lies under a piece.
    for (const s of c.farmSlots) {
      if (s.building !== -1) continue;
      for (const b of pieces) expect(rectsOverlap(s.x, s.z, 7, 7, s.rot, b.x, b.z, b.w / 2, b.d / 2, b.rot, 0)).toBe(false);
    }
  });

  it('refuses without the price, a second ring, or someone else\'s city', () => {
    const w = makeWorld(flat(400));
    const c = town(w, 0, 150, 200);
    w.player(0).resources.timber = 10;
    let seq = w.events.lastSeq;
    applyFortCommand(w, { kind: 'fortify', player: 0, city: c.id, layout: 'tight' });
    expect(eventsOf(w, 'refused', seq).map((e) => e.reason)).toEqual(['Not enough Timber']);
    expect(piecesOf(w, c.id).length).toBe(0);
    rich(w, 0);
    applyFortCommand(w, { kind: 'fortify', player: 1, city: c.id, layout: 'tight' });
    applyFortCommand(w, { kind: 'fortify', player: 0, city: c.id, layout: 'tight' });
    seq = w.events.lastSeq;
    applyFortCommand(w, { kind: 'fortify', player: 0, city: c.id, layout: 'tight' });
    expect(eventsOf(w, 'refused', seq).map((e) => e.reason)).toEqual(['Already fortified']);
    // A walled city plans only the ring it may still grow into.
    for (const o of readyOffers(w, c.id)) {
      if (o.layout === 'roomy') continue;
      if (o.layout === 'renkaku') {
        expect(o.problem).toBe('Needs the Classical Age');
        expect(o.plan?.pieces).toEqual([]);
        continue;
      }
      expect(o.problem, o.layout).toBe('Already fortified');
      expect(o.plan, o.layout).toBeNull();
    }
  });

  it('grows Tight into Roomy: the old ring stays as the inner ring and only the outer one is paid', () => {
    const w = makeWorld(flat(400));
    const c = town(w, 0, 150, 200);
    c.level = 5;
    rich(w, 0);
    applyFortCommand(w, { kind: 'fortify', player: 0, city: c.id, layout: 'tight' });
    const inner = piecesOf(w, c.id).map((b) => b.id);
    const ring = w.getBuilding(inner[0]!)!.fort!.ring;
    const roomy = readyOffers(w, c.id).find((o) => o.layout === 'roomy')!;
    expect(roomy.problem).toBeNull();
    const before = { ...w.player(0).resources };
    applyFortCommand(w, { kind: 'fortify', player: 0, city: c.id, layout: 'roomy' });
    expect(spend(before, w.player(0).resources)).toEqual(roomy.plan!.cost);
    const all = piecesOf(w, c.id);
    expect(all.length).toBe(inner.length + roomy.plan!.pieces.length);
    for (const id of inner) expect(w.getBuilding(id)!.fort!.ring).toBe(ring);
    expect(new Set(all.map((b) => b.fort!.ring)).size).toBe(2);
    expect(c.fortLayout).toBe('roomy');
    // The new ring keeps clear of the old one.
    const outer = all.filter((b) => b.fort!.ring !== ring);
    for (const o of outer) {
      for (const id of inner) {
        const b = w.getBuilding(id)!;
        expect(rectsOverlap(o.x, o.z, o.w / 2, o.d / 2, o.rot, b.x, b.z, b.w / 2, b.d / 2, b.rot, 0)).toBe(false);
      }
    }
  });

  it('respects the wall limit of the city level', () => {
    const w = makeWorld(flat(500));
    const c = addCity(w, 0, 250, 250, 0, false);
    addBuilding(w, 'barracks', 0, c.id, 290, 250);
    addBuilding(w, 'market', 0, c.id, 210, 250);
    addBuilding(w, 'library', 0, c.id, 250, 290);
    addBuilding(w, 'temple', 0, c.id, 250, 210);
    rich(w, 0);
    const roomy = (): { problem: string | null; plan: FortPlan | null } => readyOffers(w, c.id).find((o) => o.layout === 'roomy')!;
    expect(roomy().plan!.wallLength).toBeGreaterThan(WALL_LIMIT[1]!);
    expect(roomy().problem).toBe('Wall limit reached');
    const seq = w.events.lastSeq;
    applyFortCommand(w, { kind: 'fortify', player: 0, city: c.id, layout: 'roomy' });
    expect(eventsOf(w, 'refused', seq).map((e) => e.reason)).toEqual(['Wall limit reached']);
    c.level = 5;
    if (roomy().plan!.wallLength <= WALL_LIMIT[5]!) expect(roomy().problem).toBeNull();
  });
});

/** Finish every piece of a city (as citizens would) and let forts see it. */
function finishAll(w: World, city: number): void {
  for (const b of piecesOf(w, city)) {
    b.state = 'done';
    b.integrity = b.maxIntegrity;
  }
  fortTicks(w, 1, stepForts);
}

describe('gates', () => {
  it('a finished gate lets its owner through and keeps an enemy out; razed, it is open to all', () => {
    const w = makeWorld(flat(400));
    const c = town(w, 0, 150, 200);
    rich(w, 0);
    applyFortCommand(w, { kind: 'fortify', player: 0, city: c.id, layout: 'tight' });
    finishAll(w, c.id);
    const nav = w.map.nav;
    const th = w.getBuilding(c.townHall)!;
    const door = { x: th.x, z: th.z + th.d * 0.5 + 2.5 };
    const far = { x: 360, z: 40 };
    const reach = (mover: number, from: { x: number; z: number }, to: { x: number; z: number }): boolean => {
      nav.mover = mover;
      const path = nav.findPath(from, to);
      nav.mover = -1;
      const end = path?.[path.length - 1];
      return end !== undefined && Math.hypot(end.x - to.x, end.z - to.z) < 3;
    };
    expect(reach(0, door, far)).toBe(true);
    expect(reach(0, far, door)).toBe(true);
    expect(reach(1, far, door)).toBe(false);
    expect(reach(1, door, far)).toBe(false);
    for (const g of piecesOf(w, c.id).filter((b) => b.type === 'gate')) {
      const i = nav.index(nav.cellX(g.x), nav.cellZ(g.z));
      expect(nav.gateOwner(i)).toBe(0);
    }
    // Raze one gate: the enemy walks in.
    const gate = piecesOf(w, c.id).find((b) => b.type === 'gate')!;
    razeBuilding(w, gate);
    fortTicks(w, 1, stepForts);
    expect(reach(1, far, door)).toBe(true);
  });

  it('a razed wall opens its stretch to everyone; rebuilt, it closes again', () => {
    const w = makeWorld(flat(400));
    const c = town(w, 0, 150, 200);
    rich(w, 0);
    applyFortCommand(w, { kind: 'fortify', player: 0, city: c.id, layout: 'tight' });
    finishAll(w, c.id);
    const nav = w.map.nav;
    const th = w.getBuilding(c.townHall)!;
    const door = { x: th.x, z: th.z + th.d * 0.5 + 2.5 };
    const far = { x: 360, z: 40 };
    const enemyIn = (): boolean => {
      nav.mover = 1;
      const path = nav.findPath(far, door);
      nav.mover = -1;
      const end = path![path!.length - 1]!;
      return Math.hypot(end.x - door.x, end.z - door.z) < 3;
    };
    expect(enemyIn()).toBe(false);
    const wall = piecesOf(w, c.id).find((b) => b.type === 'wall' && b.w > 4)!;
    razeBuilding(w, wall);
    fortTicks(w, 1, stepForts);
    expect(enemyIn()).toBe(true);
    wall.state = 'site';
    wall.integrity = 1;
    fortTicks(w, 1, stepForts);
    expect(enemyIn()).toBe(false);
  });
});

describe('world', () => {
  it('routes fort commands through World and keeps the pieces in step each tick', () => {
    const w = makeWorld(flat(400));
    const c = town(w, 0, 150, 200);
    rich(w, 0);
    w.issue({ kind: 'fortify', player: 0, city: c.id, layout: 'tight' });
    w.step();
    const pieces = piecesOf(w, c.id);
    expect(pieces.length).toBeGreaterThan(0);
    for (const b of pieces) b.state = 'done';
    w.step();
    const gate = pieces.find((b) => b.type === 'gate')!;
    const nav = w.map.nav;
    expect(nav.gateOwner(nav.index(nav.cellX(gate.x), nav.cellZ(gate.z)))).toBe(0);
    w.issue({ kind: 'placeTrap', player: 0, trap: 'spike_pit', x: 150, z: 236, host: -1 });
    w.step();
    expect(w.traps.length).toBe(1);
    // Cancelled pieces (removed) let go of their cells, and a city with no pieces left has no walls.
    for (const b of pieces) w.removeBuilding(b.id);
    w.step();
    expect(c.fortLayout).toBeNull();
    expect(nav.gateOwner(nav.index(nav.cellX(gate.x), nav.cellZ(gate.z)))).toBe(-1);
    expect(readyOffers(w, c.id).find((o) => o.layout === 'tight')!.problem).toBeNull();
  });
});

describe('rings on the nav grid', () => {
  /** Fortify, finish every piece, and test paths from far outside to the Town Hall door. */
  function walled(map: ReturnType<typeof flat>, owner: number, age: number, x: number, z: number, layout: FortLayout, far: { x: number; z: number }): void {
    const w = makeWorld(map);
    w.player(owner).age = age;
    const c = town(w, owner, x, z);
    c.level = 5;
    rich(w, owner);
    const seq = w.events.lastSeq;
    applyFortCommand(w, { kind: 'fortify', player: owner, city: c.id, layout });
    expect(eventsOf(w, 'refused', seq).map((e) => e.reason), layout).toEqual([]);
    finishAll(w, c.id);
    const nav = w.map.nav;
    const th = w.getBuilding(c.townHall)!;
    const door = { x: th.x, z: th.z + th.d * 0.5 + 2.5 };
    const reach = (mover: number): boolean => {
      nav.mover = mover;
      const path = nav.findPath(far, door);
      nav.mover = -1;
      const end = path?.[path.length - 1];
      return end !== undefined && Math.hypot(end.x - door.x, end.z - door.z) < 3;
    };
    expect(reach(owner), `${layout} owner`).toBe(true);
    expect(reach(owner === 0 ? 1 : 0), `${layout} enemy`).toBe(false);
  }

  it('Tight and Roomy rings of every style keep enemies out and let the owner in', () => {
    for (const [owner, age] of [
      [0, 1],
      [0, 3],
      [0, 5],
      [0, 7],
      [1, 1],
      [1, 3],
      [2, 1],
      [2, 5],
    ] as const) {
      for (const layout of ['tight', 'roomy'] as const) walled(flat(400), owner, age, 200, 200, layout, { x: 20, z: 20 });
    }
  });

  it('specials keep enemies out too', () => {
    walled(shapedMap(400, (x) => (x > 160 && x < 185 ? -1 : 5)), 0, 3, 110, 200, 'teikaku', { x: 20, z: 20 });
    walled(shapedMap(400, (_x, z) => 5 + 12 * Math.max(0, 1 - Math.abs(z - 200) / 40)), 0, 3, 200, 200, 'renkaku', { x: 20, z: 20 });
    walled(shapedMap(400, (x, z) => (x > 280 ? -1 : 5 + 10 * Math.max(0, 1 - Math.hypot(x - 200, z - 200) / 70))), 2, 1, 200, 200, 'cataract', { x: 20, z: 20 });
    walled(flat(400), 1, 3, 200, 200, 'castleTown', { x: 20, z: 20 });
  });

  it('Teikaku on a peninsula: water round most of the ring, walls across the neck', () => {
    const neck = (24 * Math.PI) / 180;
    const map = shapedMap(400, (x, z) => {
      const dx = x - 200;
      const dz = z - 200;
      return Math.hypot(dx, dz) < 48 || Math.abs(Math.abs(Math.atan2(dz, dx)) - Math.PI) < neck ? 5 : -1;
    });
    walled(map, 0, 3, 200, 200, 'teikaku', { x: 20, z: 200 });
  });
});

describe('upgrades', () => {
  it('keeps new walls silent, equips bows in Medieval and needs a fresh order for Gunpowder weapons', () => {
    const w = makeWorld(flat(400));
    const c = town(w, 0, 150, 200);
    rich(w, 0);
    w.player(0).age = 3;
    applyFortCommand(w, { kind: 'fortify', player: 0, city: c.id, layout: 'tight' });
    finishAll(w, c.id);
    const pieces = piecesOf(w, c.id);
    const towers = pieces.filter(b => b.type === 'tower');
    const tower = towers.reduce((a, b) => a.x > b.x ? a : b);
    const enemy = w.spawnSquad(1, 'en_billman', { x: tower.x + 24, z: tower.z }, 0);
    enemy.stance = 'holdFire';
    const attacks = (duration: number) => combatEvents(run(w, duration), 'structureShot')
      .filter(shot => pieces.some(b => b.id === shot.building));
    expect(pieces.every(b => structureShots(w, b) === 0)).toBe(true);
    expect(attacks(4)).toHaveLength(0);
    const arm = () => applyFortCommand(w, { kind: 'upgradeWalls', player: 0, city: c.id });
    const offer = upgradeOffer(w, c.id)!;
    expect(offer).toMatchObject({ armOnly: true, towerWeapon: 'arrows', problem: null });
    expect(offer.cost.stone).toBe(Math.round(FORT_STYLES.japan[1]!.towerCost.stone! * towers.length * UPGRADE_SHARE));
    const before = { ...w.player(0).resources };
    arm();
    expect(spend(before, w.player(0).resources)).toEqual(offer.cost);
    expect(upgradeOffer(w, c.id)!.problem).toBe('Walls are up to date');
    const arrows = attacks(1);
    expect(arrows.length).toBeGreaterThan(0);
    for (const shot of arrows) {
      expect(shot.weapon).toBe('tower_bow');
      expect(towerShotCues(projectileOf(shot.weapon))[0]!.sound).toBe('twang');
    }
    w.player(0).age = 4;
    expect(upgradeOffer(w, c.id)).toMatchObject({ armOnly: true, towerWeapon: 'guns', problem: null });
    expect(towers.every(b => b.fort!.weapon === 'arrows')).toBe(true);
    arm();
    expect(towers.every(b => b.fort!.weapon === 'guns')).toBe(true);
    expect(attacks(3).some(shot => shot.weapon === 'tower_gun')).toBe(true);
    expect(pieces.filter(b => b.type !== 'tower').every(b => structureShots(w, b) === 0)).toBe(true);
  });

  it('uses bows in a Medieval garrison even after taking a gun tower', () => {
    const w = makeWorld(flat());
    const c = town(w, 0, 150, 200);
    rich(w, 0);
    w.player(0).age = 4;
    w.player(1).age = 3;
    applyFortCommand(w, { kind: 'fortify', player: 0, city: c.id, layout: 'tight' });
    finishAll(w, c.id);
    applyFortCommand(w, { kind: 'upgradeWalls', player: 0, city: c.id });
    const tower = piecesOf(w, c.id).filter(b => b.type === 'tower').reduce((a, b) => a.x > b.x ? a : b);
    expect(tower.fort!.weapon).toBe('guns');
    transferBuilding(w, tower, 1);
    expect(tower.fort!.weapon).toBe('arrows');
    const fort = addBuilding(w, 'border_fort', 1, -1, tower.x + 42, tower.z);
    const enemy = w.spawnSquad(0, 'jp_yari_ashigaru', { x: tower.x + 24, z: tower.z }, 0);
    enemy.stance = 'holdFire';
    const shots = combatEvents(run(w, 3), 'structureShot');
    for (const b of [fort, tower]) {
      expect(shots.some(s => s.building === b.id)).toBe(true);
      expect(shots.filter(s => s.building === b.id).every(s => s.weapon === 'tower_bow')).toBe(true);
    }
  });

  for (const upgrade of [false, true]) {
    it(`spaces cannon batteries on a ${upgrade ? 'retrofitted' : 'new'} late ring and leaves the other towers with guns`, () => {
      const w = makeWorld(flat(400));
      const c = town(w, 0, 150, 200);
      rich(w, 0);
      if (!upgrade) w.player(0).age = 5;
      const plan = planFortify(w, c.id, 'tight')!;
      applyFortCommand(w, { kind: 'fortify', player: 0, city: c.id, layout: 'tight' });
      finishAll(w, c.id);
      const pieces = piecesOf(w, c.id);
      const towers = pieces.filter((b) => b.type === 'tower');
      expect(plan.pieces.every(p => !p.weapon)).toBe(true);
      expect(towers.every(t => t.fort!.weapon === null)).toBe(true);
      w.player(0).age = 5;
      expect(upgradeOffer(w, c.id)).toMatchObject({ armOnly: !upgrade, towerWeapon: 'cannon', problem: null });
      applyFortCommand(w, { kind: 'upgradeWalls', player: 0, city: c.id });
      for (const p of pieces) if (p.type !== 'tower') expect(p.fort!.weapon).toBeNull();
      const batteries = towers.filter((t) => t.fort!.weapon === 'cannon');
      expect(batteries.length).toBeGreaterThan(0);
      expect(towers.some((t) => t.fort!.weapon === 'guns')).toBe(true);
      for (const t of batteries) for (const u of batteries) {
        if (t !== u) expect(Math.hypot(t.x - u.x, t.z - u.z)).toBeGreaterThanOrEqual(BATTERY_SPACING);
      }
    });
  }

  it('converts every piece to the new era style for half a new ring and keeps the integrity share', () => {
    const w = makeWorld(flat(400));
    const c = town(w, 0, 150, 200);
    rich(w, 0);
    applyFortCommand(w, { kind: 'fortify', player: 0, city: c.id, layout: 'tight' });
    finishAll(w, c.id);
    expect(upgradeOffer(w, c.id)).toMatchObject({ armOnly: true, towerWeapon: 'arrows', problem: null });
    const pieces = piecesOf(w, c.id);
    const hurt = pieces.find((b) => b.type === 'wall')!;
    hurt.integrity = hurt.maxIntegrity * 0.5;
    w.player(0).age = 3;
    const st = FORT_STYLES.japan[1]!;
    let wall = 0;
    for (const b of pieces) if (b.type === 'wall') wall += b.w;
    const towers = pieces.filter((b) => b.type === 'tower').length;
    const gates = pieces.filter((b) => b.type === 'gate').length;
    const full = (st.costPerMeter.stone ?? 0) * wall + (st.towerCost.stone ?? 0) * towers + (st.gateCost.stone ?? 0) * gates;
    const offer = upgradeOffer(w, c.id)!;
    expect(offer.problem).toBeNull();
    expect(Math.abs((offer.cost.stone ?? 0) - Math.round(full * UPGRADE_SHARE))).toBeLessThanOrEqual(1);
    const before = { ...w.player(0).resources };
    const seq = w.events.lastSeq;
    const oldMax = pieces.map((b) => b.maxIntegrity);
    applyFortCommand(w, { kind: 'upgradeWalls', player: 0, city: c.id });
    expect(spend(before, w.player(0).resources)).toEqual(offer.cost);
    pieces.forEach((b, i) => {
      expect(b.era).toBe(2);
      expect(b.fort!.era).toBe(2);
      expect(b.fort!.material).toBe(st.material);
      expect(b.maxIntegrity).toBeGreaterThan(oldMax[i]!);
    });
    expect(hurt.integrity / hurt.maxIntegrity).toBeCloseTo(0.5, 6);
    expect(pieces.find((b) => b.type === 'tower')!.fort!.weapon).toBe('arrows');
    expect(c.fortEra).toBe(2);
    expect(eventsOf(w, 'wallsUpgraded', seq).length).toBe(1);
    expect(upgradeOffer(w, c.id)!.problem).toBe('Walls are up to date');
  });

  it('England takes 2 extra Medieval steps, each +20 percent integrity', () => {
    const w = makeWorld(flat(400));
    w.player(1).age = 3;
    const c = town(w, 1, 200, 200);
    rich(w, 1);
    applyFortCommand(w, { kind: 'fortify', player: 1, city: c.id, layout: 'tight' });
    finishAll(w, c.id);
    const tower = piecesOf(w, c.id).find((b) => b.type === 'tower')!;
    const base = tower.maxIntegrity;
    expect(upgradeOffer(w, c.id)!.armOnly).toBe(true);
    applyFortCommand(w, { kind: 'upgradeWalls', player: 1, city: c.id });
    expect(tower.maxIntegrity).toBe(base);
    expect(c.fortStep).toBe(0);
    for (let k = 1; k <= 2; k++) {
      expect(upgradeOffer(w, c.id)!.problem).toBeNull();
      applyFortCommand(w, { kind: 'upgradeWalls', player: 1, city: c.id });
      expect(c.fortStep).toBe(k);
      expect(tower.maxIntegrity).toBe(Math.round(base * (1 + STEP_INTEGRITY * k)));
    }
    expect(upgradeOffer(w, c.id)!.problem).toBe('Walls are up to date');
    const seq = w.events.lastSeq;
    applyFortCommand(w, { kind: 'upgradeWalls', player: 1, city: c.id });
    expect(eventsOf(w, 'refused', seq).map((e) => e.reason)).toEqual(['Walls are up to date']);
  });
});

describe('upkeep', () => {
  it('charges wealth every minute for finished walls and towers', () => {
    const w = makeWorld(flat(400));
    const c = town(w, 0, 150, 200);
    rich(w, 0);
    applyFortCommand(w, { kind: 'fortify', player: 0, city: c.id, layout: 'tight' });
    fortTicks(w, 40, stepForts);
    expect(w.player(0).upkeep).toBe(0);
    finishAll(w, c.id);
    fortTicks(w, 20, stepForts);
    let meters = 0;
    let towers = 0;
    for (const b of piecesOf(w, c.id)) {
      if (b.type === 'wall') meters += b.w;
      if (b.type === 'tower') towers++;
    }
    const rate = (UPKEEP_PER_100M * meters) / 100 + UPKEEP_PER_TOWER * towers;
    expect(w.player(0).upkeep).toBeCloseTo(rate, 1);
    const wealth = w.player(0).resources.wealth;
    fortTicks(w, 1200, stepForts);
    expect(wealth - w.player(0).resources.wealth).toBeCloseTo(w.player(0).upkeep, 6);
    // Never below zero.
    w.player(0).resources.wealth = 1;
    fortTicks(w, 1200, stepForts);
    expect(w.player(0).resources.wealth).toBe(0);
  });
});

describe('border walls', () => {
  it('runs a wall with a middle gate between two finished forts', () => {
    const w = makeWorld(flat(400));
    addCity(w, 0, 100, 200);
    const a = addBuilding(w, 'watch_fort', 0, -1, 180, 120);
    const b = addBuilding(w, 'watch_fort', 0, -1, 180, 280);
    rich(w, 0);
    expect(borderWallOffer(w, 0, a.id, b.id).problem).toBeNull();
    expect(borderWallOffer(w, 1, a.id, b.id).problem).toBe('Needs 2 of your finished forts');
    const seq = w.events.lastSeq;
    applyFortCommand(w, { kind: 'borderWall', player: 0, from: a.id, to: b.id });
    const pieces = w.buildings.filter((x) => PIECES.has(x.type));
    expect(pieces.filter((x) => x.type === 'gate').length).toBe(1);
    const gate = pieces.find((x) => x.type === 'gate')!;
    expect(Math.abs(gate.z - 200)).toBeLessThan(20);
    expect(pieces.every((x) => x.city === -1 && x.state === 'site')).toBe(true);
    expect(eventsOf(w, 'fortifyPlaced', seq).length).toBe(1);
    const c1 = addBuilding(w, 'watch_fort', 0, -1, 320, 60);
    const c2 = addBuilding(w, 'watch_fort', 0, -1, 320, 200);
    expect(borderWallOffer(w, 0, c1.id, c2.id).problem).toBeNull();
    const far = addBuilding(w, 'watch_fort', 0, -1, 20, 20);
    const farther = addBuilding(w, 'watch_fort', 0, -1, 390, 390);
    expect(borderWallOffer(w, 0, far.id, farther.id).problem).toBe('The forts are too far apart');
  });
});

describe('signal chain', () => {
  it('links watch forts and towers in reach and signals once per window', () => {
    const w = makeWorld(flat(400));
    addCity(w, 0, 60, 60);
    const a = addBuilding(w, 'watch_fort', 0, -1, 100, 200);
    const b = addBuilding(w, 'watch_fort', 0, -1, 100 + STANDALONE.signalLink - 10, 200);
    const lone = addBuilding(w, 'watch_fort', 0, -1, 380, 380);
    fortTicks(w, 20, stepForts);
    expect(chainOf(w, a.id)).toBe(a.id);
    expect(chainOf(w, b.id)).toBe(a.id);
    expect(chainOf(w, lone.id)).toBe(lone.id);
    // An enemy squad near the far end of the chain.
    w.spawnSquad(1, 'en_billman', { x: b.x + 60, z: 210 }, 0);
    let sig = ofKind(fortTicks(w, 20 * 15, stepForts), 'signal');
    expect(sig.length).toBe(1);
    expect(sig[0]!.chain).toBe(a.id);
    expect(sig[0]!.owner).toBe(0);
    expect(Math.hypot(sig[0]!.x - (b.x + 60), sig[0]!.z - 210)).toBeLessThan(10);
    const first = sig[0]!.tick;
    sig = ofKind(fortTicks(w, 20 * 10, stepForts), 'signal');
    expect(sig.length).toBe(1);
    expect(sig[0]!.tick - first).toBeGreaterThanOrEqual(20 * 20);
    expect(sig[0]!.tick - first).toBeLessThanOrEqual(20 * 21);
    // Own squads do not count.
    const w2 = makeWorld(flat(400));
    addBuilding(w2, 'watch_fort', 0, -1, 100, 200);
    w2.spawnSquad(0, 'jp_yari_ashigaru', { x: 120, z: 200 }, 0);
    expect(ofKind(fortTicks(w2, 100, stepForts), 'signal').length).toBe(0);
  });

  it('towers of a ring join the chain and look as far as their weapon shoots', () => {
    const w = makeWorld(flat(400));
    const c = town(w, 0, 150, 200);
    rich(w, 0);
    applyFortCommand(w, { kind: 'fortify', player: 0, city: c.id, layout: 'tight' });
    finishAll(w, c.id);
    fortTicks(w, 20, stepForts);
    const towers = piecesOf(w, c.id).filter((b) => b.type === 'tower');
    const chain = chainOf(w, towers[0]!.id);
    expect(chain).toBeGreaterThan(0);
    for (const t of towers) expect(chainOf(w, t.id)).toBe(chain);
    // Tower bows reach 48 m: an enemy 40 m past the ring is seen, one 150 m away is not.
    const east = Math.max(...towers.map((t) => t.x));
    w.spawnSquad(1, 'en_billman', { x: east + 150, z: 200 }, 0);
    expect(ofKind(fortTicks(w, 40, stepForts), 'signal').length).toBe(0);
    w.spawnSquad(1, 'en_billman', { x: east + 40, z: 200 }, 0);
    expect(ofKind(fortTicks(w, 40, stepForts), 'signal').length).toBe(1);
  });
});
