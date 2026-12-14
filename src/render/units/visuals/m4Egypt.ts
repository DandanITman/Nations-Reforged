// Egypt, Ancient to Gunpowder foot (docs/GDD.md sections 3 and 5.6): Menfat Spearmen with cowhide
// shields, Tower-Shield Spearmen, Khopesh Warriors in a striped headcloth, Medjay with the leopard skin
// and battle axe, Nubian Bowmen, New Kingdom Composite Archers in linen corslets, and of the Mamluk age
// the Azab Pikemen, the Mamluk Foot Guard and the Naffatun with their fire pots; plus the engine crew.
// Nation look: gold and lapis blue over white linen.

import { NATIONS } from '../../../data/nations';
import { Bone } from '../rig';
import { addBody, band, hull, PELVIS, TORSO, type Hull } from './body';
import { broadCollar, leopardSkin } from './civilGear';
import { bow, roundShield } from './gear';
import { armband, waistSash } from './m2Gear';
import {
  ANGULAR_BOW,
  archTop,
  battleAxe,
  BRONZE,
  curvedSword,
  ellipse,
  firePot,
  heldFirePot,
  heldShield,
  heldSpear,
  khopesh,
  patch,
  quiver,
  selfBowProfile,
  STEEL,
  stud,
} from './m4Gear';
import { along, ball, box, cone, cyl, dome, ring, rod, sheet, strip, unit } from './shapes';
import type { Parts, PartOptions, Slot, VisualDef } from './types';

const EG = NATIONS.egypt;
const SKIN = 0xb3825a;
const NUBIAN = 0x6a4430;
const HAIR = 0x1d1712;
const LINEN = 0xf4f1e8;
const COPPER = 0xb8743e;
const MAIL = 0x8c939b;

/** Short black wig: a bob to the jaw, open at the face. */
export function wig(p: Parts): void {
  p.add(Bone.Head, 'hair', ball(0.128, [0, 1.64, -0.018], [1.05, 0.95, 1.06], 8, 5));
  p.add(Bone.Head, 'hair', sheet(0.13, 0.138, 0.16, 8, 70, 220, [0, 1.56, -0.012], undefined, [1, 1, 1.04]), { double: true });
}

/** Striped headcloth (khat or nemes): a cap over the brow, lappets before the shoulders, a tail behind. */
export function headcloth(p: Parts, base: readonly [Slot, PartOptions], stripe: readonly [Slot, PartOptions], lappets = true): void {
  const [s, o] = base;
  p.add(Bone.Head, s, ball(0.136, [0, 1.645, -0.015], [1.06, 0.98, 1.08], 8, 6), o);
  p.add(Bone.Head, s, box(0.27, 0.17, 0.13, [0, 1.56, -0.07]), o);
  p.add(Bone.Head, s, box(0.2, 0.2, 0.05, [0, 1.46, -0.13], [10, 0, 0]), o);
  for (const y of [1.6, 1.53]) p.add(Bone.Head, stripe[0], box(0.276, 0.018, 0.136, [0, y, -0.07]), stripe[1]);
  p.add(Bone.Head, stripe[0], ring(0.13, 0.012, [0, 1.665, 0], [8, 0, 0], [1.06, 1, 1.06], 3, 12), stripe[1]);
  if (!lappets) return;
  for (const x of [0.115, -0.115]) {
    p.add(Bone.Head, s, box(0.07, 0.24, 0.04, [x, 1.46, 0.045]), o);
    for (const y of [1.52, 1.44, 1.36]) p.add(Bone.Head, stripe[0], box(0.074, 0.018, 0.044, [x, y, 0.045]), stripe[1]);
  }
}

/** Linen kilt (shendyt) with a stiff front apron. */
function kilt(p: Parts, bottom: number, apron: readonly [Slot, PartOptions] = ['cloth1', {}]): Hull {
  const k: Hull = { w0: 0.41, d0: 0.3, w1: 0.33, d1: 0.225, y0: bottom, y1: 1.04 };
  p.add(Bone.Pelvis, 'cloth1', hull(k));
  p.add(Bone.Pelvis, apron[0], strip([[0, 1.0, 0.13], [0, bottom + 0.02, 0.17]], [0.16, 0.08], 0.024, [1, 0, 0]), apron[1]);
  return k;
}

