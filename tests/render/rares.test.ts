// Rare resource props (docs/TECH.md section 31): every kind builds finite geometry inside its site, the
// props stand on the terrain, only explored sites are drawn, a merchant's stall shows in its player
// colour while the viewer sees it, strategic markers replace the props, the gems glint, a frame
// allocates nothing and dispose frees the GPU objects. Runs three.js without a GPU, with a stand-in
// vision.

import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { RARE_KINDS, RARE_RADIUS, type RareKind } from '../../src/data/rares';
import { groundUniformsFor } from '../../src/render/fog/groundShader';
import { createUniforms } from '../../src/render/buildings/material';
import { RareBake } from '../../src/render/rares/bake';
import { buildMarkerBase, buildMarkerGem, buildRareModel, buildStallModel } from '../../src/render/rares/kit';
import { createRareMaterials } from '../../src/render/rares/material';
import { Follow, GLINT_STRIDE, ITEM_STRIDE } from '../../src/render/rares/RareMesher';
import { RareRenderer } from '../../src/render/rares/RareRenderer';
import { civOf, econOf, PHASE_WALK, PHASE_WORK } from '../../src/sim/economy/state';
import { heightAt } from '../../src/sim/map/heightfield';
import type { MapData, RareSite } from '../../src/sim/map/types';
import type { Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap } from '../sim/helpers';

const SIZE = 400;

const PLAYERS: PlayerInfo[] = [
  { id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true },
  { id: 1, name: 'B', nation: 'england', color: 0xd63a2f, isHuman: false },
  { id: 2, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true },
];

/** A map with rolling hills and the given rare sites. */
function hillMap(sites: { kind: RareKind; x: number; z: number }[]): MapData {
  const map = flatMap(SIZE);
  for (let i = 0; i < map.heights.length; i++) {
    const x = (i % map.hw) * map.heightRes;
    const z = Math.floor(i / map.hw) * map.heightRes;
    map.heights[i] = 6 + Math.sin(x * 0.07) * 2.2 + Math.cos(z * 0.05) * 1.8;
  }
  map.rares = sites.map((s, id): RareSite => ({ id, kind: s.kind, x: s.x, z: s.z }));
  return map;
}

function overview(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(60, 1, 0.5, 4000);
  cam.position.set(SIZE / 2, 500, SIZE / 2 + 1);
  cam.lookAt(SIZE / 2, 0, SIZE / 2);
  cam.updateMatrixWorld();
  return cam;
}

interface StandIn {
  explored: Set<number>;
  seeing: { x: number; z: number; r: number }[];
  bump: () => void;
}

/** A stand-in vision for player 0: explored where a site index is in `explored`, visible in the discs. */
function standIn(world: World): StandIn {
  let version = 1;
  const st: StandIn = { explored: new Set(), seeing: [], bump: () => version++ };
  const sites = world.map.rares;
  const near = (x: number, z: number): number => sites.findIndex((s) => Math.hypot(s.x - x, s.z - z) < RARE_RADIUS + 4);
  Object.assign(world.vision, {
    explored: (p: number, x: number, z: number) => p !== 0 || st.explored.has(near(x, z)),
    visible: (p: number, x: number, z: number) => p !== 0 || st.seeing.some((d) => (x - d.x) ** 2 + (z - d.z) ** 2 <= d.r * d.r),
    squadVisible: (p: number, q: { owner: number }) => p !== 0 || q.owner === 0,
    version: () => version,
  });
  return st;
}

/** A merchant of `owner` standing `r` m (the edge by default) from site `site`'s centre, at work there (the sim's work phase) unless `walking`. */
function merchant(world: World, owner: number, site: RareSite, angle: number, walking = false, r = RARE_RADIUS): Squad {
  const x = site.x + Math.sin(angle) * r;
  const z = site.z + Math.cos(angle) * r;
  const q = world.spawnSquad(owner, owner === 0 ? 'jp_merchant' : 'en_merchant', { x, z }, angle);
  q.job = { kind: 'rare', site: site.id };
  setWorking(world, q, !walking);
  return q;
}

/** Put a merchant with a rare job at work (the sim's work phase) or on its way. */
function setWorking(world: World, q: Squad, on: boolean): void {
  civOf(econOf(world), q).phase = on ? PHASE_WORK : PHASE_WALK;
}

