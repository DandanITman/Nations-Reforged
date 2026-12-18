import type { LegacyChoice } from '../../data/legacy';
import { supportsResearch } from '../../data/militarySites';
import { getTech } from '../../data/techs';
import { hostile } from '../cities/sides';
import { healSquad } from '../combat/health';
import { applyResearch } from '../economy/research';
import { civilTypeId } from '../economy/skirmish';
import { econOf } from '../economy/state';
import { standingNear, treesOf } from '../economy/trees';
import { doorOf, walkTo } from '../economy/work';
import { vanish } from '../objectives/util';
import type { Building, Squad } from '../types';
import type { World } from '../World';
import { earn } from './easternIncome';
import { add, amount, choice, has, stock, ready } from './easternRules';

const blades = ['bronze_edges','iron_weapons','steel_weapons','plug_bayonets'];
const bows = ['fletching','ballistics','bodkin_points','paper_cartridges','flintlocks'];
const coats = ['padded_coats','mail','plate'];
const riding = ['horseshoes','barding','couched_lances'];
const wings = ['ha_family','ha_medicine','ha_craft','ha_bows','ha_warrior','ha_elders'];
const wingCount = (b: Building) => wings.filter(k => has(b,k)).length;
const stage = (b: Building) => 1 + (b.additions?.filter(x => x.startsWith('mx_stage')).length ?? 0);
const pyramid = (w: World,b: Building) => w.buildings.find(x => x.owner === b.owner && x.type === 'temple' &&
  x.state === 'done' && stage(x)>1);
function counts(w: World,b: Building) {
  let used = +has(b,'kh_grain') + +has(b,'kh_monastery'), finished = used;
  for (const x of w.buildings) if (x.annexOf === b.id && x.owner === b.owner && x.state !== 'razed') {
    used++;
    if (x.state === 'done') finished++;
  }
  return {used,finished,limit:has(b,'kh_outer') ? 8 : has(b,'kh_inner') ? 6 : 4};
}
function raided(w: World,b: Building) {
  return w.squads.some(s => !s.destroyed && s.type.role === 'military' && hostile(w,b.owner,s.owner) &&
    Math.hypot(s.anchor.x-b.x,s.anchor.z-b.z) < 45);
}

export function westernChoices(w: World,b: Building): LegacyChoice[] {
  const out: LegacyChoice[] = [];
  const p = w.player(b.owner);
  const upgrade = (id:string,name:string,description:string,cost:LegacyChoice['cost'],icon=id,age=1) =>
    out.push(choice(id,name,description,cost,icon,has(b,id),age));
  // Give each real equipment upgrade exactly once across the empire. The
  // next choice has a different command id so double clicks cannot buy tiers.
  function school(id:string,name:string,techs:string[]) {
    const key = techs.find(t => !p.techs.includes(t) && supportsResearch(w.players[b.owner]!.nation,getTech(t)!));
    if (!key) return;
    const tech = getTech(key)!;
    out.push({...choice(id+'_'+key, name+' · '+(techs.indexOf(key)+1), tech.effect, tech.cost,id,false,tech.minAge), techs:[key]});
  }
  switch (w.players[b.owner]?.nation) {
    case 'haudenosaunee':
      if (b.type === 'house') {
        upgrade('ha_family','Family wing','Make space for six more people.',{timber:35});
        upgrade('ha_medicine','Medicine wing','Heal two resting wounded each second within 32 m.',{food:70,timber:40});
        upgrade('ha_craft','Craft wing','Weave baskets for 12 wealth per minute. Unlock a Traders’ Camp.',{timber:45});
        upgrade('ha_elders','Elders’ circle','Earn 10 knowledge per minute. Unlock an Elders’ Hall.',{food:60,timber:50});
        upgrade('ha_bows','Bow makers','Unlock archery and firearm improvements.',{timber:50});
        upgrade('ha_warrior','Warrior wing','Unlock weapons, armour and riding improvements.',{food:40,timber:30});
        if (has(b,'ha_bows')) school('ha_bows','Bow makers',bows);
        if (has(b,'ha_warrior')) {
          school('ha_warrior','War clubs',blades);
          school('ha_warrior','Bark armour',coats);
          school('ha_warrior','Horse craft',riding);
        }
      }
      break;
    case 'inca':
      if (b.type === 'farm') {
        upgrade('in_expand','Expand village','Six new homes and 100 more food storage in the local Qullqa.',{timber:60,stone:20},'in_village');
        school('in_weave','Woven armour',coats);
      }
      if (b.type === 'barracks') school('in_sling','Sling school',bows);
      if (b.type === 'castra' || b.type === 'barracks') school('in_stone','Stone blades',blades);
      if (b.type === 'supply_fort') {
        upgrade('in_road','Pave royal road','Increase the supply and healing radius of this Tambo by 50%.',{stone:100});
        school('in_road','Mountain riding',riding);
      }
      if (b.type === 'market') {
        upgrade('in_share','Share reserves','Automatically release 50 stored food when the empire falls below 100.',{timber:30});
        upgrade('in_exchange','Llama exchange','Every 45s, send 40 surplus food to another town for 35 wealth. Local barter pays 16 wealth with only one city.',{timber:60});
      }
      break;
    case 'mexica':
      if (b.type === 'barracks') {
        for (const [id,name,desc,list] of [
          ['mx_jaguar','Jaguar society','Unlock obsidian weapons.',blades],
          ['mx_eagle','Eagle society','Unlock ranged training and the Eagle Outriders.',bows],
          ['mx_skull','Skull society','Train siege crews 25% faster and unlock mounted combat.',riding],
          ['mx_shield','Shield society','Unlock quilted armour.',coats],
        ] as const) {
          if (has(b,id)) school(id,name,list);
          else {
            const prestige = (p.prestige ?? 0)>0;
            out.push({...choice(id,name,desc,prestige ? {} : {food:90,timber:45}),prestige: prestige ? 1 : 0});
          }
        }
      }
      if (b.type === 'town_hall' && amount(b,'conquered') && !amount(b,'settled')) {
        upgrade('mx_tribute','Tributary city','Send tribute to your capital every minute. Protect the bearers en route.',{});
        upgrade('mx_colony','Military colony','Train military units 25% faster in this city.',{});
        upgrade('mx_annex','Join the empire','Gain 150 food and 100 timber immediately.',{},'mx_pyramid');
      }
      if (b.type === 'temple') {
        const next = stage(b)+1;
        const effects = ['','', 'Gain one prestige and 12 knowledge per minute.', 'Gain one prestige and train troops 10% faster.',
          'Gain one prestige. Tribute increases from 50 to 80 wealth.', 'Unlock the New Fire ceremony and gain two prestige.'];
        if (next<=5) upgrade('mx_stage'+next,'Great Pyramid · '+next+'/5',effects[next]!,
          {stone:next*45,food:next*30},'mx_pyramid',next-1);
        else out.push({...choice('mx_fire','New Fire','Restore up to 30 wounded per squad and earn 200 knowledge. Recharges in three minutes.',{food:200},'mx_pyramid'),prestige:2});
      }
      break;
    case 'khmer':
      if (b.type === 'temple') {
        upgrade('kh_monastery','Monastery','Heal three resting wounded each second within 40 m.',{timber:70,stone:50});
        upgrade('kh_grain','Rice granaries','Local farms yield 15% more food.',{timber:90});
        if (!has(b,'kh_inner')) upgrade('kh_inner','Second enclosure','Expand from four courtyards to six.',{stone:100},'kh_temple',2);
        else if (!has(b,'kh_outer')) upgrade('kh_outer','Outer enclosure','Expand from six courtyards to eight.',{stone:160},'kh_temple',3);
      }
  }
  return out;
}

