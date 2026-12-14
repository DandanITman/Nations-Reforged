// The general's aura on the ground (play-test round 12: "general range should be visible in army"). While
// the player selects an own army with a general, its general or any of its squads, a soft ring of dots in
// the player's colour lies at the aura radius around the general and follows him: a bright outer row and
// a faint inner row, so it reads as an edge and not a wall. While the pointer is over a general skill
// button whose radius differs (Rally, Siege Camp), that skill's ring shows instead and turns slowly; one
// with the aura's own radius (Inspire, Nagashino Volley) brightens the aura ring. Radii come from data
// (ui/generalAura.ts). Fades out with strategic zoom like the selection rings. One instanced draw.

import * as THREE from 'three';
import { clamp, smoothstep } from '../../core/math';
import { GENERAL_SKILLS } from '../../data/armies';
import type { Selection } from '../../input/Selection';
import type { World } from '../../sim/World';
import { auraHover, hoverRadius, selectedAura } from '../../ui/generalAura';
import { DotLayer } from './pathDots';

/** Dot spacing, dot radius and lift at close range (m); everything grows with camera distance. */
const STEP = 1.5;
const DOT_R = 0.26;
const INNER_DOT_R = 0.17;
const LIFT = 0.11;
/** The faint inner row sits this far inside the ring (m at close range). */
const INNER_GAP = 0.85;
/** Dots per row, at least and at most (a long ring stretches its spacing). */
const MIN_DOTS = 32;
const MAX_DOTS = 220;
/** Opacity of the outer and inner rows, and of the outer row while a skill button with this radius is hovered. */
const OUTER_ALPHA = 0.62;
const INNER_ALPHA = 0.26;
const HOVER_ALPHA = 0.9;
/** A hovered skill's ring turns slowly (rad/s); the aura ring stands still. */
const SKILL_SPIN = 0.12;
/** Seconds the ring takes to fade in. */
const FADE_IN = 0.18;
/** Fades out with strategic zoom between these (the selection rings' range). */
const ZOOM_FROM = 0.35;
const ZOOM_TO = 0.5;
/** Share of white mixed into the player colour, so dark colours still read on grass. */
const LIGHTEN = 0.3;
/** Size factor from camera distance: distance / SIZE_DIST, clamped to 1..SIZE_MAX. */
const SIZE_DIST = 55;
const SIZE_MAX = 6;
/** Draw with the other ground markers. */
const RENDER_ORDER = 2;

export class GeneralAuraRing {
  private readonly world: World;
  private readonly dots: DotLayer;
  private camera: THREE.Camera | null = null;
  private viewer: number;
  private readonly color = new THREE.Color();
  private colorOwner = -2;
  private fade = 0;
  private clock = 0;
  /** What was drawn last frame (tests and debug): the ring radius, 0 when hidden, and whether it was a skill's. */
  shownRadius = 0;
  shownSkill = false;

  constructor(scene: THREE.Scene, world: World, viewer: number) {
    this.world = world;
    this.viewer = viewer;
    this.dots = new DotLayer(scene, MAX_DOTS * 2 + 8, 'marker-general-aura', RENDER_ORDER);
  }

  /** Dots drawn this frame. */
  get count(): number {
    return this.dots.count;
  }

  setCamera(camera: THREE.Camera | null): void {
    this.camera = camera;
  }

  setViewer(id: number): void {
    this.viewer = id;
  }

  update(selection: Selection, alpha: number, dt: number, strategicT: number): void {
    this.clock += dt > 0 ? dt : 0;
    const dots = this.dots;
    dots.begin();
    this.shownRadius = 0;
    this.shownSkill = false;
    const zoom = 1 - smoothstep(ZOOM_FROM, ZOOM_TO, strategicT);
    const v = zoom > 0.01 && selection.selected.size > 0 ? selectedAura(this.world, selection.selected, this.viewer) : null;
    if (v === null || v.sheltered) {
      this.fade = 0;
      dots.commit();
      return;
    }
    this.fade = Math.min(1, this.fade + (dt > 0 ? dt : 0) / FADE_IN);
    if (this.colorOwner !== v.army.owner) {
      this.colorOwner = v.army.owner;
      const p = this.world.players.find((pl) => pl.id === v.army.owner);
      this.color.setHex(p ? p.color : 0xffffff).lerp(new THREE.Color(0xffffff), LIGHTEN);
    }
    const lead = v.lead;
    const x = lead.prevPos.x + (lead.pos.x - lead.prevPos.x) * alpha;
    const z = lead.prevPos.z + (lead.pos.z - lead.prevPos.z) * alpha;
    const hover = auraHover(selection);
    const skillR = hoverRadius(v, hover);
    const skill = skillR > 0;
    const r = skill ? skillR : v.radius;
    // A hovered skill with the aura's own radius lights the aura ring up.
    const lit = skill || (hover !== null && GENERAL_SKILLS[hover].radius === v.radius);
    const a = this.fade * zoom;
    const k = this.sizeFactor(x, z);
    const n = Math.round(clamp((Math.PI * 2 * r) / (STEP * k), MIN_DOTS, MAX_DOTS));
    const spin = skill ? this.clock * SKILL_SPIN : 0;
    const map = this.world.map;
    const c = this.color;
    const outer = (lit ? HOVER_ALPHA : OUTER_ALPHA) * a;
    const ri = Math.max(1, r - INNER_GAP * k);
    for (let i = 0; i < n; i++) {
      const t = spin + (i / n) * Math.PI * 2;
      dots.push(map, x + Math.sin(t) * r, z + Math.cos(t) * r, DOT_R * k, LIFT * k, c.r, c.g, c.b, outer);
      // The inner row sits between the outer dots, so the two rows read as one soft band.
      const u = t + Math.PI / n;
      dots.push(map, x + Math.sin(u) * ri, z + Math.cos(u) * ri, INNER_DOT_R * k, LIFT * k, c.r, c.g, c.b, INNER_ALPHA * a);
    }
    dots.commit();
    this.shownRadius = r;
    this.shownSkill = skill;
  }

  dispose(): void {
    this.dots.dispose();
  }

  /** 1 close up, up to SIZE_MAX far away, from the camera distance to (x, z). */
  private sizeFactor(x: number, z: number): number {
    const cam = this.camera;
    if (cam === null) return 1;
    const e = cam.matrixWorld.elements;
    const d = Math.hypot(e[12]! - x, e[13]! - this.world.surfaceY(x, z), e[14]! - z);
    return clamp(d / SIZE_DIST, 1, SIZE_MAX);
  }
}
