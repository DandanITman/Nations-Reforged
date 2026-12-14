// Instanced camera-facing streaks: bullet tracers, sparks and round shot trails. One draw call.
// Each streak runs from a tail point to a head point and fades toward the tail. Thin streaks never
// get thinner than about two pixels; they get fainter instead, so they do not shimmer.

import * as THREE from 'three';
import { upload } from './BillboardLayer';

const VERTEX = /* glsl */ `
attribute vec4 iTail;
attribute vec4 iHead;
attribute vec4 iColor;
uniform float uMinWidth;
varying vec4 vColor;
varying vec2 vSt;
#include <fog_pars_vertex>
void main() {
  vec4 p0 = modelViewMatrix * vec4(iTail.xyz, 1.0);
  vec4 p1 = modelViewMatrix * vec4(iHead.xyz, 1.0);
  float t = position.x;
  vec4 mvPosition = mix(p0, p1, t);
  vec3 side = cross(p1.xyz - p0.xyz, mvPosition.xyz);
  float sl = length(side);
  side = sl > 1e-8 ? side / sl : vec3(1.0, 0.0, 0.0);
  float w = mix(iTail.w, iHead.w, t);
  float wEff = max(w, uMinWidth * max(-mvPosition.z, 0.01));
  mvPosition.xyz += side * (wEff * position.y);
  gl_Position = projectionMatrix * mvPosition;
  vColor = vec4(iColor.rgb, iColor.a * w / wEff);
  vSt = position.xy;
  #include <fog_vertex>
}
`;

const FRAGMENT = /* glsl */ `
varying vec4 vColor;
varying vec2 vSt;
#include <fog_pars_fragment>
void main() {
  float a = vColor.a * (1.0 - vSt.y * vSt.y) * vSt.x;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vColor.rgb, a);
#ifdef ADDITIVE
  #if defined(USE_FOG) && !defined(FOG_EXP2)
    gl_FragColor.a *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
  #endif
#else
  #include <fog_fragment>
#endif
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class StreakLayer {
  readonly mesh: THREE.Mesh;
  readonly capacity: number;
  count = 0;

  private readonly geometry: THREE.InstancedBufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly tailAttr: THREE.InstancedBufferAttribute;
  private readonly headAttr: THREE.InstancedBufferAttribute;
  private readonly colAttr: THREE.InstancedBufferAttribute;
  private readonly tail: Float32Array;
  private readonly head: Float32Array;
  private readonly col: Float32Array;

  constructor(scene: THREE.Scene, capacity: number, additive: boolean, renderOrder: number) {
    this.capacity = capacity;
    const geo = new THREE.InstancedBufferGeometry();
    // x: 0 at the tail, 1 at the head. y: -1 to 1 across.
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.tail = new Float32Array(capacity * 4);
    this.head = new Float32Array(capacity * 4);
    this.col = new Float32Array(capacity * 4);
    this.tailAttr = new THREE.InstancedBufferAttribute(this.tail, 4).setUsage(THREE.DynamicDrawUsage);
    this.headAttr = new THREE.InstancedBufferAttribute(this.head, 4).setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.InstancedBufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iTail', this.tailAttr);
    geo.setAttribute('iHead', this.headAttr);
    geo.setAttribute('iColor', this.colAttr);
    geo.instanceCount = 0;
    this.geometry = geo;

    this.material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uMinWidth: { value: 0.0009 } }]),
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      defines: additive ? { ADDITIVE: '' } : {},
      transparent: true,
      depthWrite: false,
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

  /** Smallest half width per meter of view depth (about one pixel at a typical field of view). */
  setMinWidth(perMeter: number): void {
    this.material.uniforms.uMinWidth!.value = perMeter;
  }

  begin(): void {
    this.count = 0;
  }

  /** Add a streak from the tail (half width w0) to the head (half width w1). */
  push(
    x0: number,
    y0: number,
    z0: number,
    w0: number,
    x1: number,
    y1: number,
    z1: number,
    w1: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ): void {
    const i = this.count;
    if (i >= this.capacity) return;
    this.count = i + 1;
    const p = i * 4;
    this.tail[p] = x0;
    this.tail[p + 1] = y0;
    this.tail[p + 2] = z0;
    this.tail[p + 3] = w0;
    this.head[p] = x1;
    this.head[p + 1] = y1;
    this.head[p + 2] = z1;
    this.head[p + 3] = w1;
    this.col[p] = r;
    this.col[p + 1] = g;
    this.col[p + 2] = b;
    this.col[p + 3] = a;
  }

  end(): void {
    const n = this.count;
    this.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
    if (n === 0) return;
    upload(this.tailAttr, n * 4);
    upload(this.headAttr, n * 4);
    upload(this.colAttr, n * 4);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
