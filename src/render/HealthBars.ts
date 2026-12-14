// Squad health bars (play-test round 13, Rise of Nations style): a small bar over each squad that is
// selected (ui/healthBar.ts healthBarShown), green to yellow to red by its
// health share. Constant screen size, drawn on top of the world. In strategic zoom the same bar slides
// under the squad's badge (StrategicView). Health comes from squadHealth() only (sim/combat/health.ts).
//
// One draw call for every bar: an instanced quad with a small shader that draws the frame, the fill and
// the empty part. Each squad keeps its slot while its bar shows (pooled), so share, colour and badge size
// are written only when they change; only the centres move every frame. Fog of war: enemy squads the
// viewer cannot see and sheltered squads show no bar (fog/visibility.ts).

import * as THREE from 'three';
import { surfaceAt } from '../sim/map/heightfield';
import { squadHealth } from '../sim/combat/health';
import { wallLift } from '../sim/combat/wallMen';
import type { Squad } from '../sim/types';
import type { World } from '../sim/World';
import type { Selection } from '../input/Selection';
import { healthBarShown, healthColor } from '../ui/healthBar';
import { squadVisibility, type SquadVisibility } from './fog/visibility';

/** Bar size in CSS pixels over the squad (close view) and under its badge (strategic zoom). */
export const BAR_W = 34;
export const BAR_H = 5;
const STRAT_W = 28;
const STRAT_H = 5;
/** Meters over the walking surface at close range: over the men's heads, higher for riders and engines. */
const LIFT_FOOT = 2.9;
const LIFT_MOUNTED = 3.8;
/** StrategicView: badge lift (m), badge size (px), selected badge scale, civil token size (px). */
const BADGE_LIFT = 4;
const ICON_PX = 34;
const SELECTED_SCALE = 1.22;
const TOKEN_PX = 22;
/** Gap between the badge's lower edge and the bar (px). */
const BADGE_GAP = 2;
/** Draw over the badges (StrategicView draws at 1000 and 1001). */
const RENDER_ORDER = 1002;
/** Floats per slot in the bar attribute: share, shown, badge offset (px), close lift (m). */
const BAR_STRIDE = 4;

const VERTEX = /* glsl */ `
attribute vec3 aCenter;
attribute vec4 aBar;
attribute vec3 aColor;
uniform vec2 uViewport;
uniform vec2 uClose;
uniform vec2 uStrat;
uniform float uT;
uniform float uBadgeLift;
varying vec2 vPx;
varying vec2 vSize;
varying float vShare;
varying vec3 vColor;
void main() {
  vSize = mix(uClose, uStrat, uT);
  vPx = (position.xy + 0.5) * vSize;
  vShare = aBar.x;
  vColor = aColor;
  vec3 c = aCenter;
  c.y += mix(aBar.w, uBadgeLift, uT);
  vec4 clip = projectionMatrix * modelViewMatrix * vec4(c, 1.0);
  vec2 px = vec2(position.x * vSize.x, position.y * vSize.y - aBar.z * uT);
  clip.xy += px * 2.0 / uViewport * clip.w;
  // A hidden slot, or a bar behind the camera: move it out of the clip volume.
  if (aBar.y < 0.5 || clip.w <= 0.0) clip = vec4(2.0, 2.0, 2.0, 1.0);
  gl_Position = clip;
}
`;

const FRAGMENT = /* glsl */ `
uniform float uOpacity;
varying vec2 vPx;
varying vec2 vSize;
varying float vShare;
varying vec3 vColor;
void main() {
  // Linear colours (colorspace_fragment turns them to sRGB): frame sRGB (0.03, 0.035, 0.045), empty
  // part sRGB (0.09, 0.09, 0.1). aColor is linear too (THREE.Color.setHex).
  vec4 col;
  if (vPx.x < 1.0 || vPx.y < 1.0 || vPx.x > vSize.x - 1.0 || vPx.y > vSize.y - 1.0) {
    col = vec4(0.0023, 0.0027, 0.0035, 0.92);
  } else {
    float f = (vPx.x - 1.0) / max(1.0, vSize.x - 2.0);
    col = f <= vShare ? vec4(vColor, 1.0) : vec4(0.0085, 0.0085, 0.01, 0.78);
  }
  gl_FragColor = vec4(col.rgb, col.a * uOpacity);
  #include <colorspace_fragment>
}
`;

/** Close range lift of a squad's bar (m over the walking surface). */
export function barLift(sq: Squad): number {
  return sq.type.mount !== 'none' || sq.type.gun !== null ? LIFT_MOUNTED : LIFT_FOOT;
}

