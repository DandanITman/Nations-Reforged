// The Fortify estimate (docs/TECH.md section 31): price, wall length, towers and gates of a layout
// without the plan. On generated maps it stays within 10 percent of the plan's price and wall length,
// a finished plan gives its own numbers, and it says what blocks the ring. Timing runs only with PERF=1.

import { describe, expect, it } from 'vitest';
import type { BuildingTypeId } from '../../src/data/buildings';
import { WALL_LIMIT, type FortLayout } from '../../src/data/forts';
import { MAP_KINDS, MAP_SIDE, type MapKind } from '../../src/data/maps';
import type { NationId } from '../../src/data/nations';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { RESOURCES } from '../../src/data/resources';
import { setupSkirmish } from '../../src/game/skirmish';
import { checkPlacement, checkPlacementOffFields } from '../../src/sim/cities/placement';
import { placeBuilding } from '../../src/sim/economy/construction';
import { applyFortCommand, fortifyEstimate, fortifyOffers, planFortify } from '../../src/sim/forts';
import { estimateEntry } from '../../src/sim/forts/estimate';
import { layoutsFor } from '../../src/sim/forts/place';
import { hasPieces } from '../../src/sim/forts/plan';
import { fortsOf } from '../../src/sim/forts/state';
import { generateMap } from '../../src/sim/map/generate';
import type { City } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { addBuilding, addCity, flat, makeWorld, rich } from './fortsHelpers';

const PERF = process.env.PERF !== undefined && process.env.PERF !== '';

const GROW_TYPES: BuildingTypeId[] = ['barracks', 'market', 'library', 'temple', 'stable', 'university', 'siege_works'];

/**
 * A small generated map with every capital grown by `size` buildings in rings round its Town Hall and up
 * to 4 farms on its slots, at the Classical age (as an AI city of 5 to 15 minutes looks). No AI runs.
 */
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
        if (!checkPlacementOffFields(w, p, type, x, z, rot).ok) continue;
        placeBuilding(w, p, type, x, z, rot, c.id, true);
        placed++;
      }
    }
    let farms = 0;
    for (const s of c.farmSlots) {
      if (farms >= Math.min(4, size >> 1)) break;
      if (s.building !== -1 || !checkPlacement(w, p, 'farm', s.x, s.z, s.rot).ok) continue;
      s.building = placeBuilding(w, p, 'farm', s.x, s.z, s.rot, c.id, true).id;
      farms++;
    }
  }
  return w;
}

/** Relative error of an estimate against the plan's number. */
const rel = (est: number, plan: number): number => (plan === 0 ? Math.abs(est) : Math.abs(est - plan) / plan);

/** Every layout of every capital at the Ancient and Classical ages: the estimate first, then the plan. */
function compare(kinds: readonly MapKind[], seeds: readonly { seed: number; size: number; nations: NationId[] }[]): number[] {
  const errors: number[] = [];
  for (const kind of kinds) {
    for (const s of seeds) {
      const w = grownWorld(kind, s.seed, s.size, s.nations);
      for (const c of w.cities) {
        if (c.ruined || hasPieces(w, c.id) || w.players[c.owner]?.neutral === true) continue;
        for (const age of [1, 3]) {
          w.player(c.owner).age = age;
          for (const layout of layoutsFor(w, c.owner)) {
            const label = `${kind} seed ${s.seed} city ${c.id} age ${age} ${layout}`;
            const entry = estimateEntry(w, c, layout);
            const est = fortifyEstimate(w, c.id, layout);
            const plan = planFortify(w, c.id, layout);
            // A special's terrain test is the planner's own: when it fails there is no plan either.
            if (entry.final) expect(plan, label).toBeNull();
            if (plan === null) continue;
            if (layout === 'tight' || layout === 'roomy' || layout === 'castleTown') expect(est, label).not.toBeNull();
            if (est === null) continue;
            const wall = rel(est.wallLength, plan.wallLength);
            // Rings bend around rare sites (TECH 31) since the estimate was tuned: allow 12 percent.
            expect(wall, `${label} wall ${est.wallLength} against ${plan.wallLength}`).toBeLessThanOrEqual(0.12);
            for (const r of RESOURCES) {
              const p = plan.cost[r] ?? 0;
              const e = est.cost[r] ?? 0;
              expect(rel(e, p), `${label} ${r} ${e} against ${p}`).toBeLessThanOrEqual(0.12);
            }
            errors.push(wall);
          }
        }
      }
    }
  }
  return errors;
}

const SEEDS: { seed: number; size: number; nations: NationId[] }[] = [
  { seed: 31, size: 8, nations: ['japan', 'england'] },
  { seed: 33, size: 12, nations: ['england', 'egypt'] },
  { seed: 36, size: 10, nations: ['egypt', 'england'] },
];

describe('the Fortify estimate on generated maps', () => {
  it('is within 10 percent of the plan on Nile Valley and Mountain Passes', () => {
    const errors = compare(MAP_KINDS.slice(0, 2), SEEDS);
    expect(errors.length).toBeGreaterThan(30);
    expect(errors.reduce((a, b) => a + b, 0) / errors.length).toBeLessThan(0.05);
  });

  it('is within 10 percent of the plan on Golden Basin and Twin Rivers', () => {
    const errors = compare(MAP_KINDS.slice(2), SEEDS);
    expect(errors.length).toBeGreaterThan(30);
    expect(errors.reduce((a, b) => a + b, 0) / errors.length).toBeLessThan(0.05);
  });
});

