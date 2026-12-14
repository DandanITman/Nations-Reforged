// The six rare resource props (docs/TECH.md section 31), low poly and flat shaded like the building kit,
// each about 8 m across and inside RARE_RADIUS of its centre, leaving the rim for the merchant's stall:
//   - Wild Horses: a rope corral on posts round trampled grass, a hay heap, a trough and three horses,
//   - Spices: a reed mat of bright heaps, a row of open sacks, a stack of closed ones and tall jars,
//   - Silk: a loom with its cloth, a drying line of coloured cloths, wrapped bales, bolts on a rack,
//     a basket of cocoons and a mulberry tree,
//   - Gems: a rock outcrop with crystal clusters (their tips glint), a pickaxe and a basket of stones,
//   - Wine: three rows of vines on trellis wires, barrels on a cradle, jars and a basket of grapes,
//   - Salt: a grid of white pans in low earth bunds, salt cones, sacks, a basket and a rake.
// Every part is a ground item (RareMesher), so the bake can stand it on the terrain.

import type { P3 } from '../buildings/kit/Mesher';
import { PAD_Y } from '../buildings/kit/parts';
import { barrel, crate, sack, trough } from '../buildings/kit/props';
import { yardTree } from '../buildings/kit/forms';
import { COMMON, mix, styleOf, tone } from '../buildings/kit/style';
import { lin, type RGB } from '../world/palette';
import { horse } from './horse';
import { RC } from './looks';
import { crystal, discPatch, lump, rectPatch, type RareMesher } from './RareMesher';

/** Radius of the ground patch under every prop (m). */
export const PATCH_RADIUS = 4.3;

const RUSTIC = styleOf('england', 1);
const WARM = styleOf('egypt', 2);

/** A building kit prop (made for the yard pad) set on the ground at (x, z), a little sunk. */
function kitProp(m: RareMesher, x: number, z: number, fn: () => void): void {
  m.point(x, z, () => {
    m.push().move(0, -PAD_Y - 0.03, 0);
    fn();
    m.pop();
  });
}

/** A round post from below the ground to height h. */
function post(m: RareMesher, x: number, z: number, h: number, r: number, col: RGB): void {
  m.set(col).cyl(x, z, -0.4, h, r, r * 0.9, 5, true);
}

/** A slightly sagging line from a to b (rope, wire, cord) of thickness t. */
function line(m: RareMesher, a: P3, b: P3, sag: number, t: number): void {
  const mid: P3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - sag, (a[2] + b[2]) / 2];
  m.beam(a, mid, t);
  m.beam(mid, b, t);
}

/** A woven basket at (x, z) of radius r with a heap of `fill` in it. */
function basket(m: RareMesher, x: number, z: number, r: number, fill: RGB): void {
  m.point(x, z, () => {
    m.set(RC.reed).cyl(x, z, -0.05, 0.32, r * 0.82, r, 8, false);
    m.set(tone(RC.reed, 0.8)).cyl(x, z, 0.3, 0.36, r, r * 1.02, 8, false);
    m.set(fill).cyl(x, z, 0.24, 0.42, r * 0.95, r * 0.3, 8, true);
  });
}

/** A tall terracotta jar standing at (x, z), h tall. */
function jar(m: RareMesher, x: number, z: number, h: number, col: RGB): void {
  m.point(x, z, () => {
    const r = h * 0.3;
    m.set(col).cyl(x, z, -0.08, h * 0.2, r * 0.55, r * 0.92, 8, false);
    m.cyl(x, z, h * 0.2, h * 0.62, r * 0.92, r, 8, false);
    m.set(tone(col, 1.08)).cyl(x, z, h * 0.62, h * 0.84, r, r * 0.42, 8, false);
    m.set(tone(col, 0.92)).cyl(x, z, h * 0.84, h, r * 0.38, r * 0.45, 8, true);
  });
}

// ---------------------------------------------------------------------------------------------
// Wild Horses.
// ---------------------------------------------------------------------------------------------

