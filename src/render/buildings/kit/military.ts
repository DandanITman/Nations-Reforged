// Military building models: Barracks, Stable and Siege Works, per nation and era (docs/TECH.md 22.4).

import { COMMON, mix, tone, type RoofKind, type Style } from './style';
import { Layer, type Mesher } from './Mesher';
import { banner, chimney, hall, hearth, onFace, pad, PAD_Y, patch, plinthOf, roof, wallTopOf } from './parts';
import { barrel, crane, dummy, fence, hayBale, logPile, plankStack, target, trough, weaponRack, wheel } from './props';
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
// Barracks: twin guard towers flying the colours frame a drill yard in front of the long hall.
// ---------------------------------------------------------------------------------------------

/** The paired standards and shields stay visible when strategic zoom hides the training props. */
function guardTower(m: Mesher, s: Style, side: -1 | 1): void {
  const japan = s.nation === 'japan';
  const egypt = s.nation === 'egypt';
  const england = s.nation === 'england';
  const wall = japan ? s.wall : egypt ? s.wall2 : s.stone;
  const trim = japan ? s.timber : s.accent;
  const h = s.era >= 3 ? 4.64 : 4.05;
  m.push().move(3.96 * side, PAD_Y, 3.04);
  m.body(-0.96, -0.96, 0.96, 0.96, h);
  m.set(tone(s.stone, 0.78)).frustum(0, 0, 0, 0.83, 2.25, 2.25, 2, 2);
  m.set(wall).block(0, 0.8, 0, 1.92, h - 0.8, 1.92);
  if (japan) {
    for (const x of [-0.92, 0.92]) for (const z of [-0.92, 0.92]) {
      m.set(s.timber).block(x, 0.83, z, 0.18, h - 0.83, 0.18);
    }
  }
  m.set(trim).block(0, h - 0.98, 0, 2.02, 0.2, 2.02);
  for (const face of [0, 1, 2, 3] as const) {
    onFace(m, 0, 0, 1.92, 1.92, face, () => {
      m.set(s.glass).block(0, h - 0.7, 0, 1.17, 0.42, 0.07);
      m.set(wall).block(0, h - 0.73, 0.04, 0.14, 0.47, 0.08);
      if (face !== 0) return;
      const y = h - 1.96;
      m.set(COMMON.gold).rod([0, y, 0], [0, y, 0.11], 0.76, 10);
      m.player().rod([0, y, 0.1], [0, y, 0.16], 0.63, 10);
      m.set(COMMON.gold).rod([0, y, 0.15], [0, y, 0.28], 0.22, 8);
    });
  }
  if (england || egypt) {
    m.set(wall).frustum(0, 0, h - 0.16, h + 0.23, 1.92, 1.92, 2.28, 2.28);
    if (egypt) m.set(COMMON.gold).block(0, h + 0.19, 0, 2.32, 0.11, 2.32);
    const merlon = egypt ? 0.56 : 0.43;
    for (const x of [-0.85, 0, 0.85]) for (const z of [-0.85, 0, 0.85]) {
      if (x || z) m.set(wall).block(x, h + 0.22, z, merlon, 0.5, merlon);
    }
  } else {
    m.set(trim).block(0, h - 0.18, 0, 2.07, 0.19, 2.07);
    roof(m, s, japan ? 'curved' : 'tile', 0, 0, 1.95, 1.95, h, japan ? 0.99 : 0.71, 0.36, true);
  }
  banner(m, s, 0, 0, h, japan ? 2.93 : 2.61, japan ? 1.1 : 1.43, japan ? 1.38 : 1.07, japan ? 'nobori' : 'flag', side);
  m.pop();
}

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
  weaponRack(m, s, -4.45, 0.5, 2.3, Math.PI / 2);
  dummy(m, s, -2.8, 0.8, 0);
  dummy(m, s, -1.55, 0.8, 0.2);
  target(m, s, 2.0, 0.55, -0.18);
  target(m, s, 3.5, 0.55, -0.28);
  const fk = s.era === 1 ? (s.nation === 'england' ? 'wattle' : s.nation === 'rome' ? 'palisade' : 'rail') : s.era === 4 ? 'wire' : s.nation === 'egypt' || s.nation === 'rome' ? 'stone' : 'rail';
  for (const side of [-1, 1] as const) {
    guardTower(m, s, side);
    fence(m, s, [side * 1.36, hd - 0.55, side * 3.04, hd - 0.55], fk, 1.1);
    fence(m, s, [side * (hw - 0.68), 2.18, side * (hw - 0.68), -0.9], fk, 1.1);
  }
  // Rome: a castra block (contubernia doors, a gate to the drill yard, the legion's eagle).
  if (s.nation === 'rome') castra(m, s, -2.5, 9.4, 2.8, hd);
  else drillGate(m, s, hd);
}

