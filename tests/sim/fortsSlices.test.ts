// Fortify planning in time slices (docs/TECH.md section 31): planFortifyStep makes the same plan as
// planFortify in slices of a few ms, the forts tick goes on with the plans the Fortify menu asks for,
// a plan whose city changes starts over, the fortify order finishes what slices began (the game is the
// same however a plan was sliced), and a plan past the step cap is refused. Timing runs only with PERF=1.

import { describe, expect, it } from 'vitest';
import type { BuildingTypeId } from '../../src/data/buildings';
import type { FortLayout } from '../../src/data/forts';
import { MAP_SIDE, type MapKind } from '../../src/data/maps';
import type { NationId } from '../../src/data/nations';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { setupSkirmish } from '../../src/game/skirmish';
import { checkPlacement } from '../../src/sim/cities/placement';
import { placeBuilding } from '../../src/sim/economy/construction';
import {
  applyFortCommand,
  fortifyOffers,
  planFortify,
  planFortifyStep,
  planFortifySteps,
  PLANNING,
  PLANNING_SLOW,
  readyFortify,
  stepForts,
  type FortPlan,
} from '../../src/sim/forts';
import { layoutsFor } from '../../src/sim/forts/place';
import { hasPieces, planDrafts, setPlanStepCap } from '../../src/sim/forts/plan';
import { fortsOf } from '../../src/sim/forts/state';
import { generateMap } from '../../src/sim/map/generate';
import type { City } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { addBuilding, addCity, flat, fortTicks, makeWorld, ofKind, rich, shapedMap } from './fortsHelpers';

const PERF = process.env.PERF !== undefined && process.env.PERF !== '';

/** A plan with its seal cells, as text (two plans made apart compare equal when they are the same). */
const dump = (p: FortPlan | null | undefined): string =>
  p === undefined ? 'undefined' : p === null ? 'null' : JSON.stringify(p) + JSON.stringify(planDrafts(p)!.map((d) => Array.from(d.seal)));

/** A town of a Town Hall and three buildings round it, then its farm slots. */
function town(w: World, owner: number, x: number, z: number): City {
  const c = addCity(w, owner, x, z, 0, false);
  addBuilding(w, 'barracks', owner, c.id, x + 18, z - 4);
  addBuilding(w, 'market', owner, c.id, x - 16, z - 6);
  addBuilding(w, 'library', owner, c.id, x + 2, z - 20);
  return c;
}

/** Twin worlds for the specials: [map maker, owner, city x, z]. Japan has Teikaku and Renkaku, Egypt Cataract, England Castle-and-Town. */
const SCENES: { name: string; map: () => ReturnType<typeof flat>; owner: number; x: number; z: number; layouts: FortLayout[] }[] = [
  { name: 'flat', map: () => flat(400), owner: 1, x: 150, z: 200, layouts: ['tight', 'roomy', 'squareFort', 'castleTown'] },
  { name: 'river', map: () => shapedMap(400, (x) => (x > 160 && x < 185 ? -1 : 5)), owner: 0, x: 120, z: 200, layouts: ['teikaku', 'roomy'] },
  { name: 'ridge', map: () => shapedMap(400, (_x, z) => 5 + 12 * Math.max(0, 1 - Math.abs(z - 200) / 40)), owner: 0, x: 200, z: 200, layouts: ['renkaku'] },
  {
    name: 'hill',
    map: () => shapedMap(400, (x, z) => (x > 280 ? -1 : 5 + 10 * Math.max(0, 1 - Math.hypot(x - 200, z - 200) / 70))),
    owner: 2,
    x: 200,
    z: 200,
    layouts: ['cataract', 'tight'],
  },
];

function scene(i: number): { w: World; c: City } {
  const s = SCENES[i]!;
  const w = makeWorld(s.map());
  w.player(s.owner).age = 3;
  const c = s.name === 'flat' ? town(w, s.owner, s.x, s.z) : addCity(w, s.owner, s.x, s.z);
  c.level = 3;
  return { w, c };
}

