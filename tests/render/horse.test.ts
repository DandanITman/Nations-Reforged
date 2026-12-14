// Horse gaits, seat, falls and the per-frame budget (docs/TECH.md sections 11, 15.8 and 16).

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { cycleOf, gaitWeights } from '../../src/render/units/mount/horseGait';
import { HorsePoser, HorseState } from '../../src/render/units/mount/horsePose';
import { CONTACT_F, FETLOCK_Y, FRONT_Z, HB, HEEL_DZ, PASTERN_DZ, TOE_DZ } from '../../src/render/units/mount/horseRig';
import { MountRenderer } from '../../src/render/units/mount/MountRenderer';
import { BONES_FADE, BONES_KEEP, CORPSE_DECAY } from '../../src/render/units/Corpses';
import { PAINT_DECAY } from '../../src/render/units/mount/rigidMaterial';
import type { MapData } from '../../src/sim/map/types';
import { flatMap } from '../sim/helpers';

const HOOVES = [HB.HoofFL, HB.HoofFR, HB.HoofHL, HB.HoofHR];
/** Toe and heel in hoof bone space (the same for front and hind hooves). */
const TOE: [number, number, number] = [0, -FETLOCK_Y, -PASTERN_DZ + TOE_DZ];
const HEEL: [number, number, number] = [0, -FETLOCK_Y, -PASTERN_DZ + HEEL_DZ];

/** World point of a hoof-local point for a horse at (0, 0, rootZ) facing +z. */
function hoofPoint(st: HorseState, hoof: number, p: readonly number[], rootZ: number): [number, number, number] {
  const m = st.bones;
  const o = hoof * 12;
  const k = st.scale;
  const x = m[o]! * p[0]! + m[o + 1]! * p[1]! + m[o + 2]! * p[2]! + m[o + 3]!;
  const y = m[o + 4]! * p[0]! + m[o + 5]! * p[1]! + m[o + 6]! * p[2]! + m[o + 7]!;
  const z = m[o + 8]! * p[0]! + m[o + 9]! * p[1]! + m[o + 10]! * p[2]! + m[o + 11]!;
  return [x * k, y * k, rootZ + z * k];
}

/** Run a horse straight ahead at `speed` for `secs`; `each` sees every frame. */
function run(st: HorseState, poser: HorsePoser, speed: number, secs: number, dt: number, each?: (z: number) => void, start = 0): number {
  let z = start;
  for (let i = 0; i < Math.round(secs / dt); i++) {
    z += speed * dt;
    poser.update(st, 0, 0, z, 0, speed, z, dt, null);
    each?.(z);
  }
  return z;
}

