// Map objectives that are not buildings (docs/TECH.md section 26.6): ruins (by region flavour, with a
// glint until a scout explores them), relics (glowing on their pedestal or on the ground, floating over
// the priest who carries them, a glow over the temple that houses them), the gold mine's glints, the
// mercenary camps, supply depots and the sacred grove, hold rings round every objective held by
// standing in its square (holder's colour, pulsing with the challenger's arc while contested) and war
// banners over raider squads. City-states, pass forts, signal towers, the landmark and the dam are
// buildings (BuildingRenderer); only their hold rings are drawn here.
//
// Vision: an objective shows once the viewer has explored its place; its ring and a ruin's glint keep
// the last state the viewer saw. A relic on the ground shows where it lies while that spot is in sight
// and as last seen in fog. Carried relics and raider banners show only while their squad is in sight;
// a housed relic's glow only while the viewer sees the temple (or it is the viewer's or an ally's).
// Ruins a scout explored in the viewer's sight crumble to dust and are gone (crumble.ts); ruins explored
// in the fog are simply gone once the viewer sees the place again.
// Models are instanced per kind with the building materials (owner colour, prop fade, banner sway,
// strategic dither); glows are one additive draw and rings one mesh. A frame allocates nothing.

import * as THREE from 'three';
import { clamp, smoothstep } from '../../core/math';
import type { NationId } from '../../data/nations';
import { OBJECTIVES } from '../../data/objectives';
import { NEUTRAL_COLOR } from '../../data/players';
import { RELICS } from '../../data/relics';
import { heightAt } from '../../sim/map/heightfield';
import type { Building, Objective, Relic, Squad } from '../../sim/types';
import type { World } from '../../sim/World';
import { ModelBatch, NO_CLIP } from '../buildings/Batch';
import { footprintVisible, HostileTable } from '../buildings/fog';
import { createBuildingMaterials, createUniforms, type BuildingMaterials, type BuildingUniforms } from '../buildings/material';
import { groundLevel, standLevel } from '../buildings/placement';
import { objectiveYaw } from '../world/groves';
import { lin, type RGB } from '../world/palette';
import { GlowKind, Glows } from './glows';
import { HoldRings, MAX_RINGS, type RingSpec } from './holdRings';
import { CRUMBLE_DELAY, CRUMBLE_END, Crumbles } from './crumble';
import { buildObjectiveModel, OBJECTIVE_MODELS, OM, PEDESTAL_TOP, ruinModel, THIEF_FIRE, type ObjectiveModel } from './kit';

/** Strategic map tint, like the buildings. */
const STRATEGIC_TINT_MAX = 0.75;
/** Banner colours: mercenary companies, neutral stores and raiders (linear). */
const MERCENARY_COLOR = 0x9b3b22;
const RAIDER_COLOR = 0x5a1414;
/** A ring nobody holds. */
const UNHELD = lin(0xe8e2cc);
/** Relic glow colours by RELICS index (linear, before brightness). */
const RELIC_GLOW = [0xffd56a, 0xff6a4a, 0x9cc8ff, 0x6af0d8, 0xffe08a, 0xd8b8ff].map(lin);
const GOLD_GLINT = lin(0xffe39a);
const FIRE_GLOW = lin(0xff9a3c);
const RUIN_GLINT = lin(0xfff2c8);
/** A relic this close to a relic site stands on its pedestal (m). */
const ON_SITE = 1.6;
/** Neutral squads first seen this far from every neutral building are raiders (m). */
const GARRISON_REACH = 50;
/** Raiders are re-checked this often (s). */
const RAIDER_PERIOD = 0.25;
/** Ruins take the flavour of a map site with a nation within this distance (m). */
const FLAVOUR_REACH = 220;
/** A relic carrier's head height and the relic's float above it (m). */
const CARRY_Y = 2.55;

interface ObjState {
  o: Objective;
  id: number;
  /** Model drawn at the site, or -1 (buildings, rings only). */
  model: number;
  x: number;
  y: number;
  z: number;
  cos: number;
  sin: number;
  /** Ring slot, or -1. */
  ring: number;
  /** Vision version the explored answer is for, and the answer. */
  fogV: number;
  explored: boolean;
  /** Hold state as last seen: holder, challenger and bar. */
  owner: number;
  capturer: number;
  bar: number;
  /** Ruins: explored by a scout, as last seen (the glint stops). */
  used: boolean;
  /** Ruins: the sim's explored flag last frame (a change seen now starts the crumble). */
  simUsed: boolean;
  /** Ruins: render time the crumble starts (-1: none), and gone from the map as the viewer knows it. */
  crumble: number;
  gone: boolean;
  /** Twinkle phase seed. */
  phase: number;
  /** The gold deposit's centre and radius (gold mine). */
  gx: number;
  gz: number;
  gr: number;
  seen: number;
}

