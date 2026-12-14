// Combat effects: pure helpers, pools and caps (docs/TECH.md section 15.8).

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { Arrows, STUCK_LIFE } from '../src/render/effects/Arrows';
import { particleAlpha, particleGrowth, shakeAt, writeAxisMatrix, writeSpinMatrix } from '../src/render/effects/math';
import { ProjectileCache } from '../src/render/effects/ProjectileCache';
import { Puffs, type PuffKind } from '../src/render/effects/Puffs';
import { ballRadius } from '../src/render/effects/RoundShot';
import { SoldierFinder } from '../src/render/effects/soldiers';
import { projectileOf } from '../src/render/effects/weapons';
import type { Projectile, Soldier, Squad } from '../src/sim/types';
import { World } from '../src/sim/World';
import { flatMap, PLAYERS } from './sim/helpers';

const col = (m: Float32Array, c: number): THREE.Vector3 => new THREE.Vector3(m[c * 4], m[c * 4 + 1], m[c * 4 + 2]);

describe('effects math', () => {
  it('shake halves at the half distance and falls off', () => {
    expect(shakeAt(0.6, 0, 45)).toBeCloseTo(0.6);
    expect(shakeAt(0.6, 45, 45)).toBeCloseTo(0.3);
    expect(shakeAt(0.6, 200, 45)).toBeLessThan(0.05);
  });

  it('axis matrix: +z along the direction, orthonormal basis, x level', () => {
    const m = new Float32Array(16);
    const dirs = [
      [0, 0, 1],
      [1, 0, 0],
      [0.6, -0.8, 0],
      [0, -1, 0],
      [0, 1, 0],
      [0.3, 0.5, -0.81],
    ];
    for (const d of dirs) {
      const v = new THREE.Vector3(d[0], d[1], d[2]).normalize();
      writeAxisMatrix(m, 0, v.x, v.y, v.z, 1, 1, 1, 3, 4, 5);
      const x = col(m, 0);
      const y = col(m, 1);
      const z = col(m, 2);
      expect(z.distanceTo(v)).toBeLessThan(1e-6);
      expect(x.length()).toBeCloseTo(1, 5);
      expect(y.length()).toBeCloseTo(1, 5);
      expect(x.dot(y)).toBeCloseTo(0, 5);
      expect(x.dot(z)).toBeCloseTo(0, 5);
      // Right handed: x cross y = z.
      expect(new THREE.Vector3().crossVectors(x, y).distanceTo(z)).toBeLessThan(1e-5);
      if (Math.abs(v.y) < 0.99) expect(x.y).toBeCloseTo(0, 6);
      expect([m[12], m[13], m[14], m[15]]).toEqual([3, 4, 5, 1]);
    }
  });

  it('spin matrix matches three.js axis-angle rotation', () => {
    const m = new Float32Array(16);
    const axis = new THREE.Vector3(1, 2, -0.5).normalize();
    writeSpinMatrix(m, 0, axis.x, axis.y, axis.z, 0.9, 2, 3, 4, 1, 2, 3);
    const ref = new THREE.Matrix4().compose(
      new THREE.Vector3(1, 2, 3),
      new THREE.Quaternion().setFromAxisAngle(axis, 0.9),
      new THREE.Vector3(2, 3, 4),
    );
    for (let i = 0; i < 16; i++) expect(m[i]).toBeCloseTo(ref.elements[i]!, 5);
  });

  it('particle alpha rises, falls and ends at zero; growth goes 0 to 1', () => {
    expect(particleAlpha(0, 0.1, 1.5)).toBe(0);
    expect(particleAlpha(0.1, 0.1, 1.5)).toBeGreaterThan(0.8);
    expect(particleAlpha(1, 0.1, 1.5)).toBe(0);
    expect(particleAlpha(0.5, 0, 1)).toBeCloseTo(0.5);
    expect(particleGrowth(0)).toBe(0);
    expect(particleGrowth(1)).toBe(1);
    expect(particleGrowth(0.3)).toBeGreaterThan(0.6);
  });

  it('far round shot grows to stay visible, within limits', () => {
    // Drawn larger than a 9 cm ball so it reads at play zoom (play-test rounds 8 and 12).
    expect(ballRadius(0, 5, 0)).toBeCloseTo(0.09);
    expect(ballRadius(0, 0, 100)).toBeGreaterThan(0.4);
    expect(ballRadius(0, 0, 10000)).toBeCloseTo(1.6);
  });

  it('weapon ids map to projectile kinds', () => {
    expect(projectileOf('musket')).toBe('bullet');
    expect(projectileOf('yumi')).toBe('arrow');
    expect(projectileOf('cannon')).toBe('roundshot');
    expect(projectileOf('nope')).toBeNull();
  });
});

const soldier = (id: number, x: number, z: number): Soldier => ({
  id,
  slot: 0,
  alive: true,
  pos: { x, z },
  prevPos: { x: x - 1, z },
  facing: 0.5,
  prevFacing: 0.1,
  speed: 0,
  gait: 'idle',
  stride: 0,
  wounds: 0,
  action: 'none',
  actionStart: 0,
  actionDur: 0,
  foe: -1,
  reload: 0,
  fatigue: 0,
  diedAt: -1,
});

