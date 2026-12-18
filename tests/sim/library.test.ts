import { expect, it } from 'vitest';
import { ageDef } from '../../src/data/ages';
import { NATIONS, type NationId } from '../../src/data/nations';
import { getTech, siteTechs, TECHS } from '../../src/data/techs';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { applyResearch, researchOffer, researchProblem } from '../../src/sim/economy/research';
import { econOf } from '../../src/sim/economy/state';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

const nations = Object.keys(NATIONS) as NationId[];

function town(nation: NationId) {
  const w = new World(flatMap(400), { players: [{ ...PLAYERS[0]!, nation }], seed: 47 });
  setupSkirmishPlayer(w, 0);
  const ps = w.player(0);
  ps.governor = 'off';
  const c = w.getCity(ps.capital)!;
  function build(type: 'library' | 'house' | 'market', dx: number) {
    const b = placeBuilding(w, 0, type, c.x + dx, c.z, 0, c.id, false);
    finishBuilding(w, econOf(w), b);
    return b;
  }
  function learn(...ids: string[]) {
    ps.techs.push(...ids);
    applyResearch(w, econOf(w), 0);
  }
  return { w, ps, build, learn };
}

it('makes each national curriculum reachable and reserves all four final levels for China and Rome', () => {
  const curricula = new Set<string>();
  for (const nation of nations) {
    const { w, ps, build } = town(nation);
    const lib = build('library', 24);
    ps.age = 5;
    const advanced = nation === 'chinese' || nation === 'rome';
    const subjects = siteTechs('library', nation, false).map(t => t.id);
    expect(subjects).toHaveLength(advanced ? 6 : 4);
    curricula.add(subjects.join(','));
    for (const tech of TECHS.filter(t => t.at === 'library')) {
      const offered = tech.track ? tech.level <= (advanced ? 4 : 3) : subjects.includes(tech.id);
      expect(researchOffer(w, 0, tech.id) !== null, nation + ' ' + tech.id).toBe(offered);
      expect(researchProblem(w, lib, tech.id) === '', nation + ' ' + tech.id).toBe(offered);
      if (offered) ps.techs.push(tech.id);
    }
  }
  expect(curricula.size).toBe(nations.length);
});

it('checks the national limit when applying a direct order, without spending the price', () => {
  const { w, ps, build, learn } = town('inca'); // Uses Roman art, not Roman research.
  const lib = build('library', 24);
  ps.age = 5;
  learn('military_1', 'military_2', 'military_3');
  Object.assign(ps.resources, getTech('military_4')!.cost);
  w.issue({ kind: 'research', player: 0, building: lib.id, tech: 'military_4' });
  w.step();
  expect(lib.research).toBeNull();
  expect(ps.resources.wealth).toBe(700);
});

it('gives China the largest opening and housing cap, and Military eight spaces per rank', () => {
  for (const nation of nations) {
    const { ps, build, learn } = town(nation);
    expect(ps.popCap).toBe(nation === 'chinese' ? 45 : 30);
    build('house', 24);
    const base = ps.popCap;
    expect(base).toBe(nation === 'chinese' ? 61 : 35);
    for (let i = 1; i <= (nation === 'chinese' || nation === 'rome' ? 4 : 3); i++) {
      learn('military_' + i);
      expect(ps.popCap).toBe(base + 8 * i);
    }
  }
});

it('keeps a fully developed Chinese city ahead of even a residential district with ten tailor shops', () => {
  function capacity(nation: 'chinese' | 'byzantines') {
    const { w, ps, build, learn } = town(nation);
    const city = w.getCity(ps.capital)!;
    for (let i = 0; i < 10; i++) {
      const house = build('house', (i < 5 ? -1 : 1) * (18 + 6 * (i % 5)));
      if (nation === 'byzantines') {
        house.floor = 2;
        house.additions = ['by_tailor'];
      }
    }
    city.level = 5;
    if (nation === 'byzantines') city.charter = 'housing';
    learn('military_1', 'military_2', 'military_3', 'civic_1', 'civic_2', 'civic_3');
    if (nation === 'chinese') learn('military_4', 'civic_4', 'sanitation');
    return ps.popCap;
  }
  expect(capacity('byzantines')).toBe(321);
  expect(capacity('chinese')).toBeGreaterThan(321);
});

it('keeps Classical accessible and increases the price and duration of all subsequent playable ages', () => {
  expect(ageDef(2)).toMatchObject({ time: 40, cost: { food: 250, wealth: 100 } });
  for (const [age, oldPrice, oldTime] of [[3, 800, 55], [4, 1650, 70], [5, 2650, 85]]) {
    const def = ageDef(age);
    expect(Object.values(def.cost).reduce((a, n) => a + n, 0)).toBeGreaterThanOrEqual(1.25 * oldPrice);
    expect(def.time).toBeGreaterThanOrEqual(1.3 * oldTime);
  }
});

it('books a single merchant purchase on arrival, independently of passive Commerce and population', () => {
  const { w, ps, learn, build } = town('chinese');
  const market = build('market', 24);
  learn('commerce_1');
  w.step();
  expect(ps.nextMerchant).toBeUndefined();
  const pop = ps.pop, wealth = ps.resources.wealth;
  learn('commerce_2');
  const arrivals: number[] = [];
  let seq = w.events.lastSeq;
  for (let i = 0; i < 1200; i++) {
    w.step();
    seq = w.events.forEachSince(seq, e => {
      if (e.kind === 'tradeArrived' && e.visitor) {
        expect(Math.hypot(e.x - market.x, e.z - market.z)).toBeLessThan(12);
        arrivals.push(e.amount);
      }
    });
  }
  expect(arrivals).toHaveLength(1);
  expect(arrivals[0]).toBeGreaterThanOrEqual(26);
  expect(ps.pop).toBe(pop);
  expect(ps.resources.wealth - wealth).toBeCloseTo(12 + arrivals[0]!);
  expect(ps.stats.gathered.wealth).toBeCloseTo(12 + arrivals[0]!);
  learn('commerce_3', 'commerce_4');
  expect(econOf(w).players[0]!.fx.commercePerMinute).toBe(36);
});

it('lets visitors use a Town Hall alone and cancels an unpaid trip if it falls', () => {
  const { w, ps, learn } = town('japan');
  learn('commerce_1', 'commerce_2');
  for (let i = 0; i < 340; i++) w.step();
  const v = ps.merchantVisit!;
  expect(v.paid).toBe(false);
  const host = w.getBuilding(v.buyer.house)!;
  expect(host.type).toBe('town_hall');
  host.state = 'razed';
  w.step();
  expect(ps.merchantVisit).toBeNull();
  expect(v.paid).toBe(false);
});
