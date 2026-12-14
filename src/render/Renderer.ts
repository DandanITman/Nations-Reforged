// Scene, lights, shadows, fog and sky (docs/TECH.md section 10).

import * as THREE from 'three';
import { clamp, smoothstep } from '../core/math';
import { SkyDome } from './world/sky';
import { SunLight } from './world/sun';

/** Sky and fog. The fog colour is the sky's horizon colour, so distant ground melts into the sky. */
const SKY_HORIZON = 0xecdcc2;
const SKY_MID = 0xb4cfe4;
const SKY_ZENITH = 0x5b8fcc;
const CLOUD = 0xfbf4ea;
const CLOUD_SHADE = 0xc9cdd6;

/** Warm late-afternoon sun from the south-west, 33 degrees up (feedback round 8: warmer, lower, longer shadows). */
const SUN_COLOR = 0xffd29c;
const SUN_INTENSITY = 3.05;
const SUN_ELEVATION = (33 * Math.PI) / 180;
const SUN_GROUND_DIR = new THREE.Vector2(-0.75, 0.66).normalize();

/** Sky fill: cool from above, warm earth bounce from below. Lower than the sun, so shapes keep contrast. */
const HEMI_SKY = 0xc4d8f2;
const HEMI_GROUND = 0x6e5a3e;
const HEMI_INTENSITY = 1.0;

const EXPOSURE = 1.02;

/** Fog distances grow with the camera's distance to its target (meters). */
const FOG_NEAR = 120;
const FOG_NEAR_PER_M = 0.9;
const FOG_FAR = 610;
const FOG_FAR_PER_M = 2.2;
/** At full strategic zoom both fog distances are this many times further (thin haze only). */
const FOG_STRATEGIC_THIN = 2.6;

/** Automatic shadow box half size: base plus a share of camera distance, clamped, in 8% steps (meters). */
const SHADOW_HALF_BASE = 30;
const SHADOW_HALF_PER_M = 1.3;
const SHADOW_HALF_MIN = 45;
const SHADOW_HALF_MAX = 380;
const SHADOW_HALF_STEP = Math.log(1.08);
/** The box centre moves ahead of the focus by this fraction of its half size (more of the view gets shadows). */
const SHADOW_AHEAD = 0.35;
/** Shadows fade out over this strategic range and stop updating at full zoom. */
const SHADOW_FADE_FROM = 0.6;

/**
 * Draw to the screen again if a frame stopped halfway. three binds the sun shadow map while it draws
 * shadows and binds the old target back after. When a frame stops in that pass (an exception, or a
 * script aborted from outside, as a dev tool does on a timeout), the shadow map stays bound. Then every
 * later frame draws into the shadow map while it samples the same map: the GPU drops each draw
 * ("Feedback loop formed between Framebuffer and active Texture") and the screen stops updating.
 * The game never renders into a target of its own, so the target must be the screen here.
 */
export function releaseTarget(renderer: Pick<THREE.WebGLRenderer, 'getRenderTarget' | 'setRenderTarget'>): boolean {
  if (renderer.getRenderTarget() === null) return false;
  renderer.setRenderTarget(null);
  return true;
}

/**
 * At army scale a soldier moves less than a few screen pixels between
 * shadow samples. Reuse the last light-space depth map in between. The main
 * pass and all animation still run every frame, including while panning.
 */
export class ShadowCadence {
  private readonly centre = new THREE.Vector3();
  private extent = -1;
  private elapsed = 0;

  refresh(dt: number, distance: number, half: number, target: THREE.Vector3, enabled: boolean, missing: boolean): boolean {
    if (!enabled) {
      this.extent = -1;
      return false;
    }
    const interval = distance < 45 ? 0 : distance < 110 ? 1 / 30 : 1 / 20;
    this.elapsed += Math.max(0, dt);
    // Force a fresh map after a zoom step, camera jump, quality change or context recovery.
    const moved = this.centre.distanceToSquared(target) > (half * 0.045) ** 2;
    if (!missing && !moved && this.extent === half && this.elapsed + 0.0001 < interval) return false;
    this.elapsed = 0;
    this.centre.copy(target);
    this.extent = half;
    return true;
  }
}

