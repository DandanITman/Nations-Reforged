// Tight ring towers (docs/TECH.md section 30): no two towers closer than the style's towerSpacing x 0.5,
// corners merged, each gate flanked by a tower on both sides, at most one tower per 14 m of ring, and
// the ring still sealed but for its gates.

import { describe, expect, it } from 'vitest';
import { FORT_STYLES, GATE_WIDTH, RING_MARGIN, TOWER_SIZE } from '../../src/data/forts';
import type { NationId } from '../../src/data/nations';
import { planFarmSlots } from '../../src/sim/cities';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { fortifyOffers, planFortify, type FortPlan } from '../../src/sim/forts';
import { cityGeo, makeCtx, ringOpts } from '../../src/sim/forts/citygeo';
import { floodPlan } from '../../src/sim/forts/flood';
import { offsetConvex } from '../../src/sim/forts/geom';
import { planDrafts } from '../../src/sim/forts/plan';
import { buildRing } from '../../src/sim/forts/ring';
import { FLANK_SHIFT, TIGHT_TOWER_GAP, TIGHT_TOWER_METERS } from '../../src/sim/forts/tuning';
import { generateMap } from '../../src/sim/map/generate';
import type { City } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { addBuilding, addCity, FORT_PLAYERS, flat, makeWorld } from './fortsHelpers';

const nationOf = (owner: number): NationId => FORT_PLAYERS[owner]!.nation;

/** A city at (x, z) with a few buildings placed clear of each other, then its farm slots. */
function town(w: World, owner: number, x: number, z: number): City {
  const c = addCity(w, owner, x, z, 0, false);
  addBuilding(w, 'barracks', owner, c.id, x + 18, z - 4);
  addBuilding(w, 'market', owner, c.id, x - 16, z - 6);
  addBuilding(w, 'library', owner, c.id, x + 2, z - 20);
  c.farmSlots = planFarmSlots(w, c);
  return c;
}

/** The door spot of a city's Town Hall. */
function doorOf(w: World, c: City): { x: number; z: number } {
  const th = w.getBuilding(c.townHall)!;
  return { x: th.x + Math.sin(th.rot) * (th.d * 0.5 + 2.5), z: th.z + Math.cos(th.rot) * (th.d * 0.5 + 2.5) };
}

/** Every rule of a Tight plan's towers, and its seal. */
function checkTight(w: World, c: City, plan: FortPlan, label: string): void {
  const style = FORT_STYLES[nationOf(c.owner)][plan.era - 1]!;
  const gap = style.towerSpacing * TIGHT_TOWER_GAP;
  const towers = plan.pieces.filter((p) => p.type === 'tower');
  const gates = plan.pieces.filter((p) => p.type === 'gate');
  expect(towers.length, label).toBeGreaterThanOrEqual(2);
  for (let i = 0; i < towers.length; i++) {
    for (let j = i + 1; j < towers.length; j++) {
      const d = Math.hypot(towers[i]!.x - towers[j]!.x, towers[i]!.z - towers[j]!.z);
      expect(d, `${label}: towers ${i} and ${j}`).toBeGreaterThanOrEqual(gap - 1e-6);
    }
  }
  // The cap: pieces stand along the whole ring, so their widths sum to about its length.
  const ring = plan.pieces.reduce((s, p) => s + p.w, 0);
  expect(towers.length, label).toBeLessThanOrEqual(Math.floor((ring * 1.05) / TIGHT_TOWER_METERS));
  // Each gate has a tower close on each side (along the wall), not more than half a gap past the flank.
  const tower = TOWER_SIZE[plan.era]!;
  const flank = Math.max(gap * 0.5 + 0.25, GATE_WIDTH * 0.5 + tower * 0.5 + 1.25);
  const reach = flank + gap * 0.5 + FLANK_SHIFT + 1;
  for (const g of gates) {
    const ax = Math.cos(g.rot);
    const az = -Math.sin(g.rot);
    let left = Infinity;
    let right = Infinity;
    for (const t of towers) {
      const dx = t.x - g.x;
      const dz = t.z - g.z;
      const d = Math.hypot(dx, dz);
      if (dx * ax + dz * az > 0) right = Math.min(right, d);
      else left = Math.min(left, d);
    }
    expect(left, `${label}: gate flank`).toBeLessThanOrEqual(reach);
    expect(right, `${label}: gate flank`).toBeLessThanOrEqual(reach);
  }
  const drafts = planDrafts(plan)!;
  const door = doorOf(w, c);
  expect(floodPlan(w.map.nav, drafts, door, [], true).out, label).toBe(false);
  const open = floodPlan(w.map.nav, drafts, door, [], false);
  expect(open.out, label).toBe(true);
  expect(open.gates.every((x) => x), label).toBe(true);
}

