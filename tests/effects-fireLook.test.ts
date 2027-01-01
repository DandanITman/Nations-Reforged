// Building fire look (play-test round 12, "make fire look more realistic"): flame tongues by fire and
// footprint, LOD by camera distance, ember and smoke rates, char and its clip encoding, smoulders, and
// the building fires' budget with many fires at once.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { BUILDINGS, type BuildingTypeId } from '../src/data/buildings';
import { NO_CLIP } from '../src/render/buildings/Batch';
import { BuildingRenderer } from '../src/render/buildings/BuildingRenderer';
import { PAD_Y } from '../src/render/buildings/kit/parts';
import { buildModel } from '../src/render/buildings/models';
import { fieldTilt, standLevel } from '../src/render/buildings/placement';
import {
  charStep,
  cutFireClip,
  decodeFireClip,
  emberRate,
  encodeFireClip,
  FIRE_CLIP_BASE,
  fireClipOf,
  fireLod,
  fireMarksOf,
  flameTongues,
  LOD_FAR,
  LOD_MIN,
  LOD_NEAR,
  smokeRate,
  smoulderRate,
  smoulderTime,
  TONGUE_MAX,
} from '../src/render/effects/burning';
import { BUILDING_FLAME_CAP, BuildingFires, COLUMN_CAP, EMITTER_FLAME_CAP, Emitters, MAX_BURNING } from '../src/render/effects/Fires';
import { FIRE_STRIDE, FireSurfaces } from '../src/render/effects/fireSurface';
import { FlameLayer, KIND_BED, KIND_GROUND, KIND_HAZE, KIND_TONGUE, type FlameSink } from '../src/render/effects/FlameLayer';
import { FLAME_FRAMES, FLAME_H, FLAME_W, makeFlameFrames } from '../src/render/effects/flameSprite';
import { Puffs } from '../src/render/effects/Puffs';
import { addFire, douseFire } from '../src/sim/combat/torches';
import { structureDefaults } from '../src/sim/structures';
import type { Building } from '../src/sim/types';
import { World } from '../src/sim/World';
import { flatMap, PLAYERS } from './sim/helpers';

