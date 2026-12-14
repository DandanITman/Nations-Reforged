// Dev tool, opt in: draws the milestone 5 models (a tiny software rasteriser, flat shaded with vertex
// colours) as PNG files, to look at without a browser: the generals on their horses and the engineers
// with each of their tools, front and back, close ups, an RTS view, and every field defense kind built,
// damaged, rising and razed. Runs only when M5_SHEETS names a folder:
//   M5_SHEETS=./.shots/m5 npx vitest run tests/render/m5Sheets.test.ts

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { describe, it } from 'vitest';
import { FIELDWORKS, type FieldworkKind } from '../../src/data/fieldworks';
import { UNIT_TYPES, type VisualId } from '../../src/data/units';
import { FieldworkRenderer } from '../../src/render/fieldworks/FieldworkRenderer';
import { Animator, HIP_HEIGHT } from '../../src/render/units/anim/Animator';
import { carryFor } from '../../src/render/units/anim/carry';
import { combatSetFor } from '../../src/render/units/anim/combatSet';
import { SoldierAnim } from '../../src/render/units/anim/SoldierAnim';
import { buildVisual, type BuiltVisual } from '../../src/render/units/build';
import { buildHorse, HORSE_REST } from '../../src/render/units/mount/horseModel';
import { HORSE_BONES, RIDER_HIP, SEAT_Y } from '../../src/render/units/mount/horseRig';
import { BONES_SIZE, liftBones, solvePose } from '../../src/render/units/rig';
import { VISUALS } from '../../src/render/units/visuals';
import { MILESTONE5_VISUALS, type M5Id } from '../../src/render/units/visuals/m5';
import { ToolGroup } from '../../src/render/units/visuals/types';
import type { Fieldwork } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap } from '../sim/helpers';
import { Canvas } from './poseSheet';

const OUT = process.env.M5_SHEETS ?? '';

type RGB3 = readonly [number, number, number];

interface Paint {
  player: RGB3;
  tone: number;
  rigid?: boolean;
  coat?: RGB3;
  points?: RGB3;
  /** Item group shown (citizen-like tools). */
  group?: number;
}

