import { viewerOf } from '../../game/viewer';
// Territory borders on the terrain in each owner's colour, and deposits (docs/TECH.md sections 22.4
// and 26.6). The neutral side's land (city-states, pass forts) is drawn in the neutral grey.
//
// Borders are soft glowing ribbons along each owner's territory edge, rebuilt when the territory grid's
// version changes. In strategic zoom they widen and lift, and a faint fill tints each owner's land.
// Deposits are built once: stone outcrops, metal rocks with copper veins and glints, gold rocks, ground
// beds, oil pools (derricks from the watching player's Industrial age); they share the ground's fog of war.
// Play-test round 1 (TECH 32): rocks under a mine the viewer may see are hidden, and strategic zoom shows
// a war-map icon over each explored deposit (depositMarks.ts). Play-test round 2 (TECH 33, trade roads):
// the dirt roads caravans wear between cities (roads.ts) share this group and the ground's fog.
// Play-test round 13 (Rise of Nations borders): while the player places a Town Hall, a pale ribbon rings
// the ground where a new city may go (own land and FOUND_REACH past it, never enemy land).

import * as THREE from 'three';
import { smoothstep } from '../../core/math';
import { FOUND_REACH, type BuildingTypeId } from '../../data/buildings';
import { imperialNetwork, inPlazaZone, isImperial, PLANNED_TYPES } from '../../sim/cities/urban';
import { heightAt } from '../../sim/map/heightfield';
import { NEUTRAL_COLOR } from '../../data/players';
import type { World } from '../../sim/World';
import { applyGroundFog, groundUniformsFor } from '../fog/groundShader';
import { applyStrategicTint, type StrategicUniform } from '../world/strategicTint';
import { applyBorderFog, borderLines, buildFill, buildRibbons, createFillMaterial, createRibbonMaterial, type BorderUniforms } from './borders';
import { buildingSeenBy } from '../../sim/cities/deposits';
import { DepositMarks } from './depositMarks';
import { buildDeposits, type DepositMeshes, type GlintUniforms } from './deposits';
import { RoadView } from './roads';

/** Oil derricks show from this age of the watching player (Industrial). */
const OIL_AGE = 6;
/** Strategic map tint for the deposits: light, so the ores keep their colours on the war map. */
const DEPOSIT_TINT_MAX = 0.3;
/** Mines over deposits are re-read this often (s). */
const MINE_PERIOD = 0.5;
/** At most this many mine footprints hide rocks. */
const MAX_MINES = 64;
/** Colour of the founding zone ribbon (play-test round 13). */
const ZONE_COLOR = 0xf4ecd0;

export class TerritoryView {
  private readonly world: World;
  private readonly group = new THREE.Group();
  private readonly uniforms: BorderUniforms = {
    uTime: { value: 0 },
    uWidth: { value: 1 },
    uLift: { value: 0.3 },
    uOpacity: { value: 1 },
  };
  private readonly fillOpacity: THREE.IUniform<number> = { value: 0 };
  private readonly fillLift: THREE.IUniform<number> = { value: 0.6 };
  private readonly ribbonMat: THREE.ShaderMaterial;
  private readonly fillMat: THREE.ShaderMaterial;
  private readonly ribbons: THREE.Mesh;
  private readonly fill: THREE.Mesh;
  /** Ring round the ground where the viewer may found a city, shown while a Town Hall is placed. */
  private readonly zone: THREE.Mesh;
  /** Territory version the zone was built for (-1: not built). */
  private zoneVersion = -1;
  private zoneHall = false;
  private readonly district?: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly tint: StrategicUniform = { value: 0 };
  private readonly glintU: GlintUniforms;
  private readonly rockMat: THREE.MeshLambertMaterial;
  private readonly bedMat: THREE.MeshLambertMaterial;
  private readonly marks: DepositMarks;
  private readonly roads: RoadView;
  /** Seen mine footprints (x, z, rot, w, d each), now and as last applied. */
  private readonly feet = new Float32Array(5 * MAX_MINES);
  private readonly feetWas = new Float32Array(5 * MAX_MINES);
  private feetCount = 0;
  private mineClock = MINE_PERIOD;
  private readonly oilMat: THREE.MeshStandardMaterial;
  private readonly deposits: DepositMeshes;
  private readonly humanPlayer: number;
  private readonly color = new THREE.Color();
  private version = -1;
  /** Owner fields of the last rebuild; the fill is built from them only when strategic zoom shows it. */
  private fields: Map<number, Float32Array> | null = null;
  private time = 0;
  /** Rebuilds so far (tests and debug). */
  rebuilds = 0;

