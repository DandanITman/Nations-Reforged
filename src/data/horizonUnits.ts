import { baseHp } from './counters';
import { EXPANSION_IDS, HORIZON, type ExpansionId } from './nations';
import type { KitVisualId, UnitTypeDef, VisualId } from './units';

/** Keep each faction's technology, limits and existing animation kit independent. */
export const horizonId = (n: ExpansionId, source: string): string =>
  HORIZON[n].code + '_' + source.slice(3);

export const CHINESE_TROOP_HEALTH = 0.88;

const champions: Record<ExpansionId, [string, Partial<UnitTypeDef>]> = {
  inca: ['ro_praetorian', { shield: 'large', runSpeed: 3.5, armor: 'heavy' }],
  mexica: ['jp_samurai', { squadSize: 10, files: 5, visual: 'eg_fatimid_guard', artId: 'eg_fatimid_guard', hp: 115, skill: 0.75, armor: 'medium', hasShield: true, shield: 'large', runSpeed: 3.6 }],
  haudenosaunee: ['eg_kushite_archer', { runSpeed: 3.9, armor: 'light' }],
  mongols: ['jp_bushi_horse_archer', { skill: 0.6, armor: 'medium', runSpeed: 6.4 }],
  khmer: ['en_knight', {
    squadSize: 6, files: 3, hp: 1050, melee: 'tusks', mass: 1450, spacing: 3.7, radius: 1.45,
    runSpeed: 4.2, chargeSpeed: 7.2, skill: 0.8,
    // Even a sanctuary's 25% discount leaves the herd more expensive than a Warwolf or hero.
    cost: { food: 480, metal: 200, wealth: 200 }, trainTime: 80, pop: 10,
  }],
  byzantines: ['en_templar', { armor: 'heavy', hp: 280, skill: 0.76, mass: 720, runSpeed: 4.7 }],
  kievan_rus: ['en_knight', { runSpeed: 5.7, skill: 0.73, armor: 'medium' }],
  chinese: ['eg_kushite_archer', { ranged: 'repeater', armor: 'light' }],
  persians: ['ro_praetorian', { squadSize: 12, files: 6, skill: 0.56, armor: 'medium' }],
};

const ranks = ['', '', 'Trained ', 'Veteran ', 'Royal ', 'Imperial '];
const roles = { citizen: 'Citizen', caravan: 'Caravan', merchant: 'Merchant', scholar: 'Scholar', scout: 'Scout', supply: 'Supply Wagon', priest: 'Priest', guard: 'City Guard' };

function nameOf(n: ExpansionId, u: UnitTypeDef): string {
  const f = HORIZON[n];
  if (u.role === 'guard') return u.visual === 'jp_hound' ? 'Guard Hounds' : u.name;
  if (u.role !== 'military') return roles[u.role];
  if (u.special === 'hero') return f.hero;
  if (u.special === 'general') return 'General';
  if (u.special === 'engineer') return 'Engineers';
  if (u.gun === 'ram') return 'Battering Ram';
  if (u.id.endsWith('ladder_crew')) return 'Siege Ladder Crew';
  const rank = ranks[u.age] ?? '';
  switch (u.line) {
    case 'archers': return rank + f.troops[0];
    case 'shock': return rank + f.troops[1];
    case 'spear': return rank + f.troops[2];
    case 'lightCav': return rank + (u.ranged ? 'Mounted Archers' : u.mount === 'chariot' ? 'Chariots' : 'Riders');
    case 'heavyCav': return rank + (u.ranged ? 'Armoured Horse Archers' : u.mount === 'chariot' ? 'Heavy Chariots' : 'Lancers');
    case 'gunpowder': return rank + 'Musketeers';
    case 'siege': return u.age < 3 ? 'Ballista' : u.age === 3 ? 'Stone Thrower' : 'Bombard';
    case 'artillery': return rank + 'Field Guns';
    default: return u.name;
  }
}

