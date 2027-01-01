// Buildings: procedural low poly kit per nation and era, construction, farms, age-up morph
// (docs/TECH.md sections 22.4, 23.4 and 26.6).
//
// Every model (type x nation x era, or a wonder or landmark variant) is built on first use and cached
// (models.ts). Buildings of one model share one instanced draw; sites, rubble and crop layers have
// their own. Instances are rewritten each frame after CPU culling, so 150 buildings cost a few dozen
// draw calls and no per-frame allocations. The renderer keeps its own displayed era per building: when
// the owner ages up, a ring of light sweeps out from the capital and each building swaps to its new
// model (with a pop, dust and a moment of scaffolding) as the ring passes. In strategic zoom the models
// dither away into footprint blocks in the owner's colour, props first. Wall pieces (walls, gates,
// towers), traps and the Fortify ghost are drawn by the FortRenderer (render/forts), which this renderer
// owns and calls each frame; castle ditches and moats by its DitchView (render/forts/ditches.ts, play-test
// round 3). Every placed building is drawn at its own footprint (Building.w and d).
//
// Milestone 7: wonders draw their own WonderDef model (Building.variant) whoever owns them; the
// evolving landmark shows its holder's age (the neutral side's is the stone circle) and evolves with a
// pop; signal towers and dams are drawn in their site's nation flavour; buildings of the neutral side
// take the neutral grey and the flavour of their city-state. Fog of war (setViewer): enemy buildings
// draw only once the viewer has seen them, and while out of sight they stay as last seen, even after
// they are gone, until the viewer looks again.
//
// Play-test round 10: a Town Hall's model follows its city's level and the owner's age within the era
// (models.ts hallVariant). A level change swaps it at once with a pop, dust and a moment of scaffolding;
// an age change waits for the ring like every other building.
//
// Play-test round 11: a building its owner deletes (sim/demolish) is drawn coming down instead of as a
// ruin: it shakes, sinks, leans and crumbles with dust (render/effects/collapse.ts) until the sim takes
// it out of the world.

import * as THREE from 'three';
import { clamp, smoothstep } from '../../core/math';
import { eraOfAge } from '../../data/ages';
import { BUILDINGS, type BuildingTypeId } from '../../data/buildings';
import type { NationId } from '../../data/nations';
import { NEUTRAL_COLOR } from '../../data/players';
import { getWonder } from '../../data/wonders';
import { collapseOf, COLLAPSE_TIME, type Collapse } from '../../sim/demolish';
import { buildingFire, canSustainFire } from '../../sim/combat/torches';
import type { Building, BuildingState, SimEvent } from '../../sim/types';
import type { FortPlan } from '../../sim/forts';
import { TRAVEL_TIME } from '../../sim/forts/drawbridge';
import { SIM_DT, type World } from '../../sim/World';
import { lin } from '../world/palette';
import { AgeWaves } from './AgeWave';
import { ModelBatch, NO_CLIP } from './Batch';
import { StrategicBlocks } from './Blocks';
import { DrawbridgeMotion } from './Drawbridge';
import { Dust } from './Dust';
import { footprintVisible, HostileTable } from './fog';
import { Ghost } from './Ghost';
import { PAD_Y } from './kit/parts';
import { BuildingLooks, clampAge, eraFixed, type Look, publishShownBuildings, type ShownBuilding } from './looks';
import { hallVariant, hasCropRows, KEY_COUNT, ModelCache, nationIndex, ornateAge, variantKey, wonderIndex, wonderOf, type BuildingModel } from './models';
import { createBuildingMaterials, createUniforms, type BuildingMaterials, type BuildingUniforms } from './material';
import { CampView } from '../camps/CampView';
import { cutFireClip, fireClipOf } from '../effects/burning';
import { FireFrame, Timbers } from './FireFrame';
import { collapseDustBetween, collapsePose, type CollapseDust, type CollapsePose } from '../effects/collapse';
import { groundUniformsFor } from '../fog/groundShader';
import { DitchView } from '../forts/ditches';
import { FortRenderer, isPieceType } from '../forts/FortRenderer';
import { FootprintOutline } from './Outline';
import { fieldTilt, siteClip, standLevel, type Tilt } from './placement';
import { woodlandVariants } from './woodlandProjects';
import { serviceLook, serviceVariant } from './serviceLooks';
import { legacyService } from '../../data/legacy';
import { residents } from './courtyard';
import { Townspeople } from './townspeople';
import { TemplePaths } from './TemplePaths';
import { Errands } from './Errands';
import { Pilgrims } from './Pilgrims';
import { hasStud, Stud } from './Stud';
import { hasWingFolk, wingFolk } from './wingFolk';
import { ElephantYard } from './ElephantYard';
import { Pasture } from './Pasture';
import { Yards } from './yards';

/** Pop when a building finishes or changes era (s) and how much it swells. */
const POP_TIME = 0.5;
/** Seconds a landed camp's tent takes to go up. */
const UNFOLD_TIME = 1.8;
const POP_DONE = 0.05;
const POP_ERA = 0.12;
/** Scaffolding stays up this long after an era swap (s). */
const MORPH_SCAFFOLD = 1.6;
/** One crop cycle: sow, grow, ripen, harvest (s). Without workers the crops grow slowly. */
const CROP_CYCLE = 90;
const CROP_IDLE_RATE = 0.15;
/** Even the shortest shoots must clear the raised furrows and the water of a paddy. */
const CROP_MIN = 0.32;
/** How far the strategic map tint goes (same as the terrain). */
const STRATEGIC_TINT_MAX = 0.75;
/** Construction progress eases toward the sim's value at this rate (1/s). */
const PROGRESS_EASE = 6;
/** Selection outline: margin outside the footprint and strip width (m, close view). */
const SEL_MARGIN = 0.45;
const SEL_WIDTH = 0.32;
/** Outlines are rebuilt at least this often while something is selected (s). */
const SEL_REFRESH = 0.5;
/** Strategic block heights (m). */
const BLOCK_H_HALL = 5.5;
const BLOCK_H = 3;
const BLOCK_H_FARM = 0.45;
const BLOCK_H_FORT = 4.2;
const BLOCK_H_WONDER = 8;
const BLOCK_H_SITE = 4.6;
const BLOCK_H_DAM = 2.2;
/** Wave reach past the owner's farthest building (m). */
const WAVE_MARGIN = 30;
const WAVE_MIN = 80;

/** Crop colours: just sown, young, grown, ripe, stubble. */
const CROP_SOWN = lin(0x7f8a46);
const CROP_YOUNG = lin(0x9cc45a);
const CROP_GREEN = lin(0x5c9a34);
const CROP_RIPE = lin(0xdcb445);
const CROP_STUBBLE = lin(0xb19c5e);

/** Fog state of a building for the viewer. */
const enum Fog {
  /** Drawn from the sim (own, allied, no viewer, or in sight). */
  Live,
  /** Seen before, out of sight: drawn as last seen. */
  Memory,
  /** Never seen: not drawn. */
  Unseen,
}

