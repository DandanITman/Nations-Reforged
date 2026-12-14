// Fog of war render (docs/TECH.md section 24.7): the fog texture from the vision grids, the material patch,
// the squad visibility filters of every renderer, and the terrain and water rebuild after a flood.

import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as badge from '../../src/ui/badge';
import { Selection } from '../../src/input/Selection';
import { FOG_EASE, FogField } from '../../src/render/fog/fogField';
import { FogView } from '../../src/render/fog/FogView';
import { applyGroundFog, groundUniformsFor } from '../../src/render/fog/groundShader';
import { squadVisibility } from '../../src/render/fog/visibility';
import { Markers } from '../../src/render/Markers';
import { StrategicView } from '../../src/render/StrategicView';
import { TerrainView } from '../../src/render/TerrainView';
import { GunRenderer } from '../../src/render/units/artillery/GunRenderer';
import { UnitRenderer } from '../../src/render/units/UnitRenderer';
import { makeTerrainMaterial } from '../../src/render/world/terrainMaterial';
import { TerrainKind } from '../../src/sim/map/types';
import type { Squad } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

/** Vision grids with a visible block, a wider explored block and unexplored ground beyond. */
function grids(cols: number, rows: number, visTo: number, expTo: number): { vis: Uint16Array; exp: Uint8Array } {
  const vis = new Uint16Array(cols * rows);
  const exp = new Uint8Array(cols * rows);
  for (let iz = 0; iz < rows; iz++) {
    for (let ix = 0; ix < cols; ix++) {
      const i = iz * cols + ix;
      if (ix < visTo) vis[i] = 2;
      if (ix < expTo) exp[i] = 1;
    }
  }
  return { vis, exp };
}

/** A world whose vision answers from test state: grids, a version and a set of hidden squads. */
function fakeVision(world: World) {
  const v = world.vision;
  const state = {
    version: 1,
    hidden: new Set<number>(),
    calls: 0,
    squadCalls: 0,
    ...grids(v.cols, v.rows, 10, 25),
  };
  v.version = () => state.version;
  v.visibleGrid = () => {
    state.calls++;
    return state.vis;
  };
  v.exploredGrid = () => state.exp;
  v.squadVisible = (_p: number, sq: Squad) => {
    state.squadCalls++;
    return !state.hidden.has(sq.id);
  };
  return state;
}

describe('fog field', () => {
  it('holds visible, explored and unexplored cells, soft at the edges', () => {
    const f = new FogField(40, 30);
    const g = grids(40, 30, 10, 25);
    f.set(g.vis, g.exp);
    // Visible: clear.
    expect(f.visibleAt(4, 15)).toBe(1);
    expect(f.exploredAt(4, 15)).toBe(1);
    // Explored, not visible: dim.
    expect(f.visibleAt(17, 15)).toBe(0);
    expect(f.exploredAt(17, 15)).toBe(1);
    // Unexplored: dark.
    expect(f.visibleAt(34, 15)).toBe(0);
    expect(f.exploredAt(34, 15)).toBe(0);
    // The edges are blurred, not hard steps.
    const edge = f.visibleAt(9, 15);
    expect(edge).toBeGreaterThan(0.5);
    expect(edge).toBeLessThan(1);
    expect(f.visibleAt(10, 15)).toBeGreaterThan(0);
    expect(f.visibleAt(10, 15)).toBeLessThan(0.5);
    // Texture bytes: previous pair (r, g) equals the newest (b, a) on the first grid.
    const o = (15 * 40 + 34) * 4;
    expect([...f.data.subarray(o, o + 4)]).toEqual([0, 0, 0, 0]);
    const v = (15 * 40 + 4) * 4;
    expect([...f.data.subarray(v, v + 4)]).toEqual([255, 255, 255, 255]);
    expect(f.settled).toBe(true);
  });

  it('eases a change in over FOG_EASE and bakes what shows when a grid comes mid-ease', () => {
    const f = new FogField(40, 30);
    const a = grids(40, 30, 10, 25);
    const b = grids(40, 30, 30, 30);
    f.set(a.vis, a.exp);
    f.set(b.vis, b.exp);
    expect(f.visibleAt(20, 10)).toBe(0);
    f.advance(FOG_EASE / 2);
    const mid = f.visibleAt(20, 10);
    expect(mid).toBeGreaterThan(0.2);
    expect(mid).toBeLessThan(0.8);
    // A new grid now: what shows does not jump.
    f.set(a.vis, a.exp);
    expect(Math.abs(f.visibleAt(20, 10) - mid)).toBeLessThan(2 / 255);
    f.advance(FOG_EASE);
    expect(f.visibleAt(20, 10)).toBe(0);
    expect(f.settled).toBe(true);
  });
});