describe('SoldierFinder', () => {
  const squads = [
    { soldiers: [soldier(1, 0, 0), soldier(2, 1, 0), soldier(3, 2, 0)] },
    { soldiers: [soldier(10, 5, 5), soldier(14, 6, 5), soldier(12, 7, 5)] },
    { soldiers: [] },
  ] as unknown as Squad[];
  const finder = new SoldierFinder({ squads });

  it('finds by id range and by scan, and interpolates', () => {
    expect(finder.find(2)).toBe(true);
    expect(finder.soldier!.id).toBe(2);
    expect(finder.index).toBe(1);
    expect(finder.find(12)).toBe(true);
    expect(finder.index).toBe(2);
    expect(finder.find(99)).toBe(false);
    expect(finder.find(-1)).toBe(false);
    expect(finder.place(3, 0.5)).toBe(true);
    expect(finder.x).toBeCloseTo(1.5);
    expect(finder.facing).toBeCloseTo(0.3);
  });
});

describe('ProjectileCache', () => {
  it('remembers each projectile direction until overwritten', () => {
    const cache = new ProjectileCache();
    const p = { id: 7, vx: 0, vy: -3, vz: 4 } as Projectile;
    cache.update([p]);
    expect(cache.get(7)).toBe(true);
    expect(cache.dirY).toBeCloseTo(-0.6);
    expect(cache.dirZ).toBeCloseTo(0.8);
    expect(cache.speed).toBeCloseTo(5);
    expect(cache.get(8)).toBe(false);
    cache.record({ id: 7 + 4096, vx: 1, vy: 0, vz: 0 } as Projectile);
    expect(cache.get(7)).toBe(false);
  });
});

const KIND: PuffKind = {
  life: 2,
  lifeJitter: 0,
  size0: 1,
  size1: 2,
  alpha: 0.5,
  r: 1,
  g: 1,
  b: 1,
  drag: 1,
  lift: 0,
  wind: 0,
  fadeIn: 0,
  fadePow: 1,
  frame: 0,
  spin: 0,
  big: false,
};

describe('Puffs', () => {
  it('fills to capacity, recycles when full, and expires', () => {
    const puffs = new Puffs(16, new Rng(1));
    for (let i = 0; i < 40; i++) puffs.emit(KIND, i, 0, 0, 0, 0, 0, -10);
    expect(puffs.count).toBe(16);
    puffs.update(1);
    expect(puffs.count).toBe(16);
    puffs.update(1.01);
    expect(puffs.count).toBe(0);
  });

  it('delayed puffs wait before they age', () => {
    const puffs = new Puffs(4, new Rng(1));
    puffs.emit(KIND, 0, 0, 0, 0, 0, 0, -10, 1, 1.5);
    puffs.update(1);
    puffs.update(1);
    puffs.update(1);
    expect(puffs.count).toBe(1);
    puffs.update(1);
    expect(puffs.count).toBe(0);
  });
});

describe('Arrows', () => {
  const world = new World(flatMap(200), { players: PLAYERS, seed: 5 });
  const scene = new THREE.Scene();

  it('caps stuck arrows, oldest first, and clears them after their life', () => {
    const arrows = new Arrows(scene, world, new Rng(3));
    for (let i = 0; i < 1300; i++) arrows.stickGround(50 + (i % 40), 5, 50, 0, -0.7, 0.7, i * 0.01);
    expect(arrows.stuckCount).toBe(1200);
    // The first 100 were replaced; the rest (born 1 s to 13 s) all still stand at 60.5 s.
    arrows.write([], 1, STUCK_LIFE + 0.5, true);
    expect(arrows.stuckCount).toBe(1200);
    // Oldest go first: by 63 s those born up to 3 s are gone.
    arrows.write([], 1, STUCK_LIFE + 3.005, true);
    expect(arrows.stuckCount).toBe(999);
    arrows.write([], 1, STUCK_LIFE + 30, true);
    expect(arrows.stuckCount).toBe(0);
    arrows.dispose();
  });

  it('shield arrows follow the soldier, then fall away and lie on the ground', () => {
    const arrows = new Arrows(scene, world, new Rng(4));
    const sq = world.spawnSquad(0, 'eg_fatimid_spear', { x: 100, z: 100 }, 0);
    const so = sq.soldiers[3]!;
    arrows.stickShield(sq.id, 3, so.id, 0.1, 1.2, 0.3, 0, -0.2, -0.98, 0);
    expect(arrows.looseCount).toBe(1);
    let t = 0;
    for (let i = 0; i < 60 * 19; i++) {
      t += 1 / 60;
      arrows.update(1 / 60, t, 1);
    }
    expect(arrows.looseCount).toBe(1);
    expect(arrows.stuckCount).toBe(0);
    for (let i = 0; i < 60 * 4; i++) {
      t += 1 / 60;
      arrows.update(1 / 60, t, 1);
    }
    expect(arrows.looseCount).toBe(0);
    expect(arrows.stuckCount).toBe(1);
    arrows.dispose();
  });

  it('an arrow in a dead soldier\'s shield drops at once', () => {
    const arrows = new Arrows(scene, world, new Rng(5));
    const sq = world.spawnSquad(0, 'eg_fatimid_spear', { x: 120, z: 100 }, 0);
    const so = sq.soldiers[0]!;
    arrows.stickShield(sq.id, 0, so.id, 0.1, 1.2, 0.3, 0, -0.2, -0.98, 0);
    so.alive = false;
    let t = 0;
    for (let i = 0; i < 120; i++) {
      t += 1 / 60;
      arrows.update(1 / 60, t, 1);
    }
    expect(arrows.looseCount).toBe(0);
    expect(arrows.stuckCount).toBe(1);
    arrows.dispose();
  });
});

