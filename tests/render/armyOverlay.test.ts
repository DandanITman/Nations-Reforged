// Army overlay (docs/TECH.md section 24.7): dotted planned paths of the viewer's selected armies (all own
// armies in strategic zoom) and the red glow at the viewer's attack spots.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ATTACK_GLOW } from '../../src/data/alerts';
import { Selection } from '../../src/input/Selection';
import { ArmyOverlay } from '../../src/render/armies/ArmyOverlay';
import { ARMY_COLORS, armyColor } from '../../src/render/armies/armyColor';
import { groundUniformsFor } from '../../src/render/fog/groundShader';
import type { Army, AttackSpot } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

function army(world: World, owner: number, squads: number[], path: { x: number; z: number }[]): Army {
  const a: Army = {
    id: world.newArmyId(),
    owner,
    name: 'Army',
    squads,
    general: -1,
    doctrine: 'bold',
    order: { kind: 'none' } as Army['order'],
    label: 'Marching',
    path,
    reinforce: false,
    autoSkills: { rally: false, inspire: false, forcedMarch: false },
    strength0: 0,
  };
  world.addArmy(a);
  for (const id of squads) world.getSquad(id)!.army = a.id;
  return a;
}

function setup() {
  const world = new World(flatMap(400), { players: PLAYERS, seed: 5 });
  const s1 = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 60 }, 0);
  const s2 = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 80, z: 60 }, 0);
  const s3 = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 300 }, 0);
  const e1 = world.spawnSquad(1, 'en_billman', { x: 300, z: 300 }, 0);
  const first = army(world, 0, [s1.id, s2.id], [{ x: 70, z: 60 }, { x: 200, z: 60 }, { x: 200, z: 200 }]);
  const second = army(world, 0, [s3.id], [{ x: 60, z: 300 }, { x: 160, z: 300 }]);
  const enemy = army(world, 1, [e1.id], [{ x: 300, z: 300 }, { x: 100, z: 100 }]);
  const scene = new THREE.Scene();
  const overlay = new ArmyOverlay(scene, world, 0);
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 3000);
  camera.position.set(130, 40, 0);
  camera.lookAt(130, 0, 100);
  camera.updateMatrixWorld();
  overlay.setCamera(camera);
  const selection = new Selection();
  const mesh = scene.getObjectByName('army-paths') as THREE.InstancedMesh;
  const run = (frames: number, st = 0, dt = 1 / 60): void => {
    for (let i = 0; i < frames; i++) overlay.update(dt, selection, st);
  };
  return { world, scene, overlay, selection, mesh, run, first, second, enemy, s1, s3, e1, camera };
}

