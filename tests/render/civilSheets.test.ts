// Dev tool, opt in: draws the civil visuals (a tiny software rasteriser, flat shaded with vertex
// colours), their combat and work clip sheets, and the carts, as PNG files to look at without a
// browser. Runs only when CIVIL_SHEETS names a folder:
//   CIVIL_SHEETS=./.shots/civil npx vitest run tests/render/civilSheets.test.ts

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { describe, it } from 'vitest';
import { getUnitType, type VisualId } from '../../src/data/units';
import { Animator, HIP_HEIGHT } from '../../src/render/units/anim/Animator';
import { carryFor } from '../../src/render/units/anim/carry';
import { SoldierAnim } from '../../src/render/units/anim/SoldierAnim';
import { combatSetFor, type CombatSet } from '../../src/render/units/anim/combatSet';
import { buildCart } from '../../src/render/units/cart/cartModel';
import { CartPoser, CartState } from '../../src/render/units/cart/cartPose';
import { buildVisual } from '../../src/render/units/build';
import { sampleAct, type ActClip } from '../../src/render/units/anim/act';
import { Bone, bonePoint, BONES_SIZE, HEEL, liftBones, POSE_SIZE, solvePose, TOE } from '../../src/render/units/rig';
import { VISUALS } from '../../src/render/units/visuals';
import { MILESTONE3_VISUALS } from '../../src/render/units/visuals/m3';
import type { BuildingTypeId } from '../../src/data/buildings';
import { SOLDIER_FLOATS } from '../../src/render/units/material';
import { buildHorse, HORSE_REST } from '../../src/render/units/mount/horseModel';
import { HORSE_BONES } from '../../src/render/units/mount/horseRig';
import type { RigidBatch } from '../../src/render/units/mount/rigidBatch';
import { UnitRenderer } from '../../src/render/units/UnitRenderer';
import type { Building } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';
import { Canvas, sheet, type Hands } from './poseSheet';
import { structureDefaults } from '../../src/sim/structures';

const OUT = process.env.CIVIL_SHEETS ?? '';

interface Paint {
  player: readonly [number, number, number];
  tone: number;
  group: number;
  coat?: readonly [number, number, number];
  points?: readonly [number, number, number];
}

