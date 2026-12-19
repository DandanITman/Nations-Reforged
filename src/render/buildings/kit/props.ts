// Yard props: log piles, planks, crates, barrels, sacks, carts, wheels, hay, troughs, fences, weapon
// racks, training dummies, targets, market stalls, cranes, mine headframes, spoil heaps, scarecrows,
// shadufs and lanterns. Everything here is on the prop layer (hidden early in strategic zoom).

import type { RGB } from '../../world/palette';
import { Layer, type Mesher, type P3 } from './Mesher';
import { PAD_Y } from './parts';
import { COMMON, tone, type Style } from './style';

/** Run `fn` on the prop layer inside a frame at (x, z) turned by `rot`. */
function at(m: Mesher, x: number, z: number, rot: number, fn: () => void): void {
  const l = m.layer;
  m.layer = Layer.Prop;
  m.push().move(x, 0, z).turn(rot);
  fn();
  m.pop();
  m.layer = l;
}

/** A tunic and striped linen on a sagging line. The rope and pegs stay still.
 * Shared panel edges carry the same wind weights all the way to the hem. */
export function clothesline(m: Mesher, s: Style, x: number, y: number, z: number, width: number, rot = 0): void {
  at(m, x, z, rot, () => {
    m.move(0, y, 0);
    const half = width / 2;
    const height = (u: number) => 1.64 + .12 * Math.abs(u / half);
    for (const end of [-half, half]) {
      m.set(s.timber).block(end, 0, 0, .085, 1.86, .085);
      m.set(COMMON.rope).beam([end, height(end), 0], [0, height(0), 0], .036);
    }
    for (const u of [-.79, -.17, .16, .79]) {
      m.set(s.fresh).block(u * half, height(u * half) - .064, 0, .048, .13, .061);
    }
    const [nx, nz] = m.axisZ();
    const wind = Math.abs(nz) > Math.abs(nx) ? 1 : -1;
    const sway = m.sway;
    m.sway = (u, v) => wind * Math.max(0, height(u) - v) * (u < 0 ? .52 : .73);
    const pt = (u: number, drop: number): P3 =>
      [u * half, height(u * half) - drop, Math.sin(drop * 5 + u * 4) * drop * .065];
    function strip(a: number, b: number, top: number, bottom: number): void {
      m.panel(pt(a, top), pt(b, top), pt(b, bottom), pt(a, bottom), [0, 0, 1]);
    }
    const japan = s.nation === 'japan';
    const sleeve = japan ? .42 : .25;
    m.set(japan ? s.accent : COMMON.white);
    strip(-.85, -.69, 0, sleeve);
    strip(-.69, -.26, 0, sleeve);
    strip(-.26, -.1, 0, sleeve);
    strip(-.69, -.26, sleeve, .69);
    m.set(japan ? COMMON.white : s.accent);
    strip(.10, .85, 0, .64);
    strip(.10, .85, .72, .83);
    m.set(japan ? COMMON.waterDeep : s.cloth);
    strip(.10, .85, .64, .72);
    m.sway = sway;
  });
}

/** A reading table with an open scroll, ink pot and two rolled manuscripts. */
export function readingTable(m: Mesher, s: Style, x: number, z: number, rot: number): void {
  at(m, x, z, rot, () => {
    m.move(0, PAD_Y, 0);
    m.set(s.timber);
    for (const side of [-1, 1]) m.block(.67 * side, 0, 0, .14, .84, .76);
    m.block(0, .28, 0, 1.26, .12, .14);
    m.set(s.wood).block(0, .84, 0, 1.87, .14, .99);
    m.set(COMMON.white).block(-.12, .98, 0, .98, .03, .72);
    for (const side of [-1, 1]) {
      const u = -.12 + side * .49;
      m.set(s.cloth).rod([u, 1.075, -.4], [u, 1.075, .4], .10, 8);
      const v = .71 + side * .113;
      m.set(side > 0 ? s.accent : COMMON.canvas).rod([v, 1.09, -.4], [v, 1.09, .4], .10, 8);
      m.set(COMMON.gold).rod([v, 1.09, -.06], [v, 1.09, .06], .11, 8, false);
    }
    m.set(COMMON.charred).cyl(-.82, .28, .98, 1.21, .09, .075, 6);
    m.set(s.fresh).beam([-.82, 1.19, .28], [-.9, 1.55, .14], .044);
  });
}

/** A log with bark sides and fresh-cut ends, from a to b. */
function log(m: Mesher, s: Style, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number): void {
  m.set(s.wood).rod([ax, ay, az], [bx, by, bz], r, 6, false);
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const l = Math.hypot(dx, dy, dz) || 1;
  const e = 0.03 / l;
  m.set(s.fresh);
  m.rod([ax - dx * e, ay - dy * e, az - dz * e], [ax, ay, az], r * 0.96, 6);
  m.rod([bx, by, bz], [bx + dx * e, by + dy * e, bz + dz * e], r * 0.96, 6);
}

