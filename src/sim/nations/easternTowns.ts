// Byzantine mixed-use buildings and Rus guilds share a district's ordinary
// production queues. A Sich, by contrast, raises volunteers from its own rolls.
import type { LegacyChoice } from '../../data/legacy';
import { getUnitType } from '../../data/units';
import { CITY_TIERS } from '../cities/urban';
import { healSquad, hurtMan } from '../combat/health';
import { outOfCombat } from '../economy/cityHeal';
import { refreshPlayer } from '../economy/players';
import { econOf } from '../economy/state';
import { spawnTrained } from '../economy/training';
import type { Building, Squad } from '../types';
import type { World } from '../World';
import { add, amount, choice, chooseOne, has, home, stock } from './easternRules';
import { woodCount } from './projects';
import { earn } from './easternIncome';
import { stepErrands } from './errands';

const SHOPS = {
  by_baker: ['Bakery', 'Bake bread for 20 food per minute.'],
  by_tailor: ['Tailor', 'House four more residents and earn 10 wealth per minute.'],
  by_jeweler: ['Jeweler', 'Turn 1 metal into 3 wealth every 10 seconds.'],
  by_books: ['Bookseller', 'Earn 15 knowledge per minute.'],
  by_healer: ['Apothecary', 'Heal a resting squad within 35 m every 4 seconds.'],
};
const CELLARS = {
  treasury: ['Treasury', 'Earn 12 wealth per minute.'],
  food: ['Food vault', 'Preserve 15 extra food a minute up to 60. Release the reserve at the bell or below 100 food.'],
  supply: ['Supply vault', 'Supply nearby troops as a forward fort.'],
  cistern: ['Cistern', 'Resting troops can still heal and refill in this district when the water is cut.'],
  escape: ['Escape tunnel', 'Shelter eight nearby civilians when the bell rings.'],
};
const WORKS = {
  armour: ['Armour workshop', 'Foot armour turns 4% more blows and missiles.'],
  weapons: ['Weapons workshop', 'Melee attacks gain 6% kill chance.'],
  siege: ['Engine workshop', 'Local siege crews train in 25% less time.'],
  supply: ['Wagon workshop', 'Local supply wagons train in 40% less time. Earn 18 timber a minute.'],
};
const GUILDS = {
  smith: ['Smiths', 'Improve melee kill chance by 5%.'],
  carpenter: ['Carpenters', 'Build in this town 25% faster.'],
  armorer: ['Armorers', 'Foot armour deflects 4% more hits.'],
  merchant: ['Merchants', 'Trade routes from this city earn 30% more.'],
  furrier: ['Furriers', 'Earn up to 36 wealth per minute from nearby trees.'],
};
const HETMANS = {
  settler: ['Colonist', 'Double settlement growth and house four extra families.'],
  trader: ['Merchant', 'Double the local income and send 12 wealth a minute to the realm.'],
  captain: ['Captain', 'Raise one band for 60 local silver instead of 90.'],
};
const PROVISIONS = 90;
const ELECTION_TIME = 120;
const group = (b: Building, prefix: string, options: Record<string,string[]>, cost: LegacyChoice['cost']) =>
  Object.entries(options).map(([key,[name,help]]) => choice(prefix + '_' + key,name,help,cost,prefix,has(b,prefix+'_'+key)));

export function townChoices(w: World, b: Building): LegacyChoice[] {
  const out: LegacyChoice[] = [];
  if (w.players[b.owner]?.nation === 'byzantines') {
    if (b.type === 'house' && !Object.keys(SHOPS).some(k => has(b,k))) {
      for (const [id,[name,description]] of Object.entries(SHOPS)) {
        out.push(choice(id,name,'One ground-floor shop. '+description,amount(b,'byFirstShop') ? {} : {timber:50,wealth:25}));
      }
    }
    if (b.type === 'forge') out.push(...group(b,'by_industry',WORKS,{metal:50,wealth:60}));
    if (CITY_TIERS[b.type] && !has(b,'by_cellar')) {
      out.push(...group(b,'by_cellar',CELLARS,{stone:70,timber:30}));
    }
  } else if (b.type === 'forge') {
    out.push(...group(b,'kr_guild',GUILDS,{timber:50,wealth:40}));
  } else if (b.type === 'stable' && b.sich) {
    out.push(...group(b,'kr_hetman',HETMANS,{}));
    out.push(choice('kr_muster',amount(b,'krVolunteer') ? 'Pause recruitment' : 'Recruit autonomously',
      'Raise up to two Cossack bands with four local families apiece. The Sich pays from its own treasury.',{},'kr_hetman'));
  }
  return out;
}