/** Flat-shaded z-buffered triangles into a Canvas. */
class Raster {
  readonly cv: Canvas;
  private readonly z: Float32Array;
  clip: [number, number, number, number] | null = null;

  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.cv = new Canvas(w, h);
    this.z = new Float32Array(w * h).fill(-Infinity);
  }

  /** Draw a posed unit geometry at screen (cx, cy), `scale` px per meter, seen from `yaw` and `elev` degrees. */
  draw(geo: THREE.BufferGeometry, bones: ArrayLike<number>, paint: Paint, cx: number, cy: number, scale: number, yaw: number, elev: number): void {
    const pos = geo.getAttribute('position');
    const col = geo.getAttribute('color');
    const rw = geo.getAttribute('rwPart');
    const tri: number[] = [];
    for (let i = 0; i + 2 < pos.count; i += 3) {
      const id = Math.round(rw.getX(i));
      if (!paint.rigid && id >> 4 !== 0 && id >> 4 !== (paint.group ?? -1)) continue;
      const o = (id & (paint.rigid ? 31 : 15)) * 12;
      tri.length = 0;
      for (let k = 0; k < 3; k++) {
        const x = pos.getX(i + k);
        const y = pos.getY(i + k);
        const z = pos.getZ(i + k);
        tri.push(bones[o]! * x + bones[o + 1]! * y + bones[o + 2]! * z + bones[o + 3]!, bones[o + 4]! * x + bones[o + 5]! * y + bones[o + 6]! * z + bones[o + 7]!, bones[o + 8]! * x + bones[o + 9]! * y + bones[o + 10]! * z + bones[o + 11]!);
      }
      const mode = Math.round(rw.getY(i));
      let m: readonly number[] | null = null;
      if (mode === 1) m = paint.player;
      else if (mode === 2 && !paint.rigid) m = [1.08 - 0.28 * paint.tone, 1.04 - 0.3 * paint.tone, 1 - 0.3 * paint.tone];
      else if (mode === 2 && paint.rigid) m = paint.coat ?? [1, 1, 1];
      else if (mode === 3 && paint.rigid) m = paint.points ?? [1, 1, 1];
      const c = [col.getX(i) * (m ? m[0]! : 1), col.getY(i) * (m ? m[1]! : 1), col.getZ(i) * (m ? m[2]! : 1)];
      this.world(tri, c, cx, cy, scale, yaw, elev);
    }
  }

  /** One world-space triangle (9 numbers) with a linear colour. */
  world(w: readonly number[], c: readonly number[], cx: number, cy: number, scale: number, yaw: number, elev: number): void {
    const ya = (yaw * Math.PI) / 180;
    const ea = (elev * Math.PI) / 180;
    const P: number[][] = [];
    for (let k = 0; k < 3; k++) {
      const wx = w[k * 3]!;
      const wy = w[k * 3 + 1]!;
      const wz = w[k * 3 + 2]!;
      const vx = wx * Math.cos(ya) - wz * Math.sin(ya);
      const vz0 = wx * Math.sin(ya) + wz * Math.cos(ya);
      P.push([cx + vx * scale, cy - (wy * Math.cos(ea) - vz0 * Math.sin(ea)) * scale, wy * Math.sin(ea) + vz0 * Math.cos(ea)]);
    }
    const ax = w[3]! - w[0]!;
    const ay = w[4]! - w[1]!;
    const az = w[5]! - w[2]!;
    const bx = w[6]! - w[0]!;
    const by = w[7]! - w[1]!;
    const bz = w[8]! - w[2]!;
    const nx = ay * bz - az * by;
    const ny = az * bx - ax * bz;
    const nz = ax * by - ay * bx;
    const nl = Math.hypot(nx, ny, nz);
    if (nl < 1e-12) return;
    const lx = Math.cos(ya) * 0.35 + Math.sin(ya) * 0.48;
    const lz = -Math.sin(ya) * 0.35 + Math.cos(ya) * 0.48;
    const lam = 0.4 + 0.6 * Math.max(0, (nx * lx + ny * 0.8 + nz * lz) / nl / Math.hypot(0.35, 0.8, 0.48));
    const s = (v: number): number => Math.max(0, Math.min(255, Math.round(255 * Math.pow(Math.max(0, v * lam), 1 / 2.2))));
    this.tri(P[0]!, P[1]!, P[2]!, s(c[0]!), s(c[1]!), s(c[2]!));
  }

  private tri(a: number[], b: number[], c: number[], r: number, g: number, bl: number): void {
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

  /** Every visible instance of the scene's instanced meshes (building-style geometry: position, color, bInfo, iData). */
  scene(scene: THREE.Scene, cx: number, cy: number, scale: number, yaw: number, elev: number, origin: RGB3): void {
    const m = new THREE.Matrix4();
    const v = new THREE.Vector3();
    scene.traverse((o) => {
      if (!(o instanceof THREE.InstancedMesh) || !o.visible) return;
      const geo = o.geometry;
      const pos = geo.getAttribute('position');
      const col = geo.getAttribute('color');
      const info = geo.getAttribute('bInfo');
      const data = geo.getAttribute('iData');
      for (let n = 0; n < o.count; n++) {
        o.getMatrixAt(n, m);
        const w: number[] = [];
        for (let i = 0; i + 2 < pos.count; i += 3) {
          w.length = 0;
          for (let k = 0; k < 3; k++) {
            v.fromBufferAttribute(pos, i + k).applyMatrix4(m);
            w.push(v.x - origin[0], v.y - origin[1], v.z - origin[2]);
          }
          const p = info.getX(i);
          const c = [col.getX(i) * (p > 0.5 ? data.getX(n) : 1), col.getY(i) * (p > 0.5 ? data.getY(n) : 1), col.getZ(i) * (p > 0.5 ? data.getZ(n) : 1)];
          this.world(w, c, cx, cy, scale, yaw, elev);
        }
      }
    });
  }
}

const lin = (hex: number): [number, number, number] => {
  const c = new THREE.Color().setHex(hex);
  return [c.r, c.g, c.b];
};

const BLUE = lin(0x2f6fdb);
const RED = lin(0xd63a2f);
const GREEN = lin(0x2fae4f);
const IDS = Object.keys(MILESTONE5_VISUALS) as M5Id[];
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

const TOOLS = [ToolGroup.Hoe, ToolGroup.Axe, ToolGroup.Pick, ToolGroup.Hammer];
const KINDS = Object.keys(FIELDWORKS) as FieldworkKind[];