/** How far under the badge centre the bar sits in strategic zoom (px): below the shield or token. */
export function badgeOffset(sq: Squad, selected: boolean): number {
  // The shield's lower tip is 0.4 of the badge below its centre; a token's disc fills 80 percent.
  const half = sq.type.role === 'military' ? ICON_PX * 0.4 * (selected ? SELECTED_SCALE : 1) : TOKEN_PX * 0.4;
  return half + BADGE_GAP + STRAT_H * 0.5;
}

export class HealthBars {
  private readonly world: World;
  private readonly visibility: SquadVisibility;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly material: THREE.ShaderMaterial;
  readonly mesh: THREE.Mesh;
  private capacity = 0;
  private center!: THREE.InstancedBufferAttribute;
  private bar!: THREE.InstancedBufferAttribute;
  private color!: THREE.InstancedBufferAttribute;
  /** Squad id per slot (-1 free), slot per squad id, free slots, slots in use (high water). */
  private slotSquad: number[] = [];
  private readonly slotOf = new Map<number, number>();
  private readonly free: number[] = [];
  private used = 0;
  /** Last written values per slot, to skip unchanged writes. */
  private lastShare: Float32Array = new Float32Array(0);
  private lastSel: Uint8Array = new Uint8Array(0);
  private barDirty = false;
  private colorDirty = false;
  private readonly rgb = new THREE.Color();
  private readonly viewport = new THREE.Vector2();
  private pass = 0;
  private seen: Int32Array = new Int32Array(0);

