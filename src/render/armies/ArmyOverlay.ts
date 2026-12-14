// Armies and alerts on the ground (docs/TECH.md section 24.7): the dotted planned path (Army.path) of each
// of the viewer's selected armies (an army is selected when any of its squads is), and of every own army
// in strategic zoom, in the army's colour, flowing toward the goal; the ring of red dots around an Attack
// Area circle (play-test round 11) of the same armies, and the same for Attack Area groups of squads
// outside armies; and the red glow at the viewer's attack spots (drawn
// by the ground materials). The floating army label is the UI's.
// One instanced draw for all paths; no allocations per frame.

import * as THREE from 'three';
import { clamp, smoothstep } from '../../core/math';
import { ARMY } from '../../data/armies';
import type { Selection } from '../../input/Selection';
import { areaGroups } from '../../sim/armies';
import type { Army } from '../../sim/types';
import type { World } from '../../sim/World';
import { groundUniformsFor } from '../fog/groundShader';
import { armyColor } from './armyColor';
import { AttackGlows } from './attackGlows';
import { DotLayer, PathWriter, type PathStyle } from './pathDots';

/** Dot spacing, radius and lift at close range (m); everything grows with camera distance. */
const DOT_STEP = 2.6;
const DOT_RADIUS = 0.3;
const DOT_LIFT = 0.12;
/** The goal disc is this many dots wide. */
const END_SCALE = 2.2;
/** The dots flow toward the goal at this speed (m/s at close range). */
const FLOW_SPEED = 1.5;
/** Most dots per path (longer paths stretch their spacing) and paths drawn at once. */
const MAX_DOTS = 320;
const MAX_PATHS = ARMY.maxArmies + 3;
/** Strategic zoom range over which unselected armies' paths fade in. */
const STRATEGIC_FROM = 0.05;
const STRATEGIC_TO = 0.4;
/** Seconds a path fades in or out when its army is selected or let go. */
const PATH_FADE = 0.15;
/** Path opacity when selected, and for the other armies in strategic zoom. */
const SELECTED_ALPHA = 0.92;
const OTHER_ALPHA = 0.7;
/** Size factor from camera distance: distance / SIZE_DIST, clamped to 1..SIZE_MAX. */
const SIZE_DIST = 55;
const SIZE_MAX = 6;
/** Attack Area ring: its colour (the target tool's red), dot spacing as a multiple of DOT_STEP, and dot count limits. */
const AREA_COLOR = 0xec5a4f;
const AREA_STEP = 1.6;
const AREA_MIN_DOTS = 12;
const AREA_MAX_DOTS = 96;
/** The ring turns slowly (rad/s). */
const AREA_SPIN = 0.08;
/** Draw after the ground, territory borders and markers' fills. */
const RENDER_ORDER = 2;

export interface ArmyOverlayStats {
  /** Paths and dots drawn this frame. */
  paths: number;
  dots: number;
  /** Attack glows shown this frame. */
  glows: number;
}

export class ArmyOverlay {
  private readonly world: World;
  private readonly viewer: number;
  private readonly dots: DotLayer;
  private readonly writer = new PathWriter();
  private readonly glows: AttackGlows;
  private readonly style: PathStyle = {
    step: DOT_STEP,
    radius: DOT_RADIUS,
    lift: DOT_LIFT,
    phase: 0,
    endScale: END_SCALE,
    maxDots: MAX_DOTS,
    r: 1,
    g: 1,
    b: 1,
    alpha: 1,
  };
  private readonly color = new THREE.Color();
  /** Path fade by army id (0..1); ids are small, so a typed array (grown rarely). */
  private fades = new Float32Array(64);
  private camera: THREE.Camera | null = null;
  /** The camera the scene was last drawn with (used when none was given). */
  private seen: THREE.Camera | null = null;
  private readonly scene: THREE.Scene;
  private readonly sceneHook: THREE.Scene['onBeforeRender'];
  private readonly prevSceneHook: THREE.Scene['onBeforeRender'];
  /** Centre of the army being drawn. */
  private cx = 0;
  private cz = 0;
  private clock = 0;
  private readonly statsData: ArmyOverlayStats = { paths: 0, dots: 0, glows: 0 };

  constructor(scene: THREE.Scene, world: World, viewer: number) {
    this.world = world;
    this.viewer = viewer;
    this.dots = new DotLayer(scene, MAX_PATHS * (MAX_DOTS + 2), 'army-paths', RENDER_ORDER);
    // Learn the view camera from the scene's draw (every frame, even while no path shows, so a path
    // that appears is sized for where the camera is now), and from the dots' own draw as a backup.
    this.scene = scene;
    const prev = scene.onBeforeRender;
    this.prevSceneHook = prev;
    this.sceneHook = (renderer, s, camera, geometry, material, group) => {
      prev.call(scene, renderer, s, camera, geometry, material, group);
      this.seen = camera;
    };
    scene.onBeforeRender = this.sceneHook;
    this.dots.mesh.onBeforeRender = (_r, _s, camera) => {
      this.seen = camera;
    };
    this.glows = new AttackGlows(groundUniformsFor(scene));
  }

  /** Counters for this frame (tests and debug). */
  get stats(): Readonly<ArmyOverlayStats> {
    return this.statsData;
  }

