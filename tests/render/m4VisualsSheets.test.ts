// Dev tool, opt in: draws the milestone 4 soldier visuals (a tiny software rasteriser, flat shaded
// with vertex colours) as PNG files, to look at without a browser: each nation from the front and
// the back (riders on their horses), close ups, and an RTS view of all of them small, in two player
// colours. Runs only when M4_SHEETS names a folder:
//   M4_SHEETS=./.shots/m4 npx vitest run tests/render/m4VisualsSheets.test.ts

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { describe, it } from 'vitest';
import { getUnitType, UNIT_TYPES, type VisualId } from '../../src/data/units';
import { Animator, HIP_HEIGHT } from '../../src/render/units/anim/Animator';
import { carryFor } from '../../src/render/units/anim/carry';
import { combatSetFor } from '../../src/render/units/anim/combatSet';
import { SoldierAnim } from '../../src/render/units/anim/SoldierAnim';
import { buildVisual, type BuiltVisual } from '../../src/render/units/build';
import { buildHorse, HORSE_REST } from '../../src/render/units/mount/horseModel';
import { HORSE_BONES, RIDER_HIP, SEAT_Y } from '../../src/render/units/mount/horseRig';
import { BONES_SIZE, liftBones, solvePose } from '../../src/render/units/rig';
import { VISUALS } from '../../src/render/units/visuals';
import { MILESTONE4_VISUALS, type M4Id } from '../../src/render/units/visuals/m4';
import { ToolGroup } from '../../src/render/units/visuals/types';
import { Canvas } from './poseSheet';

const OUT = process.env.M4_SHEETS ?? '';

interface Paint {
  player: readonly [number, number, number];
  tone: number;
  rigid?: boolean;
  coat?: readonly [number, number, number];
  points?: readonly [number, number, number];
}

