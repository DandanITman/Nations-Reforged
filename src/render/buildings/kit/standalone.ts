// Standalone forts per nation and era (GDD 8.7, docs/TECH.md 23.4), built from the fort kit so they
// match city walls: watch forts (beacon tower, signal fort, pele tower), border forts (branch castle,
// frontier fort, border castle), supply forts (supply depot, waystation with a well), siege forts
// (tsukejiro, siege camp with a ring wall, siege castle) and river forts (water castle, Nile fort,
// river castle). Every one flies the owner's colour and stays inside its footprint.

import { arrowSlit, cylSlits, sandbagRing, sandbags, towerSlits } from '../../forts/kit/geom';
import { lin } from '../../world/palette';
import { battlements, column, domeOnDrum, palm, roundhouse } from './forms';
import {
  at,
  bales,
  beacon,
  bellTent,
  cannon,
  flag,
  gabions,
  gateAt,
  island,
  lookFor,
  maku,
  moat,
  nissen,
  polyRing,
  ringRect,
  rndFor,
  tent,
  towerAt,
  towerHere,
  wallRun,
  water,
  waterStairs,
  well,
} from './fortParts';
import type { Mesher } from './Mesher';
import { curvedRoof, facade, gableRoof, hall, pad, PAD_Y, patch } from './parts';
import { barrel, cart, crate, fence, lantern, sack, shaduf } from './props';
import { COMMON, mix, tone, type Style } from './style';

const CANVAS = COMMON.canvas;
const OLIVE_CLOTH = lin(0x77754e);
const CONCRETE = lin(0xa9a69e);
const GLASS = lin(0x3d5566);

/** Firing openings on all four faces of a square tower, with matching visual release anchors. */
function watchSlits(m: Mesher, radius: number, y: number, z = 0, topRadius = radius, baseY = y, topY = y + 0.7): void {
  for (let side = 0; side < 4; side++) {
    m.push().move(0, 0, z).turn(side * Math.PI / 2).set(COMMON.black);
    arrowSlit(m, { zb: radius, zt: topRadius, yb: baseY, yt: topY, s: 1 }, -0.09, y, 0.09, y + 0.7);
    m.pop();
  }
}

/** A small lookout over the entrance on camps and depots without a corner tower. */
function gateLookout(m: Mesher, s: Style, z: number, floor: number): void {
  const frame = s.era === 4 ? s.metal : s.timber;
  const top = floor + 1.45;
  at(m, 0, 0, z, 0, () => {
    for (const x of [-1.1, 1.1]) {
      m.set(s.stone).block(x, PAD_Y, 0, 0.38, 0.5, 0.95);
      m.set(frame);
      for (const side of [-0.36, 0.36]) {
        m.block(x, PAD_Y + 0.4, side, 0.17, floor - PAD_Y - 0.4, 0.17);
        m.beam([x, floor - 0.8, side], [x * 0.48, floor, side], 0.13);
      }
    }
    m.set(frame).block(0, floor - 0.18, 0, 2.65, 0.22, 1.65);
    m.set(s.wall).block(0, floor, 0, 2.4, 1.45, 1.4);
    for (const x of [-1.15, 1.15]) {
      for (const side of [-0.65, 0.65]) m.set(frame).block(x, floor, side, 0.18, 1.45, 0.18);
    }
    towerSlits(m, COMMON.black, 1.2, 0.7, floor + 0.35, top - 0.4);
    if (s.era === 4 || s.nation === 'egypt') m.set(s.trim).block(0, top, 0, 2.65, 0.18, 1.72);
    else if (s.nation === 'japan') curvedRoof(m, s, 0, 0, 2.4, 1.4, top, 0.72, 0.25, true, false, s.wall);
    else gableRoof(m, 0, 0, 2.4, 1.4, top, 0.72, 0.2, true, s.roof, s.roofEdge, s.wall, 0.14, 0, 'slate');
  });
}

/** A concrete observation tower with a glazed cabin, a radio mast and a flag (era 4 watch forts). */
function observationPost(m: Mesher, s: Style, wall: typeof CONCRETE): void {
  m.set(tone(wall, 0.92)).box(-1.5, -3, -1.5, 1.5, PAD_Y + 0.4, 1.5);
  m.set(wall).box(-1.3, PAD_Y + 0.4, -1.3, 1.3, PAD_Y + 6.4, 1.3);
  m.body(-1.3, -1.3, 1.3, 1.3, PAD_Y + 6.4);
  m.set(tone(wall, 0.85)).box(-1.75, PAD_Y + 6.4, -1.75, 1.75, PAD_Y + 6.6, 1.75);
  m.set(GLASS).box(-1.55, PAD_Y + 6.6, -1.55, 1.55, PAD_Y + 7.6, 1.55);
  watchSlits(m, 1.55, PAD_Y + 6.75);
  m.set(wall).box(-1.7, PAD_Y + 7.6, -1.7, 1.7, PAD_Y + 7.9, 1.7);
  m.set(s.metal);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.block(sx * 1.5, PAD_Y + 6.6, sz * 1.5, 0.1, 1.0, 0.1);
  m.set(COMMON.black).box(-0.45, PAD_Y, 1.29, 0.45, PAD_Y + 2.1, 1.33);
  m.set(s.metal).cyl(-0.9, -0.9, PAD_Y + 7.9, PAD_Y + 11.4, 0.06, 0.03, 5);
  m.box(-1.2, PAD_Y + 10.4, -0.92, -0.6, PAD_Y + 10.46, -0.88);
  sandbagRing(m, lin(0xb8a479), 0, 0, 2.3, PAD_Y, 2, 0.5, Math.PI * 2 - 0.5);
  flag(m, s, 0.9, 0.9, PAD_Y + 7.9, 2.6, 1.3, 0.8, -1);
}