function building(world: World, type: BuildingTypeId, x: number, z: number, share = 1): Building {
  const def = BUILDINGS[type];
  const b: Building = {
    id: world.newBuildingId(),
    type,
    owner: 0,
    city: -1,
    x,
    z,
    rot: 0,
    state: 'done',
    progress: def.buildTime,
    integrity: def.integrity * share,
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
}

/** Counts what a frame of fires writes, by kind. */
class Counter implements FlameSink {
  n = [0, 0, 0, 0];
  push(kind: number): void {
    this.n[kind]!++;
  }
  get total(): number {
    return this.n[0]! + this.n[1]! + this.n[2]! + this.n[3]!;
  }
}

describe('fire look helpers', () => {
  it('LOD is full near the camera, falls with distance and never below its least', () => {
    expect(fireLod(0)).toBe(1);
    expect(fireLod(LOD_NEAR)).toBe(1);
    expect(fireLod(LOD_FAR)).toBe(LOD_MIN);
    expect(fireLod(5000)).toBe(LOD_MIN);
    const mid = fireLod((LOD_NEAR + LOD_FAR) / 2);
    expect(mid).toBeGreaterThan(LOD_MIN);
    expect(mid).toBeLessThan(1);
  });

  it('flame tongues grow with the fire and the footprint, fall with LOD, and are capped', () => {
    expect(flameTongues(0, 100, 1, TONGUE_MAX)).toBe(0);
    expect(flameTongues(0.05, 4, 0.35, TONGUE_MAX)).toBe(1);
    const small = flameTongues(0.25, 100, 1, TONGUE_MAX);
    const big = flameTongues(1, 100, 1, TONGUE_MAX);
    expect(big).toBeGreaterThan(small);
    expect(flameTongues(0.6, 225, 1, TONGUE_MAX)).toBeGreaterThan(flameTongues(0.6, 16, 1, TONGUE_MAX));
    expect(flameTongues(1, 100, LOD_MIN, TONGUE_MAX)).toBeLessThan(big);
    for (let lv = 0.05; lv <= 1; lv += 0.05) {
      for (const area of [4, 25, 100, 400, 2000]) expect(flameTongues(lv, area, 1, TONGUE_MAX)).toBeLessThanOrEqual(TONGUE_MAX);
    }
  });

  it('embers and smoke rise with the fire, fall with LOD, and stop with no fire', () => {
    expect(emberRate(0, 1, 1)).toBe(0);
    expect(smokeRate(0, 1, 1)).toBe(0);
    expect(emberRate(1, 1, 1)).toBeGreaterThan(emberRate(0.3, 1, 1));
    expect(smokeRate(1, 1, 1)).toBeGreaterThan(smokeRate(0.3, 1, 1));
    expect(emberRate(1, 1, LOD_MIN)).toBeLessThan(emberRate(1, 1, 1));
    expect(smokeRate(1, 1, LOD_MIN)).toBeLessThan(smokeRate(1, 1, 1));
  });

  it('char grows while burning, stays when the fire is out, and fades only once repaired', () => {
    let c = 0;
    for (let t = 0; t < 10; t++) c = charStep(c, 1, 1, false);
    expect(c).toBeGreaterThan(0.15);
    const weak = charStep(0, 0.25, 10, false);
    expect(weak).toBeLessThan(c);
    for (let t = 0; t < 200; t++) c = charStep(c, 1, 1, false);
    expect(c).toBe(1);
    expect(charStep(c, 0, 10, false)).toBe(1);
    expect(charStep(c, 0, 10, true)).toBeLessThan(1);
    expect(charStep(0.1, 0, 60, true)).toBe(0);
  });

  it('a put-out fire smoulders longer the harder it burned, its smoke thinning away', () => {
    expect(smoulderTime(1)).toBeGreaterThan(smoulderTime(0.2));
    const T = smoulderTime(0.8);
    expect(smoulderRate(T, T)).toBeGreaterThan(smoulderRate(T * 0.2, T));
    expect(smoulderRate(0, T)).toBe(0);
  });

  it('char and heat ride in the clip above 9000 and come back out', () => {
    expect(FIRE_CLIP_BASE).toBe(NO_CLIP);
    expect(encodeFireClip(0, 0)).toBe(NO_CLIP);
    const out = { char: 0, heat: 0 };
    for (const [c, h] of [
      [0.5, 0.33],
      [1, 1],
      [0, 1],
      [1, 0],
      [0.01, 0.12],
    ] as const) {
      const v = encodeFireClip(c, h);
      expect(v).toBeGreaterThan(9000);
      expect(v).toBeLessThan(NO_CLIP + 1000);
      decodeFireClip(Math.fround(v), out);
      expect(out.char).toBeCloseTo(c, 1);
      expect(out.heat).toBeCloseTo(h, 0);
      decodeFireClip(Math.fround(cutFireClip(v, 12.34)), out);
      expect(out.char).toBeCloseTo(c, 1);
      expect(out.heat).toBeCloseTo(h, 0);
    }
    decodeFireClip(NO_CLIP, out);
    expect(out.char).toBe(0);
    expect(out.heat).toBe(0);
  });
});

describe('building fires', () => {
  it('anchors low flames on all four walls and drops flaming posts as the roof burns through', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 7 });
    const scene = new THREE.Scene();
    const renderer = new BuildingRenderer(scene, world);
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
    camera.position.set(100, 18, 116);
    camera.lookAt(100, 0, 100);
    const b = building(world, 'house', 100, 100);
    b.rot = 0.73;
    const draw = () => renderer.sync(1, 1 / 60, camera, 0);
    addFire(world, b, 1, 1);
    draw();
    const surfaces = new FireSurfaces(world);
    const points = new Float32Array(FIRE_STRIDE);
    const ground = surfaces.place(b, points, 0);
    const ridge = points[1]!;
    const model = renderer.displayedModel(b.id)!;
    const wall = new THREE.Mesh(model.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    wall.position.set(b.x, ground, b.z);
    wall.rotation.y = b.rot;
    wall.updateMatrixWorld();
    for (let i = 0; i < 4; i++) {
      const origin = new THREE.Vector3().fromArray(points, (9 + i) * 3);
      expect(origin.y - ground).toBeLessThan(1);
      const a = b.rot + i * Math.PI / 2;
      const dir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
      const ray = new THREE.Raycaster(origin.clone().addScaledVector(dir, 10), dir.negate());
      expect(ray.intersectObject(wall).some(hit => hit.point.distanceTo(origin) < 0.01)).toBe(true);
    }
    const timbers = scene.getObjectByName('fire-timbers') as THREE.InstancedMesh;
    expect(timbers.count).toBeGreaterThanOrEqual(8);
    const upright = timbers.instanceMatrix.array.slice();
    b.integrity *= 0.04;
    draw();
    surfaces.place(b, points, 0);
    expect(points[1]!).toBeLessThan(ridge - 1);
    // Rendering extra frames during a pause must not advance the fall.
    draw();
    expect(timbers.instanceMatrix.array).toEqual(upright);
    world.time += 0.5;
    draw();
    expect(timbers.instanceMatrix.array).not.toEqual(upright);
    world.time += 5;
    draw();
    const m = new THREE.Matrix4();
    for (let i = 0; i < timbers.count; i += 2) {
      timbers.getMatrixAt(i, m);
      expect(Math.abs(m.elements[5])).toBeLessThan(0.01);
    }
    douseFire(world, b, 2);
    draw();
    expect(timbers.visible).toBe(true);
    b.integrity = b.maxIntegrity;
    draw();
    expect(timbers.visible).toBe(false);
    surfaces.place(b, points, 0);
    expect(points[1]).toBe(ridge);
    wall.material.dispose();
    renderer.dispose();
    expect(scene.getObjectByName('fire-timbers')).toBeUndefined();
  });

  it('anchors every farm flame in the crop rows on a tilted, turned field', () => {
    const map = flatMap(200);
    for (let j = 0; j < map.hd; j++) for (let i = 0; i < map.hw; i++) map.heights[j * map.hw + i] = 4 + i * 0.48 + j * 0.32;
    const world = new World(map, { players: PLAYERS, seed: 3 });
    const rng = new Rng(5);
    const fires = new BuildingFires(world, new Puffs(100, rng), new Puffs(100, rng), rng);
    const farm = building(world, 'farm', 100, 100);
    farm.rot = 0.75;
    const plane = fieldTilt(map, farm.x, farm.z, farm.rot, farm.w, farm.d, { y: 0, gx: 0, gz: 0 });
    addFire(world, farm, 1, 1);
    fires.update(0.6, 100, 100, true);
    let count = 0;
    fires.writeFlames({
      push(kind, x, y, z, width, height) {
        if (kind !== KIND_TONGUE) return;
        count++;
        const dx = x - farm.x;
        const dz = z - farm.z;
        const u = dx * Math.cos(farm.rot) - dz * Math.sin(farm.rot);
        const v = dx * Math.sin(farm.rot) + dz * Math.cos(farm.rot);
        expect(y).toBeCloseTo(plane.y + plane.gx * u + plane.gz * v + PAD_Y + 0.07, 4);
        expect(width).toBeLessThan(3.5);
        expect(height).toBeLessThan(4);
      },
    }, 100, 36, 112, 0);
    expect(count).toBe(TONGUE_MAX);
    douseFire(world, farm, 2);
    world.step();
    fires.update(0.05, 100, 100, true);
    expect(fires.count).toBe(0);
    expect(fires.smoulders).toBe(1);
  });

  it('starts the main blaze on the actual offset barracks roof and stops at the construction clip', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 2 });
    const rng = new Rng(3);
    const fires = new BuildingFires(world, new Puffs(100, rng), new Puffs(100, rng), rng);
    const b = building(world, 'barracks', 100, 100);
    b.rot = 0.91;
    const model = buildModel('barracks', PLAYERS[0]!.nation, 1);
    const mesh = new THREE.Mesh(model.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    mesh.position.set(b.x, standLevel(world.map, b), b.z);
    mesh.rotation.y = b.rot;
    mesh.updateMatrixWorld();
    addFire(world, b, 1, 1);
    fires.update(0.55, 100, 100, true);
    let tops = 0;
    fires.writeFlames({
      push(kind, x, y, z) {
        if (kind !== KIND_TONGUE || tops >= 5) return;
        const hit = new THREE.Raycaster(new THREE.Vector3(x, 70, z), new THREE.Vector3(0, -1, 0)).intersectObject(mesh)[0]!;
        expect(y).toBeCloseTo(hit.point.y, 2);
        expect(y - mesh.position.y).toBeGreaterThan(2);
        tops++;
      },
    }, 100, 30, 100, 0);
    expect(tops).toBe(5);
    b.state = 'site';
    b.progress = 0;
    fires.update(0.55, 100, 100, true);
    fires.writeFlames({
      push(kind, _x, y) {
        if (kind === KIND_TONGUE) expect(y).toBeLessThanOrEqual(mesh.position.y + 0.121);
      },
    }, 100, 30, 100, 0);
    mesh.material.dispose();
    model.geometry.dispose();
  });

  it('a growing fire shows more tongues, chars its building, and the shader clip carries it', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 2 });
    const rng = new Rng(3);
    const fires = new BuildingFires(world, new Puffs(4000, rng), new Puffs(4000, rng), rng);
    const hall = building(world, 'town_hall', 120, 200);
    expect(fireClipOf(world, hall.id)).toBe(NO_CLIP);
    addFire(world, hall, 0.1, 1);
    fires.update(0.6, 100, 200, true);
    expect(fires.count).toBe(1);
    const small = fires.tonguesAt(0);
    addFire(world, hall, 1, 1);
    fires.update(0.6, 100, 200, true);
    expect(fires.tonguesAt(0)).toBeGreaterThan(small);
    const marks = fireMarksOf(world);
    expect(marks.char.get(hall.id)!).toBeGreaterThan(0);
    expect(marks.heat.get(hall.id)!).toBeGreaterThan(0.9);
    expect(fireClipOf(world, hall.id)).toBeGreaterThan(NO_CLIP);
    const sink = new Counter();
    fires.writeFlames(sink, 120, 60, 240, 0);
    expect(sink.n[KIND_TONGUE]).toBe(fires.tonguesAt(0));
    expect(sink.n[KIND_GROUND]).toBe(1);
    expect(sink.n[KIND_HAZE]).toBe(1);
    expect(sink.n[KIND_BED]).toBe(1);
    // Far from the camera: fewer tongues.
    const far = new Counter();
    fires.writeFlames(far, 120, 400, 200, 0);
    expect(far.n[KIND_TONGUE]).toBeLessThan(sink.n[KIND_TONGUE]!);
    // Strategic zoom: no tongues or ground glow, a faint haze stays.
    const map = new Counter();
    fires.writeFlames(map, 120, 60, 240, 0.8);
    expect(map.n[KIND_TONGUE]).toBe(0);
    expect(map.n[KIND_GROUND]).toBe(0);
    expect(map.n[KIND_BED]).toBe(0);
    expect(map.n[KIND_HAZE]).toBe(1);
  });

  it('a fire put out or a building burned down smoulders with thin smoke; the char stays', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 2 });
    const rng = new Rng(3);
    const fires = new BuildingFires(world, new Puffs(4000, rng), new Puffs(4000, rng), rng);
    const smoke = fires.column;
    const hall = building(world, 'town_hall', 120, 200);
    const house = building(world, 'house', 160, 200);
    addFire(world, hall, 1, 1);
    addFire(world, house, 1, 1);
    for (let k = 0; k < 40; k++) fires.update(0.25, 140, 200, true);
    expect(fires.count).toBe(2);
    const charred = fireMarksOf(world).char.get(hall.id)!;
    expect(charred).toBeGreaterThan(0);
    // The house burns down; the hall's fire is put out.
    house.state = 'razed';
    hall.integrity = hall.maxIntegrity * 0.7;
    douseFire(world, hall, 1e6);
    fires.update(0.6, 140, 200, true);
    expect(fires.count).toBe(0);
    expect(fires.smoulders).toBe(2);
    expect(fireMarksOf(world).char.get(hall.id)).toBe(charred);
    smoke.clear();
    for (let k = 0; k < 20; k++) fires.update(0.25, 140, 200, true);
    expect(smoke.count).toBeGreaterThan(0);
    // The ruin's ashes glow on a while.
    expect(fireMarksOf(world).heat.get(house.id) ?? 0).toBeGreaterThan(0);
    for (let k = 0; k < 400; k++) fires.update(0.25, 140, 200, true);
    expect(fires.smoulders).toBe(0);
  });

  it('a dozen big fires stay inside the flame and particle budgets', () => {
    const world = new World(flatMap(600), { players: PLAYERS, seed: 2 });
    const rng = new Rng(3);
    const glow = new Puffs(640, rng);
    const fires = new BuildingFires(world, new Puffs(1600, rng), glow, rng);
    const smoke = fires.column;
    for (let i = 0; i < 16; i++) addFire(world, building(world, 'town_hall', 150 + (i % 4) * 30, 150 + Math.floor(i / 4) * 30), 1, 1);
    const sink = new Counter();
    let most = 0;
    for (let f = 0; f < 600; f++) {
      fires.update(1 / 60, 195, 195, true);
      glow.update(1 / 60);
      sink.n = [0, 0, 0, 0];
      fires.writeFlames(sink, 195, 80, 260, 0);
      most = Math.max(most, sink.total);
    }
    expect(fires.count).toBe(MAX_BURNING);
    expect(most).toBeLessThanOrEqual(BUILDING_FLAME_CAP);
    // Ten seconds in: the smoke columns of twelve full fires fit their own pool, the embers the siege glow pool.
    expect(smoke.count).toBeLessThan(COLUMN_CAP);
    expect(smoke.count).toBeGreaterThan(400);
    expect(glow.count).toBeLessThan(500);
  });
});

