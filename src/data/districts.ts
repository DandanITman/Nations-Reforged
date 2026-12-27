import type { BuildingTypeId } from './buildings';
import type { NationId } from './nations';
import type { Cost } from './resources';

type Names = Partial<Record<BuildingTypeId, string>>;
const names: Partial<Record<NationId, Names>> = {
  haudenosaunee: { house:'Longhouse', woodcutter:'Woodland Lodge', farm:'Three Sisters Garden', temple:'Medicine Lodge', forge:'Woodland Workshop', market:'Trading Paths' },
  inca: { farm:'Terrace Farm', market:'Qullqa Storehouse', supply_fort:'Tambo', forge:'Stoneworking Yard', town_hall:'Highland Settlement' },
  mexica: { temple:'Ceremonial Pyramid', market:'Tribute Warehouse', forge:'Eagle House', barracks:'Warrior Lodge' },
  mongols: { house:'Ger', town_hall:'Great Tent', farm:'Pasture', stable:'Horse Breeding Grounds', forge:'Mobile Workshop', temple:'Kurultai' },
  khmer: { temple:'Temple Mountain', farm:'Rice Estate', stable:'Elephant Sanctuary', forge:'Royal Workshop' },
  byzantines: { house:'Imperial Apartments', market:'Silk Exchange', temple:'Cathedral', forge:'Imperial Arsenal' },
  kievan_rus: { farm:'Frontier Farm', market:'Trading Post', woodcutter:'Fur Trapper’s Lodge', barracks:'Druzhina Hall', temple:'Orthodox Monastery', stable:'Frontier Stable' },
  chinese: { library:'Paper Mill', university:'Examination Hall', forge:'Imperial Foundry', market:'Porcelain Workshop' },
  persians: { market:'Caravanserai', temple:'Paradise Garden', forge:'Royal Armoury', barracks:'Immortal Barracks' },
};
export function districtName(nation: NationId, type: BuildingTypeId): string | undefined {
  return names[nation]?.[type];
}

export interface LocalProject {
  id: string;
  name: string;
  description: string;
  cost: Cost;
  prestige?: number;
  duration?: number;
  buildTime?: number;
}
const project = (id:string, name:string, description:string, cost:Cost = {}, prestige?:number, duration?:number):LocalProject =>
  ({ id, name, description, cost, prestige, duration });

export const PLANT_FOREST = project('regrow', 'Plant forest',
  'Plant a dense barrier in your territory. Trunks block movement on both sides. In 35 seconds, harvest timber from the edge or cut a path through.', {food:60});

export const PROJECTS: Partial<Record<NationId, Partial<Record<BuildingTypeId, LocalProject[]>>>> = {
  haudenosaunee: {
    farm: [{...project('sow','Plant another section','Grow another third of the field and make room for two more workers, up to six.',{timber:60}), buildTime:15}],
    woodcutter: [
      project('logging','Cut timber','Return the lodge to ordinary timber harvesting.'),
      project('maple','Tap maples','Gather food and keep cutting timber at 20% of the usual rate.'),
      project('basket','Weave baskets','Earn wealth and keep cutting timber at 20% of the usual rate.'),
      PLANT_FOREST,
    ],
    castra: [
      project('plenty','Season of Plenty','Council decision. Gardens produce 30% more food for 90 seconds.',{wealth:60},0,90),
      project('paths','Open the trading paths','Council decision. Each completed market earns 40 wealth per minute for 90 seconds.',{food:90},0,90),
      project('renew','Woodland trade','For 90 seconds each staffed lodge with eight mature trees within 25 m earns 30 wealth per minute.',{food:60},0,90),
    ],
    house: [{...project('extension','Extend longhouse','Add six population spaces without using another plot.',{timber:55}), buildTime:20}],
    temple: [{...project('herbs','Medicinal gardens','Heal nearby resting squads with at least four mature trees within 40 m.',{food:60,timber:40}), buildTime:20}],
  },
  inca: {
    market: [
      project('stock','Store harvest','Save one fifth of local food. Holds 300 plus 100 per expanded village.'),
      project('distribute','Redistribute','Take the entire reserve: part of it at once, the rest by llama to the Town Hall. Stops storing.'),
    ],
    town_hall: [project('mita','Organize public works','For 90 seconds local farms give 25% less food and construction runs 70% faster.',{},0,90)],
  },
  mexica: {
    temple: [
      project('festival','Hold a festival','Spend two prestige to earn 150 food and 60 knowledge.',{},2,60),
      project('eagles','Eagle standard','Military training takes 25% less time for 90 seconds.',{},2,90),
    ],
    market: [project('tribute','Collect tribute','Convert one prestige into 100 wealth.',{},1,45)],
    castra: [project('jaguar','Raise Jaguar Warriors','Spend three prestige to recruit a squad from the hall. Requires population space.',{},3,90)],
  },
  khmer: {
    town_hall: [{...project('kh_elephant','Work Elephant','Raise a new work elephant for this city, one per city. It hauls logs by itself. Right-click a farm and it carries grain.',{food:100,timber:50}), buildTime:30}],
    temple: [project('estate','Found a temple estate','Nearby rice estates within 55 m produce 25% more. Works on dry ground.',{timber:90,stone:40})],
    stable: [project('sanctuary','Raise elephants','Feed the herd. Elephant Guard trained here cost 25% less and train 25% sooner.',{food:130,timber:60})],
    farm: [project('rice','Second harvest','Invest in a second crop to gain 15% additional food output.',{timber:50})],
  },
  kievan_rus: { woodcutter: [project('fur','Set a trapline','Earn up to 24 wealth per minute from standing trees within 40 m. Logging reduces the yield.',{timber:45})] },
  persians: { temple:[project('garden','Plant royal gardens','Add eight population spaces to this city.',{timber:80,wealth:60})] },
  mongols: { stable:[project('stud','Breed remounts','Cavalry trained here take 20% less time.',{food:100,timber:60})] },
};

export function districtHelp(nation: NationId, type: BuildingTypeId): string {
  if (type === 'town_hall' && nation === 'haudenosaunee') return 'Plant forests inside your borders for Woodland Lodges and the Grand Council.';
  if (type === 'farm' && nation === 'haudenosaunee') return 'A circular corn, bean and squash field. Up to six workers per garden, three gardens per city.';
  if (type === 'farm' && nation === 'kievan_rus') return 'Builds twice as fast. Must stand outside the Cityfort.';
  if (type === 'farm' && nation === 'inca') return 'Fits steeper ground. Highland terraces grow 12% more food.';
  const actions = PROJECTS[nation]?.[type];
  return actions ? actions.map(p => p.name).join(' · ') : '';
}

/** A Trapper's Lodge with its trapline set: it lives on standing trees, so nobody goes to cut there by himself. */
export const trapline = (b: { type: BuildingTypeId; practice?: string }): boolean => b.type === 'woodcutter' && b.practice === 'fur';

export const GARDEN_WIDTH = 14 * Math.sqrt(3);
export const EXTENSION_POP = 6;
