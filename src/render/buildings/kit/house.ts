// House models (play-test round 6), per nation and era (docs/TECH.md 22.4): a small home that raises the
// population cap. Japan: a minka farmhouse, thatched in the early eras and tiled later, with an engawa
// veranda. Egypt: a mudbrick house with a flat roof, an outer stair to it, a shade on the roof (a wind
// catcher from the Medieval era, a water tank in the modern one) and a bread oven in the yard. England:
// a cottage, wattle and thatch first, then timber framed, then brick and slate, with a chimney and a
// fenced front garden. Rome: a domus or an Italian town house with a tile roof (kit/rome.ts). Each one
// sits on a 5 by 4 m footprint, door on the +z face.

import type { Mesher } from './Mesher';
import { barrel, clothesline, fence, logPile, sack } from './props';
import { gableRoof, hall, hearth, pad, PAD_Y, patch, wallTopOf, windowAt } from './parts';
import { COMMON, mix, tone, type RoofKind, type Style } from './style';
import { romeHouse } from './rome';

export function house(m: Mesher, s: Style, w: number, d: number): void {
  pad(m, w, d, mix(s.ground, COMMON.soil, 0.2));
  if (s.nation === 'japan') minka(m, s, w, d);
  else if (s.nation === 'egypt') mudHouse(m, s, w, d);
  else if (s.nation === 'rome') romeHouse(m, s, w, d);
  else cottage(m, s, w, d);
}

/** Japan: a minka, thatched with a ridge log in eras 1 and 2, curved tiles after; an engawa in front. */
function minka(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2;
  const hd = d / 2;
  const thatch = s.era <= 2;
  const kind: RoofKind = thatch ? 'thatch' : 'curved';
  const bw = 3.3;
  const bd = 2.3;
  const cz = -0.2;
  const h = s.era === 1 ? 1.8 : 2.0;
  const top = hall(m, s, 0, cz, bw, bd, h, { roof: kind, ov: 0.45, rise: thatch ? 1.75 : 1.05, ridgeX: true, doorW: 0.9, windows: s.era >= 2 });
  if (thatch) {
    // A ridge log held down by short cross pieces.
    m.set(s.timber).box(-bw / 2 - 0.35, top - 0.2, cz - 0.1, bw / 2 + 0.35, top + 0.02, cz + 0.1);
    for (const x of [-1.1, 0, 1.1]) m.box(x - 0.06, top - 0.3, cz - 0.32, x + 0.06, top + 0.06, cz + 0.32);
  }
  hearth(m, s, kind, 0.3, cz, wallTopOf(s, h), top);
  const front = cz + bd / 2;
  // A curtained door between a pair of sliding screens. The standard window row
  // skips the middle on these narrow houses to leave room for the door.
  m.push().move(0, wallTopOf(s, 0), front);
  for (const x of [-1.02, 1.02]) {
    m.set(s.cloth).block(x, 0.53, 0.056, 0.71, 0.69, 0.05);
    m.set(s.timber).block(x, 0.47, 0.085, 0.82, 0.09, 0.13);
    m.block(x, 0.53, 0.09, 0.065, 0.7, 0.04);
    m.block(x, 0.88, 0.09, 0.71, 0.055, 0.04);
  }
  m.pop();
  if (s.era >= 2) {
    // Engawa: a wooden veranda along the front, on short posts.
    m.set(s.wood).box(-bw / 2, PAD_Y + 0.32, front, bw / 2, PAD_Y + 0.42, front + 0.55);
    m.set(s.timber);
    for (const x of [-bw / 2 + 0.1, 0, bw / 2 - 0.1]) m.box(x - 0.06, PAD_Y, front + 0.4, x + 0.06, PAD_Y + 0.32, front + 0.52);
    // Stepping stone at the door.
    m.set(s.stone).box(-0.35, PAD_Y, front + 0.6, 0.35, PAD_Y + 0.14, front + 0.95);
  } else {
    patch(m, -0.5, front, 0.5, hd - 0.1, COMMON.dirt);
  }
  // Firewood under the side eave and a water barrel by the corner.
  logPile(m, s, hw - 0.45, cz, 1.8, 1, Math.PI / 2, 0.13);
  barrel(m, s, -hw + 0.45, hd - 0.5, 0.26, 0.7);
  if (s.era === 4) {
    // A potted pine by the door.
    m.set(s.stone).cyl(1.3, hd - 0.4, PAD_Y, PAD_Y + 0.35, 0.22, 0.26, 8);
    m.set(COMMON.leafDark).dome(1.3, hd - 0.4, PAD_Y + 0.35, 0.34, 0.5, 7, 2);
  } else clothesline(m, s, 1.38, PAD_Y, 1.65, 1.7);
}