describe('fog view', () => {
  it('stays off while the vision has no grids for the viewer', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 1 });
    world.vision.revealAll = true;
    const scene = new THREE.Scene();
    const fog = new FogView(scene, world, 0);
    fog.update(1 / 60, 0);
    const u = groundUniformsFor(scene);
    expect(u.uFogOn.value).toBe(0);
    expect(fog.stats.uploads).toBe(0);
  });

  it('follows the real vision: dark at the start, then what the army sees', () => {
    const world = new World(flatMap(240), { players: PLAYERS, seed: 1 });
    world.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 60 }, 0);
    const scene = new THREE.Scene();
    const fog = new FogView(scene, world, 0);
    expect(groundUniformsFor(scene).uFogOn.value).toBe(1);
    for (let i = 0; i < 10; i++) {
      world.step();
      fog.update(SIM_DT, 0);
    }
    fog.update(1, 0);
    const cell = world.vision.cell;
    const at = (x: number, z: number): number => fog.field.visibleAt(Math.floor(x / cell), Math.floor(z / cell));
    expect(at(60, 60)).toBe(1);
    expect(fog.field.exploredAt(Math.floor(60 / cell), Math.floor(60 / cell))).toBe(1);
    expect(at(200, 200)).toBe(0);
    expect(fog.field.exploredAt(Math.floor(200 / cell), Math.floor(200 / cell))).toBe(0);
    expect(fog.stats.uploads).toBeGreaterThan(1);
  });

  it('uploads on a version change only, and feeds the shared uniforms', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 1 });
    const vision = fakeVision(world);
    const scene = new THREE.Scene();
    const fog = new FogView(scene, world, 0);
    const u = groundUniformsFor(scene);
    expect(u.uFogOn.value).toBe(1);
    expect(fog.stats.uploads).toBe(1);
    const tex = u.uFogTex.value as THREE.DataTexture;
    expect(tex.image.width).toBe(world.vision.cols);
    expect(u.uFogMap.value.x).toBeCloseTo(1 / (world.vision.cols * world.vision.cell));
    expect(u.uFogMap.value.z).toBe(200);

    // Same version: no grid reads, no uploads.
    const texVersion = tex.version;
    const calls = vision.calls;
    for (let i = 0; i < 120; i++) fog.update(1 / 60, 0.5);
    expect(vision.calls).toBe(calls);
    expect(tex.version).toBe(texVersion);
    expect(fog.stats.uploads).toBe(1);
    expect(u.uFogStrategic.value).toBe(0.5);

    // A new version: one upload, eased in.
    vision.version++;
    fog.update(0, 0);
    expect(fog.stats.uploads).toBe(2);
    expect(tex.version).toBe(texVersion + 1);
    expect(u.uFogBlend.value).toBe(0);
    fog.update(FOG_EASE, 0);
    expect(u.uFogBlend.value).toBe(1);

    // Grids gone: fog off again.
    world.vision.visibleGrid = () => null;
    vision.version++;
    fog.update(0, 0);
    expect(u.uFogOn.value).toBe(0);
    fog.dispose();
    expect(squadVisibility(world).viewer).toBe(-1);
  });

  it('patches the world materials on top of their own patch', () => {
    const scene = new THREE.Scene();
    const u = groundUniformsFor(scene);
    expect(groundUniformsFor(scene)).toBe(u);
    const mat = makeTerrainMaterial({ value: 0 });
    const keyBefore = mat.customProgramCacheKey();
    applyGroundFog(mat, u);
    expect(mat.customProgramCacheKey()).not.toBe(keyBefore);
    const lib = THREE.ShaderLib.lambert;
    const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader };
    mat.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
    // The terrain's own patch ran, then ours.
    expect(shader.uniforms.uStrategic).toBeDefined();
    expect(shader.uniforms.uFogTex).toBe(u.uFogTex);
    expect(shader.uniforms.uGlows).toBe(u.uGlows);
    expect(shader.vertexShader).toContain('vRowGround = (modelMatrix * rowGround).xz;');
    const f = shader.fragmentShader;
    expect(f).toContain('uniform sampler2D uFogTex;');
    expect(f.indexOf('rowC = mix(mix(rowDark')).toBeLessThan(f.indexOf('#include <tonemapping_fragment>'));
    expect(f.indexOf('#include <opaque_fragment>')).toBeLessThan(f.indexOf('rowC = mix(mix(rowDark'));

    // Trees, rocks and water come out of TerrainView patched too.
    const scene2 = new THREE.Scene();
    const map = flatMap(200);
    map.trees.push({ x: 50, z: 50, scale: 1, kind: 0, rot: 0 });
    new TerrainView(scene2, map);
    const keys = new Set<string>();
    scene2.traverse((o) => {
      if (o instanceof THREE.Mesh) keys.add((o.material as THREE.Material).customProgramCacheKey());
    });
    expect([...keys].every((k) => k.endsWith('+row-ground'))).toBe(true);
    expect(keys.size).toBeGreaterThanOrEqual(2);
  });
});

