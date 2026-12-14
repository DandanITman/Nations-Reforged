// Joints where two wall segments meet at a bend (docs/TECH.md 23.4). Two straight segments leave a
// wedge gap on the outer side of a bend and cross on the inner side; a joint covers both: a post
// (palisades), a round bank knuckle (banks and berms), an octagonal turret (masonry), a revetted
// knuckle (era 3 ramparts), a block (concrete) or a basket stack (Hesco). Built for a wall T thick
// and H high, +z toward the outer side of the bend.

import type { Mesher } from '../../buildings/kit/Mesher';
import { tone } from '../../buildings/kit/style';
import type { FortLook } from '../look';
import { rng, sandbags, SINK } from './geom';
import { ringMerlons } from './towers';
import type { PieceInfo } from './walls';

export function joint(m: Mesher, l: FortLook, T: number, H: number): PieceInfo {
  const rnd = rng(7);
  switch (l.wall) {
    case 'palisade': {
      const bh = Math.min(0.55, H * 0.18);
      m.set(l.earth).cyl(0, 0, SINK, 0.1, T * 0.62, T * 0.62, 8, false);
      m.set(tone(l.earth, 1.08)).cyl(0, 0, 0.1, bh, T * 0.62, T * 0.4, 8, true);
      const r = Math.max(0.27, T * 0.5 + 0.02);
      m.set(l.timber).cyl(0, 0, -0.8, H - 0.35, r, r * 0.94, 7, false);
      m.set(tone(l.timber, 1.12)).cyl(0, 0, H - 0.35, H + 0.25, r * 0.94, 0, 7, false);
      return { deck: bh, outer: 0 };
    }
    case 'ringwork': {
      const bank = H * 0.5;
      m.set(l.earth).cyl(0, 0, SINK, 0, T * 0.52, T * 0.52, 10, false);
      m.set(l.top).cyl(0, 0, 0, bank, T * 0.5, T * 0.16, 10, true);
      m.set(l.timber).cyl(0, 0, bank - 0.5, H - 0.3, 0.28, 0.26, 7, false);
      m.set(tone(l.timber, 1.12)).cyl(0, 0, H - 0.3, H + 0.2, 0.26, 0, 7, false);
      return { deck: bank, outer: 0 };
    }
    case 'mudbrick':
    case 'curtainEg':
    case 'curtainEn': {
      const mh = l.wall === 'mudbrick' ? 0.55 : 0.75;
      const yt = H - mh;
      const r0 = T * 0.76;
      const r1 = l.wall === 'curtainEn' ? r0 : T * 0.7;
      const rot = Math.PI / 8;
      m.set(l.base).cyl(0, 0, SINK, 0.4, r0 + 0.08, r0 + 0.08, 8, false, false, rot);
      m.set(l.face).cyl(0, 0, 0.4, yt, r0, r1, 8, true, false, rot);
      m.set(l.cap).cyl(0, 0, yt - 0.18, yt, r1 + 0.08, r1 + 0.08, 8, false, false, rot);
      ringMerlons(m, l.cap, 0, 0, r1 * 0.9 - 0.2, yt, 8, 0.6, mh, l.wall === 'mudbrick' ? 'round' : l.wall === 'curtainEg' ? 'stepped' : 'square', 0, rnd);
      return { deck: yt, outer: r1 - 0.5 };
    }
    case 'ishigaki': {
      const hb = H * 0.55;
      const rot = Math.PI / 8;
      m.set(l.base).cyl(0, 0, SINK, hb, T * 0.74, T * 0.5, 8, true, false, rot);
      const zc = T * 0.3 - 0.3;
      m.set(l.timber).box(-0.55, hb - 0.02, zc - 0.55, 0.55, hb + 1.0, zc + 0.55);
      m.set(l.face2).box(-0.52, hb + 1.0, zc - 0.52, 0.52, H - 0.55, zc + 0.52);
      m.set(l.cap).cyl(0, zc, H - 0.6, H, 0.95, 0.12, 4, false, false, Math.PI / 4);
      return { deck: hb, outer: zc };
    }
    case 'earthwork':
    case 'brick': {
      const rv = H * 0.62;
      const r0 = T * 0.52;
      const r1 = r0 - (l.wall === 'brick' ? 0.06 : 0.13) * rv;
      const rot = Math.PI / 8;
      m.set(l.base).cyl(0, 0, SINK, 0, r0, r0, 8, false, false, rot);
      m.set(l.face).cyl(0, 0, 0, rv, r0, r1, 8, false, false, rot);
      m.set(l.cap).cyl(0, 0, rv, rv + 0.22, r1, r1, 8, false, false, rot);
      m.set(l.top).cyl(0, 0, rv + 0.22, H, r1 - 0.2, T * 0.2, 8, true, false, rot);
      return { deck: H, outer: T * 0.2 };
    }
    case 'concrete': {
      const yt = H - 0.45;
      const q = T * 1.1;
      m.set(l.face).box(-q / 2, SINK, -q / 2, q / 2, yt, q / 2);
      m.set(l.cap).box(-q / 2 - 0.05, yt - 0.15, -q / 2 - 0.05, q / 2 + 0.05, yt, q / 2 + 0.05);
      sandbags(m, l.bag, -q / 2 + 0.05, q / 2 - 0.05, T * 0.12, yt, 2);
      return { deck: yt, outer: T * 0.12 };
    }
    case 'berm': {
      const top = H - 0.4;
      m.set(l.base).cyl(0, 0, SINK, 0, T * 0.52, T * 0.52, 10, false);
      m.set(l.face).cyl(0, 0, 0, top * 0.55, T * 0.52, T * 0.34, 10, false);
      m.set(l.top).cyl(0, 0, top * 0.55, top, T * 0.34, T * 0.1, 10, true);
      return { deck: top, outer: 0 };
    }
    case 'hesco': {
      const q = T * 1.06;
      m.set(l.metal).box(-q / 2 + 0.07, -0.5, -q / 2 + 0.07, q / 2 - 0.07, H - 0.06, q / 2 - 0.07);
      m.set(l.face).box(-q / 2, -0.5, -q / 2, q / 2, H * 0.5 - 0.05, q / 2);
      m.set(l.face2).box(-q / 2 + 0.03, H * 0.5, -q / 2 + 0.03, q / 2 - 0.03, H - 0.05, q / 2 - 0.03);
      m.set(l.top).box(-q / 2 + 0.09, H - 0.05, -q / 2 + 0.09, q / 2 - 0.09, H, q / 2 - 0.09);
      return { deck: H, outer: q / 2 };
    }
  }
}
