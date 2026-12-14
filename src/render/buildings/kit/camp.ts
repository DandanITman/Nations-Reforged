// A general's siege camp (play-test round 5, sim/camps): a ring of tents in the owner's colours round
// a fire pit (its smoke rises from a vent there) with a war banner, per nation. Japan: maku curtain
// screens with a white mon round the camp, small canvas tents and nobori. Egypt: ridge tents striped in
// the player's colour. England: round pavilions with player-colour roofs and pennants. Rome: rows of
// leather contubernium tents down an aisle, the praetorium striped in the owner's colour, the aquila
// and a vexillum. Model space as
// the kit (y up, front along +z), inside a 14 by 14 footprint. `campSite` is what a camp going up adds
// (rolled canvas, poles, stakes) instead of scaffolding.

import { lin, type RGB } from '../../world/palette';
import { Layer, type Mesher } from './Mesher';
import { campfire } from './monuments';
import { banner, PAD_Y } from './parts';
import { barrel, crate, weaponRack } from './props';
import { maku, tent } from './fortParts';
import { aquila } from './rome';
import { COMMON, mix, tone, type Style } from './style';

const OLIVE = lin(0x77754e);
const LEATHER = lin(0x8a6a48);

/** Tent cloth: canvas, olive drab in the modern era. */
const clothOf = (s: Style): RGB => (s.era === 4 ? OLIVE : mix(COMMON.canvas, s.cloth, 0.5));

/** A position `r` from the centre at angle `a` (forward(a) = (sin a, cos a)). */
const ax = (a: number, r: number): number => Math.sin(a) * r;
const az = (a: number, r: number): number => Math.cos(a) * r;

/** Turn for `tent` so its door (local -x end) faces the camp centre from angle `a`. */
const doorIn = (a: number): number => a - Math.PI / 2;

/** The fire pit in the middle: stones, logs and flame, and the smoke vent above it. */
function firePit(m: Mesher, s: Style): void {
  campfire(m, s, 0, 0, 0.7);
  m.vent(0, PAD_Y + 1.1, 0);
  // Logs to sit on.
  m.set(s.wood);
  m.rod([-1.6, PAD_Y + 0.18, -0.6], [-1.6, PAD_Y + 0.18, 0.6], 0.17, 6);
  m.rod([1.6, PAD_Y + 0.18, -0.6], [1.6, PAD_Y + 0.18, 0.6], 0.17, 6);
}

/** A ridge tent whose cloth runs in `n` stripes along the ridge: player colour and `col` by turns. */
function stripedTent(m: Mesher, x: number, z: number, w: number, d: number, h: number, a: number, col: RGB, n: number): void {
  m.push().move(x, 0, z).turn(a);
  for (let i = 0; i < n; i++) {
    const x0 = -w / 2 + (i * w) / n;
    const x1 = -w / 2 + ((i + 1) * w) / n;
    if (i % 2 === 0) m.player(0.95);
    else m.set(col);
    m.slab([x0, PAD_Y, d / 2], [x1, PAD_Y, d / 2], [x1, PAD_Y + h, 0], [x0, PAD_Y + h, 0], 0.05, [0, 1, 1]);
    m.slab([x0, PAD_Y, -d / 2], [x1, PAD_Y, -d / 2], [x1, PAD_Y + h, 0], [x0, PAD_Y + h, 0], 0.05, [0, 1, -1]);
  }
  m.set(tone(col, 0.82)).tri([w / 2, PAD_Y, d / 2], [w / 2, PAD_Y, -d / 2], [w / 2, PAD_Y + h, 0], [1, 0, 0]);
  m.set(COMMON.black).tri([-w / 2, PAD_Y, d / 2 - 0.3], [-w / 2, PAD_Y, -d / 2 + 0.3], [-w / 2, PAD_Y + h * 0.7, 0], [-1, 0, 0]);
  m.set(tone(col, 0.7)).block(0, PAD_Y, 0, w + 0.3, h + 0.12, 0.06);
  m.pop();
}

/** A round pavilion: canvas wall, a player-colour cone roof with a valance, and a pennant on top. */
function pavilion(m: Mesher, s: Style, x: number, z: number, r: number, h: number, col: RGB): void {
  const wall = h * 0.45;
  m.set(col).cyl(x, z, PAD_Y, PAD_Y + wall, r, r, 10, false);
  m.player(1).cyl(x, z, PAD_Y + wall, PAD_Y + h, r * 1.08, 0.06, 10, false);
  // Valance: a short band of the nation's colour under the roof edge.
  m.set(s.accent2).cyl(x, z, PAD_Y + wall - 0.22, PAD_Y + wall, r * 1.09, r * 1.09, 10, false);
  // The door flap faces the centre.
  const a = Math.atan2(-x, -z);
  m.set(COMMON.black).tbox(x + Math.sin(a) * r * 0.97, PAD_Y, z + Math.cos(a) * r * 0.97, 0.7, wall * 0.9, 0.05, a);
  banner(m, s, x, z, PAD_Y + h, 0.9, 0.7, 0.32, 'pennant', 1);
}