/** Flat-shaded z-buffered triangles into a Canvas. */
class Raster {
  readonly cv: Canvas;
  private readonly z: Float32Array;
  /** Pixel rectangle drawing is limited to (x0, y0, x1, y1), or null for the whole canvas. */
  clip: [number, number, number, number] | null = null;

  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.cv = new Canvas(w, h);
    this.z = new Float32Array(w * h).fill(-Infinity);
  }

  /** Draw a posed geometry at screen (cx, cy), `scale` px per meter, seen from `yaw` and `elev` degrees. */
  draw(geo: THREE.BufferGeometry, bones: ArrayLike<number>, paint: Paint, cx: number, cy: number, scale: number, yaw: number, elev: number): void {
    const pos = geo.getAttribute('position');
    const col = geo.getAttribute('color');
    const rw = geo.getAttribute('rwPart');
    const ya = (yaw * Math.PI) / 180;
    const ea = (elev * Math.PI) / 180;
    const P = [new Float64Array(3), new Float64Array(3), new Float64Array(3)];
    const W = [new Float64Array(3), new Float64Array(3), new Float64Array(3)];
    for (let i = 0; i + 2 < pos.count; i += 3) {
      const id = Math.round(rw.getX(i));
      // Thrown items in hand (the pot, the sling stone) show; nothing else swaps on these soldiers.
      if (!paint.rigid && id >> 4 !== 0 && id >> 4 !== ToolGroup.Pot && id >> 4 !== ToolGroup.Stone) continue;
      const o = (id & (paint.rigid ? 31 : 15)) * 12;
      for (let k = 0; k < 3; k++) {
        const x = pos.getX(i + k);
        const y = pos.getY(i + k);
        const z = pos.getZ(i + k);
        const wx = bones[o]! * x + bones[o + 1]! * y + bones[o + 2]! * z + bones[o + 3]!;
        const wy = bones[o + 4]! * x + bones[o + 5]! * y + bones[o + 6]! * z + bones[o + 7]!;
        const wz = bones[o + 8]! * x + bones[o + 9]! * y + bones[o + 10]! * z + bones[o + 11]!;
        W[k]!.set([wx, wy, wz]);
        const vx = wx * Math.cos(ya) - wz * Math.sin(ya);
        const vz0 = wx * Math.sin(ya) + wz * Math.cos(ya);
        P[k]!.set([cx + vx * scale, cy - (wy * Math.cos(ea) - vz0 * Math.sin(ea)) * scale, wy * Math.sin(ea) + vz0 * Math.cos(ea)]);
      }
      const ax = W[1]![0]! - W[0]![0]!;
      const ay = W[1]![1]! - W[0]![1]!;
      const az = W[1]![2]! - W[0]![2]!;
      const bx = W[2]![0]! - W[0]![0]!;
      const by = W[2]![1]! - W[0]![1]!;
      const bz = W[2]![2]! - W[0]![2]!;
      const nx = ay * bz - az * by;
      const ny = az * bx - ax * bz;
      const nz = ax * by - ay * bx;
      const nl = Math.hypot(nx, ny, nz);
      if (nl < 1e-12) continue;
      // Light from the upper front left of the viewer.
      const lx = Math.cos(ya) * 0.35 + Math.sin(ya) * 0.48;
      const lz = -Math.sin(ya) * 0.35 + Math.cos(ya) * 0.48;
      const lam = 0.4 + 0.6 * Math.max(0, (nx * lx + ny * 0.8 + nz * lz) / nl / Math.hypot(0.35, 0.8, 0.48));
      const mode = Math.round(rw.getY(i));
      let r = col.getX(i);
      let g = col.getY(i);
      let b = col.getZ(i);
      let m: readonly number[] | null = null;
      if (mode === 1) m = paint.player;
      else if (mode === 2 && !paint.rigid) m = [1.08 - 0.28 * paint.tone, 1.04 - 0.3 * paint.tone, 1 - 0.3 * paint.tone];
      else if (mode === 2 && paint.rigid) m = paint.coat ?? [1, 1, 1];
      else if (mode === 3 && paint.rigid) m = paint.points ?? [1, 1, 1];
      if (m) {
        r *= m[0]!;
        g *= m[1]!;
        b *= m[2]!;
      }
      const s = (v: number): number => Math.max(0, Math.min(255, Math.round(255 * Math.pow(Math.max(0, v * lam), 1 / 2.2))));
      this.tri(P[0]!, P[1]!, P[2]!, s(r), s(g), s(b));
    }
  }

  private tri(a: Float64Array, b: Float64Array, c: Float64Array, r: number, g: number, bl: number): void {
    const area = (b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!);
    if (Math.abs(area) < 1e-9) return;
    const k = this.clip ?? [0, 0, this.w, this.h];
    const x0 = Math.max(k[0], Math.floor(Math.min(a[0]!, b[0]!, c[0]!)));
    const x1 = Math.min(k[2] - 1, Math.ceil(Math.max(a[0]!, b[0]!, c[0]!)));
    const y0 = Math.max(k[1], Math.floor(Math.min(a[1]!, b[1]!, c[1]!)));
    const y1 = Math.min(k[3] - 1, Math.ceil(Math.max(a[1]!, b[1]!, c[1]!)));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const w0 = ((b[0]! - px) * (c[1]! - py) - (b[1]! - py) * (c[0]! - px)) / area;
        const w1 = ((c[0]! - px) * (a[1]! - py) - (c[1]! - py) * (a[0]! - px)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = w0 * a[2]! + w1 * b[2]! + w2 * c[2]!;
        const i = y * this.w + x;
        if (z <= this.z[i]!) continue;
        this.z[i] = z;
        this.cv.px[i * 3] = r;
        this.cv.px[i * 3 + 1] = g;
        this.cv.px[i * 3 + 2] = bl;
      }
    }
  }
}

const lin = (hex: number): [number, number, number] => {
  const c = new THREE.Color().setHex(hex);
  return [c.r, c.g, c.b];
};

const BLUE = lin(0x2f6fdb);
const RED = lin(0xd63a2f);
const GREEN = lin(0x2fae4f);
const IDS = Object.keys(MILESTONE4_VISUALS) as M4Id[];
const typeOf = (id: VisualId) => UNIT_TYPES.find((t) => t.visual === id)!;

const horseRest = (() => {
  const rest = new Float32Array(HORSE_BONES * 12);
  HORSE_REST.forEach((j, b) => rest.set([1, 0, 0, j[0], 0, 1, 0, j[1], 0, 0, 1, j[2]], b * 12));
  return rest;
})();

