// Rome (play-test round 8, docs/feedback8-notes.md "roman-sim contract"): every Roman VisualId. Early
// Republic and Imperial foot (romeFoot.ts), late Roman and Byzantine foot (romeLate.ts), the Equites,
// the general, Caesar, the Fabri and the crews (romeSupport.ts) and the civil units (civilRome.ts).
// Shared Roman gear is in romeGear.ts. Nation look: deep imperial red, gold and bone.

import { ROME_CIVIL, type RomeCivilId } from './civilRome';
import { ROME_FOOT, type RomeFootId } from './romeFoot';
import { ROME_LATE, type RomeLateId } from './romeLate';
import { ROME_SUPPORT, type RomeSupportId } from './romeSupport';
import type { VisualDef } from './types';

export type RomeId = RomeFootId | RomeLateId | RomeSupportId | RomeCivilId;

export const ROME_VISUALS: Record<RomeId, VisualDef> = {
  ...ROME_FOOT,
  ...ROME_LATE,
  ...ROME_SUPPORT,
  ...ROME_CIVIL,
};
