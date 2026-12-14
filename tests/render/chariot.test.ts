// Chariots (docs/TECH.md section 23.4, GDD 5.6 and 5.7): the car, its two horses and its driver, the
// fighter standing on the car, wrecks; and the unit renderer drawing chariot squads.
// Opt-in pictures (a tiny software rasteriser): CHARIOT_SHEETS=./.shots/chariots npx vitest run tests/render/chariot.test.ts

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { NationId } from '../../src/data/nations';
import { HIP_HEIGHT } from '../../src/render/units/anim/Animator';
import type { SoldierAnim } from '../../src/render/units/anim/SoldierAnim';
import { buildChariot } from '../../src/render/units/chariot/chariotModel';
import { ChariotPoser, ChariotState } from '../../src/render/units/chariot/chariotPose';
import { ChariotRenderer } from '../../src/render/units/chariot/ChariotRenderer';
import { CHB } from '../../src/render/units/chariot/chariotRig';
import { SOLDIER_FLOATS } from '../../src/render/units/material';
import type { RigidBatch } from '../../src/render/units/mount/rigidBatch';
import { Bone, BONES_SIZE, HEEL, MAT_SIZE, TOE } from '../../src/render/units/rig';
import { UnitRenderer } from '../../src/render/units/UnitRenderer';
import { surfaceAt } from '../../src/sim/map/heightfield';
import { SIM_DT, World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';
import { Canvas } from './poseSheet';

const OUT = process.env.CHARIOT_SHEETS ?? '';
const NATIONS: readonly NationId[] = ['egypt', 'england', 'japan'];
const finite = (a: ArrayLike<number>): boolean => {
  for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i]!)) return false;
  return true;
};

/** Drive one chariot straight along +z at `speed` for `frames` frames; returns the distance. */
function drive(poser: ChariotPoser, st: ChariotState, nation: NationId, speed: number, frames: number, z0 = 0, facing = 0): number {
  const m = buildChariot(nation);
  let z = z0;
  for (let i = 0; i < frames; i++) {
    z += speed / 60;
    poser.input.set([Math.sin(facing) * z, 0, Math.cos(facing) * z, facing, speed, 1 / 60]);
    poser.step(st, m, null);
  }
  return z - z0;
}

