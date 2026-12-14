// Rare resources on the map (docs/TECH.md section 31): a low poly prop per kind (a horse corral, spice
// sacks and heaps, silk bales and a loom, a gem outcrop, vine rows and barrels, salt pans and cones)
// and a merchant's stall (an awning in the worker's player colour, a counter with goods) while a
// merchant works the site.
//
// Vision: a site shows once the viewer has explored it and darkens in explored fog with the ground
// (the scene's ground fog uniforms). The stall shows only while the viewer sees it; the gems glint
// only then too. In strategic zoom the props fade out and a marker fades in: a cut gem in the kind's
// colour over a base in the worker's colour (pale while nobody works it or the viewer cannot see).
//
// Draws: every prop is baked onto the terrain into one merged geometry (bake.ts), the explored ones
// picked by its index buffer; the stalls, the two marker parts and the glints are one instanced draw
// each. A frame allocates nothing: per-site culling spheres are kept, instances are handed over in
// typed arrays and uniforms are written only when they change.

import * as THREE from 'three';
import { clamp, smoothstep } from '../../core/math';
import { NEUTRAL_COLOR } from '../../data/players';
import { RARE_RADIUS, type RareKind } from '../../data/rares';
import { civilPhase } from '../../sim/economy';
import type { MapData, RareSite } from '../../sim/map/types';
import type { Squad } from '../../sim/types';
import type { World } from '../../sim/World';
import { createUniforms, type BuildingUniforms } from '../buildings/material';
import { groundLevel } from '../buildings/placement';
import { groundUniformsFor } from '../fog/groundShader';
import { lin } from '../world/palette';
import { RareBake, type RarePlacement } from './bake';
import { RareBatch, RareGlints } from './instances';
import { buildMarkerBase, buildMarkerGem, buildRareModel, buildStallModel, STALL_D, STALL_SERVE, STALL_W, type RareInstanceModel, type RareModel } from './kit';
import { RARE_COLORS, UNWORKED } from './looks';
import { createRareMaterials, type RareMaterials } from './material';

/** Strategic map tint, like the buildings. */
const STRATEGIC_TINT_MAX = 0.75;
/**
 * A merchant at work (the sim's work phase) stands at most this far from its site's centre (m): the
 * sim's spot is the edge, moved up to 8 m onto walkable ground, give or take its arrival radius. A
 * merchant reported at work further off gets no stall.
 */
const AT_WORK = RARE_RADIUS + 11;
/** The stall moves when its merchant stands this far from where it was set up (m). */
const STALL_SHIFT = 1.5;
/** The stall's centre stays at least this far from the site's centre (m), clear of the prop. */
const STALL_MIN = RARE_RADIUS - 0.3;
/** And at most this far: always by its merchant, wherever the sim lets it work. */
const STALL_MAX = AT_WORK - STALL_SERVE;
/** Marker scale as it fades in and at full strategic zoom. */
const MARK_NEAR = 2.6;
const MARK_FAR = 5;
/** The marker gem floats this far over its base (model meters). */
const MARK_LIFT = 0.25;
/** Culling sphere of a site (prop, marker and glints): its centre's height over the ground and radius. */
const CULL_Y = 5;
const CULL_R = 9.5;
/** The ground under the sites is compared this often (s): the dam's flood can change it. */
const WATCH_PERIOD = 0.5;
const GEM_GLINT = lin(0xeef6ff);

