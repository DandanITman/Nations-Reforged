// Round 18: what the eastern buildings earn is shown where somebody brings it in, worth what really came in.
import { describe, expect, it } from 'vitest';
import type { BuildingTypeId } from '../../src/data/buildings';
import type { NationId } from '../../src/data/nations';
import { placeBuilding } from '../../src/sim/economy/construction';
import { civilTypeId } from '../../src/sim/economy/skirmish';
import { econOf } from '../../src/sim/economy/state';
import { flushIncome } from '../../src/sim/economy/gather';
import { stepEastern } from '../../src/sim/nations/eastern';
import { add, stock } from '../../src/sim/nations/easternRules';
import type { Building, SimEvent } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { addCity, flat, FORT_PLAYERS, rich } from './fortsHelpers';

type Delivered = Extract<SimEvent, { kind: 'delivered' }>;

function town(nation: NationId) {
  const map = flat();
  for (let i = 0; i < 16; i++) map.trees.push({ x: 140 + (i % 8) * 2, z: 136 + (i >> 3) * 3, kind: 1, rot: 0, scale: 1 });
  const w = new World(map, { seed: 94, players: [{ ...FORT_PLAYERS[0]!, nation }, FORT_PLAYERS[1]!] });
  rich(w, 0, 1000);
  w.player(0).age = 4;
  w.player(0).governor = 'off';
  const city = addCity(w, 0, 120, 120);
  const site = (type: BuildingTypeId, x = 145, z = 120): Building => placeBuilding(w, 0, type, x, z, 0, city.id, true);
  const minutes = (n: number): Delivered[] => {
    const got: Delivered[] = [];
    let seq = w.events.lastSeq;
    for (let i = 0; i < 60 * n; i++) {
      w.time++;
      stepEastern(w, 1);
      flushIncome(w, econOf(w), 1);
      seq = w.events.forEachSince(seq, (e) => { if (e.kind === 'delivered') got.push(e); });
    }
    return got;
  };
  return { w, city, site, minutes };
}
const sum = (list: Delivered[], res: string): number => list.filter((e) => e.res === res).reduce((a, e) => a + e.amount, 0);

describe('deliveries of the eastern nations', () => {
  it.each([
    ['byzantines', 'house', 'by_baker', 'food', 20, 2],
    ['byzantines', 'house', 'by_tailor', 'wealth', 10, 2],
    ['byzantines', 'house', 'by_books', 'knowledge', 15, 2],
    ['byzantines', 'house', 'by_jeweler', 'wealth', 18, 2],
    ['byzantines', 'house', 'by_cellar_treasury', 'wealth', 12, 1],
    ['kievan_rus', 'forge', 'kr_guild_furrier', 'wealth', 16, 1],
    ['kievan_rus', 'market', 'none', 'wealth', 24, 3],
  ] as const)('%s %s %s: the numbers shown add up to the income', (nation, type, addition, res, perMinute, arrivals) => {
    const { w, site, minutes } = town(nation);
    const b = site(type);
    if (addition !== 'none') add(b, addition);
    const before = w.player(0).resources[res];
    const list = minutes(2);
    expect(list).toHaveLength(arrivals * 2);
    expect(sum(list, res)).toBeCloseTo(perMinute * 2);
    expect(w.player(0).resources[res] - before).toBeCloseTo(perMinute * 2, 0);
  });

  it('shows nothing while the jeweler has no metal or the bell shuts the fair', () => {
    const a = town('byzantines');
    add(a.site('house'), 'by_jeweler');
    a.w.player(0).resources.metal = 0;
    expect(a.minutes(1)).toHaveLength(0);
    const r = town('kievan_rus');
    r.site('market');
    r.city.bell = true;
    expect(r.minutes(1)).toHaveLength(0);
  });

  it('the fair\'s merchants come from a wood or the edge of the map, and go back there', () => {
    const map = flat();
    for (let i = 0; i < 12; i++) map.trees.push({ x: 140 + (i % 4) * 2, z: 60 + (i >> 2) * 2, kind: 1, rot: 0, scale: 1 });
    const w = new World(map, { seed: 94, players: [{ ...FORT_PLAYERS[0]!, nation: 'kievan_rus' }, FORT_PLAYERS[1]!] });
    w.player(0).governor = 'off';
    placeBuilding(w, 0, 'market', 145, 120, 0, addCity(w, 0, 120, 120).id, true);
    const hidden = (x: number, z: number): boolean =>
      map.trees.some((t) => Math.hypot(t.x - x, t.z - z) < 12) || Math.min(x, z, map.width - x, map.depth - z) < 20;
    const seen = new Map<number, { x: number; z: number }>();
    let gone = 0;
    for (let i = 0; i < 20 * 300; i++) {
      w.step();
      const out = new Set<number>();
      for (const s of w.squads) {
        if (!s.delivery || s.destroyed) continue;
        out.add(s.id);
        if (!seen.has(s.id)) expect(hidden(s.anchor.x, s.anchor.z)).toBe(true);
        seen.set(s.id, { ...s.anchor });
      }
      for (const [id, at] of seen) {
        if (out.has(id)) continue;
        gone++;
        expect(hidden(at.x, at.z)).toBe(true);
        seen.delete(id);
      }
    }
    expect(gone).toBeGreaterThan(1);
  }, 20000);

  it('a Chinese batch is handed over at the hall when it is done', () => {
    const { w, city, site, minutes } = town('chinese');
    const kiln = site('market');
    add(kiln, 'cn_porcelain');
    stock(kiln).cnMode = 2;
    const wealth = w.player(0).resources.wealth;
    const list = minutes(2);
    expect(list.map((e) => e.amount)).toEqual([20, 20, 20, 20]);
    expect(w.player(0).resources.wealth - wealth).toBeCloseTo(80);
    const hall = w.getBuilding(city.townHall)!;
    expect(Math.hypot(list[0]!.x - hall.x, list[0]!.z - hall.z)).toBeLessThan(hall.d);
  });

  it('a Persian attraction pays nothing by itself: the inn shows what its caravans pay, the carpet included', () => {
    const { w, site, minutes } = town('persians');
    const inn = site('market'), house = site('house', 120, 150), temple = site('temple', 90, 120);
    add(house, 'pe_carpet');
    add(temple, 'pe_garden');
    temple.practice = 'garden';
    const wealth = w.player(0).resources.wealth;
    expect(minutes(2)).toHaveLength(0);
    expect(w.player(0).resources.wealth).toBe(wealth);
    const caravan = w.spawnSquad(1, civilTypeId(w.players[1]!.nation, 'caravan'), { x: inn.x + 10, z: inn.z }, 0);
    caravan.job = { kind: 'trade', route: 23 };
    const list = minutes(2);
    expect(list.map((e) => [e.res, e.amount])).toEqual([['wealth', 8 + 2 * 3]]);
    expect(w.player(0).resources.wealth - wealth).toBeCloseTo(14);
  });
});