  /** Optional: the view camera, so far paths grow to stay readable (else the camera the scene was drawn with). */
  setCamera(camera: THREE.Camera | null): void {
    this.camera = camera;
  }

  update(dt: number, selection: Selection, strategicT: number): void {
    const step = dt > 0 ? dt : 0;
    this.clock += step;
    const world = this.world;
    const st = clamp(strategicT, 0, 1);
    const others = smoothstep(STRATEGIC_FROM, STRATEGIC_TO, st) * OTHER_ALPHA;
    const dots = this.dots;
    dots.begin();
    let paths = 0;
    // Armies, then the Attack Area groups of squads outside armies (sim/armies/groups.ts: negative ids, no fade).
    for (let pass = 0; pass < 2; pass++) {
      const armies = pass === 0 ? world.armies : areaGroups(world);
      for (let i = 0; i < armies.length; i++) {
        const army = armies[i]!;
        if (army.owner !== this.viewer) continue;
        const want = this.selected(army, selection) ? SELECTED_ALPHA : others;
        const fade = this.fade(army.id, want, step);
        if (fade <= 0.01) continue;
        if (army.order.kind === 'attackRegion') this.drawArea(army.order.x, army.order.z, army.order.r, fade);
        if (army.path.length === 0 || paths >= MAX_PATHS) continue;
        if (!this.centre(army)) continue;
        if (this.drawPath(army, fade)) paths++;
      }
    }
    dots.commit();
    this.glows.update(world, this.viewer, step);
    const stats = this.statsData;
    stats.paths = paths;
    stats.dots = dots.count;
    stats.glows = this.glows.count;
  }

  dispose(): void {
    if (this.scene.onBeforeRender === this.sceneHook) this.scene.onBeforeRender = this.prevSceneHook;
    this.seen = null;
    this.dots.dispose();
    this.glows.clear();
  }

  // ---- Paths ----

  /** Centre of the army's squads on the field, into cx, cz. False when none is out. */
  private centre(army: Army): boolean {
    let n = 0;
    let x = 0;
    let z = 0;
    const ids = army.squads;
    for (let k = 0; k < ids.length; k++) {
      const sq = this.world.getSquad(ids[k]!);
      if (sq === undefined || sq.destroyed || sq.garrison >= 0) continue;
      x += sq.anchor.x;
      z += sq.anchor.z;
      n++;
    }
    if (n === 0) return false;
    this.cx = x / n;
    this.cz = z / n;
    return true;
  }

  private drawPath(army: Army, alpha: number): boolean {
    const k = this.sizeFactor(this.cx, this.cz);
    const s = this.style;
    s.step = DOT_STEP * k;
    s.radius = DOT_RADIUS * k;
    s.lift = DOT_LIFT * k;
    // The flow phase is a share of one step, so zooming (which scales the step) never jumps it.
    s.phase = ((this.clock * FLOW_SPEED) / DOT_STEP) % 1;
    this.color.setHex(armyColor(army));
    s.r = this.color.r;
    s.g = this.color.g;
    s.b = this.color.b;
    s.alpha = alpha;
    return this.writer.write(this.dots, this.world.map, army.path, this.cx, this.cz, s) > 0;
  }

  /** The Attack Area circle (x, z, r) as a ring of dots on the ground. */
  private drawArea(x: number, z: number, r: number, alpha: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(z) || !(r > 0)) return;
    const k = this.sizeFactor(x, z);
    const n = Math.round(clamp((Math.PI * 2 * r) / (DOT_STEP * AREA_STEP * k), AREA_MIN_DOTS, AREA_MAX_DOTS));
    this.color.setHex(AREA_COLOR);
    const spin = this.clock * AREA_SPIN;
    const map = this.world.map;
    for (let i = 0; i < n; i++) {
      const a = spin + (i / n) * Math.PI * 2;
      if (!this.dots.push(map, x + Math.sin(a) * r, z + Math.cos(a) * r, DOT_RADIUS * k * 1.3, DOT_LIFT * k, this.color.r, this.color.g, this.color.b, alpha)) return;
    }
  }

  /** An army is selected when any of its squads is. */
  private selected(army: Army, selection: Selection): boolean {
    if (selection.selected.size === 0) return false;
    const ids = army.squads;
    for (let k = 0; k < ids.length; k++) if (selection.has(ids[k]!)) return true;
    return false;
  }

  /** Ease the army's path fade toward `want`. */
  private fade(id: number, want: number, dt: number): number {
    if (id < 0) return want;
    if (id >= this.fades.length) {
      let n = this.fades.length;
      while (n <= id) n *= 2;
      const grown = new Float32Array(n);
      grown.set(this.fades);
      this.fades = grown;
    }
    const f = this.fades;
    const cur = f[id]!;
    const rate = dt / PATH_FADE;
    const next = cur < want ? Math.min(want, cur + rate) : Math.max(want, cur - rate);
    f[id] = next;
    return next;
  }

  /** 1 close up, up to SIZE_MAX far away, from the camera distance to (x, z). */
  private sizeFactor(x: number, z: number): number {
    const camera = this.camera ?? this.seen;
    if (camera === null) return 1;
    const e = camera.matrixWorld.elements;
    const d = Math.hypot(e[12]! - x, e[13]! - this.world.surfaceY(x, z), e[14]! - z);
    return clamp(d / SIZE_DIST, 1, SIZE_MAX);
  }
}
