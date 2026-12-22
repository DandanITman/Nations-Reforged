// Terrain mesh, water, trees, rocks and bridges (docs/TECH.md section 10).
// Everything is static except the water waves (a shader uniform), the strategic tint (one shared uniform)
// and the fog of war (the scene's ground uniforms, fed by FogView and ArmyOverlay). About 15 draw calls
// for the whole world.
//
// The ground can change once in a match: when the dam breaks, its flood zone sinks below the water after
// the flood delay (TECH 26.2). A watch on those vertices notices the new heights; the cells around them
// are rewritten in place, then (one per frame, so no frame takes the whole cost) the water is built
// again and trees and rocks there are set on the new ground.

import * as THREE from 'three';
import { clamp } from '../core/math';
import type { MapData, TreeInstance } from '../sim/map/types';
import type { World } from '../sim/World';
import { applyGroundFog, groundUniformsFor } from './fog/groundShader';
import { buildBridges } from './world/bridges';
import { TreeWindow } from './world/treeWindow';
import { GroundWatch } from './world/groundWatch';
import { buildHorizon, makeHorizonMaterial } from './world/horizon';
import { NavOverlay } from './world/navOverlay';
import { buildRocks } from './world/rocks';
import { applyStrategicTint, type StrategicUniform } from './world/strategicTint';
import { TerrainBuilder } from './world/terrainGeometry';
import { makeTerrainMaterial } from './world/terrainMaterial';
import { ForestView } from './world/forest';
import { GroundCover } from './world/groundCover';
import { groveTrees } from './world/groves';
import { buildTrees, makeTreeMaterial, makeTreeShadowMaterial, settleTrees, type TreeMeshes } from './world/trees';
import { WaterView } from './world/water';

/** How far toward the map look full strategic zoom goes (TECH section 12: a slight shift). */
const STRATEGIC_TINT_MAX = 0.75;
/** Seconds between checks of the watched ground (the flood zone). */
const WATCH_PERIOD = 0.25;
/** Trees and rocks this close (m) to changed ground are set on it again. */
const PROP_MARGIN = 8;

/** The ground casts from this far behind itself, along the light (m). */
const CAST_SINK = 6;

/**
 * Shadow caster of the ground, set back from the sun by CAST_SINK. A low bank facing away from the sun
 * would else shade itself, triangle by triangle with hard corners; hills are taller and still cast.
 */
