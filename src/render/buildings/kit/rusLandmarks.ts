// Rus city landmarks. The civic hall grows up and out from a log keep.
// Stacking the tower stages keeps the silhouette readable after the gate is walled in.
import { turnHoops } from './life';
import { lin, type RGB } from '../../world/palette';
import type { Mesher } from './Mesher';
import { chimney, PAD_Y as G, patch } from './parts';
import { barrel, fence, sack } from './props';
import { COMMON, tone, type Style } from './style';
import { badge, blue, cabin, copper, cresset, cut, dark, dormer, flag, gable, gild, ice, oak,
  onion, pine, portal, russet, shingles, sides, small, tower } from './rusCarving';

function gateStairs(m: Mesher, width: number, height: number): void {
  const count = 4;
  for (let j = 0; j < count; j++) {
    m.set(j % 2 === 0 ? COMMON.paving : COMMON.gravel)
      .block(0, G, .15 + .3 * j, width + j * .14, height * (1 - j / count), .308);
  }
  for (const sign of sides) {
    const x = sign * (width / 2 + .23);
    m.set(oak).block(x, G, 1, .21, height + .23, .21);
    m.set(cut).beam([x, G + height + .87, 0], [x, G + height + .21, 1.06], .137);
    m.set(gild).cyl(x, 1, G + height + .2, G + height + .42, .18, 0, 4);
  }
}

/** Projecting front porch with a double door and a gallery under a decorated gable. */
function vestibule(m: Mesher, front: number, top: number, col: RGB, broad: boolean): void {
  const w = broad ? 3.5 : 2.65;
  m.push().move(0, 0, front);
  m.set(COMMON.gravel).block(0, G, -.67, w + .21, .51, 1.43);
  m.set(pine).block(0, .59, -.75, w, top - .59, 1.5);
  portal(m, .61, w * .56, 1.75);
  for (const side of sides) {
    m.set(cut).block(side * (w / 2 - .09), .6, 0, .22, top - .55, .25);
    m.player().block(side * (w / 2 - .09), 2.12, 0, .25, .25, .3);
  }
  m.set(ice).block(0, top - .19, -.64, w + .2, .17, 1.53);
  m.push().move(0, 0, -.72);
  gable(m, w, 1.44, top, 1.34, col);
  m.pop();
  gateStairs(m, w * .64, .51);
  m.pop();
}

function gallery(m: Mesher, y: number, z: number, w: number): void {
  m.set(oak).block(0, y, z - .48, w, .18, 1.21, true);
  for (let k = 0; k <= 8; k++) {
    const x = (k - 4) * (w - .12) / 8;
    m.set(cut).block(x, y + .14, z, .115, .72, .115);
    if (!(k % 2)) m.set(oak).beam([x, y - .63, z - .83], [x, y, z], .139);
  }
  m.player().block(0, y + .21, z + .045, w - .18, .31, .043);
  m.set(ice).block(0, y + .78, z, w, .1, .18);
}

/** A gallery of timber stakes on top of a high stone plinth. */
export function stockade(m: Mesher, x: number, z: number, length: number, h: number, rot = 0): void {
  m.push().move(x, 0, z).turn(rot);
  m.set(COMMON.gravel).block(0, G, 0, length, .42, .49);
  const count = Math.round(length / .43), pitch = length / count;
  for (let i = 0; i < count; i++) {
    const u = (i - (count - 1) / 2) * pitch;
    const top = h + .08 * (i % 3);
    const left = u - pitch / 2, right = u + pitch / 2;
    const wood = i % 2 ? pine : tone(pine, .83);
    // Adjoining posts share their sides below the stepped tips.
    for (const side of sides) {
      const z = side * .145, xEdge = side < 0 ? left : right;
      m.set(wood).quad([left, .47, z], [right, .47, z], [right, top, z], [left, top, z], [0, 0, side]);
      const base = i + side < 0 || i + side === count ? .47 : h + .08 * ((i + side) % 3);
      if (base < top) {
        m.quad([xEdge, base, -.145], [xEdge, base, .145], [xEdge, top, .145], [xEdge, top, -.145], [side, 0, 0]);
      }
      m.set(cut).tri([left, top, z], [right, top, z], [u, top + .32, 0], [0, .5, side]);
      m.tri([xEdge, top, -.145], [xEdge, top, .145], [u, top + .32, 0], [side, .5, 0]);
    }
  }
  m.set(oak).block(0, h * .63, 0, length, .17, .37);
  m.pop();
}

