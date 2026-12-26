import { localToWorld } from '../../core/math';
import type { LegacyChoice } from '../../data/legacy';
import { supportsResearch } from '../../data/militarySites';
import { getTech } from '../../data/techs';
import { hostile } from '../cities/sides';
import { healSquad, hurtMan } from '../combat/health';
import { applyResearch } from '../economy/research';
import { civilTypeId } from '../economy/skirmish';
import { econOf } from '../economy/state';
import { standingNear, treesOf } from '../economy/trees';
import { doorOf, walkTo } from '../economy/work';
import { razeBuilding } from '../structures';
import { vanish } from '../objectives/util';
import type { Resource } from '../../data/resources';
import type { Building, Squad } from '../types';
import type { World } from '../World';
import { earn } from './easternIncome';
import { add, amount, choice, has, home, stock, ready } from './easternRules';
import { frontOf } from './errands';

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
/** Pilgrims stay away while enemies are near. */
export function raided(w: World,b: Building) {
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
        upgrade('ha_medicine','Medicine wing','Train healers, store relics outside the capital and heal two resting wounded each second within 32 m.',{food:70,timber:40});
        upgrade('ha_craft','Craft wing','Visitors buy baskets, medicine and furs from nearby forests. Unlock a Traders’ Camp.',{timber:45});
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
      if (b.type === 'barracks') school('in_sling','Standardized slings',bows);
      if (b.type === 'castra') upgrade('in_fortify','Stone fortifications','Reinforce the garrison with 1,000 extra integrity.',{stone:120},'in_stone');
      if (b.type === 'castra' || b.type === 'barracks') school('in_stone','Stone blades',blades);
      if (b.type === 'supply_fort') {
        upgrade('in_road','Pave royal road','Increase the supply and healing radius of this Tambo by 50%.',{stone:100});
        school('in_road','Mountain riding',riding);
      }
      if (b.type === 'market') {
        upgrade('in_share','Share reserves','With less than 100 food, llamas bring 50 reserves at a time to the Town Hall. Otherwise one takes 50 to a town with less food every 45 seconds.',{timber:30});
        upgrade('in_exchange','Llama exchange','Every 45 seconds a llama takes 40 surplus food to another town for 35 wealth. With one city it goes to your own Town Hall for 16.',{timber:60});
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
          if (has(b,id)) {
            const count = out.length;
            school(id,name,list);
            if (out.length>count && (p.prestige ?? 0)>0 && w.buildings.some(x=>x.owner===b.owner && x.state==='done' && has(x,'mx_stage3'))) {
              const offer = out[count]!;
              out.push({...offer,id:offer.id+'_honor',cost:{},prestige:1,name:name+' · Prestige'});
            }
          }
          else {
            const prestige = (p.prestige ?? 0)>0;
            out.push({...choice(id,name,desc,prestige ? {} : {food:90,timber:45}),prestige: prestige ? 1 : 0});
          }
        }
      }
      if (b.type === 'town_hall' && amount(b,'conquered') && !amount(b,'settled')) {
        upgrade('mx_tribute','Tributary city','Local families collect tribute independently. Defend their homes and escort the bearers to your capital.',{});
        upgrade('mx_colony','Military colony','Train military units 25% faster in this city.',{});
        upgrade('mx_annex','Join the empire','Gain 150 food and 100 timber immediately.',{},'mx_pyramid');
      }
      if (b.type === 'temple') {
        const next = stage(b)+1;
        const effects = ['','', 'Unlock festivals. Gain one prestige and 12 knowledge per minute.', 'Unlock society training with prestige. Train troops 10% faster.',
          'Unlock tributary cities and collect 80 wealth per delivery.', 'Unlock the New Fire ceremony and gain two prestige.'];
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
  if (c.id==='mx_tribute' && !w.buildings.some(x=>x.owner===b.owner && x.state==='done' && has(x,'mx_stage4'))) return 'Build the fourth tier of the Great Pyramid to administer tribute';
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
    w.events.push({kind:'delivered',owner:b.owner,res:'knowledge',amount:200,...frontOf(b)},w.tick);
    for (const s of w.squads) if (s.owner===b.owner && !s.destroyed && s.hurt) tend(w,s,30);
    return;
  }
  add(b,c.id);
  if (c.id.startsWith('mx_stage')) ps.prestige = (ps.prestige ?? 0)+(stage(b)===5 ? 2 : 1);
  if (c.id==='in_fortify') { b.maxIntegrity+=1000; b.integrity+=1000; }
  if (c.id==='mx_tribute') stock(b).families = 4;
  if (amount(b,'conquered')) stock(b).settled = 1;
  if (c.id==='mx_annex') { ps.resources.food += 150; ps.resources.timber += 100; }
}
export function westernInfo(w: World,b: Building): string {
  if (b.service==='kh_temple') {
    const {used,finished,limit} = counts(w,b);
    return used+'/'+limit+' courtyards · '+(raided(w,b) ? 'Pilgrims fled the fighting' : 6*finished+' pilgrim wealth/min');
  }
  if (has(b,'mx_tribute')) return amount(b,'families')+' tributary families · '+Math.floor(amount(b,'stores'))+'/80 tribute · '+amount(b,'deliveries')+' deliveries';
  if (has(b,'mx_colony')) return 'Military colony · 25% less training time';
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

/** Heal a squad, and let it show on one of its men. */
export function tend(w: World,s: Squad,hp: number) {
  const man = hurtMan(s);
  healSquad(s,hp);
  if (man) w.events.push({kind:'healed',soldier:man.id,squad:s.id,owner:s.owner},w.tick);
}
/** How long the New Fire still burns on the pyramid (s): render shows it. */
export const FIRE_BURNS = 30;
export const newFire = (w: World,b: Building) => amount(b,'fireReady')-w.time-(180-FIRE_BURNS);

/** `spend`: food for the player's own stock, not for the target's reserve. */
interface Cargo { source: Building; target: Building; to: {x:number;z:number}; money: number; food:number; spend: boolean; expires: number }
const carts = new WeakMap<World, Map<Squad,Cargo>>();
function send(w:World,b:Building,target:Building,money:number,food=0,spend=false) {
  const from = {x:0,z:0}, to = {x:0,z:0};
  doorOf(w,b,3,from);
  doorOf(w,target,3,to);
  const cart = w.spawnSquad(b.owner,civilTypeId(w.players[b.owner]!.nation,'caravan'),from,0);
  cart.name = food ? 'Llama supply train' : b.type==='market' ? 'Llama exchange' : 'Tribute bearers';
  cart.levyPop = 0;
  cart.delivery = true;
  if (!walkTo(w,cart,to.x,to.z,target.rot)) { vanish(cart); return false; }
  const list = carts.get(w) ?? new Map<Squad,Cargo>();
  carts.set(w,list);
  list.set(cart,{source:b,target,to,money,food,spend,expires:w.time+90+Math.hypot(b.x-target.x,b.z-target.z)});
  return true;
}
function deliver(w:World) {
  const list = carts.get(w);
  if (!list) return;
  for (const [s,{source,target,to,money,food,spend,expires}] of list) {
    const ps = w.player(s.owner);
    if (!s.destroyed && ready(w,source) && ready(w,target) && source.owner===s.owner && target.owner===s.owner && w.time < expires) {
      // At the door, or as near as it could come.
      if (Math.hypot(s.anchor.x-to.x,s.anchor.z-to.z)>2.5 && (s.moving || Math.hypot(s.anchor.x-target.x,s.anchor.z-target.z)>14)) continue;
      w.events.push({kind:'delivered',owner:s.owner,res:food ? 'food' : 'wealth',amount:food || money,...frontOf(target)},w.tick);
      if (spend) ps.resources.food += food;
      else if (food) {
        const stored = Math.min(food,Math.max(0,300-(target.reserve ?? 0)));
        target.reserve = (target.reserve ?? 0)+stored;
        ps.resources.food += food-stored;
      } else {
        earn(w,s.owner,'wealth',money);
        stock(source).deliveries = amount(source,'deliveries')+1;
      }
    } else if (spend && !s.destroyed) ps.resources.food += food;
    if (!s.destroyed) vanish(s);
    list.delete(s);
  }
}
/** The least food of one load, and the seconds between two llamas out of one Qullqa. */
const LOAD = 75;
const LLAMA_GAP = 5;
/** Redistribute (projects.ts): a first load is handed out at the Qullqa, three llamas at most bring the rest to the hall. */
export function redistribute(w:World,b:Building) {
  const all = b.reserve ?? 0;
  const first = home(w,b) ? Math.min(all,Math.max(LOAD,all/4)) : all;
  b.reserve = 0;
  w.player(b.owner).resources.food += first;
  if (first) w.events.push({kind:'delivered',owner:b.owner,res:'food',amount:first,...frontOf(b)},w.tick);
  if (all>first) {
    stock(b).out = amount(b,'out')+all-first;
    stock(b).load = Math.max(LOAD,amount(b,'out')/3);
  }
}
/** The next llama from Qullqa `b` to its own hall. What cannot walk is paid at once. */
function llamas(w:World,b:Building) {
  if (w.time<amount(b,'nextLlama')) return;
  const p = w.player(b.owner);
  let food = Math.min(amount(b,'out'),amount(b,'load'));
  if (food) stock(b).out! -= food;
  else {
    if (!has(b,'in_share') || !b.reserve || p.resources.food>=100) return;
    let coming = 0;
    for (const [s,c] of carts.get(w) ?? []) if (c.spend && s.owner===b.owner) coming += c.food;
    if (p.resources.food+coming>=100) return;
    b.reserve -= food = Math.min(b.reserve,50);
  }
  const hall = home(w,b);
  if (hall && ready(w,hall) && send(w,b,hall,0,food,true)) stock(b).nextLlama = w.time+LLAMA_GAP;
  else p.resources.food += food;
}
/** The granary of a Temple Mountain (kit/civicServices.ts temple()): its door, from the middle of the temple (m),
 * and the seconds between two carriers (render/buildings/Pilgrims.ts). */
export const GRANARY = { x: 3.036, z: 4.5, every: 20 };
/** The carrier who arrives now shows what the granaries added to the farms since the last one. The farmers have already
 * brought that food in: nothing is paid here. */
function rice(w:World,b:Building) {
  if ((Math.floor(w.time)+b.id*7)%GRANARY.every) return;
  const food = Math.floor(amount(b,'rice'));
  if (!food) return;
  stock(b).rice! -= food;
  const {x,z} = localToWorld(b,b.rot,GRANARY.x,GRANARY.z);
  w.events.push({kind:'delivered',owner:b.owner,res:'food',amount:food,x,z},w.tick);
}
/** Somebody shows every half minute (or `every` seconds) what a steady income came to. */
function tell(w:World,b:Building,res:Resource,perSecond:number,every=30) {
  if ((Math.floor(w.time)+b.id*7)%every===0) w.events.push({kind:'delivered',owner:b.owner,res,amount:perSecond*every,...frontOf(b)},w.tick);
}
export function stepWestern(w:World) {
  deliver(w);
  const groves: Building[] = [];
  for (const b of w.buildings) {
    if (!ready(w,b)) continue;
    if (b.service==='ha_grove') {
      groves.push(b);
      const trees = standingNear(w,b.x,b.z,25);
      if (trees>=4) {
        stock(b).protected = 1;
        earn(w,b.owner,'knowledge',.25);
        tell(w,b,'knowledge',.25);
      } else if (!trees && amount(b,'protected')) {
        razeBuilding(w,b);
        continue;
      }
    }
    if (b.service==='kh_temple' && !raided(w,b)) {
      const { finished } = counts(w,b);
      if (finished && earn(w,b.owner,'wealth',finished/10)) tell(w,b,'wealth',finished/10,20);
    }
    if (amount(b,'out') || has(b,'in_share')) llamas(w,b);
    if (!b.additions?.length) continue;
    if (has(b,'kh_grain')) rice(w,b);
    if (has(b,'ha_elders')) {
      earn(w,b.owner,'knowledge',1/6);
      tell(w,b,'knowledge',1/6);
    }
    if (has(b,'kh_monastery') || has(b,'ha_medicine')) {
      const kh = has(b,'kh_monastery');
      for (const s of w.squads) if (s.owner===b.owner && !s.destroyed && !s.engaged && s.hurt>0 &&
        Math.hypot(s.anchor.x-b.x,s.anchor.z-b.z)<(kh ? 40 : 32)) tend(w,s,kh ? 3 : 2);
    }
    if (has(b,'mx_stage2')) {
      earn(w,b.owner,'knowledge',.2);
      tell(w,b,'knowledge',.2);
    }
    const p = w.player(b.owner);
    if (has(b,'in_share') && (b.reserve ?? 0)>=100 && w.time>=amount(b,'nextShare')) {
      const other = w.buildings.find(x=>x.owner===b.owner && x.city!==b.city && x.service==='in_store' &&
        ready(w,x) && (x.reserve ?? 0)<=Math.min(250,b.reserve!-100));
      if (other && send(w,b,other,0,50)) b.reserve!-=50;
      stock(b).nextShare = w.time+45;
    }
    if (has(b,'mx_tribute')) {
      // The town's households work from local housing and fields, outside
      // the governor's workforce. No income reaches the empire before delivery.
      if (w.getCity(b.city)?.bell || raided(w,b)) continue;
      const households = stock(b);
      const capacity = 6 + 2*w.buildings.filter(x=>x.city===b.city && x.owner===b.owner &&
        (x.type==='house' || x.type==='farm') && x.state==='done').length;
      const count = households.families = Math.min(16,capacity,amount(b,'families')+(Math.floor(w.time)%20===0 ? 1 : 0));
      households.stores = Math.min(160,amount(b,'stores')+count/5);
    }
    if (amount(b,'nextCart')>w.time) continue;
    if (has(b,'in_exchange') && p.resources.food>=140) {
      const dest = w.buildings.find(x=>x.owner===b.owner && x.city!==b.city && x.type==='town_hall' && ready(w,x));
      const hall = dest ?? home(w,b);
      if (hall && ready(w,hall) && send(w,b,hall,dest ? 35 : 16)) p.resources.food-=40;
      stock(b).nextCart = w.time+45;
    }
    if (has(b,'mx_tribute') && amount(b,'stores')>=80) {
      const dest = w.getCity(p.capital);
      const hall = dest && w.getBuilding(dest.townHall);
      const temple = pyramid(w,b);
      if (hall && hall!==b && ready(w,hall) && send(w,b,hall,temple && stage(temple)>=4 ? 80 : 50)) {
        stock(b).stores = amount(b,'stores')-80;
        stock(b).nextCart = w.time+60;
      } else stock(b).nextCart = w.time+10;
    }
  }
  if (groves.length || w.players.some(p=>p.nation==='haudenosaunee')) treesOf(w).groves = groves;
}