export function horses(m: RareMesher): void {
  m.jitter = 0.06;
  m.drape(() => {
    discPatch(m, 0, 0, PATCH_RADIUS, mix(RC.trampled, RC.meadow, 0.5), 11, 0.04);
    discPatch(m, 0.2, -0.3, 2.7, mix(RC.trampled, RC.meadow, 0.15), 12, 0.07, 12);
  });
  // The corral: posts on a ring with an open gate toward the front, two ropes between them.
  const n = 10;
  const gate = 0.36;
  const pts: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = gate + (i / (n - 1)) * (Math.PI * 2 - gate * 2);
    const r = 3.65 + ((i * 7) % 3) * 0.08;
    pts.push(Math.sin(a) * r, Math.cos(a) * r);
  }
  for (let i = 0; i < n; i++) {
    const x = pts[i * 2]!;
    const z = pts[i * 2 + 1]!;
    const h = i === 0 || i === n - 1 ? 1.35 : 1.15 + ((i * 5) % 3) * 0.04;
    m.point(x, z, () => {
      post(m, x, z, h, i === 0 || i === n - 1 ? 0.1 : 0.075, RC.post);
      m.set(tone(RC.post, 1.2)).cyl(x, z, h, h + 0.04, 0.07, 0.04, 5, true);
    });
  }
  for (let i = 0; i + 1 < n; i++) {
    const ax = pts[i * 2]!;
    const az = pts[i * 2 + 1]!;
    const bx = pts[i * 2 + 2]!;
    const bz = pts[i * 2 + 3]!;
    m.span(ax, az, bx, bz, () => {
      m.set(RC.rope);
      line(m, [ax, 0.62, az], [bx, 0.62, bz], 0.06, 0.045);
      line(m, [ax, 1.02, az], [bx, 1.02, bz], 0.08, 0.045);
    });
  }
  // A coil of rope hung on the gate post.
  const gx = pts[0]!;
  const gz = pts[1]!;
  m.point(gx, gz, () => {
    m.set(tone(RC.rope, 0.9));
    for (let k = 0; k < 6; k++) {
      const a0 = (k / 6) * Math.PI * 2;
      const a1 = ((k + 1) / 6) * Math.PI * 2;
      const c = (a: number): P3 => [gx + Math.cos(a) * 0.2 + 0.1, 0.95 + Math.sin(a) * 0.22, gz];
      m.beam(c(a0), c(a1), 0.05);
    }
  });
  // Hay and a trough.
  m.point(-1.3, -2.25, () => {
    lump(m, -1.3, -2.25, 0.75, 0.62, COMMON.hay, 3, 8, 0.45);
    m.set(tone(COMMON.hay, 0.85)).tbox(-0.55, -0.05, -2.45, 0.5, 0.18, 0.4, 0.6);
  });
  kitProp(m, 2.45, -0.3, () => trough(m, RUSTIC, 2.45, -0.3, 1.6, Math.PI / 2));
  // Three horses: two grazing, one with its head up.
  horse(m, -1.3, 0.5, 2.6, lin(0x8a4b26), lin(0x2a1c14), 1);
  horse(m, 1.1, -1.05, -0.9, lin(0x4a2f1f), lin(0x1c1410), 0.85);
  horse(m, 0.85, 1.65, 1.9, lin(0xc8c0b2), lin(0x857c70), 0);
}

// ---------------------------------------------------------------------------------------------
// Spices.
// ---------------------------------------------------------------------------------------------

const SPICES = [RC.paprika, RC.turmeric, RC.saffron, RC.cardamom, RC.cinnamon] as const;

/** A conical heap of spice at (x, z). */
function heap(m: RareMesher, x: number, z: number, r: number, h: number, col: RGB, y0: number): void {
  m.point(x, z, () => {
    m.set(col).cyl(x, z, y0 - 0.04, y0 + h * 0.35, r, r * 0.7, 9, false);
    m.set(tone(col, 1.06)).cyl(x, z, y0 + h * 0.35, y0 + h, r * 0.7, 0.03, 9, true);
  });
}

