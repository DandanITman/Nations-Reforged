// Townsfolk rendering (play-test round 10, src/render/units/Townsfolk.ts and visuals/townsfolk.ts):
// plain clothes with nothing in hand for every nation and kind, kids small with a bigger head; the
// unit renderer draws the families out in the city in instanced batches of their own, hides them in
// their houses and at strategic zoom, and a death leaves a body.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { localToWorld } from '../../src/core/math';
import type { NationId } from '../../src/data/nations';
import { TOWNSFOLK } from '../../src/data/townsfolk';
import { buildVisual } from '../../src/render/units/build';
import { Parts } from '../../src/render/units/visuals/types';
import { folkVisual } from '../../src/render/units/visuals/townsfolk';
import { UnitRenderer } from '../../src/render/units/UnitRenderer';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import { FM_DEAD, folkOut, townsfolkOf } from '../../src/sim/economy/townsfolk';
import { SIM_DT, World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

const NATIONS: readonly NationId[] = ['japan', 'egypt', 'england', 'rome'];

describe('townsfolk visuals', () => {
  it('every nation and kind builds, plain and cheap, with nothing in hand', () => {
    for (const n of NATIONS) {
      for (let kind = 0; kind < 4; kind++) {
        const def = folkVisual(n, kind);
        const parts = new Parts([0, 0, 0], [0, 0, 0]);
        def.build(parts);
        // No held items and no swappable tools.
        expect(parts.list.some((p) => p.carry === true || (p.group ?? 0) > 0), `${n} ${kind}`).toBe(false);
        // The player colour shows (a belt).
        expect(parts.list.some((p) => p.slot === 'player')).toBe(true);
        const built = buildVisual(def);
        expect(built.triangles).toBeGreaterThan(100);
        expect(built.triangles).toBeLessThan(1500);
        expect(built.heldR).toBeNull();
      }
    }
  });

  it('kids have a bigger head than adults (before the kid scale)', () => {
    const headTop = (kind: number): number => {
      const parts = new Parts([0, 0, 0], [0, 0, 0]);
      folkVisual('england', kind).build(parts);
      let top = 0;
      for (const p of parts.list) {
        if (p.slot !== 'skin') continue;
        p.geo.computeBoundingBox();
        const b = p.geo.boundingBox!;
        if (b.min.y > 1.45) top = Math.max(top, b.max.x - b.min.x);
      }
      return top;
    };
    expect(headTop(2)).toBeGreaterThan(headTop(0) * 1.1);
  });
});

/** Player 0's capital with three finished houses, a camera over it and a renderer. */
function scene(): { world: World; renderer: UnitRenderer; scn: THREE.Scene; frame: (strategic?: number) => void; run: (s: number) => void } {
  const map = flatMap(480);
  map.regions.push({ id: 0, name: 'W', x: 120, z: 360 }, { id: 1, name: 'E', x: 360, z: 120 });
  const world = new World(map, { players: PLAYERS.map((p) => ({ ...p, isHuman: true })), seed: 3 });
  setupSkirmishPlayer(world, 0);
  setupSkirmishPlayer(world, 1);
  const city = world.getCity(world.player(0).capital)!;
  const th = world.getBuilding(city.townHall)!;
  for (const [lx, lz] of [
    [24, 18],
    [-24, 18],
    [0, -26],
  ] as const) {
    const p = localToWorld(th, th.rot, lx, lz);
    finishBuilding(world, econOf(world), placeBuilding(world, 0, 'house', p.x, p.z, th.rot, city.id, false));
  }
  const scn = new THREE.Scene();
  const renderer = new UnitRenderer(scn, world);
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 3000);
  camera.position.set(city.x + 40, 60, city.z + 60);
  camera.lookAt(city.x, 5, city.z);
  camera.updateMatrixWorld();
  const frame = (strategic = 0): void => renderer.sync(1, 1 / 60, camera, strategic);
  const run = (s: number): void => {
    for (let t = 0; t < Math.round(s / SIM_DT); t++) {
      world.step();
      frame();
    }
  };
  return { world, renderer, scn, frame, run };
}

/** Instances drawn in the townsfolk meshes this frame. */
function drawn(scn: THREE.Scene): number {
  let n = 0;
  scn.traverse((o) => {
    if (o instanceof THREE.InstancedMesh && o.name.startsWith('units:folk_') && o.visible) n += o.count;
  });
  return n;
}

describe('townsfolk renderer', () => {
  it('draws the families out in the city, kids at the kid scale, with finite bones', () => {
    const { world, scn, run } = scene();
    run(25);
    const out = townsfolkOf(world)!.filter(folkOut).length;
    expect(out).toBeGreaterThan(3);
    expect(drawn(scn)).toBe(out);
    let kidScaled = 0;
    scn.traverse((o) => {
      if (!(o instanceof THREE.InstancedMesh) || !o.name.startsWith('units:folk_')) return;
      const m = o.instanceMatrix.array;
      for (let i = 0; i < o.count; i++) {
        const k = Math.hypot(m[i * 16]!, m[i * 16 + 2]!);
        expect(Number.isFinite(k)).toBe(true);
        if (Math.abs(k - TOWNSFOLK.kidScale) < 0.05) kidScaled++;
      }
    });
    expect(kidScaled).toBeGreaterThan(0);
  });

  it('hides those indoors and everyone at strategic zoom', () => {
    const { world, scn, run, frame } = scene();
    run(25);
    expect(drawn(scn)).toBeGreaterThan(0);
    frame(1);
    expect(drawn(scn)).toBe(0);
    frame(0);
    const city = world.getCity(world.player(0).capital)!;
    world.issue({ kind: 'ringBell', player: 0, city: city.id, on: true });
    run(25);
    expect(townsfolkOf(world)!.filter(folkOut).length).toBe(0);
    expect(drawn(scn)).toBe(0);
  });

  it('a death leaves a body', () => {
    const { world, scn, run, frame } = scene();
    run(25);
    const f = townsfolkOf(world)!.find(folkOut)!;
    const before = drawn(scn);
    // As the sim's kill does it.
    f.so.alive = false;
    f.so.diedAt = world.time;
    f.mode = FM_DEAD;
    frame();
    frame();
    // The body is drawn in the same batch (a corpse), so the count holds.
    expect(drawn(scn)).toBe(before);
  });
});