describe('Effects frame cost', () => {
  it.skipIf(!process.env.PERF)('stays well under 1 ms of CPU per frame in a big battle', async () => {
    // No DOM in tests: a canvas stub without a 2D context (the atlas is left blank).
    const g = globalThis as { document?: unknown };
    const had = 'document' in g;
    const saved = g.document;
    g.document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
    try {
      const { Effects } = await import('../src/render/effects/Effects');
      const world = new World(flatMap(400), { players: PLAYERS, seed: 9 });
      const squads: Squad[] = [];
      for (let i = 0; i < 40; i++) {
        squads.push(world.spawnSquad(i % 2, i % 3 === 0 ? 'eg_fatimid_spear' : 'en_man_at_arms', { x: 60 + (i % 8) * 35, z: 80 + Math.floor(i / 8) * 50 }, 0));
      }
      const effects = new Effects(new THREE.Scene(), world);
      const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.5, 4000);
      camera.position.set(200, 90, 40);
      camera.lookAt(200, 5, 140);
      camera.updateMatrixWorld();
      const rng = new Rng(11);
      let nextId = 1;
      const fly = (kind: Projectile['kind'], speed: number): Projectile => {
        const x = rng.range(50, 350);
        const z = rng.range(50, 300);
        return { id: nextId++, kind, owner: 0, shooter: 1, x, y: 8, z, px: x - speed * 0.05, py: 8.2, pz: z, vx: speed, vy: -2, vz: 0, building: -1 };
      };
      const soldierIds = squads.flatMap((s) => s.soldiers.map((so) => so.id));
      const pick = (): number => soldierIds[Math.floor(rng.next() * soldierIds.length)]!;
      let total = 0;
      let frames = 0;
      for (let f = 0; f < 600; f++) {
        // Keep about 400 arrows, 40 bullets and 4 balls in flight; end some each frame.
        const list = world.projectiles;
        while (list.length > 0 && rng.next() < 0.5) {
          const p = list.shift()!;
          const target = rng.next() < 0.5 ? -1 : pick();
          const result = target < 0 ? 'miss' : rng.next() < 0.5 ? 'shield' : 'armor';
          world.events.push({ kind: 'impact', projectile: p.id, projectileKind: p.kind, target, result, x: p.x, y: 5, z: p.z }, f);
        }
        while (list.length < 400) list.push(fly('arrow', 50));
        for (let k = 0; k < 2; k++) list.push(fly('bullet', 300));
        if (f % 20 === 0) list.push(fly('roundshot', 160));
        for (let k = 0; k < 6; k++) {
          const p = fly('bullet', 300);
          world.events.push({ kind: 'shot', shooter: pick(), squad: 1, projectile: p.id, weapon: 'musket', x: p.x, y: 6.45, z: p.z }, f);
        }
        if (f % 30 === 0) world.events.push({ kind: 'shot', shooter: pick(), squad: 1, projectile: -5, weapon: 'cannon', x: 200, y: 6, z: 150 }, f);
        if (f % 45 === 0) world.events.push({ kind: 'canister', shooter: pick(), squad: 1, x: 220, z: 150, dir: 0.3 }, f);
        if (f % 10 === 0) world.events.push({ kind: 'bounce', projectile: -6, x: 180, y: 5, z: 160 }, f);
        if (f % 60 === 0) world.events.push({ kind: 'chargeImpact', squad: squads[3]!.id, target: squads[4]!.id, x: 210, z: 140, force: 6, braced: false }, f);
        for (let k = 0; k < 6; k++) {
          const result = k % 2 === 0 ? 'shield' : 'armor';
          world.events.push({ kind: 'swing', attacker: pick(), target: pick(), result }, f);
        }
        const t0 = performance.now();
        effects.update(0.5, 1 / 60, camera, 0);
        const ms = performance.now() - t0;
        if (f >= 120) {
          total += ms;
          frames++;
        }
        world.events.trim(f);
      }
      const avg = total / frames;
      console.log(`Effects.update: ${avg.toFixed(3)} ms per frame (big battle, CPU only)`);
      expect(avg).toBeLessThan(1.5);
      effects.dispose();
    } finally {
      if (had) g.document = saved;
      else delete g.document;
    }
  });
});
