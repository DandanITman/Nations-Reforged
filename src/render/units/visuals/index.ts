// VisualId to part list (docs/TECH.md section 11). Every VisualId in data/units.ts must appear here.
// The guard animals (play-test round 5) have stand-ins only: render/units/beast draws them.

import { UNIT_TYPES, type VisualId } from '../../../data/units';
import { isExpansion } from '../../../data/nations';
import { horizonUniform } from './horizon';
import { americasRegular, americasVisual } from './horizonAmericas';
import { westVisual } from './horizonWest';
import { asiaVisual } from './horizonAsia';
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
import { THIEF_VISUALS } from './thieves';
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
  ...THIEF_VISUALS,
};

// The renderer and the animation worker import this same table. A definition is
// cheap, while geometry is built lazily only when a type actually enters play.
for (const type of UNIT_TYPES) {
  if (!type.kitVisual || !isExpansion(type.nation) || VISUALS[type.visual]) continue;
  const base = VISUALS[type.kitVisual];
  VISUALS[type.visual] = americasVisual(type, base) ?? asiaVisual(type, base) ?? westVisual(type, base)
    ?? americasRegular(type, base) ?? horizonUniform(type, type.nation, base);
}