// ---------------------------------------------------------------------------------------------
// Watch fort (6 x 6): a tall lookout that links into a signal chain.
// ---------------------------------------------------------------------------------------------

export function watchFort(m: Mesher, s: Style, w: number, d: number): void {
  const l = lookFor(s);
  const rnd = rndFor(s, 1);
  pad(m, w, d, s.ground);
  if (s.era === 4) {
    observationPost(m, s, s.nation === 'egypt' ? mix(CONCRETE, s.wall, 0.4) : CONCRETE);
    return;
  }
  if (s.nation === 'japan') {
    if (s.era === 1) {
      // Beacon tower: a tall wooden yagura, a fire basket beside it and a low stockade.
      fence(m, s, [-1.0, 2.75, -2.75, 2.75, -2.75, -2.75, 2.75, -2.75, 2.75, 2.75, 1.0, 2.75], 'palisade', 1.2);
      at(m, 0, 0, -0.3, 0, () => towerHere(m, l, 3.2, 8.6, rnd));
      beacon(m, 1.9, 1.9, PAD_Y, s.timber);
      return;
    }
    if (s.era === 2) {
      towerHere(m, l, 4.6, 9.8, rnd);
      beacon(m, -2.15, 2.15, PAD_Y, s.timber);
      lantern(m, s, 2.2, 2.3);
      return;
    }
    // Era 3: a hinomi-yagura fire lookout with a bell under a small curved roof.
    m.set(s.stone).frustum(0, 0, -3, PAD_Y + 0.5, 4.6, 4.6, 4.2, 4.2);
    m.set(s.timber);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.beam([sx * 1.9, PAD_Y + 0.4, sz * 1.9], [sx * 0.9, PAD_Y + 8.8, sz * 0.9], 0.2);
    m.set(s.wood);
    for (let f = 0; f < 4; f++) {
      at(m, 0, 0, 0, (f * Math.PI) / 2, () => {
        for (const y of [2.4, 5.0, 7.2]) {
          const k = y / 8.8;
          const r = 1.9 + (0.9 - 1.9) * k;
          m.box(-r, PAD_Y + y, r - 0.06, r, PAD_Y + y + 0.14, r + 0.06);
        }
      });
    }
    m.set(s.wood).box(-1.3, PAD_Y + 8.6, -1.3, 1.3, PAD_Y + 8.8, 1.3);
    m.set(s.timber).box(-1.3, PAD_Y + 8.8, 1.2, 1.3, PAD_Y + 9.5, 1.3);
    m.box(-1.3, PAD_Y + 8.8, -1.3, 1.3, PAD_Y + 9.5, -1.2);
    m.box(-1.3, PAD_Y + 8.8, -1.3, -1.2, PAD_Y + 9.5, 1.3);
    m.box(1.2, PAD_Y + 8.8, -1.3, 1.3, PAD_Y + 9.5, 1.3);
    watchSlits(m, 1.3, PAD_Y + 8.8);
    curvedRoof(m, s, 0, 0, 1.6, 1.6, PAD_Y + 10.0, 0.9, 0.35, false, false, s.wall);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.set(s.timber).block(sx * 0.7, PAD_Y + 8.8, sz * 0.7, 0.12, 1.25, 0.12);
    m.set(COMMON.gold).cyl(0, 0, PAD_Y + 9.0, PAD_Y + 9.8, 0.32, 0.22, 8, true, true);
    flag(m, s, 2.1, 2.1, PAD_Y, 5.5, 0.6, 2.2, -1);
    return;
  }
  if (s.nation === 'egypt') {
    if (s.era === 1) {
      // Signal fort: a battered mudbrick tower with rounded merlons, a beacon on top, a low yard wall.
      m.set(l.face).frustum(0, -0.4, -3, PAD_Y + 6.4, 3.8, 3.8, 3.1, 3.1);
    m.body(-1.6, -2.0, 1.6, 1.2, PAD_Y + 6.4);
      m.set(l.cap).frustum(0, -0.4, PAD_Y + 6.4, PAD_Y + 6.6, 3.1, 3.1, 3.2, 3.2);
      battlements(m, l.cap, -1.6, -2.0, 1.6, 1.2, PAD_Y + 6.6, 0.5);
      watchSlits(m, 1.9, PAD_Y + 3.6, -0.4, 1.55, -3, PAD_Y + 6.4);
      m.set(l.dark);
      m.box(-0.5, PAD_Y, 1.5, 0.5, PAD_Y + 1.9, 1.54);
      beacon(m, 0, -0.4, PAD_Y + 6.6, s.timber);
      wallRun(m, l, -2.5, 2.4, -0.9, 2.4, 0.9, 1.9, 0, 0, rnd);
      wallRun(m, l, 0.9, 2.4, 2.5, 2.4, 0.9, 1.9, 0, 0, rnd);
      flag(m, s, 1.2, -1.6, PAD_Y + 6.6, 3.2, 1.2, 0.75, -1);
      return;
    }
    if (s.era === 2) {
      towerHere(m, l, 4.4, 9.0, rnd);
      beacon(m, 0, 0, PAD_Y + 8.25, s.timber);
      flag(m, s, -1.3, -1.3, PAD_Y + 8.25, 2.6, 1.2, 0.75, 1);
      return;
    }
    // Era 3: a whitewashed semaphore tower with signal arms.
    m.set(s.stone).box(-1.8, -3, -1.8, 1.8, PAD_Y + 0.5, 1.8);
    m.set(s.wall).box(-1.5, PAD_Y + 0.5, -1.5, 1.5, PAD_Y + 7.0, 1.5);
    m.body(-1.5, -1.5, 1.5, 1.5, PAD_Y + 7.0);
    m.set(s.trim).box(-1.7, PAD_Y + 7.0, -1.7, 1.7, PAD_Y + 7.3, 1.7);
    m.set(s.glass);
    for (const y of [2.2, 4.8]) m.box(-0.3, PAD_Y + y, 1.48, 0.3, PAD_Y + y + 1.0, 1.53);
    watchSlits(m, 1.53, PAD_Y + 4.95);
    m.set(s.door).box(-0.5, PAD_Y + 0.5, 1.48, 0.5, PAD_Y + 2.6, 1.53);
    m.set(s.timber).cyl(0, 0, PAD_Y + 7.3, PAD_Y + 11.0, 0.09, 0.07, 6);
    m.box(-1.3, PAD_Y + 10.2, -0.06, 1.3, PAD_Y + 10.4, 0.06);
    m.beam([-1.3, PAD_Y + 10.3, 0], [-1.9, PAD_Y + 11.0, 0], 0.1);
    m.beam([1.3, PAD_Y + 10.3, 0], [1.8, PAD_Y + 9.6, 0], 0.1);
    flag(m, s, 1.2, 1.2, PAD_Y + 7.3, 2.6, 1.2, 0.75, -1);
    return;
  }
  // England.
  if (s.era === 1) {
    // A timber tower on a motte, a fire basket and a palisade round the foot.
    m.set(COMMON.soil).frustum(0, 0, -3, PAD_Y + 0.2, 5.8, 5.8, 5.6, 5.6);
    m.set(l.top).frustum(0, 0, PAD_Y + 0.2, PAD_Y + 2.0, 5.6, 5.6, 3.4, 3.4);
    at(m, 0, PAD_Y + 2.0, 0, 0, () => towerHere(m, l, 3.0, 6.2, rnd));
    beacon(m, 1.45, 1.45, PAD_Y + 0.6, s.timber);
    return;
  }
  if (s.era === 2) {
    // Pele tower with a barmkin wall.
    at(m, 0, 0, -0.5, 0, () => towerHere(m, l, 4.4, 9.2, rnd));
    wallRun(m, l, -2.3, 2.2, -0.8, 2.2, 1.4, 2.6, 0, 0, rnd);
    wallRun(m, l, 0.8, 2.2, 2.3, 2.2, 1.4, 2.6, 0, 0, rnd);
    flag(m, s, -1.2, -1.7, PAD_Y + 8.2, 2.6, 1.3, 0.85, 1);
    return;
  }
  // Era 3: a Martello tower with a gun on the roof.
  m.set(s.stone).cyl(0, 0, -3, PAD_Y + 0.6, 2.85, 2.85, 12, false);
  m.set(tone(s.stone, 1.04)).cyl(0, 0, PAD_Y + 0.6, PAD_Y + 6.2, 2.75, 2.45, 12, true);
  m.body(-2.5, -2.5, 2.5, 2.5, PAD_Y + 6.2);
  m.set(tone(s.stone, 0.92)).cyl(0, 0, PAD_Y + 6.2, PAD_Y + 6.9, 2.5, 2.5, 12, false);
  m.set(s.glass);
  m.box(-0.25, PAD_Y + 3.2, 2.56, 0.25, PAD_Y + 4.0, 2.66);
  cylSlits(m, COMMON.black, 0, 0, 2.6, PAD_Y + 3.25, 0.65, 0.18, 6, Math.PI / 6, true);
  m.set(s.door).box(-0.45, PAD_Y + 2.4, -2.66, 0.45, PAD_Y + 3.9, -2.56);
  cannon(m, s, 0, 0.3, PAD_Y + 6.2, 0.4);
  flag(m, s, -1.2, -1.2, PAD_Y + 6.2, 3.2, 1.4, 0.9, 1);
}

