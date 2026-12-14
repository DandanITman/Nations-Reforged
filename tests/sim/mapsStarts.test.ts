// Start areas of the version 1 maps (docs/TECH.md section 26.5): with every capital placed, each start
// has a woodcutter camp spot that passes the cities module's placement rules inside the level 1
// territory, mines on its stone and metal deposits, and room for its farm slots; and the ground the
// Fortify specials need (cliff or river edge, ridge, hill by water) lies at the starts of each map.

import { describe, expect, it } from 'vitest';
import { TERRITORY_RADIUS } from '../../src/data/buildings';
import { MAP_KINDS, MAP_SIDE, type MapKind, type MapSize } from '../../src/data/maps';
import type { NationId } from '../../src/data/nations';
import type { PlayerInfo } from '../../src/data/players';
import { checkPlacement } from '../../src/sim/cities';
import { mineSpotBeside } from '../../src/sim/cities/deposits';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { fortifyOffers, planFortify, type FortifyOffer } from '../../src/sim/forts';
import { barrierAlong, findRidge, nearestWater, onHill } from '../../src/sim/forts/terrain';
import { generateMapWithInfo, type MapGenInfo } from '../../src/sim/map/generate';
import type { MapData } from '../../src/sim/map/types';
import { World } from '../../src/sim/World';

const SIZES: MapSize[] = ['small', 'normal', 'large'];
const SLOW = 240_000;
const NATIONS: NationId[] = ['japan', 'egypt', 'england', 'japan'];

const players = (n: number, first: NationId = 'japan'): PlayerInfo[] =>
  Array.from({ length: n }, (_, i) => ({
    id: i,
    name: `P${i}`,
    nation: i === 0 ? first : NATIONS[i]!,
    color: 0x404040 + i * 0x202020,
    isHuman: i === 0,
  }));

const gen = (kind: MapKind, n: number, size: MapSize, seed: number): { map: MapData; info: MapGenInfo } =>
  generateMapWithInfo(seed, { width: MAP_SIDE[size], depth: MAP_SIDE[size], kind, players: n });

/** A world with every player's skirmish start (capital, farm slots, territory). */
function startWorld(map: MapData, n: number, seed: number, first: NationId = 'japan'): World {
  const w = new World(map, { players: players(n, first), seed });
  for (let p = 0; p < n; p++) setupSkirmishPlayer(w, p);
  return w;
}

/** An offer's plan: the one it carries, else (still being made in slices, TECH 31) the full plan made now. */
const planOf = (w: World, city: number, offer: FortifyOffer) => offer.plan ?? planFortify(w, city, offer.layout);

/** A woodcutter spot within the level 1 territory that checkPlacement accepts: the planned one, else any. */
function woodcutterSpot(w: World, p: number, planned: { x: number; z: number }): { x: number; z: number; reason: string } | null {
  const th = w.getBuilding(w.getCity(w.player(p).capital)!.townHall)!;
  const at = (x: number, z: number): string => checkPlacement(w, p, 'woodcutter', x, z, Math.atan2(th.x - x, th.z - z)).reason;
  const first = at(planned.x, planned.z);
  if (first === '') return { x: planned.x, z: planned.z, reason: '' };
  for (let r = 20; r <= TERRITORY_RADIUS[1]! - 5; r += 3) {
    for (let a = 0; a < Math.PI * 2; a += 4 / r) {
      const x = th.x + Math.sin(a) * r;
      const z = th.z + Math.cos(a) * r;
      if (at(x, z) === '') return { x, z, reason: first };
    }
  }
  return null;
}

/** Widest arc (degrees) of directions from (x, z) that meet a cliff or deep water 20 to 66 m out (Teikaku). */
function edgeArc(map: MapData, x: number, z: number): number {
  const step = 4;
  const hits: boolean[] = [];
  for (let a = 0; a < 360; a += step) {
    const r = (a * Math.PI) / 180;
    const t = barrierAlong(map, x, z, Math.sin(r), Math.cos(r), 66);
    hits.push(t >= 20 && t <= 66);
  }
  let best = 0;
  for (let i = 0; i < hits.length; i++) {
    if (!hits[i] || hits[(i + hits.length - 1) % hits.length]) continue;
    let n = 0;
    while (n < hits.length && hits[(i + n) % hits.length]) n++;
    best = Math.max(best, n * step);
  }
  return hits.every((h) => h) ? 360 : best;
}

