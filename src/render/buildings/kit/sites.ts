// Map site models (GDD 12.2, docs/TECH.md 26.6): the signal tower (a stone tower on a rock with an
// iron beacon brazier on its platform; the effects module draws the fire at SIGNAL_FIRE_Y) and the dam
// (a stone dam across the river: a battered downstream face with buttresses, three sluice gates with
// their lifting gear and spilling water, parapets and gatehouses at both ends). A razed dam keeps its
// two ends with broken faces and leaves the middle as rubble in the riverbed. Both are drawn in the
// era 2 stone style of their nation flavour, whatever the age.

import { lin } from '../../world/palette';
import type { Mesher, P3 } from './Mesher';
import { flag } from './fortParts';
import { battlements } from './forms';
import { FOUNDATION, pad, PAD_Y } from './parts';
import { logPile } from './props';
import { COMMON, mix, tone, type Style } from './style';

/** Art era the map sites are drawn in. */
export const SITE_ERA = 2;
/** Height of the signal brazier's coals in model space (the effects module lights its fire here). */
export const SIGNAL_FIRE_Y = PAD_Y + 11.4;
/** The dam's crest walkway above its placement level (m). */
export const DAM_CREST = 1.4;
/** How deep the dam's body reaches below its placement level (m), into the riverbed. */
export const DAM_DEEP = -12;

const EMBER = lin(0x6a2412);
const FOAM = lin(0xe6eef0);
const SPILL = lin(0x8fb4bc);

// ---------------------------------------------------------------------------------------------
// Signal tower (6 x 6).
// ---------------------------------------------------------------------------------------------

export function signalTower(m: Mesher, s: Style, w: number, d: number): void {
  pad(m, w, d, mix(s.ground, COMMON.gravel, 0.4));
  // The rock it stands on.
  const jit = m.jitter;
  m.jitter = 0.09;
  m.set(tone(s.stone, 0.82)).frustum(0, 0, FOUNDATION, PAD_Y + 0.8, 5.5, 5.5, 4.4, 4.2);
  m.jitter = jit;
  const y0 = PAD_Y + 0.8;
  const y1 = PAD_Y + 9.6;
  // The round tower with string courses, slits and a door.
  m.set(s.stone).cyl(0, 0, y0 - 0.1, y1, 1.85, 1.55, 10, false);
  m.body(-1.85, -1.85, 1.85, 1.85, y1);
  m.set(tone(s.stone, 0.88));
  for (const y of [3.8, 6.9]) {
    const r = 1.85 - ((y - 0.8) / 8.8) * 0.3 + 0.06;
    m.cyl(0, 0, PAD_Y + y, PAD_Y + y + 0.18, r, r, 10, false);
  }
  m.set(COMMON.black);
  for (const [a, y] of [
    [0.6, 4.6],
    [2.4, 5.6],
    [4.2, 7.6],
    [-1.4, 8.2],
  ] as const) {
    const r = 1.85 - ((y - 0.8) / 8.8) * 0.3;
    m.tbox(Math.sin(a) * r, PAD_Y + y, Math.cos(a) * r, 0.16, 0.7, 0.14, a);
  }
  m.set(s.door).box(-0.45, y0, 1.72, 0.45, y0 + 1.9, 1.86);
  m.set(tone(s.stone, 0.9));
  for (let k = 0; k < 3; k++) m.box(-0.7, PAD_Y - 0.2, 1.8 + k * 0.32, 0.7, y0 - (k * 0.8) / 3, 2.12 + k * 0.32);
  // Corbelled parapet with merlons round the platform.
  m.set(tone(s.stone, 0.95)).cyl(0, 0, y1, y1 + 0.5, 1.55, 1.95, 10, true);
  m.set(s.stone);
  for (let i = 0; i < 10; i++) {
    const a = ((i + 0.5) / 10) * Math.PI * 2;
    m.tbox(Math.sin(a) * 1.78, y1 + 0.5, Math.cos(a) * 1.78, 0.62, 0.62, 0.34, a);
  }
  // The iron beacon brazier: three legs, a basket and its coals.
  const py = y1 + 0.5;
  m.set(s.metal);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    m.beam([Math.sin(a) * 0.7, py, Math.cos(a) * 0.7], [Math.sin(a) * 0.3, py + 0.85, Math.cos(a) * 0.3], 0.08);
  }
  m.set(COMMON.black).cyl(0, 0, py + 0.8, SIGNAL_FIRE_Y, 0.4, 0.72, 8, false, true);
  m.set(EMBER).cyl(0, 0, SIGNAL_FIRE_Y - 0.12, SIGNAL_FIRE_Y - 0.04, 0.66, 0.66, 8, true);
  m.set(COMMON.charred);
  m.rod([-0.45, SIGNAL_FIRE_Y - 0.02, -0.2], [0.45, SIGNAL_FIRE_Y + 0.12, 0.2], 0.08, 5);
  m.rod([-0.2, SIGNAL_FIRE_Y - 0.02, 0.45], [0.2, SIGNAL_FIRE_Y + 0.12, -0.45], 0.08, 5);
  // The holder's flag on the parapet and firewood at the foot.
  flag(m, s, 1.25, -1.25, py, 3.0, 1.2, 0.75, -1);
  logPile(m, s, -1.9, 2.1, 1.4, 2, 0.5, 0.17);
}