function discountCost(u: UnitTypeDef, discount: number): void {
  for (const key of Object.keys(u.cost) as (keyof typeof u.cost)[]) {
    u.cost[key] = Math.round(u.cost[key]! * (1 - discount));
  }
}

function adapt(n: ExpansionId, source: UnitTypeDef): UnitTypeDef {
  const u = { ...source, artId: source.id, nation: n, id: horizonId(n, source.id), name: nameOf(n, source), cost: { ...source.cost } };
  if (source.id === 'jp_sohei' && (n === 'mongols' || n === 'chinese')) {
    u.visual = 'ro_varangian';
    u.artId = u.visual;
    u.armor = 'medium';
    u.hasShield = true;
    u.shield = 'large';
  }
  const focus = u.role === 'military' && !u.special && HORIZON[n].focus === u.line;
  if (focus && (n === 'inca' || n === 'kievan_rus' || n === 'khmer')) discountCost(u, 0.1);
  if ((n === 'chinese' && u.role === 'scholar') || (n === 'persians' && u.role === 'caravan')) discountCost(u, 0.2);
  if (focus && n === 'mexica') u.trainTime *= 0.85;
  if (focus && (n === 'haudenosaunee' || n === 'byzantines')) u.trainTime *= 0.9;
  if (focus && n === 'mongols') u.runSpeed *= 1.1;
  if (focus && n === 'persians') u.runSpeed *= 1.08;
  if (n === 'kievan_rus' && u.role === 'caravan') u.runSpeed *= 1.15;
  return u;
}

export function horizonUnits(base: readonly UnitTypeDef[]): UnitTypeDef[] {
  return EXPANSION_IDS.flatMap(n => {
    const f = HORIZON[n];
    const units = base.filter(u => u.nation === f.kit && !['jp_iga_shinobi','eg_kushite_archer','en_templar','ro_praetorian','en_warwolf','eg_naffatun'].includes(u.id))
      .map(u => adapt(n, u));
    const [id, stats] = champions[n];
    const template = base.find(u => u.id === id)!;
    const mounted = template.mount === 'horse';
    // Price each squad against the corresponding age-three role, independent of its visual kit.
    const peer = id === 'en_templar' ? 'en_knight' : id === 'jp_samurai' ? 'ro_praetorian' : id;
    units.push({
      ...adapt(n, template), name: f.elite, id: f.code + '_elite', unique: true, age: 3,
      cost: { ...base.find(u => u.id === peer)!.cost },
      pop: 4, trainTime: mounted ? 36 : 30, ...stats,
    });
    if (n === 'kievan_rus') {
      const riders = base.find(u => u.id === 'en_border_reiver')!;
      units.push({
        ...adapt(n, riders), id: 'kr_cossack', name: 'Cossacks', unique: true, age: 4,
        runSpeed: 7.45, skill: 0.76, armor: 'light', cost: { food: 85, wealth: 60 }, trainTime: 30,
      });
    }
    // Apply after pricing elites. Five squads for the cost of four, with less staying power.
    if (n === 'chinese') for (const u of units) {
      if (u.role !== 'military' || u.special) continue;
      discountCost(u, 0.2);
      u.hp = Math.round(baseHp(u) * CHINESE_TROOP_HEALTH);
      u.skill -= 0.05;
      if (u.ranged && !u.gun && u.ranged !== 'repeater') u.aim = 0.86;
      u.trainTime *= u.line === f.focus ? 0.85 : 0.9;
    }
    // Keep guard animals in their own renderer. Each faction shares a batch for
    // like crews while heroes, elites and Cossacks have an individual model.
    for (const type of units) {
      if (type.mount === 'beast') continue;
      type.kitVisual = type.visual as KitVisualId;
      type.visual = type.unique || type.special === 'hero' || type.id === 'kr_cossack'
        ? type.id as VisualId : horizonId(n, type.visual) as VisualId;
    }
    return units;
  });
}
