// RTS camera: pan, rotate, zoom, strategic zoom (docs/TECH.md sections 12, 13).
// Orbits a ground target. Yaw uses the facing convention: the camera looks along forward(yaw).
// Edge panning and the pan speed follow the player settings (TECH 28.1: edgePan, cameraSpeed).

import * as THREE from 'three';
import { clamp, lerp, smoothstep, wrapAngle, type Vec2 } from '../../core/math';
import { settings } from '../../settings/settings';
import { heightAt } from '../../sim/map/heightfield';
import type { MapData } from '../../sim/map/types';
import { screenToGround } from '../pick';

const DEG = Math.PI / 180;

/** Zoom distance (camera to target) limits in meters. */
const MIN_DIST = 15;
const MAX_DIST = 420;
const START_DIST = 80;
/** Pitch below the horizon when close and when far. */
const PITCH_NEAR = 50 * DEG;
const PITCH_FAR = 75 * DEG;
/** Middle-drag pitch offset range, and absolute pitch limits. */
const PITCH_OFFSET_MIN = -15 * DEG;
const PITCH_OFFSET_MAX = 10 * DEG;
const PITCH_MIN = 32 * DEG;
const PITCH_MAX = 85 * DEG;

/** Exponential damping rates (1/s). Higher is snappier. */
const ZOOM_DAMP = 11;
const PAN_DAMP = 12;
const YAW_DAMP = 12;
const FOCUS_DAMP = 6;
const HEIGHT_DAMP = 5;

/** Wheel: log-distance change per pixel of wheel delta (about 1.22x per notch of 100 px). */
const WHEEL_LOG_PER_PX = 0.002;
/** Keyboard rotate speed (rad/s). */
const KEY_YAW_SPEED = 1.8;
/** Middle drag sensitivity (rad per pixel). */
const DRAG_YAW_PER_PX = 0.006;
const DRAG_PITCH_PER_PX = 0.003;
/** Screen edge pan band in pixels. */
const EDGE_PX = 8;
/** The camera stays at least this far above the ground under it. */
const CLEARANCE = 2;
/** Strategic zoom band on camera height (TECH section 12). */
const STRATEGIC_FROM = 170;
const STRATEGIC_TO = 260;

/** At 1080p even a full barrage moves the focus at most 2.5 pixels up close, under one at 80 m. */
const SHAKE_NEAR_M = 0.028;
const SHAKE_DIST_EXP = 0.35;
/** Seconds to reach full strength, keeping fresh hits from kicking the view in a single frame. */
const SHAKE_RISE = 0.05;
/** Seconds for a full-strength shake to die away. */
const SHAKE_TIME = 0.25;
/** Highest shake level kept. */
const SHAKE_MAX = 1;
/** Independent lateral and vertical frequencies (rad/s), low enough for slower battle frames. */
const SHAKE_W1 = 13;
const SHAKE_W2 = 20;

/** Shake fades out over this first part of the strategic zoom band (strategicT 0 to this). */
const SHAKE_STRATEGIC_FADE = 0.35;

/**
 * Shake offset in meters for a shake level (0 to SHAKE_MAX), zoom distance and strategic zoom.
 * The level eases out (squared). Shake fades out as strategic zoom starts and never shows on the war map.
 */
export function shakeOffset(level: number, distance: number, strategicT: number): number {
  if (level <= 0 || strategicT >= SHAKE_STRATEGIC_FADE) return 0;
  const l = Math.min(level, SHAKE_MAX);
  const fade = 1 - smoothstep(0, SHAKE_STRATEGIC_FADE, strategicT);
  return SHAKE_NEAR_M * l * l * Math.pow(Math.max(distance, MIN_DIST) / MIN_DIST, SHAKE_DIST_EXP) * fade;
}

/** Shake level after `dt` seconds of decay. */
export function decayShake(level: number, dt: number): number {
  return Math.max(0, level - dt / SHAKE_TIME);
}