/** Flat-shaded z-buffered triangles into a Canvas. */
class Raster {
  readonly cv: Canvas;
  private readonly z: Float32Array;

  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.cv = new Canvas(w, h);
    this.z = new Float32Array(w * h).fill(-Infinity);
  }

  /**
   * Draw a geometry with an rwPart attribute (bone + 16 x group, paint, shine) posed by 3x4 bone
   * matrices, at screen (cx, cy) with `scale` px per meter, seen from `yaw` degrees (0: from the
   * front) and `elev` degrees above. `rigid`: paint modes 2 and 3 are coat and points.
   */
  draw(
    geo: THREE.BufferGeometry,
    bones: ArrayLike<number>,
    paint: Paint,
    cx: number,
    cy: number,
    scale: number,
    yaw: number,
    elev: number,
    rigid = false,
    root: ArrayLike<number> | null = null,
    bo = 0,
    look: readonly number[] = [0, 0, 0],
  ): void {
    const pos = geo.getAttribute('position');
    const col = geo.getAttribute('color');
    const rw = geo.getAttribute('rwPart');
    const ya = (yaw * Math.PI) / 180;
    const ea = (elev * Math.PI) / 180;
    const P = [new Float64Array(3), new Float64Array(3), new Float64Array(3)];
    const W = [new Float64Array(3), new Float64Array(3), new Float64Array(3)];
    const lx = 0.35;
    const ly = 0.8;
    const lz = 0.48;
    for (let i = 0; i + 2 < pos.count; i += 3) {
      const id = Math.round(rw.getX(i));
      const group = id >> 4;
      if (group !== 0 && group !== paint.group) continue;
      const o = bo + (id & 15) * 12;
      for (let k = 0; k < 3; k++) {
        const x = pos.getX(i + k);
        const y = pos.getY(i + k);
        const z = pos.getZ(i + k);
        let wx = bones[o]! * x + bones[o + 1]! * y + bones[o + 2]! * z + bones[o + 3]!;
        let wy = bones[o + 4]! * x + bones[o + 5]! * y + bones[o + 6]! * z + bones[o + 7]!;
        let wz = bones[o + 8]! * x + bones[o + 9]! * y + bones[o + 10]! * z + bones[o + 11]!;
        if (root !== null) {
          const rx = root[0]! * wx + root[4]! * wy + root[8]! * wz + root[12]!;
          const ry = root[1]! * wx + root[5]! * wy + root[9]! * wz + root[13]!;
          const rz = root[2]! * wx + root[6]! * wy + root[10]! * wz + root[14]!;
          wx = rx - look[0]!;
          wy = ry - look[1]!;
          wz = rz - look[2]!;
        }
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
      const lam = 0.4 + 0.6 * Math.max(0, (nx * lx + ny * ly + nz * lz) / nl / Math.hypot(lx, ly, lz));
      const mode = Math.round(rw.getY(i));
      let r = col.getX(i);
      let g = col.getY(i);
      let b = col.getZ(i);
      let m: readonly number[] | null = null;
      if (mode === 1) m = paint.player;
      else if (mode === 2 && !rigid) m = [1.08 - 0.28 * paint.tone, 1.04 - 0.3 * paint.tone, 1 - 0.3 * paint.tone];
      else if (mode === 2 && rigid) m = paint.coat ?? [1, 1, 1];
      else if (mode === 3 && rigid) m = paint.points ?? [1, 1, 1];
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
    const x0 = Math.max(0, Math.floor(Math.min(a[0]!, b[0]!, c[0]!)));
    const x1 = Math.min(this.w - 1, Math.ceil(Math.max(a[0]!, b[0]!, c[0]!)));
    const y0 = Math.max(0, Math.floor(Math.min(a[1]!, b[1]!, c[1]!)));
    const y1 = Math.min(this.h - 1, Math.ceil(Math.max(a[1]!, b[1]!, c[1]!)));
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

/** Bones of a clip at time t, planted on its lowest sole point. */
function clipBones(c: ActClip, t: number): Float32Array {
  const pose = new Float32Array(POSE_SIZE);
  sampleAct(c, t, pose);
  const bones = new Float32Array(BONES_SIZE);
  solvePose(pose, bones);
  let low = Infinity;
  const o = { x: 0, y: 0, z: 0 };
  for (const b of [Bone.ShinL, Bone.ShinR]) {
    for (const pt of [HEEL, TOE]) {
      bonePoint(bones, b, pt, o);
      low = Math.min(low, o.y);
    }
  }
  liftBones(bones, -low);
  return bones;
}
const hands = (s: CombatSet): Hands => ({ axisR: s.axisR, reachR: s.reachR || 1, axisL: s.axisL, reachL: s.reachL || 0.5 });

describe.skipIf(OUT === '')('civil sheets', () => {
  it('draws the civil visuals', () => {
    mkdirSync(OUT, { recursive: true });
    const ids = Object.keys(MILESTONE3_VISUALS) as VisualId[];
    for (const prefix of ['jp', 'eg', 'en']) {
      const mine = ids.filter((id) => id.startsWith(prefix));
      const cell = 190;
      const r = new Raster(cell * mine.length, 620);
      mine.forEach((id, i) => {
        const def = VISUALS[id];
        const built = buildVisual(def);
        const bones = new Float32Array(BONES_SIZE);
        solvePose(carryFor(def.weapon, def.shield).base, bones);
        const paint: Paint = { player: BLUE, tone: 0.4, group: 1 + (i % 4) };
        r.draw(built.geometry, bones, paint, cell * i + cell / 2, 290, 118, 28, 8);
        r.draw(built.geometry, bones, paint, cell * i + cell / 2, 600, 118, 200, 8);
      });
      r.cv.save(join(OUT, `visuals-${prefix}.png`));
    }
    // RTS view: all 21 small, seen from high up, two player colours.
    const r = new Raster(7 * 90, 3 * 110);
    ids.forEach((id, i) => {
      const def = VISUALS[id];
      const built = buildVisual(def);
      const bones = new Float32Array(BONES_SIZE);
      solvePose(carryFor(def.weapon, def.shield).base, bones);
      const paint: Paint = { player: i % 2 ? lin(0xd63a2f) : BLUE, tone: 0.5, group: 1 + (i % 4) };
      r.draw(built.geometry, bones, paint, (i % 7) * 90 + 45, Math.floor(i / 7) * 110 + 85, 34, 30, 55);
    });
    r.cv.save(join(OUT, 'visuals-rts.png'));
  });

  it('draws the work clips with the real models', () => {
    mkdirSync(OUT, { recursive: true });
    const jobs: [VisualId, string, number][] = [
      ['jp_citizen', 'hoe', 1],
      ['en_citizen', 'chop', 2],
      ['eg_citizen', 'pick', 3],
      ['jp_citizen', 'hammer0', 4],
      ['en_citizen', 'hammer1', 4],
      ['en_scholar', 'read', 0],
    ];
    const frames = 7;
    const cell = 170;
    const r = new Raster(cell * frames, 260 * jobs.length);
    jobs.forEach(([id, job, group], row) => {
      const def = VISUALS[id];
      const built = buildVisual(def);
      const s = combatSetFor(def.weapon, def.shield, false, built);
      const w = s.work!;
      const clip = job === 'hoe' ? w.hoe : job === 'chop' ? w.chop : job === 'pick' ? w.pick : job === 'read' ? w.read : w.hammer[Number(job.slice(-1))]!;
      for (let f = 0; f < frames; f++) {
        const bones = clipBones(clip!, (clip!.dur * f) / frames);
        r.draw(built.geometry, bones, { player: BLUE, tone: 0.4, group }, cell * f + cell / 2, 260 * row + 245, 100, 70, 10);
      }
    });
    r.cv.save(join(OUT, 'work-models.png'));
    const def = VISUALS.jp_citizen;
    const s = combatSetFor(def.weapon, def.shield, false, buildVisual(def));
    const w = s.work!;
    sheet(join(OUT, 'work-sticks.png'), [w.hoe!, w.chop!, w.pick!, ...w.hammer], hands(s));
  });

  it('draws the carts walking and wrecked', () => {
    mkdirSync(OUT, { recursive: true });
    const nations = ['japan', 'egypt', 'england'] as const;
    const cell = 300;
    const r = new Raster(cell * 4, 230 * 6);
    let row = 0;
    for (const n of nations) {
      for (const kind of ['supply', 'caravan'] as const) {
        const m = buildCart(n, kind);
        const poser = new CartPoser();
        const st = new CartState(7 + row);
        let z = 0;
        const paint: Paint = { player: BLUE, tone: 0.5, group: 0, coat: lin(n === 'england' ? 0x8a4a2a : 0x6e5040), points: lin(0x2a2018) };
        const frames = [0, 13, 27];
        let f = 0;
        for (let i = 0; i <= 27; i++) {
          z += 1.3 / 60;
          poser.input.set([0, 0, z, 0, 1.3, z, 1 / 60]);
          poser.step(st, m, null);
          if (i === frames[f]) {
            r.draw(m.built.geometry, st.bones, paint, cell * f + 150, 230 * row + 200, 52, 90, 6, true);
            f++;
          }
        }
        r.draw(m.built.geometry, st.bones, paint, cell * 3 + 150, 230 * row + 120, 40, 35, 40, true);
        // The driver on his bench.
        const id = `${n === 'japan' ? 'jp' : n === 'egypt' ? 'eg' : 'en'}_${kind}` as VisualId;
        const def = VISUALS[id];
        const built = buildVisual(def);
        const set = combatSetFor(def.weapon, def.shield, true, built);
        const a = new SoldierAnim(40 + row);
        a.set = set;
        const anim = new Animator();
        anim.beginFrame(1 / 60, 0);
        anim.evaluateRider(a, set.carry, { y: st.seatY, pitch: st.pitch, roll: st.roll, phase: st.phase, gallop: 0 }, true);
        const bones = a.bones.slice();
        liftBones(bones, st.seatY - HIP_HEIGHT);
        const dp: Paint = { player: BLUE, tone: 0.4, group: 0 };
        r.draw(built.geometry, bones, dp, cell * 2 + 150, 230 * row + 200, 52, 90, 6);
        r.draw(built.geometry, bones, dp, cell * 3 + 150, 230 * row + 120, 40, 35, 40);
        row++;
      }
    }
    r.cv.save(join(OUT, 'carts.png'));
    // One cart close up with its driver.
    {
      const m = buildCart('england', 'caravan');
      const poser = new CartPoser();
      const st = new CartState(5);
      poser.input.set([0, 0, 0, 0, 0, 0, 1 / 60]);
      poser.step(st, m, null);
      const def = VISUALS.en_caravan;
      const built = buildVisual(def);
      const set = combatSetFor(def.weapon, def.shield, true, built);
      const a = new SoldierAnim(5);
      a.set = set;
      const anim = new Animator();
      anim.beginFrame(1 / 60, 0);
      anim.evaluateRider(a, set.carry, { y: st.seatY, pitch: 0, roll: 0, phase: 0, gallop: 0 }, true);
      const bones = a.bones.slice();
      liftBones(bones, st.seatY - HIP_HEIGHT);
      const c = new Raster(1000, 520);
      const paint: Paint = { player: BLUE, tone: 0.5, group: 0, coat: lin(0x8a4a2a), points: lin(0x3a2014) };
      c.draw(m.built.geometry, st.bones, paint, 260, 420, 110, 60, 20, true);
      c.draw(built.geometry, bones, { player: BLUE, tone: 0.4, group: 0 }, 260, 420, 110, 60, 20);
      c.draw(m.built.geometry, st.bones, paint, 760, 420, 110, -40, 30, true);
      c.draw(built.geometry, bones, { player: BLUE, tone: 0.4, group: 0 }, 760, 420, 110, -40, 30);
      c.cv.save(join(OUT, 'cart-close.png'));
    }
    const w = new Raster(cell * 3, 260);
    nations.forEach((n, i) => {
      const m = buildCart(n, 'supply');
      const poser = new CartPoser();
      const st = new CartState(3 + i);
      poser.input.set([0, 0, 0, 0, 0, 0, 1 / 60]);
      poser.step(st, m, null);
      st.wreck = true;
      st.age = 3;
      poser.poseWreck(st, m);
      w.draw(m.built.geometry, st.bones, { player: BLUE, tone: 0.5, group: 0, coat: lin(0x6e5040), points: lin(0x2a2018) }, cell * i + 150, 200, 45, 35, 35, true);
    });
    w.cv.save(join(OUT, 'wrecks.png'));
  });

  it('draws a town scene through the unit renderer (its instance data, as the GPU would)', () => {
    mkdirSync(OUT, { recursive: true });
    const world = new World(flatMap(300), { players: PLAYERS, seed: 4 });
    const renderer = new UnitRenderer(new THREE.Scene(), world);
    const add = (type: BuildingTypeId, x: number, z: number, state: 'site' | 'done' = 'done'): Building => {
      const b: Building = { id: world.newBuildingId(), type, owner: 0, city: -1, x, z, rot: 0, state, progress: 0, integrity: 500, maxIntegrity: 500, resource: null, workers: [], queue: [], repeat: null, rally: null, research: null, era: 1, ...structureDefaults(type) };
      world.addBuilding(b);
      return b;
    };
    const farm = add('farm', 140, 140);
    const camp = add('woodcutter', 152, 136);
    const mine = add('mine', 128, 132);
    const site = add('barracks', 130, 150, 'site');
    const uni = add('university', 152, 152);
    const job = (typeId: string, owner: number, x: number, z: number, f: number, j: Building | null, kind: 'gather' | 'build' = 'gather'): void => {
      const sq = world.spawnSquad(owner, typeId, { x, z }, f);
      if (j) sq.job = { kind, building: j.id };
    };
    job('jp_citizen', 0, 139, 141, 0.3, farm);
    job('eg_citizen', 1, 142, 139, 2.2, farm);
    job('en_citizen', 0, 147, 137, 0, camp);
    job('jp_citizen', 1, 147, 134, 0.5, camp);
    job('eg_citizen', 0, 131, 135, 3, mine);
    job('en_citizen', 1, 133, 147, 0, site, 'build');
    job('jp_citizen', 0, 128, 146, 1.2, site, 'build');
    job('en_scholar', 0, 148, 149, 0, uni);
    job('jp_priest', 0, 137, 150, 3.1, null);
    job('eg_priest', 1, 139, 151, 3.1, null);
    job('en_priest', 0, 141, 152, 3.1, null);
    job('jp_merchant', 1, 144, 153, 2.6, null);
    job('eg_scout', 0, 126, 141, 1.6, null);
    job('en_supply', 1, 150, 144, -0.6, null);
    job('jp_caravan', 0, 134, 128, 1.2, null);
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 3000);
    camera.position.set(140, 40, 100);
    camera.lookAt(140, 5, 140);
    camera.updateMatrixWorld();
    for (let f = 0; f < 150; f++) {
      if (f % 3 === 0) {
        world.tick++;
        world.time += SIM_DT;
      }
      renderer.sync((f % 3) / 3, 1 / 60, camera, 0);
    }
    const zoom = Number(process.env.CIVIL_ZOOM ?? 36);
    const r = new Raster(1400, 900);
    const inner = renderer as unknown as { batchList: { mesh: THREE.InstancedMesh; count: number; data: Float32Array; geometry: THREE.BufferGeometry }[]; carts: unknown; mount: unknown };
    const look = (process.env.CIVIL_LOOK ?? '140,5,141').split(',').map(Number);
    for (const b of inner.batchList) {
      const m = b.mesh.instanceMatrix.array;
      for (let i = 0; i < b.count; i++) {
        const o = i * SOLDIER_FLOATS + BONES_SIZE;
        const w = b.data[o + 3]!;
        const g = Math.floor(w * 0.5);
        const paint: Paint = { player: [b.data[o]!, b.data[o + 1]!, b.data[o + 2]!], tone: w - 2 * g, group: g };
        r.draw(b.geometry, b.data, paint, 700, 470, zoom, 0, 50, false, m.subarray(i * 16, i * 16 + 16), i * SOLDIER_FLOATS, look);
      }
    }
    for (const holder of [inner.carts, inner.mount] as unknown as { batches: RigidBatch[] }[]) {
      for (const b of holder.batches) {
        const m = b.mesh.instanceMatrix.array;
        const geo = b.mesh.geometry;
        for (let i = 0; i < b.count; i++) {
          const o = i * b.stride + b.layout.bones * 12;
          const d = b.data;
          const paint: Paint = { player: [d[o]!, d[o + 1]!, d[o + 2]!], tone: d[o + 3]!, group: 0, coat: [d[o + 4]!, d[o + 5]!, d[o + 6]!], points: [d[o + 8]!, d[o + 9]!, d[o + 10]!] };
          r.draw(geo, d, paint, 700, 470, zoom, 0, 50, true, m.subarray(i * 16, i * 16 + 16), i * b.stride, look);
        }
      }
    }
    r.cv.save(join(OUT, 'town.png'));
  });

  it('draws the war tack and the light tack of scouts', () => {
    mkdirSync(OUT, { recursive: true });
    const rest = new Float32Array(HORSE_BONES * 12);
    HORSE_REST.forEach((j, b) => rest.set([1, 0, 0, j[0], 0, 1, 0, j[1], 0, 0, 1, j[2]], b * 12));
    const r = new Raster(3 * 300, 2 * 250);
    (['japan', 'egypt', 'england'] as const).forEach((n, i) => {
      [false, true].forEach((light, row) => {
        const h = buildHorse(n, light);
        const paint: Paint = { player: BLUE, tone: 0.5, group: 0, coat: lin(0x7a4a2a), points: lin(0x1d1612) };
        r.draw(h.geometry, rest, paint, 300 * i + 150, 250 * row + 225, 85, 60, 15, true);
      });
    });
    r.cv.save(join(OUT, 'scout-horses.png'));
  });

  it('draws the tool and staff combat clips', () => {
    mkdirSync(OUT, { recursive: true });
    for (const id of ['jp_citizen', 'en_priest', 'en_scholar'] as const) {
      const type = getUnitType(id);
      const def = VISUALS[type.visual];
      const s = combatSetFor(def.weapon, def.shield, false, buildVisual(def));
      sheet(join(OUT, `${id}-fight.png`), [s.ready, ...s.swings, s.block, s.brace, s.charge, s.flee], hands(s));
    }
  });
});