describe.skipIf(OUT === '')('milestone 5 model sheets', () => {
  it('draws generals and engineers front and back, close ups and an RTS view', () => {
    mkdirSync(OUT, { recursive: true });
    const cell = 220;
    const r = new Raster(cell * IDS.length, 1000);
    IDS.forEach((id, i) => {
      const paint: Paint = { player: BLUE, tone: 0.4, group: ToolGroup.Hoe };
      const mounted = typeOf(id).mount === 'horse';
      const s = mounted ? 56 : 92;
      drawOne(r, id, paint, cell * i + cell / 2, 470, s, 28, 8);
      drawOne(r, id, paint, cell * i + cell / 2, 960, s, 200, 8);
    });
    r.cv.save(join(OUT, 'm5-units.png'));
    for (const [name, yaw] of [['close', -35], ['closeback', 145]] as const) {
      const cw = 330;
      const ch = 460;
      const c = new Raster(cw * 3, ch * 2);
      IDS.forEach((id, i) => {
        const top = Math.floor(i / 3) * ch;
        const mounted = typeOf(id).mount === 'horse';
        c.clip = [(i % 3) * cw, top, (i % 3 + 1) * cw, top + ch];
        drawOne(c, id, { player: GREEN, tone: 0.6, group: ToolGroup.Pick }, (i % 3) * cw + cw / 2, top + (mounted ? 760 : 590), mounted ? 220 : 270, yaw, 10);
      });
      c.cv.save(join(OUT, `m5-${name}.png`));
    }
    // Engineers with each tool.
    const eng = IDS.filter((id) => id.endsWith('engineer'));
    const t = new Raster(200 * TOOLS.length, 330 * eng.length);
    eng.forEach((id, row) => TOOLS.forEach((g, col) => drawOne(t, id, { player: RED, tone: 0.5, group: g }, col * 200 + 100, row * 330 + 310, 120, 60, 8)));
    t.cv.save(join(OUT, 'm5-tools.png'));
    const rts = new Raster(6 * 130, 230);
    IDS.forEach((id, i) => drawOne(rts, id, { player: i % 2 ? RED : BLUE, tone: 0.5, group: ToolGroup.Hoe }, i * 130 + 65, 200, 36, 30, 45));
    rts.cv.save(join(OUT, 'm5-rts.png'));
  });

  it('draws every field defense: built, damaged, rising and razed', () => {
    mkdirSync(OUT, { recursive: true });
    const states = ['done', 'damaged', 'site', 'razed'] as const;
    const cw = 300;
    const ch = 170;
    // Every kind, then the nation styled kinds in the other two nations.
    const NATIONS = ['japan', 'egypt', 'england'] as const;
    const rows: [FieldworkKind, (typeof NATIONS)[number]][] = KINDS.map((k, i) => [k, NATIONS[i % 3]!]);
    for (const k of ['shieldWall', 'pavise'] as const) for (const n of NATIONS) if (!rows.some(([a, b]) => a === k && b === n)) rows.push([k, n]);
    for (const [name, yaw, elev] of [['front', 20, 25], ['back', 200, 25], ['top', 30, 60]] as const) {
      const r = new Raster(cw * states.length, ch * rows.length);
      rows.forEach(([kind, nation], row) => {
        states.forEach((st, col) => {
          const world = new World(flatMap(200), {
            players: [
              { id: 0, name: 'A', nation, color: 0x2f6fdb, isHuman: true },
              { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: false },
            ],
            seed: 3,
          });
          const def = FIELDWORKS[kind];
          for (let k = 0; k < row * 3 + col; k++) world.newFieldworkId();
          const f: Fieldwork = { id: world.newFieldworkId(), kind, owner: 0, x: 100, z: 100, rot: 0, w: def.w, d: def.d, state: 'done', progress: def.buildTime, integrity: def.integrity, maxIntegrity: def.integrity };
          if (st === 'damaged') f.integrity = def.integrity * 0.2;
          if (st === 'site') {
            f.state = 'site';
            f.progress = def.buildTime * 0.55;
          }
          world.addFieldwork(f);
          const scene = new THREE.Scene();
          const fr = new FieldworkRenderer(scene, world);
          const cam = new THREE.PerspectiveCamera(60, 1, 0.5, 4000);
          cam.position.set(100, 300, 101);
          cam.lookAt(100, 0, 100);
          cam.updateMatrixWorld();
          fr.sync(0, 1 / 60, cam, 0);
          if (st === 'razed') {
            f.state = 'razed';
            f.integrity = 0;
            for (let k = 0; k < 3; k++) fr.sync(0, 1 / 60, cam, 0);
          }
          r.clip = [col * cw, row * ch, (col + 1) * cw, (row + 1) * ch];
          // The ground hides what is planted or sunk below it.
          const g = lin(0x6a9844);
          for (const t of [[-4, 0, -3, 4, 0, -3, 4, 0, 3], [-4, 0, -3, 4, 0, 3, -4, 0, 3]]) r.world(t, g, col * cw + cw / 2, row * ch + ch * 0.7, 42, yaw, elev);
          r.scene(scene, col * cw + cw / 2, row * ch + ch * 0.7, 42, yaw, elev, [100, 5, 100]);
          fr.dispose();
        });
      });
      r.cv.save(join(OUT, `m5-fieldworks-${name}.png`));
    }
  });
});
