// Forge models (play-test round 10b, docs/IDEAS_round10.md section 6), per nation and era: a smithy
// at the back and a work yard in front with the hearth, its bellows, the anvil and the quench trough,
// where two smith figures work (render/forgeWork.ts FORGE_SPOTS, drawn by units/ForgeSmiths.ts).
// Japan: a Kaji-ba, a timber smithy with a tiled roof and a raised smoke louver, a shimenawa rope with
// white paper strips over the clay hearth, box bellows, bales of charcoal; a clay tatara furnace from
// era 2. Egypt: an Armoury, an open mudbrick yard under a reed awning with a store room, a hearth on
// the floor with crucibles in it, foot bellows (as in the tomb of Rekhmire) and oxhide copper ingots;
// a Mamluk iwan with a domed vent from era 2. England: a Smithy of stone, thatched (slate from era 3),
// with a big stone chimney over the raised hearth, horseshoes on the wall and a mail shirt on a stand;
// a water wheel turning a tilt hammer from era 2. Rome: a Fabrica of brick and tile with a short
// colonnade, racks of shields, segmented armour on a stand and a small altar to Vulcan; Byzantine
// stone bands in the brick and a low dome from era 2. The model faces +z on a 9 by 8 m footprint.

import { FORGE_SPOTS, type ForgeSpots } from '../../forgeWork';
import { lin } from '../../world/palette';
import { Layer, type Mesher } from './Mesher';
import { band, banner, chimney, gableRoof, hall, onFace, pad, PAD_Y, patch, plinthOf, roofVent, wallTopOf } from './parts';
import { barrel, crate, sack, trough } from './props';
import { domeOnDrum } from './forms';
import { colonnade } from './rome';
import { COMMON, mix, tone, type Style } from './style';

export { FORGE_SPOTS, type ForgeSpots } from '../../forgeWork';

/** Glowing coals, a clay hearth, copper and leather. */
const EMBER = lin(0xd8602a);
const CLAY = lin(0xa8825e);
const COPPER = lin(0xb87333);
const LEATHER = lin(0x5a3a24);

/** Run `fn` on the prop layer (small yard things hide early in strategic zoom, with the smiths). */
function props(m: Mesher, fn: () => void): void {
  const l = m.layer;
  m.layer = Layer.Prop;
  fn();
  m.layer = l;
}

export function forge(m: Mesher, s: Style, w: number, d: number, workshop = fabricaHall): void {
  const hw = w / 2;
  const hd = d / 2;
  const sp = FORGE_SPOTS[s.nation];
  pad(m, w, d, s.ground);
  // The work yard: packed earth darkened by cinders.
  patch(m, -hw + 0.3, -0.7, hw - 0.3, hd - 0.3, mix(s.ground, COMMON.ash, 0.3));
  if (s.nation === 'japan') kajiba(m, s, sp);
  else if (s.nation === 'egypt') armoury(m, s, sp, hw, hd);
  else if (s.nation === 'england') smithy(m, s, sp);
  else {
    workshop(m, s);
    fabricaYard(m, s, sp);
  }
  props(m, () => {
    anvil(m, s, sp);
    trough(m, s, sp.quench[0], sp.quench[2], 1.3, 0);
    // A finished blade cooling across the trough's end.
    m.set(s.metal).box(sp.quench[0] - 0.75, PAD_Y + 0.55, sp.quench[2] - 0.03, sp.quench[0] - 0.05, PAD_Y + 0.58, sp.quench[2] + 0.03);
  });
  if (s.nation === 'japan') banner(m, s, hw - 0.5, hd - 0.5, PAD_Y, 5.0, 0.7, 2.4, 'nobori', -1);
  // Egypt's stands inside the yard wall.
  else if (s.nation === 'egypt') banner(m, s, hw - 0.75, hd - 0.75, PAD_Y, 5.2, 1.2, 0.8, 'flag', -1);
  else banner(m, s, hw - 0.4, hd - 0.45, PAD_Y, 5.2, 1.2, 0.8, 'flag', -1);
}

