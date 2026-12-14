// VisualId to part list (docs/TECH.md section 11). Every VisualId in data/units.ts must appear here.
// The guard animals (play-test round 5) have stand-ins only: render/units/beast draws them.

import type { VisualId } from '../../../data/units';
import { FATIMID_ARCHER, FATIMID_GUARD, FATIMID_SPEAR } from './egypt';
import { BILLMAN, LONGBOWMAN, MAN_AT_ARMS } from './england';
import { BUSHI_ARCHER, SOHEI, YARI_ASHIGARU } from './japan';
import { MILESTONE2_VISUALS } from './m2';
import { MILESTONE3_VISUALS } from './m3';
import { MILESTONE4_VISUALS } from './m4';
import { MILESTONE5_VISUALS } from './m5';
import { ROUND4_VISUALS } from './r4';
import { ROUND5_VISUALS } from './r5';
import { ROME_VISUALS } from './rome';
import type { VisualDef } from './types';

export const VISUALS: Record<VisualId, VisualDef> = {
  jp_yari_ashigaru: YARI_ASHIGARU,
  jp_sohei: SOHEI,
  jp_bushi_archer: BUSHI_ARCHER,
  eg_fatimid_spear: FATIMID_SPEAR,
  eg_fatimid_guard: FATIMID_GUARD,
  eg_fatimid_archer: FATIMID_ARCHER,
  en_billman: BILLMAN,
  en_man_at_arms: MAN_AT_ARMS,
  en_longbowman: LONGBOWMAN,
  ...MILESTONE2_VISUALS,
  ...MILESTONE3_VISUALS,
  ...MILESTONE4_VISUALS,
  ...MILESTONE5_VISUALS,
  ...ROUND4_VISUALS,
  ...ROUND5_VISUALS,
  ...ROME_VISUALS,
};