const PAN_KEYS = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyQ',
  'KeyE',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

/** True when a text field owns the keyboard. */
export function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

const damp = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

export class RTSCamera {
  readonly camera: THREE.PerspectiveCamera;
  /** Ground point the camera orbits and looks at. */
  readonly target = new THREE.Vector3();

  /** Facing angle the camera looks along (forward = (sin yaw, cos yaw)). PI looks north (-z). */
  yaw = Math.PI;

  private readonly dom: HTMLElement;
  private readonly map: MapData;

  private dist = START_DIST;
  private distGoal = START_DIST;
  private pitchOffset = 0;
  private yawRate = 0;
  private panVx = 0;
  private panVz = 0;

  private focusActive = false;
  private focusX = 0;
  private focusZ = 0;

  /** Zoom-to-cursor: keep `anchor` under `anchorNdc` while the zoom glides. */
  private anchorActive = false;
  private readonly anchor = new THREE.Vector3();
  private anchorNdcX = 0;
  private anchorNdcY = 0;

  private readonly keys = new Set<string>();
  private pointerX = -1;
  private pointerY = -1;
  private pointerInside = false;
  private rotating = false;
  /** Q and E turn a building ghost while placing, not the camera (TECH 22.5). */
  private keyRotateLocked = false;
  private lastDragX = 0;
  private lastDragY = 0;
  private pendingYaw = 0;
  private pendingPitch = 0;

  private readonly quad: Vec2[] = [
    { x: 0, z: 0 },
    { x: 0, z: 0 },
    { x: 0, z: 0 },
    { x: 0, z: 0 },
  ];
  private readonly tmpO = new THREE.Vector3();
  private readonly tmpD = new THREE.Vector3();

  /** Shake level (0 none), its clock and a phase that changes per shake so no two look alike. */
  private shake = 0;
  private shakeEnvelope = 0;
  private shakeClock = 0;
  private shakePhase = 0;
  /** Camera height as placed, before the shake offset (so strategicT and height never jitter). */
  private placedY = 0;

