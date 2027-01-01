// Short role hints shared by training, upgrades and selected squads.
import { STEALTH } from '../data/heroes';
import { RARE_WEALTH } from '../data/rares';
import { formsTestudo } from '../data/rome';
import { SCHOLAR } from '../data/scholars';
import type { UnitRole, UnitTypeDef } from '../data/units';

const roles: Record<Exclude<UnitRole, 'military'>, string> = {
  citizen: 'Gathers resources and builds. Right-click a damaged building to put out fires and repair it. Build a Town Hall to found a city.',
  scout: 'Explores the map, searches ruins and can disarm enemy traps.',
  merchant: `Works a rare resource for up to ${RARE_WEALTH} Wealth per minute. Sharing the site pays less.`,
  caravan: 'Travels between cities to earn Wealth and lay roads along trade routes.',
  scholar: `Produces Knowledge while studying in town, up to ${SCHOLAR.perBuilding} per University. Shelters inside during raids.`,
  supply: 'Military support. Keeps nearby troops supplied beyond your borders and heals the wounded.',
  priest: 'Heals nearby soldiers. Carry relics to a Temple outside your capital for bonuses.',
  guard: 'Chases intruders near its home city and returns when they leave.',
};

/** What to train this unit for. Match the actual equipment where units share a line. */
export function unitRoleText(type: UnitTypeDef): string {
  if (type.role !== 'military') return roles[type.role];
  if (type.id === 'kr_cossack') return 'Swift light cavalry from the Cossack Sich. Raid supply lines and chase down fleeing archers. Avoid braced spears.';

  if (type.id === 'kh_elite') return 'Six elephants can smash a cavalry line. Avoid braced spears. An upgraded Elephant Yard cuts cost and training time there by 25%.';
  if (type.id === 'in_elite') return 'Armored Sun Guard hold the front and protect your slingers. Strong against spears.';
  if (type.nation === 'inca' && type.line === 'archers') return 'Slingers attack infantry from behind your guards. Keep them away from cavalry.';
  if (type.id === 'ha_elite') return 'Hidden archers ambush infantry. Close enemies and fighting reveal them.';
  if (type.ranged === 'repeater') return 'Rapid volleys punish infantry at short range. Enemy bows can outrange this squad.';

  switch (type.line) {
    case 'spear':
      if (formsTestudo(type)) return 'Brace against cavalry charges. Keep close to your general to lock shields against arrows.';
      return 'Hold the line. Use Set Spears to stop cavalry charges from the front.';
    case 'shock':
      if (STEALTH.units.has(type.id)) return 'Ambush archers and siege crews. Stays hidden until enemies get close or fighting starts.';
      if (formsTestudo(type)) return 'Strong against spearmen up close. Keep near your general to lock shields against arrows.';
      return 'Deal extra damage to spearmen and archers in melee. Charge from the flank.';
    case 'archers':
      if (type.ranged === 'firepot') return 'Throws fire pots that burst among tightly packed infantry at short range.';
      if (type.ranged === 'javelin') return 'Throws hard-hitting javelins at infantry from short range. Keep clear of cavalry.';
      if (type.ranged === 'sling') return 'Slings stones at lightly armoured infantry. Enemy bows outrange these slingers.';
      if (type.ranged === 'longbow') return 'Picks off infantry from beyond the reach of other bows. Guard against cavalry.';
      return 'Shoots lightly armoured infantry from a distance. Keep spearmen nearby to stop cavalry.';
    case 'gunpowder':
      return 'Close volleys pierce heavy armour. Protect the squad from cavalry while it reloads.';
    case 'lightCav':
    case 'heavyCav':
      if (type.ranged !== null) return 'Harass infantry with arrows, then ride out of reach before they close in.';
      if (type.line === 'lightCav') return 'Race around the flanks to catch archers and siege crews. Avoid braced spears.';
      return 'Charge exposed archers and gunners. Braced spears can stop a head-on charge.';
    case 'siege':
      if (type.gun === 'ram') return 'Batters gates and walls at close range. Breaks gates fastest.';
      if (type.gun === 'ladder') return 'Send the crew to an enemy wall. Keep them there while your infantry climbs over.';
      if (type.ranged === 'great_crossbow') return 'Bolts can pierce two soldiers in a row. Weak against stone walls.';
      if (type.ranged === 'bombard') return 'Smashes walls from a distance. Give the crew a clear line of fire.';
      if (type.ranged === 'warwolf') return 'Hits structures harder than a trebuchet but takes longer to set up.';
      return 'Lobs stones over friendly troops at long range. Targets structures only.';
    case 'artillery':
      return 'Fires through packed infantry at long range and sprays canister shot up close.';
    case 'support':
      if (type.special === 'engineer') return 'Builds field defenses quickly and disarms enemy traps.';
      if (type.special === 'hero') return 'Leads an army. A war cry helps nearby troops move faster and survive hits.';
      return 'Leads an army and improves the aim and melee skill of its nearby squads.';
  }
}
