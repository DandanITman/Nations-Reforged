// Piece sites and ruins (docs/TECH.md 23.4). A site is the whole piece (clipped by the renderer as it
// rises) plus scaffolding along its faces, a dirt strip and a stack of material; those extras are on
// the site layer, never clipped. A razed piece is rubble and charred remains inside a low foundation
// course around its footprint, with a marker flag in the owner's colour: it can be rebuilt.

import { Layer, type Mesher } from '../../buildings/kit/Mesher';
import { COMMON, mix, tone } from '../../buildings/kit/style';
import type { RGB } from '../../world/palette';
import type { FortLook } from '../look';
import { marker, type Rnd } from './geom';

/** Piece kinds the kit builds. */
export type PieceKind = 'wall' | 'gate' | 'tower' | 'joint';

/** A run of scaffolding along x0..x1 at z, `top` high; planks reach toward -out. */
function scaffoldRun(m: Mesher, pole: RGB, plank: RGB, x0: number, x1: number, z: number, top: number, out: 1 | -1): void {
  const len = x1 - x0;
  const n = Math.max(1, Math.round(len / 2.4));
  m.set(pole);
  for (let i = 0; i <= n; i++) m.block(x0 + (len * i) / n, -0.3, z, 0.12, top + 0.3, 0.12);
  const levels = Math.max(1, Math.floor((top - 0.6) / 1.8));
  for (let k = 1; k <= levels; k++) {
    const y = k * 1.8;
    if (y > top) break;
    m.set(pole).box(x0 - 0.06, y - 0.05, z - 0.06, x1 + 0.06, y + 0.05, z + 0.06);
    m.set(plank).box(x0, y + 0.05, out > 0 ? z - 0.42 : z, x1, y + 0.1, out > 0 ? z : z + 0.42);
  }
  m.set(pole).beam([x0, 0.1, z], [x0 + Math.min(len, 2.4), Math.min(top, 2.0), z], 0.08);
}

/** Scaffolding, a dirt strip and building material around a piece L long, D deep and H high. */
export function siteExtras(m: Mesher, l: FortLook, kind: PieceKind, L: number, D: number, H: number): void {
  const layer = m.layer;
  const jit = m.jitter;
  m.layer = Layer.Site;
  m.jitter = 0.06;
  const pole = l.era === 4 ? l.metal : l.s.fresh;
  const plank = tone(l.s.fresh, 0.86);
  const top = Math.min(14, H + 0.6);
  const g = 0.45;
  m.set(mix(COMMON.dirt, l.earth, 0.3)).box(-L / 2, -0.05, -D / 2 - g - 0.2, L / 2, 0.06, D / 2 + g + 0.2);
  scaffoldRun(m, pole, plank, -L / 2 + 0.1, L / 2 - 0.1, D / 2 + g, top, 1);
  scaffoldRun(m, pole, plank, -L / 2 + 0.1, L / 2 - 0.1, -D / 2 - g, top, -1);
  if (kind === 'tower') {
    m.push().turn(Math.PI / 2);
    scaffoldRun(m, pole, plank, -D / 2 - g, D / 2 + g, L / 2 + g, top, 1);
    scaffoldRun(m, pole, plank, -D / 2 - g, D / 2 + g, -L / 2 - g, top, -1);
    m.pop();
  }
  // Material: logs for wood and earth, blocks for masonry, sandbags and blocks in era 4.
  const x = -L / 2 + 0.9;
  const z = -D / 2 - g - 0.9;
  if (l.material === 'wood' || (l.era === 1 && l.material === 'earth')) {
    m.set(l.s.wood);
    for (let k = 0; k < 3; k++) m.rod([x - 0.8, 0.2 + k * 0.32, z + (k % 2) * 0.16], [x + 0.8, 0.2 + k * 0.32, z + (k % 2) * 0.16], 0.16, 6);
  } else if (l.era === 4) {
    m.set(l.bag);
    for (let k = 0; k < 4; k++) m.block(x - 0.6 + (k % 2) * 0.62, (k >> 1) * 0.24, z, 0.56, 0.22, 0.36);
  } else {
    m.set(l.era === 3 && l.wall === 'brick' ? l.face : l.base);
    for (let k = 0; k < 4; k++) m.block(x - 0.5 + (k % 2) * 0.62, (k >> 1) * 0.42, z, 0.55, 0.4, 0.55);
  }
  m.layer = layer;
  m.jitter = jit;
}

