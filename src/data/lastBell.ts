// The Last Bell (play-test round 17, docs/GAMEPLAY_IDEAS.md idea 1): while a player's capital Town Hall is
// broken and the capture countdown runs, that player may ring once a match. Each nation has its own last
// stand (sim/capture/lastBell.ts). Times are seconds, distances meters.

import { BOULDER } from './horizonWar';
import type { NationId } from './nations';
import type { RangedWeaponDef } from './weapons';

export interface LastBellDef {
  name: string;
  /** One line for the button: what it does. */
  help: string;
  /** What the attacker reads. */
  foe: string;
  /** Painted icon, category/id. */
  icon: string;
}

export const LAST_BELL: Readonly<Record<NationId, LastBellDef>> = {
  japan: { name: 'Seven Samurai', help: 'Seven master swordsmen step out of the hall.', foe: 'Seven samurai step out of the hall', icon: 'units/jp_samurai' },
  egypt: { name: 'Cut the Dykes', help: 'Mud round the hall for 30 s: the enemy wades at half speed and the countdown slows.', foe: 'The Egyptians cut the dykes. You wade in mud', icon: 'powers/nileInundation' },
  england: { name: 'Every Man a Bowman', help: 'Every citizen in town takes a longbow for one minute.', foe: 'Every villager takes up a longbow', icon: 'units/en_longbowman' },
  rome: { name: 'Rome Does Not Give Up', help: 'The countdown goes back up to 60 s.', foe: 'Rome does not give up. It holds for 60 s more', icon: 'powers/legionMuster' },
  inca: { name: 'The Mountain Falls', help: 'Stones roll down from the hall on all sides, three times.', foe: 'Stones roll down from the hall. Get away from it', icon: 'abilities/rollingStones' },
  mexica: { name: 'The Last Levy', help: 'Your farmers come as Eagle Warriors, in any age, even after a Final Levy.', foe: 'The Mexica farmers come as Eagle Warriors', icon: 'units/mx_elite' },
  mongols: { name: 'The Great Tent Rolls', help: 'The town is lost. Get the tent 150 m away and you fight on.', foe: 'The Great Tent is on its wagon. Stop it', icon: 'units/mo_caravan' },
  haudenosaunee: { name: 'Gone Like Smoke', help: 'All your foot near the hall vanish, then strike from hiding.', foe: 'Their warriors are gone. Look behind you', icon: 'units/ha_elite' },
  khmer: { name: 'Loose the Elephants', help: 'Four riderless elephants run out through everybody, friends too.', foe: 'The Khmer let the elephants loose', icon: 'abilities/stampede' },
  byzantines: { name: 'Ring of Fire', help: 'Greek Fire burns round the hall for 20 s.', foe: 'Greek Fire burns round the hall. Get out of the ring', icon: 'abilities/greekFire' },
  kievan_rus: { name: 'The Great Bell', help: 'Each other town sends a militia squad at a run.', foe: 'The great bell rings. Other towns send help', icon: 'commands/ringBell' },
  chinese: { name: 'The Empty Fort', help: 'Gates open, a man plays music, and the countdown stops for 25 s.', foe: 'The gates stand open and a man plays music. Your men wait', icon: 'castle/toGate' },
  persians: { name: 'Ten Thousand Again', help: 'Every shock squad is back to full strength, and two stand at the hall.', foe: 'The Persian ranks are full again', icon: 'units/pe_elite' },
};

/** Seven Samurai: one squad of seven masters. `spare` is the share of hits they shrug off for `time`. */
export const SAMURAI = { unit: 'jp_samurai', men: 7, rank: 3, spare: 0.65, time: 60 } as const;

/**
 * Mud: enemy squads within `radius` of the hall go at `pace` and fight badly (nations/warState.ts shaken);
 * wading tires them by `tire` a second and spoils their aim (suppression at least `rattle`). The countdown
 * runs at `clock` of its speed.
 */
export const MUD = { radius: 45, time: 30, pace: 0.5, clock: 0.3, tire: 0.08, rattle: 0.4 } as const;

/**
 * Citizens with longbows, those within `reach` of the hall. They shoot from fences and doorways: `spare` of the hits miss them, and
 * with arrows from every side the enemy within `fear` of the hall is shaken. */
export const YEOMEN = { unit: 'en_longbowman', time: 60, reach: 90, rank: 3, spare: 0.5, fear: 45, rattle: 0.5 } as const;

/** Rome: the countdown stands at `time` again, and enemy men in the square take the city at `bar` of the usual speed. */
export const ROME_HOLDS = { time: 60, bar: 0.5 } as const;

/** Stones of one wave, from the foot of the hall on all sides. `drag` is what rolling costs (m/s per second). */
export const AVALANCHE = { waves: 3, gap: 4, stones: 36, speed: 15, drag: 2 } as const;
/** Bigger than the stones a squad rolls. */
export const HALL_STONE: RangedWeaponDef = { ...BOULDER, damage: 340 };

/** Farmers and citizens come in pairs, at most `most` squads of `men`. */
export const LAST_LEVY = { reach: 90, most: 4, men: 7 } as const;

/** The wagon must be `away` from the old hall. After `limit` s near it the player is out. */
export const TENT = { away: 150, most: 230, limit: 120, speed: 1, men: 3, integrity: 0.5 } as const;

/** Foot within `reach` of the hall slip `step` m away unseen for `hide` s (the enemy looks for them: the countdown stands still), then hit hard for `strike` s an enemy who is shaken for `shaken` s and looks behind him (the countdown runs at `clock`). */
export const SMOKE_AWAY = { reach: 90, step: 24, hide: 8, strike: 40, shaken: 40, rattle: 0.7, clock: 0.4 } as const;

/** Riderless elephants run out `run` m and back again until `time`, and then off. */
export const LOOSE_ELEPHANTS = { unit: 'kh_elite', count: 4, run: 40, time: 20, speed: 1.3, harm: 1, tread: 1.2, again: 2 } as const;

/** The ring between `inner` and `outer` m of the hall. `ignite` is the chance per `every` s that an enemy in it burns, and every enemy within `fear` is shaken. Nobody can hold the hall through it or on the hot ground after it: the countdown stands still for `hold` s. */
export const FIRE_RING = { inner: 7, outer: 36, fear: 60, time: 20, hold: 30, every: 0.5, ignite: 0.14, rattle: 0.6 } as const;

/** One squad for each other town, met on the road `road` m out at most. With no other town, `least` come from the farms. */
export const MILITIA = { road: 70, speed: 1.5, least: 1, most: 4 } as const;

/** Persian shock squads refilled; with fewer than `guard` of them within `reach` of the hall, new ones step out of it. */
export const TEN_THOUSAND = { guard: 2, reach: 60 } as const;

/** The countdown stands still this long, and the enemy within `radius` fears a trap: he fights badly and shoots wide (suppression at least `rattle`), and the wait wears him out (`tire` a second). */
export const EMPTY_FORT = { time: 25, radius: 60, rattle: 0.7, tire: 0.06 } as const;