// ---------------------------------------------------------------------------------------------
// Dam (40 x 8): the long axis along local x, upstream toward -z, downstream toward +z.
// ---------------------------------------------------------------------------------------------

/** Upstream face z, downstream face z at the crest and at the foot. */
const UP_Z = -2.4;
const DOWN_TOP = 0.8;
const DOWN_FOOT = 3.85;
/** Sluice gates along x. */
const GATES = [-5, 0, 5] as const;

/** Downstream face z at height y. */
const downZ = (y: number): number => DOWN_TOP + (DOWN_FOOT - DOWN_TOP) * ((DAM_CREST - y) / (DAM_CREST - DAM_DEEP));

/** The dam body between x0 and x1 (a battered prism), in courses of alternating stone. */
function damBody(m: Mesher, s: Style, x0: number, x1: number, crest: number): void {
  const k = 6;
  for (let i = 0; i < k; i++) {
    const ya = DAM_DEEP + ((crest - DAM_DEEP) * i) / k;
    const yb = DAM_DEEP + ((crest - DAM_DEEP) * (i + 1)) / k;
    const col = tone(s.stone, i % 2 === 0 ? 1 : 0.93);
    const za = downZ(ya);
    const zb = downZ(yb);
    m.set(col);
    m.quad([x0, ya, za], [x1, ya, za], [x1, yb, zb], [x0, yb, zb], [0, (za - zb) / Math.max(1e-3, yb - ya), 1]);
    m.set(tone(col, 0.96)).quad([x0, ya, UP_Z], [x1, ya, UP_Z], [x1, yb, UP_Z], [x0, yb, UP_Z], [0, 0, -1]);
  }
  m.set(tone(s.stone, 1.04)).quad([x0, crest, UP_Z], [x1, crest, UP_Z], [x1, crest, downZ(crest)], [x0, crest, downZ(crest)], [0, 1, 0]);
}

/** End cap of the body at x, facing `dir` along x. */
function damCap(m: Mesher, s: Style, x: number, dir: 1 | -1, crest: number): void {
  const a: P3 = [x, DAM_DEEP, UP_Z];
  const b: P3 = [x, DAM_DEEP, downZ(DAM_DEEP)];
  const c: P3 = [x, crest, downZ(crest)];
  const d: P3 = [x, crest, UP_Z];
  m.set(tone(s.stone, 0.9)).quad(a, b, c, d, [dir, 0, 0]);
}