/** A soldier's bones in his carry pose: standing, or seated on a horse at rest. */
function posed(id: VisualId, built: BuiltVisual): Float32Array {
  const def = VISUALS[id];
  const t = typeOf(id);
  if (t.mount !== 'horse') {
    const bones = new Float32Array(BONES_SIZE);
    solvePose(carryFor(def.weapon, def.shield).base, bones);
    return bones;
  }
  const set = combatSetFor(def.weapon, def.shield, true, built);
  const a = new SoldierAnim(3);
  a.set = set;
  const anim = new Animator();
  anim.beginFrame(1 / 60, 0);
  anim.evaluateRider(a, set.carry, { y: SEAT_Y + RIDER_HIP, pitch: 0, roll: 0, phase: 0, gallop: 0 });
  const bones = a.bones.slice();
  liftBones(bones, SEAT_Y + RIDER_HIP - HIP_HEIGHT);
  return bones;
}

function drawOne(r: Raster, id: VisualId, paint: Paint, cx: number, cy: number, scale: number, yaw: number, elev: number): void {
  const built = buildVisual(VISUALS[id]);
  const t = typeOf(id);
  if (t.mount === 'horse') {
    const h = buildHorse(t.nation, false);
    r.draw(h.geometry, horseRest, { ...paint, rigid: true, coat: lin(0x7a4a2a), points: lin(0x1d1612) }, cx, cy, scale, yaw, elev);
  }
  r.draw(built.geometry, posed(id, built), paint, cx, cy, scale, yaw, elev);
}

describe.skipIf(OUT === '')('milestone 4 visual sheets', () => {
  it('draws every nation front and back, close ups and an RTS view', () => {
    mkdirSync(OUT, { recursive: true });
    for (const prefix of ['jp', 'eg', 'en']) {
      const mine = IDS.filter((id) => id.startsWith(prefix));
      const cell = 200;
      const r = new Raster(cell * mine.length, 1000);
      mine.forEach((id, i) => {
        const paint: Paint = { player: BLUE, tone: 0.4 };
        const mounted = getUnitType(typeOf(id).id).mount === 'horse';
        const s = mounted ? 62 : 92;
        drawOne(r, id, paint, cell * i + cell / 2, 470, s, 28, 8);
        drawOne(r, id, paint, cell * i + cell / 2, 960, s, 200, 8);
      });
      r.cv.save(join(OUT, `m4-${prefix}.png`));
      // Close ups of the upper bodies, from the front left and the back right.
      for (const [name, yaw] of [['close', -35], ['closeback', 145]] as const) {
        const cols = 5;
        const cw = 330;
        const ch = 420;
        const c = new Raster(cw * cols, ch * Math.ceil(mine.length / cols));
        mine.forEach((id, i) => {
          const top = Math.floor(i / cols) * ch;
          const cy = top + (typeOf(id).mount === 'horse' ? 750 : 560);
          c.clip = [(i % cols) * cw, top, (i % cols + 1) * cw, top + ch];
          drawOne(c, id, { player: GREEN, tone: 0.6 }, (i % cols) * cw + cw / 2, cy, 270, yaw, 10);
        });
        c.cv.save(join(OUT, `m4-${prefix}-${name}.png`));
      }
    }
    // RTS view: all small, seen from high up, two player colours.
    const cols = 14;
    const r = new Raster(cols * 130, 3 * 230);
    IDS.forEach((id, i) => {
      const paint: Paint = { player: i % 2 ? RED : BLUE, tone: 0.5 };
      drawOne(r, id, paint, (i % cols) * 130 + 65, Math.floor(i / cols) * 230 + 190, 40, 30, 45);
    });
    r.cv.save(join(OUT, 'm4-rts.png'));
  });

  it('draws the ids in M4_FOCUS big from four sides', () => {
    const focus = (process.env.M4_FOCUS ?? '').split(',').filter((id): id is M4Id => id in MILESTONE4_VISUALS);
    if (focus.length === 0) return;
    mkdirSync(OUT, { recursive: true });
    const cw = 360;
    const ch = 460;
    const r = new Raster(cw * 4, ch * focus.length);
    focus.forEach((id, row) => {
      // Fit the tallest item (spear tips, banners, plumes) into the cell.
      const b = buildVisual(VISUALS[id]);
      const top = Math.min(3.2, b.centerY + b.radius - 0.3);
      const scale = (ch - 30) / top;
      const cy = (row + 1) * ch - 10;
      [20, 100, 200, 280].forEach((yaw, col) => {
        r.clip = [col * cw, row * ch, (col + 1) * cw, (row + 1) * ch];
        drawOne(r, id, { player: GREEN, tone: 0.5 }, col * cw + cw / 2, cy, scale, yaw, 12);
      });
    });
    r.cv.save(join(OUT, 'm4-focus.png'));
  });
});