export function westernProblem(w: World,b: Building,c: LegacyChoice): string {
  if (wings.includes(c.id) && wingCount(b)>=2) return 'Both wings are occupied. Build another Longhouse.';
  if (b.service === 'kh_temple' && (c.site || c.id==='kh_grain' || c.id==='kh_monastery')) {
    const {used,limit} = counts(w,b);
    if (used>=limit) return 'Expand the enclosure first';
  }
  if (c.id.startsWith('mx_stage') && stage(b)===1 && pyramid(w,b)) return 'Another city has the Great Pyramid';
  if (c.id==='mx_fire' && amount(b,'fireReady')>w.time) return 'Ready in '+Math.ceil(amount(b,'fireReady')-w.time)+'s';
  return '';
}
export function applyWestern(w: World,b: Building,c: LegacyChoice) {
  const ps = w.player(b.owner);
  if (c.techs) {
    add(b,c.icon!);
    for (const t of c.techs) if (!ps.techs.includes(t)) {
      ps.techs.push(t);
      w.events.push({kind:'researchDone',owner:b.owner,tech:t},w.tick);
    }
    applyResearch(w,econOf(w),b.owner);
    return;
  }
  if (c.id==='mx_fire') {
    stock(b).fireReady = w.time+180;
    ps.resources.knowledge += 200;
    for (const s of w.squads) if (s.owner===b.owner && !s.destroyed && s.hurt) healSquad(s,30);
    return;
  }
  add(b,c.id);
  if (c.id.startsWith('mx_stage')) ps.prestige = (ps.prestige ?? 0)+(stage(b)===5 ? 2 : 1);
  if (amount(b,'conquered')) stock(b).settled = 1;
  if (c.id==='mx_annex') { ps.resources.food += 150; ps.resources.timber += 100; }
}
export function westernInfo(w: World,b: Building): string {
  if (b.service==='kh_temple') {
    const {used,finished,limit} = counts(w,b);
    return used+'/'+limit+' courtyards · '+(raided(w,b) ? 'Pilgrims fled the fighting' : 6*finished+' pilgrim wealth/min');
  }
  if (b.service==='mx_pyramid') return 'Pyramid '+stage(b)+'/5 · '+(w.player(b.owner).prestige ?? 0)+' prestige';
  if (b.service==='ha_grove') return standingNear(w,b.x,b.z,25)>=4 ? 'Protected trees · 15 knowledge/min' : 'Plant four trees within 25 m to restore the grove';
  if (b.type==='house' && w.players[b.owner]?.nation==='haudenosaunee') return wingCount(b)+'/2 wings · Specialize each Longhouse';
  if (b.service==='in_store') return Math.floor(b.reserve ?? 0)+' food stored · '+amount(b,'deliveries')+' exchanges';
  return '';
}