/** A stack of logs lying along local x: `rows` rows, `len` long. */
export function logPile(m: Mesher, s: Style, x: number, z: number, len: number, rows: number, rot: number, r = 0.22): void {
  at(m, x, z, rot, () => {
    for (let row = 0; row < rows; row++) {
      const n = rows - row + 1;
      const y = PAD_Y + r + row * r * 1.72;
      for (let i = 0; i < n; i++) {
        const zz = (i - (n - 1) / 2) * r * 2.02;
        const off = ((i * 7 + row * 3) % 5) * 0.06 - 0.12;
        log(m, s, -len / 2 + off, y, zz, len / 2 + off, y, zz, r);
      }
    }
    // Stakes hold the pile.
    m.set(s.timber);
    const hw = ((rows + 1) * r * 2.02) / 2 + 0.08;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.block((sx * len) / 3, PAD_Y, sz * hw, 0.1, rows * r * 1.8 + 0.2, 0.1);
  });
}

/** A stack of sawn planks or beams. */
export function plankStack(m: Mesher, s: Style, x: number, z: number, w: number, d: number, layers: number, rot: number): void {
  at(m, x, z, rot, () => {
    for (let k = 0; k < layers; k++) {
      m.set(k % 2 === 0 ? s.fresh : tone(s.fresh, 0.9));
      const y = PAD_Y + 0.08 + k * 0.16;
      const n = Math.max(2, Math.round(d / 0.32));
      for (let i = 0; i < n; i++) {
        const zz = -d / 2 + (i + 0.5) * (d / n);
        m.box(-w / 2, y, zz - d / n / 2 + 0.02, w / 2, y + 0.14, zz + d / n / 2 - 0.02);
      }
    }
    m.set(s.timber).box(-w / 2 + 0.3, PAD_Y, -d / 2, -w / 2 + 0.45, PAD_Y + 0.08, d / 2);
    m.box(w / 2 - 0.45, PAD_Y, -d / 2, w / 2 - 0.3, PAD_Y + 0.08, d / 2);
  });
}

/** A chopping block with an axe in it. */
export function chopBlock(m: Mesher, s: Style, x: number, z: number): void {
  at(m, x, z, 0.4, () => {
    m.set(s.wood).cyl(0, 0, PAD_Y - 0.05, PAD_Y + 0.55, 0.32, 0.3, 7, false);
    m.set(s.fresh).cyl(0, 0, PAD_Y + 0.55, PAD_Y + 0.57, 0.3, 0.3, 7, true);
    m.set(s.timber).beam([0.05, PAD_Y + 0.6, 0], [0.45, PAD_Y + 1.15, 0.1], 0.06);
    m.set(s.metal).box(-0.12, PAD_Y + 0.5, -0.03, 0.12, PAD_Y + 0.72, 0.03);
  });
}

/** A sawhorse with a log on it. */
export function sawhorse(m: Mesher, s: Style, x: number, z: number, rot: number): void {
  at(m, x, z, rot, () => {
    m.set(s.timber);
    for (const sx of [-0.6, 0.6]) {
      m.beam([sx, PAD_Y, -0.35], [sx, PAD_Y + 0.8, 0], 0.08);
      m.beam([sx, PAD_Y, 0.35], [sx, PAD_Y + 0.8, 0], 0.08);
    }
    m.box(-0.8, PAD_Y + 0.75, -0.06, 0.8, PAD_Y + 0.85, 0.06);
    log(m, s, -1.1, PAD_Y + 1.05, 0, 1.1, PAD_Y + 1.05, 0, 0.18);
  });
}

/** A wooden crate (centre x, z; standing on y). */
export function crate(m: Mesher, s: Style, x: number, y: number, z: number, size: number, rot: number): void {
  at(m, x, z, rot, () => {
    m.set(s.fresh).block(0, y, 0, size, size, size);
    m.set(tone(s.fresh, 0.75));
    m.box(-size / 2 - 0.01, y + size * 0.42, -size / 2 - 0.01, size / 2 + 0.01, y + size * 0.58, size / 2 + 0.01);
  });
}

/** A barrel. */
export function barrel(m: Mesher, s: Style, x: number, z: number, r = 0.32, h = 0.9): void {
  at(m, x, z, 0, () => {
    m.set(s.wood);
    m.cyl(0, 0, PAD_Y, PAD_Y + h * 0.5, r * 0.88, r, 8, false);
    m.cyl(0, 0, PAD_Y + h * 0.5, PAD_Y + h, r, r * 0.88, 8, true);
    m.set(s.metal).cyl(0, 0, PAD_Y + h * 0.18, PAD_Y + h * 0.26, r * 0.97, r * 0.99, 8, false);
    m.cyl(0, 0, PAD_Y + h * 0.74, PAD_Y + h * 0.82, r * 0.99, r * 0.97, 8, false);
  });
}

