import { describe, expect, it } from 'vitest';
import { MAP_KINDS } from '../../src/data/maps';
import { rectsOverlap } from '../../src/sim/cities/geometry';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { fortifyEstimate, planFortify } from '../../src/sim/forts';
import { cityGeo } from '../../src/sim/forts/citygeo';
import { floodPlan } from '../../src/sim/forts/flood';
import { planDrafts } from '../../src/sim/forts/plan';
import { generateMap } from '../../src/sim/map/generate';
import type { City } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { addBuilding, addCity, flat, makeWorld, shapedMap } from './fortsHelpers';

function checkSquare(w: World, city: City): number {
  const estimate = fortifyEstimate(w, city.id, 'squareFort');
  const plan = planFortify(w, city.id, 'squareFort')!;
  expect(plan).not.toBeNull();
  expect(estimate).toMatchObject({ wallLength: plan.wallLength, gates: plan.gates, towers: 4, cost: plan.cost });
  const towers = plan.pieces.filter((p) => p.type === 'tower');
  expect(towers).toHaveLength(4);
  const distances = towers.flatMap((a, i) => towers.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.z - b.z))).sort((a, b) => a - b);
  const side = distances[0]!;
  for (const d of distances.slice(1, 4)) expect(d).toBeCloseTo(side);
  for (const d of distances.slice(4)) expect(d).toBeCloseTo(side * Math.SQRT2);
  for (const p of plan.pieces) for (const b of w.buildings) {
    expect(rectsOverlap(p.x, p.z, p.w / 2, p.d / 2, p.rot, b.x, b.z, b.w / 2, b.d / 2, b.rot, 0)).toBe(false);
  }
  const drafts = planDrafts(plan)!;
  const door = cityGeo(w, city).door;
  expect(floodPlan(w.map.nav, drafts, door, [], true).out).toBe(false);
  const open = floodPlan(w.map.nav, drafts, door, [], false);
  expect(open.out).toBe(true);
  expect(open.gates.every(Boolean)).toBe(true);
  return side;
}

describe('English Square Fort geometry', () => {
  it.each(MAP_KINDS)('fits the starting capital on %s', (kind) => {
    const w = makeWorld(generateMap(5, { width: 640, depth: 640, kind, players: 2 }));
    setupSkirmishPlayer(w, 1);
    expect(checkSquare(w, w.getCity(w.player(1).capital)!)).toBeLessThanOrEqual(50);
  });

  it.each([1, 3, 5])('keeps a compact ring around a rotated hall despite distant city buildings in age %i', (age) => {
    const w = makeWorld(flat());
    w.player(1).age = age;
    const city = addCity(w, 1, 200, 200, 0.47);
    addBuilding(w, 'market', 1, city.id, 265, 200);
    addBuilding(w, 'farm', 1, city.id, 145, 195);
    expect(checkSquare(w, city)).toBeCloseTo(40);
  });

  it('adjusts the whole square to avoid fields and buildings on the original wall line', () => {
    const w = makeWorld(flat());
    const city = addCity(w, 1, 200, 200);
    addBuilding(w, 'farm', 1, city.id, 220, 200);
    addBuilding(w, 'barracks', 1, city.id, 180, 200);
    addBuilding(w, 'house', 1, city.id, 200, 180);
    expect(checkSquare(w, city)).toBeGreaterThan(40);
  });

  it('declines a site with no space for four towers or a usable gate', () => {
    const w = makeWorld(shapedMap(400, (x, z) => Math.hypot(x - 200, z - 200) < 15 ? 5 : 0));
    const city = addCity(w, 1, 200, 200);
    expect(fortifyEstimate(w, city.id, 'squareFort')).toBeNull();
    expect(planFortify(w, city.id, 'squareFort')).toBeNull();
  });
});