describe('chariot posing', () => {
  it('poses every nation without NaN, rolls its wheels with distance and walks its horses', () => {
    for (const n of NATIONS) {
      const m = buildChariot(n);
      expect(m.built.triangles).toBeGreaterThan(300);
      const poser = new ChariotPoser();
      const st = new ChariotState(3);
      drive(poser, st, n, 0, 1);
      const w0 = st.wheelL;
      const p0 = st.horses[0].phase;
      const dist = drive(poser, st, n, 2, 120, 0);
      expect(finite(st.bones)).toBe(true);
      for (const h of st.horses) expect(finite(h.bones)).toBe(true);
      // Both wheels turn by the distance over their radius.
      expect(st.wheelL - w0).toBeCloseTo(dist / m.dims.wheelR, 3);
      expect(st.wheelR - w0).toBeCloseTo(dist / m.dims.wheelR, 3);
      // The horses walked: their gait moved on, and each walked the chariot's distance.
      expect(st.horses[0].phase).not.toBeCloseTo(p0, 3);
      expect(st.hStride[0]).toBeCloseTo(dist, 2);
    }
  });

  it('gallops at charge speed and walks slowly', () => {
    const poser = new ChariotPoser();
    const fast = new ChariotState(5);
    drive(poser, fast, 'egypt', 9.5, 240);
    for (const h of fast.horses) expect(h.gallop).toBeGreaterThan(0.6);
    const slow = new ChariotState(6);
    drive(poser, slow, 'egypt', 1.8, 240);
    for (const h of slow.horses) expect(h.gallop).toBeLessThan(0.05);
    // The driver leans into the gallop.
    expect(fast.lean).toBeGreaterThan(slow.lean + 0.1);
  });

  it('turns on the spot by pivoting the team: wheels turn against each other, horses step round', () => {
    const poser = new ChariotPoser();
    const st = new ChariotState(7);
    const m = buildChariot('england');
    poser.input.set([10, 0, 10, 0, 0, 1 / 60]);
    poser.step(st, m, null);
    const wl = st.wheelL;
    const wr = st.wheelR;
    let f = 0;
    for (let i = 0; i < 60; i++) {
      f += 1.5 / 60;
      poser.input.set([10, 0, 10, f, 0, 1 / 60]);
      poser.step(st, m, null);
    }
    // The axle stayed put; the wheels turned opposite ways; the horses walked round the arc.
    expect(Math.sign(st.wheelL - wl)).toBe(-Math.sign(st.wheelR - wr));
    expect(Math.abs(st.wheelL - wl)).toBeCloseTo((1.5 * m.dims.track) / m.dims.wheelR, 3);
    const arc = 1.5 * Math.hypot(m.dims.horseZ, m.dims.horseX);
    expect(st.hStride[0]).toBeGreaterThan(arc * 0.8);
    expect(st.horses[0].move).toBeGreaterThan(0.5);
    // The horses stand ahead of the axle along the new heading.
    const lx = m.dims.horseX;
    const lz = m.dims.horseZ;
    expect(st.hRoot[0]!).toBeCloseTo(10 + Math.cos(f) * lx + Math.sin(f) * lz, 4);
    expect(st.hRoot[2]!).toBeCloseTo(10 + Math.cos(f) * lz - Math.sin(f) * lx, 4);
  });

  it('hands back the stand point on the floor, tilted with the ground', () => {
    const poser = new ChariotPoser();
    const st = new ChariotState(8);
    const m = buildChariot('egypt');
    poser.input.set([50, 2, 50, 0, 0, 1 / 60]);
    poser.step(st, m, null);
    const s = st.stand;
    expect(s.x).toBeCloseTo(50 + m.dims.stand[0], 3);
    expect(s.z).toBeCloseTo(50 + m.dims.stand[1], 3);
    expect(s.y).toBeCloseTo(2 + m.dims.floorY, 2);
    expect(s.ny).toBeCloseTo(1, 4);
    // On a slope (nose up) the floor tilts back with the car.
    const tilted = new ChariotState(9);
    tilted.gz = 0.2;
    tilted.seen = true;
    tilted.x = 50;
    tilted.z = 50;
    poser.input.set([50, 2, 50, 0, 0, 0]);
    poser.step(tilted, m, null);
    expect(tilted.stand.nz).toBeLessThan(-0.1);
  });

  it('wrecks: the car tips, the driver is thrown, the horses fall and lie still', () => {
    const poser = new ChariotPoser();
    const st = new ChariotState(10);
    const m = buildChariot('england');
    drive(poser, st, 'england', 4, 60);
    poser.wreck(st, 1, 0, 0.6);
    for (let i = 0; i < 180; i++) {
      st.age += 1 / 60;
      poser.poseWreck(st, m);
    }
    expect(st.settled).toBe(true);
    expect(finite(st.bones)).toBe(true);
    for (const h of st.horses) {
      expect(h.dead).toBe(true);
      expect(h.settled).toBe(true);
    }
    // The driver lies near the ground.
    expect(st.bones[CHB.Driver * MAT_SIZE + 7]!).toBeLessThan(0.4);
  });
});

