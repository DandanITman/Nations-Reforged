// Economy building models: Farm, Woodcutter Camp and Mine, per nation and era (docs/TECH.md 22.4).
// The farm's crops are a separate instanced layer (crops.ts) that grows and ripens; the field here is
// the tilled ground, furrows, edges and the little hut.

import type { NationId } from '../../../data/nations';
import { localFieldStop } from '../../../sim/economy/work';
import { COMMON, mix, tone, type Style } from './style';
import type { Mesher } from './Mesher';
import { banner, chimney, hall, pad, PAD_Y, patch } from './parts';
import { domeOnDrum } from './forms';
import { barrel, chopBlock, crate, fence, headframe, logPile, oreCart, plankStack, sawhorse, scarecrow, shaduf, spoilHeap, wheel } from './props';
import { bales } from './fortParts';
import { villaTouch } from './rome';

/** Corner of the farm kept for the hut (front left): x below this and z above FARM_HUT_Z. */
export const FARM_HUT_X = -2.5;
export const FARM_HUT_Z = 2.5;
/** Egypt's canal runs along the right edge from this x. */
export const FARM_CANAL_X = 4.9;
/** Crop rows: spacing along z and the field's half size. */
export const ROW_STEP = 0.92;
export const FIELD_HALF = 6.1;
/** Top of the flooded part of a Japanese field, including the water under the workers. */
export const PADDY_Y = PAD_Y + 0.07;
const PADDY_EDGE = FIELD_HALF + 0.3;
const PADDY_X = FARM_HUT_X + 0.1;
const PADDY_Z = FARM_HUT_Z - 0.4;

export function inPaddy(x: number, z: number): boolean {
  return Math.abs(x) <= PADDY_EDGE && Math.abs(z) <= PADDY_EDGE && (z <= PADDY_Z || x >= PADDY_X);
}

/** Temporary rails in front of the two regular builders, who face the centre of the field. */
export function farmWorkRails(m: Mesher, s: Style): void {
  const spot = { x: 0, z: 0 };
  for (let k = 0; k < 2; k++) {
    localFieldStop(k, k, spot);
    m.push().move(spot.x, PAD_Y, spot.z).turn(Math.atan2(-spot.x, -spot.z)).move(0, 0, 0.74);
    m.set(s.timber);
    for (const x of [-0.74, 0.74]) {
      m.beam([x, 0, -0.28], [x, 0.9, 0.13], 0.11);
      m.beam([x, 0, 0.28], [x, 0.9, -0.13], 0.11);
    }
    m.block(0, 0.38, -0.13, 1.7, 0.12, 0.14);
    m.set(s.fresh).block(0, 0.88, 0, 2.05, 0.16, 0.38);
    m.pop();
  }
}

/** Crop row segments of a farm field for a nation: [z, x0, x1] in model space. */
export function fieldRows(nation: NationId): [number, number, number][] {
  const out: [number, number, number][] = [];
  const x1 = nation === 'egypt' ? FARM_CANAL_X - 0.5 : FIELD_HALF;
  for (let z = -FIELD_HALF + 0.1; z <= FIELD_HALF; z += ROW_STEP) {
    const x0 = z > FARM_HUT_Z - 0.3 ? FARM_HUT_X + 0.3 : -FIELD_HALF;
    out.push([z, x0, x1]);
  }
  return out;
}

/** Furrows under the growing grain, with a notch around the shed. */
export function grainFurrows(m: Mesher, nation: NationId): void {
  for (const [z, x0, x1] of fieldRows(nation)) {
    const y = PAD_Y + 0.095;
    m.set(COMMON.soilDark).quad([x0, PAD_Y + 0.01, z - 0.37], [x1, PAD_Y + 0.01, z - 0.37], [x1, y, z], [x0, y, z], [0, 1, 0]);
    m.set(COMMON.soilLight).quad([x0, y, z], [x1, y, z], [x1, PAD_Y + 0.01, z + 0.37], [x0, PAD_Y + 0.01, z + 0.37], [0, 1, 0]);
  }
}