/** Where the viewer last saw a relic lying on the ground. */
interface RelicMemory {
  ground: boolean;
  x: number;
  z: number;
}

export class ObjectiveRenderer {
  private readonly world: World;
  private readonly group = new THREE.Group();
  private readonly uniforms: BuildingUniforms = createUniforms();
  private readonly materials: BuildingMaterials;
  private readonly models: (ObjectiveModel | undefined)[] = new Array(OBJECTIVE_MODELS);
  private readonly batches: (ModelBatch | undefined)[] = new Array(OBJECTIVE_MODELS);
  private readonly batchList: ModelBatch[] = [];
  private readonly glows: Glows;
  private readonly crumbles: Crumbles;
  private readonly rings: HoldRings;
  private readonly byId = new Map<number, ObjState>();
  private readonly list: ObjState[] = [];
  private readonly ringSpecs: RingSpec[] = [];
  private ringsDirty = false;
  private viewer: number;
  private visionV = 0;
  /** Neutral squad id to raider (true) or garrison (false), decided when first seen. */
  private readonly raider = new Map<number, boolean>();
  private raiderTimer = 0;
  private readonly raiders: Squad[] = [];
  private neutral = -1;
  /** Per relic id: where the viewer last saw it on the ground (for the viewer's fog). */
  private readonly relicMemory = new Map<number, RelicMemory>();
  private readonly hostile: HostileTable;
  /** Where envoys' tents stand, by city and place in its list. */
  private readonly envoys = new Map<number, { x: number; y: number; z: number }>();

  private readonly frustum = new THREE.Frustum();
  private readonly projScreen = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private readonly tmpColor = new THREE.Color();
  private readonly tmpColor2 = new THREE.Color();
  private time = 0;
  private pass = 0;
  /** Instances drawn this frame (tests and debug). */
  drawn = 0;

  constructor(scene: THREE.Scene, world: World, viewer: number) {
    this.world = world;
    this.viewer = viewer;
    this.group.name = 'objectives';
    scene.add(this.group);
    this.materials = createBuildingMaterials(this.uniforms);
    this.glows = new Glows(this.group);
    this.crumbles = new Crumbles(this.group);
    this.rings = new HoldRings(this.group);
    this.hostile = new HostileTable(world);
    for (const p of world.players) if (p.neutral === true) this.neutral = p.id;
  }

  /** Whose eyes the objectives are drawn for (-1: everything). */
  setViewer(player: number): void {
    if (player === this.viewer) return;
    this.viewer = player;
    for (const s of this.list) s.fogV = -1;
    // What the old viewer remembered is not the new viewer's.
    this.relicMemory.clear();
  }

  sync(alpha: number, dt: number, camera: THREE.Camera, strategicT: number): void {
    this.time += dt;
    const st = clamp(strategicT, 0, 1);
    const u = this.uniforms;
    u.uTime.value = this.time;
    u.uPropFade.value = 1 - smoothstep(0.2, 0.5, st);
    u.uCoreFade.value = 1 - smoothstep(0.45, 0.85, st);
    u.uStrategic.value = st * STRATEGIC_TINT_MAX;
    const showModels = u.uCoreFade.value > 0;
    const glowFade = 1 - smoothstep(0.3, 0.6, st);

    camera.updateMatrixWorld();
    this.projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projScreen);
    const batches = this.batchList;
    for (let i = 0; i < batches.length; i++) batches[i]!.count = 0;
    this.glows.begin();
    this.crumbles.begin(this.time, u.uPropFade.value, u.uCoreFade.value, u.uStrategic.value);
    this.drawn = 0;
    this.visionV = this.viewer >= 0 ? this.world.vision.version(this.viewer) : 0;

    // Objectives: models, glints and rings.
    const pass = ++this.pass;
    const objectives = this.world.objectives;
    for (let i = 0; i < objectives.length; i++) {
      const o = objectives[i]!;
      let s = this.byId.get(o.id);
      if (s === undefined || s.o !== o) s = this.create(o, s);
      s.seen = pass;
    }
    const list = this.list;
    for (let i = list.length - 1; i >= 0; i--) {
      const s = list[i]!;
      if (s.seen === pass) continue;
      this.byId.delete(s.id);
      list[i] = list[list.length - 1]!;
      list.pop();
      if (s.ring >= 0) this.ringsDirty = true;
    }
    if (this.ringsDirty) this.rebuildRings();
    let anyRing = false;
    for (let i = 0; i < list.length; i++) {
      const s = list[i]!;
      this.updateFog(s);
      if (s.ring >= 0) anyRing = this.ring(s) || anyRing;
      if (crumbles(s.o)) {
        this.watchRuin(s);
        if (s.gone || !s.explored) continue;
        if (s.crumble >= 0 && this.time >= s.crumble) {
          this.drawCrumble(s, showModels);
          continue;
        }
      }
      if (!s.explored) continue;
      if (showModels && s.model >= 0) this.drawSite(s);
      if (glowFade > 0) this.siteGlows(s);
    }

