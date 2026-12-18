import { expect, it } from 'vitest';
import { idleCaravan } from '../../src/sim/economy/trade';
import { add, amount, has } from '../../src/sim/nations/easternRules';
import { visitorInfo } from '../../src/sim/nations/visitors';
import { vanish } from '../../src/sim/objectives/util';
import { World } from '../../src/sim/World';
import { run } from './combatHelpers';
import { addBuilding, addCity, flat, FORT_PLAYERS, rich } from './fortsHelpers';

function town(nation: 'haudenosaunee' | 'kievan_rus') {
  const map = flat();
  for (let i=0;i<8;i++) {
    map.trees.push({x:175+i*2,z:170,kind:1,rot:0,scale:1});
    map.trees.push({x:175+i*2,z:174,kind:1,rot:0,scale:1,planter:0});
  }
  const w = new World(map, {seed:94, players:[{...FORT_PLAYERS[0]!,nation},FORT_PLAYERS[1]!]});
  rich(w,0,1000);
  w.player(0).age = 3;
  w.player(0).governor = 'off';
  const city = addCity(w,0,120,150);
  const b = addBuilding(w,nation === 'haudenosaunee' ? 'house' : 'market',0,city.id,165,150);
  const merchant = () => w.squads.find(s => !s.destroyed && s.delivery && s.type.role === 'caravan');
  return {w,city,b,merchant};
}

it('pays a craft wing on pickup, with medicine and furs only from mature natural trees', () => {
  const {w,b,merchant} = town('haudenosaunee');
  add(b,'ha_craft');
  add(b,'ha_medicine');
  expect(visitorInfo(w,b)).toContain('Furs 4');
  run(w,30,() => !!merchant());
  const cart = merchant()!;
  expect(cart.levyPop).toBe(0);
  expect(idleCaravan(w,0)).toBeUndefined();
  const initial = amount(b,'goods');
  run(w,5);
  expect(amount(b,'goods') - initial).toBeCloseTo(5*22/60);
  expect(amount(b,'visits')).toBe(0);
  vanish(cart);
  const goods = amount(b,'goods');
  run(w,75,() => !!merchant());
  expect(amount(b,'visits')).toBe(0);
  expect(amount(b,'goods')).toBeGreaterThan(goods);
  const before = w.player(0).resources.wealth;
  run(w,45,() => amount(b,'visits') === 1);
  expect(amount(b,'visits')).toBe(1);
  expect(amount(b,'goods')).toBeLessThan(2);
  run(w,5);
  expect(w.player(0).resources.wealth).toBeGreaterThan(before+20);
  expect(amount(b,'visits')).toBe(1);
});

it('upgrades a Gate Fair, shelters incoming merchants at the Cityfort and resumes the same visit', () => {
  const {w,city,b,merchant} = town('kievan_rus');
  w.issue({kind:'tradition',player:0,building:b.id,choice:'kr_fair_district'});
  run(w,30,() => !!merchant());
  expect(has(b,'kr_fair_district')).toBe(true);
  expect(visitorInfo(w,b)).toContain('District +12 wealth/min');
  const cart = merchant()!;
  w.issue({kind:'ringBell',player:0,city:city.id,on:true});
  run(w,60,() => cart.garrison === city.townHall);
  expect(cart.garrison).toBe(city.townHall);
  expect(amount(b,'visits')).toBe(0);
  expect(visitorInfo(w,b)).toContain('shelter');
  w.issue({kind:'ringBell',player:0,city:city.id,on:false});
  run(w,40,() => amount(b,'visits') === 1);
  expect(cart.garrison).toBe(-1);
  expect(amount(b,'visits')).toBe(1);
  // A second alarm after payment sends the same cart home without a second payment.
  w.issue({kind:'ringBell',player:0,city:city.id,on:true});
  run(w,45,() => cart.garrison === city.townHall);
  expect(cart.garrison).toBe(city.townHall);
  w.issue({kind:'ringBell',player:0,city:city.id,on:false});
  run(w,45,() => cart.destroyed);
  expect(cart.destroyed).toBe(true);
  expect(amount(b,'visits')).toBe(1);
});