interface BState {
  b: Building;
  id: number;
  type: BuildingTypeId;
  owner: number;
  /** Nation whose kit draws it (owner's, or the site or city-state flavour). */
  nation: NationId;
  /** Nation flavour of its place (map sites and neutral buildings). */
  flavour: NationId;
  /** Era shown (render's own; switches when the age-up ring passes). */
  era: number;
  /** Model variant: a WONDERS index, a landmark age, or -1. */
  variant: number;
  key: number;
  model: BuildingModel;
  state: BuildingState;
  x: number;
  y: number;
  /** Terrain tilt of a field or bridge, as rise per meter along local x and z. */
  gx: number;
  gz: number;
  z: number;
  rot: number;
  cos: number;
  sin: number;
  /** Footprint (Building.w and d) and the stretch of the model to it. */
  w: number;
  d: number;
  kx: number;
  kz: number;
  /** Displayed construction fraction 0..1. */
  progress: number;
  pop: number;
  popAmp: number;
  scaffold: number;
  /** Crop cycle phase 0..1 (farms). */
  crop: number;
  /** Last visible drawbridge angle as a fraction of its travel. */
  lift: number;
  seen: number;
  /** Fog: what the viewer sees of it, and the vision version that answer is for. */
  fog: Fog;
  fogV: number;
  /** It left the world while the viewer could not see it: kept as last seen. */
  gone: boolean;
  /** Play-test round 11: seconds since its owner deleted it (it is coming down), or -1. */
  collapse: number;
  /** Seconds left of a camp's tent going up. */
  unfold: number;
  /** Sim time it was deleted. */
  collapseStart: number;
  /** It was still a site when deleted (drawn as its scaffolding). */
  collapseSite: boolean;
  /** Collapse time its dust was thrown up to (-1: none yet). */
  collapseDust: number;
  frame?: FireFrame;
  fireCut: number;
}

export class BuildingRenderer {
  private readonly world: World;
  private readonly group = new THREE.Group();
  private readonly visitors = new Townspeople(this.group);
  private paths?: TemplePaths;
  private pasture?: Pasture;
  private stud?: Stud;
  private elephants?: ElephantYard;
  private readonly yards: Yards;
  private readonly courtyards: BState[] = [];
  private readonly temples: BState[] = [];
  /** The building each courtyard's causeway leads to. */
  private readonly hosts = new Map<BState, BState>();
  private readonly chain: BState[] = [];
  private readonly pilgrims: Pilgrims;
  /** Who fetches and carries for the eastern nations' buildings (Errands.ts). */
  private readonly errands: Errands;
  private readonly busy: BState[] = [];
  private readonly eye = new THREE.Vector3();
  private readonly cache = new ModelCache();
  private readonly uniforms: BuildingUniforms = createUniforms();
  private readonly materials: BuildingMaterials;
  private readonly main: (ModelBatch | undefined)[] = new Array(KEY_COUNT);
  private readonly sites: (ModelBatch | undefined)[] = new Array(KEY_COUNT);
  private readonly ruins: (ModelBatch | undefined)[] = new Array(KEY_COUNT);
  private readonly crops: (ModelBatch | undefined)[] = [undefined, undefined, undefined];
  /** Every batch made so far, for the per-frame reset and commit. */
  private readonly batches: ModelBatch[] = [];
  private readonly blocks: StrategicBlocks;
  private readonly dust: Dust;
  private timbers?: Timbers;
  private readonly waves: AgeWaves;
  private readonly ghost: Ghost;
  private readonly outline: FootprintOutline;
  private readonly forts: FortRenderer;
  /** Castle ditches and moats (play-test round 3), drawn on the ground as one mesh. */
  private readonly ditches: DitchView;
  private bridges?: DrawbridgeMotion;
  /** Siege camp rings (play-test round 5): rest radius and the progress ring of a camp going up. */
  private readonly camps: CampView;
  private readonly hostile: HostileTable;
  /** Who the scene is drawn for (-1: everyone's view). */
  private viewer = -1;
  /** The viewer's vision version this frame. */
  private visionV = 0;

  private readonly byId = new Map<number, BState>();
  private readonly list: BState[] = [];
  /** Owner id to colour. */
  private readonly ownerColor: number[] = [];
  /** Which model each building is drawn with (nation, era, variant; shared with the chimney smoke). */
  private readonly looks: BuildingLooks;
  /** Let fire and smoke follow the displayed model and its placement during age changes. */
  private readonly shownBuilding: ShownBuilding = (id) => this.byId.get(id) ?? this.forts.placedPiece(id);

  /** Models to build ahead of the age-up ring, one per frame (type, nation, era, site, variant). */
  private readonly warm: [BuildingTypeId, NationId, number, boolean, number][] = [];
  /** Per owner: the age whose models were queued while it was being researched. */
  private readonly prewarmed: number[] = [];

  private readonly selected: number[] = [];
  private selDirty = false;
  private selTimer = 0;
  private selStrategic = -1;

  private readonly frustum = new THREE.Frustum();
  private readonly projScreen = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private readonly tmpColor = new THREE.Color();
  private readonly look: Look = { nation: 'england', era: 1, variant: -1 };
  private readonly tilt: Tilt = { y: 0, gx: 0, gz: 0 };
  private readonly pose: CollapsePose = { dx: 0, dz: 0, dy: 0, gx: 0, gz: 0, sy: 1, clip: NO_CLIP, block: 1 };
  /** The building whose collapse dust is being thrown (collapseBurst). */
  private dustOf: BState | null = null;
  private readonly collapseBurst = (d: CollapseDust): void => {
    const s = this.dustOf!;
    this.dust.burst(s.x, s.y + d.rise * s.model.height, s.z, s.rot, s.w * d.ring, s.d * d.ring, d.n, d.size);
  };

  private lastSeq: number;
  private pass = 0;
  private time = 0;
  /** Sim time drawn this frame (between the last two ticks, like the units). */
  private now = 0;
  private frames = 0;
  private showModels = true;
  private showBlocks = false;
  private readonly onEvent = (e: SimEvent): void => this.handleEvent(e);

  constructor(scene: THREE.Scene, world: World) {
    this.world = world;
    this.group.name = 'buildings';
    scene.add(this.group);
    this.materials = createBuildingMaterials(this.uniforms);
    this.blocks = new StrategicBlocks(this.group);
    this.dust = new Dust(this.group);
    this.yards = new Yards(this.group, world.map, this.uniforms.uStrategic, groundUniformsFor(scene));
    this.waves = new AgeWaves(this.group, world.map);
    this.ghost = new Ghost(this.group, this.cache, world.map);
    this.outline = new FootprintOutline(this.group, world.map, 0.9, 6, 'building-outline');
    this.hostile = new HostileTable(world);
    this.lastSeq = world.events.lastSeq;
    this.looks = new BuildingLooks(world);
    publishShownBuildings(world, this.shownBuilding, true);
    for (const p of world.players) this.ownerColor[p.id] = p.neutral === true ? NEUTRAL_COLOR : p.color;
    this.forts = new FortRenderer({
      world,
      parent: this.group,
      materials: this.materials,
      blocks: this.blocks,
      dust: this.dust,
      nationOf: (owner, b) => (b === undefined ? this.nationOf(owner) : this.looks.neutral(owner) ? this.flavourOf(b) : (world.players[owner]?.nation ?? this.nationOf(owner))),
      colorOf: (owner) => this.colorOf(owner),
    });
    this.ditches = new DitchView(this.group, scene, world);
    this.camps = new CampView(this.group, world);
    const standing = (id: number) => {
      const s = this.byId.get(id);
      return s?.state === 'done' ? s : undefined;
    };
    this.errands = new Errands(world, this.visitors, standing);
    this.pilgrims = new Pilgrims(world, this.visitors, standing);
  }

  /** Map blocks and construction dust can first appear together as the view widens. */
  prepareZoom(compile: (object: THREE.Object3D) => void): void {
    compile(this.blocks.mesh);
    compile(this.dust.mesh);
  }