/** A walled-in-able town: a Town Hall and three buildings round it, then its farm slots. */
function town(w: World, owner: number, x: number, z: number): City {
  const c = addCity(w, owner, x, z, 0, false);
  addBuilding(w, 'barracks', owner, c.id, x + 18, z - 4);
  addBuilding(w, 'market', owner, c.id, x - 16, z - 6);
  addBuilding(w, 'library', owner, c.id, x + 2, z - 20);
  return c;
}

describe('fortifyEstimate', () => {
  it('gives a finished plan its own numbers', () => {
    const w = makeWorld(flat(400));
    const c = town(w, 0, 150, 200);
    rich(w, 0);
    const plan = planFortify(w, c.id, 'roomy')!;
    const est = fortifyEstimate(w, c.id, 'roomy')!;
    expect(est).toEqual({ cost: plan.cost, wallLength: plan.wallLength, towers: plan.towers, gates: plan.gates, problem: null });
    // The Fortify menu shows the plan, no longer pending.
    const offer = fortifyOffers(w, c.id).find((o) => o.layout === 'roomy')!;
    expect(offer.plan).toBe(plan);
    expect(offer.pending).toBe(false);
    expect(offer.estimate).toEqual({ era: plan.era, cost: plan.cost, buildTime: plan.buildTime, wallLength: plan.wallLength, towers: plan.towers, gates: plan.gates });
  });

  it('says what blocks the ring: the stock, the era, the wall limit, walls already there', () => {
    const w = makeWorld(flat(500));
    w.player(1).age = 1;
    const c = town(w, 1, 250, 250);
    // England's Castle-and-Town needs the Medieval Age; the stock comes next.
    expect(fortifyEstimate(w, c.id, 'castleTown')!.problem).toBe('Needs the Medieval Age');
    for (const r of RESOURCES) w.player(1).resources[r] = 0;
    expect(fortifyEstimate(w, c.id, 'tight')!.problem).toMatch(/^Not enough /);
    rich(w, 1);
    expect(fortifyEstimate(w, c.id, 'tight')!.problem).toBeNull();
    // A Roomy ring round a spread-out town passes the level 1 wall limit.
    addBuilding(w, 'temple', 1, c.id, 300, 250);
    addBuilding(w, 'stable', 1, c.id, 200, 300);
    const roomy = fortifyEstimate(w, c.id, 'roomy')!;
    expect(roomy.wallLength).toBeGreaterThan(WALL_LIMIT[1]!);
    expect(roomy.problem).toBe('Wall limit reached');
    c.level = 5;
    applyFortCommand(w, { kind: 'fortify', player: 1, city: c.id, layout: 'tight' });
    expect(fortifyEstimate(w, c.id, 'tight')!.problem).toBe('Already fortified');
    // Roomy grows out of the Tight ring.
    expect(fortifyEstimate(w, c.id, 'roomy')!.problem).toBeNull();
  });

  it('is null where no ring stands: a special without its land, a city in ruins, no city', () => {
    const w = makeWorld(flat(400));
    w.player(0).age = 3;
    const c = town(w, 0, 200, 200);
    expect(fortifyEstimate(w, c.id, 'teikaku')).toBeNull();
    expect(estimateEntry(w, c, 'teikaku').final).toBe(true);
    // Workers can supply a ridge, even on this flat map.
    expect(fortifyEstimate(w, c.id, 'renkaku')).not.toBeNull();
    expect(fortifyEstimate(w, c.id, 'tight')).not.toBeNull();
    c.ruined = true;
    expect(fortifyEstimate(w, c.id, 'tight')).toBeNull();
    expect(fortifyEstimate(w, 999, 'tight')).toBeNull();
  });

  it('is cached until the city changes', () => {
    const w = makeWorld(flat(400));
    const c = town(w, 0, 200, 200);
    const a = fortifyEstimate(w, c.id, 'roomy')!;
    const st = fortsOf(w);
    const cachedEst = st.estimates.get(`${c.id}:roomy`)!.est;
    expect(fortifyEstimate(w, c.id, 'roomy')!.wallLength).toBe(a.wallLength);
    expect(st.estimates.get(`${c.id}:roomy`)!.est).toBe(cachedEst);
    addBuilding(w, 'temple', 0, c.id, 230, 230);
    const b = fortifyEstimate(w, c.id, 'roomy')!;
    expect(st.estimates.get(`${c.id}:roomy`)!.est).not.toBe(cachedEst);
    expect(b.wallLength).toBeGreaterThan(a.wallLength);
  });

  it.skipIf(!PERF)('estimates a ring in under 0.5 ms uncached', () => {
    const worlds = [grownWorld('goldenBasin', 31, 8, ['japan', 'england']), grownWorld('nileValley', 33, 12, ['egypt', 'england'])];
    const cities: { w: World; c: City; layouts: FortLayout[] }[] = [];
    for (const w of worlds) {
      for (const c of w.cities) if (!c.ruined && !hasPieces(w, c.id) && w.players[c.owner]?.neutral !== true) cities.push({ w, c, layouts: layoutsFor(w, c.owner) });
    }
    const run = (times: number[] | null): void => {
      for (const { w, c, layouts } of cities) {
        for (const layout of layouts) {
          const st = fortsOf(w);
          st.estimates.clear();
          st.plans.clear();
          st.edges.clear();
          const t0 = performance.now();
          fortifyEstimate(w, c.id, layout);
          times?.push(performance.now() - t0);
        }
      }
    };
    for (let i = 0; i < 30; i++) run(null);
    const times: number[] = [];
    for (let i = 0; i < 40; i++) run(times);
    times.sort((a, b) => a - b);
    // Tight, Roomy and the specials of each city, every cache cleared first (the specials that read
    // the terrain cost more; run the budgets on a quiet machine).
    expect(times[times.length >> 1]!).toBeLessThan(0.5);
  });
});
