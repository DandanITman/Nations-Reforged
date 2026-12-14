// Milestone 2 visuals (docs/GDD.md sections 3 and 5): Medieval heavy cavalry riders, Gunpowder
// infantry and gun crews. The horses are drawn by mount/MountRenderer and the guns by
// artillery/GunRenderer; these are the soldiers.

import { KNIGHT, MAMLUK_HORSE_ARCHER, MOUNTED_SAMURAI } from './m2Cavalry';
import { EG_GUN_CREW, EN_GUN_CREW, JP_GUN_CREW } from './m2Crews';
import { MUSKETEER, TEPPO_ASHIGARU, TUFEKCI } from './m2Gunners';
import type { VisualDef } from './types';

type M2Id =
  | 'jp_mounted_samurai'
  | 'eg_mamluk_horse_archer'
  | 'en_knight'
  | 'jp_teppo_ashigaru'
  | 'eg_tufekci'
  | 'en_musketeer'
  | 'jp_gun_crew'
  | 'eg_gun_crew'
  | 'en_gun_crew';

export const MILESTONE2_VISUALS: Record<M2Id, VisualDef> = {
  jp_mounted_samurai: MOUNTED_SAMURAI,
  eg_mamluk_horse_archer: MAMLUK_HORSE_ARCHER,
  en_knight: KNIGHT,
  jp_teppo_ashigaru: TEPPO_ASHIGARU,
  eg_tufekci: TUFEKCI,
  en_musketeer: MUSKETEER,
  jp_gun_crew: JP_GUN_CREW,
  eg_gun_crew: EG_GUN_CREW,
  en_gun_crew: EN_GUN_CREW,
};
