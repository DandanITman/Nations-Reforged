// Instanced camera-facing quads from the effect atlas: one draw call per layer.
// Smoke and dust use normal blending; flashes and glows add light. Buffers are written in place.

import * as THREE from 'three';
import { ATLAS_FRAMES } from './atlas';

const VERTEX = /* glsl */ `
attribute vec4 iPosSize;
attribute vec4 iColor;
attribute vec2 iRotFrame;
uniform float uFrames;
uniform float uLift;
varying vec2 vUv;
varying vec4 vColor;
varying float vShade;
#include <fog_pars_vertex>
void main() {
  vec4 mvPosition = modelViewMatrix * vec4(iPosSize.xyz, 1.0);
  float s = sin(iRotFrame.x);
  float c = cos(iRotFrame.x);
  vec2 q = position.xy;
  vec2 r = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
  mvPosition.xy += r * iPosSize.w;
  // Pull the quad toward the camera so big puffs do not slice into the ground behind them.
  mvPosition.z += iPosSize.w * uLift;
  gl_Position = projectionMatrix * mvPosition;
  vUv = vec2((q.x + 0.5 + iRotFrame.y) / uFrames, q.y + 0.5);
  // Lit from above on screen, whatever the sprite's spin.
  vShade = clamp(r.y + 0.5, 0.0, 1.0);
  vColor = iColor;
  #include <fog_vertex>
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
uniform float uShadeLow;
varying vec2 vUv;
varying vec4 vColor;
varying float vShade;
#include <fog_pars_fragment>
void main() {
  vec4 t = texture2D(uMap, vUv);
  float a = t.a * vColor.a;
  if (a < 0.003) discard;
#ifdef ADDITIVE
  // Hot core: brighter where the sprite is brightest (tone mapping turns it white).
  vec3 col = vColor.rgb * t.rgb * (1.0 + 1.5 * t.r * t.r);
  #if defined(USE_FOG) && !defined(FOG_EXP2)
    a *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
  #endif
  gl_FragColor = vec4(col, a);
#else
  vec3 col = vColor.rgb * mix(uShadeLow, 1.0, vShade) * (0.72 + 0.28 * t.r);
  gl_FragColor = vec4(col, a);
  #include <fog_fragment>
#endif
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class BillboardLayer {
  readonly mesh: THREE.Mesh;
  readonly capacity: number;
  /** Instances written since `begin`. */
  count = 0;

  private readonly geometry: THREE.InstancedBufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly posAttr: THREE.InstancedBufferAttribute;
  private readonly colAttr: THREE.InstancedBufferAttribute;
  private readonly rotAttr: THREE.InstancedBufferAttribute;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly rot: Float32Array;

  constructor(scene: THREE.Scene, atlas: THREE.Texture, capacity: number, additive: boolean, renderOrder: number) {
    this.capacity = capacity;
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3),
    );
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.pos = new Float32Array(capacity * 4);
    this.col = new Float32Array(capacity * 4);
    this.rot = new Float32Array(capacity * 2);
    this.posAttr = new THREE.InstancedBufferAttribute(this.pos, 4).setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.InstancedBufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    this.rotAttr = new THREE.InstancedBufferAttribute(this.rot, 2).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPosSize', this.posAttr);
    geo.setAttribute('iColor', this.colAttr);
    geo.setAttribute('iRotFrame', this.rotAttr);
    geo.instanceCount = 0;
    this.geometry = geo;

    const uniforms = THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uFrames: { value: ATLAS_FRAMES },
        uLift: { value: additive ? 0.25 : 0.45 },
        uShadeLow: { value: 0.62 },
      },
    ]);
    // Added after the merge: merge would clone the texture.
    uniforms.uMap = { value: atlas };
    this.material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      defines: additive ? { ADDITIVE: '' } : {},
      transparent: true,
      depthWrite: false,
      depthTest: true,
      fog: true,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });

    const mesh = new THREE.Mesh(geo, this.material);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = renderOrder;
    mesh.visible = false;
    this.mesh = mesh;
    scene.add(mesh);
  }

  begin(): void {
    this.count = 0;
  }

  /** Add one quad. `rot` spins the sprite (radians); `frame` picks the atlas frame. */
  push(
    x: number,
    y: number,
    z: number,
    size: number,
    rot: number,
    frame: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ): void {
    const i = this.count;
    if (i >= this.capacity) return;
    this.count = i + 1;
    const p = i * 4;
    this.pos[p] = x;
    this.pos[p + 1] = y;
    this.pos[p + 2] = z;
    this.pos[p + 3] = size;
    this.col[p] = r;
    this.col[p + 1] = g;
    this.col[p + 2] = b;
    this.col[p + 3] = a;
    this.rot[i * 2] = rot;
    this.rot[i * 2 + 1] = frame;
  }

  /** Upload what was pushed and draw just that many. */
  end(): void {
    const n = this.count;
    this.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
    if (n === 0) return;
    upload(this.posAttr, n * 4);
    upload(this.colAttr, n * 4);
    upload(this.rotAttr, n * 2);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}

/** One reused update range per attribute (addUpdateRange would allocate one every frame). */
const RANGES = new WeakMap<THREE.BufferAttribute, { start: number; count: number }>();

/** Mark floats [start, start + count) of an attribute, and only those, for the next upload. */
export function markRange(attr: THREE.BufferAttribute, start: number, count: number): void {
  let r = RANGES.get(attr);
  if (r === undefined) {
    r = { start: 0, count: 0 };
    RANGES.set(attr, r);
  }
  r.start = start;
  r.count = count;
  const ranges = attr.updateRanges;
  ranges.length = 0;
  ranges.push(r);
  attr.needsUpdate = true;
}

/** Mark the first `count` floats of an attribute for upload. */
export function upload(attr: THREE.BufferAttribute, count: number): void {
  markRange(attr, 0, count);
}