/** The anvil at the smith's spot: a low iron block on a sunk log (kneeling smiths) or an anvil with a horn on a stump. */
function anvil(m: Mesher, s: Style, sp: ForgeSpots): void {
  const [x, top, z] = sp.anvil;
  const iron = s.era === 1 && s.nation !== 'england' && s.nation !== 'rome' ? tone(s.metal, 1.1) : s.metal;
  if (sp.kneel) {
    m.set(s.wood).cyl(x, z, PAD_Y - 0.05, top - 0.12, 0.26, 0.24, 7);
    m.set(iron).box(x - 0.13, top - 0.12, z - 0.22, x + 0.13, top, z + 0.22);
    return;
  }
  m.set(s.wood).cyl(x, z, PAD_Y - 0.05, top - 0.26, 0.3, 0.26, 7);
  m.set(iron);
  m.box(x - 0.1, top - 0.26, z - 0.18, x + 0.1, top - 0.08, z + 0.18);
  m.box(x - 0.13, top - 0.08, z - 0.3, x + 0.13, top, z + 0.24);
  // The horn toward the front.
  m.rod([x, top - 0.05, z + 0.24], [x, top - 0.04, z + 0.52], 0.06, 5);
}

/** A hearth block (w by d, `col`) under the spot's fire bed, with coals glowing on it. */
function hearthBlock(m: Mesher, sp: ForgeSpots, w: number, d: number, col: readonly [number, number, number]): void {
  const [x, y, z] = sp.hearth;
  const top = y - 0.04;
  m.set(col).box(x - w / 2, PAD_Y - 0.05, z - d / 2, x + w / 2, top, z + d / 2);
  m.set(COMMON.charred).box(x - w / 2 + 0.12, top, z - d / 2 + 0.12, x + w / 2 - 0.12, top + 0.04, z + d / 2 - 0.12);
  m.set(EMBER).box(x - 0.24, top + 0.02, z - 0.18, x + 0.24, top + 0.07, z + 0.18);
}

/** A lever bellows between the helper and the hearth: a leather wedge on a frame, its pole toward the helper. */
function leverBellows(m: Mesher, s: Style, sp: ForgeSpots): void {
  const x = sp.helper[0] + 0.72;
  const z = sp.helper[1];
  const [hx, hy, hz] = sp.hearth;
  m.set(s.wood).box(x - 0.25, PAD_Y + 0.3, z - 0.42, x + 0.25, PAD_Y + 0.36, z + 0.42);
  m.set(LEATHER).frustum(x, z, PAD_Y + 0.36, PAD_Y + 0.62, 0.48, 0.8, 0.44, 0.3);
  m.set(s.wood).box(x - 0.25, PAD_Y + 0.62, z - 0.42, x + 0.25, PAD_Y + 0.68, z + 0.42);
  m.set(s.timber);
  for (const sz of [-1, 1]) m.box(x - 0.04, PAD_Y, z + sz * 0.45 - 0.04, x + 0.04, PAD_Y + 0.36, z + sz * 0.45 + 0.04);
  // The nozzle into the fire and the pumping pole on its post.
  m.set(s.metal).rod([x + 0.25, PAD_Y + 0.45, z], [hx - 0.45, hy - 0.08, hz], 0.05, 5);
  m.set(s.timber).box(x - 0.42, PAD_Y, z - 0.05, x - 0.34, PAD_Y + 1.25, z + 0.05);
  m.beam([x - 0.38, PAD_Y + 1.2, z], [x + 0.05, PAD_Y + 0.7, z], 0.06);
}

// ---------------------------------------------------------------------------------------------
// Japan: Kaji-ba.
// ---------------------------------------------------------------------------------------------

