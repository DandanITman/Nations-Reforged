// Hold rings (docs/TECH.md 26.6): a soft ring draped on the ground round each objective that is held
// by standing in its square, in the holder's colour (pale when nobody holds it). While someone else
// fills the hold bar the ring pulses and an arc in their colour grows round it with the bar. All rings
// are one mesh; colours, bars and visibility are per-ring uniforms, so a frame only writes uniforms.

import * as THREE from 'three';
import { heightAt } from '../../sim/map/heightfield';
import type { MapData } from '../../sim/map/types';

/** Most rings drawn (objectives with a hold square on one map). */
export const MAX_RINGS = 48;
/** Segments round each ring. */
const SEGS = 72;
/** Cross-section: offsets from the hold radius (m) and alpha at each. */
const OFFS = [-1.8, -0.35, 0.05, 0.6] as const;
const ALPHA = [0, 0.85, 1, 0] as const;
/** Lift above the ground (m). */
const LIFT = 0.2;

const VERT = /* glsl */ `
#define MAX_RINGS ${MAX_RINGS}
attribute float aRing;
attribute float aAng;
attribute float aAlpha;
uniform vec4 uHold[ MAX_RINGS ];
uniform vec4 uCap[ MAX_RINGS ];
uniform float uTime;
uniform float uLift;
uniform float uBoost;
varying vec3 vCol;
varying float vA;
void main() {
  int i = int( aRing + 0.5 );
  vec4 h = uHold[ i ];
  vec4 c = uCap[ i ];
  if ( h.w <= 0.0 ) {
    gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
    vCol = vec3( 0.0 );
    vA = 0.0;
    return;
  }
  float contested = step( 0.001, c.w );
  float pulse = 1.0 + contested * 0.5 * sin( uTime * 6.5 );
  float arc = step( aAng, c.w );
  vCol = mix( h.rgb, c.rgb, arc );
  vA = aAlpha * h.w * mix( 0.62, 1.0, arc ) * pulse * uBoost;
  vec3 p = position;
  p.y += uLift;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( p, 1.0 );
}
`;

const FRAG = /* glsl */ `
varying vec3 vCol;
varying float vA;
void main() {
  if ( vA < 0.003 ) discard;
  gl_FragColor = vec4( vCol, clamp( vA, 0.0, 1.0 ) );
  #include <colorspace_fragment>
}
`;

export interface RingSpec {
  x: number;
  z: number;
  radius: number;
}

export class HoldRings {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;
  private readonly hold: THREE.Vector4[] = [];
  private readonly cap: THREE.Vector4[] = [];
  private readonly time: THREE.IUniform<number> = { value: 0 };
  private readonly lift: THREE.IUniform<number> = { value: LIFT };
  private readonly boost: THREE.IUniform<number> = { value: 1 };
  /** Rings in the mesh now. */
  count = 0;

  constructor(parent: THREE.Object3D) {
    for (let i = 0; i < MAX_RINGS; i++) {
      this.hold.push(new THREE.Vector4(1, 1, 1, 0));
      this.cap.push(new THREE.Vector4(1, 1, 1, 0));
    }
    this.material = new THREE.ShaderMaterial({
      uniforms: { uHold: { value: this.hold }, uCap: { value: this.cap }, uTime: this.time, uLift: this.lift, uBoost: this.boost },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      toneMapped: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.mesh.name = 'objective-rings';
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  /** Rebuild the ring geometry for these rings (ring i gets slot i), draped on the map. */
  build(map: MapData, rings: readonly RingSpec[]): void {
    const n = Math.min(MAX_RINGS, rings.length);
    const rows = OFFS.length;
    const verts = n * SEGS * rows;
    const pos = new Float32Array(verts * 3);
    const ring = new Float32Array(verts);
    const ang = new Float32Array(verts);
    const alpha = new Float32Array(verts);
    const index: number[] = [];
    let v = 0;
    for (let r = 0; r < n; r++) {
      const spec = rings[r]!;
      const base = v;
      for (let s = 0; s < SEGS; s++) {
        const a = (s / SEGS) * Math.PI * 2;
        const sx = Math.sin(a);
        const sz = Math.cos(a);
        for (let k = 0; k < rows; k++) {
          const rr = Math.max(0.2, spec.radius + OFFS[k]!);
          const x = spec.x + sx * rr;
          const z = spec.z + sz * rr;
          pos[v * 3] = x;
          pos[v * 3 + 1] = Math.max(heightAt(map, x, z), map.waterLevel);
          pos[v * 3 + 2] = z;
          ring[v] = r;
          ang[v] = s / SEGS;
          alpha[v] = ALPHA[k]!;
          v++;
        }
      }
      for (let s = 0; s < SEGS; s++) {
        const a = base + s * rows;
        const b = base + ((s + 1) % SEGS) * rows;
        for (let k = 0; k + 1 < rows; k++) index.push(a + k, a + k + 1, b + k + 1, a + k, b + k + 1, b + k);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aRing', new THREE.BufferAttribute(ring, 1));
    g.setAttribute('aAng', new THREE.BufferAttribute(ang, 1));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
    g.setIndex(index);
    this.mesh.geometry.dispose();
    this.mesh.geometry = g;
    this.count = n;
    for (let i = 0; i < MAX_RINGS; i++) this.hold[i]!.w = 0;
  }

  /**
   * Set ring i: holder colour (linear) and strength (0 hides it), the challenger's colour and the
   * share of the hold bar they have filled (0: not contested).
   */
  set(i: number, r: number, g: number, b: number, strength: number, cr: number, cg: number, cb: number, bar: number): void {
    if (i < 0 || i >= MAX_RINGS) return;
    this.hold[i]!.set(r, g, b, strength);
    this.cap[i]!.set(cr, cg, cb, bar);
  }

  /** Per frame: time, strategic boost, and whether any ring shows. */
  update(time: number, boost: number, any: boolean): void {
    this.time.value = time;
    this.boost.value = boost;
    this.lift.value = LIFT + boost * 0.4;
    this.mesh.visible = any && this.count > 0;
  }

  /** Strength of ring i now (tests). */
  strength(i: number): number {
    return this.hold[i]?.w ?? 0;
  }

  /** Hold bar share shown on ring i (tests). */
  bar(i: number): number {
    return this.cap[i]?.w ?? 0;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
