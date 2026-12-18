// Guard animals (play-test round 5, sim/guards): a castle upgrade bought once per walled city. It puts
// a kennel (or a lion pen) by the Town Hall and keeps a pack of the nation's guard animals alive for
// free. They stay on the city's leash and set on enemies that come inside or close to the walls.
//
// Each nation's animal has a historical root: English mastiffs went to war (Henry VIII sent hundreds
// to Charles V); Ramesses II took a tame lion into battle at Kadesh; in Japan the Matagi hunters of
// the north kept Akita-type hounds, the dogs nearest to a war dog that Japan bred.

import { horizonId } from './horizonUnits';
import { fromKits, type NationId } from './nations';
import type { Cost } from './resources';

export interface KennelDef {
  /** Unit type id of the animals (data/units.ts). */
  unit: string;
  /** Name of the upgrade and its prop: the button label. */
  name: string;
  /** One line for the button's tooltip. */
  blurb: string;
  /** One-time purchase price and seconds per replacement animal. */
  cost: Cost;
  respawn: number;
}

export const GUARDS = {
  /** Earliest age (Classical). */
  minAge: 2,
  /** Standard kennel price, once per city. */
  cost: { food: 150, wealth: 100 } as Cost,
  /** Seconds between new animals while the pack is below its size (the unit's squadSize). Free. */
  respawn: 30,
  /** Leash radius from the Town Hall (m); it grows to reach just past the city's walls. */
  leash: 60,
  /** The leash reaches this far past the farthest wall piece (m), up to `leashMax`. */
  wallReach: 10,
  leashMax: 100,
  /** A chase is called off once the target or the pack is this far past the leash (m). */
  slack: 8,
  /** Seconds between the pack's looks for enemies. */
  think: 0.5,
  /** Seconds between leash re-measures (walls can grow). */
  measure: 10,
  /** Mounted enemies count this much farther (m) when the pack picks a target: foot first. */
  mountedPenalty: 25,
  /** The pack walks back to its post once it is this far from it (m) with nothing to fight. */
  homeSlack: 6,
  /** The kennel stands this far (m) from the Town Hall's edge. */
  kennelGap: 6,
} as const;

// A full pack of lions takes as long to replace as six dogs.
export const KENNELS = fromKits<KennelDef>({
  england: { unit: 'en_war_mastiff', name: 'Mastiff Kennel', cost: GUARDS.cost, respawn: GUARDS.respawn,
    blurb: 'The toughest dogs. Strong against archers and siege crews.' },
  egypt: { unit: 'eg_war_lion', name: 'Lion Pen', cost: { food: 240, wealth: 130 }, respawn: 60,
    blurb: 'Each lion pounces on one enemy at a time. A full pack can face two Classical infantry squads.' },
  japan: { unit: 'jp_matagi_hound', name: 'Hound Kennel', cost: { food: 125, wealth: 65 }, respawn: GUARDS.respawn,
    blurb: 'Fast, lightly built hunters that chase down skirmishers.' },
  rome: { unit: 'ro_molossian', name: 'Molossian Kennel', cost: { food: 140, wealth: 85 }, respawn: GUARDS.respawn,
    blurb: 'Sturdy hounds that excel against lightly armoured raiders.' },
}, (base, n) => ({ ...base, unit: horizonId(n, base.unit) }));