/** An open burlap sack with its rim rolled down and a heap of spice showing. */
function openSack(m: RareMesher, x: number, z: number, col: RGB, k: number): void {
  m.point(x, z, () => {
    const w = 0.58 * k;
    m.set(RC.burlap).frustum(x, z, -0.1, 0.5 * k, w, w, w * 0.88, w * 0.88);
    m.set(RC.burlapDark).frustum(x, z, 0.44 * k, 0.56 * k, w * 0.94, w * 0.94, w, w, false);
    m.set(col).cyl(x, z, 0.5 * k, 0.72 * k, w * 0.46, 0.04, 8, true);
  });
}

export function spices(m: RareMesher): void {
  m.jitter = 0.07;
  m.drape(() => {
    discPatch(m, 0, 0, PATCH_RADIUS, mix(RC.dust, RC.trampled, 0.35), 21, 0.04);
    // A reed mat with a darker border.
    rectPatch(m, -2.7, 0.3, 0.7, 2.75, 0.08, tone(RC.reed, 0.82), 1);
    rectPatch(m, -2.55, 0.45, 0.55, 2.6, 0.1, RC.reed, 1);
  });
  // Bright heaps on the mat.
  heap(m, -1.95, 1.0, 0.5, 0.44, RC.paprika, 0.1);
  heap(m, -0.85, 1.05, 0.46, 0.4, RC.turmeric, 0.1);
  heap(m, 0.1, 1.15, 0.36, 0.34, RC.saffron, 0.1);
  heap(m, -1.55, 2.05, 0.42, 0.36, RC.cardamom, 0.1);
  heap(m, -0.45, 2.1, 0.4, 0.38, RC.cinnamon, 0.1);
  // A row of open sacks behind the mat.
  for (let i = 0; i < 5; i++) openSack(m, -2.55 + i * 0.74, -0.45 - (i % 2) * 0.12, SPICES[(i + 2) % SPICES.length]!, 1 - (i % 3) * 0.06);
  // A stack of closed sacks: three, two and one.
  m.point(1.85, -1.55, () => {
    m.push().move(1.85, 0, -1.55).turn(0.35);
    const rows = [3, 2, 1];
    for (let row = 0; row < rows.length; row++) {
      const cnt = rows[row]!;
      for (let i = 0; i < cnt; i++) {
        const x = (i - (cnt - 1) / 2) * 0.62;
        const y = -0.08 + row * 0.36;
        m.set(i % 2 === 0 ? RC.burlap : tone(RC.burlap, 0.9)).frustum(x, 0, y, y + 0.4, 0.6, 0.95, 0.5, 0.85);
        m.set(RC.burlapDark).box(x - 0.08, y + 0.02, 0.42, x + 0.08, y + 0.36, 0.5);
      }
    }
    m.pop();
  });
  // Tall jars and a crate.
  jar(m, 2.55, 0.55, 1.05, RC.terracotta);
  jar(m, 3.05, 1.25, 0.85, tone(RC.terracotta, 0.9));
  jar(m, 2.2, 1.35, 0.7, tone(RC.terracotta, 1.08));
  // Two crates with little dishes of spice on top.
  m.point(1.15, 0.2, () => {
    m.push().move(0, -PAD_Y - 0.03, 0);
    crate(m, WARM, 1.15, 0, 0.2, 0.62, 0.35);
    crate(m, WARM, 1.2, 0.62, 0.25, 0.5, 0.1);
    m.pop();
    for (let i = 0; i < 2; i++) {
      const x = 1.08 + i * 0.26;
      m.set(tone(RC.terracotta, 1.1)).cyl(x, 0.25, 1.0, 1.06, 0.1, 0.12, 6, false);
      m.set(SPICES[i]!).cyl(x, 0.25, 1.04, 1.11, 0.1, 0.02, 6, true);
    }
  });
}

// ---------------------------------------------------------------------------------------------
// Silk.
// ---------------------------------------------------------------------------------------------

const SILKS = [RC.crimson, RC.silkGold, RC.teal, RC.violet, RC.ivory] as const;

/** A wrapped silk bale (local frame), centre (x, z), standing on y. */
function bale(m: RareMesher, x: number, y: number, z: number, col: RGB, a: number): void {
  m.push().move(x, 0, z).turn(a);
  m.set(col).box(-0.42, y, -0.27, 0.42, y + 0.48, 0.27);
  m.set(tone(col, 1.12)).box(-0.38, y + 0.48, -0.23, 0.38, y + 0.52, 0.23);
  m.set(RC.rope);
  for (const u of [-0.22, 0.22]) m.box(u - 0.035, y - 0.01, -0.285, u + 0.035, y + 0.53, 0.285);
  m.pop();
}

