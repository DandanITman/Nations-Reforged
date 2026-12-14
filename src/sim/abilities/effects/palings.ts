// Longbow Palings (England, longbowmen; data/abilities.ts PALINGS, tech longbow_palings): Plant Stakes
// with England's numbers. Each archer carried his own stake (Agincourt, 1415), so the 3 pieces are free
// and go in faster; they are pulled up at 30 m like Plant Stakes. A squad with Palings unlocked does not
// plant paid stakes (effects/plantStakes.ts greys that button). The men play the field work clips.
// Free fields as Plant Stakes: `works` are the stakes laid; `n` is 1 while planting.

import { PALINGS } from '../../../data/abilities';
import type { AbilityEffect } from '../effect';
import { stakesEffect } from './plantStakes';

export const palings: AbilityEffect = stakesEffect(PALINGS, true, null);