  constructor(dom: HTMLElement, map: MapData) {
    this.dom = dom;
    this.map = map;
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.5, 4000);
    this.target.set(map.width / 2, 0, map.depth / 2);
    this.snapHeight();
    this.place();
    this.bind();
  }

  /** Camera height above the target, in meters (the screen shake offset is not counted). */
  get height(): number {
    return this.placedY - this.target.y;
  }

  /** 0 when close, 1 at full strategic zoom (TECH section 12). */
  get strategicT(): number {
    return smoothstep(STRATEGIC_FROM, STRATEGIC_TO, this.height);
  }

  /**
   * Shake the view (strength 0 to 1, more is clamped): a short screen shake that dies away in about
   * 0.25 s. The level takes the larger of the current and the new one, so calling this every frame with
   * a held value is safe. Nothing shakes in strategic zoom.
   */
  addShake(strength: number): void {
    if (!(strength > 0)) return;
    if (this.shake <= 0) this.shakePhase = (this.shakePhase + 2.39996) % (Math.PI * 2);
    this.shake = Math.min(SHAKE_MAX, Math.max(this.shake, strength));
  }

  /** Current zoom distance from the camera to the target, in meters. */
  get distance(): number {
    return this.dist;
  }

  /** Wide initial view for frontier projects. The wheel immediately takes over again. */
  surveyView(): void {
    this.focus(this.map.width / 2, this.map.depth / 2);
    this.distGoal = MAX_DIST;
  }

  /** True while the middle mouse button rotates the camera. */
  get isRotating(): boolean {
    return this.rotating;
  }

  /** While locked, Q and E do not rotate the camera (building placement uses them). Middle drag still does. */
  lockKeyRotate(locked: boolean): void {
    this.keyRotateLocked = locked;
    if (locked) {
      this.keys.delete('KeyQ');
      this.keys.delete('KeyE');
    }
  }

  /** True while Q and E are kept for building placement. */
  get keyRotateIsLocked(): boolean {
    return this.keyRotateLocked;
  }

  /** Move the camera to look at (x, z). Glides unless `instant`. */
  focus(x: number, z: number, instant = false): void {
    this.anchorActive = false;
    const cx = clamp(x, 0, this.map.width);
    const cz = clamp(z, 0, this.map.depth);
    if (instant) {
      this.focusActive = false;
      this.target.x = cx;
      this.target.z = cz;
      this.panVx = 0;
      this.panVz = 0;
      this.snapHeight();
      this.place();
      return;
    }
    this.focusActive = true;
    this.focusX = cx;
    this.focusZ = cz;
  }

  /**
   * The 4 ground corners of the current view (for the minimap), in screen order TL, TR, BR, BL.
   * Corners hit the plane at the target height and are clamped to the map.
   * The returned array and its points are reused on every call: copy them to keep them.
   */
  viewQuad(): Vec2[] {
    const cam = this.camera;
    const o = this.tmpO;
    const d = this.tmpD;
    const planeY = this.target.y;
    const far = this.map.width + this.map.depth;
    for (let i = 0; i < 4; i++) {
      const nx = i === 0 || i === 3 ? -1 : 1;
      const ny = i < 2 ? 1 : -1;
      o.set(nx, ny, -1).unproject(cam);
      d.set(nx, ny, 1).unproject(cam).sub(o).normalize();
      // Above the horizon (or nearly so) the corner is pushed out to `far` along the ground direction.
      let t = d.y < -1e-4 ? (planeY - o.y) / d.y : Infinity;
      const flat = Math.hypot(d.x, d.z);
      if (flat > 1e-9 && flat * t > far) t = far / flat;
      if (!Number.isFinite(t)) t = 0;
      const p = this.quad[i]!;
      p.x = clamp(o.x + d.x * t, 0, this.map.width);
      p.z = clamp(o.z + d.z * t, 0, this.map.depth);
    }
    return this.quad;
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  /** Edge panning and camera easing continue after the last input event. */
  get moving(): boolean {
    return this.focusActive || this.rotating || this.panVx !== 0 || this.panVz !== 0 ||
      this.yawRate !== 0 || Math.abs(this.distGoal - this.dist) > .01;
  }

  update(dt: number): void {
    // Rotation: keys (smoothed) plus middle drag (direct). Raising yaw turns the view to the left.
    let yawIn = 0;
    if (this.keys.has('KeyQ')) yawIn += 1;
    if (this.keys.has('KeyE')) yawIn -= 1;
    this.yawRate += (yawIn * KEY_YAW_SPEED - this.yawRate) * damp(YAW_DAMP, dt);
    if (Math.abs(this.yawRate) < 1e-3) this.yawRate = 0;
    const dYaw = this.yawRate * dt + this.pendingYaw;
    const dPitch = this.pendingPitch;
    // Active rotation input stops zoom-to-cursor (the anchor would drag the view around).
    if (yawIn !== 0 || this.pendingYaw !== 0 || dPitch !== 0) this.anchorActive = false;
    this.pendingYaw = 0;
    this.pendingPitch = 0;
    if (dYaw !== 0 || dPitch !== 0) {
      this.yaw = wrapAngle(this.yaw + dYaw);
      this.pitchOffset = clamp(this.pitchOffset + dPitch, PITCH_OFFSET_MIN, PITCH_OFFSET_MAX);
    }

    // Pan: keys and screen edges, in camera-relative directions. Speed scales with height.
    let fwdIn = 0;
    let rightIn = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) fwdIn += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) fwdIn -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) rightIn += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) rightIn -= 1;
    if (this.pointerInside && !this.rotating && settings.edgePan) {
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (this.pointerX < EDGE_PX) rightIn -= 1;
      else if (this.pointerX >= w - EDGE_PX) rightIn += 1;
      if (this.pointerY < EDGE_PX) fwdIn += 1;
      else if (this.pointerY >= h - EDGE_PX) fwdIn -= 1;
    }
    fwdIn = clamp(fwdIn, -1, 1);
    rightIn = clamp(rightIn, -1, 1);
    const inLen = Math.hypot(fwdIn, rightIn);
    if (inLen > 1) {
      fwdIn /= inLen;
      rightIn /= inLen;
    }
    const fast = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const userSpeed = Number.isFinite(settings.cameraSpeed) && settings.cameraSpeed > 0 ? settings.cameraSpeed : 1;
    const speed = (4 + Math.max(0, this.height) * 1.05) * (fast ? 2 : 1) * userSpeed;
    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);
    // Ground forward = (sin yaw, cos yaw). Screen right = forward x up = (-cos yaw, sin yaw).
    // (This is minus core/math right(): that vector is a unit's local +x, which is its left side in three.js.)
    const wantVx = (sy * fwdIn - cy * rightIn) * speed;
    const wantVz = (cy * fwdIn + sy * rightIn) * speed;
    const k = damp(PAN_DAMP, dt);
    this.panVx += (wantVx - this.panVx) * k;
    this.panVz += (wantVz - this.panVz) * k;
    if (inLen === 0 && Math.abs(this.panVx) + Math.abs(this.panVz) < 0.01) {
      this.panVx = 0;
      this.panVz = 0;
    }
    if (inLen > 0) this.focusActive = false;
    if (this.panVx !== 0 || this.panVz !== 0) {
      const mx = this.panVx * dt;
      const mz = this.panVz * dt;
      this.target.x += mx;
      this.target.z += mz;
      // The zoom anchor rides along with the pan so the two do not fight.
      this.anchor.x += mx;
      this.anchor.z += mz;
    }

    // Focus glide.
    if (this.focusActive) {
      const kf = damp(FOCUS_DAMP, dt);
      this.target.x += (this.focusX - this.target.x) * kf;
      this.target.z += (this.focusZ - this.target.z) * kf;
      if (Math.abs(this.focusX - this.target.x) + Math.abs(this.focusZ - this.target.z) < 0.05) {
        this.target.x = this.focusX;
        this.target.z = this.focusZ;
        this.focusActive = false;
      }
    }

    // Zoom: exponential damping in log space.
    if (this.dist !== this.distGoal) {
      const ld = Math.log(this.dist);
      const lg = Math.log(this.distGoal);
      const next = ld + (lg - ld) * damp(ZOOM_DAMP, dt);
      this.dist = Math.abs(lg - next) < 1e-4 ? this.distGoal : Math.exp(next);
    } else {
      this.anchorActive = false;
    }

    this.clampTarget();

    // Target height follows the ground smoothly.
    this.target.y += (this.groundBelowTarget() - this.target.y) * damp(HEIGHT_DAMP, dt);

    this.place();

    // Keep the zoom anchor under the cursor: shift the target by the drift on the anchor plane.
    if (this.anchorActive) {
      const o = this.tmpO;
      const d = this.tmpD;
      o.set(this.anchorNdcX, this.anchorNdcY, -1).unproject(this.camera);
      d.set(this.anchorNdcX, this.anchorNdcY, 1).unproject(this.camera).sub(o);
      if (d.y < -1e-6) {
        const t = (this.anchor.y - o.y) / d.y;
        this.target.x += this.anchor.x - (o.x + d.x * t);
        this.target.z += this.anchor.z - (o.z + d.z * t);
        this.clampTarget();
        this.place();
      }
    }

    this.applyShake(dt);
  }

  /** Offset the placed camera across the view (screen right and up) by the decaying shake. */
  private applyShake(dt: number): void {
    if (this.shake <= 0) return;
    this.shakeClock += dt;
    this.shake = decayShake(this.shake, dt);
    this.shakeEnvelope = Math.min(this.shake, this.shakeEnvelope + dt / SHAKE_RISE);
    const amp = shakeOffset(this.shakeEnvelope, this.dist, this.strategicT);
    if (amp <= 0) return;
    const t = this.shakeClock;
    const p = this.shakePhase;
    // The two axis weights keep the combined displacement within amp.
    const ox = Math.sin(t * SHAKE_W1 + p) * 0.6 * amp;
    const oy = Math.sin(t * SHAKE_W2 + p * 1.7) * 0.8 * amp;
    // Columns 0 and 1 of the camera matrix are its right and up axes in world space.
    const e = this.camera.matrixWorld.elements;
    const pos = this.camera.position;
    pos.x += e[0]! * ox + e[4]! * oy;
    pos.y += e[1]! * ox + e[5]! * oy;
    pos.z += e[2]! * ox + e[6]! * oy;
    const floor = this.groundY(pos.x, pos.z) + CLEARANCE;
    if (pos.y < floor) pos.y = floor;
    this.camera.updateMatrixWorld();
  }

  /** Pitch for the current zoom: eases from near to far over log distance, plus the drag offset. */
  private pitch(): number {
    const u = clamp(Math.log(this.dist / MIN_DIST) / Math.log(MAX_DIST / MIN_DIST), 0, 1);
    return clamp(lerp(PITCH_NEAR, PITCH_FAR, u * u * (3 - 2 * u)) + this.pitchOffset, PITCH_MIN, PITCH_MAX);
  }

  /** Put the camera on its orbit around the target and refresh its matrices. */
  private place(): void {
    const p = this.pitch();
    const hd = this.dist * Math.cos(p);
    const pos = this.camera.position;
    pos.set(
      this.target.x - Math.sin(this.yaw) * hd,
      this.target.y + this.dist * Math.sin(p),
      this.target.z - Math.cos(this.yaw) * hd,
    );
    const floor = this.groundY(pos.x, pos.z) + CLEARANCE;
    if (pos.y < floor) pos.y = floor;
    // Keep the close view under tall roofs. Higher up, move the near plane out
    // so thin trim, paths and roof courses still have distinct depths across town.
    const near = clamp((pos.y - floor - 25) / 8, 0.5, 32);
    if (near !== this.camera.near) {
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }
    this.placedY = pos.y;
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();
  }

  private clampTarget(): void {
    this.target.x = clamp(this.target.x, 0, this.map.width);
    this.target.z = clamp(this.target.z, 0, this.map.depth);
  }

  /** Ground (or water surface) height, clamped inside the map by heightAt. */
  private groundY(x: number, z: number): number {
    return Math.max(heightAt(this.map, x, z), this.map.waterLevel);
  }

  /** Ground height under the target, averaged over a zoom-sized footprint so bumps do not jolt the view. */
  private groundBelowTarget(): number {
    const x = this.target.x;
    const z = this.target.z;
    const r = clamp(this.dist * 0.06, 1, 24);
    return (
      this.groundY(x, z) * 0.4 +
      (this.groundY(x + r, z) + this.groundY(x - r, z) + this.groundY(x, z + r) + this.groundY(x, z - r)) * 0.15
    );
  }

  private snapHeight(): void {
    this.target.y = this.groundBelowTarget();
  }

  private bind(): void {
    const dom = this.dom;

    dom.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        let dy = e.deltaY;
        if (e.deltaMode === 1) dy *= 33;
        else if (e.deltaMode === 2) dy *= window.innerHeight;
        dy = clamp(dy, -400, 400);
        const goal = clamp(this.distGoal * Math.exp(dy * WHEEL_LOG_PER_PX), MIN_DIST, MAX_DIST);
        if (goal === this.distGoal) return;
        this.distGoal = goal;
        const rect = dom.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
        const ny = 1 - ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2;
        if (screenToGround(this.camera, nx, ny, this.map, this.anchor)) {
          this.anchorActive = true;
          this.anchorNdcX = nx;
          this.anchorNdcY = ny;
          this.focusActive = false;
        } else {
          this.anchorActive = false;
        }
      },
      { passive: false },
    );

    // Middle button: stop the browser's autoscroll.
    dom.addEventListener('mousedown', (e) => {
      if (e.button === 1) e.preventDefault();
    });
    dom.addEventListener('auxclick', (e) => {
      if (e.button === 1) e.preventDefault();
    });

    // Middle drag rotates. Buttons are read from the bitmask so chorded presses work too.
    const onPointer = (e: PointerEvent): void => {
      const mid = (e.buttons & 4) !== 0;
      // Only a middle press that began on the canvas (or a chord on a pointer it holds) starts a rotate.
      if (mid && !this.rotating && (e.type === 'pointerdown' || dom.hasPointerCapture(e.pointerId))) {
        this.rotating = true;
        this.lastDragX = e.clientX;
        this.lastDragY = e.clientY;
        if (!dom.hasPointerCapture(e.pointerId)) {
          try {
            dom.setPointerCapture(e.pointerId);
          } catch {
            // Capture can fail if the pointer is already gone; the drag still works inside the canvas.
          }
        }
        return;
      }
      if (!mid && this.rotating) {
        this.rotating = false;
        return;
      }
      if (this.rotating) {
        // Mouse-look feel: drag right turns the view right, drag down tilts it down.
        this.pendingYaw -= (e.clientX - this.lastDragX) * DRAG_YAW_PER_PX;
        this.pendingPitch += (e.clientY - this.lastDragY) * DRAG_PITCH_PER_PX;
        this.lastDragX = e.clientX;
        this.lastDragY = e.clientY;
      }
    };
    dom.addEventListener('pointerdown', onPointer);
    dom.addEventListener('pointermove', onPointer);
    dom.addEventListener('pointerup', onPointer);
    const stopRotate = (): void => {
      this.rotating = false;
    };
    dom.addEventListener('pointercancel', stopRotate);
    dom.addEventListener('lostpointercapture', stopRotate);

    // Pointer position for edge panning, wherever it is over the page.
    window.addEventListener('pointermove', (e) => {
      this.pointerX = e.clientX;
      this.pointerY = e.clientY;
      // A drag that belongs to another element (a minimap drag) never edge pans.
      this.pointerInside =
        (e.buttons === 0 || e.target === this.dom) &&
        e.clientX >= 0 &&
        e.clientY >= 0 &&
        e.clientX < window.innerWidth &&
        e.clientY < window.innerHeight;
    });
    document.addEventListener('mouseout', (e) => {
      if (!e.relatedTarget) this.pointerInside = false;
    });
    document.documentElement.addEventListener('pointerleave', () => {
      this.pointerInside = false;
    });

    window.addEventListener('keydown', (e) => {
      if (isTypingTarget(e.target)) return;
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        this.keys.add(e.code);
        return;
      }
      // Ctrl and Cmd combos (Ctrl+A select all, browser shortcuts) never pan.
      if (e.ctrlKey || e.metaKey) return;
      if (!PAN_KEYS.has(e.code)) return;
      if (this.keyRotateLocked && (e.code === 'KeyQ' || e.code === 'KeyE')) {
        e.preventDefault();
        return;
      }
      this.keys.add(e.code);
      // Pan and rotate keys never reach the browser: with Alt held they are menu shortcuts.
      e.preventDefault();
    });
    window.addEventListener('keyup', (e) => {
      // macOS sends no keyup for keys released while Cmd is down: drop them all with Cmd so none stick.
      if (e.key === 'Meta') this.keys.clear();
      else this.keys.delete(e.code);
    });
    const reset = (): void => {
      this.keys.clear();
      this.pointerInside = false;
      this.rotating = false;
    };
    window.addEventListener('blur', reset);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) reset();
    });
  }
}