export class GameRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly sun: SunLight;
  readonly hemi: THREE.HemisphereLight;

  private readonly sky: SkyDome;
  private readonly fog: THREE.Fog;
  private readonly focus = new THREE.Vector3();
  private strategicT = 0;
  /** Fixed shadow half size in meters, or 0 for automatic. */
  private shadowHalf = 0;

  constructor(canvas: HTMLCanvasElement) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = EXPOSURE;
    renderer.shadowMap.enabled = true;
    // three r186 folded PCFSoftShadowMap into PCFShadowMap: soft PCF is PCF plus shadow.radius.
    renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(SKY_HORIZON);
    this.fog = new THREE.Fog(SKY_HORIZON, FOG_NEAR, FOG_FAR);
    scene.fog = this.fog;
    this.scene = scene;

    this.hemi = new THREE.HemisphereLight(HEMI_SKY, HEMI_GROUND, HEMI_INTENSITY);
    scene.add(this.hemi);

    const toSun = new THREE.Vector3(
      SUN_GROUND_DIR.x * Math.cos(SUN_ELEVATION),
      Math.sin(SUN_ELEVATION),
      SUN_GROUND_DIR.y * Math.cos(SUN_ELEVATION),
    );
    const shadowSize = renderer.capabilities.maxTextureSize >= 8192 ? 4096 : 2048;
    this.sun = new SunLight(scene, toSun, SUN_COLOR, SUN_INTENSITY, shadowSize);

    this.sky = new SkyDome(
      { horizon: SKY_HORIZON, mid: SKY_MID, zenith: SKY_ZENITH, sun: SUN_COLOR, cloud: CLOUD, cloudShade: CLOUD_SHADE },
      toSun,
    );
    scene.add(this.sky.mesh);
  }

  /** Point on the ground the camera looks at. The sun shadow box follows it. */
  setFocus(x: number, y: number, z: number): void {
    this.focus.set(x, y, z);
  }

  /** 0 = close view, 1 = full strategic zoom. */
  setStrategic(t: number): void {
    this.strategicT = clamp(t, 0, 1);
  }

  /** Fix the shadow box half size in meters (sharper when small). Pass 0 to size it from the camera again. */
  setShadowExtent(meters: number): void {
    this.shadowHalf = Math.max(0, meters);
  }

  /** Highest device pixel ratio the canvas renders at (graphics quality, TECH 28.1). */
  private pixelRatioCap = 2;

  setPixelRatioCap(cap: number): void {
    this.pixelRatioCap = Math.max(0.5, Math.min(3, cap));
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.pixelRatioCap));
  }

  resize(width: number, height: number): void {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.pixelRatioCap));
    this.renderer.setSize(width, height, false);
  }

  private readonly shadows = new ShadowCadence();

  render(camera: THREE.Camera, dt = Infinity): void {
    // Follow pixel ratio changes that do not resize the canvas (browser zoom, moving to another monitor).
    const pr = Math.min(window.devicePixelRatio || 1, this.pixelRatioCap);
    if (pr !== this.renderer.getPixelRatio()) this.renderer.setPixelRatio(pr);
    const recovered = releaseTarget(this.renderer);
    this.updateView(camera, recovered ? Infinity : dt);
    this.renderer.render(this.scene, camera);
  }

  /** Fit fog, shadow box and sky to the current camera. No allocations. */
  private updateView(camera: THREE.Camera, dt: number): void {
    const f = this.focus;
    const cp = camera.position;
    const dx = f.x - cp.x;
    const dy = f.y - cp.y;
    const dz = f.z - cp.z;
    const flat = Math.sqrt(dx * dx + dz * dz);
    const dist = Math.sqrt(flat * flat + dy * dy);
    const t = this.strategicT;

    const thin = 1 + (FOG_STRATEGIC_THIN - 1) * t;
    this.fog.near = (FOG_NEAR + dist * FOG_NEAR_PER_M) * thin;
    this.fog.far = (FOG_FAR + dist * FOG_FAR_PER_M) * thin;

    let half = this.shadowHalf;
    if (half <= 0) {
      const raw = clamp(SHADOW_HALF_BASE + dist * SHADOW_HALF_PER_M, SHADOW_HALF_MIN, SHADOW_HALF_MAX);
      half = SHADOW_HALF_MIN * Math.exp(Math.round(Math.log(raw / SHADOW_HALF_MIN) / SHADOW_HALF_STEP) * SHADOW_HALF_STEP);
    }
    const ahead = flat > 1e-3 ? (half * SHADOW_AHEAD) / flat : 0;
    this.sun.frame(f.x + dx * ahead, f.y, f.z + dz * ahead, half);
    this.sun.setShadowStrength(1 - smoothstep(SHADOW_FADE_FROM, 1, t));
    const shadow = this.sun.light.shadow;
    const target = this.sun.light.target.position;
    shadow.autoUpdate = this.shadows.refresh(dt, dist, half, target, shadow.autoUpdate, shadow.map === null);

    this.sky.follow(camera);
  }
}
