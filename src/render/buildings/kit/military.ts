// Military building models: Barracks, Stable and Siege Works, per nation and era (docs/TECH.md 22.4).

import { COMMON, mix, tone, type RoofKind, type Style } from './style';
import { Layer, type Mesher } from './Mesher';
import { banner, chimney, hall, hearth, onFace, pad, PAD_Y, patch, plinthOf, roof, wallTopOf } from './parts';
import { barrel, cart, crane, dummy, fence, hayBale, logPile, plankStack, target, trough, weaponRack, wheel } from './props';
import { castra } from './rome';

function overhang(kind: RoofKind): number {
  return kind === 'flat' ? 0.1 : 0.45;
}

function riseOf(kind: RoofKind, span: number): number | undefined {
  if (kind === 'metal') return span * 0.2;
  if (kind === 'thatch') return span * 0.55;
  if (kind === 'curved') return span * 0.42;
  return undefined;
}

// ---------------------------------------------------------------------------------------------
// Barracks: a long hall and a training yard with weapon racks, dummies and a target.
// ---------------------------------------------------------------------------------------------

/** A front gate to frame the colours and distinguish the training yard from a stable at a glance. */
function drillGate(m: Mesher, s: Style, hd: number): void {
  const egypt = s.nation === 'egypt';
  const japan = s.nation === 'japan';
  const pier = egypt || (!japan && s.era >= 3) ? s.stone : s.timber;
  m.push().move(0, PAD_Y, hd - 0.55);
  for (const side of [-1, 1]) {
    const x = side * 1.36;
    m.set(pier);
    if (egypt) {
      m.frustum(x, 0, -0.08, 3.24, 0.89, 0.96, 0.66, 0.73);
      m.set(s.accent).block(x, 2.58, 0, 0.77, 0.16, 0.83);
      m.set(s.trim).block(x, 3.23, 0, 0.82, 0.22, 0.9);
    } else {
      m.block(x, 0, 0, 0.31, 2.74, 0.39);
      m.beam([x, 1.76, 0], [0.58 * side, 2.54, 0], 0.15);
      m.set(tone(s.stone, 0.82)).block(x, 0, 0, 0.48, 0.61, 0.54);
    }
  }
  m.set(pier).block(0, 2.43, 0, 3.44, 0.36, 0.55);
  if (egypt) {
    m.set(s.accent).block(0, 2.8, 0, 2.29, 0.11, 0.66);
    m.set(COMMON.gold).block(0, 2.59, 0.29, 1.61, 0.08, 0.06);
  } else {
    const kind = japan ? 'curved' : s.era <= 2 ? 'thatch' : 'slate';
    roof(m, s, kind, 0, 0, 3.55, 0.7, 2.85, 0.55, 0.18, true, { gables: false });
  }
  // A painted escutcheon with a bright boss over the lintel.
  m.player().panel([-0.32, 2.77, 0.35], [0.32, 2.77, 0.35], [0.24, 2.36, 0.36], [-0.24, 2.36, 0.36], [0, 0, 1]);
  m.panelTri([-0.24, 2.36, 0.36], [0.24, 2.36, 0.36], [0, 2.14, 0.37], [0, 0, 1]);
  m.set(COMMON.gold).rod([0, 2.54, 0.34], [0, 2.54, 0.39], 0.12, 6);
  m.pop();
}