/**
 * A Japanese mon on a maku curtain: a small white diamond with a dark core, on the outer face of the
 * run from (x0, z0) to (x1, z1) at height y.
 */
function mon(m: Mesher, x0: number, z0: number, x1: number, z1: number, y: number, size: number): void {
  const mx = (x0 + x1) / 2;
  const mz = (z0 + z1) / 2;
  const len = Math.hypot(x1 - x0, z1 - z0);
  const ux = (x1 - x0) / len;
  const uz = (z1 - z0) / len;
  // Outward normal (away from the centre).
  let nx = -uz;
  let nz = ux;
  if (nx * mx + nz * mz < 0) {
    nx = -nx;
    nz = -nz;
  }
  const off = 0.03;
  const p = (u: number, v: number, k: number): [number, number, number] => [mx + ux * u + nx * k, y + v, mz + uz * u + nz * k];
  m.set(COMMON.white).panel(p(0, size, off), p(size, 0, off), p(0, -size, off), p(-size, 0, off), [nx, 0, nz]);
  const c = size * 0.45;
  m.set(COMMON.black).panel(p(0, c, off * 2), p(c, 0, off * 2), p(0, -c, off * 2), p(-c, 0, off * 2), [nx, 0, nz]);
}

function japan(m: Mesher, s: Style): void {
  const cloth = clothOf(s);
  // Maku screens round the camp, open at the front.
  const R = 6.2;
  const pts: number[] = [];
  const n = 9;
  for (let i = 0; i <= n; i++) {
    const a = Math.PI * 0.2 + (i / n) * Math.PI * 1.6;
    pts.push(ax(a, R), az(a, R));
  }
  maku(m, s, pts, 1.7);
  for (let i = 0; i + 3 < pts.length; i += 2) {
    if ((i / 2) % 2 === 1) continue;
    mon(m, pts[i]!, pts[i + 1]!, pts[i + 2]!, pts[i + 3]!, PAD_Y + 1.1, 0.36);
  }
  for (const a of [Math.PI * 0.55, Math.PI, Math.PI * 1.45]) tent(m, ax(a, 4.0), az(a, 4.0), 2.4, 1.7, 1.4, doorIn(a), cloth);
  // The general's camp stool and nobori by the open front.
  m.set(s.timber).block(0, PAD_Y, -2.2, 0.5, 0.45, 0.5);
  for (const sx of [-1, 1]) banner(m, s, sx * 2.6, 5.2, PAD_Y, 5.2, 0.55, 2.2, 'nobori', sx < 0 ? 1 : -1);
}

function egypt(m: Mesher, s: Style): void {
  const cloth = clothOf(s);
  const k = 5;
  for (let i = 0; i < k; i++) {
    const a = Math.PI * 0.35 + (i / (k - 1)) * Math.PI * 1.3;
    stripedTent(m, ax(a, 4.6), az(a, 4.6), 2.8, 2.0, 1.6, doorIn(a), cloth, 5);
  }
  const l = m.layer;
  m.layer = Layer.Prop;
  for (const [x, z] of [
    [2.2, 3.4],
    [2.8, 2.8],
  ] as const) barrel(m, s, x, z, 0.3, 0.8);
  crate(m, s, -2.6, PAD_Y, 3.2, 0.7, 0.3);
  m.layer = l;
  banner(m, s, 0.9, -1.4, PAD_Y, 6.0, 1.4, 0.9, 'flag', 1);
}

function england(m: Mesher, s: Style): void {
  const cloth = clothOf(s);
  const k = 4;
  for (let i = 0; i < k; i++) {
    const a = Math.PI * 0.4 + (i / (k - 1)) * Math.PI * 1.2;
    pavilion(m, s, ax(a, 4.7), az(a, 4.7), 1.35, 3.0, cloth);
  }
  // A small ridge tent and a rack of spears at the front.
  tent(m, ax(Math.PI * 1.75, 4.6), az(Math.PI * 1.75, 4.6), 2.2, 1.6, 1.3, doorIn(Math.PI * 1.75), tone(cloth, 0.95));
  const l = m.layer;
  m.layer = Layer.Prop;
  weaponRack(m, s, 2.8, 3.4, 1.6, 0.5);
  m.layer = l;
  banner(m, s, -0.9, -1.4, PAD_Y, 6.2, 1.5, 1.0, 'flag', 1);
}