// ---------------------------------------------------------------------------------------------
// Stable: two low stall wings separated by a bridle path, with the horses out in the paddock.
// ---------------------------------------------------------------------------------------------

function stallWing(m: Mesher, s: Style, x: number): void {
  const motor = s.era === 4;
  const egypt = s.nation === 'egypt';
  const rome = s.nation === 'rome';
  const width = 3.76, depth = 4.55;
  const z = -1.65;
  const kind = s.nation === 'japan' ? 'curved' : motor && s.nation === 'england' ? 'metal' : s.roofKind;
  const h = motor ? 3.04 : 2.45;
  const y = PAD_Y + 0.13;
  hall(m, s, x, z, width, depth, h, {
    roof: egypt && !motor ? 'none' : kind, ov: 0.39, rise: riseOf(kind, width),
    door: false, frame: false, windows: false, plinth: 0.13,
  });
  if (egypt && !motor) {
    // A striped sunshade over each flat-roofed stall block.
    m.set(s.timber).block(x, y + h - 0.1, z, 4.02, 0.18, 4.87);
    for (let i = -3; i <= 3; i++) {
      m.set(i % 2 ? tone(s.cloth, 0.82) : mix(s.accent, s.cloth, 0.09)).block(x + i * 0.61, y + h + 0.08, z, 0.61, 0.15, 5.31);
      m.block(x + i * 0.61, y + h - 0.2, z + 2.57, 0.61, 0.3, 0.17);
    }
  }
  if (!motor) {
    // A hay hatch and timber braces make the sheds readable from the back of the lot too.
    onFace(m, x, z, width, depth, 2, () => {
      m.set(s.timber).block(0, y + 0.81, 0, 1.83, 1.35, 0.21);
      m.set(s.glass).block(0, y + 0.95, 0.1, 1.55, 1.08, 0.08);
      m.set(COMMON.hay).block(0, y + 0.93, 0.16, 1.36, 0.55, 0.24);
      m.set(s.wood).block(0, y + 0.8, 0.16, 1.99, 0.16, 0.41);
      for (const side of [-1, 1]) m.beam([side * 0.68, y + 0.4, 0], [side * 0.68, y + 0.85, 0.29], 0.13);
    });
  }
  onFace(m, x, z, width, depth, 0, () => {
    if (motor) {
      m.set(s.glass).block(0, y, 0, 2.98, 2.55, 0.07);
      for (let k = 0; k < 6; k++) m.set(s.metal).block(0, y + 0.1 + k * 0.4, 0.05, 2.9, 0.28, 0.06);
      return;
    }
    const post = rome ? s.stone : s.nation === 'japan' ? COMMON.vermilion : s.timber;
    for (const u of [-1.78, 0, 1.78]) {
      m.set(post).block(u, y, 0, 0.19, h - 0.1, 0.35);
      if (rome) m.set(s.trim).block(u, y + h - 0.5, 0, 0.32, 0.22, 0.46);
    }
    m.set(rome ? COMMON.pompeian : post).block(0, y + h - 0.28, 0, width, 0.19, 0.4);
    for (const u of [-0.89, 0.89]) {
      m.set(s.glass).block(u, y, 0, 1.6, h - 0.28, 0.07);
      m.set(s.wood).block(u, y, 0.06, 1.56, 1.02, 0.12);
      m.set(s.fresh).beam([u - 0.67, y + 0.09, 0.13], [u + 0.67, y + 0.96, 0.13], 0.1);
      m.set(s.timber).block(u, y + 0.96, 0.12, 1.6, 0.13, 0.18);
    }
  });
}