/** A grain sack. */
export function sack(m: Mesher, x: number, z: number, rot: number, col: RGB = COMMON.canvas): void {
  at(m, x, z, rot, () => {
    m.set(col).frustum(0, 0, PAD_Y, PAD_Y + 0.5, 0.5, 0.36, 0.38, 0.26);
    m.set(tone(col, 0.85)).cyl(0, 0, PAD_Y + 0.5, PAD_Y + 0.62, 0.12, 0.05, 5);
  });
}

/** A wheel standing in the local x = 0 plane (axle along x), centre at height r. */
export function wheel(m: Mesher, s: Style, x: number, z: number, r: number, rot: number, y = PAD_Y + r): void {
  at(m, x, z, rot, () => {
    m.set(s.wood).rod([-0.06, y, 0], [0.06, y, 0], r, 10);
    m.set(s.timber).rod([-0.1, y, 0], [0.1, y, 0], r * 0.25, 6);
  });
}

/** A two-wheeled cart, shafts toward local +z. */
export function cart(m: Mesher, s: Style, x: number, z: number, rot: number, load: RGB | null = null): void {
  at(m, x, z, rot, () => {
    m.set(s.wood).box(-0.7, PAD_Y + 0.6, -1.0, 0.7, PAD_Y + 0.75, 1.0);
    m.set(s.timber);
    m.box(-0.72, PAD_Y + 0.75, -1.0, -0.62, PAD_Y + 1.1, 1.0);
    m.box(0.62, PAD_Y + 0.75, -1.0, 0.72, PAD_Y + 1.1, 1.0);
    m.box(-0.72, PAD_Y + 0.75, -1.0, 0.72, PAD_Y + 1.1, -0.9);
    m.beam([-0.5, PAD_Y + 0.65, 0.9], [-0.45, PAD_Y + 0.15, 2.2], 0.08);
    m.beam([0.5, PAD_Y + 0.65, 0.9], [0.45, PAD_Y + 0.15, 2.2], 0.08);
    if (load) m.set(load).frustum(0, 0, PAD_Y + 0.75, PAD_Y + 1.25, 1.2, 1.8, 0.8, 1.3);
  });
  wheel(m, s, x + Math.cos(rot) * 0.85, z - Math.sin(rot) * 0.85, 0.5, rot);
  wheel(m, s, x - Math.cos(rot) * 0.85, z + Math.sin(rot) * 0.85, 0.5, rot);
}

/** A hay bale: square (box) or round. */
export function hayBale(m: Mesher, x: number, z: number, rot: number, round = false, y = PAD_Y): void {
  at(m, x, z, rot, () => {
    if (round) {
      m.set(COMMON.hay).rod([-0.55, y + 0.6, 0], [0.55, y + 0.6, 0], 0.6, 8);
    } else {
      m.set(COMMON.hay).box(-0.55, y, -0.35, 0.55, y + 0.5, 0.35);
      m.set(tone(COMMON.hay, 0.8)).box(-0.2, y, -0.36, -0.15, y + 0.51, 0.36);
      m.box(0.15, y, -0.36, 0.2, y + 0.51, 0.36);
    }
  });
}

/** A water trough along local x. */
export function trough(m: Mesher, s: Style, x: number, z: number, len: number, rot: number): void {
  at(m, x, z, rot, () => {
    m.set(s.era >= 3 ? s.stone : s.wood).box(-len / 2, PAD_Y, -0.35, len / 2, PAD_Y + 0.55, 0.35);
    m.set(COMMON.water).box(-len / 2 + 0.08, PAD_Y + 0.4, -0.27, len / 2 - 0.08, PAD_Y + 0.5, 0.27);
  });
}

export type FenceKind = 'wattle' | 'rail' | 'stone' | 'wire' | 'palisade' | 'hedge' | 'bund';