/** Armlets and bracelets. */
export function armlets(p: Parts, slot: Slot, opts: PartOptions): void {
  for (const s of [1, -1]) {
    p.add(s > 0 ? Bone.UpperArmL : Bone.UpperArmR, slot, cyl(0.06, 0.058, 0.03, 7, [0.215 * s, 1.27, 0]), opts);
    p.add(s > 0 ? Bone.ForearmL : Bone.ForearmR, slot, cyl(0.046, 0.044, 0.03, 7, [0.215 * s, 0.9, 0]), opts);
  }
}

/** Ostrich feathers standing in the hair at the back. */
function feathers(p: Parts, n: number): void {
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * 0.05;
    p.add(Bone.Head, 'cloth1', strip([[x, 1.7, -0.08], [x * 1.4, 1.84, -0.11], [x * 1.8, 1.96, -0.16]], [0.03, 0.055, 0.02], 0.012, [1, 0, 0]), { color: 0xf2eee4, double: true });
  }
}

/** Scale corslet: a bronze hull with dark rows, gold at the neck. Returns the hull. */
export function scaleCorslet(p: Parts, color: number): Hull {
  const c: Hull = { w0: 0.34, d0: 0.24, w1: 0.405, d1: 0.255, y0: 1.02, y1: 1.43 };
  p.add(Bone.Torso, 'metal', hull(c), { color, shine: 0.7 });
  for (const y of [1.09, 1.15, 1.21, 1.27, 1.33]) p.add(Bone.Torso, 'metal', band(c, y, 0.01, 0.004), { color: 0x5a4020, shine: 0.3 });
  p.add(Bone.Torso, 'accent', band(c, 1.41, 0.03), { shine: 0.8 });
  return c;
}

/** Mamluk turban helmet: a steel bowl and spike, a white turban round it, a mail aventail and a nasal. */
export function turbanHelmet(p: Parts, turban: number, nasal: boolean): void {
  p.add(Bone.Head, 'metal', dome(0.135, [0, 1.67, 0], [1, 1.25, 1], 8, 4), { shine: 0.8 });
  p.add(Bone.Head, 'metal', cone(0.03, 0.16, 6, [0, 1.91, 0]), { shine: 0.8 });
  p.add(Bone.Head, 'cloth1', ring(0.126, 0.056, [0, 1.68, -0.005], undefined, undefined, 5, 10), { color: turban });
  p.add(Bone.Head, 'cloth1', ring(0.112, 0.042, [0, 1.74, -0.01], [6, 0, 0], undefined, 5, 10), { color: turban });
  p.add(Bone.Head, 'metal', sheet(0.13, 0.17, 0.19, 10, 40, 280, [0, 1.56, -0.005]), { color: MAIL, shine: 0.45, double: true });
  if (nasal) p.add(Bone.Head, 'metal', box(0.022, 0.1, 0.02, [0, 1.6, 0.13]), { shine: 0.8 });
  p.add(Bone.Head, 'hair', box(0.13, 0.07, 0.06, [0, 1.515, 0.078]));
}

// ---------------------------------------------------------------- spear line

export const MENFAT_SPEAR: VisualDef = {
  weapon: 'spear',
  shield: true,
  palette: { skin: SKIN, hair: HAIR, cloth1: LINEN, cloth2: 0xe0d6bc, metal: COPPER, wood: 0x7a5634, leather: 0x6b4226, accent: EG.primary },
  build(p) {
    addBody(p, { torso: 'skin', pelvis: 'cloth1', sleeve: 'skin', cuff: 'skin', thigh: 'skin', shin: 'skin', foot: 'skin' });
    // Old Kingdom levy: bare chest, a white linen kilt with a front apron, a black wig, a player colour belt.
    kilt(p, 0.66);
    p.add(Bone.Pelvis, 'player', band(PELVIS, 1.0, 0.05, 0.035));
    wig(p);
    p.add(Bone.Head, 'cloth1', ring(0.13, 0.012, [0, 1.66, 0], [6, 0, 0], [1.05, 1, 1.06], 3, 12));
    // Tall cowhide shield with a round top: the hide in the player colour, black and white patches.
    const f = heldShield(p, { outline: archTop(0.46, 0.86, 0.02), drop: 0.2, board: ['leather', {}] });
    const spots: [number, number, number][] = [
      [-0.08, 0.18, 0x1d1712],
      [0.1, -0.05, 0xf2eee4],
      [-0.06, -0.24, 0x1d1712],
      [0.07, 0.28, 0xf2eee4],
      [0.09, -0.3, 0x1d1712],
    ];
    for (const [x, y, c] of spots) patch(p, f, ellipse(0.13, 0.1, 7), x, y, 0.025, 'cloth2', { color: c });
    // Copper-headed spear about 2.2 m.
    heldSpear(p, { len: 2.2, r: 0.019, head: 0.26, width: 0.07, headColor: COPPER });
  },
};