export function cityfort(m: Mesher, s: Style, level: number, ornate: boolean): void {
  const col = shingles(s);
  const roofY = 3.45 + level * .54;
  patch(m, -1.56, 2.8, 1.56, 5.9, COMMON.gravel);
  m.push().move(0, 0, -1.48);
  cabin(m, 6.72, 6.6, G, roofY - G, 0, s.era >= 3);
  m.set(ice).block(0, roofY - .41, 0, 7, .16, 6.86);
  // The ridge and the upper pavilion stand above the wrap-around log gallery.
  const peak = gable(m, 6.76, 6.64, roofY, 1.88, col, true);
  for (const sign of sides) {
    if (level < 4) dormer(m, sign * 2.38, roofY + .4, 2.96, copper);
    m.set(cut).block(sign * 3.36, peak - .21, 0, .23, .49, .24);
    m.set(gild).cyl(sign * 3.36, 0, peak + .28, peak + .73, .21, .015, 5);
  }
  if (level >= 2) {
    m.push().move(0, peak - 1.26, -.05);
    const deck = 1.89 + .12 * level;
    cabin(m, 3.28, 3.33, 0, deck, 0, true);
    m.set(oak).frustum(0, 0, deck - .08, deck + .14, 3.95, 3.96, 3.92, 3.93);
    m.set(copper).frustum(0, 0, deck + .1, deck + .95, 3.94, 3.95, 1.82, 1.83);
    const radius = .86 + (level - 2) * .095;
    onion(m, 0, deck + .91, 0, radius, ornate || level >= 3 ? gild : blue);
    m.pop();
  } else {
    // Timber lookout and a small protective copper cap for the first-level hall.
    m.set(oak).block(0, peak - .53, 0, 1.69, .99, 1.44);
    for (let i=-2;i<=2;i++) {
      m.set(dark).block(.306*i,peak+.037,.74,.19,.32,.06);
    }
    m.set(gild).block(0,peak+.39,0,1.88,.093,1.61);
    m.set(copper).frustum(0,0,peak+.47,peak+1.1,2.11,1.92,.57,.45);
    flag(m, 0, peak+1.09, 0, 1.75);
  }
  m.pop();
  // Paired front watchtowers, smaller corner posts at the rear, and connecting walls.
  for (const side of sides) {
    const head = tower(m, side * 4.35, 2.23, roofY - .34, 1.23, col, ornate || level >= 4);
    if (ornate || level >= 3) flag(m, side * 4.35, head, 2.23, 1.28, side);
    if (level >= 3) {
      tower(m, side * 4.44, -4.48, roofY - .82, 1.11, copper, ornate);
      stockade(m, 4.42 * side, -1.18, 5.1, 1.85, Math.PI / 2);
    }
    stockade(m, side * 2.84, 3.04, 1.94, 1.48);
    cresset(m, side * 1.93, 4.39, 1.85);
    if (level >= 4) {
      m.push().move(side * 2.52, roofY - 1.23, -.05);
      m.set(ice).cyl(0, 0, 0, 2.64, .74, .74, 8);
      onion(m, 0, 2.61, 0, .83, level === 5 ? gild : blue);
      m.pop();
    }
  }
  chimney(m, s, 2.48, -3.64, roofY - .04, roofY + 2.17);
  vestibule(m, 3.12, 3.1, copper, true);
  if (level >= 3) gallery(m, roofY - 1.38, 2.61, 5.78);
  if (level === 5 || ornate) {
    m.push().move(0, 3, 3.49);
    m.player().block(0, -.19, 0, 1.07, .91, .11);
    badge(m, 0, .24, .073, .385);
    m.pop();
  }
}

export function monastery(m: Mesher, s: Style): void {
  const h = 3.85 + .19 * s.era;
  // White stone, red brick courses and a cross-shaped longhouse.
  m.push().move(0, 0, -.95);
  cabin(m, 4.02, 5.48, G, h - G, 0, true);
  m.set(russet).block(0, h - .4, 0, 4.24, .175, 5.71);
  gable(m, 4.05, 5.54, h, 1.36, blue);
  for (const sign of sides) {
    m.push().move(sign * 2.69, 0, .09);
    cabin(m, 1.67, 3.46, G, h - .83, 0, true);
    gable(m, 1.71, 3.49, h - .75, .93, copper, true);
    for (const end of sides) {
      const z = end * 1.06;
      m.set(russet).cyl(0, z, h - .71, h + .15, .68, .66, 10);
      onion(m, 0, h + .1, z, .71, s.era > 2 ? gild : copper);
    }
    m.pop();
  }
  m.set(ice).cyl(0, 0, h - .12, h + 1.36, 1.48, 1.39, 12);
  onion(m, 0, h + 1.3, 0, 1.59, gild);
  m.pop();
  vestibule(m, 3, 3.09, blue, false);
  for (const side of sides) {
    cresset(m, 1.78 * side, 3.38);
    m.set(COMMON.leafDark).cyl(3.2 * side, 2.36, G, 1.82, .64, .14, 7);
    m.set(COMMON.leaf).cyl(3.2 * side, 2.36, 1.06, 2.51, .46, 0, 7);
  }
}

