// Play-test round 4 visuals (docs/GDD.md section 3): a mounted hero per nation (grander than a
// general, with a cape or horo and no back standard) and an elite squad per nation (Iga Shinobi,
// Kushite Archers, Knights Templar). Each id has its own model.

import { EG_KUSHITE_ARCHER, EN_TEMPLAR, JP_SHINOBI } from './r4Elites';
import { EG_HERO, EN_HERO, JP_HERO } from './r4Heroes';
import type { VisualDef } from './types';

export type R4Id = 'jp_hero' | 'eg_hero' | 'en_hero' | 'jp_shinobi' | 'eg_kushite_archer' | 'en_templar';

export const ROUND4_VISUALS: Record<R4Id, VisualDef> = {
  jp_hero: JP_HERO,
  eg_hero: EG_HERO,
  en_hero: EN_HERO,
  jp_shinobi: JP_SHINOBI,
  eg_kushite_archer: EG_KUSHITE_ARCHER,
  en_templar: EN_TEMPLAR,
};