describe('fire patches and razing fires', () => {
  it('show tongues once a flame layer draws them, and stop their flame puffs', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 2 });
    const rng = new Rng(3);
    const glow = new Puffs(4000, rng);
    const em = new Emitters(world, new Puffs(4000, rng), glow, rng);
    em.fire(200, 200, 2, 6, 1);
    em.raze(220, 4, 200, 6, 6);
    em.update(0.5, 200, 200, true);
    const sink = new Counter();
    em.writeFlames(sink, 200, 60, 240, 0);
    expect(sink.n[KIND_TONGUE]).toBeGreaterThan(2);
    expect(sink.n[KIND_GROUND]).toBe(2);
    expect(sink.total).toBeLessThanOrEqual(EMITTER_FLAME_CAP);
    // From now on the tongues are the flames: only embers go to the glow pool.
    glow.clear();
    em.update(1, 200, 200, true);
    const withTongues = glow.count;
    const glow2 = new Puffs(4000, rng);
    const em2 = new Emitters(world, new Puffs(4000, rng), glow2, rng);
    em2.fire(200, 200, 2, 6, 1);
    em2.raze(220, 4, 200, 6, 6);
    em2.update(0.5, 200, 200, true);
    glow2.clear();
    em2.update(1, 200, 200, true);
    expect(withTongues).toBeLessThan(glow2.count);
    // Strategic zoom: no tongues.
    const map = new Counter();
    em.writeFlames(map, 200, 60, 240, 0.9);
    expect(map.total).toBe(0);
  });
});