interface SiteState {
  readonly site: RareSite;
  readonly kind: RareKind;
  readonly x: number;
  readonly z: number;
  /** Facing of the prop (forward = (sin, cos)). */
  readonly cos: number;
  readonly sin: number;
  /** Ground level under the marker. */
  y: number;
  /** Culling sphere of the prop, its marker and its glints. */
  readonly cull: THREE.Sphere;
  /** Marker colour (linear). */
  readonly mr: number;
  readonly mg: number;
  readonly mb: number;
  /** Vision version the answers below are for. */
  fogV: number;
  explored: boolean;
  /** The viewer sees the site's centre now. */
  visible: boolean;
  /** Squad working the site this frame (-1: none), its owner and where it stands. */
  worker: number;
  owner: number;
  wx: number;
  wz: number;
  /** That squad is in the sim's work phase (not only holding a stall it set up). */
  atWork: boolean;
  /** The stall as set up (false until a merchant is at work): centre, ground level, facing, culling. */
  stall: boolean;
  /** Squad the stall was set up for. */
  stallSquad: number;
  sx: number;
  sz: number;
  sy: number;
  scos: number;
  ssin: number;
  readonly stallCull: THREE.Sphere;
  /** Where the merchant stood when the stall was set up. */
  mx: number;
  mz: number;
  /** Twinkle phase seed. */
  readonly phase: number;
}

const NO_SITES: readonly RareSite[] = [];

export class RareRenderer {
  private readonly world: World;
  private readonly group = new THREE.Group();
  private readonly propU: BuildingUniforms = createUniforms();
  private readonly markU: BuildingUniforms = createUniforms();
  private readonly propMat: RareMaterials;
  private readonly markMat: RareMaterials;
  private readonly list: SiteState[] = [];
  /** Per site index: explored by the viewer (what the merged props show). */
  private readonly shown: boolean[] = [];
  private readonly bake: RareBake | null;
  private readonly propMesh: THREE.Mesh | null;
  private readonly stallModel: RareInstanceModel;
  private readonly gemModel: RareInstanceModel;
  private readonly baseModel: RareInstanceModel;
  private readonly stalls: RareBatch;
  private readonly gemMarks: RareBatch;
  private readonly baseMarks: RareBatch;
  private readonly glows: RareGlints;
  /** Linear colour per player id (the neutral colour for the neutral side), then the neutral colour. */
  private readonly playerRGB: Float32Array;
  /** Height-grid vertices under the sites and their heights when last baked (the flood watch). */
  private readonly watchIdx: Int32Array;
  private readonly watchH: Float32Array;
  private watchClock = 0;
  private viewer: number;
  private visionV = -1;

  private readonly frustum = new THREE.Frustum();
  private readonly projScreen = new THREE.Matrix4();
  private time = 0;
  /** Strategic zoom the fades below are for, the fades and the marker scale. */
  private zoom = -1;
  private coreFade = 1;
  private markFade = 0;
  private glowFade = 1;
  private markK = MARK_NEAR;
  /** Sites drawn (explored), stalls and markers drawn this frame (tests and debug). */
  sitesShown = 0;
  stallsDrawn = 0;
  markersDrawn = 0;
  /** Ground re-bakes after the sim changed the heights (tests and debug). */
  rebakes = 0;