function kajiba(m: Mesher, s: Style, sp: ForgeSpots): void {
  // Tiled in every era (the first age's thatch would not take the sparks).
  const ts: Style = s.era === 1 ? { ...s, roof: COMMON.slate, roofEdge: COMMON.slateEdge } : s;
  const cx = -1.3;
  const cz = -2.2;
  const bw = 5.4;
  const bd = 2.6;
  const h = 2.6;
  const top = hall(m, ts, cx, cz, bw, bd, h, { roof: 'curved', ov: 0.35, rise: 1.25, doorX: 0.6, doorW: 1.4 }) - 0.3;
  // The raised smoke louver on the ridge, over the inner hearth.
  const lx = cx - 0.7;
  m.set(s.timber).box(lx - 0.55, top - 0.15, cz - 0.3, lx + 0.55, top + 0.4, cz + 0.3);
  m.set(tone(s.timber, 0.6)).box(lx - 0.45, top + 0.05, cz - 0.31, lx + 0.45, top + 0.32, cz + 0.31);
  gableRoof(m, lx, cz, 1.1, 0.6, top + 0.4, 0.35, 0.18, true, ts.roof, ts.roofEdge, s.timber, 0.06, 0, 'slate');
  m.vent(lx, top + 0.45, cz);
  // The clay hearth (hodo) on the floor, box bellows beside it, and its smoke rising in the yard.
  props(m, () => {
    hearthBlock(m, sp, 1.2, 1.0, CLAY);
    const bx = sp.helper[0] + 0.72;
    const bz = sp.helper[1];
    m.set(s.wood).box(bx - 0.24, PAD_Y, bz - 0.45, bx + 0.24, PAD_Y + 0.55, bz + 0.45);
    m.set(s.timber).box(bx - 0.26, PAD_Y + 0.55, bz - 0.47, bx + 0.26, PAD_Y + 0.6, bz + 0.47);
    // The push rod toward the helper, and the tuyere into the fire.
    m.rod([bx - 0.24, PAD_Y + 0.38, bz], [bx - 0.5, PAD_Y + 0.42, bz], 0.03, 4);
    m.box(bx - 0.56, PAD_Y + 0.3, bz - 0.2, bx - 0.5, PAD_Y + 0.5, bz + 0.2);
    m.set(CLAY).rod([bx + 0.24, PAD_Y + 0.2, bz], [sp.hearth[0] - 0.5, PAD_Y + 0.25, sp.hearth[2]], 0.07, 5);
    // A heap of charcoal by the hearth.
    m.set(COMMON.coal).frustum(sp.hearth[0] + 0.2, sp.hearth[2] + 1.05, PAD_Y, PAD_Y + 0.3, 0.9, 0.6, 0.4, 0.25);
  });
  shimenawa(m, s, sp);
  // Bales of charcoal (straw tawara) stacked by the right wall.
  props(m, () => {
    for (let i = 0; i < 5; i++) {
      const row = i < 3 ? 0 : 1;
      const x = 3.0 + (row === 0 ? (i - 1) * 0.62 : (i - 3.5) * 0.62);
      const y = PAD_Y + 0.26 + row * 0.44;
      const z = 2.0;
      m.set(COMMON.straw2).rod([x, y, z - 0.42], [x, y, z + 0.42], 0.26, 6);
      m.set(COMMON.rope).rod([x, y, z - 0.2], [x, y, z - 0.14], 0.275, 6, false);
      m.rod([x, y, z + 0.14], [x, y, z + 0.2], 0.275, 6, false);
    }
    barrel(m, s, 3.8, 0.4, 0.3, 0.8);
  });
  if (s.era >= 2) tatara(m, s);
}