export function silk(m: RareMesher): void {
  m.jitter = 0.06;
  m.drape(() => {
    discPatch(m, 0, 0, PATCH_RADIUS, mix(RC.meadow, RC.trampled, 0.55), 31, 0.04);
  });
  // The loom, its back to the edge: a frame, the warp running to the breast beam, the woven cloth.
  const lx = -1.55;
  const lz = -1.85;
  m.point(lx, lz, () => {
    m.push().move(lx, 0, lz).turn(0.4);
    m.set(RC.loom);
    for (const sx of [-1, 1]) {
      const x = sx * 0.95;
      m.beam([x, -0.2, -0.45], [x, 1.75, -0.45], 0.1);
      m.beam([x, -0.2, 0.42], [x, 0.98, 0.42], 0.09);
      m.beam([x, 0.95, -0.45], [x, 0.95, 0.46], 0.08);
      m.beam([x, 1.7, -0.45], [x, 1.7, 0.05], 0.07);
    }
    m.rod([-1.02, 1.62, -0.45], [1.02, 1.62, -0.45], 0.08, 6);
    m.rod([-1.02, 0.93, 0.42], [1.02, 0.93, 0.42], 0.07, 6);
    m.beam([-0.95, 1.7, 0.05], [0.95, 1.7, 0.05], 0.06);
    // Heddle frame hanging from the top bar.
    m.set(tone(RC.loom, 1.15)).box(-0.78, 1.1, -0.04, 0.78, 1.16, 0.04);
    m.box(-0.78, 1.42, -0.04, 0.78, 1.48, 0.04);
    // The warp threads and the woven cloth.
    m.set(tone(RC.ivory, 0.92)).panel([-0.8, 1.6, -0.4], [0.8, 1.6, -0.4], [0.8, 1.0, 0.1], [-0.8, 1.0, 0.1], [0, 0.6, 0.8]);
    m.set(RC.crimson).panel([-0.8, 1.0, 0.1], [0.8, 1.0, 0.1], [0.8, 0.95, 0.4], [-0.8, 0.95, 0.4], [0, 1, 0.1]);
    m.set(tone(RC.crimson, 0.85)).rod([-0.9, 0.82, 0.44], [0.9, 0.82, 0.44], 0.12, 7);
    // The weaver's bench.
    m.set(RC.loom).box(-0.6, 0.42, 0.7, 0.6, 0.5, 1.05);
    for (const sx of [-0.5, 0.5]) m.box(sx - 0.05, -0.15, 0.74, sx + 0.05, 0.42, 1.01);
    m.pop();
  });
  // A drying line between two poles with coloured cloths.
  const ax = 1.05;
  const az = -2.75;
  const bx = 3.15;
  const bz = -1.0;
  for (const [x, z] of [
    [ax, az],
    [bx, bz],
  ] as const) {
    m.point(x, z, () => post(m, x, z, 2.1, 0.07, RC.loom));
  }
  m.span(ax, az, bx, bz, () => {
    m.set(RC.rope);
    line(m, [ax, 2.0, az], [bx, 2.0, bz], 0.1, 0.035);
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    const ux = dx / len;
    const uz = dz / len;
    const nrm: P3 = [-uz, 0, ux];
    for (let i = 0; i < 3; i++) {
      const f0 = 0.16 + i * 0.25;
      const f1 = f0 + 0.2;
      const sag = (f: number): number => 2.0 - 0.1 * (1 - Math.abs(2 * f - 1)) - 0.03;
      const low = 0.75 + (i % 2) * 0.22;
      m.set(SILKS[i]!).panel(
        [ax + dx * f0, sag(f0), az + dz * f0],
        [ax + dx * f1, sag(f1), az + dz * f1],
        [ax + dx * f1 + nrm[0] * 0.04, low, az + dz * f1 + nrm[2] * 0.04],
        [ax + dx * f0 + nrm[0] * 0.04, low + 0.06, az + dz * f0 + nrm[2] * 0.04],
        nrm,
      );
    }
  });
  // Wrapped bales: three below, two on top.
  m.point(1.55, 1.45, () => {
    for (let i = 0; i < 3; i++) bale(m, 1.55 + (i - 1) * 0.9 * Math.cos(0.5), -0.06, 1.45 - (i - 1) * 0.9 * Math.sin(0.5), SILKS[i % SILKS.length]!, 0.5 + (i - 1) * 0.06);
    for (let i = 0; i < 2; i++) bale(m, 1.55 + (i - 0.5) * 0.9 * Math.cos(0.5), 0.45, 1.45 - (i - 0.5) * 0.9 * Math.sin(0.5), SILKS[(i + 3) % SILKS.length]!, 0.45 + i * 0.1);
  });
  // Bolts of cloth on a low rack.
  m.point(-1.25, 1.55, () => {
    m.push().move(-1.25, 0, 1.55).turn(-0.3);
    m.set(RC.loom);
    for (const sx of [-0.7, 0.7]) {
      m.beam([sx, -0.15, -0.3], [sx, 0.48, -0.3], 0.07);
      m.beam([sx, -0.15, 0.3], [sx, 0.48, 0.3], 0.07);
      m.box(sx - 0.05, 0.44, -0.42, sx + 0.05, 0.5, 0.42);
    }
    const bolts = [-0.26, 0.62, 0, 0.62, 0.26, 0.62, -0.13, 0.84];
    for (let i = 0; i < 4; i++) {
      const z = bolts[i * 2]!;
      const y = bolts[i * 2 + 1]!;
      m.set(SILKS[(i + 1) % SILKS.length]!).rod([-0.82, y, z], [0.82, y, z], 0.12, 7);
      m.set(RC.loom).rod([-0.88, y, z], [0.88, y, z], 0.04, 5);
    }
    m.pop();
  });
  // A basket of cocoons and the mulberry tree whose leaves feed the worms.
  basket(m, 0.05, -0.35, 0.34, RC.ivory);
  m.point(-2.95, 0.45, () => {
    yardTree(m, -2.95, 0.45, 3.1, RC.mulberry, RC.loom);
  });
}