describe('flame flipbook', () => {
  const data = makeFlameFrames();
  const W = FLAME_FRAMES * FLAME_W;
  const at = (f: number, i: number, j: number, c: number): number => data[(j * W + f * FLAME_W + i) * 4 + c]!;

  it('is soft: coverage is 0 on every edge of every frame and rises gently inward', () => {
    expect(data.length).toBe(W * FLAME_H * 4);
    for (let f = 0; f < FLAME_FRAMES; f++) {
      for (let i = 0; i < FLAME_W; i++) {
        expect(at(f, i, 0, 3)).toBe(0);
        expect(at(f, i, FLAME_H - 1, 3)).toBe(0);
        expect(at(f, i, 0, 0)).toBe(0);
        expect(at(f, i, FLAME_H - 1, 0)).toBe(0);
      }
      for (let j = 0; j < FLAME_H; j++) {
        expect(at(f, 0, j, 3)).toBe(0);
        expect(at(f, FLAME_W - 1, j, 3)).toBe(0);
        // Never a hard side: one texel in from the edge is still nearly clear.
        expect(at(f, 1, j, 3)).toBeLessThan(40);
        expect(at(f, FLAME_W - 2, j, 3)).toBeLessThan(40);
      }
      // No hard silhouette anywhere: neighbouring texels never jump from clear to solid.
      for (let j = 1; j < FLAME_H; j++) {
        for (let i = 1; i < FLAME_W; i++) {
          expect(Math.abs(at(f, i, j, 3) - at(f, i - 1, j, 3))).toBeLessThan(160);
          expect(Math.abs(at(f, i, j, 3) - at(f, i, j - 1, 3))).toBeLessThan(160);
        }
      }
    }
  });

  it('is a flame: solid low in the middle, thinning and breaking up at the top, white only in a small core', () => {
    let low = 0;
    let high = 0;
    let lit = 0;
    let white = 0;
    let solid = 0;
    for (let f = 0; f < FLAME_FRAMES; f++) {
      for (let j = 0; j < FLAME_H; j++) {
        for (let i = 0; i < FLAME_W; i++) {
          const a = at(f, i, j, 3);
          const h = at(f, i, j, 0);
          if (j < FLAME_H * 0.4) low += a;
          else if (j > FLAME_H * 0.6) high += a;
          if (a > 10) lit++;
          if (a > 10 && h > 0.9 * 255) white++;
          if (a > 240) solid++;
        }
      }
    }
    expect(low).toBeGreaterThan(high * 1.5);
    expect(high).toBeGreaterThan(0);
    expect(solid).toBeGreaterThan(0);
    // The white-yellow end of the ramp is a small core, not the whole tongue.
    expect(white / lit).toBeLessThan(0.08);
  });

  it('moves: frames differ, and the loop runs on from the last frame to the first without a jump', () => {
    const diff = (f0: number, f1: number): number => {
      let d = 0;
      for (let j = 0; j < FLAME_H; j++) for (let i = 0; i < FLAME_W; i++) d += Math.abs(at(f0, i, j, 3) - at(f1, i, j, 3));
      return d;
    };
    let sum = 0;
    for (let f = 0; f + 1 < FLAME_FRAMES; f++) {
      const d = diff(f, f + 1);
      expect(d).toBeGreaterThan(0);
      sum += d;
    }
    const mean = sum / (FLAME_FRAMES - 1);
    expect(diff(FLAME_FRAMES - 1, 0)).toBeLessThan(mean * 2);
    expect(diff(0, FLAME_FRAMES / 2)).toBeGreaterThan(mean);
  });

  it('the flame layer draws that flipbook, soft-edged, blended without writing depth', () => {
    const scene = new THREE.Scene();
    const layer = new FlameLayer(scene, 8, 6.5);
    const img = layer.texture.image as { data: Uint8Array; width: number; height: number };
    expect(img.width).toBe(W);
    expect(img.height).toBe(FLAME_H);
    for (let x = 0; x < img.width; x++) {
      expect(img.data[x * 4 + 3]).toBe(0);
      expect(img.data[((FLAME_H - 1) * W + x) * 4 + 3]).toBe(0);
    }
    const m = layer.material;
    expect(m.transparent).toBe(true);
    expect(m.depthWrite).toBe(false);
    expect(m.blending).toBe(THREE.CustomBlending);
    expect(m.blendSrc).toBe(THREE.OneFactor);
    expect(m.blendDst).toBe(THREE.OneMinusSrcAlphaFactor);
    expect(m.uniforms.uMap!.value).toBe(layer.texture);
    expect(m.fragmentShader).toContain('texture2D(uMap');
    // The animation clock reaches the shader.
    layer.begin(3.25);
    expect(m.uniforms.uTime!.value).toBeCloseTo(3.25);
    layer.push(KIND_TONGUE, 0, 0, 0, 1, 2, 0.5, 1);
    layer.push(KIND_TONGUE, 0, 0, 0, 1, 2, 0.5, 0);
    layer.end();
    expect(layer.count).toBe(1);
    expect(layer.mesh.visible).toBe(true);
    layer.dispose();
    expect(scene.children.length).toBe(0);
  });
});