/** The shimenawa: a straw rope with white paper strips (shide) hung over the hearth between two posts. */
function shimenawa(m: Mesher, s: Style, sp: ForgeSpots): void {
  const [hx, , hz] = sp.hearth;
  const z = hz - 0.55;
  const x0 = hx - 0.8;
  const x1 = hx + 0.8;
  m.set(s.timber);
  for (const x of [x0, x1]) m.box(x - 0.08, PAD_Y, z - 0.08, x + 0.08, PAD_Y + 2.45, z + 0.08);
  m.box(x0 - 0.2, PAD_Y + 2.3, z - 0.1, x1 + 0.2, PAD_Y + 2.45, z + 0.1);
  // The rope sags between the posts.
  const y = PAD_Y + 2.15;
  m.set(COMMON.straw);
  m.rod([x0, y, z], [hx - 0.3, y - 0.2, z], 0.07, 5);
  m.rod([hx - 0.3, y - 0.2, z], [hx + 0.3, y - 0.2, z], 0.07, 5);
  m.rod([hx + 0.3, y - 0.2, z], [x1, y, z], 0.07, 5);
  m.set(COMMON.white);
  for (const x of [hx - 0.55, hx - 0.15, hx + 0.25, hx + 0.6]) {
    const yy = y - (Math.abs(x - hx) < 0.35 ? 0.24 : 0.12);
    m.panel([x - 0.05, yy, z], [x + 0.05, yy, z], [x + 0.05, yy - 0.18, z], [x - 0.05, yy - 0.18, z], [0, 0, 1]);
    m.panel([x - 0.02, yy - 0.18, z], [x + 0.08, yy - 0.18, z], [x + 0.08, yy - 0.36, z], [x - 0.02, yy - 0.36, z], [0, 0, 1]);
  }
}

/** The tatara: a long clay box furnace for iron sand, under a small roof on four posts. */
function tatara(m: Mesher, s: Style): void {
  const x = 3.1;
  const z = -2.3;
  m.set(CLAY).frustum(x, z, PAD_Y - 0.05, PAD_Y + 1.05, 1.0, 2.0, 0.75, 1.8);
  m.set(COMMON.charred).box(x - 0.3, PAD_Y + 1.05, z - 0.8, x + 0.3, PAD_Y + 1.1, z + 0.8);
  m.set(EMBER).box(x - 0.15, PAD_Y + 1.06, z - 0.6, x + 0.15, PAD_Y + 1.12, z + 0.6);
  // Slag run out at its foot.
  m.set(COMMON.ash).box(x - 0.9, PAD_Y - 0.02, z - 0.6, x - 0.5, PAD_Y + 0.06, z + 0.6);
  m.set(s.timber);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.box(x + sx * 0.95 - 0.07, PAD_Y, z + sz * 1.25 - 0.07, x + sx * 0.95 + 0.07, PAD_Y + 2.6, z + sz * 1.25 + 0.07);
  // Its smoke leaves at the ridge of the shelter roof.
  roofVent(m, x, z, gableRoof(m, x, z, 2.0, 2.6, PAD_Y + 2.6, 0.7, 0.2, false, s.roof, s.roofEdge, s.timber, 0.08, 0, 'slate'));
}

// ---------------------------------------------------------------------------------------------
// Egypt: Armoury.
// ---------------------------------------------------------------------------------------------