/** A fence through the points (x, z pairs). */
export function fence(m: Mesher, s: Style, pts: readonly number[], kind: FenceKind, h = 1.0): void {
  const l = m.layer;
  m.layer = Layer.Prop;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const ax = pts[i]!;
    const az = pts[i + 1]!;
    const bx = pts[i + 2]!;
    const bz = pts[i + 3]!;
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.05) continue;
    const ux = (bx - ax) / len;
    const uz = (bz - az) / len;
    const a = Math.atan2(ux, uz);
    switch (kind) {
      case 'stone':
      case 'hedge':
      case 'bund': {
        const col = kind === 'stone' ? s.stone : kind === 'hedge' ? COMMON.leafDark : COMMON.soilLight;
        const hh = kind === 'bund' ? 0.3 : h;
        const wd = kind === 'hedge' ? 0.7 : kind === 'bund' ? 0.5 : 0.5;
        m.set(col).tbox((ax + bx) / 2, PAD_Y - 0.3, (az + bz) / 2, wd, hh + 0.3, len + wd * 0.5, a);
        break;
      }
      case 'palisade': {
        m.set(s.timber);
        const n = Math.max(1, Math.round(len / 0.32));
        for (let k = 0; k < n; k++) {
          const f = (k + 0.5) / n;
          const px = ax + (bx - ax) * f;
          const pz = az + (bz - az) * f;
          const ph = h + ((k * 37) % 5) * 0.06;
          m.cyl(px, pz, PAD_Y - 0.3, PAD_Y + ph, 0.15, 0.15, 5, false);
          m.cyl(px, pz, PAD_Y + ph, PAD_Y + ph + 0.25, 0.15, 0, 5, false);
        }
        break;
      }
      default: {
        // Posts and rails (wattle panels between posts for 'wattle').
        const n = Math.max(1, Math.round(len / 2));
        m.set(s.timber);
        for (let k = 0; k <= n; k++) {
          const f = k / n;
          m.block(ax + (bx - ax) * f, PAD_Y - 0.2, az + (bz - az) * f, 0.12, h + 0.25, 0.12);
        }
        if (kind === 'wattle') {
          m.set(tone(s.wood, 1.15)).tbox((ax + bx) / 2, PAD_Y + 0.1, (az + bz) / 2, 0.08, h * 0.8, len, a);
        } else if (kind === 'wire') {
          m.set(s.metal);
          for (const y of [0.4, 0.8]) m.tbox((ax + bx) / 2, PAD_Y + y * h, (az + bz) / 2, 0.03, 0.03, len, a);
        } else {
          m.set(s.wood);
          for (const y of [0.45, 0.85]) m.tbox((ax + bx) / 2, PAD_Y + y * h - 0.05, (az + bz) / 2, 0.08, 0.1, len, a);
        }
      }
    }
  }
  m.layer = l;
}

/** A weapon rack with spears (or muskets) leaning on a rail, along local x. */
export function weaponRack(m: Mesher, s: Style, x: number, z: number, len: number, rot: number): void {
  at(m, x, z, rot, () => {
    m.set(s.timber);
    m.block(-len / 2, PAD_Y, 0, 0.1, 1.5, 0.1);
    m.block(len / 2, PAD_Y, 0, 0.1, 1.5, 0.1);
    m.box(-len / 2, PAD_Y + 1.3, -0.05, len / 2, PAD_Y + 1.4, 0.05);
    m.box(-len / 2, PAD_Y + 0.3, -0.05, len / 2, PAD_Y + 0.38, 0.05);
    const n = Math.max(2, Math.round(len / 0.32));
    for (let i = 0; i < n; i++) {
      const u = -len / 2 + 0.2 + (i * (len - 0.4)) / (n - 1);
      if (s.era >= 3) {
        m.set(s.wood).beam([u, PAD_Y + 0.05, 0.3], [u + 0.05, PAD_Y + 1.5, 0.02], 0.06);
        m.set(s.metal).beam([u + 0.05, PAD_Y + 1.5, 0.02], [u + 0.06, PAD_Y + 1.85, -0.02], 0.03);
      } else {
        m.set(s.wood).beam([u, PAD_Y + 0.05, 0.35], [u + 0.08, PAD_Y + 2.2, -0.12], 0.05);
        m.set(s.era === 1 ? COMMON.oreGrey : s.metal).beam([u + 0.08, PAD_Y + 2.2, -0.12], [u + 0.09, PAD_Y + 2.5, -0.17], 0.08);
      }
    }
  });
}

/** A training dummy: a post with a straw body and arms (or a target board in era 4). */
export function dummy(m: Mesher, s: Style, x: number, z: number, rot: number): void {
  at(m, x, z, rot, () => {
    m.set(s.timber).block(0, PAD_Y - 0.2, 0, 0.12, 1.9, 0.12);
    if (s.era === 4) {
      m.set(COMMON.canvas).box(-0.35, PAD_Y + 0.9, 0.06, 0.35, PAD_Y + 1.75, 0.12);
      m.set(COMMON.black).box(-0.15, PAD_Y + 1.35, 0.11, 0.15, PAD_Y + 1.6, 0.14);
      return;
    }
    m.set(COMMON.straw).cyl(0, 0, PAD_Y + 0.8, PAD_Y + 1.5, 0.26, 0.22, 6);
    m.cyl(0, 0, PAD_Y + 1.5, PAD_Y + 1.85, 0.16, 0.12, 6);
    m.set(s.timber).box(-0.55, PAD_Y + 1.32, -0.05, 0.55, PAD_Y + 1.42, 0.05);
  });
}