  constructor(scene: THREE.Scene, world: World, viewer: number) {
    this.world = world;
    this.viewer = viewer;
    this.group.name = 'rares';
    scene.add(this.group);
    const ground = groundUniformsFor(scene);
    this.propMat = createRareMaterials(this.propU, ground);
    this.markMat = createRareMaterials(this.markU, ground);

    const color = new THREE.Color();
    const players = world.players;
    this.playerRGB = new Float32Array((players.length + 1) * 3);
    for (let i = 0; i <= players.length; i++) {
      const p = players[i];
      color.setHex(p === undefined || p.id !== i || p.neutral === true ? NEUTRAL_COLOR : p.color);
      this.playerRGB.set([color.r, color.g, color.b], i * 3);
    }

    const map = world.map;
    const sites = map.rares ?? NO_SITES;
    const models = new Map<RareKind, RareModel>();
    const places: RarePlacement[] = [];
    for (let i = 0; i < sites.length; i++) {
      const site = sites[i]!;
      let model = models.get(site.kind);
      if (model === undefined) {
        model = buildRareModel(site.kind);
        models.set(site.kind, model);
      }
      const rot = ((site.id * 2.399963 + 0.9) % (Math.PI * 2)) - Math.PI;
      const c = color.setHex(RARE_COLORS[site.kind]);
      const s: SiteState = {
        site,
        kind: site.kind,
        x: site.x,
        z: site.z,
        cos: Math.cos(rot),
        sin: Math.sin(rot),
        y: 0,
        cull: new THREE.Sphere(new THREE.Vector3(site.x, 0, site.z), CULL_R),
        mr: c.r,
        mg: c.g,
        mb: c.b,
        fogV: -1,
        explored: false,
        visible: false,
        worker: -1,
        owner: -1,
        wx: 0,
        wz: 0,
        atWork: false,
        stall: false,
        stallSquad: -1,
        sx: 0,
        sz: 0,
        sy: 0,
        scos: 1,
        ssin: 0,
        stallCull: new THREE.Sphere(),
        mx: 0,
        mz: 0,
        phase: (i * 0.618034) % 1,
      };
      this.list.push(s);
      this.shown.push(false);
      places.push({ x: s.x, z: s.z, cos: s.cos, sin: s.sin, model });
    }
    this.watchIdx = watchVertices(map, this.list);
    this.watchH = new Float32Array(this.watchIdx.length);
    this.sampleGround();

    if (places.length > 0) {
      this.bake = new RareBake(map, places);
      const mesh = new THREE.Mesh(this.bake.geometry, this.propMat.main);
      mesh.name = 'rares:props';
      mesh.customDepthMaterial = this.propMat.depth;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.visible = false;
      this.group.add(mesh);
      this.propMesh = mesh;
    } else {
      this.bake = null;
      this.propMesh = null;
    }
    this.stallModel = buildStallModel();
    this.gemModel = buildMarkerGem();
    this.baseModel = buildMarkerBase();
    const n = Math.max(4, this.list.length);
    this.stalls = new RareBatch(this.group, this.stallModel.geometry, this.propMat.main, this.propMat.depth, 'rares:stalls', 4);
    this.gemMarks = new RareBatch(this.group, this.gemModel.geometry, this.markMat.main, null, 'rares:marker-gems', n);
    this.baseMarks = new RareBatch(this.group, this.baseModel.geometry, this.markMat.main, null, 'rares:marker-bases', n);
    this.glows = new RareGlints(this.group, 16);
  }

  /** Whose eyes the sites are drawn for (-1: everything). */
  setViewer(player: number): void {
    if (player === this.viewer) return;
    this.viewer = player;
    this.visionV = -1;
    for (const s of this.list) s.fogV = -1;
  }

  sync(alpha: number, dt: number, camera: THREE.Camera, strategicT: number): void {
    void alpha;
    this.time += dt;
    const st = clamp(strategicT, 0, 1);
    if (st !== this.zoom) this.setZoom(st);
    const showModels = this.coreFade > 0;
    const markFade = this.markFade;
    const glowFade = this.glowFade;

    this.stalls.count = 0;
    this.gemMarks.count = 0;
    this.baseMarks.count = 0;
    this.glows.begin();
    this.stallsDrawn = 0;
    this.markersDrawn = 0;

    const list = this.list;
    if (list.length > 0) {
      this.watch(dt);
      camera.updateMatrixWorld();
      this.projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      this.frustum.setFromProjectionMatrix(this.projScreen);
      this.updateFog();
      this.findWorkers();
      for (let i = 0; i < list.length; i++) {
        const s = list[i]!;
        if (s.worker < 0) s.stall = false;
        if (!s.explored) continue;
        let seenStall = false;
        if (s.worker >= 0) {
          this.placeStall(s);
          seenStall = this.seesStall(s);
        }
        if (seenStall && showModels && this.frustum.intersectsSphere(s.stallCull)) this.drawStall(s);
        const inView = this.frustum.intersectsSphere(s.cull);
        if (!inView) continue;
        if (markFade > 0) this.drawMarker(s, seenStall);
        if (s.kind === 'gems' && glowFade > 0 && s.visible) this.glints(i, s);
      }
    }

    this.stalls.commit();
    this.gemMarks.commit();
    this.baseMarks.commit();
    this.glows.end();
    if (this.propMesh !== null) this.propMesh.visible = showModels && this.bake!.drawn > 0;
  }

