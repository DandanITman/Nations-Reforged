// Visual archetype contract: a part list per VisualId (docs/TECH.md section 11).

import type * as THREE from 'three';
import type { WeaponKind } from '../../../data/units';
import type { Bone } from '../rig';
import type { V3 } from './shapes';

/** Colour slot of a part. `player` takes the owner's colour per instance; `skin` varies per soldier. */
export type Slot = 'skin' | 'hair' | 'cloth1' | 'cloth2' | 'metal' | 'wood' | 'leather' | 'accent' | 'player';

/** Fixed colours for every slot except `player` (0xRRGGBB, sRGB). */
export type Palette = Record<Exclude<Slot, 'player'>, number>;

/**
 * Swappable held items: a part in a group other than None shows only on soldiers whose instance
 * selects that group (citizens carry the tool of their job; a thrower's fire pot and a slinger's
 * stone show only while in hand, anim/combatSet ITEM_POT and ITEM_STONE). Groups 1 to 15.
 */
export const ToolGroup = { None: 0, Hoe: 1, Axe: 2, Pick: 3, Hammer: 4, Pot: 5, Stone: 6 } as const;
export type ToolGroup = (typeof ToolGroup)[keyof typeof ToolGroup];

export interface PartOptions {
  /** Colour override (sRGB hex). For `player` parts it is a shade multiplier (white = pure player colour). */
  color?: number;
  /** 0 matte cloth to 1 polished metal. Defaults: metal 0.85, everything else 0. */
  shine?: number;
  /** The geometry is authored in the carry pose (held items) instead of the rest pose. */
  carry?: boolean;
  /** Also emit back faces (open sheets such as neck guards and flags). */
  double?: boolean;
  /** Swappable item group (see ToolGroup); None (default) always shows. */
  group?: number;
}

export interface PartDef extends PartOptions {
  bone: Bone;
  slot: Slot;
  /** Geometry in model space. */
  geo: THREE.BufferGeometry;
}

/** Collects parts while a visual is authored. */
export class Parts {
  readonly list: PartDef[] = [];
  /** Fist centres in the carry pose (model space), where held items go. */
  readonly gripL: V3;
  readonly gripR: V3;

  constructor(gripL: V3, gripR: V3) {
    this.gripL = gripL;
    this.gripR = gripR;
  }

  add(bone: Bone, slot: Slot, geo: THREE.BufferGeometry | THREE.BufferGeometry[], opts: PartOptions = {}): void {
    const geos = Array.isArray(geo) ? geo : [geo];
    for (const g of geos) this.list.push({ bone, slot, geo: g, ...opts });
  }

  /** Held item on a forearm, authored in the carry pose. */
  hold(bone: Bone, slot: Slot, geo: THREE.BufferGeometry | THREE.BufferGeometry[], opts: PartOptions = {}): void {
    this.add(bone, slot, geo, { ...opts, carry: true });
  }
}

export interface VisualDef {
  /** Carry pose the held items are authored for. Matches the unit type in data/units.ts. */
  weapon: WeaponKind;
  shield: boolean;
  palette: Palette;
  build(p: Parts): void;
}
