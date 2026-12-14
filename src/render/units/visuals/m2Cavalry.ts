// Medieval heavy cavalry riders (docs/GDD.md sections 3 and 5.5 to 5.7): Mounted Samurai, Mamluk
// Horse Archers and Knights. They sit their horses in a straddle pose, so skirt panels that would cut
// into the saddle hang from the thighs instead of the pelvis.

import { NATIONS } from '../../../data/nations';
import { Bone } from '../rig';
import { addBody, band, hull, type Hull } from './body';
import { arrows, bow } from './gear';
import { heldLance } from './m2Gear';
import { along, ball, box, cone, cyl, dirOf, disc, dome, ring, rod, sheet, slab, strip, unit, type V3 } from './shapes';
import type { Parts, VisualDef } from './types';

const JP = NATIONS.japan;
const EG = NATIONS.egypt;
const EN = NATIONS.england;

/** Riding skirt: front and back panels on the pelvis, side panels on each thigh. */
export function ridingSkirt(p: Parts, top: number, bottom: number, w: number, d: number, slotF: 'cloth1' | 'cloth2' | 'metal', opts: { color?: number; shine?: number } = {}): void {
  const h = top - bottom;
  const y = (top + bottom) / 2;
  p.add(Bone.Pelvis, slotF, box(w * 0.62, h, 0.03, [0, y, d / 2 + 0.01], [-8, 0, 0]), opts);
  p.add(Bone.Pelvis, slotF, box(w * 0.62, h, 0.03, [0, y, -d / 2 - 0.01], [8, 0, 0]), opts);
  for (const s of [1, -1]) {
    p.add(s > 0 ? Bone.ThighL : Bone.ThighR, slotF, box(0.03, h, d * 0.8, [(w / 2 + 0.01) * s, y, 0], [0, 0, -8 * s]), opts);
  }
}