/** Move a squad's soldiers by (dx, dz). */
function shift(q: Squad, dx: number, dz: number): void {
  for (const so of q.soldiers) {
    so.pos.x += dx;
    so.pos.z += dz;
    so.prevPos.x = so.pos.x;
    so.prevPos.z = so.pos.z;
  }
}

function meshNamed(scene: THREE.Scene, name: string): THREE.Mesh {
  const m = scene.getObjectByName(name);
  if (!(m instanceof THREE.Mesh)) throw new Error(`no mesh ${name}`);
  return m;
}

/** The colour (iData rgb) of instance i of an instanced building-material mesh. */
function instanceColor(mesh: THREE.Mesh, i: number): [number, number, number] {
  const a = mesh.geometry.getAttribute('iData').array as Float32Array;
  return [a[i * 4]!, a[i * 4 + 1]!, a[i * 4 + 2]!];
}

function linear(hex: number): [number, number, number] {
  const c = new THREE.Color().setHex(hex);
  return [c.r, c.g, c.b];
}

const SITES: { kind: RareKind; x: number; z: number }[] = [
  { kind: 'horses', x: 120, z: 120 },
  { kind: 'gems', x: 200, z: 160 },
  { kind: 'wine', x: 280, z: 240 },
];

describe('rare resource models', () => {
  it('every kind builds finite geometry inside its radius, about RARE_RADIUS across', () => {
    for (const kind of RARE_KINDS) {
      const md = buildRareModel(kind);
      expect(md.vertices).toBeGreaterThan(300);
      expect(md.vertices % 3).toBe(0);
      expect(md.triangles).toBeLessThan(2400);
      for (const arr of [md.positions, md.colors, md.info, md.items, md.glints]) for (const v of arr) expect(Number.isFinite(v)).toBe(true);
      expect(md.radius).toBeLessThanOrEqual(RARE_RADIUS);
      expect(md.radius).toBeGreaterThan(RARE_RADIUS * 0.7);
      expect(md.height).toBeGreaterThan(0.4);
      expect(md.height).toBeLessThan(4);
      let lowest = Infinity;
      for (let i = 1; i < md.positions.length; i += 3) lowest = Math.min(lowest, md.positions[i]!);
      expect(lowest).toBeGreaterThan(-0.7);
      // Items cover ordered, non-overlapping vertex ranges with known modes.
      let last = 0;
      for (let i = 0; i < md.items.length; i += ITEM_STRIDE) {
        const start = md.items[i]!;
        const end = md.items[i + 1]!;
        expect(start).toBeGreaterThanOrEqual(last);
        expect(end).toBeGreaterThan(start);
        expect(end).toBeLessThanOrEqual(md.vertices);
        expect([Follow.Point, Follow.Span, Follow.Drape]).toContain(md.items[i + 2]);
        last = end;
      }
      // Every vertex stands on the ground through an item.
      let covered = 0;
      for (let i = 0; i < md.items.length; i += ITEM_STRIDE) covered += md.items[i + 1]! - md.items[i]!;
      expect(covered).toBe(md.vertices);
    }
  });

  it('the gems carry glints at their crystal tips; the others none', () => {
    for (const kind of RARE_KINDS) {
      const md = buildRareModel(kind);
      const n = md.glints.length / GLINT_STRIDE;
      if (kind === 'gems') {
        expect(n).toBeGreaterThanOrEqual(5);
        for (let i = 0; i < md.glints.length; i += GLINT_STRIDE) {
          expect(md.glints[i + 1]!).toBeGreaterThan(0.3);
          expect(Math.hypot(md.glints[i]!, md.glints[i + 2]!)).toBeLessThan(RARE_RADIUS);
        }
      } else expect(n).toBe(0);
    }
  });

  it('the stall and the marker parts are finite, small and stand on the ground', () => {
    for (const md of [buildStallModel(), buildMarkerGem(), buildMarkerBase()]) {
      const pos = md.geometry.getAttribute('position').array as Float32Array;
      expect(pos.length).toBeGreaterThan(0);
      for (const v of pos) expect(Number.isFinite(v)).toBe(true);
      expect(md.radius).toBeLessThan(3);
      expect(md.height).toBeLessThan(3.2);
      expect(md.geometry.getAttribute('bInfo')).toBeDefined();
      md.geometry.dispose();
    }
    // The awning and the counter cloth take the player colour.
    const stall = buildStallModel();
    const info = stall.geometry.getAttribute('bInfo').array as Float32Array;
    let painted = 0;
    for (let i = 0; i < info.length; i += 3) if (info[i]! > 0.5) painted++;
    expect(painted).toBeGreaterThan(50);
    stall.geometry.dispose();
  });
});