/** An archery target on a stand, facing local +z. */
export function target(m: Mesher, s: Style, x: number, z: number, rot: number): void {
  at(m, x, z, rot, () => {
    m.set(s.timber);
    m.beam([-0.4, PAD_Y, -0.3], [-0.3, PAD_Y + 1.4, 0], 0.07);
    m.beam([0.4, PAD_Y, -0.3], [0.3, PAD_Y + 1.4, 0], 0.07);
    m.set(COMMON.straw).rod([0, PAD_Y + 1.0, -0.05], [0, PAD_Y + 1.0, 0.12], 0.5, 10);
    m.set(COMMON.white).rod([0, PAD_Y + 1.0, 0.12], [0, PAD_Y + 1.0, 0.14], 0.36, 10);
    m.set(COMMON.vermilion).rod([0, PAD_Y + 1.0, 0.14], [0, PAD_Y + 1.0, 0.16], 0.18, 8);
    // Leave a pair of fletched practice arrows in the straw.
    if (s.era <= 2) for (const side of [-1, 1]) {
      const u = side * .13, y = PAD_Y + 1 + side * .09;
      m.set(s.wood).beam([u, y, .1], [u * 1.5, y + .11, .85], .039);
      m.set(side < 0 ? COMMON.white : s.accent);
      m.panel([u * 1.4, y + .14, .67], [u * 1.5, y + .19, .85],
        [u * 1.5, y + .035, .85], [u * 1.4, y + .015, .67], [1, 0, 0]);
    }
  });
}

/**
 * A market stall facing local +z: counter, posts and a sloping striped awning. Every other stripe is in
 * the owner's colour, so markets read as theirs.
 */
export function stall(m: Mesher, s: Style, x: number, z: number, w: number, d: number, rot: number, goods: readonly RGB[], awning?: readonly [RGB, RGB]): void {
  at(m, x, z, rot, () => {
    const hw = w / 2;
    const hd = d / 2;
    m.set(s.wood).box(-hw + 0.1, PAD_Y, hd - 0.7, hw - 0.1, PAD_Y + 0.9, hd - 0.15);
    m.set(s.timber);
    for (const sx of [-1, 1]) {
      m.block(sx * (hw - 0.1), PAD_Y, hd - 0.1, 0.1, 2.3, 0.1);
      m.block(sx * (hw - 0.1), PAD_Y, -hd + 0.1, 0.1, 2.6, 0.1);
    }
    // Goods on the counter.
    for (let i = 0; i < goods.length; i++) {
      const u = -hw + 0.45 + (i * (w - 0.9)) / Math.max(1, goods.length - 1);
      m.set(goods[i]!).cyl(u, hd - 0.42, PAD_Y + 0.9, PAD_Y + 1.12, 0.2, 0.24, 6);
    }
    // Awning: stripes running front to back.
    const n = Math.max(3, Math.round(w / 0.45));
    for (let i = 0; i < n; i++) {
      const u0 = -hw - 0.1 + ((w + 0.2) * i) / n;
      const u1 = -hw - 0.1 + ((w + 0.2) * (i + 1)) / n;
      if (awning) m.set(awning[i % 2]!);
      else if (i % 2 === 0) m.player(1);
      else m.set(COMMON.canvas);
      m.slab([u0, PAD_Y + 2.15, hd + 0.35], [u1, PAD_Y + 2.15, hd + 0.35], [u1, PAD_Y + 2.7, -hd], [u0, PAD_Y + 2.7, -hd], 0.04, [0, 1, 0.3]);
    }
    // Valance along the front edge.
    (awning ? m.set(awning[0]) : m.player(0.8)).box(-hw - 0.1, PAD_Y + 1.95, hd + 0.3, hw + 0.1, PAD_Y + 2.15, hd + 0.36);
  });
}

/**
 * A crane by era: 1 a timber shear-leg with a hoist, 2 a treadwheel crane, 3 a post crane with a jib,
 * 4 a steel lattice tower crane. The jib points along local +x. Returns its top.
 */
