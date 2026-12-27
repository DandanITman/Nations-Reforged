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
  // Traders come out of a wood or in from the edge of the map (round 18), so the road is longer.
  run(w,90,() => amount(b,'visits') === 1);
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
  run(w,90,() => amount(b,'visits') === 1);
  expect(cart.garrison).toBe(-1);
  expect(amount(b,'visits')).toBe(1);
  // The merchants already behind him would pay as well: only he counts here.
  for (const s of w.squads) if (s.delivery && s !== cart) vanish(s);
  // A second alarm after payment sends the same cart home without a second payment.
  w.issue({kind:'ringBell',player:0,city:city.id,on:true});
  run(w,45,() => cart.garrison === city.townHall);
  expect(cart.garrison).toBe(city.townHall);
  w.issue({kind:'ringBell',player:0,city:city.id,on:false});
  run(w,90,() => cart.destroyed);
  expect(cart.destroyed).toBe(true);
  expect(amount(b,'visits')).toBe(1);
});

it('merchants under way scout for nobody, show only in the player\'s sight and take no orders', () => {
  const {w,merchant} = town('kievan_rus');
  run(w,30,() => !!merchant());
  const cart = merchant()!;
  run(w,1);
  const far = cart.anchor;
  expect(w.vision.visible(0,far.x,far.z)).toBe(false);
  expect(w.vision.squadVisible(0,cart)).toBe(false);
  const goal = {...cart.path.at(-1)!};
  w.issue({kind:'move',squadIds:[cart.id],target:{x:far.x+20,z:far.z},facing:null,frontage:null});
  run(w,.2);
  expect(cart.path.at(-1)).toEqual(goal);
  run(w,120,() => w.vision.squadVisible(0,cart));
  expect(w.vision.squadVisible(0,cart)).toBe(true);
});

it('a merchant attacked out of sight raises no alarm for his host, an own cart does', () => {
  for (const guest of [true, false]) {
    const {w} = town('kievan_rus');
    const cart = w.spawnSquad(0,'kr_caravan',{x:60,z:60},0);
    if (guest) cart.guest = cart.delivery = true;
    const foe = w.spawnSquad(1,'jp_yumi_archer',{x:60,z:85},Math.PI);
    w.issue({kind:'attack',squadIds:[foe.id],target:cart.id});
    let hurt = false;
    let seq = w.events.lastSeq;
    run(w,20,() => {
      seq = w.events.forEachSince(seq, e => { if ((e.kind === 'wound' || e.kind === 'death') && w.squadOfSoldier(e.soldier)?.owner !== 1) hurt = true; });
      return cart.destroyed;
    });
    expect(hurt).toBe(true);
    expect(w.attackSpots.some(a => a.owner === 0)).toBe(!guest);
  }
});
