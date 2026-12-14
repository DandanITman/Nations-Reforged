// Fort renderer (docs/TECH.md 23.4 and 23.5): rings of pieces drawn instanced with joints, damage
// states, razed foundations and sites, upgrades rippling out, strategic wall lines, selection
// outlines, the viewer filter for traps and concealed buildings, traps on their hosts, the Fortify and
// trap ghosts, and the draw call budget for 200 pieces. Runs three.js without a GPU.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BUILDINGS } from '../../src/data/buildings';
import { BuildingRenderer } from '../../src/render/buildings/BuildingRenderer';
import { FIRE_STRIDE, FireSurfaces } from '../../src/render/effects/fireSurface';
import { gateHeightOf } from '../../src/render/forts/look';
import { Variant } from '../../src/render/forts/models';
import { structureDefaults } from '../../src/sim/structures';
import type { Building } from '../../src/sim/types';
import type { World } from '../../src/sim/World';
import { addRing, addTrap, makePlan, makeWorld, SIZE } from './fortsFixtures';

/** A camera high above the map centre that sees all of it. */
function overview(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(60, 1, 0.5, 4000);
  cam.position.set(SIZE / 2, 700, SIZE / 2 + 1);
  cam.lookAt(SIZE / 2, 0, SIZE / 2);
  cam.updateMatrixWorld();
  return cam;
}

/** Let every player see everything (a stand-in for the vision module). */
function seeAll(world: World): void {
  Object.assign(world.vision, { visible: () => true, explored: () => true, buildingSeen: () => true, squadVisible: () => true });
}

function addFort(world: World, type: 'siege_fort' | 'watch_fort', owner: number, x: number, z: number, concealed = false): Building {
  const def = BUILDINGS[type];
  const b: Building = {
    id: world.newBuildingId(),
    type,
    owner,
    city: -1,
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
    era: 2,
    ...structureDefaults(type),
  };
  b.concealed = concealed;
  world.addBuilding(b);
  return b;
}

