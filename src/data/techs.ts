// Research (GDD section 6.5). The Library offers four tracks of 4 levels each, a set of one-off
// upgrades and the age-up; the Temple offers its own priest techs; the Woodcutter Camp, the Mine
// and the Farm each offer three gather upgrades by age (play-test round 6, like Rise of Nations:
// bought at any one of them, they count for every one the player owns). A building queues up to
// RESEARCH_QUEUE_MAX items (sim/economy/tuning.ts), each paid when queued.
// A tech needs the age shown and its `requires` tech (a track level needs the level before it).

import type { NationId } from './nations';
import { MILITARY_POP, COMMERCE_WEALTH } from './library';
import { supportsResearch } from './militarySites';
import type { Cost } from './resources';

export type TechTrack = 'military' | 'civic' | 'commerce' | 'science';
/** Where a tech is researched (a building type). */
export type TechSite = 'library' | 'temple' | 'woodcutter' | 'mine' | 'farm' | 'forge' | 'stable' | 'town_hall' | 'barracks' | 'siege_works';
/** Gather buildings with their own upgrade line. */
export type GatherSite = 'woodcutter' | 'mine' | 'farm';
/** True for a building type with a gather upgrade line. */
export const isGatherSite = (type: string): type is GatherSite => type === 'woodcutter' || type === 'mine' || type === 'farm';
/** Panel name of each gather upgrade line. */
export const GATHER_LINE_NAMES: Readonly<Record<GatherSite, string>> = { woodcutter: 'Woodcutting', mine: 'Mining', farm: 'Farming' };

export interface TechDef {
  id: string;
  /** Library track, or null for one-off upgrades and Temple techs. */
  track: TechTrack | null;
  /** 1 to 4 on a track, 1 to 3 on a gather line; 0 for one-offs. */
  level: number;
  name: string;
  /** What it does, shown in the research panel. */
  effect: string;
  minAge: number;
  cost: Cost;
  /** Research time in seconds. */
  time: number;
  at: TechSite;
  /** Tech researched (or queued before it at the same building) first, or null. */
  requires: string | null;
  /**
   * Play-test round 10b: a nation-unique tech. Only that nation sees it and can research it (the Forge
   * panel shows these in a second row under the nation's crest). Unset: every nation.
   */
  nation?: NationId;
  /** Play-test round 13: metres it adds to the territory radius of every city of the player. */
  borderBonus?: number;
}

/** Play-test round 13: `def` that also pushes every city's border out `m` metres. */
const border = (def: TechDef, m: number): TechDef => ({ ...def, borderBonus: m });

const t = (
  track: TechTrack,
  level: number,
  name: string,
  effect: string,
  minAge: number,
  cost: Cost,
  time: number,
): TechDef => ({
  id: `${track}_${level}`,
  track,
  level,
  name,
  effect: track === 'military' ? `+${MILITARY_POP} population capacity. ${effect}`
    : track === 'commerce' && level >= 2 ? `+${COMMERCE_WEALTH} Wealth per minute. ${effect}` : effect,
  minAge,
  cost,
  time,
  at: 'library',
  requires: level > 1 ? `${track}_${level - 1}` : null,
});

/**
 * Step `level` (1 to 3) of a gather building's upgrade line: id `<site>_<level>`, each step needs the
 * one before (values in sim/economy/tuning.ts GATHER_LINE).
 */
const g = (at: GatherSite, level: number, name: string, effect: string, minAge: number, cost: Cost, time: number): TechDef => ({
  id: `${at}_${level}`,
  track: null,
  level,
  name,
  effect,
  minAge,
  cost,
  time,
  at,
  requires: level > 1 ? `${at}_${level - 1}` : null,
});

/** A one-off upgrade (library) or a Temple tech. */
const u = (
  at: TechSite,
  id: string,
  name: string,
  effect: string,
  minAge: number,
  cost: Cost,
  time: number,
  requires: string | null = null,
): TechDef => ({ id, track: null, level: 0, name, effect, minAge, cost, time, at, requires });

/** Forge tier prices by age (docs/IDEAS_round10.md section 6). */
const FORGE_PRICE: Readonly<Record<number, { cost: Cost; time: number }>> = {
  2: { cost: { food: 100, metal: 75 }, time: 40 },
  3: { cost: { food: 200, metal: 150, wealth: 50 }, time: 55 },
  4: { cost: { food: 350, metal: 250, wealth: 100, knowledge: 50 }, time: 70 },
  5: { cost: { food: 500, metal: 350, wealth: 200, knowledge: 150 }, time: 85 },
};