function armoury(m: Mesher, s: Style, sp: ForgeSpots, hw: number, hd: number): void {
  const cx = -1.0;
  const cz = -2.4;
  if (s.era === 1) {
    // A mudbrick store room at the back of the yard.
    hall(m, s, cx, cz, 5.0, 2.2, 2.4, { roof: 'flat', ov: 0.06, windows: false, doorW: 1.0 });
  } else {
    // A Mamluk iwan: a tall vaulted hall open to the yard under a pointed arch, a domed vent on its roof.
    const h = 3.8;
    hall(m, s, cx, cz, 5.0, 2.2, h, { roof: 'flat', ov: 0.06, windows: false, door: false });
    const y0 = PAD_Y + plinthOf(s);
    onFace(m, cx, cz, 5.0, 2.2, 0, () => {
      m.set(s.trim).box(-1.45, y0, -0.02, 1.45, y0 + 2.75, 0.06);
      m.tri([-1.45, y0 + 2.75, 0.06], [1.45, y0 + 2.75, 0.06], [0, y0 + 3.55, 0.06], [0, 0, 1]);
      const dark = tone(s.wall, 0.32);
      m.set(dark).box(-1.2, y0, 0.0, 1.2, y0 + 2.7, 0.08);
      m.tri([-1.2, y0 + 2.7, 0.08], [1.2, y0 + 2.7, 0.08], [0, y0 + 3.35, 0.08], [0, 0, 1]);
      m.set(s.accent).box(-1.6, y0 + 3.62, -0.02, 1.6, y0 + 3.72, 0.07);
    });
    const dx = cx + 1.4;
    const vent = domeOnDrum(m, s, dx, cz, 0.55, wallTopOf(s, h) + 0.18, 0.45, s.era === 3 ? COMMON.lead : s.wall2, 8);
    m.vent(dx, vent - 0.6, cz);
  }
  // Low mudbrick walls round the yard, open in front of the anvil.
  const wh = 1.1;
  m.set(tone(s.wall, 0.95));
  m.box(-hw + 0.1, PAD_Y - 0.1, -1.1, -hw + 0.4, PAD_Y + wh, hd - 0.1);
  m.box(hw - 0.4, PAD_Y - 0.1, -1.1, hw - 0.1, PAD_Y + wh, hd - 0.1);
  m.box(-hw + 0.4, PAD_Y - 0.1, hd - 0.4, -1.4, PAD_Y + wh, hd - 0.1);
  m.box(2.4, PAD_Y - 0.1, hd - 0.4, hw - 0.4, PAD_Y + wh, hd - 0.1);
  m.set(s.wall2);
  for (const [x0, x1, z0, z1] of [
    [-hw + 0.08, -hw + 0.42, -1.12, hd - 0.08],
    [hw - 0.42, hw - 0.08, -1.12, hd - 0.08],
  ] as const) m.box(x0, PAD_Y + wh, z0, x1, PAD_Y + wh + 0.08, z1);
  // A reed awning on palm posts over the hearth and the bellows.
  const ax0 = -3.95;
  const ax1 = -0.9;
  const az0 = -0.6;
  const az1 = 1.6;
  m.set(s.timber);
  for (const [x, z] of [
    [ax0 + 0.15, az0 + 0.15],
    [ax1 - 0.15, az0 + 0.15],
    [ax0 + 0.15, az1 - 0.15],
    [ax1 - 0.15, az1 - 0.15],
  ] as const) m.cyl(x, z, PAD_Y, PAD_Y + 2.5, 0.09, 0.08, 5, false);
  m.set(COMMON.straw2).box(ax0, PAD_Y + 2.5, az0, ax1, PAD_Y + 2.58, az1);
  m.set(tone(COMMON.straw2, 0.85));
  for (let i = 1; i < 6; i++) {
    const x = ax0 + ((ax1 - ax0) * i) / 6;
    m.box(x - 0.04, PAD_Y + 2.58, az0, x + 0.04, PAD_Y + 2.62, az1);
  }
  props(m, () => {
    // The hearth: a ring of mudbrick on the floor with crucibles in the coals.
    hearthBlock(m, sp, 1.1, 0.9, tone(s.wall, 0.8));
    const [hx, hy, hz] = sp.hearth;
    m.set(CLAY);
    for (const [ox, oz] of [
      [-0.18, 0.05],
      [0.2, -0.08],
    ] as const) m.cyl(hx + ox, hz + oz, hy - 0.04, hy + 0.2, 0.08, 0.12, 6);
    // Foot bellows: two pots with leather tops at the helper's feet, reed pipes to the fire.
    const [px, pz] = sp.helper;
    for (const sz of [-1, 1]) {
      const z = pz + sz * 0.34;
      m.set(CLAY).cyl(px, z, PAD_Y, PAD_Y + 0.18, 0.24, 0.22, 7);
      m.set(LEATHER).cyl(px, z, PAD_Y + 0.18, PAD_Y + 0.24, 0.22, 0.12, 7);
      m.set(COMMON.straw2).rod([px + 0.2, PAD_Y + 0.1, z], [hx - 0.5, hy - 0.08, hz + sz * 0.1], 0.035, 4);
      // The pull cord rising from each skin.
      m.set(COMMON.rope).box(px - 0.01, PAD_Y + 0.24, z - 0.01, px + 0.01, PAD_Y + 0.95, z + 0.01);
    }
    // Copper ingots in the oxhide shape, stacked crosswise, and sacks of charcoal.
    for (let i = 0; i < 4; i++) oxhide(m, 3.2, 1.6, PAD_Y + i * 0.07, i % 2 === 0 ? 0 : Math.PI / 2);
    oxhide(m, 2.4, 2.3, PAD_Y, 0.3);
    sack(m, 3.6, 0.3, 0.2, tone(COMMON.canvas, 0.7));
    sack(m, 3.0, 0.2, -0.3, tone(COMMON.canvas, 0.7));
    m.set(COMMON.coal).frustum(sp.hearth[0] + 0.3, sp.hearth[2] + 1.0, PAD_Y, PAD_Y + 0.25, 0.8, 0.5, 0.35, 0.2);
  });
  // The hearth's smoke gathers under the awning and comes up through the reeds.
  m.vent(sp.hearth[0], PAD_Y + 2.62, sp.hearth[2]);
}