// ---------------------------------------------------------------------------------------------
// Border fort (12 x 12): a small walled fort with a garrison building.
// ---------------------------------------------------------------------------------------------

export function borderFort(m: Mesher, s: Style, w: number, d: number): void {
  const l = lookFor(s);
  const rnd = rndFor(s, 2);
  const hw = w / 2;
  pad(m, w, d, s.ground);
  patch(m, -hw + 1.4, -hw + 1.4, hw - 1.4, hw - 1.4, mix(s.ground, COMMON.dirt, 0.25));
  if (s.nation === 'japan') {
    if (s.era === 1) {
      ringRect(m, l, 4.9, 4.9, 0.6, 2.6, { gate: { W: 3.6, D: 2.0, H: 2.6 } }, rnd);
      towerAt(m, l, -3.6, -3.6, 2.6, 6.4, 0, 0, rnd);
      hall(m, s, 1.2, -1.6, 4.2, 3.0, 2.0, { roof: 'thatch', ridgeX: true });
      return;
    }
    if (s.era === 2) {
      // Branch castle: plastered walls, two yagura and a two-tier keep.
      ringRect(m, l, 4.5, 4.5, 1.6, 3.6, { gate: { W: 3.8, D: 2.4, H: 3.6 } }, rnd);
      towerAt(m, l, -4.2, -4.2, 3.2, 6.6, 0, 0, rnd);
      towerAt(m, l, 4.2, -4.2, 3.2, 6.6, 0, 0, rnd);
      keepJapan(m, s, 0, -0.8, 1.6);
      return;
    }
    if (s.era === 3) {
      starFort(m, s, l, rnd);
      hall(m, s, 0, -0.8, 4.0, 3.0, 2.4, { roof: 'curved', ov: 0.5 });
      flag(m, s, 2.6, 1.6, PAD_Y, 6.0, 0.7, 2.4, -1);
      return;
    }
    modernCompound(m, s, l, rnd);
    return;
  }
  if (s.nation === 'egypt') {
    if (s.era === 1) {
      ringRect(m, l, 4.6, 4.6, 1.6, 3.6, { tower: { S: 2.6, H: 4.8 }, gate: { W: 3.8, D: 2.6, H: 3.6 } }, rnd);
      hall(m, s, 0, -1.4, 4.4, 2.8, 2.2, { roof: 'flat', ov: 0.1 });
      palm(m, 2.6, 1.2, 3.2, 0.3, 1.7);
      flag(m, s, -2.4, 1.6, PAD_Y, 6.8, 1.4, 0.9, 1);
      return;
    }
    if (s.era === 2) {
      ringRect(m, l, 4.3, 4.3, 1.8, 4.4, { tower: { S: 2.8, H: 6.0 }, gate: { W: 4.0, D: 2.8, H: 4.4 } }, rnd);
      const top = hall(m, s, 0, -1.2, 4.0, 3.0, 2.6, { roof: 'flat', ov: 0.1, windows: false });
      domeOnDrum(m, s, 0, -1.2, 1.2, top - 0.2, 0.6, s.wall2, 10);
      flag(m, s, 2.4, 1.4, PAD_Y, 8.0, 1.4, 0.9, -1);
      return;
    }
    if (s.era === 3) {
      starFort(m, s, l, rnd);
      hall(m, s, 0, -0.8, 4.2, 3.0, 2.4, { roof: 'flat', ov: 0.1 });
      flag(m, s, 2.6, 1.6, PAD_Y, 7.0, 1.4, 0.9, -1);
      return;
    }
    modernCompound(m, s, l, rnd);
    return;
  }
  // England.
  if (s.era === 1) {
    // Motte and bailey: a ringwork bailey, a motte with a timber tower in the back corner.
    ringRect(m, l, 4.5, 4.5, 2.0, 2.4, { gate: { W: 3.6, D: 2.6, H: 2.4 } }, rnd);
    m.set(COMMON.soil).cyl(-2.2, -2.2, -3, PAD_Y + 0.2, 2.5, 2.5, 10, false);
    m.set(l.top).cyl(-2.2, -2.2, PAD_Y + 0.2, PAD_Y + 2.2, 2.5, 1.5, 10, true);
    at(m, -2.2, PAD_Y + 2.2, -2.2, 0, () => towerHere(m, l, 2.4, 5.2, rnd));
    hall(m, s, 2.0, -0.4, 2.8, 3.6, 1.8, { roof: 'thatch', ridgeX: false });
    return;
  }
  if (s.era === 2) {
    ringRect(m, l, 4.5, 4.5, 1.8, 5.0, { tower: { S: 2.8, H: 7.2 }, gate: { W: 4.0, D: 2.6, H: 5.0 } }, rnd);
    m.set(l.base).box(-1.9, -3, -2.6, 1.9, PAD_Y + 0.6, 1.2);
    m.set(l.face).box(-1.7, PAD_Y + 0.6, -2.4, 1.7, PAD_Y + 9.0, 1.0);
    m.body(-1.7, -2.4, 1.7, 1.0, PAD_Y + 9.0);
    m.set(l.cap).box(-1.8, PAD_Y + 8.8, -2.5, 1.8, PAD_Y + 9.0, 1.1);
    battlements(m, l.cap, -1.8, -2.5, 1.8, 1.1, PAD_Y + 9.0, 0.5);
    m.set(l.dark);
    for (const y of [3.6, 6.4]) m.box(-0.1, PAD_Y + y, 0.98, 0.1, PAD_Y + y + 0.9, 1.04);
    flag(m, s, -1.2, -1.8, PAD_Y + 9.0, 3.4, 1.6, 1.0, 1);
    return;
  }
  if (s.era === 3) {
    starFort(m, s, l, rnd);
    hall(m, s, 0, -0.8, 4.4, 3.0, 2.4, { roof: 'slate', ridgeX: true });
    flag(m, s, 2.6, 1.6, PAD_Y, 7.0, 1.4, 0.9, -1);
    return;
  }
  modernCompound(m, s, l, rnd);
}