  constructor(scene: THREE.Scene, world: World) {
    this.world = world;
    this.visibility = squadVisibility(world);
    const quad = new THREE.PlaneGeometry(1, 1);
    this.geometry.index = quad.index;
    this.geometry.setAttribute('position', quad.getAttribute('position'));
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        uViewport: { value: new THREE.Vector2(1280, 720) },
        uClose: { value: new THREE.Vector2(BAR_W, BAR_H) },
        uStrat: { value: new THREE.Vector2(STRAT_W, STRAT_H) },
        uT: { value: 0 },
        uBadgeLift: { value: BADGE_LIFT },
        uOpacity: { value: 1 },
      },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    });
    this.grow(Math.max(32, world.squads.length));
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'squad-health-bars';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = RENDER_ORDER;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
    this.mesh.raycast = () => {};
    // Pixel sizes need the drawing size in CSS pixels; take it from the renderer as it draws.
    this.mesh.onBeforeRender = (renderer) => {
      renderer.getSize(this.viewport);
      if (this.viewport.x > 0 && this.viewport.y > 0) this.material.uniforms.uViewport!.value.copy(this.viewport);
    };
    scene.add(this.mesh);
  }

  /** Slots in use, for tests. */
  get slotsUsed(): number {
    return this.slotOf.size;
  }

  /** The share and shown flag of a squad's slot, for tests (null when it has no bar). */
  barOf(id: number): { share: number; color: [number, number, number]; offset: number } | null {
    const s = this.slotOf.get(id);
    if (s === undefined) return null;
    const b = this.bar.array as Float32Array;
    const c = this.color.array as Float32Array;
    return { share: b[s * BAR_STRIDE]!, color: [c[s * 3]!, c[s * 3 + 1]!, c[s * 3 + 2]!], offset: b[s * BAR_STRIDE + 2]! };
  }

  update(selection: Selection, alpha: number, strategicT: number): void {
    const t = strategicT <= 0 ? 0 : strategicT >= 1 ? 1 : strategicT;
    this.material.uniforms.uT!.value = t;
    const world = this.world;
    const squads = world.squads;
    const map = world.map;
    const pass = ++this.pass;
    let centerDirty = false;
    for (let i = 0; i < squads.length; i++) {
      const sq = squads[i]!;
      if (sq.destroyed || !this.visibility.shown(sq)) continue;
      const sel = selection.has(sq.id);
      const health = squadHealth(sq);
      if (!healthBarShown(health.share, sel)) continue;
      // Interpolated centre of the live men.
      let sx = 0;
      let sz = 0;
      let n = 0;
      const list = sq.soldiers;
      for (let j = 0; j < list.length; j++) {
        const so = list[j]!;
        if (!so.alive) continue;
        sx += so.prevPos.x + (so.pos.x - so.prevPos.x) * alpha;
        sz += so.prevPos.z + (so.pos.z - so.prevPos.z) * alpha;
        n++;
      }
      if (n === 0) continue;
      const slot = this.slotFor(sq.id);
      this.seen[slot] = pass;
      const x = sx / n;
      const z = sz / n;
      const c = this.center.array as Float32Array;
      c[slot * 3] = x;
      // Men on a wall top: the bar rides up with them at close range.
      c[slot * 3 + 1] = surfaceAt(map, x, z) + (1 - t) * wallLift(sq, alpha);
      c[slot * 3 + 2] = z;
      centerDirty = true;
      this.writeBar(slot, sq, health.share, sel);
    }
    // Free the slots of squads whose bar went away this frame.
    for (let s = 0; s < this.used; s++) {
      const id = this.slotSquad[s]!;
      if (id >= 0 && this.seen[s] !== pass) this.release(s);
    }
    while (this.used > 0 && this.slotSquad[this.used - 1]! < 0) this.used--;
    // Keep the free list to slots under the high water mark.
    if (this.free.length > 0) {
      let k = 0;
      for (let i = 0; i < this.free.length; i++) if (this.free[i]! < this.used) this.free[k++] = this.free[i]!;
      this.free.length = k;
    }

    this.geometry.instanceCount = this.used;
    this.mesh.visible = this.slotOf.size > 0;
    if (this.used === 0) return;
    if (centerDirty) this.upload(this.center, 3);
    if (this.barDirty) this.upload(this.bar, BAR_STRIDE);
    if (this.colorDirty) this.upload(this.color, 3);
    this.barDirty = false;
    this.colorDirty = false;
  }

  /** Write share, colour and badge offset when they changed. */
  private writeBar(slot: number, sq: Squad, share: number, sel: boolean): void {
    const selN = sel ? 1 : 0;
    const b = this.bar.array as Float32Array;
    const o = slot * BAR_STRIDE;
    if (b[o + 1] === 1 && this.lastShare[slot] === share && this.lastSel[slot] === selN) return;
    this.lastShare[slot] = share;
    this.lastSel[slot] = selN;
    b[o] = share;
    b[o + 1] = 1;
    b[o + 2] = badgeOffset(sq, sel);
    b[o + 3] = barLift(sq);
    this.barDirty = true;
    this.rgb.setHex(healthColor(share));
    const c = this.color.array as Float32Array;
    if (c[slot * 3] !== this.rgb.r || c[slot * 3 + 1] !== this.rgb.g || c[slot * 3 + 2] !== this.rgb.b) {
      c[slot * 3] = this.rgb.r;
      c[slot * 3 + 1] = this.rgb.g;
      c[slot * 3 + 2] = this.rgb.b;
      this.colorDirty = true;
    }
  }

  private slotFor(id: number): number {
    let s = this.slotOf.get(id);
    if (s !== undefined) return s;
    s = this.free.length > 0 ? this.free.pop()! : this.used;
    if (s >= this.capacity) this.grow(this.capacity * 2);
    if (s >= this.used) this.used = s + 1;
    this.slotOf.set(id, s);
    this.slotSquad[s] = id;
    // A new tenant: force its first write.
    (this.bar.array as Float32Array)[s * BAR_STRIDE + 1] = 0;
    return s;
  }

  private release(slot: number): void {
    const id = this.slotSquad[slot]!;
    this.slotOf.delete(id);
    this.slotSquad[slot] = -1;
    (this.bar.array as Float32Array)[slot * BAR_STRIDE + 1] = 0;
    this.barDirty = true;
    this.free.push(slot);
  }

  /** Make room for `cap` slots, keeping what is written (rare: the squad count doubled). */
  private grow(cap: number): void {
    const old = this.capacity;
    const center = new Float32Array(cap * 3);
    const bar = new Float32Array(cap * BAR_STRIDE);
    const color = new Float32Array(cap * 3);
    const lastShare = new Float32Array(cap).fill(-1);
    const lastSel = new Uint8Array(cap);
    const seen = new Int32Array(cap);
    if (old > 0) {
      center.set(this.center.array as Float32Array);
      bar.set(this.bar.array as Float32Array);
      color.set(this.color.array as Float32Array);
      lastShare.set(this.lastShare);
      lastSel.set(this.lastSel);
      seen.set(this.seen);
    }
    for (let s = old; s < cap; s++) this.slotSquad[s] = -1;
    this.lastShare = lastShare;
    this.lastSel = lastSel;
    this.seen = seen;
    this.capacity = cap;
    // New buffers: free the old GPU ones; the geometry uploads the new ones on its next draw.
    if (old > 0) this.geometry.dispose();
    this.center = this.attribute('aCenter', center, 3);
    this.bar = this.attribute('aBar', bar, BAR_STRIDE);
    this.color = this.attribute('aColor', color, 3);
  }

  private attribute(name: string, array: Float32Array, size: number): THREE.InstancedBufferAttribute {
    const a = new THREE.InstancedBufferAttribute(array, size);
    a.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute(name, a);
    return a;
  }

  /** Upload the used range of an attribute. */
  private upload(a: THREE.InstancedBufferAttribute, size: number): void {
    a.clearUpdateRanges();
    a.addUpdateRange(0, this.used * size);
    a.needsUpdate = true;
  }
}
