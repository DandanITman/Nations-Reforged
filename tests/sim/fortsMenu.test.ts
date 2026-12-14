// The Fortify menu opens complete (play-test round 16): every option shows its real price on the first
// frame, the work on the click stays small, and the price shown is the price charged. The time budget
// runs only with PERF=1 (timings on a busy machine are noisy); the rest always runs.

import { describe, expect, it } from 'vitest';
import type { BuildingTypeId } from '../../src/data/buildings';
import { MAP_SIDE, type MapKind } from '../../src/data/maps';
import type { NationId } from '../../src/data/nations';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { setupSkirmish } from '../../src/game/skirmish';
import { cityBorderRadius } from '../../src/sim/cities';
import { checkPlacement, checkPlacementOffFields } from '../../src/sim/cities/placement';
import { placeBuilding } from '../../src/sim/economy/construction';
import { applyFortCommand, fortifyOffers, PLANNING, warmFortify } from '../../src/sim/forts';
import { layoutsFor } from '../../src/sim/forts/place';
import { fortsOf } from '../../src/sim/forts/state';
import { RESOURCES } from '../../src/data/resources';
import { generateMap } from '../../src/sim/map/generate';
import { World } from '../../src/sim/World';
import { rich } from './fortsHelpers';

const GROW_TYPES: BuildingTypeId[] = ['barracks', 'market', 'library', 'temple', 'stable', 'university', 'siege_works'];

/** A capital grown to `size` buildings round its Town Hall (where the city rules allow), with a few farms. */
function grownWorld(kind: MapKind, seed: number, size: number, nations: NationId[], age: number): World {
  const players: PlayerInfo[] = nations.map((n, i) => ({ id: i, name: `P${i}`, nation: n, color: i + 1, isHuman: true }));
  players.push({ id: nations.length, name: 'N', nation: 'egypt', color: NEUTRAL_COLOR, isHuman: true, neutral: true });
  const map = generateMap(seed, { width: MAP_SIDE.normal, depth: MAP_SIDE.normal, kind, players: nations.length });
  const w = new World(map, { players, seed });
  setupSkirmish(w);
  for (let p = 0; p < nations.length; p++) {
    const ps = w.player(p);
    ps.age = age;
    rich(w, p);
    const c = w.getCity(ps.capital)!;
    c.level = 5;
    c.radius = cityBorderRadius(w, c);
    w.territory.rebuild(w.cities);
    let placed = 0;
    for (let r = 18; r <= 90 && placed < size; r += 7) {
      for (let k = 0; k < 18 && placed < size; k++) {
        const a = (k / 18) * Math.PI * 2 + r * 0.37 + seed;
        const x = c.x + Math.sin(a) * r;
        const z = c.z + Math.cos(a) * r;
        let type: BuildingTypeId | null = null;
        for (let t = 0; t < GROW_TYPES.length && type === null; t++) {
          const tt = GROW_TYPES[(placed + t) % GROW_TYPES.length]!;
          const chk = checkPlacementOffFields(w, p, tt, x, z, Math.atan2(c.x - x, c.z - z));
          if (chk.ok) type = tt;
        }
        const rot = Math.atan2(c.x - x, c.z - z);
        if (type === null) continue;
        placeBuilding(w, p, type, x, z, rot, c.id, true);
        placed++;
      }
    }
    let farms = 0;
    for (const s of c.farmSlots) {
      if (farms >= 4) break;
      if (s.building !== -1 || !checkPlacement(w, p, 'farm', s.x, s.z, s.rot).ok) continue;
      s.building = placeBuilding(w, p, 'farm', s.x, s.z, s.rot, c.id, true).id;
      farms++;
    }
  }
  return w;
}

/** The selected Town Hall warms the plans in small slices (DefenseMenu.refresh) until all are ready. */
function warmBySlices(w: World, city: number, sliceMs: number): { slices: number; worst: number } {
  let slices = 0;
  let worst = 0;
  for (;;) {
    const t0 = performance.now();
    const done = warmFortify(w, city, sliceMs);
    worst = Math.max(worst, performance.now() - t0);
    slices++;
    if (done || slices >= 2000) return { slices, worst };
  }
}

/** Drop every remembered plan and estimate: the menu opens on a city nobody looked at. */
function forget(w: World): void {
  const st = fortsOf(w);
  st.plans.clear();
  st.jobs.clear();
  st.estimates.clear();
  st.edges.clear();
  st.fits.clear();
}