describe('chariot renderer', () => {
  it('draws chariots, keeps wrecks for 60 s then sinks them; strategic zoom hides them', () => {
    const scene = new THREE.Scene();
    const r = new ChariotRenderer(scene, flatMap(200));
    const color = new THREE.Color(0x3366ff);
    for (let f = 0; f < 10; f++) {
      r.begin(1 / 30, 0);
      r.add(1, 50, 0, 50, 0, 3, color, 'egypt');
      r.add(2, 60, 0, 50, 1, 0, color, 'england');
      r.commit(null);
    }
    expect(r.stats.chariots).toBe(2);
    // Cars and teams of two nations.
    expect(r.stats.drawCalls).toBe(4);
    r.wreckAt(3, 70, 0, 70, 0, color, 'egypt', 1, 0, 0.5);
    r.wreckAt(3, 70, 0, 70, 0, color, 'egypt', 1, 0, 0.5);
    r.begin(1 / 30, 0);
    r.commit(null);
    expect(r.stats.wrecks).toBe(1);
    for (let f = 0; f < 59 * 30; f++) {
      r.begin(1 / 30, 0);
      r.commit(null);
    }
    expect(r.stats.wrecks).toBe(1);
    for (let f = 0; f < 5 * 30; f++) {
      r.begin(1 / 30, 0);
      r.commit(null);
    }
    expect(r.stats.wrecks).toBe(0);
    r.begin(1 / 30, 1);
    r.add(1, 50, 0, 50, 0, 3, color, 'egypt');
    r.commit(null);
    expect(r.stats.drawCalls).toBe(0);
    r.dispose();
  });
});

type Internals = {
  states: (SoldierAnim | undefined)[];
  chariots: { states: (ChariotState | undefined)[]; teams: (RigidBatch | null)[]; cars: (RigidBatch | null)[] };
  mount: { batches: RigidBatch[] };
  corpses: { count: number };
  ragdolls: { active: unknown[] };
  batchList: { mesh: THREE.InstancedMesh; count: number; data: Float32Array; geometry: THREE.BufferGeometry }[];
};

function scene(): { world: World; renderer: UnitRenderer; step: (frames: number) => void; camera: THREE.PerspectiveCamera } {
  const world = new World(flatMap(300), { players: PLAYERS, seed: 4 });
  const renderer = new UnitRenderer(new THREE.Scene(), world);
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 3000);
  camera.position.set(140, 30, 110);
  camera.lookAt(140, 2, 140);
  camera.updateMatrixWorld();
  let acc = 0;
  const step = (frames: number): void => {
    for (let f = 0; f < frames; f++) {
      acc += 1 / 60;
      while (acc >= SIM_DT) {
        acc -= SIM_DT;
        world.tick++;
        world.time += SIM_DT;
        for (const sq of world.squads) {
          for (const so of sq.soldiers) {
            so.prevPos.x = so.pos.x;
            so.prevPos.z = so.pos.z;
            so.prevFacing = so.facing;
          }
        }
      }
      renderer.sync(acc / SIM_DT, 1 / 60, camera, 0);
    }
  };
  return { world, renderer, step, camera };
}