// ---------------------------------------------------------------------------------------------
// Gems.
// ---------------------------------------------------------------------------------------------

/** A crystal cluster: [dx, dy, dz, dirx, diry, dirz, len, radius] per crystal, about a base point. */
type Cluster = readonly (readonly [number, number, number, number, number, number, number, number])[];

const BIG: Cluster = [
  [0, 0, 0, 0.05, 1, 0.05, 1.45, 0.21],
  [0.18, -0.05, 0.1, 0.55, 1, 0.25, 1.0, 0.16],
  [-0.2, -0.05, 0.05, -0.6, 1, 0.15, 0.95, 0.15],
  [0.05, -0.05, -0.2, 0.1, 1, -0.6, 0.85, 0.14],
  [-0.08, -0.05, 0.22, -0.15, 1, 0.65, 0.7, 0.12],
];
const SMALL: Cluster = [
  [0, 0, 0, 0.1, 1, 0, 0.85, 0.15],
  [0.16, 0, 0.06, 0.7, 1, 0.2, 0.6, 0.11],
  [-0.14, 0, 0.08, -0.6, 1, 0.3, 0.55, 0.1],
  [0.02, 0, -0.16, 0.05, 1, -0.7, 0.5, 0.1],
];

/** Crystals of a cluster at (x, y, z), turned by `a`; glints at the tips of the `glints` longest. */
function cluster(m: RareMesher, c: Cluster, x: number, y: number, z: number, a: number, k: number, col: RGB, ax: number, az: number, glints: number): void {
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const tip = tone(col, 1.25);
  for (let i = 0; i < c.length; i++) {
    const [dx, dy, dz, ex, ey, ez, len, r] = c[i]!;
    const base: P3 = [x + (ca * dx + sa * dz) * k, y + dy * k, z + (-sa * dx + ca * dz) * k];
    const dir: P3 = [ca * ex + sa * ez, ey, -sa * ex + ca * ez];
    const t = crystal(m, base, dir, len * k, r * k, col, tip);
    if (i < glints) m.glint(t[0], t[1], t[2], ax, az);
  }
}

