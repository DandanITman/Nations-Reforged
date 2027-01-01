// Fire drawn from an animated flipbook (play-test round 12): one instanced draw of quads, each one of
// four kinds. A flame tongue stands on its base and turns to the camera about world up; it plays a
// flipbook of noise flames drawn at load time (flameSprite.ts: soft, ragged, coverage 0 on every edge),
// each tongue at its own place in the loop, cross-faded between frames, leaning and flipped by its seed.
// Its heat maps to colour: a small white-yellow core at the base, mostly orange and deep orange, dark red
// at the tips. Tongues blend premultiplied: they add light and partly cover what is behind, so they stay
// orange on grass and roofs instead of washing out white. A ground glow lies flat under a fire, a haze is
// a big soft warm glow around it, and an ember bed glows deep red on the burning roof; those three add
// light only. Buffers are written in place each frame, no allocations.

import * as THREE from 'three';
import { upload } from './BillboardLayer';
import { FLAME_FRAMES, FLAME_H, FLAME_W, makeFlameFrames } from './flameSprite';

/** Instance kinds. */
export const KIND_TONGUE = 0;
export const KIND_GROUND = 1;
export const KIND_HAZE = 2;
export const KIND_BED = 3;

/** Flipbook frames a second. */
const FPS = 14;
/** How much a tongue covers what is behind it (the rest of its light adds). */
const COVER = 0.73;