/** Two players' squads in front of a camera. */
function battle() {
  const world = new World(flatMap(240), { players: PLAYERS, seed: 3 });
  const own = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 110, z: 110 }, 0);
  const enemy = world.spawnSquad(1, 'en_billman', { x: 130, z: 130 }, Math.PI);
  const gun = world.spawnSquad(1, 'en_saker', { x: 120, z: 140 }, Math.PI);
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 3000);
  camera.position.set(120, 60, 60);
  camera.lookAt(120, 5, 125);
  camera.updateMatrixWorld();
  const vision = fakeVision(world);
  const alive = (sq: Squad): number => sq.soldiers.filter((s) => s.alive).length;
  /** Next sim tick (render filters cache per tick). */
  const tick = (): void => {
    world.tick++;
    world.time += SIM_DT;
  };
  return { world, own, enemy, gun, camera, vision, alive, tick };
}

describe('visibility filters', () => {
  // StrategicView draws badges on canvases: a minimal DOM for node.
  const g = globalThis as Record<string, unknown>;
  const had = { document: g.document, window: g.window };
  beforeAll(() => {
    g.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
    g.window ??= { innerWidth: 1600, innerHeight: 900, devicePixelRatio: 1 };
  });
  afterAll(() => {
    g.document = had.document;
    g.window = had.window;
  });

  it('units: hide enemies out of sight and sheltered squads, keep own ones', () => {
    const { world, own, enemy, gun, camera, vision, alive, tick } = battle();
    const units = new UnitRenderer(new THREE.Scene(), world);
    const all = alive(own) + alive(enemy) + alive(gun);
    // No viewer yet (no FogView): everything draws, as before milestone 5.
    units.sync(1, 1 / 60, camera, 0);
    expect(units.stats.visible).toBe(all);

    squadVisibility(world).viewer = 0;
    vision.hidden.add(enemy.id).add(gun.id).add(own.id);
    tick();
    units.sync(1, 1 / 60, camera, 0);
    // Own squads always draw, even when the vision says no.
    expect(units.stats.visible).toBe(alive(own));

    vision.hidden.delete(enemy.id);
    tick();
    units.sync(1, 1 / 60, camera, 0);
    expect(units.stats.visible).toBe(alive(own) + alive(enemy));

    own.garrison = 99;
    tick();
    units.sync(1, 1 / 60, camera, 0);
    expect(units.stats.visible).toBe(alive(enemy));
    units.dispose();
  });

  it('guns: an enemy piece out of sight is not drawn', () => {
    const { world, gun, camera, vision, tick } = battle();
    const guns = new GunRenderer(new THREE.Scene(), world);
    squadVisibility(world).viewer = 0;
    guns.sync(1, 1 / 60, camera, 0);
    expect(guns.stats.drawn).toBe(1);
    vision.hidden.add(gun.id);
    tick();
    guns.sync(1, 1 / 60, camera, 0);
    expect(guns.stats.drawn).toBe(0);
    expect(guns.stats.wrecks).toBe(0);
    guns.dispose();
  });

  it('markers: no rings or target lines on hidden enemies', () => {
    const { world, own, enemy, vision, tick } = battle();
    const scene = new THREE.Scene();
    const markers = new Markers(scene, world);
    markers.setHumanPlayer(0);
    squadVisibility(world).viewer = 0;
    const shown = (name: string): number => {
      const m = scene.getObjectByName(name) as THREE.InstancedMesh;
      return m.visible ? m.count : 0;
    };
    const selection = new Selection();
    selection.select([own.id, enemy.id]);
    own.target = enemy.id;
    own.order = { kind: 'attack', target: enemy.id };
    markers.update(selection, 1, 1 / 60, 0);
    expect(shown('marker-rings')).toBe(own.soldiers.length + enemy.soldiers.length);
    expect(shown('marker-target-dash')).toBeGreaterThan(0);

    vision.hidden.add(enemy.id);
    tick();
    markers.update(selection, 1, 1 / 60, 0);
    expect(shown('marker-rings')).toBe(own.soldiers.length);
    expect(shown('marker-target-dash')).toBe(0);

    markers.showAttackOrder(enemy.id);
    markers.update(selection, 1, 1 / 60, 0);
    expect(shown('marker-attack-ring')).toBe(0);
  });

  it('strategic icons: hidden enemies shrink away over the fade, then hide', () => {
    const { world, enemy, camera, vision, tick } = battle();
    const scene = new THREE.Scene();
    const view = new StrategicView(scene, world);
    view.setViewportSize(1600, 900);
    squadVisibility(world).viewer = 0;
    const selection = new Selection();
    const icons = (): THREE.Sprite[] => {
      const out: THREE.Sprite[] = [];
      scene.traverse((o) => {
        if (o instanceof THREE.Sprite && o.visible) out.push(o);
      });
      return out;
    };
    view.sync(1, selection, 1, camera);
    expect(icons().length).toBe(3);
    const full = Math.max(...icons().map((s) => s.scale.x));

    vision.hidden.add(enemy.id);
    tick();
    view.sync(1, selection, 1, camera);
    // Just went out of sight: still there (fading), shrinking over SQUAD_FADE of sim time.
    for (let i = 0; i < 2; i++) {
      tick();
      view.sync(1, selection, 1, camera);
    }
    const shrinking = icons();
    expect(shrinking.length).toBe(3);
    expect(Math.min(...shrinking.map((s) => s.scale.x))).toBeLessThan(full);
    for (let i = 0; i < 6; i++) {
      tick();
      view.sync(1, selection, 1, camera);
    }
    expect(icons().length).toBe(2);
    view.dispose();
  });

  it('drops the badge listener and strategic scene objects when leaving a match', () => {
    const { world, camera } = battle();
    const scene = new THREE.Scene();
    const unsubscribe = vi.fn();
    const subscribe = vi.spyOn(badge, 'onBadgeArt').mockReturnValue(unsubscribe);
    try {
      const view = new StrategicView(scene, world);
      const initTexture = vi.fn();
      const compile = vi.fn();
      view.prepareZoom(compile, { initTexture });
      expect(initTexture).toHaveBeenCalled();
      expect(compile).toHaveBeenCalledWith(scene.getObjectByName('strategic-icons'));
      expect(scene.getObjectByName('strategic-icons')?.visible).toBe(false);
      expect(scene.getObjectByName('squad-icon')).toBeUndefined();
      view.sync(1, new Selection(), 1, camera);
      const sprite = scene.getObjectByName('squad-icon') as THREE.Sprite;
      const disposeTexture = vi.fn();
      sprite.material.map!.addEventListener('dispose', disposeTexture);
      view.dispose();
      expect(unsubscribe).toHaveBeenCalledOnce();
      expect(disposeTexture).toHaveBeenCalledOnce();
      expect(scene.getObjectByName('strategic-icons')).toBeUndefined();
    } finally {
      subscribe.mockRestore();
    }
  });

  it('with the real vision: a far enemy hides, one in sight of own troops shows', () => {
    const world = new World(flatMap(400), { players: PLAYERS, seed: 8 });
    const own = world.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 60 }, 0);
    world.spawnSquad(1, 'en_billman', { x: 340, z: 340 }, 0);
    const near = world.spawnSquad(1, 'en_billman', { x: 60, z: 95 }, Math.PI);
    for (const sq of world.squads) sq.stance = 'standGround';
    const scene = new THREE.Scene();
    const fog = new FogView(scene, world, 0);
    const units = new UnitRenderer(scene, world);
    const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 5000);
    camera.position.set(200, 560, 200.1);
    camera.lookAt(200, 0, 200);
    camera.updateMatrixWorld();
    for (let i = 0; i < 6; i++) {
      world.step();
      fog.update(SIM_DT, 0);
    }
    units.sync(1, 1 / 60, camera, 0);
    const alive = (sq: Squad): number => sq.soldiers.filter((s) => s.alive).length;
    expect(units.stats.soldiers).toBe(world.squads.reduce((n, sq) => n + alive(sq), 0));
    expect(units.stats.visible).toBe(alive(own) + alive(near));
    units.dispose();
    fog.dispose();
  });

  it('asks the vision once per squad per tick, however many renderers draw', () => {
    const { world, enemy, camera, vision, tick } = battle();
    squadVisibility(world).viewer = 0;
    const scene = new THREE.Scene();
    const units = new UnitRenderer(scene, world);
    const guns = new GunRenderer(scene, world);
    const view = new StrategicView(scene, world);
    tick();
    vision.squadCalls = 0;
    for (let f = 0; f < 3; f++) {
      units.sync(1, 1 / 60, camera, 0);
      guns.sync(1, 1 / 60, camera, 0);
      view.sync(1, new Selection(), 0.5, camera);
    }
    // Two enemy squads (the own one never asks).
    expect(vision.squadCalls).toBe(2);
    expect(squadVisibility(world).shown(enemy)).toBe(true);
    view.dispose();
    units.dispose();
    guns.dispose();
  });
});