export function gems(m: RareMesher): void {
  m.jitter = 0.07;
  m.drape(() => {
    discPatch(m, 0, 0, PATCH_RADIUS, mix(RC.scree, RC.trampled, 0.3), 41, 0.04);
    discPatch(m, -0.4, -0.6, 2.6, tone(RC.scree, 0.92), 42, 0.07, 12);
  });
  // The outcrop: a big rock with amethyst on top, a smaller one with emeralds beside it.
  m.point(-0.55, -0.85, () => {
    lump(m, -0.55, -0.85, 1.85, 1.45, RC.rock, 5, 8, 0.42);
    m.set(RC.rockDark).tbox(-1.6, -0.2, -1.9, 0.9, 0.7, 0.7, 0.8);
    cluster(m, BIG, -0.5, 1.3, -0.8, 0.3, 1, RC.amethyst, -0.55, -0.85, 3);
    cluster(m, SMALL, 0.35, 0.7, -0.15, 1.2, 0.8, tone(RC.amethyst, 0.9), -0.55, -0.85, 1);
  });
  m.point(1.45, -1.6, () => {
    lump(m, 1.45, -1.6, 1.15, 0.95, RC.rockDark, 9, 7, 0.4);
    cluster(m, SMALL, 1.35, 0.82, -1.55, 2.2, 1.05, RC.emerald, 1.45, -1.6, 1);
  });
  m.point(-2.35, 0.65, () => {
    lump(m, -2.35, 0.65, 0.95, 0.7, tone(RC.rock, 1.06), 13, 7, 0.4);
    cluster(m, SMALL, -2.25, 0.55, 0.6, 0.7, 0.85, RC.sapphire, -2.35, 0.65, 1);
  });
  // Crystals breaking out of the ground in front.
  m.point(-0.95, 1.05, () => cluster(m, SMALL, -0.95, -0.05, 1.05, 2.9, 1.1, RC.sapphire, -0.95, 1.05, 1));
  m.point(1.85, 1.2, () => {
    lump(m, 1.85, 1.2, 0.6, 0.38, RC.rockDark, 17, 6, 0.45);
    cluster(m, SMALL, 1.9, 0.25, 1.15, 4.1, 0.75, RC.ruby, 1.85, 1.2, 1);
  });
  // Loose stones, a pickaxe and a basket of cut stones.
  for (let i = 0; i < 6; i++) {
    const a = i * 2.4 + 0.3;
    const r = 2.4 + (i % 3) * 0.45;
    const x = Math.sin(a) * r;
    const z = Math.cos(a) * r;
    m.point(x, z, () => lump(m, x, z, 0.22 + (i % 2) * 0.1, 0.2 + (i % 3) * 0.06, i % 2 === 0 ? RC.rock : RC.rockDark, 23 + i, 5, 0.5));
  }
  m.point(0.65, 1.7, () => {
    m.set(RC.loom).beam([0.2, 0.08, 1.9], [1.1, 0.08, 1.5], 0.07);
    m.set(COMMON.black).tbox(1.12, 0.02, 1.49, 0.1, 0.12, 0.62, Math.atan2(0.9, -0.4) + Math.PI / 2);
  });
  basket(m, -0.25, 2.35, 0.32, RC.rockDark);
  m.point(-0.25, 2.35, () => {
    const cols = [RC.amethyst, RC.ruby, RC.emerald, RC.sapphire];
    for (let i = 0; i < 5; i++) {
      const a = i * 1.9;
      m.set(cols[i % cols.length]!).tbox(-0.25 + Math.sin(a) * 0.14, 0.4, 2.35 + Math.cos(a) * 0.14, 0.11, 0.09, 0.11, a);
    }
  });
}

// ---------------------------------------------------------------------------------------------
// Wine.
// ---------------------------------------------------------------------------------------------