  refreshGround(): void {
    for (const s of this.list) this.place(s);
    this.yards.refresh();
    this.forts.refreshGround();
  }

  /** Draw every building for this frame (construction progress, morphs, fades in strategic zoom). */
  sync(alpha: number, dt: number, camera: THREE.Camera, strategicT: number): void {
    this.now = this.world.time - (1 - alpha) * SIM_DT;
    this.time += dt;
    const st = clamp(strategicT, 0, 1);
    const u = this.uniforms;
    u.uTime.value = this.time;
    u.uPropFade.value = 1 - smoothstep(0.2, 0.5, st);
    u.uCoreFade.value = 1 - smoothstep(0.45, 0.85, st);
    u.uStrategic.value = st * STRATEGIC_TINT_MAX;
    this.showModels = u.uCoreFade.value > 0;
    const blockFade = smoothstep(0.4, 0.8, st);
    this.showBlocks = blockFade > 0;

    this.lastSeq = this.world.events.forEachSince(this.lastSeq, this.onEvent);
    this.waves.update(dt);
    // Ahead of a running ring: one model per frame. While an age is only being researched: one every
    // few frames, so the builds spread out.
    if (this.warm.length > 0 && (this.waves.running || (this.frames & 3) === 0)) this.warmOne();

    camera.updateMatrixWorld();
    this.projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projScreen);
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    this.visitors.begin(this.now);
    this.courtyards.length = this.temples.length = 0;
    this.pilgrims.begin(this.now);
    this.busy.length = 0;
    this.errands.begin(this.now);

    const batches = this.batches;
    for (let i = 0; i < batches.length; i++) batches[i]!.count = 0;
    this.blocks.begin();
    this.yards.begin();

