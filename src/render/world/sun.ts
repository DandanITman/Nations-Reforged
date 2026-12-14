// Warm afternoon sun with a shadow box that follows the view. The box centre snaps to whole shadow
// texels in light space, so shadow edges stay still while the camera pans.

import * as THREE from 'three';

/** Soft PCF filter radius in shadow texels. */
const SHADOW_RADIUS = 1.6;
/** Extra depth room for tall objects and height differences inside the box (m). */
const DEPTH_MARGIN = 80;
/** Depth bias in meters (converted to the shadow camera's 0..1 depth range). */
const BIAS_METERS = 0.05;
/** Normal offset in shadow texels. */
const NORMAL_BIAS_TEXELS = 1.2;

export class SunLight {
  readonly light: THREE.DirectionalLight;
  /** Light-space basis: x and y span the shadow map, z points at the sun. */
  private readonly ax = new THREE.Vector3();
  private readonly ay = new THREE.Vector3();
  private readonly az = new THREE.Vector3();
  private mapSize: number;
  private readonly tanElevation: number;
  private half = 0;
  private texel = 1;
  private dist = 100;

  constructor(scene: THREE.Scene, toSun: THREE.Vector3, color: number, intensity: number, mapSize: number) {
    const light = new THREE.DirectionalLight(color, intensity);
    light.name = 'sun';
    light.castShadow = true;
    light.shadow.mapSize.set(mapSize, mapSize);
    light.shadow.radius = SHADOW_RADIUS;
    this.light = light;
    this.mapSize = mapSize;

    // Same basis three.js builds when the shadow camera looks from the light at its target (up = +y).
    this.az.copy(toSun).normalize();
    this.ax.crossVectors(new THREE.Vector3(0, 1, 0), this.az).normalize();
    this.ay.crossVectors(this.az, this.ax);
    this.tanElevation = this.az.y / Math.max(1e-3, Math.hypot(this.az.x, this.az.z));

    scene.add(light, light.target);
  }

  /** Change the shadow map size (graphics quality); the texel snapping follows it. */
  setMapSize(size: number): void {
    if (size === this.mapSize) return;
    this.mapSize = size;
    this.light.shadow.mapSize.set(size, size);
    this.light.shadow.map?.dispose();
    this.light.shadow.map = null;
    this.half = -1;
  }

  /** Centre the shadow box (half size in meters) on (x, y, z). */
  frame(x: number, y: number, z: number, half: number): void {
    if (half !== this.half) this.fit(half);
    const { ax, ay, az } = this;
    const t = this.texel;
    const a = Math.round((x * ax.x + y * ax.y + z * ax.z) / t) * t;
    const b = Math.round((x * ay.x + y * ay.y + z * ay.z) / t) * t;
    const c = x * az.x + y * az.y + z * az.z;
    const cx = ax.x * a + ay.x * b + az.x * c;
    const cy = ax.y * a + ay.y * b + az.y * c;
    const cz = ax.z * a + ay.z * b + az.z * c;
    this.light.target.position.set(cx, cy, cz);
    this.light.position.set(cx + az.x * this.dist, cy + az.y * this.dist, cz + az.z * this.dist);
  }

  /** Shadow strength 0..1. At 0 the shadow map stops updating. */
  setShadowStrength(s: number): void {
    const shadow = this.light.shadow;
    shadow.intensity = s;
    shadow.autoUpdate = s > 0.001;
  }

  private fit(half: number): void {
    this.half = half;
    this.texel = (2 * half) / this.mapSize;
    // Ground inside the box spans this much depth along the light, plus room for height.
    const range = half / this.tanElevation + DEPTH_MARGIN;
    this.dist = range + 20;
    const shadow = this.light.shadow;
    const cam = shadow.camera;
    cam.left = -half;
    cam.right = half;
    cam.top = half;
    cam.bottom = -half;
    cam.near = this.dist - range - 10;
    cam.far = this.dist + range + 10;
    cam.updateProjectionMatrix();
    shadow.bias = -BIAS_METERS / (cam.far - cam.near);
    shadow.normalBias = this.texel * NORMAL_BIAS_TEXELS;
  }
}