const VERTEX = /* glsl */ `
attribute vec4 iPos;
attribute vec4 iShape;
uniform float uTime;
varying vec2 vUv;
varying float vSeed;
varying float vHeat;
varying float vKind;
varying float vLean;
#include <fog_pars_vertex>
void main() {
  vec2 q = position.xy;
  vUv = q + 0.5;
  float w = iPos.w;
  float seed = iShape.y;
  float kind = iShape.w;
  vSeed = seed;
  vKind = kind;
  // A tongue leans its own way and sways; the light of the other kinds flickers on two quick waves.
  vLean = (fract(seed * 5.31) - 0.5) * 0.4 + 0.1 * sin(uTime * 1.7 + seed * 23.0);
  float flick = 0.82 + 0.11 * sin(uTime * (6.3 + 2.7 * seed) + seed * 37.0) + 0.07 * sin(uTime * 13.1 + seed * 11.0);
  vHeat = iShape.z * (kind < 0.5 ? 1.0 : flick);
  vec4 mvPosition;
  if (kind > 0.5 && kind < 1.5) {
    // Flat on the ground.
    mvPosition = modelViewMatrix * vec4(iPos.x + q.x * w, iPos.y, iPos.z + q.y * w, 1.0);
  } else {
    mvPosition = modelViewMatrix * vec4(iPos.xyz, 1.0);
    // World up on screen: tongues stand up the way the camera sees up.
    vec3 up = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
    float ul = length(up.xy);
    vec2 u2 = ul > 1e-3 ? up.xy / ul : vec2(0.0, 1.0);
    vec2 r2 = vec2(u2.y, -u2.x);
    if (kind < 0.5) {
      // The hot part of the flipbook starts about a fifth of the way up.
      // Keep it at the source, with depth following world up so the near
      // roof can actually obscure the base of a flame on its far slope.
      float h = iShape.x * (0.85 + 0.1 * sin(uTime * (5.1 + 3.0 * fract(seed * 7.13)) + seed * 40.0) + 0.05 * sin(uTime * 11.7 + seed * 17.0));
      float rise = q.y + 0.31;
      mvPosition.xy += r2 * (q.x * w) + u2 * (rise * max(h * ul, w * 0.74));
      mvPosition.z += 0.055 * w + max(0.0, rise) * h * up.z;
    } else {
      mvPosition.xy += (r2 * q.x + u2 * q.y) * w;
      mvPosition.z += w * (kind > 2.5 ? 0.055 : 0.18);
    }
  }
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const FRAGMENT = /* glsl */ `
uniform float uTime;
uniform sampler2D uMap;
varying vec2 vUv;
varying float vSeed;
varying float vHeat;
varying float vKind;
varying float vLean;
#include <fog_pars_fragment>
/** Heat to colour (linear): dark red, deep orange, orange, a white-yellow only at the very hottest. */
vec3 fRamp(float t) {
  vec3 c = mix(vec3(0.42, 0.008, 0.0), vec3(1.0, 0.095, 0.002), smoothstep(0.0, 0.32, t));
  c = mix(c, vec3(1.2, 0.34, 0.015), smoothstep(0.32, 0.57, t));
  c = mix(c, vec3(1.3, 0.87, 0.21), smoothstep(0.57, 0.78, t));
  return mix(c, vec3(1.5, 1.2, 0.65), smoothstep(0.9, 1.0, t));
}
vec2 fFrame(float f, vec2 uv) {
  return vec2((f + uv.x) / ${FLAME_FRAMES.toFixed(1)}, uv.y);
}
void main() {
  vec3 col;
  float a;
  float cover = 0.0;
  if (vKind < 0.5) {
    vec2 uv = vUv;
    if (fract(vSeed * 13.7) > 0.5) uv.x = 1.0 - uv.x;
    uv.x = clamp(uv.x - vLean * uv.y, ${(0.5 / FLAME_W).toFixed(4)}, ${(1 - 0.5 / FLAME_W).toFixed(4)});
    float fr = uTime * ${FPS.toFixed(1)} * (0.85 + 0.3 * fract(vSeed * 3.71)) + vSeed * ${FLAME_FRAMES.toFixed(1)};
    float f0 = mod(floor(fr), ${FLAME_FRAMES.toFixed(1)});
    float f1 = mod(f0 + 1.0, ${FLAME_FRAMES.toFixed(1)});
    vec4 t = mix(texture2D(uMap, fFrame(f0, uv)), texture2D(uMap, fFrame(f1, uv)), fract(fr));
    col = fRamp(t.r);
    a = smoothstep(0.03, 0.84, t.a) * vHeat;
    cover = ${COVER.toFixed(2)};
  } else {
    float d = length(vUv - 0.5) * 2.0;
    float k = max(0.0, 1.0 - d);
    if (vKind < 1.5) {
      // Ground glow: warm and broad, hotter in the middle.
      col = mix(vec3(0.9, 0.22, 0.03), vec3(1.2, 0.55, 0.14), k * k);
      a = k * k * vHeat;
    } else if (vKind < 2.5) {
      col = vec3(1.0, 0.36, 0.07);
      a = pow(k, 2.2) * vHeat;
    } else {
      // Ember bed: deep red, hottest in the middle.
      col = mix(vec3(0.7, 0.06, 0.0), vec3(1.2, 0.3, 0.03), k);
      a = pow(k, 1.4) * vHeat;
    }
  }
  if (a < 0.003) discard;
  #if defined(USE_FOG) && !defined(FOG_EXP2)
    a *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
  #endif
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // Premultiplied: light in, and a tongue covers part of what is behind it (glows cover nothing).
  gl_FragColor = vec4(gl_FragColor.rgb * a, a * cover);
}
`;

/** The flame flipbook as a texture: heat in red, coverage in alpha, frames in one row (no image files). */
export function makeFlameTexture(): THREE.DataTexture {
  const tex = new THREE.DataTexture(makeFlameFrames(), FLAME_FRAMES * FLAME_W, FLAME_H, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export class FlameLayer {
  readonly mesh: THREE.Mesh;
  readonly capacity: number;
  /** Instances written since `begin`. */
  count = 0;
  /** The flame flipbook (exposed for tests). */
  readonly texture: THREE.DataTexture;
  readonly material: THREE.ShaderMaterial;

  private readonly geometry: THREE.InstancedBufferGeometry;
  private readonly posAttr: THREE.InstancedBufferAttribute;
  private readonly shapeAttr: THREE.InstancedBufferAttribute;
  private readonly pos: Float32Array;
  private readonly shape: Float32Array;
  private readonly time: THREE.IUniform<number>;

  constructor(scene: THREE.Scene, capacity: number, renderOrder: number) {
    this.capacity = capacity;
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.pos = new Float32Array(capacity * 4);
    this.shape = new Float32Array(capacity * 4);
    this.posAttr = new THREE.InstancedBufferAttribute(this.pos, 4).setUsage(THREE.DynamicDrawUsage);
    this.shapeAttr = new THREE.InstancedBufferAttribute(this.shape, 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', this.posAttr);
    geo.setAttribute('iShape', this.shapeAttr);
    geo.instanceCount = 0;
    this.geometry = geo;

    this.texture = makeFlameTexture();
    const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 } }]);
    // Added after the merge: merge would clone the texture.
    uniforms.uMap = { value: this.texture };
    this.time = uniforms.uTime as THREE.IUniform<number>;
    this.material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      fog: true,
      // Premultiplied colour: light adds, alpha says how much of the background it covers.
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = renderOrder;
    mesh.visible = false;
    this.mesh = mesh;
    scene.add(mesh);
  }

  /** Start a frame at render time `time` (s): the flames' animation clock. */
  begin(time: number): void {
    this.count = 0;
    // Wrapped (a whole number of flipbook loops) so the clock keeps its float precision over a long game.
    this.time.value = time % ((FLAME_FRAMES / FPS) * 600);
  }

  /**
   * Add one quad of `kind` at (x, y, z): a tongue's base centre (width `w`, height `h`), or the centre of
   * a ground glow, haze or ember bed (`w` across). `seed` (0 to 1) varies its frame, lean and flicker;
   * `heat` is its strength (0 to 1).
   */
  push(kind: number, x: number, y: number, z: number, w: number, h: number, seed: number, heat: number): void {
    const i = this.count;
    if (i >= this.capacity || !(heat > 0.003)) return;
    this.count = i + 1;
    const p = i * 4;
    this.pos[p] = x;
    this.pos[p + 1] = y;
    this.pos[p + 2] = z;
    this.pos[p + 3] = w;
    this.shape[p] = h;
    this.shape[p + 1] = seed;
    this.shape[p + 2] = heat;
    this.shape[p + 3] = kind;
  }

  /** Upload what was pushed and draw just that many. */
  end(): void {
    const n = this.count;
    this.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
    if (n === 0) return;
    upload(this.posAttr, n * 4);
    upload(this.shapeAttr, n * 4);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
  }
}

/** Where flames go: FlameLayer, or a counter in tests. */
export interface FlameSink {
  push(kind: number, x: number, y: number, z: number, w: number, h: number, seed: number, heat: number): void;
}