/** A two-tier Japanese keep on a stone base (branch castles, water castles). */
function keepJapan(m: Mesher, s: Style, cx: number, cz: number, base: number): void {
  m.set(s.stone).frustum(cx, cz, -3, PAD_Y + base, 5.2, 4.6, 4.4, 3.8);
  let y = PAD_Y + base;
  const t1 = 2.4;
  m.set(s.wall).box(cx - 1.9, y, cz - 1.6, cx + 1.9, y + t1, cz + 1.6);
  m.body(cx - 1.9, cz - 1.6, cx + 1.9, cz + 1.6, y + t1);
  facade(m, s, cx, cz, 3.8, 3.2, y, y + t1, { door: true, storeys: 1, doorW: 1.0 });
  curvedRoof(m, s, cx, cz, 3.8, 3.2, y + t1, 1.1, 0.5, false, true, s.wall);
  y += t1 + 0.5;
  m.set(s.wall).box(cx - 1.2, y - 0.3, cz - 1.0, cx + 1.2, y + 1.8, cz + 1.0);
  facade(m, s, cx, cz, 2.4, 2.0, y, y + 1.8, { door: false, storeys: 1, windows: false });
  at(m, cx, 0, cz, 0, () => towerSlits(m, COMMON.black, 1.2, 1, y + 0.7, y + 1.4));
  curvedRoof(m, s, cx, cz, 2.4, 2.0, y + 1.8, 1.2, 0.45, true, false, s.wall);
  flag(m, s, cx + 2.6, cz + 2.2, PAD_Y + base, 5.0, 0.6, 2.0, -1);
}

