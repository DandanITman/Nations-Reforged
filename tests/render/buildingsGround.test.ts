// Buildings on uneven ground (docs/TECH.md 32): solid buildings stand on the highest ground under their
// footprint with a foundation past the lowest point, farm fields lean with the slope and clear it.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BUILDINGS } from '../../src/data/buildings';
import { MAP_SIDE } from '../../src/data/maps';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { setupSkirmish } from '../../src/game/skirmish';
import { ModelBatch } from '../../src/render/buildings/Batch';
import { BuildingRenderer } from '../../src/render/buildings/BuildingRenderer';
import { FOUNDATION, PAD_Y } from '../../src/render/buildings/kit/parts';
import { fieldTilt, footprintRange, plinthLevel, standLevel, type Tilt } from '../../src/render/buildings/placement';
import { heightAt } from '../../src/sim/map/heightfield';
import { generateMap } from '../../src/sim/map/generate';
import type { MapData } from '../../src/sim/map/types';
import type { Building } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { structureDefaults } from '../../src/sim/structures';
import { flatMap, PLAYERS } from '../sim/helpers';

/** Ground samples over a footprint, n by n (local grid, edges included). */
function samples(map: MapData, x: number, z: number, rot: number, w: number, d: number, n: number, fn: (lx: number, lz: number, h: number) => void): void {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  for (let j = 0; j < n; j++) {
    const lz = -d / 2 + (j * d) / (n - 1);
    for (let i = 0; i < n; i++) {
      const lx = -w / 2 + (i * w) / (n - 1);
      fn(lx, lz, heightAt(map, x + lx * c + lz * s, z - lx * s + lz * c));
    }
  }
}

const map = generateMap(1234, { width: MAP_SIDE.small, depth: MAP_SIDE.small, kind: 'mountainPasses', players: 2 });

