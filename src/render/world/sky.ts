// Gradient sky dome: warm haze at the horizon, pale blue above it, a deeper zenith, soft stylised clouds
// and a glow around the sun. Unlit, pinned to the far plane and drawn after the other opaque objects, so
// the depth test skips every covered pixel. Colours are display (sRGB) values, so the horizon matches the
// fog exactly. The clouds are cheap value noise projected on a flat cloud layer; they thin out toward the
// horizon, so the band the fog meets stays clean.

import * as THREE from 'three';
import { srgb } from './palette';

/** Dome radius (m). Depth is pinned to the far plane, so any size past the near plane works. */
const RADIUS = 50;

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position.z = gl_Position.w * 0.99999;
}
`;

const FRAG = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uMid;
uniform vec3 uHorizon;
uniform vec3 uSunColor;
uniform vec3 uSunDir;
uniform vec3 uCloud;
uniform vec3 uCloudShade;
varying vec3 vDir;

float skyHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float skyNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = skyHash(i);
  float b = skyHash(i + vec2(1.0, 0.0));
  float c = skyHash(i + vec2(0.0, 1.0));
  float d = skyHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

void main() {
  vec3 d = normalize(vDir);
  float up = max(d.y, 0.0);
  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.22, pow(up, 0.8)));
  col = mix(col, uZenith, smoothstep(0.15, 1.0, up));
  float s = max(dot(d, uSunDir), 0.0);

  // Clouds on a flat layer: soft puffy shapes, lit on top, a little darker below.
  vec2 cp = d.xz / (up + 0.18) * 1.6;
  float n = skyNoise(cp) * 0.55 + skyNoise(cp * 2.1 + 7.3) * 0.3 + skyNoise(cp * 4.3 - 3.1) * 0.15;
  float cover = smoothstep(0.5, 0.68, n) * smoothstep(0.03, 0.22, up);
  vec3 cloud = mix(uCloudShade, uCloud, smoothstep(0.5, 0.8, n));
  cloud += uSunColor * pow(s, 6.0) * 0.18;
  col = mix(col, cloud, cover * 0.85);

  col += uSunColor * (pow(s, 8.0) * 0.16 + pow(s, 600.0) * 0.5) * smoothstep(-0.02, 0.1, d.y);
  // Tiny noise hides 8-bit banding in the gradient.
  float g = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  gl_FragColor = vec4(col + (g - 0.5) / 255.0, 1.0);
}
`;

/** Sky colours as sRGB hex. */
export interface SkyColors {
  horizon: number;
  mid: number;
  zenith: number;
  sun: number;
  cloud: number;
  cloudShade: number;
}

export class SkyDome {
  readonly mesh: THREE.Mesh;

  constructor(c: SkyColors, toSun: THREE.Vector3) {
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uZenith: { value: srgb(c.zenith) },
        uMid: { value: srgb(c.mid) },
        uHorizon: { value: srgb(c.horizon) },
        uSunColor: { value: srgb(c.sun) },
        uSunDir: { value: toSun.clone().normalize() },
        uCloud: { value: srgb(c.cloud) },
        uCloudShade: { value: srgb(c.cloudShade) },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      toneMapped: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(RADIUS, 32, 16), material);
    this.mesh.name = 'sky';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1000;
  }

  /** Keep the dome centred on the camera. */
  follow(camera: THREE.Camera): void {
    this.mesh.position.copy(camera.position);
  }
}
