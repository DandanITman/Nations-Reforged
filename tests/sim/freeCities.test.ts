import { describe, expect, it } from 'vitest';
import { withNeutral } from '../../src/game/match';
import { setupSkirmish } from '../../src/game/skirmish';
import { World } from '../../src/sim/World';
import { generateMap } from '../../src/sim/map/generate';
import { DEFAULT_RULES, MAP_SIDE } from '../../src/data/maps';
import { setupObjectives } from '../../src/sim/objectives';
import { econOf, civOf } from '../../src/sim/economy/state';
import { assignRoute, rebuildRoutes, stepCaravan } from '../../src/sim/economy/trade';
import { flipCity } from '../../src/sim/capture';
import { civilTypeId } from '../../src/sim/economy/skirmish';
import { stepFreeCities } from '../../src/sim/objectives/freeCities';
import { objOf } from '../../src/sim/objectives/state';
import { addBuilding, flat, FORT_PLAYERS } from './fortsHelpers';

function league(persians: number) {
  const players = withNeutral(FORT_PLAYERS.slice(0, 2).map((p, i) => i < persians ? { ...p, nation: 'persians' as const } : p));
  const w = new World(flat(640), { players, seed: 31 });
  setupSkirmish(w);
  setupObjectives(w);
  return w;
}

describe('Persian Free Cities', () => {
  it('adds one shared deterministic league only in matches with Persia', () => {
    const positions = (w: World) => w.cities.filter(c => c.freeCity).map(c => [c.x, c.z, c.name, c.freeCity!.specialty]);
    expect(positions(league(0))).toEqual([]);
    const world = league(1);
    const sites = positions(world);
    for (const city of world.cities.filter(c => c.freeCity)) {
      expect(world.buildings.filter(b => b.type === 'market' && b.city === city.id)).toHaveLength(1);
    }
    expect(sites.length).toBeGreaterThanOrEqual(3);
    expect(positions(league(2))).toEqual(sites);
  });
  it.each(['desert', 'openPlains'] as const)('seats free market towns on %s', kind => {
    const seed = 7;
    const players = withNeutral([{...FORT_PLAYERS[0]!,nation:'persians'}, FORT_PLAYERS[1]!]);
    const map = generateMap(seed, {width:MAP_SIDE.small,depth:MAP_SIDE.small,kind,players:2});
    const w = new World(map,{seed,players,rules:{...DEFAULT_RULES,map:kind,size:'small'}});
    setupSkirmish(w);
    setupObjectives(w);
    const towns = w.cities.filter(c => c.freeCity);
    expect(towns.length).toBe(3);
    const home = w.getCity(w.player(0).capital)!;
    addBuilding(w,'market',0,home.id,home.x+18,home.z);
    rebuildRoutes(w,econOf(w));
    expect(w.routes.some(r=> r.owner===0 && w.getCity(r.to)?.freeCity)).toBe(true);
  });
  it('delivers by land while neutral guards hold their posts', () => {
    const w = league(1);
    const home = w.getCity(w.player(0).capital)!;
    addBuilding(w,'market',0,home.id,home.x+18,home.z);
    const st = econOf(w);
    rebuildRoutes(w,st);
    const r = w.routes.filter(r=>r.owner===0 && w.getCity(r.to)?.freeCity).sort((a,b)=>a.length-b.length)[0]!;
    const target = w.getCity(r.to)!.freeCity!;
    const rs = st.routes.get(r.id)!;
    const start = rs.path[0]!;
    const sq = w.spawnSquad(0, civilTypeId('persians','caravan'), start, 0);
    assignRoute(w,st,sq,r);
    for(let i=0; i<7200 && !target.deliveries; i++) w.step();
    expect(sq.destroyed).toBe(false);
    expect(target.deliveries).toBe(1);
    const nominal = ((rs.proceeds ?? 0) + 8) * 60 / w.time;
    expect(nominal).toBeGreaterThan(40); // Beats annexation before diplomacy bonuses.
  });
  it('opens real caravan routes and rewards diplomacy only on delivery', () => {
    const w = league(1);
    for (const c of w.cities.slice(0, 2)) addBuilding(w, 'market', c.owner, c.id, c.x + 18, c.z);
    const st = econOf(w);
    rebuildRoutes(w, st);
    const o = w.objectives.find(o => w.getCity(o.city)?.freeCity)!;
    const city = w.getCity(o.city)!;
    w.player(0).resources.wealth = 500;
    for (const player of [0, 1]) for (const policy of ['embassy','protect','develop'] as const) {
      w.issue({ kind: 'freeCity', player, objective: o.id, policy });
    }
    w.step();
    expect(city.freeCity).toMatchObject({ protector: 0, embassies: [0], level: 2, deliveries: 0 });
    const rates: number[] = [];
    for (const player of [0, 1]) {
      const route = w.routes.find(r => r.owner === player && r.to === city.id)!;
      const rs = st.routes.get(route.id)!;
      const start = rs.path[0]!, end = rs.path.at(-1)!;
      const sq = w.spawnSquad(player, civilTypeId(w.players[player]!.nation, 'caravan'), start, 0);
      assignRoute(w, st, sq, route);
      const state = civOf(st, sq);
      const old = w.player(player).resources.wealth;
      expect(rs.proceeds).toBeUndefined();
      Object.assign(sq.soldiers[0]!.pos, end);
      sq.order = { kind: 'hold' };
      sq.moving = false;
      sq.path = [];
      stepCaravan(w, st, sq, state, route.id, .05);
      const amount = w.player(player).resources.wealth - old + (rs.proceeds ?? 0);
      rates.push(amount / route.length);
    }
    expect(city.freeCity!.deliveries).toBe(2);
    expect(rates[0]!).toBeGreaterThan(rates[1]! * 3);
    const charter = w.routes.find(r => r.owner === 0 && r.to === city.id)!;
    flipCity(w, city, 0, true);
    rebuildRoutes(w, st);
    expect(st.routes.has(charter.id)).toBe(false);
    expect(w.routes.some(r => r.owner === 1 && r.to === city.id)).toBe(false);
    const old = w.player(0).resources.wealth;
    city.freeCity!.nextTax = 0;
    stepFreeCities(w, objOf(w));
    expect(w.player(0).resources.wealth - old).toBeCloseTo(10);
    w.issue({kind:'freeCity', player:0, objective:o.id, policy:'liberate'});
    w.step();
    expect(city.owner).toBe(2);
    expect(city.freeCity!.protector).toBe(0);
  });
});