describe('rare materials', () => {
  it('patch the Lambert shader with the building look and the scene ground fog', () => {
    const scene = new THREE.Scene();
    const ground = groundUniformsFor(scene);
    const mats = createRareMaterials(createUniforms(), ground);
    const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
    mats.main.onBeforeCompile(shader as never, null as never);
    expect(shader.vertexShader).toContain('bInfo');
    expect(shader.vertexShader).toContain('vRowGround');
    expect(shader.fragmentShader).toContain('bBayer');
    expect(shader.fragmentShader).toContain('uStrategic');
    expect(shader.fragmentShader).toContain('uFogTex');
    // The fog comes after the tint, before tone mapping.
    expect(shader.fragmentShader.indexOf('tintL')).toBeLessThan(shader.fragmentShader.indexOf('rowDim'));
    expect(shader.fragmentShader.indexOf('rowDim')).toBeLessThan(shader.fragmentShader.lastIndexOf('#include <tonemapping_fragment>'));
    expect(shader.uniforms.uFogTex).toBe(ground.uFogTex);
    expect(mats.main.customProgramCacheKey()).toContain('row-ground');
    const depth = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: THREE.ShaderLib.depth.vertexShader, fragmentShader: THREE.ShaderLib.depth.fragmentShader };
    mats.depth.onBeforeCompile(depth as never, null as never);
    expect(depth.vertexShader).toContain('bInfo');
    mats.main.dispose();
    mats.depth.dispose();
  });
});

describe('rare props on the terrain', () => {
  it('bakes each site onto the hills: items stand on the ground under them', () => {
    const map = hillMap(RARE_KINDS.map((kind, i) => ({ kind, x: 60 + i * 50, z: 80 + (i % 2) * 70 })));
    const places = map.rares.map((s, i) => ({ x: s.x, z: s.z, cos: Math.cos(i * 1.3), sin: Math.sin(i * 1.3), model: buildRareModel(s.kind) }));
    const bake = new RareBake(map, places);
    const pos = bake.geometry.getAttribute('position').array as Float32Array;
    const nor = bake.geometry.getAttribute('normal').array as Float32Array;
    for (let k = 0; k < places.length; k++) {
      const md = places[k]!.model;
      for (let v = bake.starts[k]!; v < bake.ends[k]!; v++) {
        const x = pos[v * 3]!;
        const y = pos[v * 3 + 1]!;
        const z = pos[v * 3 + 2]!;
        expect(Math.hypot(x - places[k]!.x, z - places[k]!.z)).toBeLessThanOrEqual(RARE_RADIUS + 1e-3);
        const above = y - heightAt(map, x, z);
        expect(above).toBeGreaterThan(-1);
        expect(above).toBeLessThan(md.height + 0.6);
        expect(Math.hypot(nor[v * 3]!, nor[v * 3 + 1]!, nor[v * 3 + 2]!)).toBeCloseTo(1, 4);
      }
      // Draped ground patches lie on the ground everywhere (they are lifted a few centimeters).
      const items = md.items;
      for (let i = 0; i < items.length; i += ITEM_STRIDE) {
        if (items[i + 2] !== Follow.Drape) continue;
        for (let v = items[i]!; v < items[i + 1]!; v++) {
          const w = bake.starts[k]! + v;
          const lift = pos[w * 3 + 1]! - heightAt(map, pos[w * 3]!, pos[w * 3 + 2]!);
          expect(Math.abs(lift - md.positions[v * 3 + 1]!)).toBeLessThan(1e-3);
        }
      }
    }
    // Nothing is drawn until sites are shown.
    expect(bake.drawn).toBe(0);
    const show = places.map((_, i) => i % 2 === 0);
    const n = bake.show(show);
    let want = 0;
    for (let k = 0; k < places.length; k++) if (show[k]) want += bake.ends[k]! - bake.starts[k]!;
    expect(n).toBe(want);
    expect(bake.geometry.drawRange.count).toBe(want);
    bake.dispose();
  });
});

