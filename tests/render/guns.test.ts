// Artillery rendering: recoil, wheels, limbering, laying and wrecks (docs/TECH.md 15.5 and 15.8).

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildGun } from '../../src/render/units/artillery/gunModels';
import { GunRenderer } from '../../src/render/units/artillery/GunRenderer';
import { recoilJump, recoilKick, KICK_TIME, RECOIL_DIST, RETURN_TIME } from '../../src/render/units/artillery/recoil';
import { SIM_DT, World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

interface GunStateView {
  squad: number;
  wheelL: number;
  wheelR: number;
  limb: number;
  elev: number;
  wreck: boolean;
}
const internals = (g: GunRenderer): { list: GunStateView[]; bones: Float32Array } => g as unknown as { list: GunStateView[]; bones: Float32Array };

function camera(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(50, 1, 0.5, 2000);
  cam.position.set(100, 60, 60);
  cam.lookAt(100, 5, 100);
  cam.updateMatrixWorld();
  return cam;
}

function setup(): { world: World; guns: GunRenderer; cam: THREE.PerspectiveCamera } {
  const world = new World(flatMap(200), { players: PLAYERS, seed: 1 });
  world.spawnSquad(0, 'en_saker', { x: 100, z: 100 }, 0);
  world.spawnSquad(1, 'en_billman', { x: 100, z: 170 }, Math.PI);
  return { world, guns: new GunRenderer(new THREE.Scene(), world), cam: camera() };
}

describe('recoil', () => {
  it('kicks back 0.6 m in 0.08 s and runs back in 1.2 s', () => {
    expect(recoilKick(-0.1)).toBe(0);
    expect(recoilKick(0)).toBe(0);
    expect(recoilKick(KICK_TIME)).toBeCloseTo(RECOIL_DIST, 5);
    expect(recoilKick(KICK_TIME * 0.5)).toBeGreaterThan(RECOIL_DIST * 0.7);
    let last = RECOIL_DIST;
    for (let t = KICK_TIME; t <= KICK_TIME + RETURN_TIME; t += 0.05) {
      const k = recoilKick(t);
      expect(k).toBeLessThanOrEqual(last + 1e-9);
      last = k;
    }
    expect(recoilKick(KICK_TIME + RETURN_TIME + 0.01)).toBe(0);
    expect(recoilJump(0.04)).toBeGreaterThan(0.08);
    expect(Math.abs(recoilJump(1.2))).toBeLessThan(0.002);
  });
});

describe('gun models', () => {
  it('builds every gun with a muzzle ahead and a trail behind on the ground', () => {
    for (const id of ['kunikuzushi', 'culverin', 'saker'] as const) {
      const g = buildGun(id);
      expect(g.built.triangles).toBeGreaterThan(300);
      expect(g.built.triangles).toBeLessThan(1500);
      expect(g.muzzle[2]).toBeGreaterThan(0.9);
      expect(g.trailZ).toBeLessThan(-1);
      expect(g.built.min[1]).toBeGreaterThan(-0.02);
    }
  });
});

describe('GunRenderer', () => {
  it('draws the gun of an artillery squad and hides in strategic zoom', () => {
    const { world, guns, cam } = setup();
    guns.sync(1, 1 / 60, cam, 0);
    expect(guns.stats.guns).toBe(1);
    expect(guns.stats.drawn).toBe(1);
    expect(guns.stats.drawCalls).toBe(1);
    guns.sync(1, 1 / 60, cam, 1);
    expect(guns.stats.drawn).toBe(0);
    void world;
    guns.dispose();
  });

  it('rolls its wheels by the distance moved', () => {
    const { world, guns, cam } = setup();
    const gun = world.squads[0]!.gun!;
    guns.sync(1, 1 / 60, cam, 0);
    const st = internals(guns).list[0]!;
    const w0 = st.wheelL;
    gun.prevPos.z = gun.pos.z;
    gun.pos.z += 1.2;
    guns.sync(1, 1 / 60, cam, 0);
    const r = buildGun('saker').wheelR;
    expect(st.wheelL - w0).toBeCloseTo(1.2 / r, 4);
    expect(st.wheelR - w0).toBeCloseTo(1.2 / r, 4);
    guns.dispose();
  });

  it('raises the trail while limbered and lowers it once deployed', () => {
    const { world, guns, cam } = setup();
    const gun = world.squads[0]!.gun!;
    gun.deployed = false;
    gun.setupLeft = 25;
    for (let i = 0; i < 120; i++) guns.sync(1, 1 / 60, cam, 0);
    const st = internals(guns).list[0]!;
    expect(st.limb).toBeCloseTo(1, 5);
    // The trail end is well off the ground: carriage rotated trail-up about the axle.
    const c = internals(guns).bones;
    expect(c[9]!).toBeGreaterThan(0.2);
    gun.setupLeft = 1.5;
    for (let i = 0; i < 120; i++) guns.sync(1, 1 / 60, cam, 0);
    expect(st.limb).toBeLessThan(0.55);
    gun.deployed = true;
    gun.setupLeft = 0;
    for (let i = 0; i < 120; i++) guns.sync(1, 1 / 60, cam, 0);
    expect(st.limb).toBe(0);
    guns.dispose();
  });

  it('lays the barrel on its target and kicks back when it fires', () => {
    const { world, guns, cam } = setup();
    const sq = world.squads[0]!;
    sq.target = world.squads[1]!.id;
    for (let i = 0; i < 240; i++) guns.sync(1, 1 / 60, cam, 0);
    const st = internals(guns).list[0]!;
    // 70 m at 160 m/s: a small positive elevation (round shot drops about 1 m over that).
    expect(st.elev).toBeGreaterThan(0.005);
    expect(st.elev).toBeLessThan(0.05);
    world.time = 30;
    sq.gun!.firedAt = world.time - SIM_DT;
    // alpha 0 is the time of the previous tick: exactly at the shot. Then 0.08 s after it.
    guns.sync(0, 1 / 60, cam, 0);
    const b = internals(guns).bones;
    expect(b[11]!).toBeCloseTo(0, 3);
    sq.gun!.firedAt = world.time - SIM_DT - KICK_TIME;
    guns.sync(0, 1 / 60, cam, 0);
    expect(b[11]!).toBeCloseTo(-RECOIL_DIST, 2);
    guns.dispose();
  });

  it('starts a gun seen for the first time in its current state', () => {
    const { world, guns, cam } = setup();
    const sq = world.squads[0]!;
    sq.target = world.squads[1]!.id;
    guns.sync(1, 1 / 60, cam, 0);
    const st = internals(guns).list[0]!;
    // Deployed at spawn: the trail is down and the barrel laid at once, not after a second.
    expect(st.limb).toBe(0);
    expect(st.elev).toBeGreaterThan(0.005);
    guns.dispose();
  });

  it('hops on its wheels when it fires instead of driving the trail into the ground', () => {
    const { world, guns, cam } = setup();
    const sq = world.squads[0]!;
    const m = buildGun('saker');
    const r = m.wheelR;
    world.time = 30;
    for (const e of [0, 0.02, 0.03, 0.06, 0.1, 0.2, 0.4]) {
      sq.gun!.firedAt = world.time - SIM_DT - e;
      guns.sync(0, 1 / 60, cam, 0);
      const b = internals(guns).bones;
      // Trail end (on the ground in the rest pose), relative to the carriage joint on the axle.
      const y = b[4]! * 0 + b[5]! * -r + b[6]! * m.trailZ + b[7]!;
      expect(y, `${e} s after the shot`).toBeGreaterThan(-0.02);
    }
    guns.dispose();
  });

  it('sinks a wreck all the way under before removing it', () => {
    const { world, guns, cam } = setup();
    guns.sync(1, 1 / 60, cam, 0);
    world.squads.splice(0, 1);
    for (let i = 0; i < 30 * 62.9; i++) guns.sync(1, 1 / 30, cam, 0);
    expect(guns.stats.drawn).toBe(1);
    const batch = (guns as unknown as { batches: { mesh: THREE.InstancedMesh }[] }).batches[2]!;
    const top = buildGun('saker').built.max[1];
    const ground = 5;
    expect(batch.mesh.instanceMatrix.array[13]! - ground + top).toBeLessThan(0.05);
    guns.dispose();
  });

  it('leaves a silent wreck for 60 s when the crew is gone, then removes it', () => {
    const { world, guns, cam } = setup();
    guns.sync(1, 1 / 60, cam, 0);
    world.squads.splice(0, 1);
    guns.sync(1, 1 / 30, cam, 0);
    expect(guns.stats.wrecks).toBe(1);
    expect(guns.stats.drawn).toBe(1);
    expect(internals(guns).list[0]!.wreck).toBe(true);
    for (let i = 0; i < 30 * 59; i++) guns.sync(1, 1 / 30, cam, 0);
    expect(guns.stats.wrecks).toBe(1);
    for (let i = 0; i < 30 * 5; i++) guns.sync(1, 1 / 30, cam, 0);
    expect(guns.stats.wrecks).toBe(0);
    expect(guns.stats.drawn).toBe(0);
    guns.dispose();
  });
});