export const TOWER_SHIELD: VisualDef = {
  weapon: 'spear',
  shield: true,
  palette: { skin: SKIN, hair: HAIR, cloth1: LINEN, cloth2: EG.secondary, metal: BRONZE, wood: 0x7a5634, leather: 0x8a5a32, accent: EG.primary },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'skin', cuff: 'skin', thigh: 'skin', shin: 'skin', foot: ['leather', { color: 0xc8a46a }] });
    // Quilted linen corslet with lapis bands and shoulder straps, kilt with a leather apron, striped khat.
    const c: Hull = { w0: 0.33, d0: 0.235, w1: 0.39, d1: 0.25, y0: 1.02, y1: 1.38 };
    p.add(Bone.Torso, 'cloth1', hull(c));
    for (const y of [1.1, 1.2, 1.3]) p.add(Bone.Torso, 'cloth2', band(c, y, 0.016, 0.004));
    for (const s of [1, -1]) p.add(Bone.Torso, 'cloth1', box(0.07, 0.1, 0.24, [0.12 * s, 1.41, 0]));
    kilt(p, 0.64, ['leather', {}]);
    p.add(Bone.Pelvis, 'accent', band(PELVIS, 1.0, 0.04, 0.035), { shine: 0.6 });
    headcloth(p, ['cloth1', {}], ['cloth2', {}], false);
    // The tower shield: tall, round topped, a bronze boss and rim studs, the face in the player colour.
    const f = heldShield(p, { outline: archTop(0.58, 1.16, 0.03), drop: 0.26, thick: 0.035, board: ['wood', { color: 0x5a3a20 }], face: 0.9 });
    stud(p, f, 0, 0.12, 0.022, 0.06, 'metal', { shine: 0.9 });
    patch(p, f, archTop(0.42, 0.3), 0, 0.33, 0.025, 'accent', { shine: 0.5 });
    for (const y of [-0.45, -0.2, 0.05]) for (const x of [-0.22, 0.22]) stud(p, f, x, y, 0.022, 0.016, 'metal', { shine: 0.9 });
    // Bronze-headed spear about 2.4 m.
    heldSpear(p, { len: 2.4, r: 0.019, head: 0.28, width: 0.06, headColor: BRONZE, butt: BRONZE });
  },
};

export const AZAB_PIKE: VisualDef = {
  weapon: 'spear',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0xe6dcc4, cloth2: EG.secondary, metal: STEEL, wood: 0x7a5634, leather: 0xc9a032, accent: EG.primary },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', thigh: ['cloth2', { color: 0x8a2a22 }], shin: 'leather', foot: 'leather' });
    // Azab: a quilted lapis jerkin over a long cream coat, red sirwal, yellow boots.
    const jerkin: Hull = { w0: 0.34, d0: 0.245, w1: 0.41, d1: 0.262, y0: 1.02, y1: 1.42 };
    p.add(Bone.Torso, 'cloth2', hull(jerkin));
    for (const x of [-0.09, 0, 0.09]) p.add(Bone.Torso, 'cloth2', box(0.012, 0.38, 0.268, [x, 1.22, 0]), { color: 0x14305e });
    p.add(Bone.Torso, 'accent', band(jerkin, 1.405, 0.025), { shine: 0.7 });
    const coat: Hull = { w0: 0.44, d0: 0.33, w1: 0.34, d1: 0.24, y0: 0.56, y1: 1.04 };
    p.add(Bone.Pelvis, 'cloth1', hull(coat));
    // Broad player colour sash.
    waistSash(p, 1.0, 0.37, 0.27, 0.1, 0.3);
    // Tall red felt cap with a white turban wound low round it.
    p.add(Bone.Head, 'cloth2', cyl(0.1, 0.122, 0.26, 9, [0, 1.8, -0.01]), { color: 0x9a2a22 });
    p.add(Bone.Head, 'cloth2', dome(0.1, [0, 1.93, -0.01], [1, 0.5, 1], 9, 2), { color: 0x9a2a22 });
    p.add(Bone.Head, 'cloth1', ring(0.124, 0.05, [0, 1.68, -0.005], undefined, undefined, 5, 10), { color: LINEN });
    p.add(Bone.Head, 'hair', box(0.11, 0.025, 0.03, [0, 1.555, 0.115]));
    // Pike about 5 m with a slim steel head.
    heldSpear(p, { len: 5.0, r: 0.018, head: 0.26, width: 0.036, headColor: STEEL, butt: 0x6c7077 });
  },
};

