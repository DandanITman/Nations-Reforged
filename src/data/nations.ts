// Nation identity data (GDD section 5). Colours are hex numbers (0xRRGGBB).

export type CoreNation = 'japan' | 'egypt' | 'england' | 'rome';

/** A kit supplies the shared art, audio and base roster. Gameplay keys stay distinct. */
export const HORIZON = {
  inca: {
    name: "Inca", kit: 'rome', code: 'in', primary: 0x8751b4, secondary: 0xf5c744,
    cities: [
      "Cusco", "Ollantaytambo", "Pisac", "Vilcashuamán", "Huánuco",
      "Tomebamba", "Vilcabamba", "Chinchero", "Tipón", "Quito",
      "Pachacamac", "Cajamarca", "Hatun Jauja", "Ingapirca", "Choquequirao",
      "Tambo Colorado", "Pumpu", "Huarautambo", "Raqchi", "Vilcashuasi",
    ],
    hero: "Pachacuti", elite: "Sun Guard", cry: "Mountain Call",
    perk: "Highland terraces", help: "Own the hills. Your foot climb without slowing, hit harder from above and roll stones down on men below. Terraces produce 12% more food. Spears cost 10% less. Four army lines upgrade automatically.", focus: 'spear',
    wonders: ["Intihuatana","Qorikancha","Highland Road","Machu Picchu"], troops: ["Slinger","Highland Guard","Ayllu Spearmen"],
  },
  mexica: {
    name: "Mexica", kit: 'rome', code: 'mx', primary: 0x138879, secondary: 0xebbe46,
    cities: [
      "Tenochtitlan", "Tlatelolco", "Texcoco", "Tlacopan", "Iztapalapa",
      "Chalco", "Xochimilco", "Azcapotzalco", "Chapultepec", "Itztapalocan",
      "Coyoacan", "Cuauhtitlan", "Tepotzotlan", "Malinalco", "Oaxtepec",
      "Cuauhnahuac", "Tepetlaoztoc", "Tula", "Tetzcotzinco", "Tlaltizapan",
    ],
    hero: "Itzcoatl", elite: "Jaguar Warriors", cry: "Eagle Standard",
    perk: "Warrior societies", help: "Blow the Death Whistle, then charge: shaken men fight badly. Promotions earn prestige and 10 wealth; spend prestige on festivals or Jaguar Warriors. Shock troops train 15% faster. From the Gunpowder Age, use Final Levy once at a Town Hall to turn pairs of farmers into Eagle Warrior squads.", focus: 'shock',
    wonders: ["Floating Gardens","House of Eagles","Sacred Precinct","Templo Mayor"], troops: ["Eagle Hunters","Eagle Warriors","Calpulli Guard"],
  },
  mongols: {
    name: "Mongols", kit: 'japan', code: 'mo', primary: 0x226caa, secondary: 0xffdc80,
    cities: [
      "Karakorum", "Khan Khentii", "Avarga", "Sarai", "Shangdu",
      "Kherlen", "Dadu", "Kashgar", "Bukhara", "Samarkand",
      "Tabriz", "Urgench", "Balkh", "Karakul", "Khovd",
      "Altai Camp", "Orkhon", "Tula Camp", "Khentii", "Onon",
    ],
    hero: "Börte", elite: "Keshig", cry: "Blue Sky",
    perk: "Steppe camps", help: "Run away to win. Whoever chases your Feigned Retreat is out of order when the riders turn. Move the Great Tent to fresh pastures. Gers refund all timber. Light cavalry ride 10% faster.", focus: 'lightCav',
    wonders: ["Orkhon Camp","Great Relay","Silk Road Fair","Silver Tree Palace"], troops: ["Steppe Bowmen","Camp Guard","Clan Spearmen"],
  },
  haudenosaunee: {
    name: "Haudenosaunee", kit: 'rome', code: 'ha', primary: 0x7252b2, secondary: 0xece5ff,
    cities: [
      "Onondaga", "Ganondagan", "Ossernenon", "Kanadaseaga", "Tionondoge",
      "Oneida", "Kanienke", "Oswego", "Canajoharie", "Tuscarora",
      "Kahnawake", "Akwesasne", "Cattaraugus", "Kanatsiohareke", "Kanesatake",
      "Gandaouage", "Kendaia", "Cayuga", "Canandaigua", "Kanadario",
    ],
    hero: "Jigonhsasee", elite: "Forest Wardens", cry: "Council Fire",
    perk: "Woodland villages", help: "Fight from the trees. Foot that stand still among them are hidden, and their first blow hits much harder. Expand Three Sisters gardens. Plant forests for lodges and a Grand Council that recruits Forest Wardens. Four army lines upgrade automatically. Logging is 15% faster. Archers train 10% faster.", focus: 'archers',
    wonders: ["Longhouse Circle","Council Grove","Great Trading Ground","Tree of Peace"], troops: ["Woodland Hunters","Trail Guard","Village Watch"],
  },
  khmer: {
    name: "Khmer", kit: 'egypt', code: 'kh', primary: 0xa74432, secondary: 0xebc867,
    cities: [
      "Angkor", "Hariharalaya", "Yasodharapura", "Koh Ker", "Banteay Chhmar",
      "Preah Khan", "Banteay Srei", "Roluos", "Phnom Kulen", "Beng Mealea",
      "Sambor", "Srah Srang", "Oudong", "Lovek", "Phnom Penh",
      "Battambang", "Kampong Thom", "Kampong Cham", "Pursat", "Kampot",
    ],
    hero: "Jayavarman", elite: "Elephant Guard", cry: "King’s Healers",
    perk: "Temple estates", help: "Stampede straight through the enemy line, and watch his horses shy. Temple estates boost rice production on any map. Regular heavy cavalry costs 10% less. From Medieval, train Elephant Guard at the Elephant Yard or Royal Elephant Stables. Upgrade the Yard to save 25% on cost and training time there.", focus: 'heavyCav',
    wonders: ["East Baray","Bayon","West Baray","Angkor Wat"], troops: ["Lake Archers","Temple Guard","Baray Guard"],
  },
  byzantines: {
    name: "Byzantines", kit: 'england', code: 'by', primary: 0x713683, secondary: 0xeabb64,
    cities: [
      "Constantinople", "Thessalonica", "Nicaea", "Trebizond", "Smyrna",
      "Antioch", "Adrianople", "Nicomedia", "Chalcedon", "Corinth",
      "Ephesus", "Athens", "Caesarea", "Thessaly", "Ancyra",
      "Iconium", "Cherson", "Patras", "Rhodes", "Mystras",
    ],
    hero: "Theodora", elite: "Cataphracts", cry: "Purple Banner",
    perk: "Imperial districts", help: "Your spears carry Greek Fire: a short jet that burns men, engines and gates. Link plazas to expand one metropolis and add floors. Buildings have 15% more integrity. Heavy cavalry trains 10% faster.", focus: 'heavyCav',
    wonders: ["Hippodrome","Basilica Cistern","Golden Horn","Hagia Sophia"], troops: ["Imperial Archers","Varangian Guard","Skoutatoi"],
  },
  kievan_rus: {
    name: "Kievan Rus", kit: 'england', code: 'kr', primary: 0x287184, secondary: 0xffcc48,
    cities: [
      "Kyiv", "Novgorod", "Chernihiv", "Pereiaslav", "Polotsk",
      "Smolensk", "Pskov", "Rostov", "Suzdal", "Vladimir",
      "Turov", "Ryazan", "Murom", "Halych", "Ladoga",
      "Lutsk", "Poltava", "Minsk", "Vitebsk", "Volodymyr",
    ],
    hero: "Olga of Kyiv", elite: "Druzhina", cry: "Burning Birds",
    perk: "Cityforts", help: "Bring your own wall. Archers and gunners walk behind big wooden shields that stop more than half the shots from the front. Cityforts build and expand themselves. Upgrade Frontier Stables to recruit Cossacks. Caravans travel 15% faster. Light cavalry costs 10% less.", focus: 'lightCav',
    wonders: ["River Wharf","Golden Gate","Merchant Quarter","Saint Sophia"], troops: ["Forest Archers","City Retainers","Town Militia"],
  },
  chinese: {
    name: "Chinese", kit: 'japan', code: 'cn', primary: 0xc33830, secondary: 0xffdb60,
    cities: [
      "Chang’an", "Luoyang", "Kaifeng", "Hangzhou", "Nanjing",
      "Beijing", "Chengdu", "Guangzhou", "Dunhuang", "Suzhou",
      "Yangzhou", "Datong", "Quanzhou", "Guilin", "Xianyang",
      "Jinan", "Fuzhou", "Wuchang", "Taiyuan", "Lanzhou",
    ],
    hero: "Wu Zetian", elite: "Repeating Crossbowmen", cry: "Imperial Decree",
    perk: "Imperial examinations", help: "Darken the sky with a Rocket Swarm, then send in the crowd. Cities hold 50% more people at base and houses add 16. Troops cost 20% less and train 10% sooner (15% for siege), with 12% less health. Scholars cost 20% less. Appoint prefects, build the Great Wall and unlock tier IV at the Library.", focus: 'siege',
    wonders: ["Great Wall","Imperial Academy","Silk Markets","Forbidden City"], troops: ["Palace Archers","Imperial Guard","Provincial Spearmen"],
  },
  persians: {
    name: "Persians", kit: 'egypt', code: 'pe', primary: 0x246996, secondary: 0xeaca69,
    cities: [
      "Persepolis", "Susa", "Pasargadae", "Ecbatana", "Isfahan",
      "Shiraz", "Rayy", "Merv", "Herat", "Nishapur",
      "Yazd", "Kerman", "Tus", "Ctesiphon", "Gorgan",
      "Qazvin", "Istakhr", "Shushtar", "Arbela", "Bam",
    ],
    hero: "Cyrus", elite: "Immortals", cry: "Royal Pardon",
    perk: "Royal Road", help: "Your shock foot fill their ranks back up after a fight; the Immortals do it fastest. Trade with Free Cities for more income than conquest. Caravans cost 20% less. Heavy cavalry ride 8% faster.", focus: 'heavyCav',
    wonders: ["Royal Road","Paradise Garden","Great Bazaar","Apadana"], troops: ["Royal Archers","Palace Guard","Shield Bearers"],
  },
} as const;