describe('FortRenderer', () => {
  it('anchors fire to the sloping wall mesh with no extra piece builds', () => {
    const world = makeWorld();
    const map = world.map;
    for (let i = 0; i < map.heights.length; i++) map.heights[i] = 4 + (i % map.hw) * 0.4;
    const ring = addRing(world, 0, 'japan', 2, 200, 200, 30, true, true, 1);
    const wall = ring.find((b) => b.type === 'wall' && Math.abs(Math.cos(b.rot)) > 0.9)!;
    const r = new BuildingRenderer(new THREE.Scene(), world);
    r.sync(0, 1 / 60, overview(), 0);
    const built = r.fortRenderer.cache.built;
    const piece = r.fortRenderer.placedPiece(wall.id)!;
    const mesh = new THREE.Mesh(piece.model!.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    mesh.matrixWorld.fromArray(piece.mat);
    const points = new Float32Array(FIRE_STRIDE);
    new FireSurfaces(world).place(wall, points, 0);
    let hits = 0;
    for (let i = 0; i < FIRE_STRIDE; i += 3) {
      const origin = new THREE.Vector3(points[i]!, 120, points[i + 2]!);
      const hit = new THREE.Raycaster(origin, new THREE.Vector3(0, -1, 0)).intersectObject(mesh)[0];
      if (hit && Math.abs(points[i + 1]! - hit.point.y) < 0.06) hits++;
    }
    expect(hits).toBeGreaterThanOrEqual(12);
    expect(r.fortRenderer.cache.built).toBe(built);
    mesh.material.dispose();
    r.dispose();
  });

  it('distinguishes late cannon batteries from the gun posts between them', () => {
    const world = makeWorld();
    const towers = addRing(world, 0, 'japan', 3, 200, 200, 30, true, true, 1).filter((p) => p.type === 'tower');
    towers[1]!.fort!.weapon = 'guns';
    const r = new BuildingRenderer(new THREE.Scene(), world);
    r.sync(0, 1 / 60, overview(), 0);
    const models = towers.map((b) => r.fortRenderer.pieceInfo(b.id)!.model!);
    expect(models[1]!.geometry).not.toBe(models[0]!.geometry);
    expect(models[0]!.geometry).toBe(models[2]!.geometry);
    expect(models[1]!.triangles).toBeLessThan(500);
    r.dispose();
  });

  it('draws a ring of walls, gate and towers, and joints only on bends without towers', () => {
    const world = makeWorld();
    const ring = addRing(world, 0, 'japan', 2, 200, 200, 30, true, true, 1);
    const open = addRing(world, 1, 'england', 2, 400, 400, 25, false, false, 2);
    const r = new BuildingRenderer(new THREE.Scene(), world);
    r.sync(0, 1 / 60, overview(), 0);
    const forts = r.fortRenderer;
    expect(forts.jointCount).toBe(4);
    expect(forts.drawnPieces).toBe(ring.length + open.length + 4);
    expect(r.drawnModels).toBe(ring.length + open.length + 4);
    for (const b of ring) expect(r.displayedEra(b.id)).toBe(2);
    r.dispose();
  });

  it('keeps 200 pieces within the draw call budget, with damage, sites and ruins mixed in', () => {
    const world = makeWorld();
    const pieces: Building[] = [];
    // Rings of one style until 200 pieces.
    for (let k = 0; pieces.length < 200; k++) pieces.push(...addRing(world, 0, 'egypt', 2, 90 + (k % 4) * 120, 90 + Math.floor(k / 4) * 120, 40, true, true, k + 1));
    pieces.length = Math.min(pieces.length, 220);
    pieces.forEach((b, i) => {
      if (i % 10 === 3) {
        b.state = 'site';
        b.progress = 30;
      } else if (i % 20 === 7) b.state = 'razed';
      else if (i % 5 === 1) b.integrity = b.maxIntegrity * 0.55;
      else if (i % 7 === 2) b.integrity = b.maxIntegrity * 0.3;
    });
    const r = new BuildingRenderer(new THREE.Scene(), world);
    const cam = overview();
    r.sync(0, 1 / 60, cam, 0);
    r.sync(0, 1 / 60, cam, 0);
    expect(r.drawnModels).toBeGreaterThanOrEqual(world.buildings.length);
    // Walls by length bucket x 3 damage levels, gates and towers x 3, sites, ruins and joints:
    // a few dozen draws for 200 pieces (TECH 23.5).
    expect(r.fortRenderer.drawCalls).toBeLessThan(40);
    expect(r.drawCalls).toBeLessThan(44);
    // Steady state builds nothing new.
    const built = r.fortRenderer.cache.built;
    for (let k = 0; k < 5; k++) r.sync(0, 1 / 60, cam, 0);
    expect(r.fortRenderer.cache.built).toBe(built);
    r.dispose();
  });

  it('shows damage levels, razed foundations and rising sites', () => {
    const world = makeWorld();
    const [wall] = addRing(world, 0, 'england', 2, 300, 300, 30, true, true, 1).filter((b) => b.type === 'wall');
    const w = wall!;
    const r = new BuildingRenderer(new THREE.Scene(), world);
    const cam = overview();
    const step = (n = 1): void => {
      for (let k = 0; k < n; k++) r.sync(0, 1 / 30, cam, 0);
    };
    step();
    const forts = r.fortRenderer;
    expect(forts.pieceInfo(w.id)!.model!.variant).toBe(Variant.Whole);
    w.integrity = w.maxIntegrity * 0.65;
    step();
    expect(forts.pieceInfo(w.id)!.damage).toBe(1);
    expect(forts.pieceInfo(w.id)!.model!.variant).toBe(Variant.Cracked);
    w.integrity = w.maxIntegrity * 0.35;
    step();
    expect(forts.pieceInfo(w.id)!.model!.variant).toBe(Variant.Broken);
    w.state = 'razed';
    w.integrity = 0;
    step();
    expect(forts.pieceInfo(w.id)!.model!.variant).toBe(Variant.Ruin);
    // Rebuild: the foundation becomes a site that rises with progress, then a whole wall.
    w.state = 'site';
    w.progress = 0;
    w.integrity = w.maxIntegrity;
    step();
    expect(forts.pieceInfo(w.id)!.model!.variant).toBe(Variant.Site);
    w.progress = 100;
    w.state = 'done';
    step(10);
    expect(forts.pieceInfo(w.id)!.model!.variant).toBe(Variant.Whole);
    r.dispose();
  });

  it('upgrades ripple out from the ring centre with a moment of scaffolding', () => {
    const world = makeWorld();
    const ring = addRing(world, 1, 'england', 1, 300, 300, 40, true, true, 1);
    const r = new BuildingRenderer(new THREE.Scene(), world);
    const cam = overview();
    r.sync(0, 1 / 60, cam, 0);
    for (const b of ring) {
      b.fort!.era = 2;
      b.fort!.material = 'stone';
      b.fort!.height = b.type === 'tower' ? 13 : b.type === 'gate' ? gateHeightOf(8) : 8;
      b.era = 2;
    }
    r.sync(0, 0.05, cam, 0);
    // Nothing swaps at once: pieces about 40 m out wait for the ripple (45 m/s).
    expect(ring.every((b) => r.displayedEra(b.id) === 1)).toBe(true);
    let scaffold = false;
    for (let k = 0; k < 40; k++) {
      r.sync(0, 0.05, cam, 0);
      for (const b of ring) if (r.fortRenderer.pieceInfo(b.id)!.model?.variant === Variant.Site) scaffold = true;
    }
    expect(scaffold).toBe(true);
    expect(ring.every((b) => r.displayedEra(b.id) === 2)).toBe(true);
    for (let k = 0; k < 60; k++) r.sync(0, 0.05, cam, 0);
    expect(ring.every((b) => r.fortRenderer.pieceInfo(b.id)!.model?.variant === Variant.Whole)).toBe(true);
    r.dispose();
  });

  it('keeps the old height until the ripple swaps a piece, and refreshes joints without a relayout', () => {
    const world = makeWorld();
    // An open ring (no towers): its corners get joints.
    const ring = addRing(world, 1, 'england', 1, 300, 300, 40, false, false, 1);
    const scene = new THREE.Scene();
    const r = new BuildingRenderer(scene, world);
    const cam = overview();
    r.sync(0, 1 / 60, cam, 0);
    const forts = r.fortRenderer;
    expect(forts.jointCount).toBe(4);
    for (const b of ring) {
      b.fort!.era = 2;
      b.fort!.material = 'stone';
      b.fort!.height = 8;
      b.era = 2;
    }
    r.sync(0, 0.02, cam, 0);
    // Still the era 1 ringwork at its own 3 m height: no instance is stretched toward the new 8 m.
    const scales = (prefix: string, axis: 'y' | 'z'): number[] => {
      const out: number[] = [];
      scene.traverse((o) => {
        const m = o as THREE.InstancedMesh;
        if (!o.name.startsWith(prefix) || !m.visible) return;
        const a = m.instanceMatrix.array;
        for (let i = 0; i < m.count; i++) out.push(axis === 'y' ? a[i * 16 + 5]! : Math.hypot(a[i * 16 + 8]!, a[i * 16 + 10]!));
      });
      return out;
    };
    const scalesY = (prefix: string): number[] => scales(prefix, 'y');
    const before = scalesY('forts:piece:wall:england:1:');
    expect(before.length).toBe(ring.length);
    for (const sy of before) expect(sy).toBeCloseTo(1, 3);
    for (let k = 0; k < 120; k++) r.sync(0, 0.05, cam, 0);
    expect(ring.every((b) => r.displayedEra(b.id) === 2)).toBe(true);
    // The swapped walls stand at the new height on the era 2 models; the joints follow the new style.
    const after = scalesY('forts:piece:wall:england:2:');
    expect(after.length).toBe(ring.length);
    for (const sy of after) expect(sy).toBeCloseTo(1, 3);
    // They keep the 4 m ringwork footprint, drawn at most 1.35 x the stone curtain's 2.8 m (not bloated).
    for (const sz of scales('forts:piece:wall:england:2:', 'z')) expect(sz).toBeLessThan(1.351);
    expect(forts.jointCount).toBe(4);
    expect(scalesY('forts:piece:joint:england:2:').length).toBe(4);
    expect(scalesY('forts:piece:joint:england:1:').length).toBe(0);
    r.dispose();
  });

  it('starts a rebuilt foundation low instead of shrinking it from full height', () => {
    const world = makeWorld();
    // Player 2 is Egypt.
    const [wall] = addRing(world, 2, 'egypt', 2, 300, 300, 30, true, true, 1).filter((b) => b.type === 'wall');
    const w = wall!;
    const scene = new THREE.Scene();
    const r = new BuildingRenderer(scene, world);
    const cam = overview();
    r.sync(0, 1 / 60, cam, 0);
    w.state = 'razed';
    w.integrity = 0;
    r.sync(0, 1 / 60, cam, 0);
    // Rebuild: a site at progress 0.
    w.state = 'site';
    w.progress = 0;
    r.sync(0, 1 / 60, cam, 0);
    let clip = Infinity;
    scene.traverse((o) => {
      const m = o as THREE.InstancedMesh;
      if (!o.name.startsWith('forts:piece:wall:egypt:2:') || !o.name.endsWith(`:${Variant.Site}`) || !m.visible) return;
      clip = (m.geometry.getAttribute('iData').array as Float32Array)[3]!;
    });
    expect(clip).toBeLessThan(0.5);
    r.dispose();
  });

  it('draws pieces as wall lines in strategic zoom and outlines selected pieces as their rectangle', () => {
    const world = makeWorld();
    const ring = addRing(world, 0, 'egypt', 3, 300, 300, 30, true, true, 1);
    const scene = new THREE.Scene();
    const r = new BuildingRenderer(scene, world);
    const cam = overview();
    r.sync(0, 1 / 60, cam, 1);
    expect(r.drawnModels).toBe(0);
    const blocks = scene.getObjectByName('building-blocks') as THREE.InstancedMesh;
    expect(blocks.visible).toBe(true);
    expect(blocks.count).toBe(ring.length);
    r.setSelected([ring[0]!.id, ring[ring.length - 1]!.id]);
    r.sync(0, 1 / 60, cam, 0);
    const outline = scene.getObjectByName('building-outline') as THREE.InstancedMesh;
    expect(outline.visible).toBe(true);
    expect(outline.count).toBeGreaterThan(8);
    // Removing a selected piece refreshes the outline.
    const before = outline.count;
    world.removeBuilding(ring[0]!.id);
    r.sync(0, 1 / 60, cam, 0);
    expect(outline.count).toBeLessThan(before);
    r.dispose();
  });

  it('hides other players unseen traps and concealed buildings from the viewer', () => {
    const world = makeWorld();
    const ring = addRing(world, 1, 'england', 2, 300, 300, 30, true, true, 1);
    const tower = ring.find((b) => b.type === 'tower')!;
    const gate = ring.find((b) => b.type === 'gate')!;
    addTrap(world, 'spike_pit', 1, 250, 250);
    const seen = addTrap(world, 'caltrops', 1, 260, 250);
    addTrap(world, 'bamboo_stakes', 0, 270, 250);
    const onTower = addTrap(world, 'fire_pots', 1, tower.x, tower.z, tower.id);
    addTrap(world, 'hot_oil', 1, gate.x, gate.z, gate.id, 'spent');
    addTrap(world, 'drawbridge_drop', 1, gate.x, gate.z, gate.id, 'arming');
    const castle = addFort(world, 'siege_fort', 1, 420, 420, true);
    // Player 0 sees the whole map here (the fog filter has its own tests in fortsFog.test.ts).
    seeAll(world);
    const r = new BuildingRenderer(new THREE.Scene(), world);
    const cam = overview();
    const forts = r.fortRenderer;
    // No viewer: everything.
    r.sync(0, 1 / 60, cam, 0);
    expect(forts.drawnTraps).toBe(6);
    const all = r.drawnModels;
    // Player 0 sees only their own trap and the castle stays hidden.
    r.setViewer(0);
    r.sync(0, 1 / 60, cam, 0);
    expect(forts.drawnTraps).toBe(1);
    expect(r.drawnModels).toBe(all - 1);
    // A trap player 0 has seen shows; so does the castle once revealed.
    seen.seenBy |= 1 << 0;
    castle.concealed = false;
    r.sync(0, 1 / 60, cam, 0);
    expect(forts.drawnTraps).toBe(2);
    expect(r.drawnModels).toBe(all);
    // The owner sees all five of their traps (not player 0's); a razed host drops its trap from view.
    r.setViewer(1);
    r.sync(0, 1 / 60, cam, 0);
    expect(forts.drawnTraps).toBe(5);
    tower.state = 'razed';
    r.sync(0, 1 / 60, cam, 0);
    expect(forts.drawnTraps).toBe(4);
    expect(onTower.host).toBe(tower.id);
    r.dispose();
  });

  it('puts tower and gate traps on their host', () => {
    const world = makeWorld();
    const ring = addRing(world, 0, 'japan', 2, 300, 300, 30, true, true, 1);
    const tower = ring.find((b) => b.type === 'tower')!;
    addTrap(world, 'rock_drop', 0, tower.x, tower.z, tower.id);
    const scene = new THREE.Scene();
    const r = new BuildingRenderer(scene, world);
    r.sync(0, 1 / 60, overview(), 0);
    let mesh: THREE.InstancedMesh | undefined;
    scene.traverse((o) => {
      if (o.name.startsWith('traps:') && (o as THREE.InstancedMesh).visible) mesh = o as THREE.InstancedMesh;
    });
    expect(mesh).toBeDefined();
    const y = mesh!.instanceMatrix.array[13]!;
    // On the yagura's stone base, well above the ground (5 m on the test map).
    expect(y).toBeGreaterThan(5 + 2.5);
    r.dispose();
  });

  it('shows and hides the Fortify and trap ghosts', () => {
    const world = makeWorld();
    const scene = new THREE.Scene();
    const r = new BuildingRenderer(scene, world);
    const forts = r.fortRenderer;
    const plan = makePlan(0, 'japan', 2, 300, 300, 30);
    expect(() => r.setFortGhost(plan, true)).not.toThrow();
    expect(forts.ghostVisible).toBe(true);
    expect(forts.ghostInstances).toBe(plan.pieces.length);
    expect(() => r.setFortGhost(plan, false)).not.toThrow();
    // Every nation and era builds its ghost.
    for (const era of [1, 3, 4]) expect(() => r.setFortGhost(makePlan(1, 'england', era, 300, 300, 25), true)).not.toThrow();
    r.setFortGhost(null, false);
    expect(forts.ghostInstances).toBe(0);
    expect(forts.ghostVisible).toBe(false);
    r.setViewer(0);
    expect(() => r.setTrapGhost('powder_kegs', 310, 320, true)).not.toThrow();
    expect(() => r.setTrapGhost('powder_kegs', 312, 320, false)).not.toThrow();
    expect(forts.ghostVisible).toBe(true);
    const ring = scene.getObjectByName('trap-ghost-ring') as THREE.InstancedMesh;
    expect(ring.visible).toBe(true);
    expect(ring.count).toBeGreaterThan(12);
    r.setTrapGhost(null, 0, 0, false);
    expect(ring.visible).toBe(false);
    expect(forts.ghostVisible).toBe(false);
    // A tower trap over an own tower stands on its deck.
    const tower = addRing(world, 0, 'japan', 2, 200, 200, 30, true, true, 1).find((b) => b.type === 'tower')!;
    r.sync(0, 1 / 60, overview(), 0);
    r.setTrapGhost('rock_drop', tower.x, tower.z, true);
    expect(scene.getObjectByName('trap-ghost')!.position.y).toBeGreaterThan(5 + 2.5);
    r.setTrapGhost('rock_drop', 100, 100, true);
    expect(scene.getObjectByName('trap-ghost')!.position.y).toBeCloseTo(5);
    // Never on another player's tower: the ghost stays on the ground there.
    const enemy = addRing(world, 1, 'england', 2, 420, 420, 30, true, true, 2).find((b) => b.type === 'tower')!;
    r.sync(0, 1 / 60, overview(), 0);
    r.setTrapGhost('rock_drop', enemy.x, enemy.z, false);
    expect(scene.getObjectByName('trap-ghost')!.position.y).toBeCloseTo(5);
    r.dispose();
    expect(scene.getObjectByName('buildings')).toBeUndefined();
  });

  it('draws standalone forts at their own footprint', () => {
    const world = makeWorld();
    const fort = addFort(world, 'watch_fort', 0, 300, 300);
    fort.w = 9;
    fort.d = 9;
    const scene = new THREE.Scene();
    const r = new BuildingRenderer(scene, world);
    r.sync(0, 1 / 60, overview(), 0);
    let scaled = 0;
    scene.traverse((o) => {
      const m = o as THREE.InstancedMesh;
      if (!o.name.startsWith('buildings:watch_fort') || !m.visible) return;
      scaled = Math.hypot(m.instanceMatrix.array[0]!, m.instanceMatrix.array[2]!);
    });
    expect(scaled).toBeCloseTo(9 / BUILDINGS.watch_fort.w);
    r.dispose();
  });

  it.skipIf(!process.env.PERF)('syncs 200 pieces and 60 traps in under 0.6 ms', () => {
    const world = makeWorld();
    const pieces: Building[] = [];
    for (let k = 0; pieces.length < 200; k++) pieces.push(...addRing(world, k % 3, k % 3 === 0 ? 'japan' : k % 3 === 1 ? 'england' : 'egypt', 1 + (k % 4), 90 + (k % 4) * 120, 90 + Math.floor(k / 4) * 120, 40, k % 2 === 0, true, k + 1));
    for (let i = 0; i < 60; i++) addTrap(world, i % 2 === 0 ? 'spike_pit' : 'caltrops', i % 3, 60 + (i % 10) * 45, 60 + Math.floor(i / 10) * 70);
    const r = new BuildingRenderer(new THREE.Scene(), world);
    r.setViewer(0);
    const cam = overview();
    for (let k = 0; k < 120; k++) r.sync(0, 1 / 60, cam, 0.1);
    const n = 600;
    const t0 = performance.now();
    for (let k = 0; k < n; k++) r.sync(0, 1 / 60, cam, 0.1);
    const ms = (performance.now() - t0) / n;
    expect(ms).toBeLessThan(0.6);
  });
});