// ---------------------------------------------------------------- shock line

export const KHOPESH_WARRIOR: VisualDef = {
  weapon: 'sword',
  shield: true,
  palette: { skin: SKIN, hair: HAIR, cloth1: LINEN, cloth2: EG.secondary, metal: BRONZE, wood: 0x3a2214, leather: 0x6b4226, accent: EG.primary },
  build(p) {
    addBody(p, { torso: 'skin', pelvis: 'cloth1', sleeve: 'skin', cuff: 'skin', thigh: 'skin', shin: 'skin', foot: ['leather', { color: 0xc8a46a }] });
    // Bare chest with a broad collar, a pleated kilt with a gold belt, gold armlets.
    kilt(p, 0.66, ['accent', { shine: 0.5 }]);
    p.add(Bone.Pelvis, 'accent', band(PELVIS, 1.0, 0.045, 0.035), { shine: 0.7 });
    p.add(Bone.Pelvis, 'player', box(0.08, 0.3, 0.02, [0.13, 0.84, 0.16], [-8, 0, 6]));
    broadCollar(p, EG.primary, EG.secondary);
    armlets(p, 'accent', { shine: 0.8 });
    // Nemes-like headcloth striped gold and lapis.
    headcloth(p, ['accent', { shine: 0.35 }], ['cloth2', {}]);
    // Small round-topped shield, the hide face in the player colour, a gold boss.
    const f = heldShield(p, { outline: archTop(0.4, 0.62, 0.02), drop: 0.1, board: ['leather', {}] });
    stud(p, f, 0, 0.06, 0.022, 0.05, 'accent', { shine: 0.9 });
    khopesh(p, 0x3a2214, EG.primary);
  },
};

export const MEDJAY: VisualDef = {
  weapon: 'polearm',
  shield: true,
  palette: { skin: NUBIAN, hair: 0x120e0b, cloth1: LINEN, cloth2: 0x8a6a46, metal: BRONZE, wood: 0x5a3a22, leather: 0x7a5a3a, accent: EG.primary },
  build(p) {
    addBody(p, { torso: 'skin', pelvis: 'cloth2', sleeve: 'skin', cuff: 'skin', thigh: 'skin', shin: 'skin', foot: 'leather' });
    // Nubian warrior: a short hide kilt over linen, the leopard skin over the left shoulder, gold armlets.
    const k: Hull = { w0: 0.4, d0: 0.29, w1: 0.33, d1: 0.225, y0: 0.72, y1: 1.04 };
    p.add(Bone.Pelvis, 'cloth1', hull({ ...k, y0: 0.66, w0: 0.38, d0: 0.27 }));
    p.add(Bone.Pelvis, 'cloth2', hull(k));
    p.add(Bone.Pelvis, 'player', band(PELVIS, 1.0, 0.06, 0.04));
    p.add(Bone.Pelvis, 'player', box(0.06, 0.28, 0.02, [-0.12, 0.85, 0.16], [-8, 0, -6]), { color: 0xd0d0d0 });
    leopardSkin(p);
    armlets(p, 'accent', { shine: 0.8 });
    // Close cropped hair, gold hoops, two ostrich feathers.
    p.add(Bone.Head, 'hair', ball(0.12, [0, 1.63, -0.012], [1, 0.95, 1.04], 7, 5));
    for (const s of [1, -1]) p.add(Bone.Head, 'accent', ring(0.022, 0.006, [0.11 * s, 1.54, 0.01], [-90, 90, 0], undefined, 3, 8), { shine: 0.9 });
    feathers(p, 2);
    // Small hide shield in the player colour with a pale rim.
    const f = heldShield(p, { outline: archTop(0.38, 0.56, 0.03), drop: 0.08, board: ['cloth1', { color: 0xe6dcc4 }] });
    patch(p, f, ellipse(0.12, 0.09, 7), 0.05, -0.1, 0.025, 'hair', { color: 0x1d1712 });
    patch(p, f, ellipse(0.1, 0.08, 7), -0.07, 0.1, 0.025, 'hair', { color: 0x1d1712 });
    battleAxe(p, 0x5a3a22, 0x3a2214);
  },
};