/** One vine at (x, z) on a row along x: trunk, arms along the wire, leaves and hanging grapes. */
function vine(m: RareMesher, x: number, z: number, w: number, i: number): void {
  m.point(x, z, () => {
    m.set(RC.vineWood).beam([x, -0.15, z], [x + 0.05, 0.9, z + 0.03], 0.09);
    for (let k = 0; k < 3; k++) {
      const u = x + (k - 1) * w * 0.34;
      const h = 0.5 + ((i + k) % 3) * 0.08;
      m.set(k % 2 === 0 ? RC.vineLeaf : RC.vineLeafDark).tbox(u, 0.88, z + ((i + k) % 2 === 0 ? 0.04 : -0.04), w * 0.4, h, 0.42, (k - 1) * 0.15);
    }
    m.set(RC.grape);
    m.cyl(x - 0.2, z + 0.22, 0.62, 0.9, 0.0, 0.09, 5, true);
    m.cyl(x + 0.18, z - 0.22, 0.6, 0.88, 0.0, 0.085, 5, true);
  });
}

export function wine(m: RareMesher): void {
  m.jitter = 0.06;
  m.drape(() => {
    discPatch(m, 0, 0, PATCH_RADIUS, mix(RC.vineSoil, RC.meadow, 0.4), 51, 0.04);
    for (const z of [-2.4, -1.0, 0.4]) rectPatch(m, -2.9, z - 0.35, 2.9, z + 0.35, 0.07, RC.vineSoil, 1.2);
  });
  // Three rows of vines on posts and wires.
  let i = 0;
  for (const z of [-2.4, -1.0, 0.4]) {
    const half = Math.min(2.7, Math.sqrt(3.9 * 3.9 - z * z) - 0.45);
    for (const x of [-half, half]) m.point(x, z, () => post(m, x, z, 1.55, 0.065, RC.post));
    m.span(-half, z, half, z, () => {
      m.set(tone(RC.post, 0.7));
      line(m, [-half, 0.92, z], [half, 0.92, z], 0.02, 0.025);
      line(m, [-half, 1.42, z], [half, 1.42, z], 0.03, 0.025);
    });
    const n = Math.max(2, Math.round((half * 2) / 0.95) - 1);
    const w = (half * 2) / (n + 1);
    for (let k = 1; k <= n; k++) vine(m, -half + k * w, z, w, i++);
  }
  // Barrels lying on a cradle, standing barrels, jars and a basket of grapes.
  m.point(-0.6, 2.45, () => {
    m.set(RC.stallTimber);
    for (const dz of [-0.36, 0.36]) m.box(-1.95, -0.1, 2.45 + dz - 0.08, 0.75, 0.16, 2.45 + dz + 0.08);
    for (let k = 0; k < 3; k++) {
      const x = -1.4 + k * 0.8;
      m.set(WARM.wood).rod([x, 0.5, 1.95], [x, 0.5, 2.95], 0.36, 9);
      m.set(tone(WARM.wood, 1.05)).rod([x, 0.5, 2.1], [x, 0.5, 2.8], 0.39, 9, false);
      m.set(WARM.metal);
      for (const dz of [2.02, 2.88]) m.rod([x, 0.5, dz - 0.03], [x, 0.5, dz + 0.03], 0.375, 9, false);
      m.set(tone(WARM.wood, 0.75)).rod([x, 0.5, 2.95], [x, 0.5, 2.97], 0.08, 6);
    }
  });
  kitProp(m, 1.35, 2.15, () => barrel(m, WARM, 1.35, 2.15, 0.36, 1.0));
  kitProp(m, 1.95, 2.65, () => barrel(m, WARM, 1.95, 2.65, 0.32, 0.9));
  jar(m, -2.55, 1.85, 0.95, RC.terracotta);
  jar(m, -2.95, 1.25, 0.8, tone(RC.terracotta, 0.9));
  basket(m, 0.75, 1.45, 0.34, RC.grape);
}

// ---------------------------------------------------------------------------------------------
// Salt.
// ---------------------------------------------------------------------------------------------