export function barracks(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2;
  const hd = d / 2;
  pad(m, w, d, s.ground);
  patch(m, -hw + 0.4, -0.7, hw - 0.4, hd - 0.4, mix(s.ground, COMMON.dirt, 0.45));
  const kind = s.roofKind;
  const h = s.era >= 3 ? 4.6 : 2.8;
  const top = hall(m, s, 0, -2.5, 9.4, 2.8, h, { roof: kind, ov: overhang(kind), rise: riseOf(kind, 2.8), storeys: h > 4 ? 2 : 1, doorW: 1.5 });
  // The mess hall's hearth.
  hearth(m, s, kind, -3.0, -2.5, wallTopOf(s, h), top);
  const step = plinthOf(s) / 3;
  for (let k = 0; k < 3; k++) {
    m.set(k % 2 === 1 ? s.stone : tone(s.stone, 0.88)).block(0, PAD_Y, -0.98 + k * 0.24, 1.95 + 0.15 * k, (3 - k) * step, 0.25);
  }
  weaponRack(m, s, -4.7, 1.4, 2.6, Math.PI / 2);
  weaponRack(m, s, -3.1, 3.75, 2.0, 0);
  dummy(m, s, 0.4, 1.0, 0);
  dummy(m, s, 1.8, 1.0, 0.2);
  dummy(m, s, 3.2, 1.0, -0.15);
  target(m, s, 4.45, 3.2, -Math.PI / 2);
  const fk = s.era === 1 ? (s.nation === 'england' ? 'wattle' : s.nation === 'rome' ? 'palisade' : 'rail') : s.era === 4 ? 'wire' : s.nation === 'egypt' || s.nation === 'rome' ? 'stone' : 'rail';
  fence(m, s, [-1.2, hd - 0.3, -hw + 0.3, hd - 0.3, -hw + 0.3, -0.9], fk, 1.0);
  fence(m, s, [1.2, hd - 0.3, hw - 0.3, hd - 0.3, hw - 0.3, -0.9], fk, 1.0);
  // Rome: a castra block (contubernia doors, a gate to the drill yard, the legion's eagle).
  if (s.nation === 'rome') castra(m, s, -2.5, 9.4, 2.8, hd);
  else drillGate(m, s, hd);
  if (s.nation === 'japan') {
    banner(m, s, -2.04, hd - 0.6, PAD_Y, 5.2, 0.8, 2.6, 'nobori', -1);
    banner(m, s, 2.04, hd - 0.6, PAD_Y, 5.2, 0.8, 2.6, 'nobori', 1);
  } else {
    banner(m, s, 2.04, hd - 0.6, PAD_Y, 5.6, 1.6, 1.0, 'flag', 1);
  }
}

// ---------------------------------------------------------------------------------------------
// Stable: a long low building with stalls, a paddock, hay and a trough (a motor garage in era 4).
// ---------------------------------------------------------------------------------------------

