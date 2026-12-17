// Timber, limewash and gilded copper shared by the buildings of the Rus.
// All coordinates are local, with the principal entrance facing +Z.
import { lin, type RGB } from '../../world/palette';
import { Layer, type Mesher } from './Mesher';
import { gableRoof, PAD_Y as G } from './parts';
import { COMMON, tone, type Style } from './style';
import { flame, flutter } from './life';

export const pine = lin(0xb36c36), oak = lin(0x633e2b), cut = lin(0xe4b774);
export const dark = lin(0x332430), ice = lin(0xffedcb), copper = lin(0x31827b);
export const gild = lin(0xfdb932), blue = lin(0x235170), russet = lin(0xac422a);
export const sides = [-1, 1] as const;
const tint = [lin(0x945339), lin(0x9c4830), lin(0x305c79), lin(0x2c746f)];

export function shingles(s: Style): RGB {
  return tint[s.era - 1]!;
}

export function colours(s: Style): Style {
  return { ...s, wood: pine, fresh: cut, timber: oak, roof: shingles(s),
    roofKind: 'slate', roofEdge: dark, trim: ice, wall: s.era < 3 ? pine : ice,
    ground: lin(0x95724b), accent: copper, accent2: gild };
}

export function small(m: Mesher, draw: () => void): void {
  const layer = m.layer;
  m.layer = Layer.Prop;
  draw();
  m.layer = layer;
}

/** A forked standard or the smaller cloth above a trader's stall. */
export function flag(m: Mesher, x: number, y: number, z: number, size: number, dir: 1 | -1 = 1): void {
  m.set(oak).block(x, y - .1, z, .105, size * 1.43 + .18, .105);
  m.set(gild).cyl(x, z, y + size * 1.43, y + size * 1.43 + .31, .122, 0, 6);
  flutter(m, x, y + size * 1.35, z, size, size * .56, dir);
}

/** A cast bowl, burning resin and three wrought-iron legs. */
export function cresset(m: Mesher, x: number, z: number, h = 1.45): void {
  small(m, () => {
    m.push().move(x, G, z);
    for (let k = 0; k < 3; k++) {
      m.set(dark).beam([0, -.03, .31], [0, h - .17, .09], .11);
      m.turn(2 * Math.PI / 3);
    }
    m.set(COMMON.rail).cyl(0, 0, h - .34, h, .13, .4, 8);
    m.set(gild).cyl(0, 0, h - .1, h - .04, .37, .4, 8, false);
    flame(m, 0, h, 0, .83);
    m.pop();
  });
}

export function badge(m: Mesher, x: number, y: number, z: number, r: number): void {
  m.set(gild).quad([x, y + r, z], [x + r, y, z], [x, y - r, z], [x - r, y, z], [0, 0, 1]);
  m.player().quad([x, y + r * .6, z + .019], [x + r * .6, y, z + .019],
    [x, y - r * .6, z + .019], [x - r * .6, y, z + .019], [0, 0, 1]);
}

function windowAt(m: Mesher, x: number, y: number, size: number, lit: boolean): void {
  // Sill and lintel project beyond the log courses. The coloured shutters frame the leaded pane.
  m.set(dark).block(x, y - size * .54, .073, size, 1.15 * size, .15);
  m.set(lit ? gild : blue).quad([x - size * .39, y - size * .39, .16], [x + size * .39, y - size * .39, .16],
    [x + size * .39, y + size * .5, .16], [x - size * .39, y + size * .5, .16], [0, 0, 1]);
  for (const side of sides) {
    const a = x + side * size * .625;
    m.player(.85).quad([a - size * .125, y - size * .5, .13], [a + size * .125, y - size * .5, .13],
      [a + size * .125, y + size * .56, .13], [a - size * .125, y + size * .56, .13], [0, 0, 1]);
    m.set(ice).block(x, y + size * side * .61, .126, size * 1.54, .091, .19);
  }
  m.set(oak).quad([x - .039, y - size * .51, .169], [x + .039, y - size * .51, .169],
    [x + .039, y + size * .61, .169], [x - .039, y + size * .61, .169], [0, 0, 1]);
  m.set(cut).tri([x - size * .69, y + size * .68, .16], [x + size * .69, y + size * .68, .16],
    [x, y + size * .96, .16], [0, 0, 1]);
}

