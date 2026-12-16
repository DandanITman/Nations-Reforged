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
}

export const KENNELS = fromKits<KennelDef>({
  england: { unit: 'en_war_mastiff', name: 'Mastiff Kennel', blurb: 'War mastiffs, as Henry VIII sent to war.' },
  egypt: { unit: 'eg_war_lion', name: 'Lion Pen', blurb: 'War lions, like the lion Ramesses II kept at Kadesh.' },
  japan: { unit: 'jp_matagi_hound', name: 'Kennel', blurb: 'Matagi hounds, the Akita-type dogs of the northern hunters.' },
  rome: { unit: 'ro_molossian', name: 'Molossian Kennel', blurb: 'Molossian hounds, the great war dogs of Epirus that Roman armies kept.' },
}, (base, n) => ({ unit: horizonId(n, base.unit), name: 'City Guard', blurb: 'Trains a pack to protect the Town Hall.' }));

export const GUARDS = {
  /** Earliest age (Classical). */
  minAge: 2,
  /** Price of the upgrade, once per city. */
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