export function crane(m: Mesher, s: Style, x: number, z: number, h: number, rot: number): number {
  let top = PAD_Y + h;
  at(m, x, z, rot, () => {
    const y0 = PAD_Y;
    if (s.era === 4) {
      const col = s.nation === 'japan' ? s.accent : COMMON.gold;
      m.set(tone(s.stone, 0.9)).block(0, y0 - 0.3, 0, 1.6, 0.6, 1.6);
      lattice(m, col, 0, 0, y0 + 0.3, y0 + h, 0.9, 0.9);
      m.set(col);
      m.box(-1.6, y0 + h, -0.3, 3.4, y0 + h + 0.5, 0.3);
      m.beam([-1.5, y0 + h + 0.5, 0], [0, y0 + h + 1.6, 0], 0.1);
      m.beam([3.3, y0 + h + 0.5, 0], [0, y0 + h + 1.6, 0], 0.1);
      m.set(s.stone).box(-1.6, y0 + h - 0.5, -0.4, -0.9, y0 + h, 0.4);
      m.set(COMMON.black).box(2.7, y0 + 1.6, -0.02, 2.75, y0 + h, 0.02);
      m.set(s.metal).block(2.72, y0 + 1.3, 0, 0.3, 0.3, 0.3);
      top = y0 + h + 1.6;
      return;
    }
    if (s.era === 3) {
      m.set(s.timber).block(0, y0 - 0.3, 0, 0.45, h + 0.3, 0.45);
      m.beam([0, y0 + 0.6, 0], [3.0, y0 + h - 0.2, 0], 0.22);
      m.beam([0, y0 + h, 0], [3.0, y0 + h - 0.2, 0], 0.14);
      for (const sz of [-1, 1]) m.beam([0, y0 + h * 0.4, 0], [0, y0, sz * 1.4], 0.16);
      m.set(COMMON.rope).box(2.9, y0 + 1.4, -0.02, 2.95, y0 + h - 0.25, 0.02);
      m.set(s.metal).block(2.92, y0 + 1.1, 0, 0.3, 0.3, 0.3);
      top = y0 + h + 0.1;
      return;
    }
    // Shear legs (two legs leaning together) with a hoist rope.
    m.set(s.timber);
    m.beam([-0.9, y0, -1.0], [0.6, y0 + h, 0], 0.18);
    m.beam([-0.9, y0, 1.0], [0.6, y0 + h, 0], 0.18);
    m.beam([-1.2, y0, 0], [0.6, y0 + h, 0], 0.14);
    m.set(COMMON.rope).box(0.58, y0 + 1.1, -0.02, 0.63, y0 + h, 0.02);
    m.set(s.stone).block(0.6, y0 + 0.5, 0, 0.6, 0.6, 0.6);
    if (s.era === 2) {
      // Treadwheel beside the legs.
      m.set(s.wood).rod([-0.9, y0 + 1.3, -0.55], [-0.9, y0 + 1.3, 0.55], 1.25, 10, false);
      m.set(s.timber).rod([-0.9, y0 + 1.3, -0.6], [-0.9, y0 + 1.3, 0.6], 0.12, 6);
    }
    top = y0 + h + 0.1;
  });
  return top;
}

/** A tapered square lattice of beams from y0 to y1 (steel towers and headframes). */
function lattice(m: Mesher, col: RGB, x: number, z: number, y0: number, y1: number, w0: number, w1: number): void {
  m.set(col);
  const n = Math.max(2, Math.round((y1 - y0) / 1.4));
  const corner = (k: number, t: number): [number, number, number] => {
    const w = (w0 + (w1 - w0) * t) / 2;
    const sx = k === 0 || k === 3 ? -1 : 1;
    const sz = k < 2 ? -1 : 1;
    return [x + sx * w, y0 + (y1 - y0) * t, z + sz * w];
  };
  for (let k = 0; k < 4; k++) m.beam(corner(k, 0), corner(k, 1), 0.14);
  for (let i = 0; i < n; i++) {
    const t0 = i / n;
    const t1 = (i + 1) / n;
    for (let k = 0; k < 4; k++) {
      const k2 = (k + 1) % 4;
      m.beam(corner(k, t1), corner(k2, t1), 0.08);
      m.beam(corner(k, t0), corner(k2, t1), 0.06);
    }
  }
}

/**
 * Mine headframe over a shaft at (x, z) by era: 1 a windlass over a pit, 2 a timber A-frame with a
 * pulley, 3 a timber tower with a sheave wheel, 4 a steel lattice headframe with twin wheels.
 */