describe('RareRenderer', () => {
  it('draws only the sites the viewer has explored, in one draw', () => {
    const world = new World(hillMap(SITES), { players: PLAYERS, seed: 3 });
    const vis = standIn(world);
    const scene = new THREE.Scene();
    const view = new RareRenderer(scene, world, 0);
    const cam = overview();
    view.sync(0, 1 / 60, cam, 0);
    expect(view.sitesShown).toBe(0);
    expect(view.propVertices).toBe(0);
    expect(view.drawCalls).toBe(0);

    vis.explored.add(0);
    vis.explored.add(2);
    vis.bump();
    view.sync(0, 1 / 60, cam, 0);
    expect(view.sitesShown).toBe(2);
    const horses = buildRareModel('horses').vertices;
    const wine = buildRareModel('wine').vertices;
    expect(view.propVertices).toBe(horses + wine);
    expect(view.drawCalls).toBe(1);
    expect(meshNamed(scene, 'rares:props').visible).toBe(true);

    vis.explored.add(1);
    vis.bump();
    view.sync(0, 1 / 60, cam, 0);
    expect(view.sitesShown).toBe(3);
    expect(view.propVertices).toBe(horses + wine + buildRareModel('gems').vertices);

    // Without a viewer everything shows.
    const all = new RareRenderer(new THREE.Scene(), world, -1);
    all.sync(0, 1 / 60, cam, 0);
    expect(all.sitesShown).toBe(3);
    all.dispose();
    view.dispose();
  });

  it('a map without rare sites draws nothing', () => {
    const world = new World(flatMap(SIZE), { players: PLAYERS, seed: 4 });
    const view = new RareRenderer(new THREE.Scene(), world, 0);
    view.sync(0, 1 / 60, overview(), 0);
    view.sync(0, 1 / 60, overview(), 1);
    expect(view.drawCalls).toBe(0);
    view.dispose();
  });

  it("shows a stall in the worker's colour while the viewer sees the site", () => {
    const world = new World(hillMap(SITES), { players: PLAYERS, seed: 5 });
    const vis = standIn(world);
    vis.explored.add(0);
    vis.explored.add(1);
    const scene = new THREE.Scene();
    const view = new RareRenderer(scene, world, 0);
    const cam = overview();
    const site = world.map.rares[0]!;
    view.sync(0, 1 / 60, cam, 0);
    expect(view.stallsDrawn).toBe(0);

    // The viewer's merchant at work, the site in sight.
    vis.seeing.push({ x: site.x, z: site.z, r: 20 });
    vis.bump();
    const q = merchant(world, 0, site, 0.8);
    view.sync(0, 1 / 60, cam, 0);
    expect(view.stallsDrawn).toBe(1);
    const stalls = meshNamed(scene, 'rares:stalls') as THREE.InstancedMesh;
    expect(stalls.count).toBe(1);
    const want = linear(PLAYERS[0]!.color);
    const got = instanceColor(stalls, 0);
    for (let k = 0; k < 3; k++) expect(got[k]).toBeCloseTo(want[k], 5);
    // The stall stands at the rim, behind its merchant, facing out.
    const m = stalls.instanceMatrix.array as Float32Array;
    const sx = m[12]!;
    const sz = m[14]!;
    const r = Math.hypot(sx - site.x, sz - site.z);
    expect(r).toBeGreaterThan(RARE_RADIUS - 0.5);
    expect(r).toBeLessThan(RARE_RADIUS + 2.6);
    expect(Math.hypot(sx - q.soldiers[0]!.pos.x, sz - q.soldiers[0]!.pos.z)).toBeLessThan(1);
    expect(m[8]! * (sx - site.x) + m[10]! * (sz - site.z)).toBeGreaterThan(0);

    // Out of sight: no stall (the site stays as explored).
    vis.seeing.length = 0;
    vis.bump();
    view.sync(0, 1 / 60, cam, 0);
    expect(view.stallsDrawn).toBe(0);
    expect(view.sitesShown).toBe(2);

    // Back in sight, but the merchant walked off: no stall.
    vis.seeing.push({ x: site.x, z: site.z, r: 20 });
    vis.bump();
    for (const so of q.soldiers) {
      so.pos.x = site.x + 40;
      so.prevPos.x = so.pos.x;
    }
    view.sync(0, 1 / 60, cam, 0);
    expect(view.stallsDrawn).toBe(0);

    // An enemy merchant on the gem site, seen: a stall in the enemy's colour.
    const gems = world.map.rares[1]!;
    vis.seeing.push({ x: gems.x, z: gems.z, r: 20 });
    vis.bump();
    merchant(world, 1, gems, 2.5);
    view.sync(0, 1 / 60, cam, 0);
    expect(view.stallsDrawn).toBe(1);
    const enemy = linear(PLAYERS[1]!.color);
    const c1 = instanceColor(stalls, 0);
    for (let k = 0; k < 3; k++) expect(c1[k]).toBeCloseTo(enemy[k], 5);
    // A merchant on an unexplored site's job shows nothing.
    merchant(world, 0, world.map.rares[2]!, 0);
    view.sync(0, 1 / 60, cam, 0);
    expect(view.stallsDrawn).toBe(1);
    view.dispose();
  });

  it('sets the stall up only once the merchant is at work, and keeps it while it stands by it', () => {
    const world = new World(hillMap(SITES), { players: PLAYERS, seed: 12 });
    const vis = standIn(world);
    vis.explored.add(0);
    const site = world.map.rares[0]!;
    vis.seeing.push({ x: site.x, z: site.z, r: 30 });
    vis.bump();
    const scene = new THREE.Scene();
    const view = new RareRenderer(scene, world, 0);
    const cam = overview();
    const stalls = meshNamed(scene, 'rares:stalls') as THREE.InstancedMesh;
    const stallAt = (): [number, number] => {
      const m = (meshNamed(scene, 'rares:stalls') as THREE.InstancedMesh).instanceMatrix.array as Float32Array;
      return [m[12]!, m[14]!];
    };

    // On its way in, already close to the site: no stall yet.
    const q = merchant(world, 0, site, 0.4, true, RARE_RADIUS + 2);
    view.sync(0, 1 / 60, cam, 0);
    expect(view.stallsDrawn).toBe(0);
    shift(q, -Math.sin(0.4) * 2, -Math.cos(0.4) * 2);
    view.sync(0, 1 / 60, cam, 0);
    expect(view.stallsDrawn).toBe(0);

    // At work: the stall stands by it.
    setWorking(world, q, true);
    view.sync(0, 1 / 60, cam, 0);
    expect(view.stallsDrawn).toBe(1);
    expect(stalls.count).toBe(1);
    const [ax, az] = stallAt();
    expect(Math.hypot(ax - q.soldiers[0]!.pos.x, az - q.soldiers[0]!.pos.z)).toBeLessThan(1);

    // A fight at the stall (out of the work phase, standing by it): the stall stays where it was.
    setWorking(world, q, false);
    shift(q, 0.4, 0.2);
    view.sync(0, 1 / 60, cam, 0);
    expect(view.stallsDrawn).toBe(1);
    const [bx, bz] = stallAt();
    expect(bx).toBe(ax);
    expect(bz).toBe(az);
    // It runs off: the stall goes, and does not come back while it is not at work.
    shift(q, 3, 0);
    view.sync(0, 1 / 60, cam, 0);
    expect(view.stallsDrawn).toBe(0);
    shift(q, -3, 0);
    view.sync(0, 1 / 60, cam, 0);
    expect(view.stallsDrawn).toBe(0);

    // At work on a spot the sim moved well out from the edge: the stall still stands by it.
    q.destroyed = true;
    const far = merchant(world, 0, site, 2.2, false, RARE_RADIUS + 6);
    view.sync(0, 1 / 60, cam, 0);
    expect(view.stallsDrawn).toBe(1);
    const [cx, cz] = stallAt();
    expect(Math.hypot(cx - far.soldiers[0]!.pos.x, cz - far.soldiers[0]!.pos.z)).toBeLessThan(1);
    expect((cx - site.x) * Math.sin(2.2) + (cz - site.z) * Math.cos(2.2)).toBeGreaterThan(RARE_RADIUS + 5);
    view.dispose();
  });

  it('strategic zoom swaps the props for markers coloured by kind and worker', () => {
    const world = new World(hillMap(SITES), { players: PLAYERS, seed: 6 });
    const vis = standIn(world);
    for (let i = 0; i < 3; i++) vis.explored.add(i);
    const site = world.map.rares[0]!;
    vis.seeing.push({ x: site.x, z: site.z, r: 20 });
    vis.bump();
    merchant(world, 0, site, 1.4);
    const scene = new THREE.Scene();
    const view = new RareRenderer(scene, world, 0);
    const cam = overview();
    view.sync(0, 1 / 60, cam, 0);
    expect(view.markersDrawn).toBe(0);
    expect(meshNamed(scene, 'rares:props').visible).toBe(true);

    view.sync(0, 1 / 60, cam, 1);
    expect(view.markersDrawn).toBe(3);
    expect(view.stallsDrawn).toBe(0);
    expect(meshNamed(scene, 'rares:props').visible).toBe(false);
    const bases = meshNamed(scene, 'rares:marker-bases');
    const worked = instanceColor(bases, 0);
    const want = linear(PLAYERS[0]!.color);
    for (let k = 0; k < 3; k++) expect(worked[k]).toBeCloseTo(want[k], 5);
    const idle = instanceColor(bases, 1);
    expect(idle[0]).not.toBeCloseTo(want[0], 2);
    expect(view.drawCalls).toBe(2);
    view.dispose();
  });

  it('the gems glint only while the viewer sees them', () => {
    const world = new World(hillMap(SITES), { players: PLAYERS, seed: 7 });
    const vis = standIn(world);
    vis.explored.add(1);
    vis.bump();
    const view = new RareRenderer(new THREE.Scene(), world, 0);
    const cam = overview();
    let max = 0;
    for (let i = 0; i < 120; i++) {
      view.sync(0, 1 / 30, cam, 0);
      max = Math.max(max, view.glintCount);
    }
    expect(max).toBe(0);
    const gems = world.map.rares[1]!;
    vis.seeing.push({ x: gems.x, z: gems.z, r: 20 });
    vis.bump();
    for (let i = 0; i < 120; i++) {
      view.sync(0, 1 / 30, cam, 0);
      max = Math.max(max, view.glintCount);
    }
    expect(max).toBeGreaterThan(0);
    view.dispose();
  });

  it('stands the props on the ground again when the sim changes the heights', () => {
    const map = hillMap(SITES);
    const world = new World(map, { players: PLAYERS, seed: 8 });
    const view = new RareRenderer(new THREE.Scene(), world, -1);
    const scene = (view as unknown as { group: THREE.Group }).group;
    const cam = overview();
    view.sync(0, 1 / 60, cam, 0);
    const props = scene.getObjectByName('rares:props') as THREE.Mesh;
    const pos = props.geometry.getAttribute('position').array as Float32Array;
    const before = pos[1]!;
    for (let i = 0; i < map.heights.length; i++) map.heights[i] = map.heights[i]! - 3;
    for (let i = 0; i < 40; i++) view.sync(0, 1 / 60, cam, 0);
    expect(view.rebakes).toBe(1);
    expect(pos[1]!).toBeCloseTo(before - 3, 3);
    view.dispose();
  });

  it('a frame allocates nothing once warm', () => {
    const world = new World(hillMap(SITES), { players: PLAYERS, seed: 9 });
    const vis = standIn(world);
    for (let i = 0; i < 3; i++) vis.explored.add(i);
    for (const s of world.map.rares) vis.seeing.push({ x: s.x, z: s.z, r: 20 });
    vis.bump();
    merchant(world, 0, world.map.rares[0]!, 0.3);
    merchant(world, 1, world.map.rares[1]!, 2.0);
    const scene = new THREE.Scene();
    const view = new RareRenderer(scene, world, 0);
    const cam = overview();
    // Close (props, stalls, glints), half way (props, markers, fading glints) and the war map (markers).
    for (let i = 0; i < 400; i++) view.sync(0.5, 1 / 60, cam, (i % 200) / 199);
    const before = new Map<string, THREE.Object3D>();
    scene.traverse((o) => before.set(o.name, o));
    const buffers = new Map<string, unknown>();
    for (const [name, o] of before) if (o instanceof THREE.Mesh) buffers.set(name, o.geometry.getAttribute('position').array);
    const gc = exposeGc();
    for (const st of [0, 0.45, 0.6, 1]) {
      const frames = 10_000;
      for (let i = 0; i < 2 * frames; i++) view.sync(0.5, 1 / 60, cam, st);
      // The least of three runs, so a late optimisation of some code does not count.
      let perFrame = Infinity;
      for (let run = 0; run < 3; run++) {
        gc?.();
        const h0 = process.memoryUsage().heapUsed;
        for (let i = 0; i < frames; i++) view.sync(0.5, 1 / 60, cam, st);
        perFrame = Math.min(perFrame, (process.memoryUsage().heapUsed - h0) / frames);
      }
      // A few bytes of noise; one small object or array a frame would be 16 bytes or more.
      if (gc !== null) expect(perFrame, `strategic ${st}`).toBeLessThan(8);
    }
    expect(view.stallsDrawn).toBe(0);
    expect(view.markersDrawn).toBe(3);
    // The same meshes and buffers: nothing was rebuilt.
    const after = new Map<string, THREE.Object3D>();
    scene.traverse((o) => after.set(o.name, o));
    for (const [name, o] of before) expect(after.get(name)).toBe(o);
    for (const [name, a] of buffers) expect((after.get(name) as THREE.Mesh).geometry.getAttribute('position').array).toBe(a);
    view.dispose();
  });

  it.skipIf(!process.env.PERF)('syncs 36 worked sites among 400 squads in well under a millisecond', () => {
    const sites: { kind: RareKind; x: number; z: number }[] = [];
    for (let i = 0; i < 36; i++) sites.push({ kind: RARE_KINDS[i % RARE_KINDS.length]!, x: 40 + (i % 6) * 64, z: 40 + Math.floor(i / 6) * 64 });
    const world = new World(hillMap(sites), { players: PLAYERS, seed: 11 });
    for (const s of world.map.rares) merchant(world, s.id % 2, s, s.id);
    for (let i = 0; i < 360; i++) world.spawnSquad(i % 2, 'jp_citizen', { x: 20 + (i % 19) * 19, z: 20 + Math.floor(i / 19) * 19 }, 0);
    const t0 = performance.now();
    const view = new RareRenderer(new THREE.Scene(), world, -1);
    const built = performance.now() - t0;
    const cam = overview();
    for (let i = 0; i < 300; i++) view.sync(0, 1 / 60, cam, (i % 100) / 99);
    const frames = 3000;
    const t1 = performance.now();
    for (let i = 0; i < frames; i++) view.sync(0, 1 / 60, cam, (i % 100) / 99);
    const ms = (performance.now() - t1) / frames;
    console.log(`rares: built in ${built.toFixed(1)} ms, ${ms.toFixed(4)} ms per frame, ${view.propVertices} vertices`);
    expect(ms).toBeLessThan(0.15);
    expect(built).toBeLessThan(250);
    view.dispose();
  });

  it('dispose frees every geometry and material and leaves the scene', () => {
    const world = new World(hillMap(SITES), { players: PLAYERS, seed: 10 });
    const scene = new THREE.Scene();
    const view = new RareRenderer(scene, world, -1);
    merchant(world, 0, world.map.rares[0]!, 0);
    const cam = overview();
    view.sync(0, 1 / 60, cam, 0);
    view.sync(0, 1 / 60, cam, 1);
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      geometries.add(o.geometry);
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) materials.add(m);
      if (o.customDepthMaterial) materials.add(o.customDepthMaterial);
    });
    expect(geometries.size).toBeGreaterThanOrEqual(5);
    const freed = new Set<unknown>();
    for (const g of geometries) g.addEventListener('dispose', () => freed.add(g));
    for (const m of materials) m.addEventListener('dispose', () => freed.add(m));
    view.dispose();
    for (const g of geometries) expect(freed.has(g)).toBe(true);
    for (const m of materials) expect(freed.has(m)).toBe(true);
    expect(scene.getObjectByName('rares')).toBeUndefined();
  });
});

/** The V8 garbage collector, when it can be exposed in this process. */
function exposeGc(): (() => void) | null {
  try {
    setFlagsFromString('--expose-gc');
    const gc: unknown = runInNewContext('gc');
    return typeof gc === 'function' ? (gc as () => void) : null;
  } catch {
    return null;
  }
}