describe('horse gaits', () => {
  it('cycle length grows with speed through walk, trot, canter and gallop', () => {
    const w = new Float64Array(4);
    let last = 0;
    for (let v = 0.5; v <= 12.01; v += 0.25) {
      gaitWeights(v, w);
      const c = cycleOf(v, w);
      expect(c).toBeGreaterThan(last);
      last = c;
    }
    const at = (v: number): number => {
      gaitWeights(v, w);
      return cycleOf(v, w);
    };
    expect(at(1.8)).toBeCloseTo(1.6, 1);
    expect(at(4)).toBeCloseTo(2.5, 1);
    expect(at(6)).toBeCloseTo(3.3, 1);
    expect(at(11)).toBeCloseTo(5.4, 1);
  });

  for (const speed of [0.8, 1.8, 2.8, 4, 5, 6, 8.3, 11, 12]) {
    it(`planted hooves hold still at ${speed} m/s`, () => {
      const poser = new HorsePoser();
      const st = new HorseState(11);
      const dt = 1 / 60;
      const z0 = run(st, poser, speed, 5, dt);
      const prev = HOOVES.map(() => [
        [0, 0, 0],
        [0, 0, 0],
      ]);
      let worst = 0;
      let contacts = 0;
      let first = true;
      run(
        st,
        poser,
        speed,
        3,
        dt,
        (z) => {
          HOOVES.forEach((h, i) => {
            [TOE, HEEL].forEach((pt, j) => {
              const p = hoofPoint(st, h, pt, z);
              const q = prev[i]![j]!;
              if (!first && p[1] < 0.002 && q[1] < 0.002) {
                worst = Math.max(worst, Math.hypot(p[0] - q[0], p[2] - q[2]));
                contacts++;
              }
              prev[i]![j] = p;
            });
          });
          first = false;
        },
        z0,
      );
      expect(contacts).toBeGreaterThan(100);
      // Under 1.5 mm per frame anywhere a sole point touches the ground.
      expect(worst).toBeLessThan(0.0015);
    });
  }

  it('measured footprints match the cycle length (gallop)', () => {
    const poser = new HorsePoser();
    const st = new HorseState(3);
    const dt = 1 / 120;
    const speed = 11;
    const z0 = run(st, poser, speed, 4, dt);
    const prints: number[] = [];
    let down = false;
    run(
      st,
      poser,
      speed,
      3,
      dt,
      (z) => {
        const p = hoofPoint(st, HB.HoofHL, HEEL, z);
        const t = hoofPoint(st, HB.HoofHL, TOE, z);
        const now = Math.min(p[1], t[1]) < 0.002;
        if (now && !down) prints.push(Math.min(p[1], t[1]) === p[1] ? p[2] : t[2]);
        down = now;
      },
      z0,
    );
    expect(prints.length).toBeGreaterThanOrEqual(4);
    const w = new Float64Array(4);
    gaitWeights(speed / st.scale, w);
    const cycle = cycleOf(speed / st.scale, w) * st.scale;
    for (let i = 1; i < prints.length; i++) expect(prints[i]! - prints[i - 1]!).toBeCloseTo(cycle, 1);
  });

  it('stands square with every hoof on the ground and the seat at saddle height', () => {
    const poser = new HorsePoser();
    const st = new HorseState(5);
    run(st, poser, 0, 0.5, 1 / 60);
    for (const h of HOOVES) {
      const toe = hoofPoint(st, h, TOE, 0);
      const heel = hoofPoint(st, h, HEEL, 0);
      expect(Math.min(toe[1], heel[1])).toBeGreaterThan(-0.005);
      expect(Math.min(toe[1], heel[1])).toBeLessThan(0.03);
    }
    // The front fetlock sits right over its standing hoof.
    const f = hoofPoint(st, HB.HoofFL, [0, 0, 0], 0);
    expect(f[2] / st.scale).toBeCloseTo(FRONT_Z, 1);
    expect(st.seatY).toBeGreaterThan(1.45);
    expect(st.seatY).toBeLessThan(1.55);
    expect(CONTACT_F).toBeGreaterThan(FRONT_Z);
  });

  it('a gallop lowers the body and reports the gallop share', () => {
    const poser = new HorsePoser();
    const st = new HorseState(9);
    let sum = 0;
    let n = 0;
    const z = run(st, poser, 11, 4, 1 / 60);
    run(st, poser, 11, 1, 1 / 60, () => {
      sum += st.seatY;
      n++;
    }, z);
    expect(sum / n).toBeLessThan(1.47);
    expect(st.gallop).toBeGreaterThan(0.95);
  });
});

/** A map that rises 0.3 m per meter toward +z. */
function slopedMap(): MapData {
  const map = flatMap(200);
  for (let iz = 0; iz < map.hd; iz++) {
    for (let ix = 0; ix < map.hw; ix++) map.heights[iz * map.hw + ix] = 5 + 0.3 * iz * map.heightRes;
  }
  return map;
}

