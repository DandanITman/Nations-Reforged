// Unit lines by nation and age (GDD sections 5.5 to 5.7). Each cell is a unit type id from data/units.ts,
// or null when the line has no unit in that age. A line upgrade (GDD 4) swaps every squad of the line to
// the newest unit the player's age allows. Ids not yet defined in UNIT_TYPES are skipped (milestone 8
// fills in every age).

import { GENERAL_LIMIT } from './armies';
import { BUILDINGS, type BuildingTypeId } from './buildings';
import { horizonId } from './horizonUnits';
import { EXPANSION_IDS, HORIZON, fromKits, type NationId } from './nations';
import { UNIT_TYPES, type UnitLine } from './units';

export function isSimpleRoster(nation: NationId): nation is 'inca' | 'haudenosaunee' {
  return nation === 'inca' || nation === 'haudenosaunee';
}

const FIELD_LINES: readonly UnitLine[] = ['spear', 'shock', 'archers', 'siege'];
const COUNCIL_LINES: readonly UnitLine[] = ['spear', 'shock', 'archers'];

/** Keep the panel, AI and command validator on the same set of recruitment sites. */
export function trainingLines(nation: NationId, type: BuildingTypeId): readonly UnitLine[] {
  if (!isSimpleRoster(nation)) return BUILDINGS[type].trainsLines;
  if (type === 'barracks') return FIELD_LINES;
  if (type === 'castra') return COUNCIL_LINES;
  return [];
}

/** Only the four active lines are exposed. Legacy unit IDs still resolve for saves. */
function simpleRows(n: 'inca' | 'haudenosaunee'): Partial<Record<UnitLine, AgeRow>> {
  const code = HORIZON[n].code;
  const row = (...ids: (string | null)[]) => Array.from({length: 8}, (_, i) => ids[i] ? code + '_' + ids[i] : null);
  return {
    spear: row('hastatus', 'triarius', 'skoutatos', 'menavlatos'),
    shock: n === 'inca' ? row('princeps', 'legionary', 'elite') : row('princeps', 'legionary', 'palatinus', 'varangian'),
    archers: row('veles', 'sagittarius', n === 'haudenosaunee' ? 'elite' : 'toxotes'),
    siege: row(null, 'scorpio', 'onager'),
  };
}

/** Index 0 is the Ancient age, 7 the Information age. */
export type AgeRow = readonly (string | null)[];