export function townProblem(w: World,b: Building,id: string): string {
  if (id.startsWith('kr_hetman_') && amount(b,'krElection') > w.time) return 'Next election in '+Math.ceil(amount(b,'krElection')-w.time)+' s';
  if (id === 'kr_muster' && !has(b,'kr_hetman')) return 'Elect a Hetman first';
  return '';
}

export function applyTown(w: World,b: Building,id: string): void {
  if (id === 'kr_muster') {
    stock(b).krVolunteer = amount(b,'krVolunteer') ? 0 : 1;
    return;
  }
  if (id.startsWith('kr_hetman_')) {
    if (!has(b,'kr_hetman')) stock(b).krVolunteer = 1;
    add(b,'kr_hetman');
    stock(b).krElection = w.time + ELECTION_TIME;
    chooseOne(b,'kr_hetman_',id);
  } else if (id.startsWith('kr_guild_')) chooseOne(b,'kr_guild_',id);
  else if (id.startsWith('by_industry_')) chooseOne(b,'by_industry_',id);
  else {
    if (id.startsWith('by_cellar_')) add(b,'by_cellar');
    add(b,id);
    if (id === 'by_tailor') refreshPlayer(w,b.owner);
  }
}

const ledgers = new WeakMap<World, Map<Squad,Building>>();
export function releaseBands(w: World): void {
  const bands = ledgers.get(w);
  if (!bands) return;
  for (const [sq,b] of bands) {
    const living = !sq.destroyed && w.getSquad(sq.id) === sq;
    if (living && w.getBuilding(b.id) === b && b.sich && b.state === 'done' && b.owner === sq.owner) continue;
    // Veterans survive a destroyed or captured Sich but now occupy regular
    // population slots. Rebuilding another Sich cannot create unlimited slots.
    if (living) delete sq.levyPop;
    if (b.legacy && amount(b,'krActive')) b.legacy.krActive--;
    bands.delete(sq);
  }
}
function stepSich(w: World, b: Building): void {
  const a = stock(b);
  const settler = has(b,'kr_hetman_settler'), trader = has(b,'kr_hetman_trader');
  const count = amount(b,'krActive');
  a.krFamilies = Math.min(settler ? 12 : 8,amount(b,'krFamilies') + (settler ? 2 : 1)/15);
  a.krSilver = Math.min(240,amount(b,'krSilver') + (trader ? 2 : 1));
  if (trader) earn(w,b.owner,'wealth',12/60);
  if (!a.krVolunteer || count >= 2 || a.krFamilies + 1e-8 < 4*(count+1) || w.player(b.owner).age < 4) return;
  const price = has(b,'kr_hetman_captain') ? 60 : PROVISIONS;
  if (a.krSilver < price) return;
  a.krSilver -= price;
  a.krActive = count + 1;
  const st = econOf(w);
  const band = spawnTrained(w,st,b,getUnitType('kr_cossack'));
  band.levyPop = 0;
  w.player(b.owner).pop -= band.type.pop;
  st.players[b.owner]!.pop -= band.type.pop;
  const bands = ledgers.get(w) ?? new Map<Squad,Building>();
  bands.set(band,b);
  ledgers.set(w,bands);
}

