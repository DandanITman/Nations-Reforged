import type { BuildingTypeId } from './buildings';
import type { NationId } from './nations';
import { isSimpleRoster } from './roster';

// Infantry and siege crews share the barracks in these nations. The forward fort
// (siege_fort) supplies troops and remains useful independently of a general's camp.
export function supportsSite(nation: NationId, type: BuildingTypeId): boolean {
  return !isSimpleRoster(nation) || (type !== 'stable' && type !== 'siege_works' && type !== 'siege_camp');
}

const specialGear = new Set(['horseshoes', 'barding', 'couched_lances', 'paper_cartridges', 'flintlocks', 'plug_bayonets']);

/** Shared bow, armour and melee tiers remain available, including Ballistics. */
export function supportsResearch(nation: NationId, tech: { at: BuildingTypeId; id: string }): boolean {
  return supportsSite(nation, tech.at) && (tech.at !== 'forge' || !isSimpleRoster(nation) || !specialGear.has(tech.id));
}

export const BARRACKS_HINT = 'Train infantry and siege crews at the Barracks.';