export const MAMLUK_FOOT: VisualDef = {
  weapon: 'sword',
  shield: true,
  palette: { skin: SKIN, hair: HAIR, cloth1: EG.secondary, cloth2: 0xf2ead3, metal: 0xa4abb3, wood: 0x5a3a22, leather: 0x8a3a22, accent: EG.primary },
  build(p) {
    addBody(p, { torso: ['metal', { color: MAIL, shine: 0.45 }], pelvis: 'cloth1', sleeve: ['metal', { color: MAIL, shine: 0.45 }], cuff: ['metal', { shine: 0.7 }], thigh: 'cloth2', shin: 'leather', foot: 'leather' });
    // Lamellar over mail, a lapis kaftan to the knee with a gold hem, vambraces.
    const lam: Hull = { w0: 0.34, d0: 0.235, w1: 0.41, d1: 0.255, y0: 1.03, y1: 1.42 };
    p.add(Bone.Torso, 'metal', hull(lam), { shine: 0.6 });
    for (const y of [1.1, 1.17, 1.24, 1.31]) p.add(Bone.Torso, 'metal', band(lam, y, 0.012, 0.004), { color: 0x5a5c60, shine: 0.3 });
    p.add(Bone.Torso, 'accent', band(lam, 1.405, 0.03), { shine: 0.8 });
    for (const s of [1, -1]) p.add(s > 0 ? Bone.UpperArmL : Bone.UpperArmR, 'metal', box(0.15, 0.13, 0.16, [0.24 * s, 1.36, 0], [0, 0, -14 * s]), { shine: 0.6 });
    const skirt: Hull = { w0: 0.43, d0: 0.32, w1: 0.34, d1: 0.24, y0: 0.58, y1: 1.03 };
    p.add(Bone.Pelvis, 'cloth1', hull(skirt));
    p.add(Bone.Pelvis, 'accent', band(skirt, 0.6, 0.035), { shine: 0.6 });
    waistSash(p, 1.0, 0.35, 0.26, 0.09, 0.26);
    turbanHelmet(p, LINEN, true);
    // Small round dhal with the player face, a scimitar.
    const gl = p.gripL;
    roundShield(p, Bone.ForearmL, [gl[0] + 0.03, gl[1] - 0.04, gl[2] + 0.05], 0.25, 12);
    curvedSword(p, 0.74, 0.1, ['accent', { color: EG.primary, shine: 0.8 }], 0x3a2214);
  },
};

// ---------------------------------------------------------------- archers

