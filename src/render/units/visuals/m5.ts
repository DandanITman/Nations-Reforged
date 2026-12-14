// Milestone 5 visuals (docs/GDD.md sections 3 and 10, TECH 24.7): a general per nation (a mounted
// commander with a tall standard in the player colour; the horse is drawn by the mount code) and an
// engineer per nation (the 'tool' family with swappable work tools, like citizens). Each id has its
// own model; the gear they share is in m5Gear.ts.

import { EG_ENGINEER, EN_ENGINEER, JP_ENGINEER } from './m5Engineers';
import { EG_GENERAL, EN_GENERAL, JP_GENERAL } from './m5Generals';
import type { VisualDef } from './types';

export type M5Id = `${'jp' | 'eg' | 'en'}_${'general' | 'engineer'}`;

export const MILESTONE5_VISUALS: Record<M5Id, VisualDef> = {
  jp_general: JP_GENERAL,
  eg_general: EG_GENERAL,
  en_general: EN_GENERAL,
  jp_engineer: JP_ENGINEER,
  eg_engineer: EG_ENGINEER,
  en_engineer: EN_ENGINEER,
};