export function headframe(m: Mesher, s: Style, x: number, z: number): void {
  const y0 = PAD_Y;
  // The shaft mouth.
  m.set(tone(s.stone, 0.8)).block(x, y0 - 0.2, z, 2.0, 0.42, 2.0);
  m.set(COMMON.black).block(x, y0 - 0.2, z, 1.4, 0.45, 1.4);
  if (s.era === 1) {
    m.set(s.timber);
    m.block(x - 1.0, y0, z, 0.16, 1.5, 0.16);
    m.block(x + 1.0, y0, z, 0.16, 1.5, 0.16);
    m.set(s.wood).rod([x - 1.05, y0 + 1.3, z], [x + 1.05, y0 + 1.3, z], 0.12, 6);
    m.set(s.timber).box(x + 1.05, y0 + 1.0, z - 0.04, x + 1.12, y0 + 1.35, z + 0.04);
    m.set(COMMON.rope).box(x - 0.03, y0 + 0.5, z - 0.03, x + 0.03, y0 + 1.25, z + 0.03);
    m.set(s.wood).cyl(x, z, y0 + 0.3, y0 + 0.6, 0.18, 0.22, 6);
    return;
  }
  if (s.era === 2) {
    m.set(s.timber);
    m.beam([x - 1.1, y0, z - 0.9], [x, y0 + 3.6, z], 0.18);
    m.beam([x + 1.1, y0, z - 0.9], [x, y0 + 3.6, z], 0.18);
    m.beam([x - 1.1, y0, z + 0.9], [x, y0 + 3.6, z], 0.18);
    m.beam([x + 1.1, y0, z + 0.9], [x, y0 + 3.6, z], 0.18);
    m.set(s.wood).rod([x - 0.08, y0 + 3.3, z], [x + 0.08, y0 + 3.3, z], 0.45, 8);
    m.set(COMMON.rope).box(x - 0.03, y0 + 0.4, z + 0.42, x + 0.03, y0 + 3.3, z + 0.48);
    return;
  }
  if (s.era === 3) {
    m.set(s.timber);
    const h = 6.0;
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) m.beam([x + sx * 1.0, y0, z + sz * 1.0], [x + sx * 0.45, y0 + h, z + sz * 0.45], 0.2);
    for (const t of [0.35, 0.7]) {
      const w = 1.0 - 0.55 * t;
      m.box(x - w, y0 + h * t - 0.06, z - w, x + w, y0 + h * t + 0.06, z - w + 0.1);
      m.box(x - w, y0 + h * t - 0.06, z + w - 0.1, x + w, y0 + h * t + 0.06, z + w);
    }
    m.box(x - 0.55, y0 + h, z - 0.55, x + 0.55, y0 + h + 0.2, z + 0.55);
    m.beam([x + 1.0, y0, z + 2.0], [x + 0.2, y0 + h, z + 0.2], 0.2);
    m.set(s.metal).rod([x - 0.06, y0 + h + 0.75, z], [x + 0.06, y0 + h + 0.75, z], 0.75, 10);
    m.set(COMMON.rope).box(x - 0.02, y0 + 0.4, z + 0.72, x + 0.02, y0 + h + 0.6, z + 0.76);
    return;
  }
  const col = s.nation === 'japan' ? s.accent : s.nation === 'egypt' ? tone(s.metal, 1.15) : COMMON.vermilion;
  const h = 7.0;
  lattice(m, col, x, z, y0, y0 + h, 2.0, 1.0);
  m.set(col).beam([x, y0, z + 2.6], [x, y0 + h, z + 0.5], 0.22);
  m.set(s.metal);
  m.rod([x - 0.4, y0 + h + 0.7, z], [x - 0.3, y0 + h + 0.7, z], 0.75, 10);
  m.rod([x + 0.3, y0 + h + 0.7, z], [x + 0.4, y0 + h + 0.7, z], 0.75, 10);
  m.box(x - 0.6, y0 + h, z - 0.6, x + 0.6, y0 + h + 0.15, z + 0.6);
}

/** A heap of spoil or ore: an irregular low cone. */
export function spoilHeap(m: Mesher, x: number, z: number, r: number, h: number, col: RGB, seed: number): void {
  const l = m.layer;
  m.layer = Layer.Prop;
  const jit = m.jitter;
  m.jitter = 0.1;
  const n = 8;
  m.set(col);
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    const r0 = r * (0.8 + 0.25 * Math.sin(seed + i * 2.3));
    const r1 = r * (0.8 + 0.25 * Math.sin(seed + ((i + 1) % n) * 2.3));
    const mid = 0.55;
    const p0: [number, number, number] = [x + Math.sin(a0) * r0, PAD_Y - 0.2, z + Math.cos(a0) * r0];
    const p1: [number, number, number] = [x + Math.sin(a1) * r1, PAD_Y - 0.2, z + Math.cos(a1) * r1];
    const q0: [number, number, number] = [x + Math.sin(a0) * r0 * mid, PAD_Y + h * 0.62, z + Math.cos(a0) * r0 * mid];
    const q1: [number, number, number] = [x + Math.sin(a1) * r1 * mid, PAD_Y + h * 0.62, z + Math.cos(a1) * r1 * mid];
    const am = (a0 + a1) / 2;
    m.quad(p0, p1, q1, q0, [Math.sin(am), 0.6, Math.cos(am)]);
    m.tri(q0, q1, [x, PAD_Y + h, z], [Math.sin(am), 1.5, Math.cos(am)]);
  }
  m.jitter = jit;
  m.layer = l;
}