describe('army paths', () => {
  it('show for selected armies close up, and for every own army in strategic zoom', () => {
    const { overlay, selection, run, s1, e1, mesh } = setup();
    run(30);
    expect(overlay.stats.paths).toBe(0);
    expect(mesh.visible).toBe(false);

    // Selecting one squad of the army selects its path.
    selection.select([s1.id]);
    run(30);
    expect(overlay.stats.paths).toBe(1);
    expect(overlay.stats.dots).toBeGreaterThan(20);
    expect(mesh.visible).toBe(true);
    expect(mesh.count).toBe(overlay.stats.dots);

    // A selected enemy squad shows no path.
    selection.select([e1.id]);
    run(30);
    expect(overlay.stats.paths).toBe(0);

    // Strategic zoom: every own army, never the enemy's.
    selection.select([]);
    run(30, 1);
    expect(overlay.stats.paths).toBe(2);
  });

  it('lays dots along the path from the army onward, in the army colour, ending in a goal disc', () => {
    const { world, selection, run, s1, mesh, first } = setup();
    selection.select([s1.id]);
    run(30);
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const n = mesh.count;
    let minX = Infinity;
    for (let i = 0; i < n; i++) {
      mesh.getMatrixAt(i, m);
      m.decompose(p, q, s);
      // On the path: the first leg (z = 60) or the second (x = 200), on the ground.
      const onLeg = Math.abs(p.z - 60) < 0.01 || Math.abs(p.x - 200) < 0.01;
      expect(onLeg).toBe(true);
      expect(p.y).toBeGreaterThan(world.surfaceY(p.x, p.z));
      expect(p.y).toBeLessThan(world.surfaceY(p.x, p.z) + 1);
      minX = Math.min(minX, p.x);
    }
    // The dots start at the army (its centre is at x = 70), not behind it.
    expect(minX).toBeGreaterThan(69);
    // The last instance is the goal disc, bigger than a dot, at the path end.
    mesh.getMatrixAt(n - 1, m);
    m.decompose(p, q, s);
    expect(p.x).toBeCloseTo(200);
    expect(p.z).toBeCloseTo(200);
    const goal = s.x;
    mesh.getMatrixAt(n - 2, m);
    m.decompose(p, q, s);
    expect(goal).toBeGreaterThan(s.x * 1.5);
    // Army colour per instance.
    const c = new THREE.Color();
    mesh.getColorAt(3, c);
    const want = new THREE.Color(armyColor(first));
    expect(c.r).toBeCloseTo(want.r);
    expect(c.g).toBeCloseTo(want.g);
    expect(ARMY_COLORS.length).toBeGreaterThanOrEqual(9);
  });

  it('flows toward the goal and fades a path out when its army is let go', () => {
    const { selection, run, s1, mesh, overlay } = setup();
    selection.select([s1.id]);
    run(30);
    const m = new THREE.Matrix4();
    const at = (): number => {
      mesh.getMatrixAt(4, m);
      return m.elements[12]!;
    };
    const x0 = at();
    run(10);
    expect(at()).toBeGreaterThan(x0);
    selection.select([]);
    run(3);
    expect(overlay.stats.paths).toBe(1);
    run(30);
    expect(overlay.stats.paths).toBe(0);
  });

  it('writes in place: no new buffers or meshes frame to frame', () => {
    const { selection, run, s1, mesh, scene, overlay, world, first } = setup();
    selection.select([s1.id]);
    run(5, 1);
    const matrices = mesh.instanceMatrix.array;
    const colors = mesh.instanceColor!.array;
    const alpha = mesh.geometry.getAttribute('aDotAlpha').array;
    const children = scene.children.length;
    const glows = groundUniformsFor(scene).uGlows.value;
    const glow0 = glows[0];
    const spot: AttackSpot = { owner: 0, region: -1, x: 100, z: 100, first: 0, last: 0 };
    world.attackSpots.push(spot);
    for (let f = 0; f < 600; f++) {
      world.time += 1 / 60;
      spot.last = world.time;
      // The army walks along its path.
      const sq = world.getSquad(first.squads[0]!)!;
      sq.anchor.x += 0.05;
      overlay.update(1 / 60, selection, f < 300 ? 0 : 1);
    }
    expect(mesh.instanceMatrix.array).toBe(matrices);
    expect(mesh.instanceColor!.array).toBe(colors);
    expect(mesh.geometry.getAttribute('aDotAlpha').array).toBe(alpha);
    expect(scene.children.length).toBe(children);
    expect(scene.getObjectByName('army-paths')).toBe(mesh);
    expect(groundUniformsFor(scene).uGlows.value[0]).toBe(glow0);
    // 10 s of hits: the glow was a short warning and has faded (round 10b, ATTACK_GLOW.show).
    expect(overlay.stats.glows).toBe(0);
  });
});