// ---------------------------------------------------------------------------------------------
// Farm.
// ---------------------------------------------------------------------------------------------

export function farm(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2;
  const hd = d / 2;
  const japan = s.nation === 'japan';
  pad(m, w, d, japan ? COMMON.soilDark : COMMON.soil);
  // Hut corner ground.
  patch(m, -hw + 0.1, FARM_HUT_Z - 0.2, FARM_HUT_X + 0.1, hd - 0.1, s.ground);
  if (japan) {
    // A continuous surface around the shed. Two closed boxes put a pair of walls through the water.
    const edge = PADDY_EDGE, x0 = PADDY_X, z0 = PADDY_Z, y = PADDY_Y;
    m.set(COMMON.water);
    m.quad([-edge, y, -edge], [edge, y, -edge], [x0, y, z0], [-edge, y, z0], [0, 1, 0]);
    m.quad([edge, y, -edge], [edge, y, edge], [x0, y, edge], [x0, y, z0], [0, 1, 0]);
    fence(m, s, [-hw + 0.3, FARM_HUT_Z - 0.3, -hw + 0.3, -hd + 0.3, hw - 0.3, -hd + 0.3, hw - 0.3, hd - 0.3, FARM_HUT_X, hd - 0.3, FARM_HUT_X, FARM_HUT_Z - 0.3, -hw + 0.3, FARM_HUT_Z - 0.3], 'bund');
    fence(m, s, [-hw + 0.3, -0.4, hw - 0.3, -0.4], 'bund');
    // Broken reflections between the rows of rice, even on an empty field.
    for (let i = 0; i < 34; i++) {
      const z = -5.42 + (i % 15) * 0.75;
      const x = (z >= 2 ? 2.8 : 4.7) * Math.sin(i * 3.87) + (z >= 2 ? 1.65 : 0);
      const y = PADDY_Y + 0.014, len = 0.32 + (i % 5) * 0.21;
      m.set(tone(COMMON.water, i % 3 === 0 ? 0.73 : 1.44)).quad(
        [x - len, y, z], [x - 0.22, y, z + 0.085], [x + len, y, z + 0.041], [x + 0.21, y, z - 0.075], [0, 1, 0]);
    }
  } else grainFurrows(m, s.nation);
  if (s.nation === 'egypt') {
    // Irrigation canal along the right edge, with a lifting device by era.
    m.set(COMMON.soilLight).box(FARM_CANAL_X - 0.2, PAD_Y - 0.1, -hd + 0.1, FARM_CANAL_X + 0.15, PAD_Y + 0.25, hd - 0.1);
    m.set(COMMON.water).box(FARM_CANAL_X + 0.15, PAD_Y - 0.1, -hd + 0.1, hw - 0.25, PAD_Y + 0.04, hd - 0.1);
    m.set(COMMON.soilLight).box(hw - 0.25, PAD_Y - 0.1, -hd + 0.1, hw - 0.05, PAD_Y + 0.25, hd - 0.1);
    if (s.era <= 2) {
      shaduf(m, s, FARM_CANAL_X - 1.0, -2.2, Math.PI / 2);
    } else if (s.era === 3) {
      // Saqiya: a water wheel turned by an animal path.
      wheel(m, s, hw - 0.9, 0.0, 1.3, 0, PAD_Y + 0.6);
      m.set(s.timber).box(FARM_CANAL_X - 0.4, PAD_Y, -1.6, FARM_CANAL_X - 0.2, PAD_Y + 2.2, -1.4);
      m.box(FARM_CANAL_X - 0.4, PAD_Y, 1.4, FARM_CANAL_X - 0.2, PAD_Y + 2.2, 1.6);
    } else {
      m.set(s.wall).box(FARM_CANAL_X - 1.6, PAD_Y, -3.0, FARM_CANAL_X - 0.3, PAD_Y + 1.6, -1.8);
      m.set(s.metal).rod([FARM_CANAL_X - 0.3, PAD_Y + 0.5, -2.4], [hw - 0.4, PAD_Y + 0.2, -2.4], 0.12, 6);
    }
  }
  if (s.nation === 'england' || s.nation === 'rome') {
    const kind = s.era === 1 ? 'wattle' : s.era === 2 ? (s.nation === 'rome' ? 'stone' : 'hedge') : s.era === 3 ? 'stone' : 'wire';
    const e = 0.45;
    fence(m, s, [FARM_HUT_X - 0.3, hd - e, -hw + e, hd - e, -hw + e, -hd + e, hw - e, -hd + e, hw - e, hd - e, 0.8, hd - e], kind, 0.9);
  }
  // The hut.
  const hx = (-hw + FARM_HUT_X) / 2 - 0.15;
  const hz = (FARM_HUT_Z + hd) / 2 + 0.1;
  const roofKind = s.nation === 'egypt' ? 'flat' : s.era === 4 ? 'metal' : s.nation === 'japan' && s.era <= 2 ? 'thatch' : s.roofKind;
  hall(m, s, hx, hz, 2.8, 2.2, 1.9, { roof: roofKind, ov: roofKind === 'flat' ? 0.1 : 0.4, rise: roofKind === 'thatch' ? 1.6 : roofKind === 'metal' ? 0.6 : 1.1, windows: s.era >= 3, doorW: 0.9, plinth: 0.15 });
  if (s.era === 4 && s.nation !== 'egypt') {
    // A grain silo.
    m.set(s.metal).cyl(hx + 0.4, FARM_HUT_Z + 0.1, PAD_Y - 0.2, PAD_Y + 4.6, 0.75, 0.75, 10, false);
    m.set(tone(s.metal, 1.15)).dome(hx + 0.4, FARM_HUT_Z + 0.1, PAD_Y + 4.6, 0.75, 0.5, 10, 2);
  } else if (s.era === 4) {
    // A dovecote tower.
    domeOnDrum(m, s, hx + 0.4, FARM_HUT_Z + 0.2, 0.6, PAD_Y - 0.2, 2.8, s.wall2, 8);
  }
  // Rome: a villa rustica's amphorae and an olive tree by the hut.
  if (s.nation === 'rome' && s.era <= 3) villaTouch(m, s, hx, hz);
  if (s.era <= 3) scarecrow(m, s, 1.3, -1.9, 0.5);
  else banner(m, s, hx + 1.3, hz + 0.9, PAD_Y, 4.2, 0.9, 0.6, 'flag', 1);
  sacks(m, hx - 1.2, hz + 1.25);
  if (s.nation === 'japan') {
    // Sheaves drying by the shed on the dry bank of the paddy.
    bales(m, -3.04, 3.08, 2, 2, 0.22);
  }
}