export const MOUNTED_SAMURAI: VisualDef = {
  weapon: 'lance',
  shield: false,
  palette: {
    skin: 0xdcb089,
    hair: 0x17130f,
    cloth1: 0x3a2a3e,
    cloth2: JP.secondary,
    metal: 0x2e3034,
    wood: 0x241913,
    leather: 0x4f3a2a,
    accent: 0xd6aa45,
  },
  build(p) {
    addBody(p, {
      torso: 'cloth1',
      pelvis: 'cloth1',
      sleeve: 'cloth1',
      cuff: ['metal', { shine: 0.4 }],
      hand: 'leather',
      thigh: 'cloth1',
      shin: ['metal', { shine: 0.4 }],
      foot: ['leather', { color: 0x2a2018 }],
    });
    const red = JP.primary;
    const lacquer = { shine: 0.55 };
    // O-yoroi: boxy black lacquered dou laced in red, a gilded leather breast panel.
    p.add(Bone.Torso, 'cloth2', box(0.43, 0.39, 0.28, [0, 1.235, 0]), lacquer);
    for (const y of [1.11, 1.19, 1.27, 1.35]) p.add(Bone.Torso, 'cloth2', box(0.436, 0.016, 0.286, [0, y, 0]), { color: red });
    p.add(Bone.Torso, 'accent', box(0.3, 0.16, 0.02, [0, 1.36, 0.145]), { color: 0xb5893a, shine: 0.5 });
    // Kusazuri, split for the saddle, laced in red.
    ridingSkirt(p, 1.03, 0.8, 0.44, 0.3, 'cloth2', lacquer);
    for (const s of [1, -1]) {
      p.add(s > 0 ? Bone.ThighL : Bone.ThighR, 'cloth2', box(0.034, 0.016, 0.25, [0.235 * s, 0.86, 0]), { color: red });
      // Haidate: lacquered thigh guards.
      p.add(s > 0 ? Bone.ThighL : Bone.ThighR, 'cloth2', box(0.15, 0.28, 0.03, [0.1 * s, 0.68, 0.08]), lacquer);
    }
    // Sode: big shoulder plates laced in red.
    for (const side of [1, -1]) {
      const bone = side > 0 ? Bone.UpperArmL : Bone.UpperArmR;
      const x = 0.31 * side;
      const tilt = 10 * side;
      p.add(bone, 'cloth2', box(0.03, 0.25, 0.22, [x, 1.28, 0], [0, 0, tilt]), lacquer);
      for (const y of [1.34, 1.26, 1.18]) {
        const bx = x - (y - 1.28) * Math.sin((tilt * Math.PI) / 180);
        p.add(bone, 'cloth2', box(0.036, 0.016, 0.226, [bx, y, 0], [0, 0, tilt]), { color: red });
      }
    }
    // Kabuto: black bowl, wide flared neck guard, turn-backs, a red menpo and a tall gold kuwagata.
    p.add(Bone.Head, 'metal', dome(0.15, [0, 1.655, 0], [1, 0.98, 1.05], 10, 3), { shine: 0.6 });
    p.add(Bone.Head, 'metal', sheet(0.152, 0.25, 0.14, 10, 50, 260, [0, 1.59, 0]), { shine: 0.5, double: true });
    p.add(Bone.Head, 'metal', sheet(0.154, 0.252, 0.016, 10, 50, 260, [0, 1.525, 0]), { color: red, double: true });
    for (const side of [1, -1]) {
      p.add(Bone.Head, 'metal', box(0.07, 0.09, 0.016, [0.155 * side, 1.62, 0.1], [0, 40 * side, 0]), { shine: 0.5 });
    }
    p.add(Bone.Head, 'cloth1', box(0.15, 0.08, 0.06, [0, 1.535, 0.1]), { color: 0x8c1f18, shine: 0.4 });
    p.add(Bone.Head, 'accent', disc(0.04, 0.02, 8, [0, 1.71, 0.155]), { shine: 0.9 });
    p.add(Bone.Head, 'accent', strip([[0.04, 1.71, 0.16], [0.11, 1.84, 0.18], [0.16, 2.0, 0.17]], [0.04, 0.035, 0.012], 0.012, [1, 0.3, 0]), { shine: 0.9 });
    p.add(Bone.Head, 'accent', strip([[-0.04, 1.71, 0.16], [-0.11, 1.84, 0.18], [-0.16, 2.0, 0.17]], [0.04, 0.035, 0.012], 0.012, [1, -0.3, 0]), { shine: 0.9 });
    // Sashimono in the player colour.
    p.add(Bone.Torso, 'cloth2', box(0.07, 0.1, 0.05, [0, 1.16, -0.155]));
    p.add(Bone.Torso, 'wood', rod([0, 1.1, -0.175], [0, 2.46, -0.2], 0.012));
    p.add(Bone.Torso, 'wood', rod([-0.2, 2.4, -0.2], [0.2, 2.4, -0.2], 0.009));
    p.add(Bone.Torso, 'player', box(0.38, 0.72, 0.014, [0, 2.03, -0.212]), { double: true });
    p.add(Bone.Torso, 'cloth1', disc(0.08, 0.022, 10, [0, 2.12, -0.212]), { color: JP.accent });
    // Tachi slung at the left hip, edge down.
    const hilt: V3 = [0.2, 0.98, 0.16];
    const tipT: V3 = [0.22, 0.86, -0.62];
    const d = dirOf(hilt, tipT);
    p.add(Bone.Pelvis, 'cloth2', rod(along(hilt, d, 0.02), tipT, 0.024, 5, 0.018), { shine: 0.5 });
    p.add(Bone.Pelvis, 'accent', rod(along(hilt, d, -0.22), along(hilt, d, 0.02), 0.02, 5), { color: red });
    p.add(Bone.Pelvis, 'accent', disc(0.035, 0.012, 8, along(hilt, d, 0.02), [0, 90, 0]), { shine: 0.9 });
    // Mounted yari, a lance here: red lacquered shaft, long straight head.
    heldLance(p, { len: 3.1, back: 0.8, r: 0.018, bands: [0x7c1a14, 0x241913], head: 0.34, headWidth: 0.04 });
  },
};

