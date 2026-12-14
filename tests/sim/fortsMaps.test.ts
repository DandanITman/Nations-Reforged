// Fortify on generated maps (docs/TECH.md section 23.3): every plan the planner makes around a skirmish
// capital, in every era, keeps the inside sealed but for its gates and stays clear of buildings. The
// offers are read once their plans are made (TECH 31: fortifyOffers shows estimates until then).

import { describe, expect, it } from 'vitest';
import { BUILDINGS } from '../../src/data/buildings';
import { MAP_KINDS } from '../../src/data/maps';
import { rectsOverlap } from '../../src/sim/cities/geometry';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { fortifyOffers, planFortify } from '../../src/sim/forts';
import { floodPlan } from '../../src/sim/forts/flood';
import { planDrafts } from '../../src/sim/forts/plan';
import { generateMap } from '../../src/sim/map/generate';
import type { MapData } from '../../src/sim/map/types';
import { World } from '../../src/sim/World';
import { FORT_PLAYERS } from './fortsHelpers';

/** Plans every offer round both capitals of a 2 player skirmish on the map in 3 eras and checks them; how many it made. */
function checkPlans(map: MapData, seed: number, name: string): number {
  let plans = 0;
  const w = new World(map, { players: FORT_PLAYERS.slice(0, 2), seed });
  setupSkirmishPlayer(w, 0);
  setupSkirmishPlayer(w, 1);
  for (const age of [1, 3, 5]) {
    for (const p of [0, 1]) {
      w.player(p).age = age;
      const city = w.getCity(w.player(p).capital)!;
      const th = w.getBuilding(city.townHall)!;
      const door = { x: th.x + Math.sin(th.rot) * (th.d * 0.5 + 2.5), z: th.z + Math.cos(th.rot) * (th.d * 0.5 + 2.5) };
      for (const o of fortifyOffers(w, city.id)) if (o.pending === true) planFortify(w, city.id, o.layout);
      for (const offer of fortifyOffers(w, city.id)) {
        // Tight, Roomy and Castle-and-Town need no special ground: they always fit around a capital.
        if (offer.layout === 'tight' || offer.layout === 'roomy' || offer.layout === 'castleTown') {
          expect(offer.plan, `${name} seed ${seed} age ${age} ${offer.layout}`).not.toBeNull();
        }
        if (offer.plan === null) continue;
        plans++;
        const drafts = planDrafts(offer.plan)!;
        const label = `${name} seed ${seed} age ${age} player ${p} ${offer.layout}`;
        expect(floodPlan(map.nav, drafts, door, [], true).out, label).toBe(false);
        const open = floodPlan(map.nav, drafts, door, [], false);
        expect(open.out, label).toBe(true);
        expect(open.gates.every((g) => g), label).toBe(true);
        for (const d of drafts) {
          for (const b of w.buildings) {
            if (BUILDINGS[b.type].kind !== 'normal') continue;
            expect(rectsOverlap(d.x, d.z, d.w / 2, d.d / 2, d.rot, b.x, b.z, b.w / 2, b.d / 2, b.rot, 0), label).toBe(false);
          }
        }
      }
    }
  }
  return plans;
}

describe('plans on generated maps', () => {
  it('are sealed but for their gates, reachable through them, and clear of buildings', () => {
    let plans = 0;
    for (const seed of [3, 17, 42]) plans += checkPlans(generateMap(seed), seed, 'classic');
    expect(plans).toBeGreaterThan(20);
  });

  it('are sealed and clear on every map kind too', () => {
    for (const kind of MAP_KINDS) {
      const seed = 5;
      const plans = checkPlans(generateMap(seed, { width: 640, depth: 640, kind, players: 2 }), seed, kind);
      expect(plans, kind).toBeGreaterThan(6);
    }
  }, 120_000);
});