describe('Tight ring towers', () => {
  it('keep their gap, flank every gate and stay under the cap in every style', () => {
    for (const [owner, age] of [
      [0, 1],
      [0, 3],
      [0, 5],
      [1, 1],
      [1, 3],
      [2, 1],
      [2, 5],
      [2, 7],
    ] as const) {
      const w = makeWorld(flat(400));
      w.player(owner).age = age;
      const c = town(w, owner, 150, 220);
      const plan = planFortify(w, c.id, 'tight');
      expect(plan, `${owner} ${age}`).not.toBeNull();
      checkTight(w, c, plan!, `flat owner ${owner} age ${age}`);
    }
  });

  it('do the same around skirmish capitals on generated maps', () => {
    let plans = 0;
    for (const seed of [3, 17, 42]) {
      const map = generateMap(seed);
      const w = new World(map, { players: FORT_PLAYERS.slice(0, 2), seed });
      setupSkirmishPlayer(w, 0);
      setupSkirmishPlayer(w, 1);
      for (const age of [1, 3, 5]) {
        for (const p of [0, 1]) {
          w.player(p).age = age;
          const city = w.getCity(w.player(p).capital)!;
          // The offer carries the plan once it is made (TECH 31).
          planFortify(w, city.id, 'tight');
          const offer = fortifyOffers(w, city.id).find((o) => o.layout === 'tight')!;
          expect(offer.plan, `seed ${seed} age ${age} player ${p}`).not.toBeNull();
          checkTight(w, city, offer.plan!, `seed ${seed} age ${age} player ${p}`);
          plans++;
        }
      }
    }
    expect(plans).toBe(18);
  });

  it('a lower cap drops spacing towers and corners first, never a gate flank', () => {
    const w = makeWorld(flat(400));
    const c = town(w, 0, 200, 200);
    const geo = cityGeo(w, c);
    const ctx = makeCtx(w, geo);
    const poly = offsetConvex(geo.hull, RING_MARGIN.tight);
    const count = (gap: number, meters: number): { towers: number; gates: number; length: number } => {
      const op = { ...ringOpts(w, ctx, geo, 'tight'), towerGap: gap, towerMeters: meters };
      const ring = buildRing(ctx, poly, op)!;
      expect(ring).not.toBeNull();
      return {
        towers: ring.spans.filter((s) => s.type === 'tower').length,
        gates: ring.spans.filter((s) => s.type === 'gate').length,
        length: ring.line.length,
      };
    };
    // A small gap packs towers in; the cap of one per 14 m holds them back.
    const dense = count(2, TIGHT_TOWER_METERS);
    expect(dense.towers).toBeLessThanOrEqual(Math.floor(dense.length / TIGHT_TOWER_METERS));
    expect(dense.towers).toBeGreaterThanOrEqual(Math.floor(dense.length / TIGHT_TOWER_METERS) - 1);
    // A cap of one: only the gate flanks are left.
    const flanks = count(2, 10_000);
    expect(flanks.towers).toBe(flanks.gates * 2);
  });

  it('Roomy rings keep their style spacing (no Tight thinning)', () => {
    const w = makeWorld(flat(400));
    const c = town(w, 1, 200, 200);
    const geo = cityGeo(w, c);
    const ctx = makeCtx(w, geo);
    const op = ringOpts(w, ctx, geo, 'roomy');
    expect(op.towerGap).toBe(0);
    expect(op.towerMeters).toBe(0);
    expect(ringOpts(w, ctx, geo, 'tight').towerGap).toBe(FORT_STYLES.england[0]!.towerSpacing * TIGHT_TOWER_GAP);
  });
});
