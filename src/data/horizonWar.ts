// The signature war move of each expansion nation (play-test round 17, GDD 5.8c): the
// tuning of all nine, and what the first-seen card says about them. Seven are squad abilities
// (data/abilities.ts, sim/abilities/effects); Ambush, Undying and the Inca's hill feet are passives
// (sim/nations/warPassives.ts). Times are seconds, distances meters.

import type { ExpansionId } from './nations';
import { RANGED, type RangedWeaponDef } from './weapons';

const DEG = Math.PI / 180;

/** Name, icon and counter of each nation's move: the card a player gets the first time one is used. */
export const WAR_MOVES: Readonly<Record<ExpansionId, { name: string; icon: string; own: string; counter: string }>> = {
  mongols: { name: 'Feigned Retreat', icon: 'abilities/feignedRetreat', own: 'Whoever chases is out of order when you turn.', counter: 'Do not chase. Spears that stand still stop the charge.' },
  mexica: { name: 'Death Whistle', icon: 'abilities/deathWhistle', own: 'Squads within 25 m are shaken. Strike now.', counter: 'Spread your squads out, or shoot them before they get near.' },
  khmer: { name: 'Stampede', icon: 'abilities/stampede', own: 'They run straight through, then need rest.', counter: 'Set spears or stakes. Keep horses away. They are tired after it.' },
  byzantines: { name: 'Greek Fire', icon: 'abilities/greekFire', own: 'It burns men, engines, gates and wooden works.', counter: 'It reaches 12 m. Shoot from farther off, or fight in water.' },
  haudenosaunee: { name: 'Ambush', icon: 'units/ha_elite', own: 'The first blow from the trees hits much harder.', counter: 'Scout the woods or go round them. Cut the trees they hide in.' },
  chinese: { name: 'Rocket Swarm', icon: 'abilities/rocketSwarm', own: 'Poor aim, but whoever stands under it stops shooting well.', counter: 'Loose order, or ride them down while they load.' },
  persians: { name: 'Undying', icon: 'units/pe_elite', own: 'New men fill the ranks after a fight, for a little food.', counter: 'Finish the squad in one fight, or chase it so it cannot rest.' },
  kievan_rus: { name: 'Walking Walls', icon: 'abilities/walkingWalls', own: 'Big shields stop more than half the arrows and bullets from the front.', counter: 'Shoot from the side, charge it, or use cannon and fire.' },
  inca: { name: 'Rolling Stones', icon: 'abilities/rollingStones', own: 'Stones knock down men on the slope below.', counter: 'Fight the Inca on flat ground.' },
};

/** Feigned Retreat (Mongol riders). */
export const FEINT = {
  /** An enemy squad this close can be fooled. */
  reach: 45,
  distance: 40,
  side: 12,
  /** No blow lands on the riders for this long after they turn away. */
  guard: 3,
  /** The ride out ends after this long at most. */
  giveUp: 12,
  /** The riders have this long after they turn to get their charge home. */
  charge: 10,
  /** Accuracy share of horse archers who shoot backwards. */
  aim: 0.5,
  /** An enemy squad that came after them and is within this of them when they turn is out of order for `lured` s. */
  chase: 40,
  lured: 8,
  /** Speed (m/s) of the charge back, and its kill chance: on anyone, and on men out of order. */
  speed: 2,
  kill: 1.15,
  killLured: 1.7,
  /** Accuracy of horse archers on men out of order. */
  aimLured: 1.15,
  /** Auto-cast: this long in a melee, or an enemy with hand weapons this close to horse archers. */
  autoMelee: 4,
  autoNear: 18,
} as const;

/** Death Whistle (Mexica shock foot). */
export const WHISTLE = {
  radius: 25,
  /** Shaken squads shoot worse (suppression) and lose this much melee skill, for `shaken` s. */
  suppress: 0.6,
  skill: 0.2,
  shaken: 8,
  /** Then they are used to the sound for this long: whistles in a row do not add up. */
  hardened: 25,
  /** Speed (m/s) added to the squad's own charge while it lasts. */
  speed: 2,
  /** Close by, so that the shaken seconds are spent in the melee. */
  autoRange: 16,
} as const;