function sacks(m: Mesher, x: number, z: number): void {
  m.set(COMMON.canvas).frustum(x, z, PAD_Y, PAD_Y + 0.45, 0.45, 0.32, 0.36, 0.24);
  m.frustum(x + 0.42, z - 0.05, PAD_Y, PAD_Y + 0.4, 0.42, 0.3, 0.34, 0.22);
}

// ---------------------------------------------------------------------------------------------
// Woodcutter Camp.
// ---------------------------------------------------------------------------------------------

export function woodcutter(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2;
  const hd = d / 2;
  pad(m, w, d, mix(s.ground, COMMON.soil, 0.35));
  // Sawdust and chips.
  patch(m, -2.4, 0.6, 0.6, 2.6, mix(s.fresh, s.ground, 0.4));
  const roofKind = s.era === 4 ? 'metal' : s.roofKind;
  const flat = roofKind === 'flat';
  hall(m, s, -0.8, -1.55, s.era === 4 ? 3.4 : 3.2, 2.0, s.era === 4 ? 2.4 : 2.0, { roof: roofKind, ov: flat ? 0.1 : 0.35, rise: roofKind === 'thatch' ? 1.5 : roofKind === 'metal' ? 0.55 : 1.0, doorW: s.era === 4 ? 1.6 : 0.9, windows: s.era >= 3 });
  logPile(m, s, 1.55, 0.7, 2.4, 3, Math.PI / 2, 0.2);
  chopBlock(m, s, -1.7, 1.3);
  sawhorse(m, s, -0.5, 2.2, 0);
  if (s.era >= 2) plankStack(m, s, -2.15, -0.1, 1.5, 0.8, s.era, Math.PI / 2);
  if (s.era === 4) {
    // Circular saw bench.
    m.set(s.metal).box(-0.2, PAD_Y, 0.0, 0.9, PAD_Y + 0.85, 0.6);
    m.set(tone(s.metal, 1.3)).rod([0.35, PAD_Y + 0.85, 0.27], [0.35, PAD_Y + 0.85, 0.33], 0.42, 10);
  }
  banner(m, s, hw - 0.45, -hd + 0.45, PAD_Y, 3.6, 0.8, 0.5, s.nation === 'japan' ? 'nobori' : 'pennant', -1);
}