function makeGroundShadowMaterial(): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial();
  m.onBeforeCompile = (shader): void => {
    // The shadow camera is orthographic: [2][2] is depth per metre.
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>\n  gl_Position.z -= projectionMatrix[2][2] * ${CAST_SINK.toFixed(2)};`,
    );
  };
  return m;
}

export class TerrainView {
  private readonly shadowMat = makeGroundShadowMaterial();
  readonly group = new THREE.Group();
  /** Terrain surface. The playable area comes first in the buffer, then the edge apron and outer ground. */
  readonly terrainMesh: THREE.Mesh;
  /** Ground rebuilds after the sim changed the heights (tests and debug). */
  groundRebuilds = 0;

  private readonly map: MapData;
  private readonly tint: StrategicUniform = { value: 0 };
  private readonly builder: TerrainBuilder;
  private readonly water: WaterView;
  private readonly propMat: THREE.MeshLambertMaterial;
  /** Trees: leaves take the instance colour, branches keep their bark (world/trees.ts). */
  private readonly treeMat: THREE.MeshLambertMaterial;
  private readonly treeShadowMat: THREE.MeshBasicMaterial;
  /** Tree and rock meshes (rebuilt when the ground under them changes). */
  private trees!: TreeMeshes;
  /** The sacred groves' trees, drawn with the map's own. */
  private readonly groves: readonly TreeInstance[];
  private readonly visibleTrees = new TreeWindow();
  private rocks: THREE.InstancedMesh[] = [];
  private propListChanged = false;
  private readonly surfaceVertexCount: number;
  private readonly materials: THREE.Material[] = [];
  private watch: GroundWatch | null = null;
  private readonly changed: number[] = [];
  private watchClock = 0;
  /** Rebuilds still to do after a ground change, one per frame. */
  private waterDue = false;
  private propsDue = false;
  private navOverlay: NavOverlay | null = null;
  /** Felled, fallen and growing trees of the world's sim (play-test round 5), when given one. */
  readonly forest: ForestView | null;
  /** Grass tufts, flowers, bushes and pebbles near the camera (world/groundCover.ts). */
  readonly cover: GroundCover;

  constructor(scene: THREE.Scene, map: MapData, world?: World) {
    this.map = map;
    this.forest = world !== undefined ? new ForestView(world) : null;
    this.groves = world !== undefined ? groveTrees(world) : [];
    this.group.name = 'world';
    const ground = groundUniformsFor(scene);

    this.builder = new TerrainBuilder(map);
    const terrain = this.builder.build();
    const terrainMat = makeTerrainMaterial(this.tint, map);
    applyGroundFog(terrainMat, ground);
    this.terrainMesh = new THREE.Mesh(terrain.geometry, terrainMat);
    this.terrainMesh.name = 'terrain';
    this.terrainMesh.receiveShadow = true;
    // Front-side materials render back faces into the shadow map, so only slopes facing away from the
    // sun cast (ridges shade the ground behind them) and lit faces never self-shadow.
    this.terrainMesh.castShadow = true;
    this.terrainMesh.customDepthMaterial = this.shadowMat;
    this.surfaceVertexCount = terrain.surfaceVertexCount;
    this.add(this.terrainMesh);

    this.water = new WaterView(map, this.tint);
    applyGroundFog(this.water.material, ground);
    if (this.water.mesh) this.add(this.water.mesh);

    this.propMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    applyStrategicTint(this.propMat, this.tint);
    applyGroundFog(this.propMat, ground);
    this.treeMat = makeTreeMaterial(this.tint);
    applyGroundFog(this.treeMat, ground);
    this.treeShadowMat = makeTreeShadowMaterial();
    applyGroundFog(this.treeShadowMat, ground);
    this.buildProps();
    this.cover = new GroundCover(map, world ?? null, this.tint, ground);
    this.add(this.cover.group);

    const woodMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    applyStrategicTint(woodMat, this.tint);
    applyGroundFog(woodMat, ground);
    const bridges = buildBridges(map, woodMat);
    if (bridges) this.add(bridges);
    // Distant hills and mountains outside the map.
    const horizonMat = makeHorizonMaterial(this.tint);
    applyGroundFog(horizonMat, ground);
    this.add(buildHorizon(map, this.builder.baseY, horizonMat));

    this.materials.push(terrainMat, this.propMat, this.treeMat, this.treeShadowMat, this.shadowMat, woodMat, horizonMat);
    this.watchFlood();
    scene.add(this.group);
  }

  /** Animate water and vegetation, and follow ground changes. `time` is render seconds. */
  update(time: number, dt: number): void {
    this.water.update(time);
    // A planting changes only tree instances, including on maps without a dam.
    // Attach first so saplings are drawn at their actual size on the first frame.
    if (this.trees.crown.length !== this.map.trees.length + this.groves.length) {
      this.visibleTrees.clear();
      this.buildForest();
      this.navOverlay?.refresh();
    }
    if (dt > 0) this.forest?.update(dt);
    this.cover.update(time, dt);
    const watch = this.watch ?? this.watchFlood();
    if (watch === null || !(dt > 0)) return;
    if (this.waterDue) {
      this.waterDue = false;
      this.rebuildWater(this.changed);
      return;
    }
    if (this.propsDue) {
      this.propsDue = false;
      this.rebuildProps(this.propListChanged);
      return;
    }
    this.watchClock += dt;
    if (this.watchClock < WATCH_PERIOD) return;
    this.watchClock = 0;
    const n = watch.poll(this.changed);
    const props = watch.propsChanged();
    if (n === 0 && !props) return;
    // The terrain now; the water and the props on the next frames.
    this.rewriteTerrain(this.changed);
    this.waterDue = true;
    this.propListChanged = props;
    this.propsDue = props || this.propsNear(this.changed);
  }

  /**
   * The sim changed the heights or kinds of these height-grid vertices: rewrite the terrain cells
   * around them, build the water again and set nearby trees and rocks on the new ground (all of them
   * when `props` says the map's tree or rock list changed). All at once.
   */
  refreshGround(vertices: ArrayLike<number>, props = false): void {
    this.rewriteTerrain(vertices);
    this.rebuildWater();
    if (props || this.propsNear(vertices)) this.rebuildProps();
  }

  /** Fill instanced scenery before Three uploads the buffers for either pass. */
  view(camera: THREE.Camera): void {
    this.cover.view(camera);
    this.visibleTrees.view(camera);
  }

  /** 0 = close view, 1 = full strategic zoom (map-like tint). */
  setStrategic(t: number): void {
    this.tint.value = clamp(t, 0, 1) * STRATEGIC_TINT_MAX;
    // At zero strength Three still filters the shadow map on every lit
    // fragment. receiveShadow is a uniform, so this needs no shader switch.
    const shadows = t < 1;
    if (this.terrainMesh.receiveShadow !== shadows) {
      this.terrainMesh.receiveShadow = shadows;
      if (this.water.mesh) this.water.mesh.receiveShadow = shadows;
      this.setPropShadows(shadows);
    }
  }

  private setPropShadows(enabled: boolean): void {
    this.visibleTrees.receiveShadows(enabled);
    for (const rock of this.rocks) rock.receiveShadow = enabled;
  }

  /** Show or hide the nav grid overlay (?debug=1). Showing it re-reads the nav grid. */
  setDebugNav(on: boolean): void {
    if (on && !this.navOverlay) {
      this.navOverlay = new NavOverlay(this.map.nav, this.terrainMesh.geometry, this.surfaceVertexCount);
      this.add(this.navOverlay.mesh);
    } else if (on) {
      this.navOverlay?.refresh();
    }
    if (this.navOverlay) this.navOverlay.mesh.visible = on;
  }

  /** Remove from the scene and free GPU resources. */
  dispose(): void {
    this.group.removeFromParent();
    this.navOverlay?.dispose();
    this.water.dispose();
    this.cover.dispose();
    this.visibleTrees.clear();
    // The overlay shares the terrain's position buffer; disposing both geometries is safe at teardown.
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
    for (const m of this.materials) m.dispose();
  }

  /** Start watching the map's flood zone once it has one. */
  private watchFlood(): GroundWatch | null {
    const flood = this.map.flood;
    if (flood === null || flood.vertices.length === 0) return null;
    this.watch = new GroundWatch(this.map, flood.vertices);
    return this.watch;
  }

  private rewriteTerrain(vertices: ArrayLike<number>): void {
    if (vertices.length > 0) this.builder.rewrite(this.terrainMesh.geometry, vertices);
    this.navOverlay?.refresh();
    this.groundRebuilds++;
  }

  private rebuildWater(flood?: ArrayLike<number>): void {
    const made = this.water.rebuild();
    if (made) {
      made.receiveShadow = this.terrainMesh.receiveShadow;
      this.add(made);
    }
    if (flood) this.cover.flood(flood);
    else this.cover.build();
  }

  private rebuildProps(resetTrees = true): void {
    if (resetTrees) this.visibleTrees.clear();
    for (const m of this.rocks) {
      this.group.remove(m);
      m.geometry.dispose();
      m.dispose();
    }
    if (!resetTrees) {
      settleTrees(this.map, this.trees);
      this.visibleTrees.sync();
    }
    this.buildProps(resetTrees);
  }

  private buildForest(): void {
    this.trees = buildTrees(this.map, this.treeMat, this.treeShadowMat, this.groves);
    this.forest?.attach(this.trees);
    for (const mesh of this.trees.meshes) this.add(this.visibleTrees.add(mesh));
    if (!this.terrainMesh.receiveShadow) this.visibleTrees.receiveShadows(false);
  }

  private buildProps(resetTrees = true): void {
    if (resetTrees) this.buildForest();
    this.rocks = buildRocks(this.map, this.propMat);
    for (const mesh of this.rocks) this.add(mesh);
    if (!this.terrainMesh.receiveShadow) this.setPropShadows(false);
  }

  /** Any tree or rock within PROP_MARGIN of the box around these vertices. */
  private propsNear(vertices: ArrayLike<number>): boolean {
    if (vertices.length === 0) return false;
    const { hw, heightRes: res } = this.map;
    let x0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let z1 = -Infinity;
    for (let k = 0; k < vertices.length; k++) {
      const v = vertices[k]!;
      const x = (v % hw) * res;
      const z = ((v / hw) | 0) * res;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
    x0 -= PROP_MARGIN;
    z0 -= PROP_MARGIN;
    x1 += PROP_MARGIN;
    z1 += PROP_MARGIN;
    for (const t of this.map.trees) if (t.x >= x0 && t.x <= x1 && t.z >= z0 && t.z <= z1) return true;
    for (const r of this.map.rocks) if (r.x >= x0 && r.x <= x1 && r.z >= z0 && r.z <= z1) return true;
    return false;
  }

  private add(o: THREE.Object3D): void {
    o.matrixAutoUpdate = false;
    o.updateMatrix();
    this.group.add(o);
  }
}