  /** Draw calls this frame (tests and debug). */
  get drawCalls(): number {
    let n = 0;
    if (this.propMesh?.visible === true) n++;
    if (this.stalls.mesh.visible) n++;
    if (this.gemMarks.mesh.visible) n++;
    if (this.baseMarks.mesh.visible) n++;
    if (this.glows.mesh.visible) n++;
    return n;
  }

  /** Vertices of the merged props drawn (tests and debug). */
  get propVertices(): number {
    return this.bake?.drawn ?? 0;
  }

  /** Glints drawn this frame (tests and debug). */
  get glintCount(): number {
    return this.glows.count;
  }

  dispose(): void {
    this.stalls.dispose();
    this.gemMarks.dispose();
    this.baseMarks.dispose();
    this.stallModel.geometry.dispose();
    this.gemModel.geometry.dispose();
    this.baseModel.geometry.dispose();
    this.glows.dispose();
    this.bake?.dispose();
    this.propMesh?.removeFromParent();
    this.propMat.main.dispose();
    this.propMat.depth.dispose();
    this.markMat.main.dispose();
    this.markMat.depth.dispose();
    this.group.removeFromParent();
    this.list.length = 0;
    this.shown.length = 0;
  }

  // ---- State ----

  /**
   * Fades for a new strategic zoom. Only on change: a number stored in a three.js uniform is boxed, so
   * a steady view allocates nothing. uTime stays put: nothing here sways.
   */
  private setZoom(st: number): void {
    this.zoom = st;
    this.coreFade = 1 - smoothstep(0.45, 0.85, st);
    this.markFade = smoothstep(0.4, 0.8, st);
    this.glowFade = 1 - smoothstep(0.3, 0.6, st);
    this.markK = MARK_NEAR + (MARK_FAR - MARK_NEAR) * smoothstep(0.4, 1, st);
    const pu = this.propU;
    setUniform(pu.uPropFade, 1 - smoothstep(0.2, 0.5, st));
    setUniform(pu.uCoreFade, this.coreFade);
    setUniform(pu.uStrategic, st * STRATEGIC_TINT_MAX);
    const mu = this.markU;
    setUniform(mu.uCoreFade, this.markFade);
    setUniform(mu.uStrategic, st * STRATEGIC_TINT_MAX);
    this.glows.setFade(this.glowFade);
  }

  /** Re-check what the viewer has explored and sees when its vision changed; re-pick the shown props. */
  private updateFog(): void {
    const viewer = this.viewer;
    const vision = this.world.vision;
    const v = viewer >= 0 ? vision.version(viewer) : 0;
    if (v === this.visionV) return;
    this.visionV = v;
    let changed = false;
    let shown = 0;
    const list = this.list;
    for (let i = 0; i < list.length; i++) {
      const s = list[i]!;
      if (s.fogV !== v) {
        s.fogV = v;
        s.explored = viewer < 0 || vision.explored(viewer, s.x, s.z);
        s.visible = viewer < 0 || vision.visible(viewer, s.x, s.z);
      }
      if (this.shown[i] !== s.explored) {
        this.shown[i] = s.explored;
        changed = true;
      }
      if (s.explored) shown++;
    }
    this.sitesShown = shown;
    if (changed && this.bake !== null) this.bake.show(this.shown);
  }

