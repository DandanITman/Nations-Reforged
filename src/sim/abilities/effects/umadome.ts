// Umadome Fences (Japan, Teppo Ashigaru; data/japan.ts UMADOME, tech umadome): Plant Stakes with bamboo
// fences (FIELDWORKS.umadome: anti-cavalry, light cover, not blocking) in front of the gunners, paid in
// timber as Dig In pays. At most UMADOME.max stand per squad; they are pulled up at UMADOME.leash meters
// like stakes (Nagashino, 1575). The men play the field work clips; render draws the bamboo frames
// (render/fieldworks/pieces.ts 'bamboo'). Free fields as Plant Stakes: `works` are the fences laid; `n`
// is 1 while planting.

import { UMADOME } from '../../../data/japan';
import type { AbilityEffect } from '../effect';
import { stakesEffect } from './plantStakes';

const DEG = Math.PI / 180;

export const umadome: AbilityEffect = stakesEffect({ ...UMADOME, autoArc: 60 * DEG, kind: 'umadome' }, false, null);