/** A copper ingot cast in the oxhide shape: a flat slab with four splayed corners. */
function oxhide(m: Mesher, x: number, z: number, y: number, rot: number): void {
  m.push().move(x, 0, z).turn(rot);
  m.set(COPPER).box(-0.28, y, -0.17, 0.28, y + 0.06, 0.17);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.box(sx * 0.24, y, sz * 0.14 - 0.06, sx * 0.24 + sx * 0.1, y + 0.06, sz * 0.14 + 0.06);
  m.pop();
}

// ---------------------------------------------------------------------------------------------
// England: Smithy.
// ---------------------------------------------------------------------------------------------

function smithy(m: Mesher, s: Style, sp: ForgeSpots): void {
  const cx = -1.3;
  const cz = -2.2;
  const bw = 5.4;
  const bd = 2.6;
  const h = 2.4;
  const thatch = s.era <= 2;
  const top = hall(m, s, cx, cz, bw, bd, h, { roof: thatch ? 'thatch' : 'slate', wall: s.stone, ov: 0.35, rise: thatch ? 1.6 : 1.2, ridgeX: true, doorX: 0.9, doorW: 1.2 });
  const [hx, hy, hz] = sp.hearth;
  // The raised stone hearth, its hood and the big stone chimney up the smithy's front.
  m.set(tone(s.stone, 0.9)).box(hx - 0.6, PAD_Y - 0.05, cz + bd / 2 - 0.05, hx + 0.6, wallTopOf(s, h) + 0.6, hz - 0.35);
  m.set(s.stone).frustum(hx, hz - 0.25, PAD_Y + 1.7, PAD_Y + 2.5, 1.4, 1.1, 1.0, 0.55);
  chimney(m, s, hx, cz + bd / 2 + 0.1, wallTopOf(s, h) + 0.6, top + 0.5, 0.8);
  props(m, () => {
    hearthBlock(m, sp, 1.3, 1.0, s.stone);
    leverBellows(m, s, sp);
  });
  // Horseshoes nailed up on the smithy's front, right of the door.
  onFace(m, cx, cz, bw, bd, 0, () => {
    m.set(s.metal);
    for (let i = 0; i < 5; i++) {
      const u = 1.85 + (i % 3) * 0.28 - (i >= 3 ? 0.14 : 0);
      const y = PAD_Y + plinthOf(s) + 1.7 - (i >= 3 ? 0.32 : 0);
      m.box(u - 0.1, y, 0.0, u - 0.06, y + 0.18, 0.05);
      m.box(u + 0.06, y, 0.0, u + 0.1, y + 0.18, 0.05);
      m.box(u - 0.1, y - 0.04, 0.0, u + 0.1, y, 0.05);
    }
  });
  props(m, () => {
    // A mail shirt on its stand, a barrel and a crate of iron.
    const mx = 3.3;
    const mz = 1.7;
    m.set(s.timber).box(mx - 0.05, PAD_Y, mz - 0.05, mx + 0.05, PAD_Y + 1.55, mz + 0.05);
    m.box(mx - 0.4, PAD_Y + 1.42, mz - 0.04, mx + 0.4, PAD_Y + 1.5, mz + 0.04);
    m.box(mx - 0.25, PAD_Y, mz - 0.04, mx + 0.25, PAD_Y + 0.06, mz + 0.04);
    const mail = mix(s.metal, COMMON.gravel, 0.45);
    m.set(mail).frustum(mx, mz, PAD_Y + 0.62, PAD_Y + 1.46, 0.46, 0.26, 0.5, 0.24);
    m.set(tone(mail, 0.88));
    for (const sx of [-1, 1]) m.beam([mx + sx * 0.25, PAD_Y + 1.38, mz], [mx + sx * 0.42, PAD_Y + 1.02, mz], 0.13);
    barrel(m, s, 3.9, 0.3, 0.3, 0.85);
    crate(m, s, 2.7, PAD_Y, 0.35, 0.55, 0.2);
  });
  if (s.era >= 2) waterWheel(m, s);
}