/** Stampede (Khmer elephants, chariots and lancers). */
export const STAMPEDE = {
  /** An enemy squad this close can be run at. */
  reach: 40,
  /** They run on this far past the squad they hit. */
  beyond: 16,
  /** Men within this of a beast (plus both bodies) go down, each at most once in `again` s. */
  tread: 0.9,
  again: 4,
  /** Share of a man's HP a trodden man costs, per 1000 kg of beast. */
  harm: 0.2,
  /** Enemy horse within this shy for `shy` s: slower, and their charge has this share of its force. */
  scare: 20,
  shy: 6,
  shyForce: 0.45,
  shyPace: 0.8,
  fatigue: 0.4,
  giveUp: 8,
  autoRange: 32,
  autoFatigue: 0.4,
} as const;

/** Greek Fire (Byzantine spear line). */
export const GREEK_FIRE = {
  range: 12,
  arc: 28 * DEG,
  /** The jet starts this far behind the front rank, so the cone is as wide as the men who carry it. */
  back: 3,
  /** Seconds between two licks of the jet. */
  every: 0.25,
  /** Chance per lick that a man in it catches fire (sim/combat/burning.ts does the rest). */
  ignite: 0.017,
  /** Fire (0 to 1) a lick adds to a building, and damage to a field work or an engine crewman's share of HP. */
  building: 0.07,
  work: 12,
  crew: 0.15,
  autoRange: 9,
} as const;

/** Ambush (Haudenosaunee foot; passive). Hidden squads follow data/heroes.ts STEALTH. */
export const AMBUSH = {
  /** Seconds of standing still before the squad is hidden. */
  still: 2,
  /** Trees that hide a squad: this many standing within `near` m, or forest ground. */
  trees: 3,
  near: 9,
  /** An enemy squad or building this close sees them. */
  spot: 14,
  /** The first strike: blows do this much damage and shots aim this much better, for `window` s. */
  blow: 1.5,
  aim: 1.45,
  window: 3,
  /** Seconds after it leaves its hiding place in which the squad's first strike still counts as an ambush. */
  fresh: 6,
} as const;

/** Rocket Swarm (Chinese archers and crossbows). */
export const ROCKETS = {
  reach: 42,
  /** Arrows per man, all in the air within the ability's duration. */
  perMan: 2,
  /**
   * They come down anywhere within this of the target squad, and hit a man within `hit` m of where they
   * land. Men in loose order have room to step aside: `hitLoose`.
   */
  spread: 9,
  hit: 0.9,
  hitLoose: 0.5,
  /** Suppression every squad under it gets once, and fire (0 to 1) on a building under it. */
  suppress: 0.45,
  building: 0.2,
  work: 60,
  /** Seconds the men load after it. */
  reload: 2.5,
  autoRange: 38,
} as const;
/** The fire arrow with a rocket on it. It comes down steeply, over most of a shield. */
export const ROCKET: RangedWeaponDef = { ...RANGED.shortbow, damage: 45, pierce: 0.5 };

/** Undying (Persian shock foot; passive): men who join a squad that is out of combat. */
export const UNDYING = {
  elite: 'pe_elite',
  /** Seconds out of combat before the first man, seconds between men, and food per man. */
  immortals: { after: 6, every: 2, food: 10 },
  others: { after: 12, every: 5, food: 15 },
} as const;

/** Walking Walls (Kievan Rus archers and gunners). */
export const WALLS = {
  /** Share of a siege mantlet's cover (combat/siegeCover.ts: arrows 85 percent, bullets 80, engines 30). */
  cover: 0.65,
  /** Pace and reload with the shields up. */
  pace: 0.55,
  reload: 1.8,
  /** Auto-cast: up when enemy shooters are this close, down after `clear` s with none. */
  autoRange: 60,
  clear: 6,
} as const;

/** Rolling Stones and hill feet (Inca foot). */
export const HIGHLAND = {
  /** Least drop (m) to the target, and how far off it may be. */
  drop: 2,
  reach: 45,
  /** Auto-cast: at a squad this close with this many men, by a squad that is not in a melee. */
  autoRange: 38,
  autoMen: 5,
  stones: 9,
  /** Start speed, and what rolling costs on flat ground (m/s per second); a slope gives it back. */
  speed: 11,
  drag: 4,
  /** Speed on slopes that slow others to 0.9. */
  slope: 1.05,
  /** A squad this much higher than its foe does `edge` of the damage, and takes `guard` of it. */
  above: 1,
  edge: 1.2,
  guard: 0.85,
} as const;
/** The stone: a rolling round shot (combat/projectiles.ts rollShot) of its own. */
export const BOULDER: RangedWeaponDef = { ...RANGED.stone_thrower, damage: 110, structure: 20, splash: 0, speed: HIGHLAND.speed };