/** Egypt: a mudbrick (later whitewashed) house with a flat roof, an outer stair and a roof shade. */
function mudHouse(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2;
  const hd = d / 2;
  const bw = 3.5;
  const bd = 2.7;
  const cx = -0.35;
  const cz = -0.22;
  const h = s.era >= 3 ? 2.5 : 2.2;
  const doorX = -0.3;
  hall(m, s, cx, cz, bw, bd, h, { roof: 'flat', ov: 0.06, doorW: 0.8, doorX, windows: true, plinth: 0.1 });
  const wallTop = PAD_Y + 0.1 + h;
  // An awning over the door in the owner's colour, on two poles.
  const front = cz + bd / 2;
  const ay = PAD_Y + 0.1 + Math.min(h - 0.3, s.era >= 3 ? 2.4 : 2.0) + 0.2;
  const ax = cx + doorX;
  m.player(0.9).box(ax - 0.6, ay, front, ax + 0.6, ay + 0.06, front + 0.6);
  m.set(s.timber);
  for (const x of [ax - 0.55, ax + 0.55]) m.box(x - 0.04, PAD_Y, front + 0.52, x + 0.04, ay, front + 0.6);
  const roofY = wallTop + 0.18;
  const x1 = cx + bw / 2;
  // Outer stair up the right wall to the roof, front to back.
  const steps = 6;
  m.set(tone(s.wall, 0.92));
  const back = cz - bd / 2 + 0.05;
  for (let i = 0; i < steps; i++) {
    // Each course runs from the back wall to its tread, a little higher and shorter than the last.
    const tread = cz + bd / 2 - 0.15 - i * ((bd - 0.3) / steps);
    m.box(x1, PAD_Y - 0.02, back, x1 + 0.6, PAD_Y + ((i + 1) * (roofY - PAD_Y)) / steps, tread);
  }
  // On the roof: a reed shade on four poles, a wind catcher (eras 2 and 3) or a water tank (era 4).
  const sx0 = cx - bw / 2 + 0.35;
  const sx1 = cx + 0.25;
  const sz0 = cz - bd / 2 + 0.35;
  const sz1 = cz + 0.2;
  if (s.era <= 3) {
    m.set(s.timber);
    for (const [x, z] of [
      [sx0, sz0],
      [sx1, sz0],
      [sx1, sz1],
      [sx0, sz1],
    ] as const) {
      m.box(x - 0.05, roofY, z - 0.05, x + 0.05, roofY + 1.15, z + 0.05);
    }
    m.set(s.era === 1 ? COMMON.straw2 : s.cloth).box(sx0 - 0.15, roofY + 1.15, sz0 - 0.15, sx1 + 0.15, roofY + 1.22, sz1 + 0.15);
    for (const x of [sx0 + 0.07, sx1 - 0.07]) {
      m.set(s.accent).block(x, roofY + 1.22, (sz0 + sz1) / 2, 0.12, 0.025, sz1 - sz0 + 0.3);
    }
    m.set(s.accent2).block((sx0 + sx1) / 2, roofY + 1.09, sz1 + 0.15, sx1 - sx0 + 0.3, 0.09, 0.055);
  }
  if (s.era === 2 || s.era === 3) {
    // Malqaf: a wind catcher open to the north wind, at the back corner.
    const mx = cx + bw / 2 - 0.45;
    const mz = cz - bd / 2 + 0.45;
    m.set(s.wall2).box(mx - 0.3, roofY, mz - 0.3, mx + 0.3, roofY + 1.4, mz + 0.3);
    m.set(s.glass).box(mx - 0.22, roofY + 0.8, mz + 0.29, mx + 0.22, roofY + 1.3, mz + 0.32);
    m.set(s.trim).box(mx - 0.36, roofY + 1.4, mz - 0.36, mx + 0.36, roofY + 1.5, mz + 0.36);
  } else if (s.era === 4) {
    const tx = cx - 0.6;
    const tz = cz - 0.35;
    m.set(s.metal);
    for (const [ox, oz] of [
      [-0.35, -0.35],
      [0.35, -0.35],
      [0.35, 0.35],
      [-0.35, 0.35],
    ] as const) {
      m.box(tx + ox - 0.04, roofY, tz + oz - 0.04, tx + ox + 0.04, roofY + 0.5, tz + oz + 0.04);
    }
    m.set(tone(s.metal, 1.15)).cyl(tx, tz, roofY + 0.5, roofY + 1.4, 0.5, 0.5, 10);
  }
  hearth(m, s, 'flat', cx + 0.6, cz - 0.5, wallTop, roofY);
  clothesline(m, s, cx, roofY, .6, 2.68);
  // Yard: a domed bread oven, a water jar and a sack of grain.
  const ox = -hw + 0.5;
  const oz = hd - 0.45;
  m.set(COMMON.soilLight).dome(ox, oz, PAD_Y, 0.38, 0.55, 8, 2);
  m.set(COMMON.ash).box(ox - 0.12, PAD_Y, oz + 0.3, ox + 0.12, PAD_Y + 0.22, oz + 0.4);
  m.set(tone(COMMON.soilLight, 0.85)).cyl(1.0, oz + 0.05, PAD_Y, PAD_Y + 0.55, 0.2, 0.12, 7);
  sack(m, hw - 0.45, hd - 0.4, 0.4);
}