export const ROSTER: Record<NationId, Partial<Record<UnitLine, AgeRow>>> = fromKits<Partial<Record<UnitLine, AgeRow>>>({
  japan: {
    spear: ['jp_hoko_spear', 'jp_sakimori_guard', 'jp_yari_ashigaru', 'jp_nagae_pike', null, null, null, null],
    shock: ['jp_bronze_sword', 'jp_tachi_warrior', 'jp_sohei', 'jp_samurai', 'jp_hatamoto_guard', 'jp_shinsengumi', null, null],
    archers: ['jp_yumi_hunter', 'jp_yumi_archer', 'jp_bushi_archer', null, null, null, null, null],
    gunpowder: [null, null, null, 'jp_teppo_ashigaru', 'jp_teppo_musketeer', 'jp_meiji_rifle', 'jp_imperial_inf', 'jp_defense_inf'],
    lightCav: [null, 'jp_kofun_rider', 'jp_bushi_horse_archer', 'jp_kiba_raider', 'jp_bakufu_horse', 'jp_imperial_cav', 'jp_armored_car', 'jp_recon_vehicle'],
    heavyCav: [null, null, 'jp_mounted_samurai', 'jp_akazonae', 'jp_bannermen_cav', 'jp_imperial_dragoon', 'jp_chiha_tank', 'jp_hayate_tank'],
    siege: [null, 'jp_oyumi', 'jp_ishihajiki', 'jp_ozutsu', null, null, null, null],
    artillery: [null, null, null, 'jp_kunikuzushi', 'jp_edo_gun', 'jp_meiji_gun', 'jp_howitzer', 'jp_rocket'],
  },
  egypt: {
    spear: ['eg_menfat_spear', 'eg_tower_shield', 'eg_fatimid_spear', 'eg_azab_pike', null, null, null, null],
    shock: ['eg_khopesh', 'eg_medjay', 'eg_fatimid_guard', 'eg_mamluk_foot', 'eg_nizam_grenadier', null, null, null],
    // Round 10b (B5): the line stays on the composite bow; Naffatun are an extra unit (EXTRA_UNITS).
    archers: ['eg_nubian_bow', 'eg_composite_archer', 'eg_fatimid_archer', null, null, null, null, null],
    gunpowder: [null, null, null, 'eg_tufekci', 'eg_nizam_musket', 'eg_remington', 'eg_desert_inf', 'eg_mech_inf'],
    lightCav: [null, 'eg_war_chariot', 'eg_bedouin_raider', 'eg_bedouin_lancer', 'eg_camel_rider', 'eg_camel_corps', 'eg_armored_car', 'eg_strike_vehicle'],
    heavyCav: [null, 'eg_heavy_chariot', 'eg_mamluk_horse_archer', 'eg_burji_mamluk', 'eg_nizam_lancer', 'eg_khedival_dragoon', 'eg_desert_tank', 'eg_ramses_tank'],
    siege: [null, 'eg_ladder_crew', 'eg_manjaniq', 'eg_midfa', null, null, null, null],
    artillery: [null, null, null, 'eg_culverin', 'eg_nizam_gun', 'eg_khedival_battery', 'eg_howitzer', 'eg_rocket'],
  },
  england: {
    spear: ['en_briton_spear', 'en_fyrd_spear', 'en_billman', 'en_pikeman', null, null, null, null],
    shock: ['en_briton_warband', 'en_huscarl', 'en_man_at_arms', 'en_yeoman_guard', 'en_grenadier_guard', null, null, null],
    archers: ['en_briton_slinger', 'en_saxon_archer', 'en_longbowman', 'en_tudor_longbow', null, null, null, null],
    gunpowder: [null, null, null, 'en_musketeer', 'en_redcoat', 'en_line_rifle', 'en_tommy', 'en_mech_inf'],
    lightCav: ['en_briton_chariot', 'en_saxon_rider', 'en_hobelar', 'en_border_reiver', 'en_light_dragoon', 'en_hussar', 'en_armored_car', 'en_recon_vehicle'],
    heavyCav: [null, null, 'en_knight', 'en_ironsides', 'en_heavy_dragoon', 'en_lancer', 'en_landship', 'en_lionheart_tank'],
    siege: [null, 'en_ballista', 'en_trebuchet', 'en_bombard', null, null, null, null],
    artillery: [null, null, null, 'en_saker', 'en_nine_pounder', 'en_armstrong_gun', 'en_twenty_five_pounder', 'en_rocket'],
  },
  // Rome (play-test round 8): one cavalry type in the whole game. Equites hold the light cavalry line
  // from the Classical age on (no line upgrade); the heavy cavalry line is empty.
  rome: {
    spear: ['ro_hastatus', 'ro_triarius', 'ro_skoutatos', 'ro_menavlatos', null, null, null, null],
    shock: ['ro_princeps', 'ro_legionary', 'ro_palatinus', 'ro_varangian', null, null, null, null],
    archers: ['ro_veles', 'ro_sagittarius', 'ro_toxotes', null, null, null, null, null],
    gunpowder: [null, null, null, 'ro_handgunner', null, null, null, null],
    lightCav: [null, 'ro_eques', null, null, null, null, null, null],
    heavyCav: [null, null, null, null, null, null, null, null],
    siege: [null, 'ro_scorpio', 'ro_onager', 'ro_bombard', null, null, null, null],
    artillery: [null, null, null, 'ro_culverin', null, null, null, null],
  },
}, (rows, n) => isSimpleRoster(n) ? simpleRows(n) : Object.fromEntries(Object.entries(rows).map(([line, row]) =>
  [line, row.map(id => id ? horizonId(n, id) : null)])));

const defined = new Set(UNIT_TYPES.map((u) => u.id));

/**
 * The newest defined unit of `line` for `nation` at `age` (1 to 8), or null if the line has none yet.
 * Falls back to older ages when the current age's unit is not defined yet.
 */