export function portal(m: Mesher, y: number, w: number, h: number): void {
  m.set(dark).block(0, y, .073, w + .25, h + .09, .16);
  for (const side of sides) {
    m.set(cut).block(side * (w * .5 + .084), y, .135, .165, h + .12, .24);
    m.set(oak).block(side * w * .245, y + .025, .149, w * .44, h - .1, .078);
  }
  for (const t of [.21, .7]) m.set(COMMON.slateEdge).block(0, y + t * h, .2, w * .94, .092, .068);
  m.player().block(0, y + h, .158, w + .64, .19, .28);
  m.set(cut).block(0, y + h + .19, .158, w + .84, .081, .34);
  badge(m, 0, y + h + .11, .35, .21);
}

/** Broad, individually chamfered courses. Each section shares its hidden back with the wall core. */
export function cabin(m: Mesher, w: number, d: number, y: number, h: number, door: number, lime = false): void {
  m.body(-w / 2, -d / 2, w / 2, d / 2, y + h);
  m.set(lime ? ice : oak).block(0, y, 0, w, h, d);
  m.set(COMMON.gravel).block(0, y - .045, 0, w + .21, .31, d + .21);
  const rows = Math.max(3, Math.round((h - .41) / .33));
  for (let face = 0; face < 4; face++) {
    const half = (face % 2 ? d : w) / 2;
    m.push().turn(face * Math.PI / 2).move(0, y, (face % 2 ? w : d) / 2);
    if (!lime) {
      const pitch = (h - .41) / rows;
      for (let j = 0; j < rows; j++) {
        const a = .26 + j * pitch, b = a + pitch * .38, c = a + pitch;
        const len = half + ((face + j) % 2 ? .16 : 0);
        m.set(tone(pine, j % 2 ? .87 : 1));
        m.quad([-len, a, 0], [len, a, 0], [len, b, .086], [-len, b, .086], [0, -.3, 1]);
        m.quad([-len, b, .086], [len, b, .086], [len, c, 0], [-len, c, 0], [0, .3, 1]);
        if (len > half) for (const sign of sides) {
          const x = sign * len;
          m.set(cut).tri([x, a, -.039], [x, b, .086], [x, c, -.039], [sign, 0, 0]);
        }
      }
    }
    for (const sign of sides) {
      m.set(lime ? cut : oak).block((half - .12) * sign, .23, .026, .15, h - .235, .214);
    }
    const opening = face === 0 ? door : 0;
    if (opening) portal(m, .11, opening, Math.min(h - .53, 2.13));
    const count = Math.max(1, Math.floor((2 * half - .31) / 1.48));
    for (let i = 0; i < count; i++) {
      const x = (2 * i + 1 - count) * (half - .18) / count;
      if (opening && Math.abs(x) < opening * .5 + .76) continue;
      windowAt(m, x, h * .55, Math.min(.75, h * .285), (i + face) % 3 === 0);
    }
    m.pop();
  }
  m.set(oak).block(0, y + h - .155, 0, w + .34, .17, d + .34);
}

/** Carved bargeboards with crossed, projecting ends, two-colour fascia and a central solar lozenge. */
export function gable(m: Mesher, w: number, d: number, y: number, rise: number, col: RGB, ridgeX = false): number {
  const over = .3;
  gableRoof(m, 0, 0, w, d, y, rise, over, ridgeX, col, oak, pine, .13, 7, 'slate');
  const half = (ridgeX ? d : w) / 2, end = (ridgeX ? w : d) / 2;
  for (const sign of sides) {
    m.push().turn((ridgeX ? .5 : 0) * Math.PI + (sign === 1 ? 0 : Math.PI)).move(0, y, end);
    const h = rise - .055;
    for (const k of sides) {
      m.set(ice).beam([k * (half + over), .09 - (h - .05) * over / half, .31],
        [-k * .21, h + h * .21 / half, .31], .14);
      m.set(cut).beam([k * half * .79, 0, .086], [0, h * .7, .086], .105);
    }
    m.player().block(0, -.11, .08, 2 * half + .25, .17, .2);
    badge(m, 0, h * .43, .16, Math.min(.4, rise * .28));
    m.pop();
  }
  return y + rise;
}

/** Glazed dormers interrupt the broad shingle slopes on the larger halls. */
export function dormer(m: Mesher, x: number, y: number, z: number, roof: RGB): void {
  m.push().move(x,y,z);
  m.set(pine).block(0,-.28,-.61,1.13,1.15,1.22);
  m.set(ice).block(0,.04,0,1.22,.09,.21);
  windowAt(m,0,.46,.5,true);
  m.set(pine).tri([-.56,.86,0],[.56,.86,0],[0,1.47,0],[0,0,1]);
  for (const side of sides) {
    const end = side * .76;
    m.set(roof).slab([end,.76,.19],[end,.76,-1.18],[0,1.53,-1.66],[0,1.53,.19],.091,[side,1,0]);
    m.set(ice).beam([end,.77,.19],[-.12*side,1.65,.19],.095);
    m.set(cut).block(.494*side,.07,.04,.083,.76,.14);
  }
  badge(m,0,1.042,.067,.226);
  m.pop();
}