/** A scarecrow in a shirt of the owner's colour. */
export function scarecrow(m: Mesher, s: Style, x: number, z: number, rot: number): void {
  at(m, x, z, rot, () => {
    m.set(s.timber).block(0, PAD_Y - 0.2, 0, 0.1, 2.1, 0.1);
    m.box(-0.75, PAD_Y + 1.45, -0.04, 0.75, PAD_Y + 1.53, 0.04);
    m.player(0.95).frustum(0, 0, PAD_Y + 0.9, PAD_Y + 1.6, 0.6, 0.32, 0.5, 0.3);
    m.player(0.8).box(-0.72, PAD_Y + 1.4, -0.08, 0.72, PAD_Y + 1.58, 0.08);
    m.set(COMMON.straw).block(0, PAD_Y + 1.6, 0, 0.3, 0.3, 0.28);
    m.set(s.nation === 'japan' ? COMMON.straw2 : s.nation === 'egypt' ? COMMON.canvas : s.timber);
    if (s.nation === 'japan') m.cyl(0, 0, PAD_Y + 1.85, PAD_Y + 2.15, 0.45, 0.02, 8);
    else {
      m.cyl(0, 0, PAD_Y + 1.85, PAD_Y + 1.9, 0.36, 0.36, 8);
      m.cyl(0, 0, PAD_Y + 1.9, PAD_Y + 2.12, 0.18, 0.16, 8);
    }
  });
}

/** Egyptian shaduf: a counterweighted sweep pole on a frame, for lifting water. */
export function shaduf(m: Mesher, s: Style, x: number, z: number, rot: number): void {
  at(m, x, z, rot, () => {
    m.set(s.wall).block(-0.55, PAD_Y - 0.1, 0, 0.35, 1.8, 0.35);
    m.block(0.55, PAD_Y - 0.1, 0, 0.35, 1.8, 0.35);
    m.set(s.timber).rod([-0.75, PAD_Y + 1.75, 0], [0.75, PAD_Y + 1.75, 0], 0.08, 5);
    m.set(s.wood).beam([0, PAD_Y + 1.15, -1.4], [0, PAD_Y + 2.6, 1.9], 0.1);
    m.set(COMMON.soilDark).block(0, PAD_Y + 0.85, -1.35, 0.4, 0.4, 0.4);
    m.set(COMMON.rope).box(-0.015, PAD_Y + 0.9, 1.88, 0.015, PAD_Y + 2.55, 1.92);
    m.set(s.wood).cyl(0, 1.9, PAD_Y + 0.7, PAD_Y + 0.95, 0.15, 0.2, 6);
  });
}

/** Japanese stone lantern (toro). */
export function lantern(m: Mesher, s: Style, x: number, z: number): void {
  at(m, x, z, 0, () => {
    const c = s.stone;
    m.set(tone(c, 0.9)).cyl(0, 0, PAD_Y, PAD_Y + 0.2, 0.32, 0.28, 6);
    m.set(c).cyl(0, 0, PAD_Y + 0.2, PAD_Y + 0.95, 0.1, 0.1, 6, false);
    m.cyl(0, 0, PAD_Y + 0.95, PAD_Y + 1.1, 0.26, 0.26, 6);
    m.set(COMMON.black).block(0, PAD_Y + 1.1, 0, 0.32, 0.3, 0.32);
    m.set(c).cyl(0, 0, PAD_Y + 1.4, PAD_Y + 1.7, 0.42, 0.06, 6);
  });
}

/** Rails and an ore cart (mines). */
export function oreCart(m: Mesher, s: Style, x: number, z: number, len: number, rot: number, ore: RGB): void {
  at(m, x, z, rot, () => {
    m.set(s.timber);
    const n = Math.max(2, Math.round(len / 0.6));
    for (let i = 0; i < n; i++) {
      const u = -len / 2 + (i + 0.5) * (len / n);
      m.box(u - 0.1, PAD_Y, -0.45, u + 0.1, PAD_Y + 0.08, 0.45);
    }
    m.set(COMMON.rail);
    m.box(-len / 2, PAD_Y + 0.08, -0.33, len / 2, PAD_Y + 0.14, -0.27);
    m.box(-len / 2, PAD_Y + 0.08, 0.27, len / 2, PAD_Y + 0.14, 0.33);
    m.set(s.era >= 3 ? s.metal : s.wood).frustum(len * 0.15, 0, PAD_Y + 0.3, PAD_Y + 0.9, 0.9, 0.7, 1.1, 0.85);
    m.set(ore).frustum(len * 0.15, 0, PAD_Y + 0.9, PAD_Y + 1.1, 1.0, 0.75, 0.6, 0.4);
    m.set(COMMON.black);
    for (const u of [-0.3, 0.3]) for (const w of [-0.3, 0.3]) m.rod([len * 0.15 + u, PAD_Y + 0.25, w - 0.04], [len * 0.15 + u, PAD_Y + 0.25, w + 0.04], 0.14, 6);
  });
}
