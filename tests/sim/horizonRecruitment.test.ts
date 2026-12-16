import { expect, it } from 'vitest';
import { ELITE_OF, HERO_OF } from '../../src/data/heroes';
import { DEFAULT_RULES } from '../../src/data/maps';
import { EXPANSION_IDS } from '../../src/data/nations';
import { EXTRA_UNITS } from '../../src/data/roster';
import { getUnitType } from '../../src/data/units';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { SIM_DT, World } from '../../src/sim/World';
import { FORT_PLAYERS, addBuilding, flat } from './fortsHelpers';

it.each(EXPANSION_IDS)('%s trains its named hero and elite through the real queue and moves them', nation => {
  const world = new World(flat(), { players:[{...FORT_PLAYERS[0]!,nation}, FORT_PLAYERS[1]!],
    seed: 135, rules:{...DEFAULT_RULES,startAge:4}});
  setupSkirmishPlayer(world,0);
  setupSkirmishPlayer(world,1);
  const ps = world.player(0);
  ps.governor = 'off';
  for(const key of Object.keys(ps.resources) as (keyof typeof ps.resources)[]) ps.resources[key] = 5000;
  const city = world.getCity(ps.capital)!;
  const ids = [HERO_OF[nation],ELITE_OF[nation]];
  if (nation==='kievan_rus') ids.push('kr_cossack');
  const sites = ids.map((id,i) => {
    const site = EXTRA_UNITS.find(e=>e.id===id)?.building ?? 'barracks';
    const b = site==='town_hall' ? world.getBuilding(city.townHall)!
      : addBuilding(world,site,0,city.id,city.x-30+i*28,city.z-42);
    if (id==='kr_cossack') world.issue({kind:'improveDistrict',player:0,building:b.id,sich:true});
    world.issue({kind:'train',player:0,building:b.id,typeId:id,count:1});
    return b;
  });
  world.step();
  sites.forEach((b,i)=>expect(b.queue[0]?.typeId,ids[i]).toBe(ids[i]));
  const duration = Math.max(...sites.map(b=>b.queue[0]!.time));
  for(let i=0; i<(duration+2)/SIM_DT; i++) world.step();
  const spawned = ids.map(id => {
    const squads = world.squads.filter(s=>s.type.id===id && s.owner===0);
    expect(squads.length,id).toBe(1);
    const sq = squads[0]!;
    expect(sq.soldiers.length,id).toBe(getUnitType(id).squadSize);
    const from = {...sq.anchor};
    world.issue({kind:'move',squadIds:[sq.id],target:{x:from.x,z:from.z-26},facing:null,frontage:null});
    return {sq,from};
  });
  for(let i=0; i<4/SIM_DT; i++) world.step();
  for(const {sq,from} of spawned) expect(Math.hypot(sq.anchor.x-from.x,sq.anchor.z-from.z),sq.type.id).toBeGreaterThan(1);
});