export const MAMLUK_HORSE_ARCHER: VisualDef = {
  weapon: 'bow',
  shield: false,
  palette: {
    skin: 0xb3825a,
    hair: 0x1d1712,
    cloth1: 0xc8961a,
    cloth2: 0xf2ead3,
    metal: 0xa4abb3,
    wood: 0x4a2a16,
    leather: 0x8a3a22,
    accent: EG.secondary,
  },
  build(p) {
    addBody(p, {
      torso: 'cloth1',
      pelvis: 'cloth1',
      sleeve: 'cloth1',
      cuff: ['metal', { shine: 0.6 }],
      thigh: 'cloth2',
      shin: 'leather',
      foot: 'leather',
    });
    // Lamellar cuirass over the gold kaftan: rows of plates, lapis at the neck.
    const lam: Hull = { w0: 0.34, d0: 0.235, w1: 0.41, d1: 0.255, y0: 1.03, y1: 1.42 };
    p.add(Bone.Torso, 'metal', hull(lam), { shine: 0.6 });
    for (const y of [1.1, 1.17, 1.24, 1.31]) p.add(Bone.Torso, 'metal', band(lam, y, 0.012, 0.004), { color: 0x5a5c60, shine: 0.3 });
    p.add(Bone.Torso, 'accent', band(lam, 1.405, 0.03), { shine: 0.8 });
    // Kaftan skirt, split for riding, lapis hem.
    ridingSkirt(p, 1.02, 0.7, 0.4, 0.28, 'cloth1');
    for (const s of [1, -1]) p.add(s > 0 ? Bone.ThighL : Bone.ThighR, 'accent', box(0.034, 0.03, 0.235, [0.21 * s, 0.715, 0], [0, 0, -8 * s]), { shine: 0.7 });
    // Player colour waist sash and tiraz armbands.
    p.add(Bone.Pelvis, 'player', hull({ w0: 0.345, d0: 0.245, w1: 0.34, d1: 0.24, y0: 0.96, y1: 1.07 }));
    p.add(Bone.Pelvis, 'player', box(0.07, 0.24, 0.022, [0.13, 0.86, 0.11], [0, 12, 6]), { color: 0xd0d0d0 });
    for (const side of [1, -1]) p.add(side > 0 ? Bone.UpperArmL : Bone.UpperArmR, 'player', cyl(0.064, 0.064, 0.09, 7, [0.215 * side, 1.26, 0]));
    // Turban helmet: steel bowl with a spike, white turban round it, mail aventail.
    p.add(Bone.Head, 'metal', dome(0.135, [0, 1.67, 0], [1, 1.25, 1], 8, 4), { shine: 0.8 });
    p.add(Bone.Head, 'metal', cone(0.03, 0.14, 6, [0, 1.9, 0]), { shine: 0.8 });
    p.add(Bone.Head, 'cloth2', ring(0.125, 0.055, [0, 1.68, -0.005], undefined, undefined, 5, 10));
    p.add(Bone.Head, 'cloth2', ring(0.115, 0.04, [0, 1.735, -0.01], [6, 0, 0], undefined, 5, 10));
    p.add(Bone.Head, 'metal', sheet(0.13, 0.17, 0.19, 10, 40, 280, [0, 1.56, -0.005]), { color: 0x8c939b, shine: 0.45, double: true });
    p.add(Bone.Head, 'hair', box(0.13, 0.07, 0.06, [0, 1.515, 0.078]));
    // Composite bow upright in the left fist, quiver at the right hip.
    const prof: [number, number][] = [
      [-0.53, 0.0],
      [-0.44, -0.1],
      [-0.3, -0.08],
      [-0.15, -0.03],
      [0, 0],
      [0.15, -0.03],
      [0.3, -0.08],
      [0.44, -0.1],
      [0.53, 0.0],
    ];
    const axis = unit(0, 1, 0.06);
    bow(p, Bone.ForearmL, p.gripL, axis, unit(0, -0.06, 1), prof, [1, 7], 0.009, 0.018, { shine: 0.4 });
    p.hold(Bone.ForearmL, 'accent', rod(along(p.gripL, axis, 0.07), along(p.gripL, axis, 0.1), 0.021, 5), { shine: 0.8 });
    const qb: V3 = [-0.24, 0.72, -0.02];
    const qm: V3 = [-0.22, 1.08, -0.14];
    const qd = dirOf(qb, qm);
    p.add(Bone.Pelvis, 'leather', rod(qb, qm, 0.052, 6, 0.058));
    p.add(Bone.Pelvis, 'accent', rod(along(qb, qd, 0.28), along(qb, qd, 0.31), 0.062, 6), { shine: 0.8 });
    arrows(p, Bone.Pelvis, qm, qd, 5, 0.2);
    // Scimitar in its scabbard at the left hip.
    const hilt: V3 = [0.21, 0.98, 0.14];
    const tipS: V3 = [0.25, 0.72, -0.55];
    p.add(Bone.Pelvis, 'leather', chainCurve(hilt, tipS), { color: 0x3a2214 });
    p.add(Bone.Pelvis, 'accent', rod(hilt, along(hilt, dirOf(tipS, hilt), 0.14), 0.016, 5), { color: EG.primary, shine: 0.8 });
  },
};