/** Era 3: four rampart sides with arrowhead bastions on the corners and a gate in front. */
function starFort(m: Mesher, s: Style, l: ReturnType<typeof lookFor>, rnd: () => number): void {
  const h = 3.9;
  const T = 2.4;
  const H = 3.0;
  wallRun(m, l, -h, h, -1.9, h, T, H, 0, 0, rnd);
  wallRun(m, l, 1.9, h, h, h, T, H, 0, 0, rnd);
  wallRun(m, l, h, h, h, -h, T, H, 0, 0, rnd);
  wallRun(m, l, h, -h, -h, -h, T, H, 0, 0, rnd);
  wallRun(m, l, -h, -h, -h, h, T, H, 0, 0, rnd);
  gateAt(m, l, 0, h, 0, 3.8, 2.6, H, T, 0.2, rnd);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      at(m, sx * (h + 0.1), 0, sz * (h + 0.1), Math.atan2(sx, sz), () => towerHere(m, l, 2.6, 3.4, rnd));
    }
  }
  void s;
}

/** Era 4: a blockhouse inside a low line of the era's wall, corner posts and a mast. */
function modernCompound(m: Mesher, s: Style, l: ReturnType<typeof lookFor>, rnd: () => number): void {
  ringRect(m, l, 4.8, 4.8, 1.2, 1.7, { gate: { W: 3.6, D: 1.8, H: 1.7 } }, rnd);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    at(m, sx * 3.6, 0, sz * 3.6, Math.atan2(sx, sz), () => towerHere(m, l, 2.6, 4.4, rnd));
  }
  const wall = s.nation === 'egypt' ? mix(CONCRETE, s.wall, 0.4) : CONCRETE;
  m.set(tone(wall, 0.92)).box(-2.4, -3, -1.8, 2.4, PAD_Y + 0.3, 1.2);
  m.set(wall).box(-2.2, PAD_Y + 0.3, -1.6, 2.2, PAD_Y + 2.6, 1.0);
  m.set(tone(wall, 0.85)).box(-2.4, PAD_Y + 2.6, -1.8, 2.4, PAD_Y + 2.9, 1.2);
  m.set(COMMON.black);
  for (const x of [-1.3, 1.3]) m.box(x - 0.45, PAD_Y + 1.6, 0.98, x + 0.45, PAD_Y + 1.85, 1.03);
  m.box(-0.45, PAD_Y + 0.3, 0.98, 0.45, PAD_Y + 2.1, 1.03);
  sandbags(m, l.bag, -2.2, 2.2, 0.6, PAD_Y + 2.9, 2);
  m.set(s.metal).cyl(1.6, -1.2, PAD_Y + 2.9, PAD_Y + 10.5, 0.06, 0.03, 5);
  flag(m, s, -1.6, -1.2, PAD_Y + 2.9, 4.2, 1.6, 1.0, 1);
}

// ---------------------------------------------------------------------------------------------
// Supply fort (10 x 10): stores that heal squads and stop attrition.
// ---------------------------------------------------------------------------------------------