/** Make a plan in slices of `budget` ms; returns the plan and how many slices it took. */
function sliced(w: World, city: number, layout: FortLayout, budget: number): { plan: FortPlan | null; slices: number } {
  for (let slices = 1; slices < 100_000; slices++) {
    const p = planFortifyStep(w, city, layout, budget);
    if (p !== undefined) return { plan: p, slices };
  }
  throw new Error('plan never finished');
}

describe('planning in slices', () => {
  it('makes the same plan as planning at once, layout by layout', () => {
    for (let i = 0; i < SCENES.length; i++) {
      for (const layout of SCENES[i]!.layouts) {
        const a = scene(i);
        const b = scene(i);
        const whole = planFortify(a.w, a.c.id, layout);
        const { plan, slices } = sliced(b.w, b.c.id, layout, 0.01);
        expect(whole, `${SCENES[i]!.name} ${layout}`).not.toBeNull();
        expect(dump(plan), `${SCENES[i]!.name} ${layout}`).toBe(dump(whole));
        expect(slices, `${SCENES[i]!.name} ${layout}`).toBeGreaterThan(10);
      }
    }
  });

  it('answers undefined while planning, then the plan, which stays cached', () => {
    const { w, c } = scene(0);
    expect(planFortifyStep(w, c.id, 'roomy', 0.01)).toBeUndefined();
    expect(readyFortify(w, c.id, 'roomy')).toBeUndefined();
    expect(fortsOf(w).jobs.size).toBe(1);
    const { plan } = sliced(w, c.id, 'roomy', 0.01);
    expect(plan).not.toBeNull();
    expect(fortsOf(w).jobs.size).toBe(0);
    expect(readyFortify(w, c.id, 'roomy')).toBe(plan);
    expect(planFortify(w, c.id, 'roomy')).toBe(plan);
    expect(planFortifyStep(w, c.id, 'roomy')).toBe(plan);
    // A budget of 0 only asks for a plan.
    expect(planFortifyStep(w, c.id, 'tight', 0)).toBeUndefined();
    expect(fortsOf(w).jobs.get(`${c.id}:tight`)!.steps).toBe(0);
  });

  it('finishes slices already run when the plan is wanted at once', () => {
    const a = scene(0);
    const b = scene(0);
    for (let k = 0; k < 20; k++) planFortifyStep(a.w, a.c.id, 'castleTown', 0.01);
    expect(fortsOf(a.w).jobs.get(`${a.c.id}:castleTown`)!.steps).toBeGreaterThan(5);
    expect(dump(planFortify(a.w, a.c.id, 'castleTown'))).toBe(dump(planFortify(b.w, b.c.id, 'castleTown')));
    expect(fortsOf(a.w).jobs.size).toBe(0);
  });

  it('starts over when the city changes while its plan is being made', () => {
    const a = scene(0);
    const b = scene(0);
    for (let k = 0; k < 20; k++) planFortifyStep(a.w, a.c.id, 'roomy', 0.01);
    addBuilding(a.w, 'temple', 1, a.c.id, 180, 230);
    addBuilding(b.w, 'temple', 1, b.c.id, 180, 230);
    expect(dump(sliced(a.w, a.c.id, 'roomy', 0.01).plan)).toBe(dump(planFortify(b.w, b.c.id, 'roomy')));
  });

  it('the forts tick goes on with the plans the Fortify menu asked for', () => {
    const { w, c } = scene(0);
    rich(w, 1);
    const first = fortifyOffers(w, c.id);
    expect(first.map((o) => o.layout)).toEqual(['tight', 'roomy', 'squareFort', 'castleTown']);
    for (const o of first) {
      expect(o.estimate, o.layout).not.toBeNull();
      if (o.plan === null) {
        expect(o.pending, o.layout).toBe(true);
        expect(o.problem, o.layout).toBe(PLANNING);
      }
    }
    let ticks = 0;
    while (fortifyOffers(w, c.id).some((o) => o.pending === true) && ticks < 4000) {
      fortTicks(w, 1, stepForts);
      ticks++;
    }
    const offers = fortifyOffers(w, c.id);
    for (const o of offers) {
      expect(o.pending, o.layout).toBe(false);
      expect(o.problem, o.layout).toBeNull();
      expect(o.plan, o.layout).not.toBeNull();
    }
    const twin = scene(0);
    for (const o of offers) expect(dump(o.plan), o.layout).toBe(dump(planFortify(twin.w, twin.c.id, o.layout)));
    // Plans nobody asks for any more are dropped after a while, and the tick does nothing without plans.
    planFortifyStep(w, c.id, 'tight', 0);
    addBuilding(w, 'temple', 1, c.id, 180, 230);
    planFortifyStep(w, c.id, 'roomy', 0);
    expect(fortsOf(w).jobs.size).toBeGreaterThan(0);
    w.time += 120;
    fortTicks(w, 1, stepForts);
    expect(fortsOf(w).jobs.size).toBe(0);
  });

  it('the fortify order places what a plan made at once places, however its slices ran', () => {
    const run = (slices: number): string => {
      const { w, c } = scene(0);
      rich(w, 1);
      fortifyOffers(w, c.id);
      for (let k = 0; k < slices; k++) planFortifyStep(w, c.id, 'roomy', 0.01);
      fortTicks(w, slices > 0 ? 3 : 0, stepForts);
      applyFortCommand(w, { kind: 'fortify', player: 1, city: c.id, layout: 'roomy' });
      const pieces = w.buildings.filter((b) => b.fort !== null).map((b) => `${b.type}:${b.x.toFixed(3)},${b.z.toFixed(3)},${b.rot.toFixed(4)},${b.w.toFixed(3)}`);
      expect(pieces.length).toBeGreaterThan(10);
      return pieces.join('|') + JSON.stringify(w.player(1).resources);
    };
    const whole = run(0);
    expect(run(15)).toBe(whole);
    expect(run(60)).toBe(whole);
  });

  it('counted steps go the same way every time, untouched by the forts tick (the AI plans this way)', () => {
    const run = (): { calls: number; plan: string } => {
      const { w, c } = scene(0);
      let calls = 0;
      for (;;) {
        calls++;
        const p = planFortifySteps(w, c.id, 'roomy', 7);
        // The tick goes on only with plans someone asked for in wall time.
        fortTicks(w, 1, stepForts);
        if (p !== undefined) return { calls, plan: dump(p) };
      }
    };
    const a = run();
    const b = run();
    expect(a.calls).toBeGreaterThan(3);
    expect(b).toEqual(a);
    const twin = scene(0);
    expect(a.plan).toBe(dump(planFortify(twin.w, twin.c.id, 'roomy')));
    // The fortify order finishes counted steps already run.
    const { w, c } = scene(0);
    rich(w, 1);
    for (let k = 0; k < 3; k++) planFortifySteps(w, c.id, 'tight', 7);
    expect(fortsOf(w).counted.size).toBe(1);
    applyFortCommand(w, { kind: 'fortify', player: 1, city: c.id, layout: 'tight' });
    expect(fortsOf(w).counted.size).toBe(0);
    expect(hasPieces(w, c.id)).toBe(true);
  });

  it('makes a plan again when the nav grid round the city changes (a game and its replay place the same walls)', () => {
    /** Block the ground in front of each gate of `plan` on the nav grid, as a field work or a raised ladder would. */
    const block = (w: World, plan: FortPlan): void => {
      const nav = w.map.nav;
      const cells: number[] = [];
      for (const p of plan.pieces) {
        if (p.type !== 'gate') continue;
        const x = p.x + Math.sin(p.rot) * (p.d * 0.5 + 3);
        const z = p.z + Math.cos(p.rot) * (p.d * 0.5 + 3);
        for (let cz = nav.cellZ(z - 4); cz <= nav.cellZ(z + 4); cz++) {
          for (let cx = nav.cellX(x - 4); cx <= nav.cellX(x + 4); cx++) if (nav.inBounds(cx, cz)) cells.push(nav.index(cx, cz));
        }
      }
      nav.addObstacle(cells);
    };
    const placed = (w: World, c: City): string => {
      applyFortCommand(w, { kind: 'fortify', player: 1, city: c.id, layout: 'roomy' });
      return w.buildings
        .filter((b) => b.fort !== null)
        .map((b) => `${b.type}:${b.x.toFixed(3)},${b.z.toFixed(3)},${b.rot.toFixed(4)},${b.w.toFixed(3)}`)
        .join('|');
    };
    // The game: the plan was made (for the menu) before the ground in front of its gates closed.
    const a = scene(0);
    rich(a.w, 1);
    const before = planFortify(a.w, a.c.id, 'roomy')!;
    expect(before.gates).toBeGreaterThan(0);
    block(a.w, before);
    expect(readyFortify(a.w, a.c.id, 'roomy')).toBeUndefined();
    // The replay: the order plans at once on the changed ground.
    const b = scene(0);
    rich(b.w, 1);
    block(b.w, before);
    const fresh = planFortify(b.w, b.c.id, 'roomy');
    expect(dump(fresh)).not.toBe(dump(before));
    expect(placed(a.w, a.c)).toBe(placed(b.w, b.c));
    // A change far from the city keeps the plan.
    const far = makeWorld(flat(1200));
    far.player(1).age = 3;
    const fc = town(far, 1, 150, 200);
    const kept = planFortify(far, fc.id, 'roomy');
    expect(kept).not.toBeNull();
    const nav = far.map.nav;
    nav.addObstacle([nav.index(nav.cellX(1100), nav.cellZ(1100))]);
    expect(readyFortify(far, fc.id, 'roomy')).toBe(kept);
  });

  it('makes the menu plans through the menu alone while the game is paused (no forts tick)', () => {
    const { w, c } = scene(0);
    rich(w, 1);
    let fetches = 1;
    while (fortifyOffers(w, c.id).some((o) => o.pending === true) && fetches < 2000) fetches++;
    const offers = fortifyOffers(w, c.id);
    expect(offers.every((o) => o.pending === false && o.plan !== null), `${fetches} fetches`).toBe(true);
    const twin = scene(0);
    for (const o of offers) expect(dump(o.plan), o.layout).toBe(dump(planFortify(twin.w, twin.c.id, o.layout)));
  });

  it('drops counted plans nobody asks for any more', () => {
    const { w, c } = scene(0);
    planFortifySteps(w, c.id, 'roomy', 3);
    expect(fortsOf(w).counted.size).toBe(1);
    w.time += 30;
    fortTicks(w, 20, stepForts);
    expect(fortsOf(w).counted.size).toBe(1);
    // Asked again: kept, and it goes on from where it was.
    const steps = fortsOf(w).counted.get(`${c.id}:roomy`)!.steps;
    planFortifySteps(w, c.id, 'roomy', 2);
    expect(fortsOf(w).counted.get(`${c.id}:roomy`)!.steps).toBe(steps + 2);
    w.time += 90;
    fortTicks(w, 20, stepForts);
    expect(fortsOf(w).counted.size).toBe(0);
  });

  it('refuses a plan past the step cap with "Planning the walls, try again"', () => {
    const { w, c } = scene(0);
    rich(w, 1);
    const old = setPlanStepCap(5);
    try {
      const seq = w.events.lastSeq;
      applyFortCommand(w, { kind: 'fortify', player: 1, city: c.id, layout: 'roomy' });
      const refused: string[] = [];
      w.events.forEachSince(seq, (e) => {
        if (e.kind === 'refused') refused.push(e.reason);
      });
      expect(refused).toEqual([PLANNING_SLOW]);
      expect(hasPieces(w, c.id)).toBe(false);
      expect(fortifyOffers(w, c.id).find((o) => o.layout === 'roomy')!.problem).toBe(PLANNING_SLOW);
    } finally {
      setPlanStepCap(old);
    }
  });
});