describe('fortify menu opens complete (round 16)', () => {
  it('a selected Town Hall warms every plan, so no option waits for one', () => {
    const w = grownWorld('twinRivers', 7, 30, ['japan', 'england'], 3);
    const c = w.getCity(w.player(0).capital)!;
    forget(w);
    const { slices } = warmBySlices(w, c.id, 4);
    expect(slices).toBeLessThan(2000);
    const offers = fortifyOffers(w, c.id);
    expect(offers.length).toBe(layoutsFor(w, 0).length);
    for (const o of offers) {
      expect(o.pending, o.layout).not.toBe(true);
      expect(o.problem, o.layout).not.toBe(PLANNING);
      if (o.problem === null) expect(o.plan, o.layout).not.toBeNull();
    }
  });

  it('the price shown is the price charged, for every option of every nation', () => {
    const nations: NationId[] = ['japan', 'england', 'egypt'];
    let checked = 0;
    for (const nation of nations) {
      const other: NationId = nation === 'england' ? 'japan' : 'england';
      const probe = grownWorld('twinRivers', 7, 16, [nation, other], 3);
      for (const layout of layoutsFor(probe, 0)) {
        // A fresh world per option: placing one ring changes the others.
        const w = grownWorld('twinRivers', 7, 16, [nation, other], 3);
        const c = w.getCity(w.player(0).capital)!;
        warmFortify(w, c.id, Infinity);
        const shown = fortifyOffers(w, c.id).find((o) => o.layout === layout)!;
        if (shown.problem !== null || shown.plan === null) continue;
        const ps = w.player(0);
        const before = { ...ps.resources };
        applyFortCommand(w, { kind: 'fortify', player: 0, city: c.id, layout });
        expect(c.fortLayout, `${nation} ${layout}`).toBe(layout);
        for (const r of RESOURCES) {
          expect(before[r] - ps.resources[r], `${nation} ${layout} ${r}`).toBeCloseTo(shown.plan.cost[r] ?? 0, 6);
        }
        checked++;
      }
    }
    // Most options fit this city; a few need ground it lacks (a ridge, a hill near a river).
    expect(checked).toBeGreaterThanOrEqual(6);
  });
});

/**
 * Budgets (ms). Warm: the click after the hall was selected (the usual case: the Fortify button is on the
 * hall's panel). Cold: the click before any warm slice ran. A warm slice of 4 ms may run over by one step.
 */
const WARM_MS = 5;
const COLD_MS = 100;
const WORST_SLICE_MS = 40;

/** The click's work: the menu's first fill (warm everything left, then read the offers). */
function openMs(w: World, city: number): number {
  const t0 = performance.now();
  warmFortify(w, city, Infinity);
  fortifyOffers(w, city);
  return performance.now() - t0;
}

describe.skipIf(!process.env.PERF)('fortify menu time budget', () => {
  const cases: [MapKind, number, number, NationId[], boolean][] = [
    ['twinRivers', 7, 30, ['japan', 'england'], false],
    ['twinRivers', 7, 30, ['japan', 'england'], true],
    ['nileValley', 5, 30, ['england', 'japan'], false],
    ['mountainPasses', 11, 30, ['egypt', 'england'], false],
  ];
  for (const [kind, seed, size, nations, walled] of cases) {
    it(`${kind} ${nations[0]} ${size} buildings${walled ? ', walled' : ''}`, () => {
      const w = grownWorld(kind, seed, size, nations, 3);
      const c = w.getCity(w.player(0).capital)!;
      if (walled) applyFortCommand(w, { kind: 'fortify', player: 0, city: c.id, layout: 'tight' });
      // The machine may be busy (other test runs, garbage collection): each time is the best of 3 runs.
      // Cold: the menu opens on a city whose Town Hall was not selected before.
      let cold = Infinity;
      // Warm: the hall was selected first, and the plans were made in 4 ms slices.
      let warm = Infinity;
      let worst = Infinity;
      let slices = 0;
      for (let rep = 0; rep < 3; rep++) {
        forget(w);
        cold = Math.min(cold, openMs(w, c.id));
        forget(w);
        const run = warmBySlices(w, c.id, 4);
        worst = Math.min(worst, run.worst);
        slices = run.slices;
        warm = Math.min(warm, openMs(w, c.id));
      }
      if (process.env.PERF_LOG) {
        console.log(`${kind} ${nations[0]}${walled ? ' walled' : ''}: cold ${cold.toFixed(1)} ms, warm ${warm.toFixed(2)} ms, ${slices} slices, worst slice ${worst.toFixed(1)} ms`);
      }
      expect(warm).toBeLessThan(WARM_MS);
      expect(cold).toBeLessThan(COLD_MS);
      expect(worst).toBeLessThan(WORST_SLICE_MS);
    }, 120_000);
  }
});