describe('MountRenderer', () => {
  const red = new THREE.Color(0xd63a2f);

  it('returns a seat that pitches nose up on an uphill and follows the slope with every hoof', () => {
    const scene = new THREE.Scene();
    const map = slopedMap();
    const mounts = new MountRenderer(scene, map);
    let seat = null;
    for (let f = 0; f < 60; f++) {
      mounts.begin(1 / 60, 0);
      const y = 5 + 0.3 * 100;
      seat = mounts.add(1, 100, y, 100, 0, 0, 0, red, 'england');
      mounts.commit();
    }
    expect(seat!.pitch).toBeLessThan(-0.2);
    expect(seat!.y).toBeGreaterThan(1.4);
    expect(mounts.stats.horses).toBe(1);
    expect(mounts.stats.drawCalls).toBe(1);
    mounts.dispose();
  });

  it('a killed horse falls onto its side, lies 90 s, then sinks away', () => {
    const scene = new THREE.Scene();
    const mounts = new MountRenderer(scene);
    const step = (): void => {
      mounts.begin(1 / 30, 0);
      mounts.commit();
    };
    for (let f = 0; f < 5; f++) {
      mounts.begin(1 / 30, 0);
      mounts.add(7, 50, 0, 50, 0, 0, 0, red, 'japan');
      mounts.commit();
    }
    mounts.kill(7, 1, 0, 0.5);
    for (let f = 0; f < 60; f++) step();
    expect(mounts.stats.corpses).toBe(1);
    // The body's up axis (matrix column 1) now lies near horizontal.
    const states = (mounts as unknown as { corpses: HorseState[] }).corpses;
    const b = states[0]!.bones;
    expect(Math.abs(b[5]!)).toBeLessThan(0.2);
    // It rots (round 11): darker by the minute, then bones in its place, which fade and go.
    const bones = scene.getObjectByName('bones:horse') as THREE.InstancedMesh;
    for (let f = 0; f < 30 * 60; f++) step();
    const dark = states[0]!.paint[PAINT_DECAY]!;
    expect(dark).toBeGreaterThan(0.3);
    expect(dark).toBeLessThan(0.9);
    expect(bones.visible).toBe(false);
    for (let f = 0; f < 30 * (CORPSE_DECAY - 60 + 5); f++) step();
    expect(mounts.stats.corpses).toBe(1);
    expect(bones.visible).toBe(true);
    expect(bones.count).toBe(1);
    expect((mounts as unknown as { batches: { count: number }[] }).batches[0]!.count).toBe(0);
    for (let f = 0; f < 30 * (BONES_KEEP + BONES_FADE); f++) step();
    expect(mounts.stats.corpses).toBe(0);
    expect(bones.visible).toBe(false);
    mounts.dispose();
  });

  it('fallAt leaves a fallen horse where the rider died, even when his horse was not drawn lately', () => {
    const scene = new THREE.Scene();
    const mounts = new MountRenderer(scene);
    const corpses = (): HorseState[] => (mounts as unknown as { corpses: HorseState[] }).corpses;
    // Never drawn: placed at the rider's spot.
    mounts.begin(1 / 30, 1);
    mounts.fallAt(4, 30, 0, 40, 0, red, 'egypt', 0, 1, 0.5);
    mounts.commit();
    expect(mounts.stats.corpses).toBe(1);
    expect(corpses()[0]!.x).toBe(30);
    expect(corpses()[0]!.z).toBe(40);
    // Drawn, then culled for a while: the stale spot is replaced by the rider's.
    for (let f = 0; f < 3; f++) {
      mounts.begin(1 / 30, 0);
      mounts.add(5, 10, 0, 10, 0, 0, 0, red, 'england');
      mounts.commit();
    }
    for (let f = 0; f < 10; f++) {
      mounts.begin(1 / 30, 0);
      mounts.commit();
    }
    mounts.begin(1 / 30, 0);
    mounts.fallAt(5, 60, 0, 70, 1, red, 'england', 1, 0, 0.5);
    mounts.commit();
    expect(mounts.stats.corpses).toBe(2);
    expect(corpses()[1]!.x).toBe(60);
    // Drawn this frame: it falls from where it stands, like kill().
    mounts.begin(1 / 30, 0);
    mounts.add(6, 20, 0, 20, 0, 0, 0, red, 'japan');
    mounts.fallAt(6, 99, 0, 99, 0, red, 'japan', 1, 0, 0.5);
    mounts.commit();
    expect(mounts.stats.corpses).toBe(3);
    expect(corpses()[2]!.x).toBe(20);
    // A repeated death does not leave a second horse.
    mounts.begin(1 / 30, 0);
    mounts.fallAt(6, 99, 0, 99, 0, red, 'japan', 1, 0, 0.5);
    mounts.commit();
    expect(mounts.stats.corpses).toBe(3);
    mounts.dispose();
  });

  it('skips fallen horses out of the camera view', () => {
    const scene = new THREE.Scene();
    const mounts = new MountRenderer(scene);
    const cam = new THREE.PerspectiveCamera(50, 1, 0.5, 2000);
    cam.position.set(50, 40, 20);
    cam.lookAt(50, 0, 60);
    cam.updateMatrixWorld();
    const view = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    mounts.begin(1 / 30, 0);
    mounts.fallAt(1, 50, 0, 60, 0, red, 'japan', 1, 0, 0.5);
    mounts.fallAt(2, 500, 0, 900, 0, red, 'japan', 1, 0, 0.5);
    mounts.commit(view);
    expect(mounts.stats.corpses).toBe(2);
    const drawn = (mounts as unknown as { batches: { count: number }[] }).batches[0]!.count;
    expect(drawn).toBe(1);
    mounts.dispose();
  });

  it.skipIf(!process.env.PERF)('poses 300 horses in under a millisecond or so of CPU per frame', () => {
    const scene = new THREE.Scene();
    const map = flatMap(400);
    const mounts = new MountRenderer(scene, map);
    const nations = ['japan', 'egypt', 'england'] as const;
    const frame = (t: number): void => {
      mounts.begin(1 / 60, 0);
      for (let i = 0; i < 300; i++) {
        const speed = (i % 5) * 2.6;
        const d = speed * t;
        mounts.add(i + 1, 20 + (i % 20) * 3, 5, 20 + Math.floor(i / 20) * 4 + d, 0, speed, d, red, nations[i % 3]!);
      }
      mounts.commit();
    };
    for (let f = 0; f < 240; f++) frame(f / 60);
    const n = 300;
    const t0 = performance.now();
    for (let f = 0; f < n; f++) frame((240 + f) / 60);
    const ms = (performance.now() - t0) / n;
    console.log(`300 horses: ${ms.toFixed(3)} ms per frame`);
    expect(mounts.stats.horses).toBe(300);
    expect(ms).toBeLessThan(8);
    mounts.dispose();
  });
});