    if (showModels) this.drawEmbassies();

    // Relics.
    const relics = this.world.relics;
    for (let i = 0; i < relics.length; i++) this.drawRelic(relics[i]!, alpha, showModels, glowFade > 0);

    // Raider banners.
    this.raiderTimer -= dt;
    if (this.raiderTimer <= 0) {
      this.raiderTimer = RAIDER_PERIOD;
      this.findRaiders();
    }
    if (showModels) for (let i = 0; i < this.raiders.length; i++) this.drawRaider(this.raiders[i]!, alpha);

    for (let i = 0; i < batches.length; i++) batches[i]!.commit();
    this.glows.end(glowFade);
    this.crumbles.end(glowFade);
    this.rings.update(this.time, 1 + 0.6 * st, anyRing);
  }

  /** Draw calls this frame (tests and debug). */
  get drawCalls(): number {
    let n = 0;
    for (const b of this.batchList) if (b.mesh.visible) n++;
    if (this.glows.mesh.visible) n++;
    if (this.rings.mesh.visible) n++;
    return n + this.crumbles.drawCalls;
  }

  /** Ruins crumbling this frame, and their dust puffs (tests and debug). */
  get crumbling(): number {
    return this.crumbles.active;
  }

  get dustCount(): number {
    return this.crumbles.puffCount;
  }

  /** True when ruin `objective` is gone from the map as the viewer knows it (tests and debug). */
  ruinGone(objective: number): boolean {
    return this.byId.get(objective)?.gone === true;
  }

  /** Glows drawn this frame (tests and debug). */
  get glowCount(): number {
    return this.glows.count;
  }

  /** Raider squads carrying a banner (tests and debug). */
  get raiderCount(): number {
    return this.raiders.length;
  }

  /** Hold ring of an objective as drawn: strength (0 hidden) and the challenger's bar (tests and debug). */
  ringOf(objective: number): { strength: number; bar: number } | null {
    const s = this.byId.get(objective);
    if (s === undefined || s.ring < 0) return null;
    return { strength: this.rings.strength(s.ring), bar: this.rings.bar(s.ring) };
  }

  dispose(): void {
    for (const b of this.batchList) b.dispose();
    this.batchList.length = 0;
    for (let i = 0; i < this.models.length; i++) {
      this.models[i]?.geometry.dispose();
      this.models[i] = undefined;
    }
    this.glows.dispose();
    this.crumbles.dispose();
    this.rings.dispose();
    this.materials.main.dispose();
    this.materials.site.dispose();
    this.materials.depth.dispose();
    this.group.removeFromParent();
    this.byId.clear();
    this.list.length = 0;
  }

  // ---- State ----

  private create(o: Objective, old: ObjState | undefined): ObjState {
    if (old !== undefined) {
      const i = this.list.indexOf(old);
      if (i >= 0) this.list.splice(i, 1);
    }
    const model = this.modelFor(o);
    const rot = o.kind === 'thievesCamp' ? this.homeYaw(o) : objectiveYaw(o.id);
    // Ground level under the model's own size (the pedestal is small: it stands on its spot).
    const size = model === OM.Grove ? 16 : model === OM.Pedestal ? 1.6 : model >= 0 ? 8 : 2;
    const s: ObjState = {
      o,
      id: o.id,
      model,
      x: o.x,
      y: groundLevel(this.world.map, o.x, o.z, rot, size, size),
      z: o.z,
      cos: Math.cos(rot),
      sin: Math.sin(rot),
      ring: -1,
      fogV: -1,
      explored: true,
      owner: o.owner,
      capturer: -1,
      bar: 0,
      used: o.used,
      simUsed: o.used,
      crumble: -1,
      // Explored before the renderer knew it (a loaded game): already gone.
      gone: crumbles(o) && o.used,
      phase: (o.id * 0.618034) % 1,
      gx: o.x,
      gz: o.z,
      gr: 6,
      seen: 0,
    };
    if (o.kind === 'goldMine') {
      // The gold deposit nearest the objective.
      let bd = Infinity;
      for (const d of this.world.map.deposits) {
        if (d.kind !== 'gold') continue;
        const dd = Math.hypot(d.x - o.x, d.z - o.z);
        if (dd < bd && dd < 60) {
          bd = dd;
          s.gx = d.x;
          s.gz = d.z;
          s.gr = Math.max(3, d.radius);
        }
      }
    }
    this.byId.set(o.id, s);
    this.list.push(s);
    if (OBJECTIVES[o.kind].holdRadius > 0) this.ringsDirty = true;
    return s;
  }

  /** The model an objective shows at its site (-1 when a building stands for it). */
  private modelFor(o: Objective): number {
    switch (o.kind) {
      case 'ruins':
        return ruinModel(this.flavourAt(o.x, o.z, o.region));
      case 'mercenaryCamp':
        return OM.Camp;
      case 'supplyDepot':
        return OM.Depot;
      case 'sacredGrove':
        return OM.Grove;
      case 'thievesCamp':
        return o.unit === 'thief_bow' ? OM.ThiefBow : o.unit === 'thief_rider' ? OM.ThiefRider : OM.ThiefClub;
      case 'relicSite':
        return OM.Pedestal;
      default:
        return -1;
    }
  }

  /** A thieves' camp opens toward the nearest start: its men stand before the tents on that side. */
  private homeYaw(o: Objective): number {
    let best = Infinity;
    let yaw = 0;
    for (const p of this.world.map.starts) {
      const d = Math.hypot(p.x - o.x, p.z - o.z);
      if (d >= best) continue;
      best = d;
      yaw = Math.atan2(p.x - o.x, p.z - o.z);
    }
    return yaw;
  }

  /** Region flavour: the nearest map site with a nation, else one picked from the region. */
  private flavourAt(x: number, z: number, region: number): NationId {
    let best: NationId | null = null;
    let bd = FLAVOUR_REACH * FLAVOUR_REACH;
    for (const site of this.world.map.sites) {
      const n = site.nation;
      if (n !== 'japan' && n !== 'egypt' && n !== 'england' && n !== 'rome') continue;
      const d2 = (site.x - x) * (site.x - x) + (site.z - z) * (site.z - z);
      if (d2 < bd) {
        bd = d2;
        best = n;
      }
    }
    if (best !== null) return best;
    const k = region >= 0 ? region : Math.abs(Math.floor(x) * 31 + Math.floor(z) * 17);
    return (['egypt', 'england', 'japan'] as const)[k % 3]!;
  }

  private updateFog(s: ObjState): void {
    const viewer = this.viewer;
    if (viewer < 0) {
      s.explored = true;
      return;
    }
    if (s.fogV === this.visionV) return;
    s.fogV = this.visionV;
    s.explored = this.world.vision.explored(viewer, s.x, s.z);
  }

  /**
   * A ruin's state as the viewer knows it. Explored while the viewer sees it: it crumbles (after the
   * reward's twinkles) and is gone. Explored in the fog: it stands as last seen, glint and all, and is
   * simply gone once the viewer sees the place.
   */
  private watchRuin(s: ObjState): void {
    const used = s.o.used;
    if (used !== s.simUsed) {
      s.simUsed = used;
      if (used && s.explored && !s.gone && this.seesNow(s.x, s.z)) {
        s.used = true;
        s.crumble = this.time + CRUMBLE_DELAY;
      }
    }
    if (!used) {
      s.used = false;
      s.gone = false;
      s.crumble = -1;
      return;
    }
    if (s.crumble >= 0) {
      if (this.time - s.crumble > CRUMBLE_END) {
        s.crumble = -1;
        s.gone = true;
      }
    } else if (!s.gone && this.seesNow(s.x, s.z)) {
      s.used = true;
      s.gone = true;
    }
  }

  /** A ruin crumbling: the model shakes, sinks and fades, stones fall and dust rises (crumble.ts). */
  private drawCrumble(s: ObjState, models: boolean): void {
    const m = this.model(s.model);
    if (!this.inView(s.x, s.y + m.height / 2, s.z, m.radius + 6)) return;
    this.crumbles.draw(s.id, m, s.x, s.y, s.z, s.cos, s.sin, this.time - s.crumble, models);
    if (models) this.drawn++;
  }

  /** The viewer sees (x, z) now (always without a viewer). */
  private seesNow(x: number, z: number): boolean {
    return this.viewer < 0 || this.world.vision.visible(this.viewer, x, z);
  }

  /** Give every objective with a hold square a ring slot and rebuild the ring mesh. */
  private rebuildRings(): void {
    this.ringsDirty = false;
    const specs = this.ringSpecs;
    specs.length = 0;
    for (const s of this.list) {
      s.ring = -1;
      const r = OBJECTIVES[s.o.kind].holdRadius;
      if (r <= 0 || specs.length >= MAX_RINGS) continue;
      s.ring = specs.length;
      specs.push({ x: s.o.x, z: s.o.z, radius: r });
    }
    this.rings.build(this.world.map, specs);
  }

  /** Update one ring from what the viewer sees; returns true when it shows. */
  private ring(s: ObjState): boolean {
    if (!s.explored) {
      this.rings.set(s.ring, 0, 0, 0, 0, 0, 0, 0, 0);
      return false;
    }
    const o = s.o;
    const viewer = this.viewer;
    if (viewer < 0 || this.world.vision.visible(viewer, o.x, o.z)) {
      let bar = o.capture;
      let by = o.capturer;
      if (o.city >= 0) {
        const c = this.world.getCity(o.city);
        if (c !== undefined && c.capture > bar) {
          bar = c.capture;
          by = c.capturer;
        }
      }
      s.owner = o.owner;
      s.capturer = by;
      s.bar = by >= 0 && by !== o.owner ? clamp(bar, 0, 1) : 0;
    }
    let r: number;
    let g: number;
    let b: number;
    if (s.owner >= 0) {
      const c = this.colorOf(s.owner, this.tmpColor);
      r = c.r;
      g = c.g;
      b = c.b;
    } else {
      r = UNHELD[0];
      g = UNHELD[1];
      b = UNHELD[2];
    }
    const cc = s.bar > 0 ? this.colorOf(s.capturer, this.tmpColor2) : this.tmpColor2.setRGB(1, 1, 1);
    this.rings.set(s.ring, r, g, b, s.owner >= 0 ? 0.85 : 0.55, cc.r, cc.g, cc.b, s.bar);
    return true;
  }

  private colorOf(owner: number, out: THREE.Color): THREE.Color {
    const p = this.world.players[owner];
    const hex = p === undefined || p.id !== owner ? NEUTRAL_COLOR : p.neutral === true ? NEUTRAL_COLOR : p.color;
    return out.setHex(hex);
  }

  // ---- Drawing ----

  private model(id: number): ObjectiveModel {
    let m = this.models[id];
    if (!m) {
      m = buildObjectiveModel(id);
      this.models[id] = m;
    }
    return m;
  }

  private batch(id: number): ModelBatch {
    let b = this.batches[id];
    if (!b) {
      const m = this.model(id);
      b = new ModelBatch(this.group, m.geometry, this.materials.main, this.materials.depth, `objectives:${id}`, 4);
      this.batches[id] = b;
      this.batchList.push(b);
    }
    return b;
  }

  /** True when a sphere about (x, y, z) is in view. */
  private inView(x: number, y: number, z: number, r: number): boolean {
    this.sphere.center.set(x, y, z);
    this.sphere.radius = r;
    return this.frustum.intersectsSphere(this.sphere);
  }

  private drawSite(s: ObjState): void {
    const m = this.model(s.model);
    if (!this.inView(s.x, s.y + m.height / 2, s.z, m.radius + 1)) return;
    let r = 0.55;
    let g = 0.55;
    let b = 0.5;
    if (s.model === OM.Camp) {
      const c = this.tmpColor.setHex(MERCENARY_COLOR);
      r = c.r;
      g = c.g;
      b = c.b;
    } else if (s.model === OM.Depot) {
      const c = this.tmpColor.setHex(NEUTRAL_COLOR);
      r = c.r;
      g = c.g;
      b = c.b;
    }
    this.batch(s.model).add(s.x, s.y, s.z, s.cos, s.sin, 1, 1, r, g, b, NO_CLIP);
    this.drawn++;
  }

  /** The tent and banner of every player with an embassy, beside the Free City's hall. */
  private drawEmbassies(): void {
    const { world } = this;
    for (const city of world.cities) {
      const envoys = city.freeCity?.embassies;
      if (!envoys?.length || city.ruined) continue;
      const hall = world.getBuilding(city.townHall);
      if (hall === undefined || (this.viewer >= 0 && !world.vision.explored(this.viewer, hall.x, hall.z))) continue;
      for (let i = 0; i < envoys.length; i++) {
        const at = this.envoySpot(city.id, hall, i);
        const m = this.model(OM.Envoy);
        if (!this.inView(at.x, at.y + m.height / 2, at.z, m.radius)) continue;
        const c = this.colorOf(envoys[i]!, this.tmpColor);
        this.batch(OM.Envoy).add(at.x, at.y, at.z, Math.cos(hall.rot), Math.sin(hall.rot), 1, 1, c.r, c.g, c.b, NO_CLIP);
        this.drawn++;
      }
    }
  }

  /** Free ground for the `i`-th envoy: beside the hall, else in a ring round it. Found once. */
  private envoySpot(city: number, hall: Building, i: number): { x: number; y: number; z: number } {
    const key = city * 16 + i;
    let out = this.envoys.get(key);
    if (out !== undefined) return out;
    const { map } = this.world;
    const free = (x: number, z: number): boolean => {
      for (let a = 0; a < 8; a++) if (!map.nav.isWalkable(x + 2.4 * Math.sin(a * Math.PI / 4), z + 2.4 * Math.cos(a * Math.PI / 4))) return false;
      for (const at of this.envoys.values()) if (Math.hypot(at.x - x, at.z - z) < 6) return false;
      return true;
    };
    let x = hall.x, z = hall.z;
    // From the front corners outward, so the banner stands where visitors arrive.
    search: for (let r = Math.max(hall.w, hall.d) / 2 + 4; r < 40; r += 2) {
      for (const a of [0.8, -0.8, 1.2, -1.2, 1.7, -1.7, 2.3, -2.3]) {
        x = hall.x + Math.sin(hall.rot + a) * r;
        z = hall.z + Math.cos(hall.rot + a) * r;
        if (free(x, z)) break search;
      }
    }
    out = { x, y: heightAt(map, x, z), z };
    this.envoys.set(key, out);
    return out;
  }

  /** Glints and flames of an objective's site. */
  private siteGlows(s: ObjState): void {
    const o = s.o;
    const t = this.time;
    if (o.kind === 'ruins' && !s.used) {
      // Something catches the light until a scout has explored them.
      for (let k = 0; k < 3; k++) {
        const ph = t * 1.3 + s.phase * 6.28 + k * 2.1;
        const tw = Math.max(0, Math.sin(ph)) ** 6;
        if (tw < 0.02) continue;
        const a = s.phase * 6.28 + k * 2.4;
        const x = s.x + Math.sin(a) * (1.2 + k);
        const z = s.z + Math.cos(a) * (1.2 + k);
        if (!this.inView(x, s.y + 1, z, 2)) continue;
        this.glows.add(x, s.y + 0.6 + k * 0.5, z, 0.5 + 0.9 * tw, RUIN_GLINT[0] * 2.2 * tw, RUIN_GLINT[1] * 2.2 * tw, RUIN_GLINT[2] * 2.2 * tw, GlowKind.Spark);
      }
    } else if (o.kind === 'goldMine') {
      if (!this.inView(s.gx, s.y + 1, s.gz, s.gr + 3)) return;
      const n = 9;
      for (let k = 0; k < n; k++) {
        const ph = t * (1.1 + (k % 3) * 0.35) + k * 1.7 + s.phase * 6.28;
        const tw = Math.max(0, Math.sin(ph)) ** 8;
        if (tw < 0.02) continue;
        const a = k * 2.399963 + s.phase;
        const rr = s.gr * (0.35 + 0.65 * ((k * 0.618034) % 1));
        const x = s.gx + Math.sin(a) * rr;
        const z = s.gz + Math.cos(a) * rr;
        const y = heightAt(this.world.map, x, z) + 0.5 + (k % 4) * 0.35;
        this.glows.add(x, y, z, 0.6 + 1.0 * tw, GOLD_GLINT[0] * 2.4 * tw, GOLD_GLINT[1] * 2.4 * tw, GOLD_GLINT[2] * 2.4 * tw, GlowKind.Spark);
      }
      this.glows.add(s.gx, s.y + 0.8, s.gz, s.gr * 0.9, GOLD_GLINT[0] * 0.16, GOLD_GLINT[1] * 0.14, GOLD_GLINT[2] * 0.08, GlowKind.Halo);
    } else if (s.model === OM.Camp || o.kind === 'thievesCamp') {
      // The camp fire flickers (the mercenaries' is at (0.2, 0.2) in the model).
      const mx = s.model === OM.Camp ? 0.2 : THIEF_FIRE.x;
      const mz = s.model === OM.Camp ? 0.2 : THIEF_FIRE.z;
      const fx = s.x + mx * s.cos + mz * s.sin;
      const fz = s.z - mx * s.sin + mz * s.cos;
      if (!this.inView(fx, s.y + 1, fz, 3)) return;
      const f = 0.8 + 0.2 * Math.sin(t * 13 + s.phase * 9) + 0.1 * Math.sin(t * 29);
      this.glows.add(fx, s.y + 0.8, fz, 2.4 * f, FIRE_GLOW[0] * 0.9 * f, FIRE_GLOW[1] * 0.9 * f, FIRE_GLOW[2] * 0.9 * f, GlowKind.Halo);
    }
  }

  private drawRelic(r: Relic, alpha: number, models: boolean, glows: boolean): void {
    const ri = relicIndex(r.type);
    const glow = RELIC_GLOW[ri % RELIC_GLOW.length]!;
    const viewer = this.viewer;
    const onGround = r.carrier < 0 && r.temple < 0;
    // Seen carried or housed now: the viewer knows it no longer lies where they last saw it.
    let seenElsewhere = false;
    if (r.carrier >= 0) seenElsewhere = this.drawCarried(r, ri, glow, alpha, models, glows);
    else if (r.temple >= 0) seenElsewhere = this.drawHoused(r, glow, glows);
    if (viewer < 0) {
      if (onGround) this.drawOnGround(r, ri, glow, r.x, r.z, models, glows);
      return;
    }
    // On the ground: where it lies while that spot is in sight, else where the viewer last saw it.
    const vision = this.world.vision;
    let mem = this.relicMemory.get(r.id);
    if (mem === undefined) {
      mem = { ground: false, x: r.x, z: r.z };
      this.relicMemory.set(r.id, mem);
    }
    if (onGround && vision.visible(viewer, r.x, r.z)) {
      mem.ground = true;
      mem.x = r.x;
      mem.z = r.z;
    } else if (mem.ground && (seenElsewhere || vision.visible(viewer, mem.x, mem.z))) {
      mem.ground = false;
    }
    if (mem.ground) this.drawOnGround(r, ri, glow, mem.x, mem.z, models, glows);
  }

  /** A relic floating over the priest who carries it; true when the viewer sees it. */
  private drawCarried(r: Relic, ri: number, glow: RGB, alpha: number, models: boolean, glows: boolean): boolean {
    const squad = this.world.getSquad(r.carrier);
    if (squad === undefined || squad.garrison >= 0) return false;
    if (this.viewer >= 0 && !this.world.vision.squadVisible(this.viewer, squad)) return false;
    const so = leadSoldier(squad);
    if (so === null) return false;
    const t = this.time;
    const x = so.prevPos.x + (so.pos.x - so.prevPos.x) * alpha;
    const z = so.prevPos.z + (so.pos.z - so.prevPos.z) * alpha;
    const y = heightAt(this.world.map, x, z) + CARRY_Y + 0.12 * Math.sin(t * 2.2 + r.id);
    if (!this.inView(x, y, z, 2)) return true;
    if (models) this.relicModel(ri, x, y, z, t * 0.9 + r.id, 0.75);
    if (glows) this.glows.add(x, y + 0.35, z, 1.5, glow[0] * 0.9, glow[1] * 0.9, glow[2] * 0.9, GlowKind.Halo);
    return true;
  }

  /**
   * A glow over the temple that houses a relic: always over the viewer's and allies' temples, over
   * another side's only while the viewer sees the temple (a glow is an effect: hidden in fog). True
   * when the viewer sees it.
   */
  private drawHoused(r: Relic, glow: RGB, glows: boolean): boolean {
    const b = this.world.getBuilding(r.temple);
    if (b === undefined) return false;
    const viewer = this.viewer;
    if (viewer >= 0 && this.hostile.fogged(viewer, b.owner) && !footprintVisible(this.world.vision, viewer, b.x, b.z, b.rot, b.w, b.d)) return false;
    if (!glows) return true;
    const t = this.time;
    const y = standLevel(this.world.map, b) + 6.5;
    if (!this.inView(b.x, y, b.z, 5)) return true;
    const p = 0.8 + 0.2 * Math.sin(t * 1.6 + r.id * 1.3);
    const ox = Math.sin(r.id * 2.1) * 1.2;
    const oz = Math.cos(r.id * 2.1) * 1.2;
    this.glows.add(b.x + ox, y, b.z + oz, 4.6 * p, glow[0] * 0.5 * p, glow[1] * 0.5 * p, glow[2] * 0.5 * p, GlowKind.Halo);
    const a = t * 0.8 + r.id;
    this.glows.add(b.x + Math.sin(a) * 2.2, y + 1.2 + 0.4 * Math.sin(t * 1.3), b.z + Math.cos(a) * 2.2, 0.9, glow[0] * 1.4, glow[1] * 1.4, glow[2] * 1.4, GlowKind.Spark);
    return true;
  }

  /** A relic on the ground at (x, z): on its pedestal at a relic site, or lying where its carrier fell. */
  private drawOnGround(r: Relic, ri: number, glow: RGB, x0: number, z0: number, models: boolean, glows: boolean): void {
    const t = this.time;
    const site = this.siteAt(x0, z0);
    const ground = site !== null ? site.y : heightAt(this.world.map, x0, z0);
    const x = site !== null ? site.x : x0;
    const z = site !== null ? site.z : z0;
    const y = site !== null ? ground + PEDESTAL_TOP + 0.08 + 0.08 * Math.sin(t * 1.8 + r.id) : ground + 0.02;
    if (!this.inView(x, y, z, 2.5)) return;
    if (models) this.relicModel(ri, x, y, z, site !== null ? t * 0.5 + r.id : r.id * 1.7, site !== null ? 1 : 0.9);
    if (glows) {
      const p = 0.85 + 0.15 * Math.sin(t * 2.4 + r.id);
      this.glows.add(x, y + 0.5, z, 2.2 * p, glow[0] * 0.75 * p, glow[1] * 0.75 * p, glow[2] * 0.75 * p, GlowKind.Halo);
    }
  }

  private relicModel(ri: number, x: number, y: number, z: number, rot: number, k: number): void {
    this.batch(OM.Relic0 + ri).add(x, y, z, Math.cos(rot), Math.sin(rot), k, 1, 1, 1, 1, NO_CLIP);
    this.drawn++;
  }

  /** The relic site whose pedestal stands at (x, z), or null. */
  private siteAt(x: number, z: number): ObjState | null {
    for (let i = 0; i < this.list.length; i++) {
      const s = this.list[i]!;
      if (s.model !== OM.Pedestal) continue;
      if (Math.abs(s.x - x) <= ON_SITE && Math.abs(s.z - z) <= ON_SITE) return s;
    }
    return null;
  }

  /** Sort the neutral side's squads into raiders and garrisons (decided when each is first seen). */
  private findRaiders(): void {
    const out = this.raiders;
    out.length = 0;
    if (this.neutral < 0) return;
    const squads = this.world.squads;
    for (let i = 0; i < squads.length; i++) {
      const q = squads[i]!;
      if (q.owner !== this.neutral || q.destroyed || q.type.role !== 'military') continue;
      let is = this.raider.get(q.id);
      if (is === undefined) {
        is = !this.nearNeutralBuilding(q);
        this.raider.set(q.id, is);
      }
      if (is) out.push(q);
    }
    // Forget squads that are gone.
    if (this.raider.size > out.length + 64) {
      for (const id of this.raider.keys()) if (this.world.getSquad(id) === undefined) this.raider.delete(id);
    }
  }

  private nearNeutralBuilding(q: Squad): boolean {
    const so = leadSoldier(q);
    const x = so !== null ? so.pos.x : q.anchor.x;
    const z = so !== null ? so.pos.z : q.anchor.z;
    const r2 = GARRISON_REACH * GARRISON_REACH;
    for (const b of this.world.buildings) {
      if (b.owner !== this.neutral) continue;
      if ((b.x - x) * (b.x - x) + (b.z - z) * (b.z - z) < r2) return true;
    }
    return false;
  }

  private drawRaider(q: Squad, alpha: number): void {
    if (this.viewer >= 0 && !this.world.vision.squadVisible(this.viewer, q)) return;
    const so = leadSoldier(q);
    if (so === null) return;
    const f = so.prevFacing + (so.facing - so.prevFacing) * alpha;
    const fx = Math.sin(f);
    const fz = Math.cos(f);
    // Carried just behind and beside the lead soldier.
    const x = so.prevPos.x + (so.pos.x - so.prevPos.x) * alpha - fx * 0.45 + fz * 0.35;
    const z = so.prevPos.z + (so.pos.z - so.prevPos.z) * alpha - fz * 0.45 - fx * 0.35;
    const y = heightAt(this.world.map, x, z) + 0.2;
    if (!this.inView(x, y + 2.5, z, 3)) return;
    const c = this.tmpColor.setHex(RAIDER_COLOR);
    this.batch(OM.RaiderBanner).add(x, y, z, Math.cos(f), Math.sin(f), 1, 1, c.r, c.g, c.b, NO_CLIP);
    this.drawn++;
  }
}

/** Explored ruins and finished thieves' camps crumble to dust. */
const crumbles = (o: Objective): boolean => o.kind === 'ruins' || o.kind === 'thievesCamp';

/** The first living soldier of a squad, or null. */
function leadSoldier(q: Squad): Squad['soldiers'][number] | null {
  const list = q.soldiers;
  for (let i = 0; i < list.length; i++) if (list[i]!.alive) return list[i]!;
  return null;
}

/** Index of a relic type in RELICS (0 when unknown). */
function relicIndex(type: string): number {
  for (let i = 0; i < RELICS.length; i++) if (RELICS[i]!.id === type) return i;
  return 0;
}