export function citadel(m: Mesher, s: Style): void {
  const high = 5.93 + .36 * s.era;
  m.push().move(0, 0, -1.62);
  cabin(m, 6.4, 5.3, G, high - G, 0, true);
  m.set(copper).frustum(0, 0, high, high + 1.71, 7.27, 6.05, 3.66, 2.3);
  m.set(gild).block(0, high + 1.71, 0, 3.79, .15, 2.46);
  flag(m, 0, high + 1.84, 0, 2.22);
  gallery(m, high - 1.75, 3.51, 5.72);
  m.pop();
  vestibule(m, 2.37, 3.61, russet, true);
  for (const side of sides) {
    tower(m, side * 4.01, .18, high - .15, 1.28, blue, true);
    stockade(m, side * 5.77, -.04, 9, 2.18, Math.PI / 2);
    stockade(m, side * 3.47, 5.41, 4.26, 2.33);
    tower(m, 5.51 * side, 5.21, 3.5, 1.2, blue, false);
    cresset(m, 1.49 * side, 6.12, 1.78);
  }
}

/** Scriptorium under a copper vault, or an academy with two projecting reading wings. */
export function academy(m: Mesher, s: Style, large: boolean): void {
  const h = 3.12 + .17 * s.era + (large ? .91 : 0);
  m.push().move(0, 0, -1.32);
  cabin(m, large ? 7.92 : 6.55, 4.19, G, h - G, 1.52, large);
  gable(m, large ? 7.94 : 6.58, 4.2, h, 1.86, large ? blue : copper, true);
  if (large) {
    // Gilt armillary sphere on the astronomy roof, with two inclined hoops.
    m.set(COMMON.gravel).cyl(0, 0, h + .4, h + 2.16, 1.2, 1.12, 10);
    m.set(gild).cyl(0, 0, h + 2.16, h + 2.36, 1.24, 1.24, 10);
    m.set(copper).dome(0, 0, h + 2.36, 1.18, 1.05, 12, 4);
    const y = h + 4.05;
    m.set(gild).block(0, y - 1.1, 0, .14, 2.24, .14);
    turnHoops(m, 0, () => {
      for (const side of sides) {
        const ring = (a: number) => [Math.sin(a) * .94, y + Math.cos(a) * .54 * side, Math.cos(a) * .69] as const;
        for (let j = 0; j < 12; j++) m.beam(ring(j * Math.PI / 6), ring((j + 1) * Math.PI / 6), .094);
      }
    });
    m.set(gild).dome(0, 0, y, .28, .3, 8, 3);
    gallery(m, h - 1.86, 2.94, 5.68);
  } else {
    chimney(m, s, -2.32, -.3, h - .15, h + 2.33, .43);
  }
  m.pop();
  for (const sign of sides) {
    if (large) {
      m.push().move(3.21 * sign, 0, 2.22);
      cabin(m, 2.15, 3.3, G, h - 1, 0);
      gable(m, 2.18, 3.33, h - .92, 1.4, copper);
      m.pop();
    } else {
      fence(m, s, [sign * 3.84, -.2, sign * 3.84, 3.73, sign * 1.51, 3.73], 'rail');
      const x = sign * 2.45;
      m.set(oak).block(x, G, 2.42, 1.65, .91, .71);
      small(m, () => {
        for (let j = 0; j < 5; j++) {
          m.set(j % 2 ? lin(0xb14c24) : cut).block(x + (j - 2) * .27, 1, 2.42, .225, .19 + .13 * (j % 3), .44);
        }
        sack(m, x - .18, 1.52, .2);
      });
    }
    cresset(m, sign * 1.34, 1.54, 1.51);
  }
  if (large) {
    flag(m, -3.22, h + .48, 3.59, 1.15, -1);
    barrel(m, s, 1.65, 3.76);
  } else {
    m.push().move(0, 0, 1.23);
    // Two parchment panels on a reading lectern in the forecourt.
    m.set(oak).block(0, G, 1.47, .18, 1.19, .18);
    for (const sign of sides) {
      const x = sign * .81;
      m.set(ice).slab([0, 1.24, 1.97], [x, 1.37, 1.97], [x, 1.73, 1.01], [0, 1.6, 1.01], .11, [0, 1, .3]);
      for (let n = 0; n < 3; n++) {
        const z = 1.28 + .15 * n, y = 1.62 - n * .056;
        m.set(blue).beam([sign * .11, y, z], [sign * .66, y + .09, z], .046);
      }
    }
    m.pop();
  }
}