export function unitForAge(nation: NationId, line: UnitLine, age: number): string | null {
  const row = ROSTER[nation][line];
  if (!row) return null;
  for (let a = Math.min(8, Math.max(1, age)); a >= 1; a--) {
    const id = row[a - 1];
    if (id && defined.has(id)) return id;
  }
  return null;
}

/**
 * Units trained beside the line units (TECH 23.1): not in a roster row and never line-upgraded.
 * Trainable at their primary `building` from `minAge` to `maxAge` (inclusive); `limit` is the most a player may have
 * alive or queued at once (0 = no limit); `limitByAge` (index = age) replaces it when set (generals).
 */
export interface ExtraUnit {
  id: string;
  building: BuildingTypeId;
  minAge: number;
  maxAge: number;
  limit: number;
  limitByAge?: readonly number[];
}

const coreExtras: readonly ExtraUnit[] = [
  { id: 'jp_ladder_crew', building: 'siege_camp', minAge: 2, maxAge: 8, limit: 0 },
  { id: 'en_ladder_crew', building: 'siege_camp', minAge: 2, maxAge: 8, limit: 0 },
  { id: 'ro_ladder_crew', building: 'siege_camp', minAge: 2, maxAge: 8, limit: 0 },
  { id: 'jp_ram', building: 'siege_works', minAge: 2, maxAge: 4, limit: 0 },
  { id: 'eg_ram', building: 'siege_works', minAge: 2, maxAge: 4, limit: 0 },
  { id: 'en_ram', building: 'siege_works', minAge: 2, maxAge: 4, limit: 0 },
  { id: 'ro_ram', building: 'siege_works', minAge: 2, maxAge: 4, limit: 0 },
  { id: 'en_warwolf', building: 'siege_works', minAge: 3, maxAge: 4, limit: 1 },
  // Milestone 5: generals (GENERAL_LIMIT by age) and engineers. Play-test round 11: generals from the Classical age.
  { id: 'jp_taisho', building: 'barracks', minAge: 2, maxAge: 8, limit: 0, limitByAge: GENERAL_LIMIT },
  { id: 'eg_commander', building: 'barracks', minAge: 2, maxAge: 8, limit: 0, limitByAge: GENERAL_LIMIT },
  { id: 'en_general', building: 'barracks', minAge: 2, maxAge: 8, limit: 0, limitByAge: GENERAL_LIMIT },
  { id: 'ro_legate', building: 'barracks', minAge: 2, maxAge: 8, limit: 0, limitByAge: GENERAL_LIMIT },
  { id: 'jp_kanahori', building: 'siege_works', minAge: 3, maxAge: 8, limit: 0 },
  { id: 'eg_engineer', building: 'siege_works', minAge: 3, maxAge: 8, limit: 0 },
  { id: 'en_sapper', building: 'siege_works', minAge: 3, maxAge: 8, limit: 0 },
  { id: 'ro_fabri', building: 'siege_works', minAge: 3, maxAge: 8, limit: 0 },
  // Play-test round 4 (data/heroes.ts): one hero at a time per player, from the Medieval age, at the
  // Stable (a fallen hero waits HERO.respawn before he can be trained again), and an elite squad per nation.
  { id: 'jp_yoshitsune', building: 'stable', minAge: 3, maxAge: 8, limit: 1 },
  { id: 'eg_saladin', building: 'stable', minAge: 3, maxAge: 8, limit: 1 },
  { id: 'en_lionheart', building: 'stable', minAge: 3, maxAge: 8, limit: 1 },
  { id: 'ro_caesar', building: 'stable', minAge: 3, maxAge: 8, limit: 1 },
  { id: 'jp_iga_shinobi', building: 'barracks', minAge: 3, maxAge: 5, limit: 0 },
  { id: 'eg_kushite_archer', building: 'barracks', minAge: 2, maxAge: 4, limit: 0 },
  { id: 'en_templar', building: 'stable', minAge: 3, maxAge: 4, limit: 0 },
  { id: 'ro_praetorian', building: 'barracks', minAge: 2, maxAge: 4, limit: 0 },
  // Round 10b (B5): Egypt's fire pot throwers beside the archer line, which keeps its bows.
  { id: 'eg_naffatun', building: 'barracks', minAge: 4, maxAge: 5, limit: 0 },
];