describe('attack glow', () => {
  it('fades in, pulses while hits continue, then fades out', () => {
    const { world, scene, overlay, selection } = setup();
    const u = groundUniformsFor(scene);
    const spot: AttackSpot = { owner: 0, region: 0, x: 150, z: 120, first: 0, last: 0 };
    world.attackSpots.push(spot, { owner: 1, region: 0, x: 300, z: 300, first: 0, last: 0 });
    const frame = (hit: boolean): number => {
      world.time += 1 / 60;
      if (hit) spot.last = world.time;
      overlay.update(1 / 60, selection, 0);
      return u.uGlows.value[0]!.w;
    };
    // Only the viewer's spot glows; it fades in.
    const a = frame(true);
    expect(u.uGlowCount.value).toBe(1);
    // Packed as (x, z, radius, intensity).
    expect(u.uGlows.value[0]!.x).toBe(150);
    expect(u.uGlows.value[0]!.y).toBe(120);
    expect(u.uGlows.value[0]!.z).toBeGreaterThan(10);
    let b = 0;
    for (let i = 0; i < 20; i++) b = frame(true);
    expect(b).toBeGreaterThan(a);

    // Pulsing while hits keep coming.
    let lo = Infinity;
    let hi = 0;
    for (let i = 0; i < 180; i++) {
      const w = frame(true);
      lo = Math.min(lo, w);
      hi = Math.max(hi, w);
    }
    expect(hi - lo).toBeGreaterThan(0.25);

    // Hits stop: it still glows a little while (inside ATTACK_GLOW.show), then it is gone.
    const after: number[] = [];
    for (let i = 0; i < 60 * 2; i++) after.push(frame(false));
    expect(Math.min(...after.slice(-30))).toBeGreaterThan(0.3);
    for (let i = 0; i < 60 * (ATTACK_GLOW.hold + 1); i++) frame(false);
    expect(u.uGlowCount.value).toBe(0);
  });

  it('is a short warning: fades after ATTACK_GLOW.show in a long fight, glows again after a quiet gap', () => {
    const { world, scene, overlay, selection } = setup();
    const u = groundUniformsFor(scene);
    const spot: AttackSpot = { owner: 0, region: 0, x: 150, z: 120, first: 0, last: 0 };
    world.attackSpots.push(spot);
    const frame = (hit: boolean): number => {
      world.time += 1 / 60;
      if (hit) spot.last = world.time;
      overlay.update(1 / 60, selection, 0);
      return u.uGlowCount.value;
    };
    for (let i = 0; i < 60; i++) frame(true);
    expect(u.uGlowCount.value).toBe(1);
    // Hits keep coming past the show time: the glow fades anyway.
    for (let i = 0; i < 60 * (ATTACK_GLOW.show + 2); i++) frame(true);
    expect(u.uGlowCount.value).toBe(0);
    // A quiet gap longer than rearm, then a new hit: it glows again.
    for (let i = 0; i < 60 * (ATTACK_GLOW.rearm + 1); i++) frame(false);
    for (let i = 0; i < 30; i++) frame(true);
    expect(u.uGlowCount.value).toBe(1);
  });

  it('with more spots than slots, the most recently hit ones glow', () => {
    const { world, scene, overlay, selection } = setup();
    const u = groundUniformsFor(scene);
    const spots: AttackSpot[] = [];
    for (let i = 0; i < 12; i++) spots.push({ owner: 0, region: i, x: 20 + i * 30, z: 100, first: 0, last: 0 });
    world.attackSpots.push(...spots);
    for (let f = 0; f < 60; f++) {
      world.time += 1 / 60;
      // The last four spots are hit later than the rest, the first four not at all after the start.
      spots.forEach((s, i) => {
        if (i >= 4) s.last = world.time - (i < 8 ? 0.5 : 0);
      });
      overlay.update(1 / 60, selection, 0);
    }
    expect(u.uGlowCount.value).toBe(8);
    const xs = new Set<number>();
    for (let i = 0; i < 8; i++) xs.add(u.uGlows.value[i]!.x);
    for (let i = 4; i < 12; i++) expect(xs.has(spots[i]!.x)).toBe(true);
  });

  it('fades out (no pop) when the spot leaves the list, and follows a replaced spot', () => {
    const { world, scene, overlay, selection } = setup();
    const u = groundUniformsFor(scene);
    const spot: AttackSpot = { owner: 0, region: 0, x: 150, z: 120, first: 0, last: 0 };
    world.attackSpots.push(spot);
    const frame = (): number => {
      world.time += 1 / 60;
      for (const s of world.attackSpots) s.last = world.time;
      overlay.update(1 / 60, selection, 0);
      return u.uGlowCount.value > 0 ? u.uGlows.value[0]!.w : 0;
    };
    for (let i = 0; i < 60; i++) frame();
    const before = frame();
    // The sim swaps in a new object for the same spot: the glow carries on.
    world.attackSpots[0] = { ...spot, x: 152 };
    const after = frame();
    expect(after).toBeGreaterThan(before * 0.7);
    expect(u.uGlowCount.value).toBe(1);
    // Removed: it fades rather than vanishing.
    world.attackSpots.length = 0;
    expect(frame()).toBeGreaterThan(0.1);
    for (let i = 0; i < 120; i++) frame();
    expect(u.uGlowCount.value).toBe(0);
    overlay.dispose();
  });
});