  /**
   * Which merchant works each site (one per site): a squad with the site's rare job in the sim's work
   * phase (standing at its spot and earning, as the UI's site card says), not one still walking there.
   * A merchant that stops working without leaving its stall (a fight at the stall) keeps the stall
   * while it holds the job and stands by it, so the stall does not blink.
   */
  private findWorkers(): void {
    const list = this.list;
    for (let i = 0; i < list.length; i++) {
      const s = list[i]!;
      s.worker = -1;
      s.atWork = false;
    }
    const world = this.world;
    const squads = world.squads;
    const reach = AT_WORK * AT_WORK;
    const hold = STALL_SHIFT * STALL_SHIFT;
    for (let i = 0; i < squads.length; i++) {
      const q = squads[i]!;
      const job = q.job;
      if (job == null || job.kind !== 'rare' || q.destroyed || q.garrison >= 0) continue;
      const s = list[job.site];
      if (s === undefined || s.atWork) continue;
      const so = leadSoldier(q);
      if (so === null) continue;
      const px = so.pos.x;
      const pz = so.pos.z;
      const atWork = civilPhase(world, q) === 'working';
      if (atWork) {
        const dx = px - s.x;
        const dz = pz - s.z;
        if (dx * dx + dz * dz > reach) continue;
      } else {
        if (s.worker >= 0 || !s.stall || s.stallSquad !== q.id) continue;
        const dx = px - s.mx;
        const dz = pz - s.mz;
        if (dx * dx + dz * dz >= hold) continue;
      }
      s.worker = q.id;
      s.atWork = atWork;
      s.owner = q.owner;
      s.wx = px;
      s.wz = pz;
    }
  }

  /** Set the stall up round its merchant, facing out from the site at its rim (again if the merchant moved off). */
  private placeStall(s: SiteState): void {
    if (s.stall && s.stallSquad === s.worker) {
      const dx = s.wx - s.mx;
      const dz = s.wz - s.mz;
      if (dx * dx + dz * dz < STALL_SHIFT * STALL_SHIFT) return;
    }
    s.stall = true;
    s.stallSquad = s.worker;
    s.mx = s.wx;
    s.mz = s.wz;
    let ux = s.wx - s.x;
    let uz = s.wz - s.z;
    const d = Math.hypot(ux, uz);
    if (d < 1e-3) {
      ux = s.sin;
      uz = s.cos;
    } else {
      ux /= d;
      uz /= d;
    }
    // The merchant stands behind the counter, at STALL_SERVE in the stall's frame.
    const r = clamp(d - STALL_SERVE, STALL_MIN, STALL_MAX);
    s.sx = s.x + ux * r;
    s.sz = s.z + uz * r;
    s.ssin = ux;
    s.scos = uz;
    s.sy = groundLevel(this.world.map, s.sx, s.sz, Math.atan2(ux, uz), STALL_W, STALL_D);
    const m = this.stallModel;
    s.stallCull.center.set(s.sx, s.sy + m.height / 2, s.sz);
    s.stallCull.radius = m.radius;
  }

  /** The viewer sees the stall now: the site's centre or the stall itself is in sight. */
  private seesStall(s: SiteState): boolean {
    if (this.viewer < 0 || s.visible) return true;
    return this.world.vision.visible(this.viewer, s.sx, s.sz);
  }

  /** Compare the ground under the sites now and then; bake again if the sim changed it. */
  private watch(dt: number): void {
    this.watchClock += dt;
    if (this.watchClock < WATCH_PERIOD) return;
    this.watchClock = 0;
    const heights = this.world.map.heights;
    const idx = this.watchIdx;
    const was = this.watchH;
    for (let i = 0; i < idx.length; i++) {
      if (heights[idx[i]!] !== was[i]) {
        this.rebake();
        return;
      }
    }
  }

  private rebake(): void {
    this.sampleGround();
    this.bake?.bake(this.world.map);
    for (const s of this.list) s.stall = false;
    this.rebakes++;
  }

  /** Remember the watched heights and set each site's marker level and culling sphere. */
  private sampleGround(): void {
    const map = this.world.map;
    const idx = this.watchIdx;
    for (let i = 0; i < idx.length; i++) this.watchH[i] = map.heights[idx[i]!]!;
    for (const s of this.list) {
      s.y = groundLevel(map, s.x, s.z, 0, RARE_RADIUS, RARE_RADIUS);
      s.cull.center.y = s.y + CULL_Y;
    }
  }

  // ---- Drawing ----

