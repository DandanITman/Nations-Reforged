// Rome's support and mounted visuals (play-test round 8): the Equites, the Legatus, Julius Caesar
// (romeRiders.ts), the Fabri, the engine crews and the Byzantine gun crews (romeCrews.ts).

import { RO_ENGINE_CREW, RO_ENGINEER, RO_GUN_CREW } from './romeCrews';
import { RO_EQUES, RO_GENERAL, RO_HERO } from './romeRiders';
import type { VisualDef } from './types';

export type RomeSupportId = 'ro_eques' | 'ro_general' | 'ro_hero' | 'ro_engineer' | 'ro_engine_crew' | 'ro_gun_crew';

export const ROME_SUPPORT: Record<RomeSupportId, VisualDef> = {
  ro_eques: RO_EQUES,
  ro_general: RO_GENERAL,
  ro_hero: RO_HERO,
  ro_engineer: RO_ENGINEER,
  ro_engine_crew: RO_ENGINE_CREW,
  ro_gun_crew: RO_GUN_CREW,
};
