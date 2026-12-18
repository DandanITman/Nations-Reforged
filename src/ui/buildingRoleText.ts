import { districtHelp } from '../data/districts';
import { isSimpleRoster } from '../data/roster';
import { BUILDINGS, houseCapacity, HOUSE_POP, type BuildingTypeId } from '../data/buildings';
import { libraryLimit } from '../data/library';
import { HORIZON, isExpansion, type NationId } from '../data/nations';
import { SIGNATURES } from '../data/signatures';
import { WOOD_RADIUS, WOOD_TREES } from '../sim/cities/placement';

/** One-line hint per type for the tooltip. */
export const BUILDING_ROLE: Record<BuildingTypeId, string> = {
  town_hall: 'Founds a new city. Trains citizens and scouts, and researches the next age.',
  farm: `${BUILDINGS.farm.workers} workers grow Food here. Uses one field in your city.`,
  woodcutter: `${BUILDINGS.woodcutter.workers} workers gather Timber. Needs ${WOOD_TREES} trees within ${WOOD_RADIUS} m. Closer trees mean shorter walks.`,
  mine: `${BUILDINGS.mine.workers} workers mine Stone or Metal, or turn Gold into Wealth.`,
  market: 'Trade goods and train caravans, merchants and supply wagons.',
  library: 'Research Military, Civic, Commerce and Science upgrades for your whole nation.',
  university: `${BUILDINGS.university.workers} scholars can study here to produce Knowledge for research.`,
  temple: 'Train priests to heal troops. Temples outside the capital can house relics.',
  barracks: 'Train infantry and archers. Research upgrades for every squad of the same type.',
  stable: 'Train fast riders to flank archers and siege crews, or heavy cavalry to charge.',
  siege_works: 'Build rams to break gates, ladders to cross walls and artillery for long-range fire.',
  wall: 'Blocks enemies and gives ranged troops a place to fire from. Built with Fortify.',
  gate: 'Lets the owner through the wall and blocks everyone else.',
  tower: 'Upgrade walls in Fortify to arm city towers. Castle upgrades add individual siege engines.',
  watch_fort: 'Spots approaching enemies and passes the alarm to linked forts and towers.',
  border_fort: 'Pushes your territory and shoots at enemies.',
  supply_fort: 'Heals squads and keeps them in supply around it. Trains supply wagons.',
  siege_fort: 'Keeps an army supplied during a siege. Build near an enemy city.',
  river_fort: 'Goes near a ford. Guards it and shoots at enemies crossing.',
  wonder: 'A wonder: a lasting bonus. The Great Wonder can win the match.',
  signal_tower: 'A signal tower on a high point. Hold it for wide vision.',
  landmark: 'Changes with each age of its holder and gives that age\'s bonus.',
  dam: 'Destroy it and the valley below floods.',
  drawbridge: 'Raise to close the moat crossing or lower to let troops through. Rebuild a destroyed bridge at the Town Hall.',
  ditch: 'Slows infantry and forces cavalry and siege engines onto causeways.',
  siege_camp: "Trains siege crews near the front. A general can pitch this camp.",
  house: `+${HOUSE_POP} population capacity. Larger cities can support more houses.`,
  forge: 'Weapon, armour and gear upgrades for the whole nation. One per city.',
  // Play-test round 10b: signature buildings, one per player (data/signatures.ts).
  royal_keep: `England's signature building. ${SIGNATURES.england.passive} Power: ${SIGNATURES.england.power.name}.`,
  castra: `Rome's signature building. ${SIGNATURES.rome.passive} Power: ${SIGNATURES.rome.power.name}.`,
  relay_station: `Japan's signature building. ${SIGNATURES.japan.passive} Power: ${SIGNATURES.japan.power.name}.`,
  royal_stables: `Egypt's signature building. ${SIGNATURES.egypt.passive} Power: ${SIGNATURES.egypt.power.name}.`,
};

export function buildingRole(type: BuildingTypeId, nation: NationId): string {
  const sig = SIGNATURES[nation];
  const help = districtHelp(nation, type);
  if (type === 'house' && nation === 'chinese') return `+${houseCapacity(nation)} population capacity. Larger cities can support more houses.`;
  if (type === 'library') return BUILDING_ROLE.library + ` Branches reach level ${libraryLimit(nation)}.` + (help ? '\n' + help : '');
  if (isSimpleRoster(nation)) {
    if (type === 'forge') return 'Research melee, armour and ranged upgrades for your troops.';
    if (type === 'barracks') return 'Train spears, guards and ranged troops here. Siege unlocks in Age II. Your squads improve for free as you advance.';
    if (type === 'town_hall') return 'Found a city. Train citizens, scouts, generals and your hero here. Advance the age to improve your army automatically.' + (help ? '\n' + help : '');
  }
  if (nation === 'byzantines' && type === 'town_hall') {
    return 'Extend the capital by placing a City Plaza in the green band. Train citizens, advance the age and choose a district charter. Fortify all linked districts from the Imperial Palace.';
  }
  if (nation === 'kievan_rus' && type === 'town_hall') {
    return 'Found a Cityfort. Use Build (B) here for streets and self-building town blocks. The 15 timber levy funds expanding walls. Citizens build farms and rural sites outside.';
  }
  if (nation === 'kievan_rus' && type === 'stable') {
    return 'Train cavalry beyond the Cityfort. Upgrade to a Cossack Sich in Age IV to raise fast raiders.';
  }
  if (type === 'farm' && help && (nation === 'haudenosaunee' || nation === 'inca')) return help;
  if (isExpansion(nation)) {
    if (type === sig.id) {
      const site = nation === 'haudenosaunee' ? `Build in a forest clearing with ${WOOD_TREES} mature trees within ${WOOD_RADIUS} m. ` : '';
      return site + sig.passive + ' ' + sig.power.name + '. ' + sig.power.help + (help ? '\n' + help : '');
    }
    if (type === 'town_hall') return BUILDING_ROLE[type] + '\n' + HORIZON[nation].perk + '. ' + HORIZON[nation].help + (help ? '\n' + help : '');
  }
  return BUILDING_ROLE[type] + (help ? '\n' + help : '');
}