describe('unit renderer with chariots', () => {
  it('stands each fighter on his car at the stand point, feet on the floor', () => {
    const { world, renderer, step } = scene();
    const eg = world.spawnSquad(0, 'eg_war_chariot', { x: 140, z: 140 }, 0);
    const en = world.spawnSquad(1, 'en_briton_chariot', { x: 150, z: 146 }, Math.PI);
    step(20);
    const inner = renderer as unknown as Internals;
    expect(renderer.chariotStats.chariots).toBe(eg.soldiers.length + en.soldiers.length);
    for (const sq of [eg, en]) {
      for (const so of sq.soldiers) {
        const a = inner.states[so.id]!;
        const c = inner.chariots.states[so.id]!;
        expect(a.chariot).toBe(true);
        expect(a.rx).toBeCloseTo(c.stand.x, 5);
        expect(a.ry).toBeCloseTo(c.stand.y, 5);
        expect(a.rz).toBeCloseTo(c.stand.z, 5);
        // His lowest sole point rests on the floor (the root height).
        let low = Infinity;
        for (const b of [Bone.ShinL, Bone.ShinR]) {
          for (const p of [HEEL, TOE]) {
            const o = b * MAT_SIZE;
            low = Math.min(low, a.bones[o + 4]! * p[0] + a.bones[o + 5]! * p[1] + a.bones[o + 6]! * p[2] + a.bones[o + 7]!);
          }
        }
        expect(Math.abs(low)).toBeLessThan(0.02);
        // Braced with the feet apart: the left heel out on the body's left (+x), the right on its right.
        const heelX = (b: number): number => {
          const o = b * MAT_SIZE;
          return a.bones[o + 1]! * HEEL[1] + a.bones[o + 2]! * HEEL[2] + a.bones[o + 3]!;
        };
        expect(heelX(Bone.ShinL)).toBeGreaterThan(0.12);
        expect(heelX(Bone.ShinR)).toBeLessThan(-0.12);
        // Standing, not seated: the hip high over the floor.
        expect(a.bones[Bone.Pelvis * MAT_SIZE + 7]!).toBeGreaterThan(HIP_HEIGHT * 0.8);
        expect(finite(a.bones)).toBe(true);
      }
    }
  });

  it('moves the chariot: wheels roll, horses gallop, the fighter rides along', () => {
    const { world, renderer, step, camera } = scene();
    const sq = world.spawnSquad(0, 'en_briton_chariot', { x: 140, z: 120 }, 0);
    step(5);
    const inner = renderer as unknown as Internals;
    const so = sq.soldiers[0]!;
    const c = inner.chariots.states[so.id]!;
    const w0 = c.wheelL;
    const s0 = c.hStride[0]!;
    // Drive every chariot of the squad forward at 9 m/s for a second.
    for (let f = 0; f < 60; f++) {
      if (f % 3 === 0) {
        for (const s of sq.soldiers) {
          s.prevPos.z = s.pos.z;
          s.pos.z += 9 * SIM_DT;
          s.speed = 9;
          s.stride += 9 * SIM_DT;
          s.gait = 'run';
        }
        world.tick++;
        world.time += SIM_DT;
      }
      camera.position.set(140, 30, so.pos.z - 30);
      camera.lookAt(140, 2, so.pos.z);
      camera.updateMatrixWorld();
      renderer.sync((f % 3) / 3, 1 / 60, camera, 0);
    }
    expect(c.wheelL - w0).toBeGreaterThan(5 / 0.45);
    expect(c.hStride[0]! - s0).toBeGreaterThan(5);
    expect(c.horses[0].gallop).toBeGreaterThan(0.3);
    const a = inner.states[so.id]!;
    expect(a.rz).toBeCloseTo(c.stand.z, 5);
  });

  it('a dead fighter leaves a wreck and falls out of it as a ragdoll', () => {
    const { world, renderer, step } = scene();
    const sq = world.spawnSquad(0, 'eg_war_chariot', { x: 140, z: 140 }, 0);
    step(10);
    const inner = renderer as unknown as Internals;
    const so = sq.soldiers[0]!;
    const standY = inner.chariots.states[so.id]!.stand.y;
    so.alive = false;
    so.diedAt = world.time;
    world.events.push({ kind: 'death', soldier: so.id, squad: sq.id, cause: 'arrow', dirX: -1, dirZ: 0, force: 0.3 }, world.tick);
    step(1);
    expect(renderer.chariotStats.wrecks).toBe(1);
    expect(inner.corpses.count).toBe(1);
    expect(inner.ragdolls.active.length).toBe(1);
    // The ragdoll starts on the car (above the ground) and comes down.
    const rag = inner.ragdolls.active[0] as { x: Float64Array };
    expect(rag.x[1]!).toBeGreaterThan(standY + 0.5);
    step(240);
    expect(rag.x[1]! - surfaceAt(world.map, rag.x[0]!, rag.x[2]!)).toBeLessThan(0.4);
    expect(renderer.chariotStats.wrecks).toBe(1);
    expect(renderer.chariotStats.chariots).toBe(sq.soldiers.length - 1);
  });

  it('light cavalry rides in light tack, heavy cavalry in war tack', () => {
    const { world, renderer, step } = scene();
    world.spawnSquad(0, 'en_saxon_rider', { x: 140, z: 140 }, 0);
    step(5);
    const inner = renderer as unknown as Internals;
    // Batches: war tack japan, egypt, england, rome, then light tack japan, egypt, england, rome.
    expect(inner.mount.batches[6]!.count).toBeGreaterThan(0);
    expect(inner.mount.batches[2]!.count).toBe(0);
    world.spawnSquad(0, 'en_knight', { x: 146, z: 140 }, 0);
    step(5);
    expect(inner.mount.batches[2]!.count).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------- opt-in pictures

/** Flat-shaded z-buffered triangles of posed rigid or soldier geometry. */
class Raster {
  readonly cv: Canvas;
  private readonly zb: Float32Array;
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.cv = new Canvas(w, h);
    this.zb = new Float32Array(w * h).fill(-Infinity);
  }

  draw(geo: THREE.BufferGeometry, bones: ArrayLike<number>, bo: number, root: ArrayLike<number>, player: readonly number[], coat: readonly number[], cx: number, cy: number, scale: number, yaw: number, elev: number, look: readonly number[], soldier: boolean): void {
    const pos = geo.getAttribute('position');
    const col = geo.getAttribute('color');
    const rw = geo.getAttribute('rwPart');
    const ya = (yaw * Math.PI) / 180;
    const ea = (elev * Math.PI) / 180;
    const P: number[][] = [[], [], []];
    const W: number[][] = [[], [], []];
    for (let i = 0; i + 2 < pos.count; i += 3) {
      const id = Math.round(rw.getX(i));
      if (soldier && id >> 4 !== 0) continue;
      const o = bo + (soldier ? id & 15 : id) * 12;
      for (let k = 0; k < 3; k++) {
        const x = pos.getX(i + k);
        const y = pos.getY(i + k);
        const z = pos.getZ(i + k);
        const bx = bones[o]! * x + bones[o + 1]! * y + bones[o + 2]! * z + bones[o + 3]!;
        const by = bones[o + 4]! * x + bones[o + 5]! * y + bones[o + 6]! * z + bones[o + 7]!;
        const bz = bones[o + 8]! * x + bones[o + 9]! * y + bones[o + 10]! * z + bones[o + 11]!;
        const wx = root[0]! * bx + root[4]! * by + root[8]! * bz + root[12]! - look[0]!;
        const wy = root[1]! * bx + root[5]! * by + root[9]! * bz + root[13]! - look[1]!;
        const wz = root[2]! * bx + root[6]! * by + root[10]! * bz + root[14]! - look[2]!;
        W[k] = [wx, wy, wz];
        const vx = wx * Math.cos(ya) - wz * Math.sin(ya);
        const vz = wx * Math.sin(ya) + wz * Math.cos(ya);
        P[k] = [cx + vx * scale, cy - (wy * Math.cos(ea) - vz * Math.sin(ea)) * scale, wy * Math.sin(ea) + vz * Math.cos(ea)];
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
      const lam = 0.4 + 0.6 * Math.max(0, (nx * 0.35 + ny * 0.8 + nz * 0.48) / nl / 0.94);
      const mode = Math.round(rw.getY(i));
      let m: readonly number[] = [1, 1, 1];
      if (mode === 1) m = player;
      else if (mode === 2 && !soldier) m = coat;
      else if (mode === 3 && !soldier) m = [0.08, 0.06, 0.05];
      const s = (v: number): number => Math.max(0, Math.min(255, Math.round(255 * Math.pow(Math.max(0, v * lam), 1 / 2.2))));
      this.tri(P[0]!, P[1]!, P[2]!, s(col.getX(i) * m[0]!), s(col.getY(i) * m[1]!), s(col.getZ(i) * m[2]!));
    }
  }

  private tri(a: number[], b: number[], c: number[], r: number, g: number, bl: number): void {
    const area = (b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!);
    if (Math.abs(area) < 1e-9) return;
    const x0 = Math.max(0, Math.floor(Math.min(a[0]!, b[0]!, c[0]!)));
    const x1 = Math.min(this.w - 1, Math.ceil(Math.max(a[0]!, b[0]!, c[0]!)));
    const y0 = Math.max(0, Math.floor(Math.min(a[1]!, b[1]!, c[1]!)));
    const y1 = Math.min(this.h - 1, Math.ceil(Math.max(a[1]!, b[1]!, c[1]!)));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const w0 = ((b[0]! - x - 0.5) * (c[1]! - y - 0.5) - (b[1]! - y - 0.5) * (c[0]! - x - 0.5)) / area;
        const w1 = ((c[0]! - x - 0.5) * (a[1]! - y - 0.5) - (c[1]! - y - 0.5) * (a[0]! - x - 0.5)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = w0 * a[2]! + w1 * b[2]! + w2 * c[2]!;
        const i = y * this.w + x;
        if (z <= this.zb[i]!) continue;
        this.zb[i] = z;
        this.cv.px[i * 3] = r;
        this.cv.px[i * 3 + 1] = g;
        this.cv.px[i * 3 + 2] = bl;
      }
    }
  }
}

describe.skipIf(OUT === '')('chariot pictures', () => {
  it('draws chariot squads through the unit renderer, standing, galloping and wrecked', () => {
    mkdirSync(OUT, { recursive: true });
    const views: [string, number, number][] = [
      ['side', 90, 12],
      ['front', 30, 25],
      ['back', 200, 30],
    ];
    for (const [phase, speed] of [
      ['stand', 0],
      ['gallop', 9],
    ] as const) {
      const { world, renderer, step } = scene();
      const eg = world.spawnSquad(0, 'eg_war_chariot', { x: 140, z: 140 }, 0);
      const en = world.spawnSquad(1, 'en_briton_chariot', { x: 140, z: 150 }, 0);
      for (const sq of [eg, en]) sq.soldiers.splice(1);
      en.soldiers[0]!.pos.x = 160;
      en.soldiers[0]!.prevPos.x = 160;
      for (let f = 0; f < 90; f++) {
        if (f % 3 === 0 && speed > 0) {
          for (const sq of [eg, en]) {
            const s = sq.soldiers[0]!;
            s.prevPos.z = s.pos.z;
            s.pos.z += speed * SIM_DT;
            s.speed = speed;
            s.stride += speed * SIM_DT;
          }
        }
        step(1);
      }
      if (phase === 'stand') {
        const so = eg.soldiers[0]!;
        so.action = 'aim';
        so.actionStart = world.time;
        so.actionDur = 2;
        step(40);
      }
      const inner = renderer as unknown as Internals;
      const r = new Raster(900 * views.length, 1400);
      [eg, en].forEach((sq, row) => {
        const so = sq.soldiers[0]!;
        const c = inner.chariots.states[so.id]!;
        const look = [so.pos.x + Math.sin(c.facing) * 1.2, c.y + 1, so.pos.z + Math.cos(c.facing) * 1.2];
        views.forEach(([, yaw, elev], vi) => {
          const cx = 900 * vi + 450;
          const cy = 700 * row + 450;
          for (const b of inner.batchList) {
            const m = b.mesh.instanceMatrix.array;
            for (let i = 0; i < b.count; i++) {
              const o = i * SOLDIER_FLOATS + BONES_SIZE;
              r.draw(b.geometry, b.data, i * SOLDIER_FLOATS, m.subarray(i * 16, i * 16 + 16), [b.data[o]!, b.data[o + 1]!, b.data[o + 2]!], [1, 1, 1], cx, cy, 170, yaw, elev, look, true);
            }
          }
          for (const list of [inner.chariots.cars, inner.chariots.teams]) {
            for (const b of list) {
              if (!b) continue;
              const m = b.mesh.instanceMatrix.array;
              for (let i = 0; i < b.count; i++) {
                const o = i * b.stride + b.layout.bones * 12;
                const d = b.data;
                r.draw(b.mesh.geometry, d, i * b.stride, m.subarray(i * 16, i * 16 + 16), [d[o]!, d[o + 1]!, d[o + 2]!], [d[o + 4]!, d[o + 5]!, d[o + 6]!], cx, cy, 170, yaw, elev, look, false);
              }
            }
          }
        });
      });
      r.cv.save(join(OUT, `chariots-${phase}.png`));
    }
  });
});
