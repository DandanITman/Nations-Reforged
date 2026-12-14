// Milestone 4 visuals (docs/GDD.md sections 3 and 5.5 to 5.7): the Ancient to Gunpowder units of each
// nation and the siege engine crews. Each id has its own model; the gear they share is in m4Gear.ts.
// Riders' horses are drawn by mount/MountRenderer, chariots by the mount code, engines by artillery.

import type { VisualId } from '../../../data/units';
import { AZAB_PIKE, COMPOSITE_ARCHER, EG_ENGINE_CREW, KHOPESH_WARRIOR, MAMLUK_FOOT, MEDJAY, MENFAT_SPEAR, NAFFATUN, NUBIAN_BOW, TOWER_SHIELD } from './m4Egypt';
import { BEDOUIN_LANCER, BEDOUIN_RAIDER, BURJI_MAMLUK, HEAVY_CHARIOT, WAR_CHARIOT } from './m4EgyptRiders';
import { BRITON_SLINGER, BRITON_SPEAR, BRITON_WARBAND, EN_ENGINE_CREW, FYRD_SPEAR, HUSCARL, PIKEMAN, SAXON_ARCHER, TUDOR_LONGBOW, YEOMAN_GUARD } from './m4England';
import { BORDER_REIVER, BRITON_CHARIOT, HOBELAR, IRONSIDES, SAXON_RIDER } from './m4EnglandRiders';
import { BRONZE_SWORD, HOKO_SPEAR, JP_ENGINE_CREW, NAGAE_PIKE, SAKIMORI_GUARD, SAMURAI, TACHI_WARRIOR, YUMI_ARCHER, YUMI_HUNTER } from './m4Japan';
import { AKAZONAE, BUSHI_HORSE_ARCHER, KIBA_RAIDER, KOFUN_RIDER } from './m4JapanRiders';
import type { VisualDef } from './types';

export type M4Id = Extract<
  VisualId,
  | `jp_${'hoko_spear' | 'sakimori_guard' | 'nagae_pike' | 'bronze_sword' | 'tachi_warrior' | 'samurai' | 'yumi_hunter' | 'yumi_archer' | 'kofun_rider' | 'bushi_horse_archer' | 'kiba_raider' | 'akazonae' | 'engine_crew'}`
  | `eg_${'menfat_spear' | 'tower_shield' | 'azab_pike' | 'khopesh' | 'medjay' | 'mamluk_foot' | 'nubian_bow' | 'composite_archer' | 'naffatun' | 'war_chariot' | 'heavy_chariot' | 'bedouin_raider' | 'bedouin_lancer' | 'burji_mamluk' | 'engine_crew'}`
  | `en_${'briton_spear' | 'fyrd_spear' | 'pikeman' | 'briton_warband' | 'huscarl' | 'yeoman_guard' | 'briton_slinger' | 'saxon_archer' | 'tudor_longbow' | 'briton_chariot' | 'saxon_rider' | 'hobelar' | 'border_reiver' | 'ironsides' | 'engine_crew'}`
>;

export const MILESTONE4_VISUALS: Record<M4Id, VisualDef> = {
  jp_hoko_spear: HOKO_SPEAR,
  jp_sakimori_guard: SAKIMORI_GUARD,
  jp_nagae_pike: NAGAE_PIKE,
  jp_bronze_sword: BRONZE_SWORD,
  jp_tachi_warrior: TACHI_WARRIOR,
  jp_samurai: SAMURAI,
  jp_yumi_hunter: YUMI_HUNTER,
  jp_yumi_archer: YUMI_ARCHER,
  jp_kofun_rider: KOFUN_RIDER,
  jp_bushi_horse_archer: BUSHI_HORSE_ARCHER,
  jp_kiba_raider: KIBA_RAIDER,
  jp_akazonae: AKAZONAE,
  jp_engine_crew: JP_ENGINE_CREW,
  eg_menfat_spear: MENFAT_SPEAR,
  eg_tower_shield: TOWER_SHIELD,
  eg_azab_pike: AZAB_PIKE,
  eg_khopesh: KHOPESH_WARRIOR,
  eg_medjay: MEDJAY,
  eg_mamluk_foot: MAMLUK_FOOT,
  eg_nubian_bow: NUBIAN_BOW,
  eg_composite_archer: COMPOSITE_ARCHER,
  eg_naffatun: NAFFATUN,
  eg_war_chariot: WAR_CHARIOT,
  eg_heavy_chariot: HEAVY_CHARIOT,
  eg_bedouin_raider: BEDOUIN_RAIDER,
  eg_bedouin_lancer: BEDOUIN_LANCER,
  eg_burji_mamluk: BURJI_MAMLUK,
  eg_engine_crew: EG_ENGINE_CREW,
  en_briton_spear: BRITON_SPEAR,
  en_fyrd_spear: FYRD_SPEAR,
  en_pikeman: PIKEMAN,
  en_briton_warband: BRITON_WARBAND,
  en_huscarl: HUSCARL,
  en_yeoman_guard: YEOMAN_GUARD,
  en_briton_slinger: BRITON_SLINGER,
  en_saxon_archer: SAXON_ARCHER,
  en_tudor_longbow: TUDOR_LONGBOW,
  en_briton_chariot: BRITON_CHARIOT,
  en_saxon_rider: SAXON_RIDER,
  en_hobelar: HOBELAR,
  en_border_reiver: BORDER_REIVER,
  en_ironsides: IRONSIDES,
  en_engine_crew: EN_ENGINE_CREW,
};
