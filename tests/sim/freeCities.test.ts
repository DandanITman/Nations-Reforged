import { describe, expect, it } from 'vitest';
import { withNeutral } from '../../src/game/match';
import { setupSkirmish } from '../../src/game/skirmish';
import { World } from '../../src/sim/World';
import { generateMap } from '../../src/sim/map/generate';
import { DEFAULT_RULES, MAP_SIDE } from '../../src/data/maps';
import { setupObjectives } from '../../src/sim/objectives';
import { econOf, civOf } from '../../src/sim/economy/state';
import { assignRoute, autoAssignCaravan, rebuildRoutes, stepCaravan } from '../../src/sim/economy/trade';
import { flipCity } from '../../src/sim/capture';
import { civilTypeId } from '../../src/sim/economy/skirmish';
import { stepFreeCities } from '../../src/sim/objectives/freeCities';
import { stepHold } from '../../src/sim/objectives/hold';
import { announceRaid, stepRaids } from '../../src/sim/objectives/raiders';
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
  function market() {
    const w = league(1);
    const home = w.getCity(w.player(0).capital)!;
    const b = addBuilding(w, 'market', 0, home.id, home.x + 18, home.z);
    rebuildRoutes(w, econOf(w));
    const r = w.routes.filter(r => r.owner === 0).sort((a,b) => a.length - b.length)[0]!;
    const typeId = civilTypeId('persians', 'caravan');
    const order = { kind: 'train' as const, building: b.id, typeId, count: 1, player: 0, tradeTo: r.to };
    return { w, b, r, order, stock: w.player(0).resources };
  }

  it('sends an idle caravan to the selected town without paying or training', () => {
    const { w, b, r, order, stock } = market();
    const sq = w.spawnSquad(0, order.typeId, {x: b.x + 8, z: b.z}, 0);
    expect(stock.wealth).toBe(0);
    w.issue(order);
    w.step();
    expect(r.caravan).toBe(sq.id);
    expect(sq.job).toEqual({ kind: 'trade', route: r.id });
    expect(b.queue).toHaveLength(0);
    expect(stock.timber).toBe(300);
  });

  it('reserves just the chosen route while training, even when another trader becomes available', () => {
    const { w, b, r, order, stock } = market();
    stock.wealth = 200;
    w.issue(order);
    w.issue(order);
    w.step();
    expect(b.queue).toHaveLength(1);
    expect(b.queue[0]!.tradeTo).toBe(r.to);
    expect(stock.wealth).toBe(176); // One caravan with the Persian 20% discount.
    const other = w.spawnSquad(0, order.typeId, {x: b.x + 8, z: b.z}, 0);
    expect(autoAssignCaravan(w, econOf(w), other)).toBe(true);
    expect(r.caravan).toBe(-1);
    for (let i = 0; i < 420 && r.caravan < 0; i++) w.step();
    expect(r.caravan).toBeGreaterThanOrEqual(0);
    expect(r.caravan).not.toBe(other.id);
    expect(w.getSquad(r.caravan)?.job).toEqual({ kind: 'trade', route: r.id });
  });

  it('rejects a forged destination and releases the reservation on cancel', () => {
    const { w, b, r, order, stock } = market();
    stock.wealth = 200;
    w.issue({ ...order, tradeTo: b.city });
    w.issue({ ...order, typeId: civilTypeId('persians', 'merchant') });
    w.issue({ ...order, count: 2 });
    w.step();
    expect(b.queue).toHaveLength(0);
    w.issue(order);
    w.issue({ kind: 'cancelTrain', building: b.id, player: 0, index: 0 });
    w.step();
    expect(stock.wealth).toBe(200);
    w.issue(order);
    w.step();
    expect(b.queue.map(q => q.tradeTo)).toEqual([r.to]);
  });

  it('keeps independent towns out of defense quests and ends player raids on liberation', () => {
    const w = league(1);
    const st = objOf(w);
    const towns = w.objectives.filter(o => w.getCity(o.city)?.freeCity);
    expect(towns.length).toBeGreaterThan(0);
    stepHold(w, st, 3600);
    expect(st.raids.some(r => towns.some(o => r.quest === o.id))).toBe(false);
    const o = towns[0]!;
    const city = w.getCity(o.city)!;
    flipCity(w, city, 0, true);
    stepHold(w, st, 1);
    const raid = announceRaid(w, st, 0, -1, o, 1, 2)!;
    expect(raid.event.state).toBe('announced');
    w.issue({ kind: 'freeCity', player: 0, objective: o.id, policy: 'liberate' });
    w.step();
    expect(city.owner).toBe(st.neutral);
    stepRaids(w, st);
    expect(raid.event.state).toBe('over');
    expect(raid.squads).toHaveLength(0);
    stepHold(w, st, 3600);
    expect(st.raids.some(r => r.quest === o.id)).toBe(false);
  });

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