export function supplyFort(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2;
  const hd = d / 2;
  pad(m, w, d, s.ground);
  // A depot fires only when citizens are sheltering inside.
  const waterTank = s.nation === 'egypt' && s.era === 4;
  gateLookout(m, s, hd - 1.1, PAD_Y + (waterTank ? 5.7 : 4.1));
  if (s.nation === 'japan') {
    if (s.era === 1) {
      fence(m, s, [-1.2, hd - 0.3, -hw + 0.3, hd - 0.3, -hw + 0.3, -hd + 0.3, hw - 0.3, -hd + 0.3, hw - 0.3, hd - 0.3, 1.2, hd - 0.3], 'palisade', 1.3);
      for (const x of [-2.2, 2.0]) granary(m, s, x, -2.2);
      bales(m, -2.2, 1.6, 4, 2, 0);
      bales(m, 2.0, 1.4, 3, 2, Math.PI / 2);
      flag(m, s, 3.6, 3.4, PAD_Y, 5.6, 0.6, 2.2, -1);
      return;
    }
    if (s.era <= 3) {
      fence(m, s, [-1.4, hd - 0.3, -hw + 0.3, hd - 0.3, -hw + 0.3, -hd + 0.3, hw - 0.3, -hd + 0.3, hw - 0.3, hd - 0.3, 1.4, hd - 0.3], s.era === 3 ? 'stone' : 'rail', 1.2);
      hall(m, s, -2.0, -2.2, 3.6, 3.2, s.era === 3 ? 3.6 : 2.8, { roof: 'curved', ov: 0.45, rise: 1.3, storeys: 1, doorW: 1.0 });
      hall(m, s, 2.2, -2.4, 2.8, 2.6, 2.4, { roof: 'curved', ov: 0.4, rise: 1.1, doorW: 0.9 });
      bales(m, -1.6, 1.8, 4, 3, 0);
      cart(m, s, 2.6, 1.8, -0.3, COMMON.straw);
      lantern(m, s, 0.6, 3.6);
      flag(m, s, 3.8, 3.6, PAD_Y, 6.4, 0.6, 2.4, -1);
      return;
    }
    modernDepot(m, s, hw, hd);
    return;
  }
  if (s.nation === 'egypt') {
    if (s.era === 4) {
      modernDepot(m, s, hw, hd);
      // Water tank on stilts.
      m.set(s.metal);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.block(-2.8 + sx * 0.8, PAD_Y, 2.4 + sz * 0.8, 0.12, 4.0, 0.12);
      m.set(tone(s.wall, 0.95)).cyl(-2.8, 2.4, PAD_Y + 4.0, PAD_Y + 5.6, 1.15, 1.15, 10, true, true);
      return;
    }
    // Road waystation: a courtyard wall, storerooms, a well in the middle.
    const l = lookFor(s);
    const rnd = rndFor(s, 3);
    const H = s.era === 1 ? 1.8 : 2.2;
    wallRun(m, l, -hw + 0.6, -hd + 0.6, hw - 0.6, -hd + 0.6, 0.9, H, 0, 0, rnd);
    wallRun(m, l, -hw + 0.6, -hd + 0.6, -hw + 0.6, hd - 0.6, 0.9, H, 0, 0, rnd);
    wallRun(m, l, hw - 0.6, -hd + 0.6, hw - 0.6, hd - 0.6, 0.9, H, 0, 0, rnd);
    wallRun(m, l, -hw + 0.6, hd - 0.6, -1.3, hd - 0.6, 0.9, H, 0, 0, rnd);
    wallRun(m, l, 1.3, hd - 0.6, hw - 0.6, hd - 0.6, 0.9, H, 0, 0, rnd);
    const top = hall(m, s, 0, -2.9, 7.0, 2.0, 2.2, { roof: 'flat', ov: 0.1, doorX: 0 });
    void top;
    if (s.era >= 2) for (const x of [-2.6, -0.9, 0.9, 2.6]) column(m, s, x, -1.5, PAD_Y, 2.4, 0.18, s.wall2);
    if (s.era >= 2) m.set(s.roof).box(-3.3, PAD_Y + 2.4, -1.9, 3.3, PAD_Y + 2.62, -1.2);
    well(m, s, 0, 1.0);
    if (s.era === 1) shaduf(m, s, 1.6, 1.0, 0.4);
    else {
      m.set(s.wall2).cyl(0, 1.0, PAD_Y + 2.0, PAD_Y + 2.1, 0.95, 0.95, 10, false);
      for (const sx of [-1, 1]) m.set(s.wall2).block(sx * 0.85, PAD_Y + 0.8, 1.0, 0.16, 1.25, 0.16);
      m.set(s.roof).dome(0, 1.0, PAD_Y + 2.1, 0.95, 0.75, 10, 3);
    }
    palm(m, -3.2, 2.6, 3.4, 0.35, 2.4);
    for (let i = 0; i < 3; i++) sack(m, 2.6 + (i % 2) * 0.5, 2.2 + i * 0.35, i);
    flag(m, s, 3.5, 3.4, PAD_Y, 6.6, 1.4, 0.9, -1);
    return;
  }
  // England.
  if (s.era === 4) {
    nissen(m, -1.8, -2.0, 5.4, 1.7, 0, tone(s.metal, 1.1), CONCRETE);
    nissen(m, 2.6, 1.0, 4.0, 1.4, Math.PI / 2, tone(s.metal, 1.1), CONCRETE);
    for (let i = 0; i < 4; i++) barrel(m, s, -3.4 + (i % 2) * 0.7, 2.0 + Math.floor(i / 2) * 0.7, 0.3, 0.85);
    crate(m, s, -1.0, PAD_Y, 2.6, 0.8, 0.2);
    crate(m, s, -0.2, PAD_Y, 2.8, 0.8, -0.1);
    crate(m, s, -0.6, PAD_Y + 0.8, 2.7, 0.7, 0.4);
    flag(m, s, 3.8, -3.6, PAD_Y, 6.0, 1.4, 0.9, -1);
    return;
  }
  const roofKind = s.era === 1 ? 'thatch' : s.era === 2 ? 'thatch' : 'slate';
  const wallCol = s.era === 2 ? s.stone : undefined;
  fence(m, s, [-1.4, hd - 0.3, -hw + 0.3, hd - 0.3, -hw + 0.3, -hd + 0.3, hw - 0.3, -hd + 0.3, hw - 0.3, hd - 0.3, 1.4, hd - 0.3], s.era === 1 ? 'wattle' : s.era === 2 ? 'stone' : 'rail', 1.1);
  hall(m, s, -0.6, -2.4, 6.4, 3.4, s.era === 3 ? 3.4 : 2.6, { roof: roofKind, ridgeX: true, wall: wallCol, frame: s.era === 1 ? false : undefined, doorW: 1.6 });
  cart(m, s, 2.6, 1.4, -0.4, COMMON.hay);
  for (let i = 0; i < 4; i++) barrel(m, s, -3.4 + (i % 2) * 0.7, 1.2 + Math.floor(i / 2) * 0.7);
  for (let i = 0; i < 3; i++) sack(m, -1.2 + i * 0.45, 2.4, i * 0.7);
  if (s.era >= 2) crate(m, s, 0.6, PAD_Y, 1.6, 0.8, 0.3);
  if (s.era === 2) well(m, s, 3.0, -0.6, 0.6);
  flag(m, s, 3.8, 3.6, PAD_Y, 6.4, 1.4, 0.9, -1);
}

/** A raised granary on stilts with a thatched roof (Japan era 1). */
function granary(m: Mesher, s: Style, x: number, z: number): void {
  m.set(s.timber);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.cyl(x + sx * 0.9, z + sz * 0.8, PAD_Y, PAD_Y + 1.3, 0.11, 0.11, 5, false);
  m.set(s.wood).box(x - 1.2, PAD_Y + 1.3, z - 1.1, x + 1.2, PAD_Y + 1.45, z + 1.1);
  m.set(s.wall).box(x - 1.0, PAD_Y + 1.45, z - 0.9, x + 1.0, PAD_Y + 2.7, z + 0.9);
  m.body(x - 1.2, z - 1.1, x + 1.2, z + 1.1, PAD_Y + 2.7);
  gableRoof(m, x, z, 2.0, 1.8, PAD_Y + 2.7, 1.5, 0.35, true, s.roof, s.roofEdge, s.wall, 0.3, 0, 'thatch');
}

/** Era 4 depot: a steel shed, crates, fuel drums and a flag. */
function modernDepot(m: Mesher, s: Style, hw: number, hd: number): void {
  fence(m, s, [-1.6, hd - 0.3, -hw + 0.3, hd - 0.3, -hw + 0.3, -hd + 0.3, hw - 0.3, -hd + 0.3, hw - 0.3, hd - 0.3, 1.6, hd - 0.3], 'wire', 1.4);
  hall(m, s, 0.6, -2.3, 6.4, 3.6, 3.2, { roof: 'metal', ridgeX: true, rise: 0.8, doorW: 2.4, windows: false });
  for (let i = 0; i < 6; i++) barrel(m, s, 2.4 + (i % 3) * 0.66, 1.4 + Math.floor(i / 3) * 0.66, 0.3, 0.85);
  crate(m, s, -0.8, PAD_Y, 1.6, 0.9, 0.1);
  crate(m, s, 0.2, PAD_Y, 1.8, 0.9, -0.2);
  crate(m, s, -0.4, PAD_Y + 0.9, 1.7, 0.8, 0.3);
  flag(m, s, -3.8, 3.4, PAD_Y, 6.0, 1.4, 0.9, 1);
}