export const NUBIAN_BOW: VisualDef = {
  weapon: 'bow',
  shield: false,
  palette: { skin: NUBIAN, hair: 0x120e0b, cloth1: LINEN, cloth2: 0x9a7a52, metal: BRONZE, wood: 0x6a4a2a, leather: 0x7a5a3a, accent: 0xe8d8a0 },
  build(p) {
    addBody(p, { torso: 'skin', pelvis: 'cloth2', sleeve: 'skin', cuff: 'skin', thigh: 'skin', shin: 'skin', foot: 'skin' });
    // Ta-Seti bowman: a hide kilt, a player colour sash and headband, ivory armlets, a feather.
    const k: Hull = { w0: 0.39, d0: 0.28, w1: 0.33, d1: 0.225, y0: 0.72, y1: 1.04 };
    p.add(Bone.Pelvis, 'cloth2', hull(k));
    p.add(Bone.Pelvis, 'player', band(PELVIS, 1.0, 0.06, 0.04));
    p.add(Bone.Pelvis, 'player', box(0.07, 0.3, 0.02, [0.13, 0.84, 0.16], [-8, 0, 6]), { color: 0xd0d0d0 });
    armlets(p, 'accent', { shine: 0.4 });
    p.add(Bone.Head, 'hair', ball(0.12, [0, 1.63, -0.012], [1, 0.95, 1.04], 7, 5));
    p.add(Bone.Head, 'player', ring(0.12, 0.016, [0, 1.655, 0], [6, 0, 0], undefined, 4, 10));
    feathers(p, 1);
    // Leather quiver on the back, its mouth over the right shoulder, on a strap from that shoulder.
    p.add(Bone.Torso, 'leather', box(0.04, 0.64, 0.256, [0, 1.23, 0], [0, 0, 36]));
    quiver(p, Bone.Torso, [0.1, 0.98, -0.16], [-0.06, 1.46, -0.19], 0.05, 'leather', {}, 5, ['accent', {}]);
    bow(p, Bone.ForearmL, p.gripL, unit(0, 1, 0.3), unit(0, -0.3, 1), selfBowProfile(1.35, 0.12), [0, 8], 0.009, 0.017);
  },
};

export const COMPOSITE_ARCHER: VisualDef = {
  weapon: 'bow',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: LINEN, cloth2: EG.secondary, metal: BRONZE, wood: 0x5a3a22, leather: 0x7a4a26, accent: EG.primary },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'skin', cuff: 'skin', thigh: 'skin', shin: 'skin', foot: ['leather', { color: 0xc8a46a }] });
    // New Kingdom archer: a linen corslet with lapis and gold bands and shoulder straps, a kilt with the
    // triangular apron in the player colour, a wig with a gold band, a leather bracer.
    const c: Hull = { w0: 0.33, d0: 0.235, w1: 0.39, d1: 0.25, y0: 1.02, y1: 1.37 };
    p.add(Bone.Torso, 'cloth1', hull(c));
    p.add(Bone.Torso, 'cloth2', band(c, 1.33, 0.04, 0.004));
    p.add(Bone.Torso, 'accent', band(c, 1.05, 0.03, 0.004), { shine: 0.6 });
    for (const s of [1, -1]) p.add(Bone.Torso, 'cloth2', box(0.06, 0.1, 0.24, [0.12 * s, 1.41, 0]));
    kilt(p, 0.66, ['player', {}]);
    p.add(Bone.Pelvis, 'player', band(PELVIS, 1.0, 0.05, 0.035));
    p.add(Bone.Pelvis, 'player', box(0.06, 0.26, 0.02, [0.13, 0.86, 0.15], [-8, 0, 6]), { color: 0xd0d0d0 });
    p.add(Bone.ForearmL, 'leather', cyl(0.052, 0.046, 0.13, 6, [0.215, 0.95, 0]));
    wig(p);
    p.add(Bone.Head, 'accent', ring(0.13, 0.012, [0, 1.66, 0], [6, 0, 0], [1.05, 1, 1.06], 3, 12), { shine: 0.8 });
    // Quiver on the back on a strap from the right shoulder, angular composite bow in the left fist.
    p.add(Bone.Torso, 'leather', box(0.04, 0.64, 0.256, [0, 1.23, 0], [0, 0, 36]));
    quiver(p, Bone.Torso, [0.1, 0.98, -0.16], [-0.06, 1.46, -0.19], 0.05, 'cloth2', {}, 5, ['accent', { shine: 0.7 }]);
    const axis = unit(0.05, 1, 0.35);
    bow(p, Bone.ForearmL, p.gripL, axis, unit(0, -0.35, 1), ANGULAR_BOW, [1, 5], 0.009, 0.018, { shine: 0.4 });
    p.hold(Bone.ForearmL, 'accent', rod(along(p.gripL, axis, 0.07), along(p.gripL, axis, 0.1), 0.021, 5), { shine: 0.8 });
  },
};