/** A shared Forge tier: price and time by its age (FORGE_PRICE). */
const f = (id: string, name: string, effect: string, minAge: number, requires: string | null): TechDef => {
  const p = FORGE_PRICE[minAge]!;
  return { id, track: null, level: 0, name, effect, minAge, cost: { ...p.cost }, time: p.time, at: 'forge', requires };
};

/** A nation-unique tech (play-test round 10b): only `nation` sees it, at a building of `at`. */
const n = (nation: NationId, at: TechSite, id: string, name: string, effect: string, minAge: number, cost: Cost, time: number): TechDef => ({
  id,
  track: null,
  level: 0,
  name,
  effect,
  minAge,
  cost,
  time,
  at,
  requires: null,
  nation,
});

export const TECHS: readonly TechDef[] = [
  // Round 10b (B3): each Library track on ages 1, 2, 4 and 5 (levels on ages 6 and 7 could never be bought).
  t('military', 1, 'Drill', 'Melee skill +0.05 for all squads.', 1, { food: 120, wealth: 80 }, 40),
  t('military', 2, 'Standing Army', 'Units train 15 percent faster.', 2, { food: 300, wealth: 200, knowledge: 60 }, 60),
  t('military', 3, 'Logistics', 'Supply range +50 percent. Out of supply penalty halved.', 4, { food: 600, wealth: 400, knowledge: 200 }, 80),
  t('military', 4, 'Combined Arms', 'Accuracy +10 percent.', 5, { food: 900, wealth: 700, knowledge: 400 }, 100),

  t('civic', 1, 'Taxation', 'One more city allowed. Population cap +10 per city.', 1, { food: 100, timber: 80 }, 40),
  border(t('civic', 2, 'Administration', 'One more city allowed. +5 population and +10 m territory per city.', 2, { food: 250, timber: 150, wealth: 150 }, 60), 10),
  t('civic', 3, 'Bureaucracy', 'One more city allowed. Population cap +10 per city.', 4, { food: 500, wealth: 400, knowledge: 150 }, 80),
  border(t('civic', 4, 'Nation State', 'Two more cities allowed. +5 population and +10 m territory per city.', 5, { food: 800, wealth: 700, knowledge: 350 }, 100), 10),

  t('commerce', 1, 'Trade Routes', 'Gather caps +25 percent. Caravans earn 15 percent more. Caravans trade with allies on their own.', 1, { timber: 100, wealth: 60 }, 40),
  t('commerce', 2, 'Coinage', 'Visiting merchants bring extra Wealth to your towns. Gather caps +25 percent.', 2, { timber: 200, wealth: 150 }, 55),
  t('commerce', 3, 'Banking', 'Gather caps +25 percent. Caravans earn 15 percent more.', 4, { timber: 350, wealth: 300, knowledge: 120 }, 70),
  t('commerce', 4, 'Free Markets', 'Gather caps +25 percent.', 5, { timber: 500, wealth: 500, knowledge: 300 }, 90),

  t('science', 1, 'Writing', 'Research 15 percent faster.', 1, { food: 80, wealth: 80 }, 35),
  t('science', 2, 'Scholarship', 'Scholars gather 35 percent more Knowledge.', 2, { wealth: 150, knowledge: 50 }, 50),
  t('science', 3, 'Printing', 'Research 15 percent faster. Age-ups cost 10 percent less.', 4, { wealth: 300, knowledge: 200 }, 70),
  t('science', 4, 'Scientific Method', 'Scholars gather 35 percent more Knowledge.', 5, { wealth: 500, knowledge: 400 }, 90),

  // Library upgrades: one-offs (values in sim/economy/tuning.ts UPGRADE_FX).
  u('library', 'wheelbarrow', 'Wheelbarrow', 'Food and timber are gathered 10 percent faster.', 1, { food: 100, timber: 75 }, 35),
  u('library', 'masonry', 'Masonry', 'Walls, gates, towers and Town Halls +15 percent integrity.', 2, { timber: 100, stone: 150 }, 45),
  u('library', 'herbal_medicine', 'Herbal Medicine', 'Squads resting in own cities heal and refill 30 percent faster.', 2, { food: 120, wealth: 80 }, 40),
  u('library', 'shaft_mining', 'Shaft Mining', 'Stone and metal are gathered 15 percent faster.', 3, { timber: 200, wealth: 150 }, 50),
  u('library', 'architecture', 'Architecture', 'Citizens build and repair 25 percent faster.', 3, { timber: 250, stone: 200, wealth: 100 }, 60, 'masonry'),
  u('library', 'guilds', 'Guilds', 'Caravans earn 10 percent more.', 3, { timber: 150, wealth: 250 }, 55),
  u('library', 'conscription', 'Conscription', 'Units train 10 percent faster.', 4, { food: 400, wealth: 300, knowledge: 100 }, 70),
  u('library', 'hoardings', 'Hoardings', 'Towers and Town Halls +20 percent integrity.', 4, { timber: 300, stone: 300 }, 70, 'masonry'),
  u('library', 'sanitation', 'Sanitation', 'Population cap +5 per city.', 5, { food: 500, wealth: 400, knowledge: 200 }, 80),

  // Temple techs: priests (values in sim/economy/tuning.ts UPGRADE_FX).
  u('temple', 'fervor', 'Fervor', 'Priests move 15 percent faster.', 1, { food: 80, wealth: 80 }, 35),
  u('temple', 'illumination', 'Illumination', 'Priests heal wounds 40 percent faster.', 2, { wealth: 150, knowledge: 30 }, 45),
  u('temple', 'benediction', 'Benediction', 'Priests heal soldiers up to 16 m away (12 m before).', 2, { stone: 80, wealth: 120 }, 45),
  border(u('temple', 'theocracy', 'Theocracy', 'Priests train 30 percent faster. Territory radius +15 m in every city.', 3, { food: 150, wealth: 200 }, 50), 15),
  u('temple', 'reliquary', 'Reliquary', 'Relics housed in temples give 20 percent more.', 3, { stone: 200, wealth: 250, knowledge: 100 }, 60, 'illumination'),

  // Stable (play-test round 10b): Husbandry moved here from the Library (it is about training, not gear).
  u('stable', 'husbandry', 'Husbandry', 'Cavalry trains 20 percent faster.', 2, { food: 150, wealth: 100 }, 45),

  // Forge (play-test round 10b, docs/IDEAS_round10.md section 6): shared gear tiers for the whole nation
  // (values in sim/economy/tuning.ts UPGRADE_FX, read by sim/combat/gear.ts). Each tier needs the one before.
  f('bronze_edges', 'Bronze Edges', 'Melee kill chance +5 percent for all squads.', 2, null),
  f('iron_weapons', 'Iron Weapons', 'Melee kill chance +5 percent more. Melee skill +0.02.', 3, 'bronze_edges'),
  f('steel_weapons', 'Steel Weapons', 'Melee kill chance +5 percent more. Melee skill +0.02.', 4, 'iron_weapons'),
  f('padded_coats', 'Padded Coats', 'Foot soldiers turn 4 percent more blows and missiles.', 2, null),
  f('mail', 'Mail', 'Foot soldiers turn 4 percent more blows and missiles.', 3, 'padded_coats'),
  f('plate', 'Plate', 'Foot soldiers turn 4 percent more blows and missiles.', 4, 'mail'),
  f('fletching', 'Fletching', 'Bows shoot 2 m farther.', 2, null),
  f('ballistics', 'Ballistics', 'Ranged accuracy +5 percent.', 3, 'fletching'),
  f('bodkin_points', 'Bodkin Points', 'Arrows pierce shields and armour better (+0.1).', 3, 'fletching'),
  f('paper_cartridges', 'Paper Cartridges', 'Guns reload 15 percent faster.', 4, 'ballistics'),
  f('flintlocks', 'Flintlocks', 'Guns reload 15 percent faster. Gun accuracy +5 percent.', 5, 'paper_cartridges'),
  f('horseshoes', 'Horseshoes', 'Cavalry run 5 percent faster.', 2, null),
  f('barding', 'Barding', 'Cavalry turn 5 percent more blows and missiles.', 3, 'horseshoes'),
  f('couched_lances', 'Couched Lances', 'Lance charges kill more (0.5 to 0.6 a man hit).', 4, 'barding'),
  f('plug_bayonets', 'Plug Bayonets', 'Gunners brace against charges like spearmen (0.6).', 5, null),

  // Nation uniques (play-test round 10b, docs/IDEAS_round10.md section 2): England is the castle nation,
  // Rome the infantry nation. Effects in sim/nations (and the squad abilities in data/abilities.ts).
  n('england', 'town_hall', 'murder_holes', 'Murder Holes', 'English gates, towers and forts drop stones and hot oil on enemy men at their foot: up to 3 men every 2 s each.', 3, { stone: 200, wealth: 150 }, 55),
  n('england', 'barracks', 'longbow_palings', 'Longbow Palings', 'Longbowmen get the Palings button: 3 free sharp stakes in 8 s, every 45 s.', 3, { timber: 100, wealth: 100 }, 45),
  n('england', 'town_hall', 'network_of_castles', 'Network of Castles', 'Own squads within 40 m of an English tower, fort or Town Hall in a fight shoot 20 percent faster and get +0.03 melee skill.', 3, { stone: 200, wealth: 200 }, 60),
  n('england', 'forge', 'bill_hooks', 'Bill Hooks', 'Billmen and Yeomen of the Guard can drag riders from their horses (a hit knocks a rider down 25 percent of the time).', 3, { food: 150, metal: 100 }, 45),
  n('england', 'siege_works', 'warwolf_train', 'Warwolf Siege Train', 'The Warwolf moves at 1.5 m/s (was 1.1) and sets up in 35 s (was 60).', 4, { timber: 300, metal: 200 }, 60),
  n('england', 'forge', 'hollow_square', 'Hollow Square', 'Gun squads get the Square button: a hollow square that braces against charges on all four sides and fires from every face.', 5, { food: 500, metal: 400, wealth: 300, knowledge: 200 }, 90),
  n('rome', 'town_hall', 'viae', 'Viae', 'Roman units and caravans move 15 percent faster on own trade roads and 5 percent faster in own territory.', 2, { stone: 150, wealth: 100 }, 50),
  n('rome', 'forge', 'pila', 'Pila', 'Hastati, Principes, Legionaries, Palatini and Praetorians throw one pilum each before contact. A pilum in a shield makes it useless for 30 s.', 2, { food: 120, metal: 80 }, 40),
  n('rome', 'town_hall', 'marching_camps', 'Castra Aestiva', 'A Roman Siege Camp goes up in 8 s (was 15), costs no food and gets a free ring of 4 stakes.', 2, { food: 100, timber: 150 }, 40),
  n('rome', 'forge', 'cohort_drill', 'Cohort Drill', 'The testudo forms twice as fast, moves at 0.6 of run speed (was 0.5) and holds 8 s after the general leaves or falls.', 3, { food: 200, metal: 150, wealth: 100 }, 55),
  n('rome', 'barracks', 'marian_reforms', 'Marian Reforms', 'Roman foot squads have 2 more men and carry their own rations: half the out of supply penalty.', 3, { food: 200, metal: 150, wealth: 150 }, 60),
  n('rome', 'town_hall', 'theodosian_walls', 'Theodosian Walls', 'Roman stone, brick and concrete walls, gates and towers +25 percent integrity and half damage from round shot. Each finished wall ring gets a free ditch in front.', 4, { stone: 400, wealth: 300, knowledge: 150 }, 80),
  // Japan is the fast nation, Egypt the nation of plenty and chariots (builder japan-egypt; tuning in
  // data/japan.ts and data/egypt.ts, effects in sim/nations/japan.ts and egypt.ts).
  n('japan', 'barracks', 'hayagake', 'Hayagake', 'Japanese foot soldiers run and charge 8 percent faster.', 2, { food: 150, wealth: 100 }, 45),
  n('japan', 'forge', 'bushido', 'Bushido', 'Shock squads and Iga Shinobi down to half their men make a last stand: +0.08 melee skill and no fatigue slowdown.', 3, { food: 200, metal: 150, wealth: 100 }, 55),
  n('japan', 'barracks', 'metsubushi', 'Metsubushi', 'Iga Shinobi get the Smoke button: an 8 m smoke cloud for 8 s. Squads shooting from it or into it aim half as well, and the Shinobi in it are hidden again at once.', 3, { wealth: 150, knowledge: 50 }, 50),
  n('japan', 'stable', 'yabusame', 'Yabusame', 'Bushi Horse Archers shoot on the move at a trot (0.7 accuracy), also while riding away. Never at a gallop.', 3, { food: 200, wealth: 150 }, 55),
  n('japan', 'barracks', 'umadome', 'Umadome Fences', 'Teppo squads get the Fence button: they plant 2 bamboo fences in front of them in 10 s (anti-cavalry, light cover). At most 4 per squad.', 4, { timber: 150, wealth: 150 }, 60),
  n('japan', 'forge', 'nagashino', 'Nagashino Volley', 'A new general skill: every gun squad in his aura fires its next volley together on his signal (+15 percent accuracy), then reloads 20 percent faster for 20 s.', 5, { food: 600, metal: 400, wealth: 300, knowledge: 200 }, 90),
  n('egypt', 'farm', 'nile_granaries', 'Nile Granaries', 'Farms within 30 m of water make 15 percent more food. Squads resting in a city that has its water heal 25 percent faster.', 2, { timber: 150, wealth: 80 }, 45),
  n('egypt', 'stable', 'chariot_runners', 'Chariot Runners', 'Runners finish the men an Egyptian chariot charge knocks flat: kill chance 0.45 (was 0.3).', 2, { timber: 150, metal: 100, wealth: 50 }, 45),
  n('egypt', 'forge', 'ta_seti', 'Ta-Seti Bowmen', 'Egyptian bowmen get the Arrow Storm button: they shoot 1.5 times as fast for 10 s, then tire.', 3, { timber: 150, wealth: 150 }, 50),
  n('egypt', 'stable', 'furusiyya', 'Furusiyya', 'Mamluk Horse Archers shoot on the move at any pace (0.75 accuracy), also while riding away.', 3, { food: 200, metal: 150, wealth: 150 }, 55),
  n('egypt', 'forge', 'naft_fire', 'Naft Fire', 'Naffatun pots reach 26 m (was 20) and set the men they burst among on fire.', 4, { metal: 150, wealth: 200, knowledge: 80 }, 60),
  n('egypt', 'temple', 'desert_heat', 'Desert Heat', 'Enemy squads out of supply in Egyptian land tire 30 percent faster. Their own wagon, fort or siege camp keeps them supplied.', 5, { food: 500, wealth: 500, knowledge: 250 }, 90),

  // Gather upgrades, bought at the gather building (values in sim/economy/tuning.ts GATHER_LINE).
  g('woodcutter', 1, 'Iron Axes', 'Woodcutters gather 20 percent more timber.', 2, { food: 100, timber: 60 }, 35),
  g('woodcutter', 2, 'Crosscut Saws', 'Woodcutters gather 20 percent more timber.', 3, { food: 200, timber: 120, wealth: 80 }, 50),
  g('woodcutter', 3, 'Sawmill', 'Woodcutters gather 20 percent more timber.', 4, { food: 350, timber: 200, wealth: 200 }, 65),
  g('mine', 1, 'Iron Picks', 'Miners gather 20 percent more stone, metal and gold.', 2, { food: 100, timber: 100 }, 35),
  g('mine', 2, 'Ore Carts', 'Miners gather 20 percent more stone, metal and gold.', 3, { food: 200, timber: 200, wealth: 80 }, 50),
  g('mine', 3, 'Blasting Powder', 'Miners gather 20 percent more stone, metal and gold.', 4, { food: 350, timber: 300, wealth: 200 }, 65),
  g('farm', 1, 'Ox Plough', 'Farmers gather 20 percent more food.', 2, { timber: 120, wealth: 40 }, 35),
  g('farm', 2, 'Crop Rotation', 'Farmers gather 20 percent more food.', 3, { timber: 220, wealth: 100 }, 50),
  g('farm', 3, 'Seed Drill', 'Farmers gather 20 percent more food.', 4, { timber: 350, wealth: 220 }, 65),
];