export function westernTraining(w:World,b:Building) {
  if (w.players[b.owner]?.nation !== 'mexica') return 1;
  const temple = pyramid(w,b);
  let mul = temple && stage(temple)>=3 ? .9 : 1;
  if (w.buildings.some(x=>x.city===b.city && x.owner===b.owner && x.state==='done' && has(x,'mx_colony'))) mul *= .75;
  if (b.type==='siege_works' && w.buildings.some(x=>x.owner===b.owner && x.state==='done' && has(x,'mx_skull'))) mul *= .75;
  return mul;
}

interface Cargo { source: Building; target: Building; money: number; expires: number }
const carts = new WeakMap<World, Map<Squad,Cargo>>();
function send(w:World,b:Building,target:Building,money:number) {
  const from = {x:0,z:0}, to = {x:0,z:0};
  doorOf(w,b,3,from);
  doorOf(w,target,3,to);
  const cart = w.spawnSquad(b.owner,civilTypeId(w.players[b.owner]!.nation,'caravan'),from,0);
  cart.name = b.type==='market' ? 'Llama exchange' : 'Tribute bearers';
  cart.levyPop = 0;
  cart.delivery = true;
  if (!walkTo(w,cart,to.x,to.z,target.rot)) { vanish(cart); return false; }
  const list = carts.get(w) ?? new Map<Squad,Cargo>();
  carts.set(w,list);
  list.set(cart,{source:b,target,money,expires:w.time+90+Math.hypot(b.x-target.x,b.z-target.z)});
  return true;
}
function deliver(w:World) {
  const list = carts.get(w);
  if (!list) return;
  for (const [s,{source,target,money,expires}] of list) {
    if (!s.destroyed && ready(w,source) && ready(w,target) && source.owner===s.owner && target.owner===s.owner && w.time < expires) {
      if (Math.hypot(s.anchor.x-target.x,s.anchor.z-target.z)>14) continue;
      earn(w,s.owner,'wealth',money);
      stock(source).deliveries = amount(source,'deliveries')+1;
    }
    if (!s.destroyed) vanish(s);
    list.delete(s);
  }
}
export function stepWestern(w:World) {
  deliver(w);
  const groves: Building[] = [];
  for (const b of w.buildings) {
    if (!ready(w,b)) continue;
    if (b.service==='ha_grove') {
      groves.push(b);
      if (standingNear(w,b.x,b.z,25)>=4) earn(w,b.owner,'knowledge',.25);
    }
    if (b.service==='kh_temple' && !raided(w,b)) earn(w,b.owner,'wealth',counts(w,b).finished/10);
    if (!b.additions?.length) continue;
    if (has(b,'ha_craft')) earn(w,b.owner,'wealth',.2);
    if (has(b,'ha_elders')) earn(w,b.owner,'knowledge',1/6);
    if (has(b,'kh_monastery') || has(b,'ha_medicine')) {
      const kh = has(b,'kh_monastery');
      for (const s of w.squads) if (s.owner===b.owner && !s.destroyed && !s.engaged && s.hurt>0 &&
        Math.hypot(s.anchor.x-b.x,s.anchor.z-b.z)<(kh ? 40 : 32)) healSquad(s,kh ? 3 : 2);
    }
    if (has(b,'mx_stage2')) earn(w,b.owner,'knowledge',.2);
    const p = w.player(b.owner);
    if (has(b,'in_share') && p.resources.food<100 && (b.reserve ?? 0)>0) {
      const food = Math.min(b.reserve!,50);
      p.resources.food+=food;
      b.reserve!-=food;
    }
    if (amount(b,'nextCart')>w.time) continue;
    if (has(b,'in_exchange') && p.resources.food>=140) {
      const dest = w.buildings.find(x=>x.owner===b.owner && x.city!==b.city && x.type==='town_hall' && ready(w,x));
      if (!dest || send(w,b,dest,35)) {
        if (!dest) {
          earn(w,b.owner,'wealth',16);
          stock(b).deliveries = amount(b,'deliveries')+1;
        }
        p.resources.food-=40;
      }
      stock(b).nextCart = w.time+45;
    }
    if (has(b,'mx_tribute')) {
      const dest = w.getCity(p.capital);
      const hall = dest && w.getBuilding(dest.townHall);
      const temple = pyramid(w,b);
      if (hall && hall!==b && ready(w,hall)) send(w,b,hall,temple && stage(temple)>=4 ? 80 : 50);
      stock(b).nextCart = w.time+60;
    }
  }
  if (groves.length || w.players.some(p=>p.nation==='haudenosaunee')) treesOf(w).groves = groves;
}