/** A saddled mount facing the path. Wait for construction to finish before showing live horses. */
export function paddockHorse(m: Mesher, side: -1 | 1): void {
  const layer = m.layer;
  m.layer = Layer.Prop;
  const coat = side < 0 ? tone(COMMON.amphora, 0.72) : tone(COMMON.white, 0.84);
  const mane = side < 0 ? COMMON.charred : COMMON.ash;
  m.push().move(side * 2.44, PAD_Y + 0.03, side < 0 ? 2.56 : 2.11).turn(side < 0 ? 1.26 : -1.43);
  m.set(coat).frustum(0, 0, 0.92, 1.56, 0.55, 1.27, 0.7, 1.72);
  m.frustum(0, 0, 1.56, 1.75, 0.7, 1.72, 0.5, 1.59);
  m.beam([0, 1.52, 0.58], [0, 2.32, 0.96], 0.48);
  m.beam([0, 2.36, 0.89], [0, 1.94, 1.49], 0.35);
  m.set(mane).beam([0, 2.06, 1.34], [0, 1.92, 1.53], 0.36);
  m.beam([0, 1.72, 0.4], [0, 2.49, 0.8], 0.18);
  // The horses stand across the building's Z axis. Let the tail tips swish
  // sideways at different amplitudes while the roots stay fixed.
  const sway = m.sway;
  m.sway = (_, y) => Math.max(0, 1.42 - y) * (side < 0 ? .71 : .45);
  m.beam([0, 1.55, -0.79], [0, 0.48, -1.1], 0.22);
  m.sway = sway;
  for (const k of [-1, 1]) {
    m.set(coat).beam([k * 0.1, 2.38, 0.97], [k * 0.14, 2.69, 0.96], 0.1);
    m.set(COMMON.black).block(k * 0.18, 2.27, 1.08, 0.045, 0.075, 0.086);
    for (const end of [-1, 1]) {
      const x = k * 0.22;
      const foot = end * 0.62 + k * 0.13;
      m.set(mane).block(x, 0, foot, 0.19, 0.16, 0.22);
      m.set(coat).beam([x, 0.13, foot], [x, 1.21, end * 0.58], 0.155);
    }
  }
  m.player().block(0, 1.2, -0.06, 0.77, 0.56, 0.77);
  m.set(COMMON.gold).block(0, 1.18, -0.06, 0.8, 0.09, 0.79);
  m.set(COMMON.soilDark).block(0, 1.73, -0.06, 0.62, 0.17, 0.57);
  m.pop();
  m.layer = layer;
}

export function stable(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2;
  const hd = d / 2;
  pad(m, w, d, s.ground);
  patch(m, -hw + 0.4, 0.6, hw - 0.4, hd - 0.4, s.era === 4 ? tone(s.ground, 0.92) : mix(s.ground, COMMON.straw2, 0.4));
  patch(m, -1.24, -hd + 0.1, 1.24, hd - 0.1, tone(s.ground, 0.83), PAD_Y + 0.04);
  for (const side of [-1, 1]) stallWing(m, s, side * 3.56);
  if (s.era === 4) {
    for (let i = 0; i < 4; i++) barrel(m, s, 3.6 + (i % 2) * 0.7, 1.3 + Math.floor(i / 2) * 0.7, 0.3, 0.85);
    vehicle(m, s, -2.6, 2.45);
    banner(m, s, -hw + 0.8, 1.2, PAD_Y, 5.2, 1.4, 0.9, 'flag', 1);
    return;
  }
  // Hanging stud sign across the bridle path, with a gilded horseshoe on both sides.
  m.set(s.timber).block(0, 2.21, -0.1, 3.6, 0.25, 0.28);
  m.block(0, 2.42, -0.1, 2.03, 1.76, 0.21);
  m.player().block(0, 2.57, -0.1, 1.79, 1.49, 0.24);
  for (const k of [-1, 1]) {
    const z = -0.1 + k * 0.205;
    m.set(COMMON.gold);
    for (const side of [-1, 1]) {
      m.beam([side * 0.43, 3.84, z], [side * 0.53, 3.32, z], 0.22);
      m.beam([side * 0.53, 3.38, z], [side * 0.32, 2.92, z], 0.22);
    }
    m.block(0, 2.81, z, 0.72, 0.22, 0.22);
  }
  for (const side of [-1, 1] as const) {
    fence(m, s, [side * 1.08, hd - 0.35, side * (hw - 0.35), hd - 0.35, side * (hw - 0.35), 0.58], 'rail', 1.04);
    paddockHorse(m, side);
  }
  hayBale(m, -4.62, 1.62, 0.16, true);
  hayBale(m, -4.65, 2.92, -0.2, false);
  hayBale(m, -4.63, 2.93, 0.1, false, PAD_Y + 0.5);
  trough(m, s, 4.68, 2.39, 2.06, Math.PI / 2);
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
