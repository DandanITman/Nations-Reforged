// The Forge (play-test round 10b, docs/IDEAS_round10.md section 6): a city building (data/buildings.ts
// 'forge') that researches the shared gear tiers (data/techs.ts FORGE_TECHS) for the whole nation. Its
// name is the nation's own. The effects live in sim/economy/tuning.ts UPGRADE_FX and sim/combat/gear.ts;
// this file says which squads a tier touches (the weapon glint when it finishes).
//
// Nation-unique Forge techs: a TechDef with `at: 'forge'` and a `nation` shows in the Forge panel's
// second row, under the nation's crest, and only that nation can research it (sim/economy/research.ts).

import { fromKits } from './nations';
import type { NationId } from './nations';
import type { UnitTypeDef } from './units';

/** The Forge's name per nation. */
export const FORGE_NAMES: Readonly<Record<NationId, string>> = fromKits<string>({
  japan: 'Kaji-ba',
  egypt: 'Armoury',
  england: 'Smithy',
  rome: 'Fabrica',
}, () => 'Smithy');

/** Shared tier tracks of the Forge, and the tech ids on each in tier order. */
export const FORGE_TRACKS: Readonly<Record<string, readonly string[]>> = {
  melee: ['bronze_edges', 'iron_weapons', 'steel_weapons'],
  armour: ['padded_coats', 'mail', 'plate'],
  ranged: ['fletching', 'ballistics', 'bodkin_points', 'paper_cartridges', 'flintlocks'],
  cavalry: ['horseshoes', 'barding', 'couched_lances'],
  gunners: ['plug_bayonets'],
};

/** A military unit (not a citizen, priest or other civil role). */
const military = (t: UnitTypeDef): boolean => t.role === 'military';
/** Horse or chariot (not a crewed gun). */
const mountedType = (t: UnitTypeDef): boolean => t.gun === null && (t.mount === 'horse' || t.mount === 'chariot');
/** On foot with no gun to serve. */
const footType = (t: UnitTypeDef): boolean => t.gun === null && t.mount === 'none';
const BOWS: ReadonlySet<string> = new Set(['yumi', 'longbow', 'composite', 'horsebow', 'shortbow']);
const GUNS: ReadonlySet<string> = new Set(['matchlock', 'musket']);

/**
 * True when Forge tech `tech` changes squads of type `t` (they glint when it finishes). Unknown ids
 * (nation techs added later) touch every military squad.
 */
export function forgeAffects(tech: string, t: UnitTypeDef): boolean {
  if (!military(t)) return false;
  switch (tech) {
    case 'bronze_edges':
    case 'iron_weapons':
    case 'steel_weapons':
      return t.gun === null;
    case 'padded_coats':
    case 'mail':
    case 'plate':
      return footType(t);
    case 'fletching':
    case 'bodkin_points':
      return t.ranged !== null && BOWS.has(t.ranged);
    case 'ballistics':
      return t.ranged !== null;
    case 'paper_cartridges':
    case 'flintlocks':
    case 'plug_bayonets':
      return t.ranged !== null && GUNS.has(t.ranged);
    case 'horseshoes':
    case 'barding':
      return mountedType(t);
    case 'couched_lances':
      return mountedType(t) && (t.melee === 'lance' || t.weapon === 'lance');
    default:
      return true;
  }
}

/** True for a bow (the Fletching and Bodkin Points tiers). */
export const isBowId = (id: string): boolean => BOWS.has(id);
/** True for a hand gun of foot or horse (Paper Cartridges, Flintlocks, Plug Bayonets). */
export const isGunId = (id: string): boolean => GUNS.has(id);