export const EXTRA_UNITS: readonly ExtraUnit[] = [
  ...coreExtras,
  { id: 'kr_cossack', building: 'stable', minAge: 4, maxAge: 8, limit: 0 },
  ...EXPANSION_IDS.flatMap(n => {
    const id = HORIZON[n].code + '_elite';
    const elite = UNIT_TYPES.find(u => u.id === id)!;
    const extras = coreExtras.filter(e => defined.has(horizonId(n, e.id)) &&
      UNIT_TYPES.find(u => u.id === e.id)?.nation === HORIZON[n].kit);
    if (isSimpleRoster(n)) {
      return extras.filter(e => e.id === 'ro_legate' || e.id === 'ro_caesar')
        .map(e => ({ ...e, id: horizonId(n, e.id), building: 'town_hall' as const }));
    }
    return [...extras.map(e => ({ ...e, id: horizonId(n, e.id) })),
      { id, building: elite.mount === 'horse' ? 'stable' as const : 'barracks' as const, minAge: 3, maxAge: 5, limit: 0 }];
  }),
];

/**
 * Round 10b (B5): line units that stay trainable after their line upgrades past them, up to `maxAge`.
 * The upgrade leaves their squads as they are (economy/lines.ts), so a player who upgrades keeps his
 * horse archers. They train at the building that trains their line.
 */
const keptCore: readonly { id: string; maxAge: number }[] = [
  // A siege line upgrade must never turn the ladder holding an opening into a stone thrower.
  { id: 'eg_ladder_crew', maxAge: 8 },
  { id: 'eg_mamluk_horse_archer', maxAge: 5 },
  { id: 'jp_bushi_horse_archer', maxAge: 5 },
];

export const KEPT_UNITS = [...keptCore, ...EXPANSION_IDS.flatMap(n =>
  keptCore.filter(k => defined.has(horizonId(n, k.id))).map(k => ({ ...k, id: horizonId(n, k.id) })))];

/** The field workshop trains a ladder crew, a ram and the player's researched siege engine.
 * Egypt starts its siege line with the ladder itself. Keep one button for it in every age. */
const CAMP_KIT = fromKits<readonly string[]>({
  japan: ['jp_ladder_crew', 'jp_ram'],
  egypt: ['eg_ladder_crew', 'eg_ram'],
  england: ['en_ladder_crew', 'en_ram'],
  rome: ['ro_ladder_crew', 'ro_ram'],
}, (kit, n) => kit.map(id => horizonId(n, id)));

export function campRoster(nation: NationId, siege: string | undefined): readonly string[] {
  if (isSimpleRoster(nation)) return [];
  const kit = CAMP_KIT[nation];
  if (!siege || kit.includes(siege) || !ROSTER[nation].siege?.includes(siege)) return kit;
  return [...kit, siege];
}

/** The KEPT_UNITS entry of a type id, or undefined. */
export const keptOf = (id: string): { id: string; maxAge: number } | undefined => KEPT_UNITS.find((k) => k.id === id);

/**
 * True when kept unit `id` of `nation` can be trained at `age`: its line's current unit `cur` comes after
 * it in the roster row and `age` is at most its maxAge.
 */
export function keptTrainable(nation: NationId, id: string, cur: string | undefined, age: number): boolean {
  const k = keptOf(id);
  const t = UNIT_TYPES.find((u) => u.id === id);
  if (k === undefined || t === undefined || cur === undefined || age > k.maxAge) return false;
  const row = ROSTER[nation][t.line];
  return row !== undefined && row.includes(id) && row.indexOf(cur) > row.indexOf(id);
}

/** The Royal Elephant Stables also train the Elephant Yard's herd, but not its hero. */
export function trainsExtra(building: BuildingTypeId, extra: ExtraUnit): boolean {
  return building === extra.building || (building === 'royal_stables' && extra.id === 'kh_elite');
}

/** Extra units a nation may train at a building type at an age. */
export function extrasFor(nation: NationId, building: BuildingTypeId, age: number): ExtraUnit[] {
  const out: ExtraUnit[] = [];
  for (const e of EXTRA_UNITS) {
    if (!trainsExtra(building, e) || age < e.minAge || age > e.maxAge) continue;
    if (UNIT_TYPES.find((u) => u.id === e.id)?.nation === nation) out.push(e);
  }
  return out;
}
