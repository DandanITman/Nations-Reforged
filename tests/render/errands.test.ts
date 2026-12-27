// Round 18: customers, porters and the trapper come out of a door, are at the counter as the +N rises, and go in again.
import { describe, expect, it } from 'vitest';
import { legacyService } from '../../src/data/legacy';
import type { NationId } from '../../src/data/nations';
import { Errands, wayIn, type Standing } from '../../src/render/buildings/Errands';
import { buildModel } from '../../src/render/buildings/models';
import { serviceVariant } from '../../src/render/buildings/serviceLooks';
import type { Townspeople } from '../../src/render/buildings/townspeople';
import { civilTypeId } from '../../src/sim/economy/skirmish';
import { add } from '../../src/sim/nations/easternRules';
import type { Building } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { addBuilding, addCity, flat, FORT_PLAYERS } from '../sim/fortsHelpers';

interface Person { x: number; y: number; z: number; role: string }

function setup(nation: NationId) {
  const map = flat();
  for (let i = 0; i < 12; i++) map.trees.push({ x: 160 + (i % 4) * 5, z: 142 + (i >> 2) * 5, kind: 1, rot: 0, scale: 1 });
  const w = new World(map, { seed: 5, players: [{ ...FORT_PLAYERS[0]!, nation }, FORT_PLAYERS[1]!] });
  const city = addCity(w, 0, 120, 120);
  const people: Person[] = [];
  const crowd = { add: (x: number, y: number, z: number, _f: number, _n: NationId, _c: number, _s: number, role: string) => people.push({ x, y, z, role }) };
  const known = new Map<number, Standing>();
  const errands = new Errands(w, crowd as unknown as Townspeople, (id) => known.get(id));
  const stand = (b: Building): Standing => {
    const model = buildModel(b.type, nation, 2, serviceVariant(nation, b.type, -1, legacyService(nation, b.type), b.additions));
    const s: Standing = { b, model, owner: 0, x: b.x, y: 0, z: b.z, rot: b.rot, cos: Math.cos(b.rot), sin: Math.sin(b.rot), d: b.d, kz: b.d / model.d };
    known.set(b.id, s);
    return s;
  };
  stand(w.getBuilding(city.townHall)!);
  const at = (s: Standing, t: number): Person[] => {
    people.length = 0;
    errands.begin(t);
    errands.draw(s, 0, 0);
    return [...people];
  };
  return { w, city, stand, at };
}