  private drawStall(s: SiteState): void {
    const c = this.playerRGB;
    const o = this.colorAt(s.owner);
    const n = this.stalls.next;
    n[0] = s.sx;
    n[1] = s.sy;
    n[2] = s.sz;
    n[3] = s.scos;
    n[4] = s.ssin;
    n[5] = 1;
    n[6] = c[o]!;
    n[7] = c[o + 1]!;
    n[8] = c[o + 2]!;
    this.stalls.add();
    this.stallsDrawn++;
  }

  /** The strategic marker: the kind's gem over a base in the worker's colour (when the viewer sees it). */
  private drawMarker(s: SiteState, worked: boolean): void {
    const k = this.markK;
    const g = this.gemMarks.next;
    g[0] = s.x;
    g[1] = s.y + k * MARK_LIFT;
    g[2] = s.z;
    g[3] = s.cos;
    g[4] = s.sin;
    g[5] = k;
    g[6] = s.mr;
    g[7] = s.mg;
    g[8] = s.mb;
    this.gemMarks.add();
    const b = this.baseMarks.next;
    b[0] = s.x;
    b[1] = s.y;
    b[2] = s.z;
    b[3] = s.cos;
    b[4] = s.sin;
    b[5] = k;
    if (worked) {
      const c = this.playerRGB;
      const o = this.colorAt(s.owner);
      b[6] = c[o]!;
      b[7] = c[o + 1]!;
      b[8] = c[o + 2]!;
    } else {
      b[6] = UNWORKED[0];
      b[7] = UNWORKED[1];
      b[8] = UNWORKED[2];
    }
    this.baseMarks.add();
    this.markersDrawn++;
  }

  /** The gems' crystal tips catching the light. */
  private glints(i: number, s: SiteState): void {
    const bake = this.bake;
    if (bake === null) return;
    const g = bake.glints;
    const n = this.glows.next;
    const t = this.time;
    const e = bake.glintEnds[i]!;
    for (let k = bake.glintStarts[i]!; k < e; k++) {
      const ph = t * 1.25 + s.phase * 6.28 + k * 2.3;
      const tw = Math.max(0, Math.sin(ph)) ** 6;
      if (tw < 0.02) continue;
      const b = 2.4 * tw;
      n[0] = g[k * 3]!;
      n[1] = g[k * 3 + 1]!;
      n[2] = g[k * 3 + 2]!;
      n[3] = 0.3 + 0.7 * tw;
      n[4] = GEM_GLINT[0] * b;
      n[5] = GEM_GLINT[1] * b;
      n[6] = GEM_GLINT[2] * b;
      this.glows.add();
    }
  }

  /** Offset of an owner's colour in playerRGB (unknown owners get the neutral colour). */
  private colorAt(owner: number): number {
    const n = this.playerRGB.length / 3 - 1;
    return (owner >= 0 && owner < n ? owner : n) * 3;
  }
}

function setUniform(u: THREE.IUniform<number>, v: number): void {
  if (u.value !== v) u.value = v;
}

/** Height-grid vertices within reach of any site (the ground its prop stands on). */
function watchVertices(map: MapData, sites: readonly SiteState[]): Int32Array {
  const res = map.heightRes;
  const reach = RARE_RADIUS + res;
  const out: number[] = [];
  for (const s of sites) {
    const i0 = Math.max(0, Math.floor((s.x - reach) / res));
    const i1 = Math.min(map.hw - 1, Math.ceil((s.x + reach) / res));
    const k0 = Math.max(0, Math.floor((s.z - reach) / res));
    const k1 = Math.min(map.hd - 1, Math.ceil((s.z + reach) / res));
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) out.push(k * map.hw + i);
  }
  return Int32Array.from(out);
}

/** The first living soldier of a squad, or null. */
function leadSoldier(q: Squad): Squad['soldiers'][number] | null {
  const list = q.soldiers;
  for (let i = 0; i < list.length; i++) if (list[i]!.alive) return list[i]!;
  return null;
}