// ---------------------------------------------------------------------------------------------
// Mine: headframe over the shaft, a spoil heap, an ore cart on rails, and a hut or engine house.
// ---------------------------------------------------------------------------------------------

export function mine(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2;
  const hd = d / 2;
  pad(m, w, d, mix(s.ground, COMMON.gravel, 0.5));
  headframe(m, s, 0.8, -0.8);
  spoilHeap(m, -1.9, 1.6, 1.3, 1.3, mix(COMMON.rubble, COMMON.soil, 0.35), 2.0);
  oreCart(m, s, 0.8, 2.4, 3.2, 0, COMMON.oreGrey);
  if (s.era === 3) {
    // Engine house with a tall chimney.
    hall(m, s, -2.0, -2.1, 2.2, 2.0, 3.2, { roof: s.nation === 'egypt' ? 'flat' : 'slate', wall: s.nation === 'japan' ? s.wall : s.stone, ov: s.nation === 'egypt' ? 0.1 : 0.25, rise: 1.0, doorW: 0.8 });
    m.set(s.nation === 'england' ? s.wall : s.stone).cyl(-2.75, -2.75, PAD_Y, PAD_Y + 7.0, 0.42, 0.3, 8);
    m.set(COMMON.black).cyl(-2.75, -2.75, PAD_Y + 7.0, PAD_Y + 7.15, 0.3, 0.3, 8);
    m.vent(-2.75, PAD_Y + 7.05, -2.75);
  } else if (s.era === 4) {
    hall(m, s, -1.85, -2.0, 2.4, 2.0, 3.0, { roof: s.nation === 'japan' ? 'curved' : 'flat', ov: s.nation === 'japan' ? 0.3 : 0.1, rise: 0.8, doorW: 1.0 });
  } else {
    const roofKind = s.roofKind;
    hall(m, s, -2.1, -2.1, 2.0, 1.8, 1.7, { roof: roofKind, ov: roofKind === 'flat' ? 0.1 : 0.3, rise: roofKind === 'thatch' ? 1.3 : 0.9, windows: false, doorW: 0.8 });
    if (s.nation === 'england' && s.era === 2) chimney(m, s, -2.6, -2.5, PAD_Y + 1.9, PAD_Y + 3.6, 0.4);
  }
  barrel(m, s, 2.75, 0.9);
  crate(m, s, 2.7, PAD_Y, 0.0, 0.55, 0.3);
  spoilHeap(m, 2.6, -2.6, 0.6, 0.6, COMMON.oreGrey, 5.0);
  banner(m, s, -hw + 0.4, hd - 0.4, PAD_Y, 3.8, 0.8, 0.5, s.nation === 'japan' ? 'nobori' : 'pennant', 1);
}
