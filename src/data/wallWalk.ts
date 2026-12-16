// The wall walk of each wall form (play-test round 6): where men posted on a wall stand (sim/combat/
// wallMen.ts) and where the render draws them. The forms and their geometry are the fort kit's
// (render/forts/look.ts picks the form, render/forts/kit/walls.ts builds it); tests/render/wallWalk.test.ts
// checks that these numbers match the built models, so change both together.

import { nationKit, type NationId } from './nations';

/** Wall forms, as render/forts/look.ts WallKind. */
export type WallForm =
  | 'palisade'
  | 'ringwork'
  | 'mudbrick'
  | 'ishigaki'
  | 'curtainEg'
  | 'curtainEn'
  | 'earthwork'
  | 'brick'
  | 'concrete'
  | 'berm'
  | 'hesco';

/** The wall form a nation builds in an art era (1 to 4, clamped), as render/forts/look.ts. */
export function wallFormOf(nation: NationId, era: number): WallForm {
  nation = nationKit(nation);
  const e = Math.max(1, Math.min(4, Math.round(era)));
  if (e === 1) return nation === 'japan' ? 'palisade' : nation === 'england' || nation === 'rome' ? 'ringwork' : 'mudbrick';
  if (e === 2) return nation === 'japan' ? 'ishigaki' : nation === 'egypt' ? 'curtainEg' : 'curtainEn';
  if (e === 3) return nation === 'england' ? 'brick' : nation === 'rome' ? 'curtainEn' : 'earthwork';
  return nation === 'japan' || nation === 'rome' ? 'concrete' : nation === 'egypt' ? 'berm' : 'hesco';
}

/** A wall walk: standing height above the wall's foot (m) and the stand line across it (m, +z is the outer side). */
export interface WallWalk {
  y: number;
  z: number;
}

/** Palisade fighting step: this far below the stake tops, this far behind the stakes (to its middle). */
export const PALISADE_STEP_DOWN = 1.4;
export const PALISADE_STEP_BACK = 0.35;
/** Ishigaki stone shelf: this far below the wall's top, this deep behind the plaster wall. */
export const ISHIGAKI_SHELF_DOWN = 1.9;
export const ISHIGAKI_SHELF_DEPTH = 0.8;
/** Men stand this far behind a parapet's inner face (m). */
const BEHIND = 0.4;

/** The walk of a wall of form `form`, `H` high and `T` thick (the kit's model space). */
export function wallWalkOf(form: WallForm, H: number, T: number, out: WallWalk = { y: 0, z: 0 }): WallWalk {
  switch (form) {
    case 'palisade': {
      const r = Math.min(0.17, T * 0.3);
      out.y = Math.max(Math.min(0.55, H * 0.18), H - PALISADE_STEP_DOWN);
      out.z = -r - PALISADE_STEP_BACK;
      break;
    }
    case 'ringwork': {
      const zt = T * 0.16;
      out.y = H * 0.5;
      out.z = -Math.min(zt, 0.15 + 0.25);
      break;
    }
    case 'mudbrick':
    case 'curtainEg': {
      const mud = form === 'mudbrick';
      const pw = Math.min(0.6, T * 0.2);
      const zt = T * (mud ? 0.36 : 0.44);
      const zi = -T * 0.38;
      out.y = H - (mud ? 0.55 : 0.75) - 0.6;
      out.z = Math.max((zi + 0.35 + zt - pw) / 2, zt - pw - BEHIND);
      break;
    }
    case 'ishigaki': {
      // On the stone shelf (ishi-uchi-dana) behind the plaster wall, heads over its top.
      const zt = T * 0.3;
      const z0 = zt - 0.55;
      out.y = Math.max(H * 0.55, H - ISHIGAKI_SHELF_DOWN);
      out.z = Math.max((z0 - zt) / 2, z0 - 0.45);
      break;
    }
    case 'curtainEn': {
      const zf = T / 2 - 0.3;
      const pw = Math.min(0.55, T * 0.2);
      const zi = -T / 2 + 0.3;
      out.y = H - 0.75 - 1.05;
      out.z = Math.max((zi + 0.3 + zf - pw) / 2, zf - pw - BEHIND);
      break;
    }
    case 'earthwork':
    case 'brick': {
      const zq = T * 0.02;
      out.y = H - 1.35;
      out.z = Math.max((-T * 0.38 + zq - 0.35) / 2, zq - 0.35 - BEHIND);
      break;
    }
    case 'concrete':
      out.y = H - 0.45;
      out.z = T * 0.12 - 0.18 - 0.35;
      break;
    case 'berm': {
      const kz = T / 6;
      out.y = H - 0.4;
      out.z = Math.max(-0.5 * kz + 0.2, 0.45 * kz - 0.18 - 0.35);
      break;
    }
    case 'hesco':
      out.y = H;
      out.z = -T * 0.14;
      break;
  }
  return out;
}