/** Slotted cylindrical lantern surmounted by a swelling onion and a gilded cross. */
export function onion(m: Mesher, x: number, y: number, z: number, r: number, col: RGB): void {
  m.push().move(x, y, z);
  const n = r >= 1 ? 12 : 8;
  m.set(ice).cyl(0, 0, 0, .93 * r, .79 * r, .79 * r, n, false);
  for (let i = 0; i < n; i++) {
    m.push().turn((i + .5) * Math.PI * 2 / n);
    const w = r * .105, lo = .21 * r, hi = .74 * r, depth = r * .79 * Math.cos(Math.PI / n) + .018;
    m.set(dark).quad([-w, lo, depth], [w, lo, depth], [w, hi, depth], [-w, hi, depth], [0, 0, 1]);
    m.tri([-w, hi, depth], [w, hi, depth], [0, hi + w, depth], [0, 0, 1]);
    m.pop();
  }
  m.set(russet).cyl(0, 0, .885 * r, .99 * r, .82 * r, .94 * r, n);
  const shape = [[.97, .75], [1.25, .99], [1.58, 1], [1.95, .84], [2.51, .22], [2.82, .06]] as const;
  for (let j = 1; j < shape.length; j++) {
    const [a, ra] = shape[j - 1]!, [b, rb] = shape[j]!;
    m.set(tone(col, [.75, .91, 1.13, 1, .87][j - 1]!)).cyl(0, 0, a * r, b * r, ra * r, rb * r, n, false);
  }
  const k = Math.max(.74, r);
  m.set(gild).block(0, r * 2.68, 0, .099 * k, .87 * k, .099 * k);
  m.block(0, r * 2.68 + .56 * k, 0, .52 * k, .091 * k, .095 * k);
  m.beam([-.16 * k, r * 2.68 + .36 * k, 0], [.16 * k, r * 2.68 + .25 * k, 0], .078 * k);
  m.pop();
}

/** Round log tower. A cantilevered gallery carries a two-stage, copper-clad spire. */
export function tower(m: Mesher, x: number, z: number, h: number, r: number, roof: RGB, rich: boolean): number {
  m.push().move(x, 0, z);
  const n = r >= 1.2 ? 8 : 6;
  const shaft = r * .73;
  m.body(-shaft, -shaft, shaft, shaft, h + r * .5);
  m.set(COMMON.gravel).cyl(0, 0, G, .5, r * .92, shaft, n);
  m.set(pine).cyl(0, 0, .46, h, shaft, shaft, n, false);
  for (let k = 0; k < 3; k++) {
    const y = .48 + (h - .5) * k / 3;
    m.set(oak).cyl(0, 0, y, y + .135, shaft + .039, shaft + .039, n);
  }
  const sill = h + .44, rim = h + 1.12;
  m.set(oak).cyl(0, 0, h - .47, h, shaft, r, n, false);
  m.set(cut).cyl(0, 0, h, sill, r, r, n);
  m.player().cyl(0, 0, h + .06, h + .3, r + .03, r + .03, n, false);
  m.set(dark).cyl(0, 0, sill, rim, shaft, shaft, n, false);
  for (let k = 0; k < n; k++) {
    m.push().turn(k * Math.PI * 2 / n);
    m.set(oak).block(0, sill - .06, r * .95, .138, .79, .138);
    m.set(cut).beam([0, h - .79, shaft], [0, h - .04, r], .105);
    if (k % 2 === 0) {
      m.push().turn(Math.PI/n).move(0, h*.56, shaft*Math.cos(Math.PI/n));
      m.set(dark).block(0,-.22,.023,.156,.55,.049);
      m.set(cut).block(0,-.28,.047,.29,.082,.105);
      m.pop();
    }
    if (rich) m.set(gild).block(0, sill + .51, r * .95, .23, .105, .23);
    m.pop();
  }
  m.set(oak).cyl(0, 0, rim, rim + .15, r * 1.14, r * 1.14, n);
  m.set(roof).cyl(0, 0, rim + .15, rim + .57, r * 1.14, r * .74, n, false);
  m.set(rich ? gild : cut).cyl(0, 0, rim + .53, rim + .65, r * .82, r * .82, n);
  const peak = rim + .63 + r * 1.33;
  m.set(roof).cyl(0, 0, rim + .63, peak, r * .81, .061, n);
  m.set(gild).cyl(0, 0, peak - .19, peak + .12, .155, .025, 6);
  m.pop();
  return peak;
}