/** A water wheel in a stone leat on the right, turning a tilt hammer on its frame. */
function waterWheel(m: Mesher, s: Style): void {
  const wx = 4.0;
  const wz = -2.3;
  const r = 1.2;
  const wy = PAD_Y + 1.25;
  m.set(s.stone).box(3.55, PAD_Y - 0.25, -3.9, 4.45, PAD_Y + 0.25, -0.7);
  m.set(COMMON.water).box(3.68, PAD_Y + 0.05, -3.88, 4.32, PAD_Y + 0.2, -0.72);
  m.set(s.wood).rod([wx - 0.12, wy, wz], [wx + 0.12, wy, wz], r, 12);
  m.set(s.timber);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    m.tbox(wx, wy + Math.cos(a) * r - 0.06, wz + Math.sin(a) * r, 0.3, 0.12, 0.3, 0);
  }
  // The axle into the shed and the hammer it trips.
  m.rod([2.2, wy, wz], [wx + 0.16, wy, wz], 0.1, 6);
  m.set(s.timber).box(2.3, PAD_Y, -3.2, 2.5, PAD_Y + 1.6, -3.0);
  m.box(1.9, PAD_Y, -3.2, 2.1, PAD_Y + 1.6, -3.0);
  m.beam([2.2, PAD_Y + 1.15, -3.1], [2.2, PAD_Y + 0.9, -1.2], 0.14);
  m.set(s.metal).box(2.05, PAD_Y + 0.6, -1.35, 2.35, PAD_Y + 0.95, -1.05);
  m.set(tone(s.stone, 0.8)).box(2.0, PAD_Y - 0.05, -1.4, 2.4, PAD_Y + 0.55, -1.0);
}

// ---------------------------------------------------------------------------------------------
// Rome: Fabrica.
// ---------------------------------------------------------------------------------------------

function fabricaHall(m: Mesher, s: Style): void {
  const cx = -1.2;
  const cz = -2.5;
  const bw = 5.6;
  const bd = 2.2;
  const h = 2.8;
  const brick = s.era === 4 ? s.wall : COMMON.brick;
  const byz = s.era >= 2;
  hall(m, s, cx, cz, bw, bd, h, { roof: byz ? 'flat' : 'tile', wall: brick, ov: byz ? 0.06 : 0.3, rise: 0.8, ridgeX: true, doorX: 0.6, doorW: 1.4 });
  if (byz) {
    // Byzantine courses: bands of stone through the brick, and a low tiled dome.
    const y0 = PAD_Y + plinthOf(s);
    m.set(s.stone);
    for (let k = 1; k <= 3; k++) band(m, cx, cz, bw, bd, y0 + k * 0.68, y0 + k * 0.68 + 0.14, 0.02);
    domeOnDrum(m, s, cx - 0.6, cz, 0.95, wallTopOf(s, h) + 0.18, 0.4, s.roof, 10);
  }
}