describe('people on errands', () => {
  it('find the way up to the counter of a shop and into a hall', () => {
    for (const type of ['house', 'market', 'town_hall', 'forge'] as const) {
      const m = buildModel(type, 'byzantines', 2);
      const way = wayIn(m, 0.7);
      expect(way.length, type).toBeGreaterThan(3);
      expect(way[0], type).toBeCloseTo(m.d / 2);
      expect(way.every(Number.isFinite), type).toBe(true);
      expect(Math.max(...way.filter((_, i) => i % 2 === 1)), type).toBeLessThan(3);
    }
  });

  it('a customer stands at the baker as the food counts, and is indoors in between', () => {
    const { w, city, stand, at } = setup('byzantines');
    const shop = addBuilding(w, 'house', 0, city.id, 145, 120);
    add(shop, 'by_baker');
    const s = stand(shop);
    at(s, 0);
    const paid = 30 * 40 - shop.id * 7;
    const here = at(s, paid).filter((p) => Math.hypot(p.x - shop.x, p.z - shop.z) < shop.d / 2 + 0.5);
    expect(here.map((p) => p.role)).toEqual(['talk']);
    // The loaf goes home with him.
    let basket = false, most = 0;
    for (let t = 0; t < 60; t++) {
      const now = at(s, paid + t);
      most = Math.max(most, now.length);
      basket ||= now.some((p) => p.role === 'basket');
    }
    expect(basket).toBe(true);
    expect(most).toBeLessThanOrEqual(3);
  });

  it('the trapper walks to his traps by the trees and is home as the furs count', () => {
    const { w, city, stand, at } = setup('kievan_rus');
    const lodge = addBuilding(w, 'woodcutter', 0, city.id, 150, 140);
    lodge.practice = 'fur';
    const s = stand(lodge);
    at(s, 0);
    const paid = 60 * 20 - lodge.id * 7;
    let kneels = 0, far = 0;
    let last: Person | undefined;
    for (let t = -59; t < 0; t++) {
      const [p, ...more] = at(s, paid + t);
      expect(more).toHaveLength(0);
      if (!p) continue;
      if (p.role === 'kneel') kneels++;
      far = Math.max(far, Math.hypot(p.x - lodge.x, p.z - lodge.z));
      last = p;
    }
    expect(kneels).toBeGreaterThan(4);
    expect(far).toBeGreaterThan(6);
    expect(last!.role).toBe('pelts');
    expect(Math.hypot(last!.x - lodge.x, last!.z - lodge.z)).toBeLessThan(lodge.d / 2 + 2);
  });

  it('a gardener waters the Paradise Garden, a neighbour sits by the water and a guest of the inn comes over', () => {
    const { w, city, stand, at } = setup('persians');
    const temple = addBuilding(w, 'temple', 0, city.id, 150, 120);
    const before = stand(temple);
    expect(Errands.wants(w, temple)).toBe(false);
    for (let t = 0; t < 60; t++) expect(at(before, t)).toHaveLength(0);

    temple.practice = 'garden';
    add(temple, 'pe_garden');
    stand(addBuilding(w, 'market', 0, city.id, 150, 145));
    const s = stand(temple);
    expect(Errands.wants(w, temple)).toBe(true);
    const seen = new Set<string>();
    let most = 0;
    for (let t = 100; t < 260; t += 0.5) {
      const now = at(s, t);
      most = Math.max(most, now.length);
      for (const p of now) {
        const x = Math.abs(p.x - temple.x), z = p.z - temple.z;
        if (p.role !== 'walker') seen.add(p.role);
        // Nobody walks through the flower beds.
        if (p.role !== 'sit') expect(x < 4.4 && z > -4.4 && z < 4.4, p.role + ' at ' + x + ', ' + z).toBe(false);
      }
    }
    expect([...seen].sort()).toEqual(['can', 'fill', 'sit', 'talk', 'water']);
    expect(most).toBeLessThanOrEqual(5);
  });

  it('the weaver works at the loom and is at the inn with a carpet as a caravan pays there', () => {
    const { w, city, stand, at } = setup('persians');
    const house = addBuilding(w, 'house', 0, city.id, 150, 120);
    expect(at(stand(house), 0)).toHaveLength(0);
    add(house, 'pe_carpet');
    const inn = addBuilding(w, 'market', 0, city.id, 150, 142);
    stand(inn);
    const s = stand(house);
    for (let t = 1; t < 20; t++) {
      const [p, ...more] = at(s, t);
      expect(more).toHaveLength(0);
      expect(p!.role).toBe('weave');
      expect(p!.z - house.z).toBeGreaterThan(1.6);
      expect(p!.z - house.z).toBeLessThan(2.3);
    }
    // A caravan from a Free City comes down the road, and 28 m from the inn it pays.
    const guest = w.spawnSquad(0, civilTypeId('persians', 'caravan'), { x: 150, z: 230 }, 0);
    guest.guest = true;
    let paid = 0, there = 0, home = false;
    for (let t = 20; t < 140; t += 0.1) {
      const d = Math.hypot(guest.anchor.x - inn.x, guest.anchor.z - inn.z);
      if (d > 6) guest.anchor.z -= guest.type.walkSpeed * 0.1;
      if (!paid && d <= 28) paid = t;
      const [p] = at(s, t);
      if (p?.role === 'rug') there = t;
      else if (there && p?.role === 'weave') home = true;
    }
    expect(there).toBeGreaterThan(0);
    expect(Math.abs(there - paid)).toBeLessThan(3);
    expect(home).toBe(true);
  });
});