  constructor(scene: THREE.Scene, world: World) {
    this.world = world;
    this.group.name = 'territory';
    this.humanPlayer = viewerOf(world);
    this.ribbonMat = createRibbonMaterial(this.uniforms);
    this.fillMat = createFillMaterial(this.fillOpacity, this.fillLift);
    // Borders and the fill fade out over unexplored ground (fog of war).
    const fog = groundUniformsFor(scene);
    applyBorderFog(this.ribbonMat, fog);
    applyBorderFog(this.fillMat, fog);
    this.ribbons = new THREE.Mesh(new THREE.BufferGeometry(), this.ribbonMat);
    this.ribbons.name = 'territory-borders';
    this.ribbons.renderOrder = 3;
    this.fill = new THREE.Mesh(new THREE.BufferGeometry(), this.fillMat);
    this.fill.name = 'territory-fill';
    this.fill.renderOrder = 2;
    this.fill.visible = false;
    // The founding zone joins the group once it has lines (buildZone).
    this.zone = new THREE.Mesh(new THREE.BufferGeometry(), this.ribbonMat);
    this.zone.name = 'territory-found-zone';
    this.zone.renderOrder = 3;
    this.zone.visible = false;
    this.zone.frustumCulled = false;
    this.zone.matrixAutoUpdate = false;
    if (isImperial(world, this.humanPlayer)) {
      const mat = createFillMaterial({ value: 0.19 }, this.fillLift);
      applyBorderFog(mat, fog);
      this.district = new THREE.Mesh(new THREE.BufferGeometry(), mat);
      this.district.name = 'district-zone';
      this.district.renderOrder = 2;
      this.district.frustumCulled = false;
      this.district.visible = false;
      this.group.add(this.district);
    }
    for (const m of [this.ribbons, this.fill]) {
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
      this.group.add(m);
    }

    // Deposits lie on the ground: they darken in explored fog and go black in unexplored ground with it.
    const ground = groundUniformsFor(scene);
    this.rockMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    applyStrategicTint(this.rockMat, this.tint);
    applyGroundFog(this.rockMat, ground);
    this.bedMat = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
    applyStrategicTint(this.bedMat, this.tint);
    applyGroundFog(this.bedMat, ground);
    this.oilMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.18, metalness: 0.2 });
    applyGroundFog(this.oilMat, ground);
    this.glintU = { uTime: { value: 0 }, uFogTex: ground.uFogTex, uFogMap: ground.uFogMap, uFogBlend: ground.uFogBlend, uFogOn: ground.uFogOn };
    this.deposits = buildDeposits(world.map, this.rockMat, this.bedMat, this.oilMat, this.glintU);
    for (const m of [this.deposits.beds, this.deposits.rocks, this.deposits.glints, this.deposits.oil, this.deposits.derricks]) if (m) this.group.add(m);
    this.marks = new DepositMarks(this.group, scene, world, this.humanPlayer);
    this.roads = new RoadView(this.group, scene, world);
    if (this.deposits.derricks) this.deposits.derricks.visible = false;
    scene.add(this.group);
    this.update(0, 0);
  }

  /** These two programs are hidden at the initial street-level camera height. */
  prepareZoom(compile: (object: THREE.Object3D) => void): void {
    compile(this.marks.group);
    // Three's program key includes the presence of the position attribute.
    // Compile against the actual starting territory instead of the empty mesh.
    if (this.fields !== null) this.buildFill();
    compile(this.fill);
  }

  /**
   * Rebuild border lines when world.territory.version changes; fade with strategicT. `foundZone`: the
   * viewer is placing a Town Hall, so the ground where a new city may go is ringed (play-test round 13).
   */
  update(dt: number, strategicT: number, foundZone = false, placing: BuildingTypeId | null = null): void {
    this.time += dt;
    const t = this.world.territory;
    if (t.version !== this.version) {
      this.version = t.version;
      this.rebuild();
    }
    const show = foundZone || (!!this.district && placing !== null && PLANNED_TYPES.includes(placing));
    if (show && (this.zoneVersion !== t.version || this.zoneHall !== foundZone)) this.buildZone(foundZone);
    this.zone.visible = show && this.zone.geometry.getAttribute('position') !== undefined;
    if (this.district) this.district.visible = show && this.district.geometry.getAttribute('position') !== undefined;
    const st = Math.min(1, Math.max(0, strategicT));
    const u = this.uniforms;
    u.uTime.value = this.time;
    u.uWidth.value = 1 + 2.6 * st;
    u.uLift.value = 0.28 + 1.6 * st;
    // Map overlay at strategic zoom: drawn over the hills.
    const over = st > 0.5;
    if (this.ribbonMat.depthTest === over) this.ribbonMat.depthTest = !over;
    this.fillOpacity.value = smoothstep(0.15, 0.7, st) * 0.26;
    this.fillLift.value = 0.5 + 1.5 * st;
    this.fillMat.depthTest = !over;
    if (this.district) this.district.material.depthTest = !over;
    const showFill = this.fillOpacity.value > 0.002;
    if (showFill && this.fields !== null) this.buildFill();
    this.fill.visible = showFill && this.fill.geometry.getAttribute('position') !== undefined;
    this.glintU.uTime.value = this.time;
    this.tint.value = st * DEPOSIT_TINT_MAX;
    this.marks.sync(st, dt);
    this.roads.update(st);
    this.mineClock += dt;
    if (this.mineClock >= MINE_PERIOD) {
      this.mineClock = 0;
      this.hideUnderMines();
    }
    if (this.deposits.glints) this.deposits.glints.visible = st < 0.6;
    if (this.deposits.derricks) this.deposits.derricks.visible = (this.world.playerStates[this.humanPlayer]?.age ?? 1) >= OIL_AGE;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.ribbons.geometry.dispose();
    this.fill.geometry.dispose();
    this.zone.geometry.dispose();
    this.ribbonMat.dispose();
    this.district?.geometry.dispose();
    this.district?.material.dispose();
    this.fillMat.dispose();
    for (const m of [this.deposits.beds, this.deposits.rocks, this.deposits.glints, this.deposits.oil, this.deposits.derricks]) {
      if (!m) continue;
      m.geometry.dispose();
      if (m === this.deposits.glints) (m.material as THREE.Material).dispose();
    }
    this.rockMat.dispose();
    this.bedMat.dispose();
    this.oilMat.dispose();
    this.marks.dispose();
    this.roads.dispose();
  }

  /** Owner colour (linear): the player's, or the neutral grey for the neutral side and unknown owners. */
  private colorOf = (owner: number): THREE.Color => {
    let hex = NEUTRAL_COLOR;
    for (const p of this.world.players) if (p.id === owner) hex = p.neutral === true ? NEUTRAL_COLOR : p.color;
    return this.color.setHex(hex);
  };

  private rebuild(): void {
    const t = this.world.territory;
    const map = this.world.map;
    const fields = new Map<number, Float32Array>();
    const owners = borderLines(t.owner, t.cols, t.rows, t.cell, fields);
    this.ribbons.geometry.dispose();
    this.ribbons.geometry = buildRibbons(map, owners, fields, t.cols, t.rows, t.cell, this.colorOf);
    // The fill waits for strategic zoom (update): most rebuilds happen at street zoom, where it is hidden.
    this.fields = fields;
    this.rebuilds++;
  }

  /**
   * The founding zone ring: cells of the viewer's land, and cells not held by anyone else whose centre lies
   * within FOUND_REACH of it (sim/cities foundingInReach). Nothing while the viewer has no land (a city
   * may then go anywhere).
   */
  private buildZone(hall: boolean): void {
    const t = this.world.territory;
    const me = this.humanPlayer;
    this.zoneVersion = t.version;
    this.zoneHall = hall;
    const districts = this.district ? imperialNetwork(this.world, me) : null;
    if (this.district) {
      this.district.geometry.dispose();
      this.district.geometry = new THREE.BufferGeometry();
    }
    this.zone.geometry.dispose();
    this.zone.geometry = new THREE.BufferGeometry();
    this.zone.removeFromParent();
    if (t.landOf(me) === 0) return;
    const { cols, rows, cell, owner } = t;
    // Only cells near the viewer's land can be in the zone.
    let x0 = cols;
    let x1 = -1;
    let z0 = rows;
    let z1 = -1;
    for (let cz = 0; cz < rows; cz++) {
      for (let cx = 0; cx < cols; cx++) {
        if (owner[cz * cols + cx] !== me) continue;
        if (cx < x0) x0 = cx;
        if (cx > x1) x1 = cx;
        if (cz < z0) z0 = cz;
        if (cz > z1) z1 = cz;
      }
    }
    const pad = Math.ceil(FOUND_REACH / cell) + 1;
    const grid = new Int8Array(cols * rows).fill(-1);
    for (let cz = Math.max(0, z0 - pad); cz <= Math.min(rows - 1, z1 + pad); cz++) {
      for (let cx = Math.max(0, x0 - pad); cx <= Math.min(cols - 1, x1 + pad); cx++) {
        const i = cz * cols + cx;
        const o = owner[i]!;
        const x = (cx + 0.5) * cell, z = (cz + 0.5) * cell;
        if (districts && (!inPlazaZone(districts, x, z, hall) || heightAt(this.world.map, x, z) < this.world.map.waterLevel + 0.3)) continue;
        if (o === me || (hall && o === -1 && t.gapTo(me, x, z, FOUND_REACH) <= FOUND_REACH)) grid[i] = me;
      }
    }
    const fields = new Map<number, Float32Array>();
    const lines = borderLines(grid, cols, rows, cell, fields);
    this.zone.geometry.dispose();
    const color = () => this.color.setHex(this.district ? 0x58ff89 : ZONE_COLOR);
    this.zone.geometry = buildRibbons(this.world.map, lines, fields, cols, rows, cell, color);
    if (this.district) this.district.geometry = buildFill(this.world.map, fields, cols, rows, cell, color);
    if (this.zone.geometry.getAttribute('position') !== undefined) this.group.add(this.zone);
  }

  private buildFill(): void {
    const t = this.world.territory;
    this.fill.geometry.dispose();
    this.fill.geometry = buildFill(this.world.map, this.fields!, t.cols, t.rows, t.cell, this.colorOf);
    this.fields = null;
  }

  /**
   * Gather the footprints of the mines (sites and finished) the viewer may see; when they changed, hide
   * the deposit rocks under them and show the rest. Allocates nothing.
   */
  private hideUnderMines(): void {
    const world = this.world;
    const feet = this.feet;
    let n = 0;
    const list = world.buildings;
    for (let k = 0; k < list.length && n < MAX_MINES; k++) {
      const b = list[k]!;
      if (b.type !== 'mine' || b.state === 'razed' || !buildingSeenBy(world, this.humanPlayer, b)) continue;
      const o = n * 5;
      feet[o] = b.x;
      feet[o + 1] = b.z;
      feet[o + 2] = b.rot;
      feet[o + 3] = b.w;
      feet[o + 4] = b.d;
      n++;
    }
    let same = n === this.feetCount;
    for (let i = 0; same && i < n * 5; i++) same = feet[i] === this.feetWas[i];
    if (same) return;
    this.feetWas.set(feet);
    this.feetCount = n;
    this.deposits.pieces.hideUnder(feet, n);
  }

  /** Trade road meshes (tests and debug). */
  get roadView(): RoadView {
    return this.roads;
  }

  /** War-map deposit markers drawn this frame (tests and debug). */
  get markersDrawn(): number {
    return this.marks.markersDrawn;
  }

  /** Deposit marker draw calls this frame (tests and debug). */
  get markerDrawCalls(): number {
    return this.marks.drawCalls;
  }

  /** Deposit rock vertices drawn (tests and debug). */
  get depositVerticesDrawn(): number {
    return this.deposits.pieces.drawn;
  }

  /** Deposit meshes and pieces (tests and debug). */
  get depositMeshes(): DepositMeshes {
    return this.deposits;
  }

  /** Border vertices (tests and debug). */
  get borderVertexCount(): number {
    return this.ribbons.geometry.getAttribute('position')?.count ?? 0;
  }
}