export function stable(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2;
  const hd = d / 2;
  pad(m, w, d, s.ground);
  patch(m, -hw + 0.4, -0.5, hw - 0.4, hd - 0.4, s.era === 4 ? tone(s.ground, 0.92) : mix(s.ground, COMMON.straw2, 0.25));
  const kind: RoofKind = s.era === 4 && s.nation === 'england' ? 'metal' : s.roofKind;
  const cz = -2.2;
  const h = s.era === 4 ? 3.2 : 2.5;
  hall(m, s, 0, cz, 10.6, 3.4, h, { roof: kind, ov: kind === 'flat' ? 0.1 : 0.4, rise: riseOf(kind, 3.4), door: false, windows: false, ridgeX: true });
  const y0 = PAD_Y + plinthOf(s);
  if (s.era < 4) {
    // Raised central hayloft with an open hatch and a projecting hoist beam.
    const loft = y0 + h;
    const z = cz + 0.95;
    m.set(s.wall2).block(0, loft - 0.25, z, 2.44, 2.03, 1.84);
    m.set(s.glass).block(0, loft + 0.32, z + 0.93, 1.35, 1.18, 0.1);
    m.set(COMMON.straw).block(0, loft + 0.28, z + 0.94, 1.15, 0.42, 0.32);
    m.set(s.timber).block(0, loft + 0.15, z + 0.96, 2.48, 0.16, 0.41);
    m.block(0, loft + 1.47, z + 1.27, 0.17, 0.18, 1.05);
    roof(m, s, kind, 0, z, 2.44, 1.84, loft + 1.77, 0.92, 0.23, false);
  }
  onFace(m, 0, cz, 10.6, 3.4, 0, () => {
    const n = s.era === 4 ? 3 : 5;
    const step = 10.6 / n;
    for (let i = 0; i < n; i++) {
      const u = -5.3 + step * (i + 0.5);
      if (s.era === 4) {
        // Roller doors.
        const dw = step - 0.7;
        m.set(s.glass).box(u - dw / 2, y0, -0.02, u + dw / 2, y0 + 2.5, 0.03);
        m.set(s.metal);
        for (let k = 0; k < 6; k++) m.box(u - dw / 2, y0 + 0.1 + k * 0.4, 0.0, u + dw / 2, y0 + 0.36 + k * 0.4, 0.06);
        continue;
      }
      m.set(s.glass).box(u - 0.65, y0, -0.02, u + 0.65, y0 + 1.75, 0.03);
      m.set(s.wood).box(u - 0.65, y0, 0.0, u + 0.65, y0 + 1.0, 0.07);
      m.set(s.timber).box(u - 0.72, y0, -0.02, u - 0.62, y0 + 1.85, 0.08);
      m.box(u + 0.62, y0, -0.02, u + 0.72, y0 + 1.85, 0.08);
      m.beam([u - 0.55, y0 + 0.07, 0.08], [u + 0.55, y0 + 0.94, 0.08], 0.09);
      m.box(u - 0.69, y0 + 0.93, 0.02, u + 0.69, y0 + 1.02, 0.15);
      if (i === 1 || i === 3) {
        // A horse looking out.
        const coat = i === 1 ? ([0.28, 0.16, 0.08] as const) : ([0.12, 0.09, 0.07] as const);
        const l = m.layer;
        m.layer = Layer.Prop;
        m.push().move(u, y0, 0).turn(i === 1 ? 0.38 : -0.27);
        m.set(coat).beam([0, 1.15, 0], [0, 1.58, 0.43], 0.35);
        m.beam([0, 1.58, 0.43], [0, 1.27, 0.89], 0.28);
        m.set(tone(coat, 0.4)).beam([0, 1.43, 0.07], [0, 1.78, 0.4], 0.14);
        for (const sign of [-1, 1]) {
          m.set(coat).beam([sign * 0.1, 1.69, 0.42], [sign * 0.14, 1.92, 0.42], 0.07);
          m.set(COMMON.black).block(sign * 0.145, 1.56, 0.58, 0.05, 0.056, 0.057);
        }
        m.set(tone(coat, 0.55)).block(0, 1.13, 0.88, 0.28, 0.25, 0.21);
        m.pop();
        m.layer = l;
      }
    }
  });
  if (s.era === 4) {
    for (let i = 0; i < 4; i++) barrel(m, s, 3.6 + (i % 2) * 0.7, 1.2 + Math.floor(i / 2) * 0.7, 0.3, 0.85);
    vehicle(m, s, -2.6, 1.9);
    banner(m, s, -hw + 0.8, 0.0, PAD_Y, 5.2, 1.4, 0.9, 'flag', 1);
    return;
  }
  const fk = s.era === 1 ? 'wattle' : (s.era === 3 && s.nation === 'england') || s.nation === 'rome' ? 'stone' : 'rail';
  fence(m, s, [-0.9, hd - 0.35, -hw + 0.35, hd - 0.35, -hw + 0.35, -0.4], fk, 1.1);
  fence(m, s, [0.9, hd - 0.35, hw - 0.35, hd - 0.35, hw - 0.35, -0.4], fk, 1.1);
  hayBale(m, -4.3, 0.7, 0.3, true);
  hayBale(m, -3.0, 0.5, -0.2, false);
  hayBale(m, -3.1, 0.55, 0.1, false, PAD_Y + 0.5);
  trough(m, s, 2.6, 1.0, 2.0, 0);
  cart(m, s, 4.0, 2.4, -Math.PI / 2, COMMON.hay);
  banner(m, s, -hw + 0.8, 0.0, PAD_Y, 5.2, 1.4, 0.9, s.nation === 'japan' ? 'nobori' : 'flag', 1);
}

/** A light armoured car parked in the yard (modern stables are motor pools). */
function vehicle(m: Mesher, s: Style, x: number, z: number): void {
  const l = m.layer;
  m.layer = Layer.Prop;
  const body = s.nation === 'egypt' ? mix(COMMON.olive, s.wall, 0.45) : COMMON.olive;
  m.set(body).box(x - 0.85, PAD_Y + 0.45, z - 1.6, x + 0.85, PAD_Y + 1.25, z + 1.6);
  m.set(tone(body, 0.9)).frustum(x, z - 0.2, PAD_Y + 1.25, PAD_Y + 1.6, 1.4, 1.8, 1.1, 1.3);
  m.set(tone(body, 0.85)).cyl(x, z - 0.2, PAD_Y + 1.6, PAD_Y + 1.95, 0.42, 0.38, 8);
  m.set(COMMON.black).rod([x, PAD_Y + 1.78, z - 0.2], [x, PAD_Y + 1.78, z + 1.3], 0.06, 5);
  for (const sx of [-1, 1]) for (const sz of [-1.05, 1.05]) m.rod([x + sx * 0.82, PAD_Y + 0.42, z + sz], [x + sx * 0.98, PAD_Y + 0.42, z + sz], 0.38, 8);
  m.layer = l;
}