const GROW_TYPES: BuildingTypeId[] = ['barracks', 'market', 'library', 'temple', 'stable', 'university', 'siege_works'];

/** A small generated map with every capital grown by `size` buildings round its Town Hall, at the Classical age. */
function grownWorld(kind: MapKind, seed: number, size: number, nations: NationId[]): World {
  const players: PlayerInfo[] = nations.map((n, i) => ({ id: i, name: `P${i}`, nation: n, color: i + 1, isHuman: true }));
  players.push({ id: nations.length, name: 'N', nation: 'egypt', color: NEUTRAL_COLOR, isHuman: true, neutral: true });
  const map = generateMap(seed, { width: MAP_SIDE.small, depth: MAP_SIDE.small, kind, players: nations.length });
  const w = new World(map, { players, seed });
  setupSkirmish(w);
  for (let p = 0; p < nations.length; p++) {
    const ps = w.player(p);
    ps.age = 3;
    const c = w.getCity(ps.capital)!;
    c.level = 3;
    let placed = 0;
    for (let r = 18; r <= 70 && placed < size; r += 7) {
      for (let k = 0; k < 16 && placed < size; k++) {
        const a = (k / 16) * Math.PI * 2 + r * 0.37 + seed;
        const x = c.x + Math.sin(a) * r;
        const z = c.z + Math.cos(a) * r;
        const type = GROW_TYPES[placed % GROW_TYPES.length]!;
        const rot = Math.atan2(c.x - x, c.z - z);
        if (!checkPlacement(w, p, type, x, z, rot).ok) continue;
        placeBuilding(w, p, type, x, z, rot, c.id, true);
        placed++;
      }
    }
  }
  return w;
}