/** A low earth bund from (x0, z0) to (x1, z1), split so it can follow the ground. Inside a drape. */
function bund(m: RareMesher, x0: number, z0: number, x1: number, z1: number): void {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const n = Math.max(1, Math.ceil(len / 1.2));
  const a = Math.atan2(x1 - x0, z1 - z0);
  m.set(RC.saltBund);
  for (let k = 0; k < n; k++) {
    const f = (k + 0.5) / n;
    m.tbox(x0 + (x1 - x0) * f, -0.08, z0 + (z1 - z0) * f, 0.24, 0.26, len / n + 0.24, a);
  }
}

export function salt(m: RareMesher): void {
  m.jitter = 0.05;
  const cols = 3;
  const rows = 2;
  const pw = 1.45;
  const pd = 1.3;
  const gap = 0.22;
  const x0 = -3.0;
  const z0 = -2.25;
  const x1 = x0 + cols * pw + (cols + 1) * gap;
  const z1 = z0 + rows * pd + (rows + 1) * gap;
  m.drape(() => {
    discPatch(m, 0, 0, PATCH_RADIUS, mix(RC.saltFlat, RC.trampled, 0.3), 61, 0.04);
    // The pans: white crust in most, brine in two.
    for (let i = 0; i < cols; i++) {
      for (let k = 0; k < rows; k++) {
        const px = x0 + gap + i * (pw + gap);
        const pz = z0 + gap + k * (pd + gap);
        const brine = (i + k * 2) % 4 === 1;
        rectPatch(m, px, pz, px + pw, pz + pd, 0.1, brine ? RC.brine : (i + k) % 2 === 0 ? RC.saltWhite : RC.saltCrust, 0.75);
      }
    }
    // Bunds round and between the pans.
    for (let i = 0; i <= cols; i++) {
      const x = x0 + gap / 2 + i * (pw + gap);
      bund(m, x, z0, x, z1);
    }
    for (let k = 0; k <= rows; k++) {
      const z = z0 + gap / 2 + k * (pd + gap);
      bund(m, x0, z, x1, z);
    }
  });
  // Salt cones beside the pans.
  const cones: readonly (readonly [number, number, number, number])[] = [
    [3.0, -1.7, 0.62, 0.95],
    [3.25, -0.35, 0.7, 1.1],
    [2.85, 0.9, 0.55, 0.8],
    [3.3, 1.75, 0.42, 0.6],
  ];
  for (let i = 0; i < cones.length; i++) {
    const [x, z, r, h] = cones[i]!;
    m.point(x, z, () => {
      m.set(RC.saltWhite).cyl(x, z, -0.12, h * 0.45, r, r * 0.62, 9, false);
      m.set(tone(RC.saltWhite, 0.96)).cyl(x, z, h * 0.45, h, r * 0.62, 0.04, 9, true);
    });
  }
  // Sacks of salt, a basket and a rake across a bund.
  const white = tone(COMMON.canvas, 1.08);
  kitProp(m, -2.1, 1.75, () => sack(m, -2.1, 1.75, 0.3, white));
  kitProp(m, -1.45, 2.05, () => sack(m, -1.45, 2.05, -0.4, white));
  kitProp(m, -1.85, 2.45, () => sack(m, -1.85, 2.45, 1.1, tone(white, 0.94)));
  basket(m, 0.35, 1.75, 0.34, RC.saltWhite);
  const rz = z0 + gap / 2 + rows * (pd + gap);
  m.span(-1.5, rz, 0.65, rz, () => {
    m.set(RC.stallWood).beam([-1.5, 0.22, rz - 0.02], [0.5, 0.22, rz + 0.04], 0.06);
    m.set(RC.stallTimber).tbox(0.56, 0.16, rz + 0.04, 0.1, 0.08, 0.62, 0);
  });
  // Two crates of salt blocks.
  m.point(1.65, 2.4, () => {
    m.push().move(0, -PAD_Y - 0.03, 0);
    crate(m, WARM, 1.35, 0, 2.3, 0.6, 0.2);
    crate(m, WARM, 1.95, 0, 2.5, 0.55, -0.2);
    m.pop();
    m.set(RC.saltWhite);
    for (let i = 0; i < 3; i++) m.tbox(1.24 + i * 0.12, 0.47, 2.3, 0.1, 0.12, 0.3, 0.2);
  });
}