export function stepTown(w: World,b: Building): void {
  const hall = home(w,b);
  if (!hall) return;
  const owner = b.owner;
  stepErrands(w,b);
  if (b.type === 'stable' && b.sich) stepSich(w,b);
  if (b.type === 'market' && w.players[owner]?.nation === 'kievan_rus' && !w.getCity(b.city)?.bell) {
    earn(w,owner,'wealth',24/60);
  }
  if (!b.additions?.length) return;
  if (has(b,'kr_guild_carpenter')) stock(hall).krBuilders = w.time+1.1;
  if (has(b,'kr_guild_merchant')) stock(hall).krTrade = w.time+1.1;
  if (has(b,'kr_guild_furrier')) earn(w,owner,'wealth',woodCount(w,b,36)/60);
  if (has(b,'by_industry_siege')) stock(hall).bySiege = w.time+1.1;
  if (has(b,'by_industry_supply')) {
    stock(hall).bySupply = w.time+1.1;
    earn(w,owner,'timber',18/60);
  }
  if (has(b,'by_baker')) earn(w,owner,'food',20/60);
  if (has(b,'by_tailor')) earn(w,owner,'wealth',10/60);
  if (has(b,'by_jeweler')) {
    const a = stock(b);
    const r = w.player(owner).resources;
    a.byCraft = Math.min(10,(a.byCraft ?? 0)+1);
    if (a.byCraft === 10 && r.metal >= 1) {
      // Avoid consuming scarce metal for wealth lost to the gather cap.
      const value = earn(w,owner,'wealth',3);
      if (value > 0) { r.metal -= value/3; a.byCraft = 0; }
    }
  }
  if (has(b,'by_books')) earn(w,owner,'knowledge',15/60);
  if (has(b,'by_cellar_treasury')) earn(w,owner,'wealth',12/60);
  if (has(b,'by_cellar_food')) {
    const a = stock(b), supply = amount(b,'byReserve');
    const r = w.player(owner).resources;
    if (w.getCity(b.city)?.bell || r.food < 100) {
      r.food += supply;
      a.byReserve = 0;
    } else a.byReserve = Math.min(60,supply+.25);
  }
  if (has(b,'by_healer') && Math.floor(w.time)%4 === 0) {
    const injured = w.squads.find(s => s.owner === owner && s.hurt > 0 && outOfCombat(w,s) &&
      (s.anchor.x-b.x)**2 + (s.anchor.z-b.z)**2 <= 35**2);
    // The one he tends: render walks him there (render/buildings/Errands.ts).
    stock(b).byPatient = injured ? injured.id+1 : 0;
    if (injured) {
      const man = hurtMan(injured);
      healSquad(injured,2);
      if (man) w.events.push({kind:'healed',soldier:man.id,squad:injured.id,owner},w.tick);
    }
  }
}

export function townInfo(w: World,b: Building): string {
  if (b.type === 'market' && w.players[b.owner]?.nation === 'kievan_rus') {
    return w.getCity(b.city)?.bell ? 'Fair closed while the bell rings.' : 'Gate Fair · 24 wealth/min. The bell suspends trade.';
  }
  if (b.sich) {
    const families = Math.floor(amount(b,'krFamilies')+1e-8);
    const active = amount(b,'krActive');
    const auto = amount(b,'krVolunteer') ? 'Recruiting locally' : 'Recruitment paused';
    return auto + ' · ' + active + '/2 bands · ' + active*4 + '/' + families + ' families serving · ' + Math.floor(amount(b,'krSilver')) + '/240 silver';
  }
  const parts: string[] = [];
  for (const [key,[title,help]] of Object.entries(SHOPS)) if (has(b,key)) parts.push(title+' · '+help);
  for (const [key,[title,help]] of Object.entries(CELLARS)) if (has(b,'by_cellar_'+key)) parts.push(title+' · '+help);
  if (has(b,'by_cellar_food')) parts.push(Math.floor(amount(b,'byReserve'))+'/60 stored');
  if (has(b,'by_jeweler') && w.player(b.owner).resources.metal < 1) parts.push('Waiting for metal');
  return parts.join(' ');
}