/** England: a cottage, thatched (wattle, then timber framed) or brick with slate; chimney and front garden. */
function cottage(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2;
  const hd = d / 2;
  const thatch = s.era <= 2;
  const kind: RoofKind = thatch ? 'thatch' : 'slate';
  const bw = 3.4;
  const bd = 2.2;
  const cz = -0.35;
  const h = s.era === 1 ? 1.7 : s.era === 2 ? 2.0 : 2.3;
  const doorX = -0.6;
  const top = hall(m, s, 0, cz, bw, bd, h, { roof: kind, ov: thatch ? 0.5 : 0.3, rise: thatch ? 1.7 : 1.25, ridgeX: true, doorW: 0.8, doorX });
  // The hearth's chimney on the right gable end (a smoke hole in the thatch in era 1).
  hearth(m, s, kind, bw / 2 - 0.4, cz, wallTopOf(s, h), top);
  const front = cz + bd / 2;
  // The front door painted in the owner's colour.
  const y0 = wallTopOf(s, 0);
  m.player(0.9).box(doorX - 0.34, y0 + 0.05, front + 0.04, doorX + 0.34, y0 + Math.min(h - 0.3, s.era >= 3 ? 2.4 : 2.0) - 0.08, front + 0.08);
  if (s.era <= 3) {
    m.push().move(0, 0, front + 0.04);
    windowAt(m, s, 0.74, y0 + (thatch ? 0.84 : 1.03), 0.72, thatch ? 0.6 : 0.96);
    if (thatch) m.set(s.wood).block(0.74, y0 + 0.53, 0.05, 0.064, 0.62, 0.04);
    m.pop();
  }
  if (s.era >= 2) {
    // Projecting dormer with a leaded window breaks up the broad thatch or slate slope.
    const dy = y0 + h + (thatch ? 0.17 : 0.06);
    const dz = front - 0.11;
    m.set(s.wall2).block(-0.32, dy - 0.24, dz - 0.32, 1.01, 1.21, 0.86);
    m.push().move(-0.32, dy, dz + 0.11);
    windowAt(m, s, 0, 0.57, 0.53, 0.56);
    m.pop();
    gableRoof(m, -0.32, dz - 0.32, 1.01, 0.86, dy + 0.97, 0.47, 0.15, false, COMMON.slate, COMMON.slateEdge, s.wall2, 0.12, 2, 'slate');
  }
  // Garden path, flower bed under the front window and a fence with a gap for the path.
  patch(m, doorX - 0.35, front, doorX + 0.35, hd - 0.05, s.era >= 3 ? COMMON.paving : COMMON.gravel);
  m.set(COMMON.soilDark).box(0.0, PAD_Y - 0.02, front + 0.05, bw / 2 - 0.1, PAD_Y + 0.12, front + 0.45);
  m.set(COMMON.leaf).box(0.05, PAD_Y + 0.1, front + 0.1, bw / 2 - 0.15, PAD_Y + 0.32, front + 0.4);
  for (let i = 0; i < 5; i++) {
    const x = 0.25 + i * 0.32;
    m.set(i % 2 === 0 ? s.accent : COMMON.white).box(x - 0.06, PAD_Y + 0.3, front + 0.18 + (i % 2) * 0.1, x + 0.06, PAD_Y + 0.4, front + 0.3 + (i % 2) * 0.1);
  }
  const fz = hd - 0.25;
  const kindF = s.era <= 2 ? 'wattle' : 'rail';
  fence(m, s, [-hw + 0.25, front + 0.1, -hw + 0.25, fz, doorX - 0.45, fz], kindF, 0.7);
  fence(m, s, [doorX + 0.45, fz, hw - 0.25, fz, hw - 0.25, front + 0.1], kindF, 0.7);
  clothesline(m, s, 1.04, PAD_Y, 1.47, 2.02);
  if (s.era <= 2) logPile(m, s, -hw + 0.55, cz - 0.2, 1.4, 2, Math.PI / 2, 0.12);
  else barrel(m, s, -hw + 0.55, cz - 0.4, 0.24, 0.65);
}