/** Rubble of a razed piece L long and D deep, inside a low foundation course, with a rebuild flag. */
export function ruin(m: Mesher, l: FortLook, kind: PieceKind, L: number, D: number, H: number, rnd: Rnd): void {
  const wooden = l.material === 'wood' || (l.era === 1 && l.nation !== 'egypt');
  const soft = l.material === 'earth' || l.material === 'sand';
  const found = wooden || soft ? tone(l.earth, 0.85) : l.base;
  const t = Math.max(0.25, Math.min(0.5, D * 0.2, L * 0.2));
  const hl = L / 2;
  const hd = D / 2;
  m.jitter = 0.1;
  m.set(found);
  m.box(-hl, -0.5, hd - t, hl, 0.3, hd);
  m.box(-hl, -0.5, -hd, hl, 0.3, -hd + t);
  m.box(-hl, -0.5, -hd + t, -hl + t, 0.3, hd - t);
  m.box(hl - t, -0.5, -hd + t, hl, 0.3, hd - t);
  m.set(mix(l.earth, COMMON.ash, 0.5)).box(-hl + t, -0.3, -hd + t, hl - t, 0.08, hd - t);
  const area = L * D;
  if (soft && l.era !== 1) {
    // Slumped earth: low mounds along the line.
    const n = Math.max(2, Math.round(L / 3));
    for (let i = 0; i < n; i++) {
      const x = -hl + ((i + 0.5) * L) / n;
      m.set(i % 2 === 0 ? l.earth : tone(l.top, 0.9)).frustum(x, (rnd() - 0.5) * D * 0.2, -0.2, 0.5 + rnd() * Math.min(0.9, H * 0.15), L / n + 0.4, D * 0.8, (L / n) * 0.4, D * 0.3);
    }
  }
  const chunks = Math.min(36, Math.max(6, Math.round(area * 0.5)));
  const cols: RGB[] = wooden ? [COMMON.charred, l.face, COMMON.ash] : [l.face, l.base, l.cap, COMMON.rubble];
  for (let k = 0; k < chunks; k++) {
    const s = (wooden ? 0.2 : 0.3) + rnd() * 0.5;
    m.set(cols[Math.floor(rnd() * cols.length)]!);
    m.tbox(-hl + t + rnd() * (L - 2 * t), -0.1, -hd + t + rnd() * (D - 2 * t), s, s * (0.5 + rnd() * 0.6), s * (0.7 + rnd() * 0.5), rnd() * 3);
  }
  if (wooden) {
    // Charred stumps along the line and fallen logs.
    m.set(COMMON.charred);
    const n = Math.max(2, Math.round(L / 0.9));
    for (let i = 0; i < n; i++) {
      if (rnd() < 0.35) continue;
      const x = -hl + ((i + 0.5) * L) / n;
      m.cyl(x, (rnd() - 0.5) * D * 0.3, -0.3, 0.3 + rnd() * 0.7, 0.16, 0.14, 5, true);
    }
    for (let i = 0; i < Math.max(1, Math.round(L / 3)); i++) {
      const x = -hl + 0.6 + rnd() * (L - 1.2);
      const a = (rnd() - 0.5) * 1.2;
      m.rod([x - Math.cos(a) * 0.9, 0.18, Math.sin(a) * 0.9 * 0.5], [x + Math.cos(a) * 0.9, 0.18, -Math.sin(a) * 0.9 * 0.5], 0.15, 5);
    }
  } else if (!soft || l.era === 1) {
    // Broken stubs of the wall along its line.
    const n = Math.max(1, Math.round(L / 1.6));
    for (let i = 0; i < n; i++) {
      if (rnd() < 0.3) continue;
      const x = -hl + ((i + 0.5) * L) / n;
      const w = Math.min(L / n, 0.8 + rnd() * 0.8);
      m.set(rnd() < 0.6 ? l.face : l.base).box(x - w / 2, -0.3, -Math.min(hd - t, 0.9), x + w / 2, 0.35 + rnd() * Math.min(1.2, H * 0.2), Math.min(hd - t, 0.9));
    }
  }
  // Every foundation carries a marker flag: it can be rebuilt.
  marker(m, Math.max(0, hl - t - 0.25), Math.max(0, hd - t - 0.25), 1.5, l.s.timber);
}