describe('planning budgets', () => {
  it.skipIf(!PERF)('keeps every slice within 2 ms', () => {
    const worlds = [grownWorld('goldenBasin', 31, 10, ['japan', 'england']), grownWorld('nileValley', 33, 12, ['egypt', 'japan'])];
    const run = (times: number[] | null): void => {
      for (const w of worlds) {
        for (const c of w.cities) {
          if (c.ruined || hasPieces(w, c.id) || w.players[c.owner]?.neutral === true) continue;
          for (const layout of layoutsFor(w, c.owner)) {
            fortsOf(w).plans.clear();
            for (;;) {
              const t0 = performance.now();
              const p = planFortifyStep(w, c.id, layout, 2);
              times?.push(performance.now() - t0);
              if (p !== undefined) break;
            }
          }
        }
      }
    };
    for (let i = 0; i < 3; i++) run(null);
    const times: number[] = [];
    for (let i = 0; i < 3; i++) run(times);
    times.sort((a, b) => a - b);
    expect(times.length).toBeGreaterThan(50);
    // Now and then a slice also pays for a garbage collection, or the machine pauses the thread (run the
    // budgets on a quiet machine): 95 percent within 2 ms, the median well inside.
    expect(times[Math.floor(times.length * 0.95)]!).toBeLessThanOrEqual(2);
    expect(times[times.length >> 1]!).toBeLessThan(1.5);
  });

  it.skipIf(!PERF)('opens the Fortify menu in a few ms', () => {
    const w = grownWorld('twinRivers', 35, 10, ['japan', 'england']);
    const cities = w.cities.filter((c) => !c.ruined && w.players[c.owner]?.neutral !== true);
    for (let i = 0; i < 20; i++) {
      for (const c of cities) {
        const st = fortsOf(w);
        st.plans.clear();
        st.jobs.clear();
        st.estimates.clear();
        fortifyOffers(w, c.id);
      }
    }
    const times: number[] = [];
    for (let i = 0; i < 20; i++) {
      for (const c of cities) {
        const st = fortsOf(w);
        st.plans.clear();
        st.jobs.clear();
        st.estimates.clear();
        const t0 = performance.now();
        fortifyOffers(w, c.id);
        times.push(performance.now() - t0);
      }
    }
    times.sort((a, b) => a - b);
    // Estimates for 3 or 4 layouts and a 1.5 ms slice of planning.
    expect(times[times.length >> 1]!).toBeLessThan(4);
    expect(times[Math.floor(times.length * 0.9)]!).toBeLessThan(6);
  });

  it('is quiet: a forts tick with no plans asked for spends nothing on planning', () => {
    const { w } = scene(0);
    fortTicks(w, 5, stepForts);
    expect(fortsOf(w).jobs.size).toBe(0);
    expect(ofKind(fortTicks(w, 5, stepForts), 'refused')).toEqual([]);
  });
});