describe('terrain after a flood', () => {
  /** A flat map with a valley zone that the sim floods (no water before). */
  function floodMap() {
    const map = flatMap(160);
    map.waterLevel = 3;
    const vertices: number[] = [];
    for (let iz = 10; iz <= 20; iz++) for (let ix = 8; ix <= 22; ix++) vertices.push(iz * map.hw + ix);
    map.flood = { damX: 60, damZ: 40, damRot: 0, vertices, depth: 1.5 };
    map.trees.push({ x: 60, z: 60, scale: 1, kind: 1, rot: 0 }, { x: 150, z: 150, scale: 1, kind: 0, rot: 0 });
    return { map, vertices };
  }

  it('rewrites the flooded cells and builds the water', () => {
    const { map, vertices } = floodMap();
    const scene = new THREE.Scene();
    const view = new TerrainView(scene, map);
    expect(scene.getObjectByName('water')).toBeUndefined();
    const pos = view.terrainMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const posVersion = pos.version;
    const trunk = scene.getObjectByName('tree-trunks') as THREE.InstancedMesh;
    const m = new THREE.Matrix4();
    trunk.getMatrixAt(0, m);
    const treeY = new THREE.Vector3().setFromMatrixPosition(m).y;

    // Nothing changed: no rebuild.
    for (let i = 0; i < 30; i++) view.update(i / 60, 1 / 60);
    expect(view.groundRebuilds).toBe(0);

    // The dam broke and the flood delay passed: the zone sinks below the water.
    view.setStrategic(1);
    expect(view.terrainMesh.receiveShadow).toBe(false);
    expect(trunk.receiveShadow).toBe(false);
    for (const v of vertices) {
      map.heights[v] = map.waterLevel - map.flood!.depth;
      map.kinds[v] = TerrainKind.Shallow;
    }
    for (let i = 0; i < 30; i++) view.update(1 + i / 60, 1 / 60);
    expect(view.groundRebuilds).toBe(1);
    expect(pos.version).toBeGreaterThan(posVersion);

    // Every vertex of a flooded cell sits at the new height.
    const hw = map.hw;
    const cell = (15 * (hw - 1) + 15) * 6;
    for (let k = 0; k < 6; k++) expect(pos.getY(cell + k)).toBeCloseTo(1.5);
    // A cell far away is untouched.
    const dry = (35 * (hw - 1) + 35) * 6;
    for (let k = 0; k < 6; k++) expect(pos.getY(dry + k)).toBe(5);
    // Water now covers the valley.
    const water = scene.getObjectByName('water') as THREE.Mesh;
    expect(water).toBeDefined();
    expect(water.receiveShadow).toBe(false);
    view.setStrategic(0.6);
    expect(view.terrainMesh.receiveShadow).toBe(true);
    expect(water.receiveShadow).toBe(true);
    expect(trunk.receiveShadow).toBe(true);
    expect(scene.getObjectByName('tree-shadows')?.receiveShadow).toBe(false);
    expect(water.geometry.index!.count).toBeGreaterThan(14 * 10 * 6 - 1);
    // The tree in the valley stands on the new ground.
    const trunk2 = scene.getObjectByName('tree-trunks') as THREE.InstancedMesh;
    trunk2.getMatrixAt(0, m);
    expect(new THREE.Vector3().setFromMatrixPosition(m).y).toBeLessThan(treeY - 3);

    // Settled: no more work.
    for (let i = 0; i < 30; i++) view.update(2 + i / 60, 1 / 60);
    expect(view.groundRebuilds).toBe(1);
  });
});