export type ExpansionId = keyof typeof HORIZON;
export type NationId = CoreNation | ExpansionId;
export const EXPANSION_IDS = Object.keys(HORIZON) as ExpansionId[];
export const isExpansion = (id: NationId): id is ExpansionId => Object.hasOwn(HORIZON, id);
export const nationKit = (id: NationId): CoreNation => isExpansion(id) ? HORIZON[id].kit : id;

/** Fill inherited tables without mutating the four source kits. */
export function fromKits<T>(core: Record<CoreNation, T>, derive?: (base: T, id: ExpansionId) => T): Record<NationId, T> {
  const out = { ...core } as Record<NationId, T>;
  for (const id of EXPANSION_IDS) {
    const base = core[HORIZON[id].kit];
    out[id] = derive ? derive(base, id) : base;
  }
  return out;
}

export interface NationDef {
  id: NationId;
  name: string;
  /** Main nation colour (GDD section 3, unit look). */
  primary: number;
  /** Second nation colour. */
  secondary: number;
  /** Trim and detail colour. */
  accent: number;
}

export const NATIONS = fromKits<NationDef>({
  japan: { id: 'japan', name: 'Japan', primary: 0xb3261e, secondary: 0x1d1d1f, accent: 0xe8d9b0 },
  egypt: { id: 'egypt', name: 'Egypt', primary: 0xd4a017, secondary: 0x1f4e9c, accent: 0xf2ead3 },
  england: { id: 'england', name: 'England', primary: 0xc8102e, secondary: 0x1b2a49, accent: 0xe9e4d4 },
  // Play-test round 8: deep imperial red with gold and bone trim, darker and browner than England's red.
  rome: { id: 'rome', name: 'Rome', primary: 0x7d1a1a, secondary: 0xc9a227, accent: 0xe8dcc0 },
}, (kit, id) => {
  const { name, primary, secondary } = HORIZON[id];
  return { id, name, primary, secondary, accent: kit.accent };
});
