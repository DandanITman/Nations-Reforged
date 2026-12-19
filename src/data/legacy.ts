import type { BuildingTypeId } from './buildings';
import type { NationId } from './nations';
import type { Cost } from './resources';

export interface LegacyChoice {
  id: string;
  name: string;
  description: string;
  cost: Cost;
  icon?: string;
  age?: number;
  active?: boolean;
  /** An attached service uses the real building, with its normal production and placement checks. */
  site?: BuildingTypeId;
  techs?: string[];
  prestige?: number;
}
type Plan = Partial<Record<BuildingTypeId, [string, string]>>;
const services: Partial<Record<NationId,Plan>> = {
  inca: {farm:['in_village','Ayllu Village'], temple:['in_sun','Temple of the Sun'], market:['in_store','Qullqa Storehouse'], university:['in_sun','Sun School']},
  haudenosaunee: {temple:['ha_grove','Sacred Grove'], university:['ha_elders','Elders’ Hall'], market:['ha_craft','Traders’ Camp']},
  mexica: {temple:['mx_pyramid','Great Pyramid'], market:['mx_tribute','Tribute Depot'], stable:['mx_eagle','Eagle Outriders']},
  khmer: {temple:['kh_temple','Temple Mountain'], university:['kh_school','School of Learning'], market:['kh_trade','Trading Courtyard'], forge:['kh_artisan','Artisan Courtyard'], stable:['kh_elephant','Elephant Yard'], barracks:['kh_guard','Royal Guard Quarters'], house:['kh_housing','Pilgrim Housing']},
  mongols: {forge:['mo_smith','Smith Wagon'],market:['mo_merchant','Merchant Caravan'],university:['mo_scholar','Scholar Wagon'],temple:['mo_ritual','Ceremonial Wagon'],library:['mo_armorer','Armorer Wagon']},
  kievan_rus: {market:['kr_fair','Gate Fair'],forge:['kr_guild','Guild Street']},
  byzantines: {market:['by_arcade','Commercial Arcade'],forge:['by_industry','Industrial Quarter']},
  chinese: {temple:['cn_hall','Ancestral Hall'],forge:['cn_arms','Imperial Foundry'],market:['cn_porcelain','Porcelain Workshop']},
  persians: {market:['pe_inn','Roadside Caravanserai']},
};
export function legacyService(nation: NationId, type: BuildingTypeId) { return services[nation]?.[type]?.[0]; }
export function serviceName(nation: NationId, type: BuildingTypeId) { return services[nation]?.[type]?.[1]; }
/** Great Tent orders. The same list excludes every workshop from ordinary construction. */
export const MONGOL_WAGONS = ['forge','market','university','temple','library'] as const;
const localOnly: Partial<Record<NationId, readonly BuildingTypeId[]>> = {
  mongols: MONGOL_WAGONS,
  haudenosaunee: ['forge','market','university'],
  inca: ['house','forge','university'],
  mexica: ['forge','market','stable'],
  khmer: ['forge','market','university','stable','barracks'],
  kievan_rus: ['forge','market'],
  byzantines: ['forge','market'],
  chinese: ['forge','temple'],
};
export const localService = (n: NationId, t: BuildingTypeId): boolean => !!localOnly[n]?.includes(t);
export const introductions: Partial<Record<NationId,string>> = {
  haudenosaunee:'Choose two wings per Longhouse. Protect tall trees around your Sacred Grove.',
  inca:'Ayllu farms house families. Open a Sun School at the Temple and exchange food at a Qullqa.',
  mexica:'Build your pyramid in stages. Open societies at a Warrior Lodge and collect tribute at a Town Hall.',
  mongols:'Select the Great Tent and choose Wagons to dispatch a workshop. Use Move wagon to relocate it.',
  khmer:'Place a Temple Mountain with open space around it. Select it to add up to eight courtyards.',
  byzantines:'Add shops to apartments. Open a commercial arcade there and commission industry at a plaza.',
  kievan_rus:'Start a fair at a gate or Cityfort. Choose a guild street at the Cityfort.',
  chinese:'Attach ancestral halls to homes and commission foundries at a Town Hall. Appoint officials to direct production.',
  persians:'Set roadside inns near traffic. Attract passing caravans and import equipment through Free Cities.',
};