function fabricaYard(m: Mesher, s: Style, sp: ForgeSpots): void {
  // A short colonnade before the workshop, under a tiled lean-to.
  const zc = -0.75;
  const ch = 2.4;
  colonnade(m, s, -3.9, 1.3, zc, PAD_Y, ch, 4, 0.13, s.stone);
  const zw = -1.4;
  m.set(s.roof).slab([-4.15, PAD_Y + ch + 0.35, zc + 0.3], [1.55, PAD_Y + ch + 0.35, zc + 0.3], [1.55, PAD_Y + ch + 0.75, zw], [-4.15, PAD_Y + ch + 0.75, zw], 0.1, [0, 1, 1]);
  m.set(s.roofEdge).box(-4.15, PAD_Y + ch + 0.22, zc + 0.24, 1.55, PAD_Y + ch + 0.36, zc + 0.36);
  props(m, () => {
    hearthBlock(m, sp, 1.2, 1.0, COMMON.brick);
    leverBellows(m, s, sp);
  });
  // The hearth's smoke rolls up over the edge of the lean-to.
  m.vent(sp.hearth[0], PAD_Y + ch + 0.5, zc);
  props(m, () => {
    // A rack of scuta in the owner's colour.
    m.set(s.timber);
    m.box(2.2, PAD_Y, 0.1, 2.3, PAD_Y + 1.3, 0.2);
    m.box(4.2, PAD_Y, 0.1, 4.3, PAD_Y + 1.3, 0.2);
    m.box(2.2, PAD_Y + 1.15, 0.1, 4.3, PAD_Y + 1.25, 0.2);
    for (let i = 0; i < 4; i++) {
      const x = 2.55 + i * 0.48;
      m.player(i % 2 === 0 ? 1 : 0.88).tbox(x, PAD_Y + 0.05, 0.38, 0.42, 1.0, 0.06, 0);
      m.set(COMMON.gold).block(x, PAD_Y + 0.48, 0.42, 0.14, 0.14, 0.04);
    }
    // Segmented armour on a stand: iron hoops round the body and the shoulder plates.
    const ax = 3.4;
    const az = 1.9;
    m.set(s.timber).box(ax - 0.05, PAD_Y, az - 0.05, ax + 0.05, PAD_Y + 1.6, az + 0.05);
    m.box(ax - 0.25, PAD_Y, az - 0.04, ax + 0.25, PAD_Y + 0.06, az + 0.04);
    const iron = mix(s.metal, COMMON.white, 0.25);
    for (let k = 0; k < 4; k++) {
      const y = PAD_Y + 0.85 + k * 0.15;
      m.set(k % 2 === 0 ? iron : tone(iron, 0.85)).frustum(ax, az, y, y + 0.14, 0.42 + k * 0.02, 0.26, 0.44 + k * 0.02, 0.27);
    }
    m.set(iron);
    for (const sx of [-1, 1]) m.box(ax + sx * 0.12, PAD_Y + 1.45, az - 0.15, ax + sx * 0.34, PAD_Y + 1.55, az + 0.15);
    // The altar of Vulcan, a little fire on it.
    const vx = -3.6;
    const vz = 3.2;
    m.set(s.stone).box(vx - 0.3, PAD_Y, vz - 0.25, vx + 0.3, PAD_Y + 0.8, vz + 0.25);
    m.set(tone(s.stone, 1.08)).box(vx - 0.36, PAD_Y + 0.8, vz - 0.31, vx + 0.36, PAD_Y + 0.9, vz + 0.31);
    m.set(EMBER).cyl(vx, vz, PAD_Y + 0.9, PAD_Y + 1.02, 0.14, 0.06, 6);
    crate(m, s, 1.9, PAD_Y, 3.2, 0.55, -0.2);
  });
}
