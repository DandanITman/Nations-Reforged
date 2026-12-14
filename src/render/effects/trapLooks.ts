// How each trap looks and sounds when it fires (docs/TECH.md section 23.4, GDD 8.8). Plain TypeScript:
// effects and audio both key off the same look, so a trap's burst and its sound always match.

/**
 * 'pit': spike and stake pits (dust and splinters). 'barrier': spiked log barriers. 'small': caltrops
 * and wire (small puffs). 'sand': a sand pit caves in. 'tunnel': the ground collapses in a dust cloud.
 * 'oil': hot oil pours from the gate top. 'holes': stones fall through the gate arch. 'drop': stones
 * fall from the tower top along the wall. 'logs' and 'rocks': logs or boulders roll down the slope.
 * 'firepots': pots of fire thrown down. 'bolts': bolts from a hidden nest. 'grape': a cannon fires
 * grapeshot from the gate. 'loopholes': muzzle flashes along the tower. 'blast': kegs, buried charges
 * and mines explode. 'drawbridge': the bridge drops with a crash.
 */
export type TrapLook =
  | 'pit'
  | 'barrier'
  | 'small'
  | 'sand'
  | 'tunnel'
  | 'oil'
  | 'holes'
  | 'drop'
  | 'logs'
  | 'rocks'
  | 'firepots'
  | 'bolts'
  | 'grape'
  | 'loopholes'
  | 'blast'
  | 'drawbridge';

/** Trap id (data/traps.ts) to its look. */
export const TRAP_LOOK: Readonly<Record<string, TrapLook>> = {
  spike_pit: 'pit',
  bamboo_stakes: 'pit',
  chevaux: 'barrier',
  caltrops: 'small',
  barbed_wire: 'small',
  sand_pit: 'sand',
  tunnel_collapse: 'tunnel',
  hot_oil: 'oil',
  murder_holes: 'holes',
  ishi_otoshi: 'drop',
  rock_drop: 'rocks',
  rolling_logs: 'logs',
  fire_pots: 'firepots',
  scorpion_nest: 'bolts',
  grapeshot: 'grape',
  hand_cannon_loopholes: 'loopholes',
  powder_kegs: 'blast',
  fougasse: 'blast',
  tripwire_mine: 'blast',
  minefield: 'blast',
  drone_mine: 'blast',
  drawbridge_drop: 'drawbridge',
  lilia: 'pit',
  stimuli: 'small',
  greek_fire: 'firepots',
  ericius: 'barrier',
};

/** The look of trap type `id` (an unknown id shows small puffs). */
export function trapLookOf(id: string): TrapLook {
  return TRAP_LOOK[id] ?? 'small';
}