// ---------------------------------------------------------------------------------------------
// Siege Works: a workshop shed with a forge chimney, a crane, timber, wheels and an engine being built.
// ---------------------------------------------------------------------------------------------

export function siegeWorks(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2;
  const hd = d / 2;
  pad(m, w, d, mix(s.ground, COMMON.dirt, 0.3));
  patch(m, -1.6, -0.6, 3.2, 2.4, mix(s.fresh, s.ground, 0.55));
  const kind: RoofKind = s.era === 4 ? 'metal' : s.roofKind;
  const h = s.era >= 3 ? 3.6 : 3.0;
  const top = hall(m, s, -2.4, -2.7, 6.0, 3.2, h, { roof: kind, ov: kind === 'flat' ? 0.1 : 0.42, rise: riseOf(kind, 3.2), doorW: 3.0, doorX: 0.4 });
  // The forge's chimney at the back of the shed.
  const wallTop = wallTopOf(s, h);
  chimney(m, s, -4.5, -2.7, wallTop - 0.2, kind === 'flat' ? top + 1.0 : top + 0.7, 0.5);
  crane(m, s, 3.7, -2.4, 6.4, -Math.PI / 2);
  logPile(m, s, 2.0, 3.25, 3.4, 2, 0, 0.22);
  plankStack(m, s, -3.8, 2.9, 2.8, 1.2, 3, 0);
  wheel(m, s, -4.7, -0.55, 0.85, 0);
  wheel(m, s, -3.9, -0.6, 0.85, 0.1);
  // The engine in the yard: a throwing frame early, a gun on its carriage later.
  const l = m.layer;
  m.layer = Layer.Prop;
  const ex = 0.8;
  const ez = 0.9;
  if (s.era <= 2) {
    m.set(s.fresh);
    m.box(ex - 1.3, PAD_Y + 0.2, ez - 0.8, ex + 1.3, PAD_Y + 0.42, ez - 0.6);
    m.box(ex - 1.3, PAD_Y + 0.2, ez + 0.6, ex + 1.3, PAD_Y + 0.42, ez + 0.8);
    m.box(ex - 1.3, PAD_Y + 0.2, ez - 0.6, ex - 1.1, PAD_Y + 0.42, ez + 0.6);
    m.box(ex + 1.1, PAD_Y + 0.2, ez - 0.6, ex + 1.3, PAD_Y + 0.42, ez + 0.6);
    for (const sz of [-0.7, 0.7]) {
      m.beam([ex - 0.9, PAD_Y + 0.4, ez + sz], [ex, PAD_Y + 2.6, ez + sz], 0.16);
      m.beam([ex + 0.9, PAD_Y + 0.4, ez + sz], [ex, PAD_Y + 2.6, ez + sz], 0.16);
    }
    m.set(s.timber).rod([ex, PAD_Y + 2.6, ez - 0.8], [ex, PAD_Y + 2.6, ez + 0.8], 0.1, 6);
    m.set(s.wood).beam([ex - 1.6, PAD_Y + 0.9, ez], [ex + 1.1, PAD_Y + 3.2, ez], 0.16);
  } else {
    m.set(s.timber).box(ex - 1.2, PAD_Y + 0.35, ez - 0.35, ex + 0.9, PAD_Y + 0.75, ez + 0.35);
    m.set(s.era === 4 ? tone(s.metal, 0.9) : COMMON.black).rod([ex - 0.6, PAD_Y + 0.95, ez], [ex + 1.6, PAD_Y + 1.05, ez], 0.22, 8);
    wheel(m, s, ex - 0.2, ez + 0.6, 0.6, 0);
    wheel(m, s, ex - 0.2, ez - 0.6, 0.6, 0);
  }
  m.layer = l;
  barrel(m, s, -1.0, 2.6);
  banner(m, s, hw - 0.5, hd - 0.4, PAD_Y, 6.0, 1.6, 1.0, s.nation === 'japan' ? 'nobori' : 'flag', -1);
}