    const pass = ++this.pass;
    const buildings = this.world.buildings;
    const viewer = this.viewer;
    this.visionV = viewer >= 0 ? this.world.vision.version(viewer) : 0;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i]!;
      if (isPieceType(b.type) || b.type === 'ditch') continue;
      // A concealed siege fort (GDD 8.9) is not drawn for other sides (allies share vision and see it).
      if (viewer >= 0 && b.concealed && this.hostile.fogged(viewer, b.owner)) continue;
      let s = this.byId.get(b.id);
      if (s === undefined || s.b !== b) s = this.create(b, s);
      s.seen = pass;
      this.updateFog(s);
      if (s.fog === Fog.Unseen) continue;
      if (s.fog === Fog.Live) this.step(s, dt);
      else this.tick(s, dt);
      if (s.nation==='khmer' && s.fog===Fog.Live && s.state==='done' && s.collapse<0 && this.showModels) {
        if (b.annexOf !== undefined) this.courtyards.push(s);
        else if (b.service==='kh_temple') this.temples.push(s);
      }
      if (s.fog === Fog.Live && s.state === 'done' && this.showModels) this.busy.push(s);
      this.draw(s);
    }
    // Buildings that left the world: gone, unless the viewer remembers them standing there.
    const list = this.list;
    for (let i = list.length - 1; i >= 0; i--) {
      const s = list[i]!;
      if (s.seen === pass) continue;
      if (this.remembered(s)) {
        s.seen = pass;
        this.tick(s, dt);
        this.draw(s);
        continue;
      }
      this.byId.delete(s.id);
      list[i] = list[list.length - 1]!;
      list.pop();
      this.selDirty = true;
    }

    if (this.temples.length || this.paths) this.drawTemplePaths();
    this.elephants?.begin();
    this.drawErrands();
    this.elephants?.end(u.uPropFade.value);
    for (let i = 0; i < batches.length; i++) batches[i]!.commit();
    this.visitors.end(u.uPropFade.value);
    this.forts.sync(dt, this.frustum, this.showModels, this.showBlocks, u.uPropFade.value > 0, u.uCoreFade.value, this.now);
    if (this.forts.takeRemoved()) this.selDirty = true;
    this.yards.end(this.showModels);
    this.ditches.sync();
    this.camps.sync(st);
    this.blocks.end(blockFade);
    this.dust.update(dt);
    this.updateOutline(dt, st);
    this.frames++;
  }

  /**
   * Placement ghost for the build cursor: a see-through model of `type` for `owner` at (x, z) facing
   * `rot`, tinted green when valid and red when not. A wonder ghost shows `variant` (its WonderDef
   * id; without one, the owner's wonder of its era). Pass null to hide it.
   */
  setGhost(type: BuildingTypeId | null, owner: number, x: number, z: number, rot: number, valid: boolean, variant: string | null = null): void {
    if (type === null) {
      this.ghost.set(null, 'japan', 1, 0, 0, 0, false);
      return;
    }
    const age = this.world.playerStates[owner]?.age ?? 1;
    // A new Town Hall founds a level 1 city.
    const v = type === 'wonder' ? wonderIndex(variant) : type === 'landmark' ? clampAge(age) : type === 'town_hall' ? hallVariant(1, ornateAge(age)) : -1;
    const nation = this.world.players[owner]?.nation ?? this.looks.modelNation(owner, type);
    const service = legacyService(nation, type);
    this.ghost.set(type, service ? nation : this.looks.modelNation(owner, type), eraOfAge(age), x, z, rot, valid,
      serviceVariant(nation, type, v, service));
  }

  /**
   * Whose eyes the scene is drawn for (TECH 23.5 and 24.7): enemy buildings and wall pieces show only
   * once the viewer has seen them and stay as last seen out of sight; other players' traps the viewer
   * has not seen and their concealed buildings are not drawn. -1 draws everything.
   */
  setViewer(player: number): void {
    if (player === this.viewer) return;
    this.viewer = player;
    this.forts.viewer = player;
    this.ditches.viewer = player;
    this.camps.viewer = player;
    // Every building's fog answer is for the old viewer.
    for (const s of this.list) s.fogV = -1;
    this.selDirty = true;
  }

  /**
   * Fortify ghost (TECH 23.5): every planned piece drawn see-through in its style, green when the plan
   * can be placed and red when not. Null hides it.
   */
  setFortGhost(plan: FortPlan | null, valid: boolean): void {
    this.forts.setGhost(plan, valid);
  }

  /** Trap placement ghost: the marker of trap `type` at (x, z) with its radius ring. Null hides it. */
  setTrapGhost(type: string | null, x: number, z: number, valid: boolean): void {
    this.forts.setTrapGhost(type, x, z, valid);
  }

  /** Outline the given building ids (selection). */
  setSelected(ids: readonly number[]): void {
    const sel = this.selected;
    let same = sel.length === ids.length;
    for (let i = 0; same && i < ids.length; i++) if (sel[i] !== ids[i]) same = false;
    if (same) return;
    sel.length = 0;
    for (let i = 0; i < ids.length; i++) sel.push(ids[i]!);
    this.selDirty = true;
  }

  /** Visible instanced draws this frame (debug stats and tests); shadows add one per casting batch. */
  get drawCalls(): number {
    let n = this.forts.drawCalls + this.visitors.drawCalls + (this.elephants?.drawCalls ?? 0);
    for (const b of this.batches) if (b.mesh.visible) n++;
    if (this.blocks.mesh.visible) n++;
    if (this.outline.mesh.visible) n++;
    if (this.dust.mesh.visible) n++;
    if (this.yards.mesh.visible) n++;
    return n;
  }

  get visibleResidents(): number {
    return this.visitors.visible;
  }

  /** Buildings drawn as models this frame, wall pieces and joints included (debug stats and tests). */
  get drawnModels(): number {
    let n = this.forts.drawnPieces;
    for (const b of this.batches) n += b.count;
    if (this.bridges) n -= this.bridges.deck.count + this.bridges.links.count;
    if (this.paths) n -= this.paths.batch.count;
    if (this.pasture) for (const batch of this.pasture.batches) n -= batch.count;
    return n;
  }

  /** The fort renderer (walls, gates, towers, traps; tests and tools). */
  get fortRenderer(): FortRenderer {
    return this.forts;
  }

  /** Displayed era of a building (tests and debug), or 0 when unknown. */
  displayedEra(id: number): number {
    return this.byId.get(id)?.era ?? this.forts.pieceInfo(id)?.era ?? 0;
  }

  /** The model a building is drawn with now (tests and debug), or null when unknown. */
  displayedModel(id: number): BuildingModel | null {
    return this.byId.get(id)?.model ?? null;
  }

  /** The model variant a building is drawn with now (tests and debug), or -1 when unknown. */
  displayedVariant(id: number): number {
    return this.byId.get(id)?.variant ?? -1;
  }

  /** Whether a building shows the scaffolding of a model swap or of its construction (tests and debug). */
  scaffolded(id: number): boolean {
    const s = this.byId.get(id);
    return s !== undefined && (s.state === 'site' || s.scaffold > 0);
  }

  /**
   * What the viewer sees of a building (tests and debug): 'live' (drawn from the sim), 'memory' (as
   * last seen), 'unseen' (not drawn), or null when the renderer does not know it.
   */
  fogOf(id: number): 'live' | 'memory' | 'unseen' | null {
    const s = this.byId.get(id);
    if (s === undefined) return this.forts.fogOf(id);
    return s.fog === Fog.Live ? 'live' : s.fog === Fog.Memory ? 'memory' : 'unseen';
  }

  /** The model cache (tests and tools). */
  get models(): ModelCache {
    return this.cache;
  }

  /** True while an age-up ring is sweeping. */
  get waveRunning(): boolean {
    return this.waves.running;
  }

  dispose(): void {
    publishShownBuildings(this.world, this.shownBuilding, false);
    for (const b of this.batches) b.dispose();
    this.batches.length = 0;
    this.blocks.dispose();
    this.dust.dispose();
    this.timbers?.batch.mesh.geometry.dispose();
    this.yards.dispose();
    this.waves.dispose();
    this.ghost.dispose();
    this.outline.dispose();
    this.forts.dispose();
    this.ditches.dispose();
    this.bridges?.disposeGeometry();
    this.camps.dispose();
    this.visitors.dispose();
    this.paths?.dispose();
    this.elephants?.dispose();
    if (this.pasture) for (const batch of this.pasture.batches) batch.mesh.geometry.dispose();
    this.materials.main.dispose();
    this.materials.site.dispose();
    this.materials.depth.dispose();
    this.cache.dispose();
    this.group.removeFromParent();
    this.byId.clear();
    this.list.length = 0;
  }

  // ---- State ----

  private nationOf(owner: number): NationId {
    return this.looks.nationOf(owner);
  }

  private colorOf(owner: number): THREE.Color {
    return this.tmpColor.setHex(this.ownerColor[owner] ?? NEUTRAL_COLOR);
  }

  /** Nation flavour of a neutral building or a map site (see BuildingLooks.flavourOf). */
  private flavourOf(b: Building): NationId {
    return this.looks.flavourOf(b);
  }

  /** The nation, era and variant a building's model is drawn with now (`flavour`: its place's). */
  private lookOf(b: Building, flavour: NationId, out: Look): void {
    this.looks.lookOf(b, flavour, out);
  }

  private create(b: Building, old: BState | undefined): BState {
    if (old !== undefined) {
      const i = this.list.indexOf(old);
      if (i >= 0) this.list.splice(i, 1);
    }
    const look = this.look;
    const flavour = this.flavourOf(b);
    this.lookOf(b, flavour, look);
    const model = this.cache.model(b.type, look.nation, look.era, look.variant);
    const w = b.w > 0 ? b.w : model.w;
    const d = b.d > 0 ? b.d : model.d;
    const s: BState = {
      b,
      id: b.id,
      type: b.type,
      owner: b.owner,
      nation: look.nation,
      flavour,
      era: look.era,
      variant: look.variant,
      key: variantKey(b.type, look.nation, look.era, look.variant),
      model,
      state: b.state,
      x: b.x,
      y: 0,
      gx: 0,
      gz: 0,
      z: b.z,
      rot: b.rot,
      cos: Math.cos(b.rot),
      sin: Math.sin(b.rot),
      w,
      d,
      kx: w / model.w,
      kz: d / model.d,
      progress: clamp(b.progress / buildTimeOf(b), 0, 1),
      pop: 0,
      popAmp: 0,
      scaffold: 0,
      crop: this.frames === 0 ? ((b.id * 0.618034) % 1) : 0,
      lift: b.drawbridge?.lift ?? 0,
      seen: 0,
      fog: Fog.Live,
      fogV: -1,
      gone: false,
      unfold: 0,
      collapse: -1,
      collapseStart: 0,
      collapseSite: false,
      collapseDust: -1,
      fireCut: 0,
    };
    this.place(s);
    this.byId.set(b.id, s);
    this.list.push(s);
    this.updateFog(s);
    // Nothing appears instantly (GDD 3): new sites and buildings kick up dust. Not at load or unseen.
    if (this.frames > 0 && s.fog === Fog.Live) this.dust.burst(s.x, s.y, s.z, s.rot, w, d, b.state === 'site' ? 10 : 16, 0.9);
    // A camp comes off its wagons: the tents go up.
    if (this.frames > 0 && s.fog === Fog.Live && b.state === 'done' && this.world.players[b.owner]?.nation === 'mongols') s.unfold = UNFOLD_TIME;
    return s;
  }

  /**
   * Where a building stands (render/buildings/placement.ts): a farm field lies on a plane fitted to
   * its ground, dams sit with their crest at the banks, everything else on the highest ground under it.
   */
  private place(s: BState): void {
    const map = this.world.map;
    if (s.type === 'farm' || s.type === 'drawbridge') {
      const t = fieldTilt(map, s.x, s.z, s.rot, s.w, s.d, this.tilt);
      s.y = t.y;
      s.gx = t.gx;
      s.gz = t.gz;
      return;
    }
    s.y = standLevel(map, s);
    s.gx = 0;
    s.gz = 0;
  }

  private targetEra(b: Building): number {
    return this.looks.targetEra(b);
  }

  /** Refresh what the viewer sees of a building (only when the vision version moved). */
  private updateFog(s: BState): void {
    const viewer = this.viewer;
    if (viewer < 0 || !this.hostile.fogged(viewer, s.b.owner)) {
      s.fog = Fog.Live;
      s.fogV = -1;
      return;
    }
    if (s.fogV === this.visionV) return;
    s.fogV = this.visionV;
    const v = this.world.vision;
    if (!v.buildingSeen(viewer, s.b)) s.fog = Fog.Unseen;
    else s.fog = footprintVisible(v, viewer, s.b.x, s.b.z, s.b.rot, s.w, s.d) ? Fog.Live : Fog.Memory;
  }

  /** A building gone from the world stays drawn while the viewer has not looked at its place again. */
  private remembered(s: BState): boolean {
    const viewer = this.viewer;
    if (viewer < 0 || s.fog === Fog.Unseen || !this.hostile.fogged(viewer, s.owner)) return false;
    if (!s.gone || s.fogV !== this.visionV) {
      s.gone = true;
      s.fogV = this.visionV;
      s.fog = footprintVisible(this.world.vision, viewer, s.x, s.z, s.rot, s.w, s.d) ? Fog.Live : Fog.Memory;
    }
    return s.fog === Fog.Memory;
  }

  /** Follow the sim: owner, place, state transitions, era and variant swaps; tick animations. */
  private step(s: BState, dt: number): void {
    const b = s.b;
    const look = this.look;
    if (b.owner !== s.owner) {
      s.owner = b.owner;
      this.lookOf(b, s.flavour, look);
      this.setLook(s, look.nation, s.era, look.variant);
      this.selDirty = true;
    }
    const w = b.w > 0 ? b.w : s.model.w;
    const d = b.d > 0 ? b.d : s.model.d;
    if (b.x !== s.x || b.z !== s.z || b.rot !== s.rot || w !== s.w || d !== s.d) {
      s.x = b.x;
      s.z = b.z;
      s.rot = b.rot;
      s.cos = Math.cos(b.rot);
      s.sin = Math.sin(b.rot);
      s.w = w;
      s.d = d;
      s.kx = w / s.model.w;
      s.kz = d / s.model.d;
      this.place(s);
      s.flavour = this.flavourOf(b);
      s.fogV = -1;
      this.selDirty = true;
    }
    // A deleted building comes down instead of turning to a ruin (play-test round 11).
    if (s.collapse < 0) {
      const c = collapseOf(this.world, b.id);
      if (c !== undefined) this.startCollapse(s, c);
    }
    if (b.state !== s.state) {
      if (b.state === 'done' && s.state === 'site') {
        this.dust.burst(s.x, s.y, s.z, s.rot, s.w, s.d, 14, 1.0);
        s.pop = POP_TIME;
        s.popAmp = POP_DONE;
        s.crop = 0;
      } else if (b.state === 'razed' && s.collapse < 0) {
        this.dust.burst(s.x, s.y, s.z, s.rot, s.w * 0.8, s.d * 0.8, 28, 1.6);
      }
      // A rebuilt foundation (GDD 7.2) starts low: its old progress was the finished building's.
      if (b.state === 'site') s.progress = clamp(b.progress / buildTimeOf(b), 0, 1);
      s.state = b.state;
    }
    if (eraFixed(s.type)) {
      // Wonders keep their look; the landmark evolves with its holder's age; sites change their
      // wonder when the sim sets a new variant.
      this.lookOf(b, s.flavour, look);
      if (look.variant !== s.variant || look.nation !== s.nation) {
        const evolve = s.type === 'landmark' && s.variant >= 1 && s.state === 'done' && this.frames > 0;
        this.setLook(s, look.nation, s.era, look.variant);
        if (evolve) {
          s.pop = POP_TIME;
          s.popAmp = POP_ERA;
          s.scaffold = MORPH_SCAFFOLD;
          this.dust.burst(s.x, s.y, s.z, s.rot, s.w, s.d, 16, 1.2);
        }
      }
    } else {
      const target = this.targetEra(b);
      // A Town Hall also follows its city's level and the owner's age within the era (its variant).
      let variant = s.variant;
      if ((s.nation === 'haudenosaunee' && woodlandVariants(s.type) > 1) ||
          b.service || b.additions?.length || serviceLook(s.variant)) {
        // Projects and services update in place even during the age wave.
        this.lookOf(b, s.flavour, look);
        variant = look.variant;
        if (variant !== s.variant || look.nation !== s.nation) this.setLook(s, look.nation, s.era, variant);
      } else if (s.type === 'town_hall' || (s.type === 'farm' && s.nation === 'mongols') || b.floor || b.sich) {
        this.lookOf(b, s.flavour, look);
        variant = look.variant;
      }
      if (target !== s.era || variant !== s.variant) {
        const wave = this.waves.of(s.owner);
        if (wave === null) {
          // No ring: a captured or rebuilt building changes at once; a Town Hall that grew a level shows it.
          const grew = target === s.era && s.state === 'done' && this.frames > 0;
          this.setLook(s, s.nation, target, variant);
          if (grew && (s.type === 'town_hall' || b.floor || b.sich)) this.morph(s, 14, 1.1);
        } else if (wave.r >= Math.hypot(s.x - wave.x, s.z - wave.z)) {
          this.setLook(s, s.nation, target, variant);
          this.morph(s, 12, 1.0);
        }
      }
    }
    const research = b.research;
    if (research !== null && research.id === 'age') this.prewarm(b);
    const want = clamp(b.progress / buildTimeOf(b), 0, 1);
    s.progress += (want - s.progress) * Math.min(1, dt * PROGRESS_EASE);
    if (b.type === 'farm' && b.state === 'done') {
      s.crop += (dt / CROP_CYCLE) * (b.workers.length > 0 ? 1 : CROP_IDLE_RATE);
      if (s.crop >= 1) s.crop -= 1;
    }
    if (b.drawbridge) {
      // Interpolate on the sim clock. Memory in fog keeps the last visible position.
      const { lift, raised } = b.drawbridge;
      const lag = lift > 0 && lift < 1 ? (this.world.time - this.now) / TRAVEL_TIME : 0;
      s.lift = clamp(lift + (raised ? -lag : lag), 0, 1);
    }
    this.tick(s, dt);
    // An occupied district keeps its current roof and workshops while a floor is added.
    if (b.floorProgress !== undefined && s.collapse < 0) s.scaffold = MORPH_SCAFFOLD;
    const lit = buildingFire(this.world, b) > 0;
    if (s.frame || lit) {
      if (s.state === 'done' && canSustainFire(b) && (lit || b.integrity < b.maxIntegrity)) {
        s.frame ??= new FireFrame();
        s.frame.update(s.id, s.model.height, 1 - b.integrity / b.maxIntegrity, lit, this.now);
        s.fireCut = s.type === 'farm' && !hasCropRows(s.nation) ? 0 : s.frame.cut;
      } else {
        s.frame = undefined;
        s.fireCut = 0;
      }
    }
    if (s.collapse >= 0) {
      // Sim time drives it, so at any game speed it ends as the sim takes the building away.
      s.collapse = Math.max(s.collapse, this.now - s.collapseStart);
      this.dustOf = s;
      collapseDustBetween(s.collapseDust, s.collapse, COLLAPSE_TIME, this.collapseBurst);
      this.dustOf = null;
      s.collapseDust = s.collapse;
    }
  }

  /** A deleted building starts coming down; one loaded part way through skips the dust it already threw. */
  private startCollapse(s: BState, c: Collapse): void {
    s.collapseStart = c.start;
    s.collapse = Math.max(0, this.now - c.start);
    s.collapseSite = c.site;
    s.collapseDust = s.collapse > 0 ? s.collapse : -1;
    s.pop = 0;
    s.scaffold = 0;
  }

  /** A model swap shown on screen: a pop, a moment of scaffolding and `dust` puffs of dust. */
  private morph(s: BState, dust: number, size: number): void {
    s.pop = POP_TIME;
    s.popAmp = POP_ERA;
    s.scaffold = MORPH_SCAFFOLD;
    this.dust.burst(s.x, s.y, s.z, s.rot, s.w, s.d, dust, size);
  }

  /** Animation timers only (buildings drawn as last seen do not follow the sim). */
  private tick(s: BState, dt: number): void {
    if (s.pop > 0) s.pop = Math.max(0, s.pop - dt);
    if (s.unfold > 0) s.unfold = Math.max(0, s.unfold - dt);
    if (s.scaffold > 0) s.scaffold = Math.max(0, s.scaffold - dt);
  }

  private setLook(s: BState, nation: NationId, era: number, variant: number): void {
    s.nation = nation;
    s.era = era;
    s.variant = variant;
    s.key = variantKey(s.type, nation, era, variant);
    s.model = this.cache.model(s.type, nation, era, variant);
    s.kx = s.w / s.model.w;
    s.kz = s.d / s.model.d;
  }

  // ---- Drawing ----

  private draw(s: BState): void {
    if (s.type !== 'dam' && s.type !== 'drawbridge') this.yards.add(s);
    this.sphere.center.set(s.x, s.y + s.model.centerY, s.z);
    this.sphere.radius = s.model.radius * Math.max(1, s.kx, s.kz) + s.model.height * 1.1;
    if (!this.frustum.intersectsSphere(this.sphere)) return;
    if (this.showModels) this.drawModel(s);
    if (this.showBlocks) this.drawBlock(s);
  }

  /** Their rounds reach past the building, so they are drawn whether or not it is on screen itself. */
  private drawErrands(): void {
    if (this.uniforms.uPropFade.value <= 0) return;
    for (const s of this.busy) {
      if (s.scaffold > 0 || s.collapse >= 0 || this.now - s.b.hitAt < 8) continue;
      const herd = s.nation === 'khmer' && (s.type === 'stable' || s.type === 'royal_stables');
      if (this.visitors.visible >= 90 && !herd) continue;
      const wings = hasWingFolk(this.world, s.b);
      if (!herd && !wings && !Errands.wants(this.world, s.b)) continue;
      const city = this.world.getCity(s.b.city);
      if (!city || city.bell || city.ruined) continue;
      const d2 = (this.eye.x - s.x) ** 2 + (this.eye.y - s.y) ** 2 + (this.eye.z - s.z) ** 2;
      this.sphere.center.set(s.x, s.y, s.z);
      this.sphere.radius = Errands.reach;
      if (d2 >= 255 ** 2 || !this.frustum.intersectsSphere(this.sphere)) continue;
      const color = this.ownerColor[s.owner] ?? NEUTRAL_COLOR;
      if (herd) {
        this.elephants ??= new ElephantYard(this.group, this.world, this.visitors, this.dust);
        this.elephants.draw(s, this.now, !this.hostile.fogged(this.viewer, s.owner), this.colorOf(s.owner), color, d2);
      } else if (wings) wingFolk(this.visitors, s, color, d2);
      else this.errands.draw(s, color, d2);
    }
  }

  /** The causeways of the Khmer temples and the pilgrims on them. Both ends must be present and live in this pass,
   * regardless of creation order. */
  private drawTemplePaths(): void {
    if (!this.paths) {
      this.paths = new TemplePaths(this.group,this.materials);
      this.track(this.paths.batch);
    }
    const { paths, hosts } = this;
    paths.begin();
    hosts.clear();
    for (const s of this.courtyards) {
      const t=this.byId.get(s.b.annexOf!);
      if (!t || !this.temples.includes(t) || t.owner!==s.owner || t.b.city!==s.b.city) continue;
      // A corner courtyard faces its neighbour, which carries the walk
      // back to the main temple. Never connect through a hidden building.
      let host=t;
      const sn=Math.sin(s.b.rot), cs=Math.cos(s.b.rot);
      let distance=Math.hypot(t.x-s.x,t.z-s.z);
      for (const wing of this.courtyards) {
        if (wing===s || wing.b.annexOf!==t.b.id || wing.owner!==t.owner) continue;
        const dx=wing.x-s.x,dz=wing.z-s.z,along=sn*dx+cs*dz;
        if (along>0 && along<distance && Math.abs(dx*cs-dz*sn)<.05) {
          host=wing;
          distance=along;
        }
      }
      if (paths.add(this.world,host.b,s.b,this.hostile.fogged(this.viewer,s.owner)?this.viewer:-1,host.y,s.y)) hosts.set(s,host);
    }
    for (const t of this.temples) {
      this.sphere.center.set(t.x,t.y,t.z);
      this.sphere.radius=40;
      if (!this.frustum.intersectsSphere(this.sphere)) continue;
      const eyeSq=this.eye.distanceToSquared(this.sphere.center);
      const city=this.world.getCity(t.b.city);
      const walk=this.uniforms.uPropFade.value>0 && eyeSq<255**2 && !city?.bell && !city?.ruined &&
        this.now-t.b.hitAt>=8 && this.pilgrims.calm(t);
      const color=this.ownerColor[t.owner]??NEUTRAL_COLOR;
      let taken=0;
      for (const s of this.courtyards) {
        if (s.b.annexOf!==t.b.id) continue;
        const chain=this.chain;
        chain.length=0;
        for (let h=hosts.get(s);h && chain.length<8;h=hosts.get(h)) chain.push(h);
        if (chain.at(-1)!==t) continue;
        if (chain.length===1) taken|=1<<Pilgrims.side(t,s);
        if (walk && this.now-s.b.hitAt>=8) this.pilgrims.court(s,chain,color,eyeSq);
      }
      const ramp=this.pilgrims.approach(t,taken);
      if (ramp) paths.ramp(ramp.top,ramp.foot);
      // Their way from home may lie in the fog: only friends see them.
      if (walk && !this.hostile.fogged(this.viewer,t.owner)) {
        this.pilgrims.carriers(t,paths,color,eyeSq);
        this.pilgrims.visitors(t,paths,color,eyeSq);
      }
    }
  }

  private drawModel(s: BState): void {
    const col = this.colorOf(s.owner);
    let k = s.pop > 0 ? 1 + s.popAmp * Math.sin(Math.PI * (1 - s.pop / POP_TIME)) : 1;
    if (s.unfold > 0) k *= 0.12 + 0.88 * smoothstep(0, 1, 1 - s.unfold / UNFOLD_TIME);
    if (s.collapse >= 0) {
      this.drawCollapse(s, col);
      return;
    }
    if (s.state === 'site') {
      const batch = this.siteBatch(s);
      const clip = siteClip(s.model.height, s.progress);
      const width = s.type === 'farm' ? 1 : k;
      batch.addTilted(s.x, s.y, s.z, s.cos, s.sin, width * s.kx, k, width * s.kz, s.gx, s.gz, col.r, col.g, col.b, clip);
      return;
    }
    // Play-test round 12: char and fire heat ride in the clip of a finished model (effects/burning.ts).
    const fire = fireClipOf(this.world, s.id);
    if (s.state === 'razed') {
      this.ruinBatch(s).addTilted(s.x, s.y, s.z, s.cos, s.sin, s.kx, 1, s.kz, s.gx, s.gz, col.r, col.g, col.b, fire);
      return;
    }
    const batch = s.scaffold > 0 ? this.siteBatch(s) : this.mainBatch(s);
    if (s.type === 'drawbridge') {
      if (!this.bridges) {
        this.bridges = new DrawbridgeMotion(this.group, this.materials);
        this.track(this.bridges.deck);
        this.track(this.bridges.links);
      }
      batch.addTilted(s.x, s.y, s.z, s.cos, s.sin, s.kx, 1, s.kz, s.gx, s.gz, col.r, col.g, col.b, fire);
      this.bridges.add(s, col, fire);
      return;
    }
    // Farm fields lean with their slope (gx, gz); everything else stands level.
    // Touching farm plots share a boundary. Pop upwards only so the fields never overlap.
    const width = s.type === 'farm' ? 1 : s.unfold > 0 ? 0.75 + 0.25 * k : k;
    const clip = s.fireCut > 0 ? cutFireClip(fire, s.fireCut) : fire;
    batch.addTilted(s.x, s.y, s.z, s.cos, s.sin, width * s.kx, k, width * s.kz, s.gx, s.gz, col.r, col.g, col.b, clip);
    if (s.frame && (s.type !== 'farm' || hasCropRows(s.nation)) && s.model.bodies.length && s.fog === Fog.Live && this.eye.distanceToSquared(this.sphere.center) < 180 ** 2) {
      if (!this.timbers) {
        this.timbers = new Timbers(this.group, this.materials);
        this.track(this.timbers.batch);
      }
      this.timbers.draw(s, s.frame, this.now, fire);
    }
    if (this.uniforms.uPropFade.value <= 0) return;
    if (s.type === 'farm' && hasCropRows(s.nation) && !serviceLook(s.variant)?.additions.includes('cn_silk')) this.drawCrop(s, k, fire);
    if (s.fog !== Fog.Live || s.scaffold || s.pop) return;
    if (s.type === 'farm') {
      if (s.nation !== 'mongols') return;
      this.herds().add(s, col, this.now);
    } else if (hasStud(this.world, s.b)) {
      const city = this.world.getCity(s.b.city);
      const calm = this.now - s.b.hitAt >= 8 && !!city && !city.bell && !city.ruined;
      this.stud ??= new Stud(this.world, this.herds(), this.visitors);
      this.stud.draw(s, col, this.ownerColor[s.owner] ?? NEUTRAL_COLOR, this.now, calm, this.eye.distanceToSquared(this.sphere.center));
    } else if (s.type === 'market' && this.visitors.visible < 96 && this.now - s.b.hitAt >= 8) {
      this.drawTraders(s);
    }
  }

  private herds(): Pasture {
    if (!this.pasture) {
      this.pasture = new Pasture(this.group, this.materials);
      for (const batch of this.pasture.batches) this.track(batch);
    }
    return this.pasture;
  }

  /** Market exchanges use idle gestures only. Keep both traders at the stall. */
  private drawTraders(s: BState): void {
    const city = this.world.getCity(s.b.city);
    if (city?.capital || city?.bell || city?.ruined) return;
    const d2 = (this.eye.x - s.x) ** 2 + (this.eye.y - s.y) ** 2 + (this.eye.z - s.z) ** 2;
    if (d2 > 255 ** 2) return;
    const people = residents(s.model);
    if (!people.length) return;
    const color = this.ownerColor[s.owner] ?? NEUTRAL_COLOR;
    const nation = this.world.players[s.owner]?.nation;
    const costume = nation && !this.looks.neutral(s.owner) ? nation : s.nation;
    for (let i = 0; i < people.length; i++) {
      const p = people[i]!;
      const seed = s.id * 17 + i;
      const x = p.x * s.kx, z = p.z * s.kz;
      this.visitors.add(s.x + x * s.cos + z * s.sin, s.y + p.y, s.z - x * s.sin + z * s.cos,
        s.rot + p.facing, costume, color, seed, p.role, 0, false, d2);
    }
  }

  /** A deleted building coming down (render/effects/collapse.ts); nothing once the collapse is over. */
  private drawCollapse(s: BState, col: THREE.Color): void {
    if (s.collapse >= COLLAPSE_TIME) return;
    const h = s.model.height;
    const p = collapsePose(s.collapse, COLLAPSE_TIME, h, s.id, this.pose);
    // Props (banners, crates) stay while it only shakes; they go with the roof.
    let clip = p.clip >= h ? NO_CLIP : p.clip;
    let batch: ModelBatch;
    if (s.collapseSite) {
      batch = this.siteBatch(s);
      clip = Math.min(clip, siteClip(h, s.progress));
    } else {
      batch = this.mainBatch(s);
    }
    batch.addTilted(s.x + p.dx, s.y + p.dy, s.z + p.dz, s.cos, s.sin, s.kx, p.sy, s.kz, s.gx + p.gx, s.gz + p.gz, col.r, col.g, col.b, clip);
  }

  private drawCrop(s: BState, k: number, fire: number): void {
    const p = s.crop;
    let g: number;
    let a: readonly number[];
    let b: readonly number[];
    let t: number;
    if (p < 0.06) {
      g = CROP_MIN;
      a = CROP_STUBBLE;
      b = CROP_SOWN;
      t = p / 0.06;
    } else if (p < 0.7) {
      const f = smoothstep(0.06, 0.7, p);
      g = CROP_MIN + (1 - CROP_MIN) * f;
      a = CROP_YOUNG;
      b = CROP_GREEN;
      t = f;
    } else if (p < 0.92) {
      g = 1;
      a = CROP_GREEN;
      b = CROP_RIPE;
      t = smoothstep(0.7, 0.88, p);
    } else {
      const f = smoothstep(0.92, 1, p);
      g = 1 - (1 - CROP_MIN) * f;
      a = CROP_RIPE;
      b = CROP_STUBBLE;
      t = f;
    }
    const batch = this.cropBatch(s.nation);
    g *= 1 - 0.92 * (s.frame?.loss ?? 0);
    batch.addTilted(s.x, s.y + PAD_Y - 0.02, s.z, s.cos, s.sin, s.kx, k * g, s.kz, s.gx, s.gz, a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t, a[2]! + (b[2]! - a[2]!) * t, fire);
  }

  private drawBlock(s: BState): void {
    const col = this.colorOf(s.owner);
    if (s.type === 'drawbridge') {
      // A closed or broken crossing leaves the moat open at strategic zoom.
      if (s.state === 'done' && s.lift < 0.5) {
        this.blocks.add(s.x, s.y + PAD_Y, s.z, s.cos, s.sin, s.w * 0.7, s.d, 0.55, col.r, col.g, col.b, s.gx * s.w * 0.7, s.gz * s.d);
      }
      return;
    }
    let r = col.r;
    let g = col.g;
    let b = col.b;
    let h = blockHeight(s.type);
    if (s.type === 'farm') {
      // Fields read paler than buildings.
      r = r * 0.55 + 0.45 * 0.62;
      g = g * 0.55 + 0.45 * 0.5;
      b = b * 0.55 + 0.45 * 0.22;
    }
    if (s.state === 'site' || (s.collapse >= 0 && s.collapseSite)) {
      h *= 0.25 + 0.75 * s.progress;
      r = r * 0.6 + 0.4;
      g = g * 0.6 + 0.4;
      b = b * 0.6 + 0.4;
    }
    if (s.collapse >= 0) {
      h *= s.collapse >= COLLAPSE_TIME ? 0 : collapsePose(s.collapse, COLLAPSE_TIME, s.model.height, s.id, this.pose).block;
      if (h <= 0.01) return;
    } else if (s.state === 'razed') {
      h = 0.4;
      r = 0.25;
      g = 0.24;
      b = 0.22;
    }
    const damDy = s.type === 'dam' ? 0.6 : 0;
    this.blocks.add(s.x, s.y + PAD_Y + damDy, s.z, s.cos, s.sin, s.w * 0.9, s.d * 0.9, h, r, g, b, s.gx * s.w * 0.9, s.gz * s.d * 0.9);
  }

  private track(batch: ModelBatch): ModelBatch {
    this.batches.push(batch);
    return batch;
  }

  private mainBatch(s: BState): ModelBatch {
    let batch = this.main[s.key];
    if (!batch) {
      batch = this.track(new ModelBatch(this.group, s.model.geometry, this.materials.main, this.materials.depth, `buildings:${s.type}:${s.nation}:${s.era}${s.variant >= 0 ? `:${s.variant}` : ''}`));
      this.main[s.key] = batch;
    }
    return batch;
  }

  private siteBatch(s: BState): ModelBatch {
    let batch = this.sites[s.key];
    if (!batch) {
      const m = this.cache.site(s.type, s.nation, s.era, s.variant);
      batch = this.track(new ModelBatch(this.group, m.geometry, this.materials.site, this.materials.depth, `sites:${s.type}:${s.nation}:${s.era}${s.variant >= 0 ? `:${s.variant}` : ''}`, 4));
      this.sites[s.key] = batch;
    }
    return batch;
  }

  private ruinBatch(s: BState): ModelBatch {
    let batch = this.ruins[s.key];
    if (!batch) {
      const m = this.cache.ruin(s.type, s.nation, s.era, s.variant);
      batch = this.track(new ModelBatch(this.group, m.geometry, this.materials.main, this.materials.depth, `ruins:${s.type}:${s.nation}:${s.era}${s.variant >= 0 ? `:${s.variant}` : ''}`, 4));
      this.ruins[s.key] = batch;
    }
    return batch;
  }

  private cropBatch(nation: NationId): ModelBatch {
    const i = nationIndex(nation);
    let batch = this.crops[i];
    if (!batch) {
      const m = this.cache.crop(nation);
      batch = this.track(new ModelBatch(this.group, m.geometry, this.materials.main, this.materials.depth, `crops:${nation}`, 8));
      this.crops[i] = batch;
    }
    return batch;
  }

  // ---- Selection outlines ----

  private updateOutline(dt: number, st: number): void {
    this.selTimer -= dt;
    this.outline.material.opacity = 0.72 + 0.2 * Math.sin(this.time * 4.2);
    const strategicMoved = Math.abs(st - this.selStrategic) > 0.02;
    if (!this.selDirty && !strategicMoved && (this.selected.length === 0 || this.selTimer > 0)) return;
    this.selDirty = false;
    this.selTimer = SEL_REFRESH;
    this.selStrategic = st;
    const out = this.outline;
    out.begin();
    const width = SEL_WIDTH * (1 + 3 * st);
    for (let i = 0; i < this.selected.length; i++) {
      const id = this.selected[i]!;
      // Wall pieces outline as their own rectangle.
      const bs = this.byId.get(id);
      if (bs !== undefined && bs.fog === Fog.Unseen) continue;
      // Ditch pieces (drawn by DitchView) outline as their own rectangle too.
      const s = bs ?? this.forts.footprint(id) ?? this.ditchFootprint(id);
      if (s === undefined) continue;
      const c = this.colorOf(s.owner);
      out.rect(s.x, s.z, s.rot, s.w, s.d, SEL_MARGIN, width, c.r * 0.7 + 0.3, c.g * 0.7 + 0.3, c.b * 0.7 + 0.3);
    }
    out.end();
  }

  /** A selected ditch piece's rectangle, or undefined. */
  private ditchFootprint(id: number): Building | undefined {
    const b = this.world.getBuilding(id);
    return b !== undefined && b.type === 'ditch' ? b : undefined;
  }

  // ---- Events ----

  private handleEvent(e: SimEvent): void {
    if (e.kind === 'damBroken') {
      // The flood lowered the ground: everything stands again.
      for (const s of this.list) this.place(s);
      this.yards.refresh();
      return;
    }
    if (e.kind !== 'ageUp') return;
    // The ring reaches past the owner's farthest building. The new era's models of the owner's
    // building types are built ahead of it, one per frame, in the order the ring reaches each type
    // (nearest building first), so a swap rarely waits on a build. An enemy's ring is not shown under
    // fog: their buildings in sight swap at once.
    const far = this.queueWarm(e.owner, eraOfAge(e.age), e.age, e.x, e.z);
    if (this.viewer >= 0 && this.hostile.fogged(this.viewer, e.owner)) return;
    this.waves.start(e.owner, e.x, e.z, Math.max(WAVE_MIN, far + WAVE_MARGIN));
  }

  /**
   * A building (a Town Hall) researches the next age: queue that era's models early (once per owner and
   * age). A held landmark and the Town Halls change with every age, so their next looks are queued even
   * when the era stays.
   */
  private prewarm(b: Building): void {
    const age = this.world.playerStates[b.owner]?.age ?? 1;
    if (this.prewarmed[b.owner] === age + 1) return;
    this.prewarmed[b.owner] = age + 1;
    const era = eraOfAge(age + 1);
    this.queueWarm(b.owner, era, age + 1, b.x, b.z, era !== eraOfAge(age));
  }

  /**
   * Queue the models (and morph sites) of `era` for every building type `owner` has (when `withTypes`),
   * nearest to (x, z) first, the look of `age` of each of its Town Halls (always: they change with every
   * age), and the landmark look of `age` when the owner holds one. Returns the distance to the owner's
   * farthest building.
   */
  private queueWarm(owner: number, era: number, age: number, x: number, z: number, withTypes = true): number {
    let far = 0;
    const list = this.world.buildings;
    // Resolve the same models as live placement, including palaces, upgraded districts and special farms.
    const first = new Map<number, [BuildingTypeId, NationId, number, number]>();
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.owner !== owner) continue;
      const r = Math.hypot(b.x - x, b.z - z);
      far = Math.max(far, r);
      // Wall pieces keep their style through an age-up (they change only when upgraded); wonders and
      // sites keep their own look.
      if (isPieceType(b.type) || b.type === 'ditch' || (eraFixed(b.type) && b.type !== 'landmark')) continue;
      if (!withTypes && b.type !== 'town_hall' && b.type !== 'landmark') continue;
      const { nation, variant } = this.looks.lookOf(b, this.nationOf(owner), this.look, age);
      const k = variantKey(b.type, nation, era, variant);
      const seen = first.get(k);
      if (seen === undefined || r < seen[3]) first.set(k, [b.type, nation, variant, r]);
    }
    const types = [...first.values()].sort((a, b) => a[3] - b[3]);
    for (const [type, nation, v] of types) {
      if (this.warm.some((w) => w[0] === type && w[1] === nation && w[2] === era && w[4] === v)) continue;
      this.warm.push([type, nation, era, false, v], [type, nation, era, true, v]);
    }
    return far;
  }

  /** Build the next queued model that is not built yet. */
  private warmOne(): void {
    const before = this.cache.built;
    while (this.warm.length > 0 && this.cache.built === before) {
      const [type, nation, era, site, variant] = this.warm.shift()!;
      if (site) this.cache.site(type, nation, era, variant);
      else this.cache.model(type, nation, era, variant);
    }
  }
}

/** Worker-seconds a building takes: its WonderDef's for wonders, else its type's (at least a tick). */
function buildTimeOf(b: Building): number {
  if (b.type === 'wonder') {
    const def = (b.variant !== null ? getWonder(b.variant) : undefined) ?? wonderOf('england', 1, -1);
    return Math.max(1e-6, def.buildTime);
  }
  return Math.max(1e-6, BUILDINGS[b.type].buildTime || 1);
}

/** Strategic block height of a type (m). */
function blockHeight(t: BuildingTypeId): number {
  if (t === 'town_hall') return BLOCK_H_HALL;
  if (t === 'farm') return BLOCK_H_FARM;
  if (t === 'wonder') return BLOCK_H_WONDER;
  if (t === 'dam') return BLOCK_H_DAM;
  const kind = BUILDINGS[t].kind;
  if (kind === 'site') return BLOCK_H_SITE;
  if (kind === 'fort') return BLOCK_H_FORT;
  return BLOCK_H;
}