/** Gently curved scabbard from the hilt end to the tip (a few rod segments). */
function chainCurve(a: V3, b: V3): ReturnType<typeof rod>[] {
  const pts: V3[] = [];
  for (let i = 0; i <= 3; i++) {
    const t = i / 3;
    const sag = 0.06 * Math.sin(Math.PI * t);
    pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag, a[2] + (b[2] - a[2]) * t]);
  }
  const out: ReturnType<typeof rod>[] = [];
  for (let i = 0; i < 3; i++) out.push(rod(pts[i]!, pts[i + 1]!, 0.026 - i * 0.004, 5, 0.022 - i * 0.004));
  return out;
}

export const KNIGHT: VisualDef = {
  weapon: 'lance',
  shield: true,
  palette: {
    skin: 0xe7bd9d,
    hair: 0x4a3020,
    cloth1: EN.primary,
    cloth2: EN.secondary,
    metal: 0xb4bbc2,
    wood: 0xd8c8a2,
    leather: 0x4a3020,
    accent: 0xc9a54a,
  },
  build(p) {
    addBody(p, {
      torso: 'metal',
      pelvis: 'metal',
      sleeve: 'metal',
      cuff: 'metal',
      hand: 'metal',
      thigh: 'metal',
      shin: 'metal',
      foot: 'metal',
    });
    // Red surcoat with a navy border over plate, split front and back for the saddle.
    const tab: Hull = { w0: 0.34, d0: 0.24, w1: 0.4, d1: 0.25, y0: 1.03, y1: 1.4 };
    p.add(Bone.Torso, 'cloth1', hull(tab));
    p.add(Bone.Torso, 'cloth2', band(tab, 1.385, 0.03));
    p.add(Bone.Torso, 'leather', band(tab, 1.06, 0.035));
    ridingSkirt(p, 1.03, 0.72, 0.42, 0.3, 'cloth1');
    p.add(Bone.Pelvis, 'cloth2', box(0.27, 0.035, 0.03, [0, 0.74, 0.17], [-8, 0, 0]));
    p.add(Bone.Pelvis, 'cloth2', box(0.27, 0.035, 0.03, [0, 0.74, -0.17], [8, 0, 0]));
    // Plate: pauldrons, couters, poleyns and spurs.
    for (const side of [1, -1]) {
      const upper = side > 0 ? Bone.UpperArmL : Bone.UpperArmR;
      const fore = side > 0 ? Bone.ForearmL : Bone.ForearmR;
      const shin = side > 0 ? Bone.ShinL : Bone.ShinR;
      p.add(upper, 'metal', ball(0.094, [0.235 * side, 1.39, 0], [1, 0.85, 1.08], 7, 4));
      p.add(fore, 'metal', ball(0.055, [0.215 * side, 1.11, -0.03], [1, 1, 1], 6, 4));
      p.add(shin, 'metal', ball(0.068, [0.1 * side, 0.49, 0.03], [1, 1, 1], 6, 4));
      p.add(shin, 'accent', rod([0.1 * side, 0.06, -0.08], [0.1 * side, 0.06, -0.16], 0.008, 4), { shine: 0.8 });
    }
    // Great helm: sugarloaf with a dark eye slit, a torse in red and navy and a player colour fan crest.
    p.add(Bone.Head, 'metal', cyl(0.13, 0.138, 0.27, 10, [0, 1.62, 0.005]));
    p.add(Bone.Head, 'metal', cone(0.13, 0.12, 10, [0, 1.815, 0.005]));
    p.add(Bone.Head, 'metal', sheet(0.142, 0.142, 0.022, 10, -55, 110, [0, 1.65, 0.005]), { color: 0x0d0d0f, shine: 0, double: true });
    p.add(Bone.Head, 'accent', box(0.022, 0.13, 0.012, [0, 1.56, 0.142]), { shine: 0.8 });
    p.add(Bone.Head, 'cloth1', ring(0.1, 0.03, [0, 1.84, 0.005], undefined, undefined, 4, 10));
    p.add(Bone.Head, 'cloth2', ring(0.1, 0.022, [0, 1.865, 0.005], [0, 18, 0], undefined, 4, 10));
    const fan: [number, number][] = [
      [-0.15, 0],
      [0.14, 0],
      [0.17, 0.12],
      [0.1, 0.24],
      [-0.02, 0.27],
      [-0.13, 0.2],
      [-0.18, 0.1],
    ];
    p.add(Bone.Head, 'player', slab(fan, 0.025, [0, 1.85, -0.01], [0, 90, 0]));
    // Heater shield on the left arm with a player colour face and a steel rim.
    const gl = p.gripL;
    const c: V3 = [gl[0] + 0.03, gl[1] - 0.06, gl[2] + 0.05];
    const heater: [number, number][] = [
      [-0.2, 0.25],
      [0.2, 0.25],
      [0.2, 0.05],
      [0.16, -0.11],
      [0.08, -0.22],
      [0, -0.28],
      [-0.08, -0.22],
      [-0.16, -0.11],
      [-0.2, 0.05],
    ];
    const yaw = 12;
    const fs = Math.sin((yaw * Math.PI) / 180);
    const fc = Math.cos((yaw * Math.PI) / 180);
    p.hold(Bone.ForearmL, 'metal', slab(heater, 0.03, c, [0, yaw, 0]), { shine: 0.5 });
    p.hold(Bone.ForearmL, 'player', slab(heater, 0.012, [c[0] + fs * 0.02, c[1], c[2] + fc * 0.02], [0, yaw, 0], [0.88, 0.88, 1]));
    // Arming sword in its scabbard at the left hip.
    p.add(Bone.Pelvis, 'leather', rod([0.21, 0.95, 0.12], [0.24, 0.5, -0.45], 0.024, 5, 0.02));
    p.add(Bone.Pelvis, 'accent', box(0.16, 0.02, 0.03, [0.21, 0.97, 0.13], [0, 0, 0]), { shine: 0.8 });
    // Lance: pale ash painted in nation colours, steel vamplate, a player colour pennon.
    heldLance(p, { len: 3.8, back: 0.95, r: 0.024, bands: [EN.primary, 0xe9e4d4], vamplate: true, head: 0.24, headWidth: 0.05, pennon: true });
  },
};
