// Milestone 3 visuals (docs/GDD.md sections 3 and 5.8): the civil units of each nation. Citizens in
// work clothes with a tool, scouts as light riders (horses by mount/MountRenderer), supply and
// caravan drivers who sit on their carts (cart/CartRenderer), merchants, scholars and priests.

import { EG_CARAVAN, EG_CITIZEN, EG_MERCHANT, EG_PRIEST, EG_SCHOLAR, EG_SCOUT, EG_SUPPLY } from './civilEgypt';
import { EN_CARAVAN, EN_CITIZEN, EN_MERCHANT, EN_PRIEST, EN_SCHOLAR, EN_SCOUT, EN_SUPPLY } from './civilEngland';
import { JP_CARAVAN, JP_CITIZEN, JP_MERCHANT, JP_PRIEST, JP_SCHOLAR, JP_SCOUT, JP_SUPPLY } from './civilJapan';
import type { VisualDef } from './types';

export type CivilRole = 'citizen' | 'scout' | 'supply' | 'merchant' | 'caravan' | 'scholar' | 'priest';
export type M3Id = `${'jp' | 'eg' | 'en'}_${CivilRole}`;

export const MILESTONE3_VISUALS: Record<M3Id, VisualDef> = {
  jp_citizen: JP_CITIZEN,
  jp_scout: JP_SCOUT,
  jp_supply: JP_SUPPLY,
  jp_merchant: JP_MERCHANT,
  jp_caravan: JP_CARAVAN,
  jp_scholar: JP_SCHOLAR,
  jp_priest: JP_PRIEST,
  eg_citizen: EG_CITIZEN,
  eg_scout: EG_SCOUT,
  eg_supply: EG_SUPPLY,
  eg_merchant: EG_MERCHANT,
  eg_caravan: EG_CARAVAN,
  eg_scholar: EG_SCHOLAR,
  eg_priest: EG_PRIEST,
  en_citizen: EN_CITIZEN,
  en_scout: EN_SCOUT,
  en_supply: EN_SUPPLY,
  en_merchant: EN_MERCHANT,
  en_caravan: EN_CARAVAN,
  en_scholar: EN_SCHOLAR,
  en_priest: EN_PRIEST,
};