// ---------------------------------------------------------------------------------------------
// Siege fort (14 x 14): a walled camp near an enemy city.
// ---------------------------------------------------------------------------------------------

export function siegeFort(m: Mesher, s: Style, w: number, d: number): void {
  const l = lookFor(s);
  const rnd = rndFor(s, 4);
  pad(m, w, d, mix(s.ground, COMMON.dirt, 0.2));
  if (s.nation === 'japan') {
    if (s.era <= 2) {
      // Tsukejiro: a stockade (stone walls later) with yagura, maku curtains and nobori.
      const T = s.era === 1 ? 0.6 : 1.6;
      const H = s.era === 1 ? 2.8 : 3.4;
      ringRect(m, l, 5.6, 5.6, T, H, { gate: { W: 3.8, D: 2.4, H } }, rnd);
      towerAt(m, l, -4.9, -4.9, 2.8, 6.4, 0, 0, rnd);
      towerAt(m, l, 4.9, -4.9, 2.8, 6.4, 0, 0, rnd);
      maku(m, s, [-2.8, 1.2, -2.8, -2.2, 2.8, -2.2, 2.8, 1.2], 1.6);
      m.set(s.wood).box(-0.9, PAD_Y, -1.4, 0.9, PAD_Y + 0.45, -0.4);
      for (const x of [-3.4, 3.4]) flag(m, s, x, 2.6, PAD_Y, 6.4, 0.6, 2.4, x < 0 ? 1 : -1);
      return;
    }
    if (s.era === 3) {
      starFort(m, s, l, rnd);
      maku(m, s, [-2.2, 0.6, -2.2, -2.0, 2.2, -2.0, 2.2, 0.6], 1.5);
      cannon(m, s, 0, -0.6, PAD_Y, 0);
      flag(m, s, 3.0, 1.8, PAD_Y, 6.4, 0.6, 2.4, -1);
      return;
    }
    modernCompound(m, s, l, rnd);
    return;
  }
  if (s.nation === 'egypt') {
    // Siege camp with a ring wall and tents.
    const T = s.era === 1 ? 1.2 : s.era === 2 ? 1.4 : s.era === 3 ? 2.2 : 2.4;
    const H = s.era === 1 ? 2.6 : s.era === 2 ? 3.2 : s.era === 3 ? 2.6 : 1.8;
    polyRing(m, l, 0, 0, 6.75 - T * 0.84, 10, T, H, 3.2, rnd);
    gateLookout(m, s, (6.75 - T * 0.84) * Math.cos(Math.PI / 10), PAD_Y + 3.8);
    const cloth = s.era === 4 ? OLIVE_CLOTH : CANVAS;
    tent(m, -2.0, -1.8, 2.6, 1.8, 1.4, 0.3, cloth);
    tent(m, 2.2, -1.6, 2.4, 1.8, 1.4, -0.4, cloth);
    tent(m, -2.4, 1.4, 2.2, 1.6, 1.3, -0.2, tone(cloth, 0.95));
    if (s.era === 3) cannon(m, s, 2.0, 1.6, PAD_Y, 0.2);
    else bellTent(m, 2.2, 1.6, 1.0, 1.9, tone(cloth, 1.02));
    flag(m, s, 0, 0.2, PAD_Y, 7.2, 1.6, 1.0, 1);
    return;
  }
  // England.
  if (s.era === 1) {
    polyRing(m, l, 0, 0, 5.5, 8, 2.0, 2.6, 3.4, rnd);
    towerHere(m, l, 2.8, 5.6, rnd);
    tent(m, -2.4, 1.6, 2.2, 1.6, 1.3, 0.4, CANVAS);
    tent(m, 2.5, 1.4, 2.2, 1.6, 1.3, -0.5, CANVAS);
    return;
  }
  if (s.era === 2) {
    ringRect(m, l, 5.4, 5.4, 1.6, 3.6, { tower: { S: 2.8, H: 6.0 }, gate: { W: 3.8, D: 2.8, H: 3.6 } }, rnd);
    tent(m, -1.8, -1.6, 2.6, 1.8, 1.5, 0, CANVAS);
    bellTent(m, 2.0, -1.6, 1.1, 2.1, tone(CANVAS, 0.96));
    flag(m, s, 0, 1.2, PAD_Y, 8.0, 1.6, 1.0, 1);
    return;
  }
  if (s.era === 3) {
    // An earthwork battery: brick-faced front and flanks, guns and gabions, open at the back.
    ringRect(m, l, 5.2, 5.0, 2.4, 2.8, { openBack: true }, rnd);
    gateLookout(m, s, -5.5, PAD_Y + 3.8);
    for (const x of [-2.4, 0, 2.4]) cannon(m, s, x, 2.0, PAD_Y, 0);
    gabions(m, -3.6, -0.6, 3, Math.PI / 2, lin(0x9b8455));
    gabions(m, 3.6, -0.6, 3, Math.PI / 2, lin(0x9b8455));
    tent(m, 0, -3.6, 3.0, 1.8, 1.5, 0, CANVAS);
    flag(m, s, -4.2, -4.4, PAD_Y, 7.0, 1.6, 1.0, 1);
    return;
  }
  modernCompound(m, s, l, rnd);
}