describe('buildings on slopes', () => {
  it('finds the exact lowest and highest ground under a footprint', () => {
    const out = { lo: 0, hi: 0 };
    for (let k = 0; k < 30; k++) {
      const x = 80 + ((k * 97) % 360);
      const z = 80 + ((k * 61) % 360);
      const rot = k * 0.37;
      const w = 6 + (k % 5) * 3;
      const d = 6 + (k % 3) * 4;
      footprintRange(map, x, z, rot, w, d, out);
      let lo = Infinity;
      let hi = -Infinity;
      samples(map, x, z, rot, w, d, 200, (_lx, _lz, h) => {
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      });
      // Never inside the sampled range, and the brute force gets close to it.
      expect(out.hi).toBeGreaterThanOrEqual(hi - 1e-6);
      expect(out.lo).toBeLessThanOrEqual(lo + 1e-6);
      expect(out.hi - hi).toBeLessThan(0.05);
      expect(lo - out.lo).toBeLessThan(0.05);
    }
  });

  it('stands a solid building on its highest ground, its foundation past the lowest', () => {
    const out = { lo: 0, hi: 0 };
    for (let k = 0; k < 30; k++) {
      const x = 90 + ((k * 53) % 340);
      const z = 90 + ((k * 89) % 340);
      const rot = k * 0.61;
      const y = plinthLevel(map, x, z, rot, 12, 10);
      footprintRange(map, x, z, rot, 12, 10, out);
      // The foundation always reaches past the lowest ground.
      expect(y + FOUNDATION).toBeLessThanOrEqual(out.lo + 1e-6);
      // Where the foundation is deep enough (any ground a building may take), nothing pokes through the pad.
      if (out.hi - out.lo <= -FOUNDATION - 0.3) samples(map, x, z, rot, 12, 10, 40, (_lx, _lz, h) => expect(y).toBeGreaterThanOrEqual(h - 1e-6));
      else expect(out.hi - out.lo).toBeGreaterThan(Math.tan((14 * Math.PI) / 180) * Math.hypot(12, 10));
    }
  });

  it('lays start farm fields on a plane that clears their ground', () => {
    const m = generateMap(42, { width: MAP_SIDE.normal, depth: MAP_SIDE.normal, kind: 'mountainPasses', players: 2 });
    const players: PlayerInfo[] = [0, 1].map((i) => ({ id: i, name: `P${i}`, nation: 'japan', color: 0x2f6fdb + i * 0x303030, isHuman: i === 0 }));
    players.push({ id: 2, name: 'N', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true });
    const w = new World(m, { players, seed: 42 });
    setupSkirmish(w);
    const t: Tilt = { y: 0, gx: 0, gz: 0 };
    let worst = 0;
    for (const city of w.cities) {
      for (const s of city.farmSlots) {
        fieldTilt(m, s.x, s.z, s.rot, 14, 14, t);
        samples(m, s.x, s.z, s.rot, 14, 14, 30, (lx, lz, h) => {
          const top = t.y + t.gx * lx + t.gz * lz + PAD_Y;
          expect(top).toBeGreaterThan(h);
          worst = Math.max(worst, top - h);
        });
      }
    }
    // Close to the ground: a few dozen cm at the worst spot.
    expect(worst).toBeLessThan(0.7);
  });

  it('tilts an instance: local (7, 0, 7) lands gx 7 + gz 7 higher', () => {
    const batch = new ModelBatch(new THREE.Group(), new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), null, 'test');
    batch.addTilted(10, 2, 20, Math.cos(0.4), Math.sin(0.4), 1, 1, 1, 0.1, -0.05, 1, 1, 1, 0);
    const mat = new THREE.Matrix4();
    batch.mesh.getMatrixAt(0, mat);
    const p = new THREE.Vector3(7, 0, 7).applyMatrix4(mat);
    expect(p.y).toBeCloseTo(2 + 0.7 - 0.35, 6);
    // Same ground point as the footprint rule: local +x is (cos, -sin), +z is (sin, cos).
    expect(p.x).toBeCloseTo(10 + 7 * Math.cos(0.4) + 7 * Math.sin(0.4), 6);
    expect(p.z).toBeCloseTo(20 - 7 * Math.sin(0.4) + 7 * Math.cos(0.4), 6);
  });

  it('draws farms and their crops tilted, solid buildings level and on their highest ground', () => {
    const m = flatMap(400);
    // A plane rising 0.15 m per meter along x.
    for (let iz = 0; iz < m.hd; iz++) for (let ix = 0; ix < m.hw; ix++) m.heights[iz * m.hw + ix] = 5 + ix * m.heightRes * 0.15;
    const world = new World(m, { players: PLAYERS, seed: 3 });
    const add = (type: 'farm' | 'barracks', x: number, z: number): Building => {
      const def = BUILDINGS[type];
      const b: Building = {
        id: world.newBuildingId(),
        type,
        owner: 0,
        city: 1,
        x,
        z,
        rot: 0,
        state: 'done',
        progress: def.buildTime,
        integrity: def.integrity,
        maxIntegrity: def.integrity,
        resource: null,
        workers: [],
        queue: [],
        repeat: null,
        rally: null,
        research: null,
        era: 1,
        ...structureDefaults(type),
      };
      world.addBuilding(b);
      return b;
    };
    const farm = add('farm', 200, 200);
    const hall = add('barracks', 150, 200);
    const scene = new THREE.Scene();
    const r = new BuildingRenderer(scene, world);
    const cam = new THREE.PerspectiveCamera(60, 1, 0.5, 4000);
    cam.position.set(180, 120, 260);
    cam.lookAt(180, 0, 200);
    cam.updateMatrixWorld();
    r.sync(0, 1 / 60, cam, 0);
    const mat = new THREE.Matrix4();
    const meshes: THREE.InstancedMesh[] = [];
    scene.traverse((o) => {
      if (o instanceof THREE.InstancedMesh && o.count > 0) meshes.push(o);
    });
    const farmMesh = meshes.find((o) => o.name.startsWith('buildings:farm'))!;
    const cropMesh = meshes.find((o) => o.name.startsWith('crops:'))!;
    const hallMesh = meshes.find((o) => o.name.startsWith('buildings:barracks'))!;
    expect(farmMesh).toBeDefined();
    expect(cropMesh).toBeDefined();
    expect(hallMesh).toBeDefined();
    for (const mesh of [farmMesh, cropMesh]) {
      mesh.getMatrixAt(0, mat);
      // Column 0's y: the rise per model meter along local x (the field's footprint is its model's).
      expect(mat.elements[1]).toBeCloseTo(0.15, 3);
      expect(Math.abs(mat.elements[9]!)).toBeLessThan(1e-6);
    }
    farmMesh.getMatrixAt(0, mat);
    expect(mat.elements[13]).toBeCloseTo(standLevel(m, farm), 4);
    hallMesh.getMatrixAt(0, mat);
    expect(mat.elements[1]).toBe(0);
    // The barracks stands on its uphill edge.
    expect(mat.elements[13]).toBeCloseTo(heightAt(m, 150 + hall.w / 2, 200), 4);
    r.dispose();
  });
});