function rome(m: Mesher, s: Style): void {
  const cloth = s.era === 4 ? clothOf(s) : LEATHER;
  // Two rows of contubernium tents each side of the aisle, doors on the aisle.
  for (const x of [-4.4, -2.2, 2.2, 4.4]) {
    for (const z of [1.5, 3.7]) tent(m, x, z, 1.9, 1.5, 1.2, x > 0 ? 0 : Math.PI, tone(cloth, z > 2 ? 1 : 0.94));
  }
  // The praetorium at the head of the aisle in the owner's stripes, the aquila and a vexillum by it.
  stripedTent(m, 0, -3.9, 3.4, 2.4, 2.0, 0, s.era === 4 ? cloth : mix(COMMON.canvas, s.accent2, 0.35), 7);
  aquila(m, s, -1.3, -1.9, 3.6);
  banner(m, s, 1.4, -1.9, PAD_Y, 4.6, 1.0, 0.8, 'flag', 1);
  const l = m.layer;
  m.layer = Layer.Prop;
  weaponRack(m, s, -3.4, -3.6, 1.6, Math.PI / 2);
  m.layer = l;
}

/** A full-size ladder on a trestle, and a stack of supplies across the lane. */
function workshop(m: Mesher, s: Style): void {
  const prior = m.layer;
  m.layer = Layer.Prop;
  m.push().move(1.55, PAD_Y, 5.07).turn(0.18);
  for (const side of [-1, 1]) {
    const x = side * 0.5;
    m.set(s.timber).beam([x, 0, -0.48], [x, 2.24, 0.03], 0.12);
    m.set(s.wood).beam([x, 0, 0.63], [x, 3.35, -0.17], 0.15);
  }
  m.set(s.timber).block(0, 2.08, 0, 1.46, 0.15, 0.14);
  for (let i = 0; i < 7; i++) {
    const y = 0.31 + i * 0.455;
    m.set(s.fresh).block(0, y, 0.63 - 0.8 * y / 3.35, 1.21, 0.095, 0.12);
  }
  m.pop();
  crate(m, s, -1.52, PAD_Y, 5.14, 0.95, 0.17);
  crate(m, s, -1.55, PAD_Y + 0.95, 5.1, 0.67, -0.07);
  barrel(m, s, -0.83, 4.7, 0.29, 0.73);
  m.layer = prior;
}

/** The siege camp model of a nation and era. */
export function siegeCamp(m: Mesher, s: Style, w: number, d: number): void {
  const radius = Math.min(w, d) * 0.47;
  // Trampled ground round the fire.
  m.set(COMMON.soilDark).cyl(0, 0, -4, PAD_Y - 0.13, radius + 0.25, radius + 0.25, 12, false);
  m.set(mix(s.ground, COMMON.dirt, 0.55)).cyl(0, 0, PAD_Y - 0.13, PAD_Y + 0.01, radius + 0.25, radius, 12);
  m.set(COMMON.dirt).cyl(0, 0, PAD_Y, PAD_Y + 0.02, 2.5, 2.45, 10);
  m.set(COMMON.ash).cyl(0, 0, PAD_Y, PAD_Y + 0.035, 1.15, 1.12, 9);
  workshop(m, s);
  firePit(m, s);
  if (s.nation === 'japan') japan(m, s);
  else if (s.nation === 'egypt') egypt(m, s);
  else if (s.nation === 'rome') rome(m, s);
  else england(m, s);
}

/** What a camp going up shows besides its rising tents: rolled canvas, a bundle of poles and stakes. */
export function campSite(m: Mesher, s: Style, hw: number, hd: number): void {
  const cloth = clothOf(s);
  m.set(cloth);
  for (let i = 0; i < 3; i++) m.rod([-hw + 1.2, PAD_Y + 0.22 + i * 0.36, hd - 1.6 - (i % 2) * 0.1], [-hw + 3.2, PAD_Y + 0.22 + i * 0.36, hd - 1.6], 0.2, 7);
  m.set(s.fresh);
  for (let i = 0; i < 5; i++) m.rod([hw - 3.6, PAD_Y + 0.08 + (i % 2) * 0.12, hd - 1.2 - i * 0.14], [hw - 0.8, PAD_Y + 0.08 + (i % 2) * 0.12, hd - 1.2 - i * 0.14], 0.05, 5);
  m.set(s.timber);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    m.block(ax(a, 5.5), PAD_Y - 0.1, az(a, 5.5), 0.08, 0.5, 0.08);
  }
}