export const NAFFATUN: VisualDef = {
  weapon: 'throw',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0xcfc4a8, cloth2: 0x8a7a5a, metal: 0x5e6066, wood: 0x6a4a2a, leather: 0x6b4226, accent: EG.primary },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', hand: 'leather', thigh: 'cloth1', shin: 'leather', foot: 'leather' });
    // Fire-proofed felt coat, thick and quilted, to below the knee; a felt hood under a small turban.
    p.add(Bone.Torso, 'cloth1', hull(TORSO, 0.022));
    for (const x of [-0.1, 0, 0.1]) p.add(Bone.Torso, 'cloth2', box(0.01, 0.4, 0.27, [x, 1.22, 0]));
    const coat: Hull = { w0: 0.46, d0: 0.36, w1: 0.35, d1: 0.25, y0: 0.42, y1: 1.04 };
    p.add(Bone.Pelvis, 'cloth1', hull(coat));
    for (const y of [0.55, 0.75]) p.add(Bone.Pelvis, 'cloth2', band(coat, y, 0.012));
    for (const s of [1, -1]) p.add(s > 0 ? Bone.UpperArmL : Bone.UpperArmR, 'cloth1', cyl(0.074, 0.066, 0.24, 7, [0.215 * s, 1.27, 0]));
    p.add(Bone.Pelvis, 'player', band(PELVIS, 1.0, 0.07, 0.06));
    p.add(Bone.Head, 'cloth1', ball(0.138, [0, 1.63, -0.045], [1.05, 1.05, 1.06], 8, 6));
    p.add(Bone.Head, 'cloth1', box(0.22, 0.2, 0.08, [0, 1.48, -0.1], [12, 0, 0]));
    p.add(Bone.Head, 'cloth2', ring(0.124, 0.042, [0, 1.71, -0.015], undefined, undefined, 5, 10), { color: LINEN });
    p.add(Bone.Head, 'player', ring(0.126, 0.016, [0, 1.735, -0.015], undefined, undefined, 4, 10));
    p.add(Bone.Head, 'hair', box(0.13, 0.07, 0.06, [0, 1.515, 0.078]));
    // A satchel of fire pots on a strap at the left hip, a lit pot in the right hand.
    p.add(Bone.Torso, 'leather', box(0.05, 0.66, 0.29, [0, 1.23, 0], [0, 0, 36]));
    p.add(Bone.Pelvis, 'leather', box(0.1, 0.2, 0.26, [0.23, 0.86, 0.02], [0, 0, 6]));
    for (const z of [-0.07, 0.07]) firePot(p, Bone.Pelvis, [0.25, 1.0, z], 0.05, false, false);
    heldFirePot(p);
  },
};

// ---------------------------------------------------------------- siege engine crew

export const EG_ENGINE_CREW: VisualDef = {
  weapon: 'crew',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: LINEN, cloth2: 0xe0d6bc, metal: 0x8a8c90, wood: 0x7a5634, leather: 0x8a5a32, accent: EG.secondary },
  build(p) {
    addBody(p, { torso: 'skin', pelvis: 'cloth1', sleeve: 'skin', cuff: 'skin', thigh: 'skin', shin: 'skin', foot: ['leather', { color: 0xc8a46a }] });
    // Workman: linen kilt and a leather apron, a white headcloth with a player colour band, player belt and armband.
    kilt(p, 0.68, ['leather', {}]);
    p.add(Bone.Pelvis, 'player', band(PELVIS, 1.0, 0.06, 0.035));
    armband(p, 1, 1.27, 0.062);
    headcloth(p, ['cloth1', {}], ['cloth2', {}], false);
    p.add(Bone.Head, 'player', ring(0.13, 0.016, [0, 1.665, 0], [8, 0, 0], [1.06, 1, 1.06], 4, 12));
    // A coil of palm rope over the right shoulder.
    p.add(Bone.Torso, 'leather', box(0.07, 0.62, 0.24, [0, 1.24, 0], [0, 0, 34]), { color: 0xa08458 });
    for (const t of [-0.2, 0, 0.2]) p.add(Bone.Torso, 'leather', box(0.08, 0.02, 0.25, [-0.56 * t, 1.24 + 0.83 * t, 0], [0, 0, 34]), { color: 0x7a6440 });
  },
};