/** A buttress on the downstream face at x, `bw` wide. */
function buttress(m: Mesher, s: Style, x: number, bw: number): void {
  const out = 0.55;
  m.set(tone(s.stone, 0.9));
  const y0 = DAM_DEEP;
  const y1 = DAM_CREST - 0.2;
  for (const sx of [-1, 1]) {
    const xx = x + (sx * bw) / 2;
    m.quad([xx, y0, downZ(y0)], [xx, y1, downZ(y1)], [xx, y1, downZ(y1) + out * 0.3], [xx, y0, Math.min(3.95, downZ(y0) + out)], [sx, 0, 0]);
  }
  m.quad([x - bw / 2, y0, Math.min(3.95, downZ(y0) + out)], [x + bw / 2, y0, Math.min(3.95, downZ(y0) + out)], [x + bw / 2, y1, downZ(y1) + out * 0.3], [x - bw / 2, y1, downZ(y1) + out * 0.3], [0, 0.3, 1]);
  m.set(tone(s.stone, 1.02)).box(x - bw / 2, y1, downZ(y1), x + bw / 2, y1 + 0.2, downZ(y1) + out * 0.3);
}

/** A gatehouse at an end of the dam, its outer side toward `dir`. */
function damHouse(m: Mesher, s: Style, x: number, dir: 1 | -1, h: number, flagged: boolean): void {
  const hx = 1.5;
  m.set(tone(s.stone, 0.95)).box(x - hx, DAM_DEEP, -2.7, x + hx, DAM_CREST + h, 1.1);
  m.body(x - hx, -2.7, x + hx, 1.1, DAM_CREST + h);
  battlements(m, s.stone, x - hx, -2.7, x + hx, 1.1, DAM_CREST + h, 0.42);
  m.set(s.door).box(x - dir * hx - 0.05, DAM_CREST, -1.3, x - dir * hx + 0.05, DAM_CREST + 1.9, -0.3);
  m.set(COMMON.black).box(x - 0.2, DAM_CREST + h - 1.4, 1.08, x + 0.2, DAM_CREST + h - 0.6, 1.14);
  if (flagged) flag(m, s, x + dir * 0.6, -0.8, DAM_CREST + h, 2.6, 1.3, 0.8, dir > 0 ? -1 : 1);
}

export function dam(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2 - 0.05;
  void d;
  damBody(m, s, -hw + 3.0, hw - 3.0, DAM_CREST);
  for (const x of [-15, -10, 10, 15]) buttress(m, s, x, 1.4);
  // Parapets along both edges of the crest, open at the gate piers.
  const y = DAM_CREST;
  m.set(tone(s.stone, 0.92));
  const runs: [number, number][] = [
    [-hw + 3.0, GATES[0] - 1.3],
    [GATES[0] + 1.3, GATES[1] - 1.3],
    [GATES[1] + 1.3, GATES[2] - 1.3],
    [GATES[2] + 1.3, hw - 3.0],
  ];
  for (const [a, b] of runs) {
    m.box(a, y, UP_Z, b, y + 0.65, UP_Z + 0.35);
    m.box(a, y, DOWN_TOP - 0.35, b, y + 0.65, DOWN_TOP);
  }
  // Sluice gates: piers and a lifting frame with a wheel on the crest, the timber gate in the
  // upstream face, and water spilling from the outlet down the downstream face.
  for (const g of GATES) {
    m.set(s.stone);
    for (const sx of [-1, 1]) m.box(g + sx * 1.1 - 0.3, y, UP_Z - 0.1, g + sx * 1.1 + 0.3, y + 2.6, DOWN_TOP);
    m.set(s.timber).box(g - 1.4, y + 2.6, UP_Z + 0.2, g + 1.4, y + 2.9, UP_Z + 1.0);
    m.set(s.wood).rod([g, y + 3.5, UP_Z + 0.25], [g, y + 3.5, UP_Z + 0.95], 0.6, 10);
    m.set(s.metal).rod([g, y + 3.5, UP_Z + 0.1], [g, y + 3.5, UP_Z + 1.1], 0.09, 6);
    m.set(COMMON.black);
    for (const sx of [-1, 1]) m.box(g + sx * 0.5 - 0.03, y - 0.2, UP_Z + 0.55, g + sx * 0.5 + 0.03, y + 3.3, UP_Z + 0.61);
    m.set(s.wood).box(g - 0.85, -2.2, UP_Z - 0.25, g + 0.85, y + 0.5, UP_Z - 0.05);
    m.set(s.metal).box(g - 0.9, y + 0.2, UP_Z - 0.28, g + 0.9, y + 0.32, UP_Z - 0.02);
    // The outlet and the spill: a sheet bending down the face into foam.
    const oy = -0.3;
    m.set(COMMON.black).box(g - 0.75, oy - 0.9, downZ(oy) - 0.1, g + 0.75, oy + 0.35, downZ(oy) + 0.03);
    const path: [number, number][] = [
      [oy - 0.4, downZ(oy) + 0.05],
      [oy - 1.2, downZ(oy) + 0.55],
      [oy - 2.4, Math.min(3.9, downZ(oy - 2.4) + 0.5)],
      [oy - 4.2, 3.92],
    ];
    for (let i = 0; i + 1 < path.length; i++) {
      const [ya, za] = path[i]!;
      const [yb, zb] = path[i + 1]!;
      m.set(i === 0 ? SPILL : mix(SPILL, FOAM, 0.3 * i)).panel([g - 0.7, ya, za], [g + 0.7, ya, za], [g + 0.75, yb, zb], [g - 0.75, yb, zb], [0, 0.5, 1]);
    }
    m.set(FOAM).frustum(g, 3.55, oy - 4.4, oy - 3.4, 2.0, 0.7, 1.2, 0.45);
  }
  damHouse(m, s, -hw + 1.5, -1, 3.4, true);
  damHouse(m, s, hw - 1.5, 1, 3.4, true);
  damCap(m, s, -hw + 3.0, -1, DAM_CREST);
  damCap(m, s, hw - 3.0, 1, DAM_CREST);
}