describe('version 1 map starts', { timeout: SLOW }, () => {
  for (const kind of MAP_KINDS) {
    it(`${kind}: every start can build a woodcutter camp, mines and farms from the first minute`, () => {
      for (const n of [2, 3, 4]) {
        for (const size of SIZES) {
          for (const seed of [1, 2]) {
            const { map, info } = gen(kind, n, size, seed);
            const label = `${kind} ${n}p ${size} seed ${seed}`;
            const w = startWorld(map, n, seed);
            for (let p = 0; p < n; p++) {
              const st = map.starts[p]!;
              const spot = woodcutterSpot(w, p, info.starts[p]!.woodcutter);
              expect(spot, `${label} start ${p}`).not.toBeNull();
              // The planned spot itself passes.
              expect(spot!.reason, `${label} start ${p}`).toBe('');
              expect(Math.hypot(spot!.x - st.x, spot!.z - st.z), label).toBeLessThan(TERRITORY_RADIUS[1]!);
              const th = w.getBuilding(w.getCity(w.player(p).capital)!.townHall)!;
              for (const kindD of ['stone', 'metal'] as const) {
                const d = map.deposits.find((x) => x.kind === kindD && Math.hypot(x.x - st.x, x.z - st.z) <= 55)!;
                expect(d, `${label} start ${p} ${kindD}`).toBeDefined();
                // A mine fits beside it (play-test round 5: next to the deposit, not on it).
                const fits = mineSpotBeside(w, p, d, Math.atan2(th.x - d.x, th.z - d.z), { x: 0, z: 0, rot: 0 });
                expect(fits, `${label} start ${p} ${kindD} mine`).toBe(true);
              }
              const city = w.getCity(w.player(p).capital)!;
              expect(city.farmSlots.length, `${label} start ${p} farm slots`).toBeGreaterThanOrEqual(8);
            }
          }
        }
      }
    });
  }

  it('puts ground for the Fortify specials at the starts: hills by water, cliff edges, ridges', () => {
    const want: Record<MapKind, (map: MapData, x: number, z: number) => boolean> = {
      nileValley: (map, x, z) => onHill(map, x, z) && nearestWater(map, x, z) !== null,
      mountainPasses: (map, x, z) => edgeArc(map, x, z) >= 50,
      goldenBasin: (map, x, z) => findRidge(map, x, z) !== null,
      twinRivers: (map, x, z) => findRidge(map, x, z) !== null || (onHill(map, x, z) && nearestWater(map, x, z) !== null),
      openPlains: (map, x, z) => onHill(map, x, z) && nearestWater(map, x, z) !== null,
      rollingHills: (map, x, z) => findRidge(map, x, z) !== null,
      lakelands: (map, x, z) => onHill(map, x, z) && nearestWater(map, x, z) !== null,
      desert: (map, x, z) => onHill(map, x, z) && nearestWater(map, x, z) !== null,
    };
    for (const kind of MAP_KINDS) {
      for (const n of [2, 3, 4]) {
        for (const seed of [3, 4]) {
          const { map } = gen(kind, n, 'normal', seed);
          for (const st of map.starts) expect(want[kind](map, st.x, st.z), `${kind} ${n}p seed ${seed}`).toBe(true);
        }
      }
    }
  });

  it('fits the plain Fortify rings around every capital', () => {
    for (const kind of MAP_KINDS) {
      for (const n of [2, 4]) {
        const { map } = gen(kind, n, n === 2 ? 'small' : 'normal', 7);
        const w = startWorld(map, n, 7, 'england');
        for (let p = 0; p < n; p++) {
          w.player(p).age = 3;
          const city = w.player(p).capital;
          for (const offer of fortifyOffers(w, city)) {
            if (offer.layout === 'tight' || offer.layout === 'roomy' || offer.layout === 'castleTown') {
              expect(planOf(w, city, offer), `${kind} ${n}p player ${p} ${offer.layout}`).not.toBeNull();
            }
          }
        }
      }
    }
  });

  it('offers the special to a nation that has it, at its capital', () => {
    const cases: { kind: MapKind; nation: NationId; layout: string }[] = [
      { kind: 'mountainPasses', nation: 'japan', layout: 'teikaku' },
      { kind: 'goldenBasin', nation: 'japan', layout: 'renkaku' },
      { kind: 'nileValley', nation: 'egypt', layout: 'cataract' },
    ];
    for (const c of cases) {
      for (const seed of [5, 6]) {
        const { map } = gen(c.kind, 2, 'normal', seed);
        const w = startWorld(map, 2, seed, c.nation);
        w.player(0).age = 3;
        const city = w.player(0).capital;
        const offer = fortifyOffers(w, city).find((o) => o.layout === c.layout);
        expect(offer, `${c.kind} seed ${seed}`).toBeDefined();
        expect(planOf(w, city, offer!), `${c.kind} seed ${seed} ${c.layout}`).not.toBeNull();
      }
    }
  });
});