// ---------------------------------------------------------------------------------------------
// River fort (10 x 10): guards a ford, with water inside the footprint.
// ---------------------------------------------------------------------------------------------

export function riverFort(m: Mesher, s: Style, w: number, d: number): void {
  const l = lookFor(s);
  const rnd = rndFor(s, 5);
  const hw = w / 2;
  const hd = d / 2;
  pad(m, w, d, s.ground);
  if (s.nation === 'egypt') {
    // Nile fort: a fort at the back, a quay with water stairs at the front.
    water(m, -hw + 0.1, 1.9, hw - 0.1, hd - 0.1);
    waterStairs(m, l.base, -1.6, 1.6, 0.9, 2.9, PAD_Y + 0.3);
    if (s.era === 4) {
      wallRun(m, l, -hw + 0.4, 0.4, -2.0, 0.4, 2.4, 1.8, 0, -3, rnd);
      wallRun(m, l, 2.0, 0.4, hw - 0.4, 0.4, 2.4, 1.8, 0, -3, rnd);
      at(m, 0, 0, -2.6, Math.PI, () => towerHere(m, l, 3.0, 4.4, rnd));
      m.set(s.wood).box(2.2, PAD_Y + 0.05, 1.8, 3.6, PAD_Y + 0.3, hd - 0.2);
      flag(m, s, -3.4, -3.0, PAD_Y, 6.0, 1.4, 0.9, 1);
      return;
    }
    const T = s.era === 3 ? 2.0 : 1.4;
    const H = s.era === 3 ? 2.8 : s.era === 2 ? 4.2 : 3.6;
    const tw = s.era === 3 ? undefined : { S: 2.4, H: s.era === 2 ? 5.8 : 4.8 };
    at(m, 0, 0, -1.6, 0, () => ringRect(m, l, 3.4, 2.1, T, H, { tower: tw, gate: { W: 3.0, D: T + 1.2, H } }, rnd));
    if (s.era === 3) {
      gateLookout(m, s, 0.5, PAD_Y + 4.3);
      cannon(m, s, -1.8, 1.0, PAD_Y, 0.2);
      cannon(m, s, 1.8, 1.0, PAD_Y, -0.2);
    }
    flag(m, s, -1.2, -1.8, PAD_Y, 7.6, 1.4, 0.9, 1);
    return;
  }
  // Japan and England: a moated island fort.
  moat(m, s, hw - 0.1, hd - 0.1, 1.5, true);
  if (s.nation === 'japan') {
    if (s.era === 1) {
      island(m, 3.3, 3.3, 0.5, COMMON.soil, mix(s.ground, COMMON.soil, 0.3));
      polyRing(m, l, 0, 0, 2.9, 8, 0.5, 2.4, 2.0, rnd);
      at(m, 0, PAD_Y + 0.5, -0.6, 0, () => towerHere(m, l, 2.4, 5.6, rnd));
      return;
    }
    if (s.era === 4) {
      island(m, 3.3, 3.3, 0.6, tone(CONCRETE, 0.9), CONCRETE);
      at(m, 0, PAD_Y + 0.6, 0, 0, () => towerHere(m, l, 3.6, 2.6, rnd));
      cannon(m, s, 0, 1.2, PAD_Y + 2.8, 0);
      return;
    }
    island(m, 3.3, 3.3, 1.0, s.stone, tone(s.ground, 1.05));
    keepJapan(m, s, 0, -0.4, 1.0);
    if (s.era === 3) for (const x of [-2.2, 2.2]) cannon(m, s, x, 2.0, PAD_Y + 1.0, 0);
    return;
  }
  // England.
  if (s.era === 1) {
    island(m, 3.3, 3.3, 0.4, COMMON.soil, mix(s.ground, COMMON.straw2, 0.2));
    polyRing(m, l, 0, 0, 2.95, 9, 0.5, 2.2, 1.8, rnd);
    gateLookout(m, s, 2.65, PAD_Y + 4.3);
    at(m, 0, PAD_Y + 0.4, -0.3, 0, () => roundhouse(m, s, 0, 0, 1.6, 1.6, 2.2));
    flag(m, s, 1.6, -1.6, PAD_Y + 0.4, 5.6, 1.4, 0.9, -1);
    return;
  }
  if (s.era === 2) {
    // A moated castle: curtain walls, corner towers and a gatehouse over the bridge.
    ringRect(m, l, 2.6, 2.6, 1.2, 4.0, { tower: { S: 2.2, H: 6.0 }, gate: { W: 2.8, D: 2.0, H: 4.0 } }, rnd);
    flag(m, s, 0, -0.4, PAD_Y, 9.0, 1.6, 1.0, 1);
    return;
  }
  if (s.era === 3) {
    island(m, 3.3, 3.3, 0.6, s.stone, tone(s.ground, 1.05));
    at(m, 0, PAD_Y + 0.6, 0, 0, () => {
      wallRun(m, l, -2.6, 1.6, 2.6, 1.6, 2.0, 2.6, 0, -3, rnd);
      at(m, 0, 1.7, -1.2, Math.PI, () => towerHere(m, l, 3.0, 3.2, rnd));
    });
    for (const x of [-1.8, 1.8]) cannon(m, s, x, 0.2, PAD_Y + 0.6, 0);
    flag(m, s, 2.4, -1.8, PAD_Y + 0.6, 6.0, 1.4, 0.9, -1);
    return;
  }
  island(m, 3.3, 3.3, 0.6, tone(CONCRETE, 0.9), CONCRETE);
  at(m, 0, PAD_Y + 0.6, 0, 0, () => towerHere(m, l, 3.6, 2.6, rnd));
  cannon(m, s, 0, 1.2, PAD_Y + 2.8, 0);
  m.set(s.wood).box(2.4, PAD_Y + 0.05, 2.2, 3.8, PAD_Y + 0.3, hd - 0.2);
}