/** The breached dam: both ends stand to a broken stepped edge; the middle lies in the riverbed. */
export function damRuin(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2 - 0.05;
  void d;
  m.jitter = 0.12;
  const breach = 8.5;
  damBody(m, s, -hw + 3.0, -breach - 2.4, DAM_CREST);
  damBody(m, s, breach + 2.4, hw - 3.0, DAM_CREST);
  damCap(m, s, -hw + 3.0, -1, DAM_CREST);
  damCap(m, s, hw - 3.0, 1, DAM_CREST);
  damCap(m, s, -breach - 2.4, 1, DAM_CREST);
  damCap(m, s, breach + 2.4, -1, DAM_CREST);
  for (const x of [-15, 15]) buttress(m, s, x, 1.4);
  // Broken ends: stepped courses breaking away toward the gap.
  let seed = 977;
  const rnd = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (const dir of [-1, 1] as const) {
    const base = dir * (breach + 2.4);
    for (let k = 0; k < 4; k++) {
      const x0 = base + dir * 0.0 - dir * k * 0.6;
      const x1 = x0 - dir * 0.6;
      const top = DAM_CREST - 0.9 - k * 1.3 - rnd() * 0.6;
      const lo = Math.min(x0, x1);
      const hi = Math.max(x0, x1);
      damBody(m, s, lo, hi, top);
      damCap(m, s, dir < 0 ? hi : lo, dir < 0 ? 1 : -1, top);
    }
    damHouse(m, s, dir * (hw - 1.5), dir, 2.0, false);
  }
  // Rubble from the middle span, tumbled downstream into the riverbed.
  for (let i = 0; i < 26; i++) {
    const x = -breach + rnd() * breach * 2;
    const z = -1.6 + rnd() * 5.2;
    const sz = 0.7 + rnd() * 1.3;
    m.set(rnd() < 0.5 ? s.stone : tone(s.stone, 0.85)).tbox(x, -4.2 + rnd() * 1.6, Math.min(3.9 - sz / 2, z), sz, sz * (0.5 + rnd() * 0.5), sz * (0.6 + rnd() * 0.4), rnd() * 3);
  }
  // A broken gate wheel and a pier stump.
  m.set(s.wood).rod([-1.2, -3.4, 1.6], [-0.9, -2.9, 2.0], 0.6, 10);
  m.set(s.stone).box(4.0, DAM_DEEP, -1.0, 4.8, -1.6, 0.6);
  m.set(s.timber).tbox(0.8, -3.6, 2.4, 3.0, 0.3, 0.4, 0.5);
}