const byId = new Map(TECHS.map((x) => [x.id, x]));
export const getTech = (id: string): TechDef | undefined => byId.get(id);

/** Library one-off upgrades, in panel order. */
export const LIBRARY_UPGRADES: readonly TechDef[] = TECHS.filter((x) => x.at === 'library' && x.track === null);
/** Shared Forge tiers (every nation), in panel order. */
export const FORGE_TECHS: readonly TechDef[] = TECHS.filter((x) => x.at === 'forge' && x.nation === undefined);
/** Shared Stable techs, in panel order (nation techs there: siteTechs). */
export const STABLE_TECHS: readonly TechDef[] = TECHS.filter((x) => x.at === 'stable' && x.nation === undefined);
/**
 * One-off techs a building of `site` offers to `nation`, in panel order: the shared ones (no `nation`),
 * then that nation's own when `own` is true (play-test round 10b: the Forge panel's crest row).
 */
export function siteTechs(site: string, nation: NationId, own: boolean): TechDef[] {
  return TECHS.filter((x) => x.at === site && x.track === null &&
    (own ? x.nation === nation : x.nation === undefined) && supportsResearch(nation, x));
}
/** Shared Temple techs, in panel order (nation techs there: siteTechs). */
export const TEMPLE_TECHS: readonly TechDef[] = TECHS.filter((x) => x.at === 'temple' && x.nation === undefined);
/** Gather upgrade lines by building, in step order (nation techs there, like Nile Granaries: siteTechs). */
export const GATHER_UPGRADES: Readonly<Record<GatherSite, readonly TechDef[]>> = {
  woodcutter: TECHS.filter((x) => x.at === 'woodcutter' && x.nation === undefined),
  mine: TECHS.filter((x) => x.at === 'mine' && x.nation === undefined),
  farm: TECHS.filter((x) => x.at === 'farm' && x.nation === undefined),
};

/** Cities allowed: 2 to start, more from Civic research. */
export const BASE_CITY_LIMIT = 2;
