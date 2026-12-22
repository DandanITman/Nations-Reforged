// Glows for map objectives (docs/TECH.md 26.6): soft halos and four-pointed sparkles drawn as
// camera-facing quads in one instanced additive draw. Relics glow on their pedestal, over their carrier
// and on their temple; ruins and the gold mine glint; camp fires flicker. Instances are rewritten each
// frame (begin, add, end) into buffers that grow on demand, with no per-frame allocations.
// The same layer in dust mode draws soft puffs with normal blending (a ruin crumbling to dust): the
// fourth colour channel is then the puff's opacity.

import * as THREE from 'three';

/** Glow shapes. */
export const GlowKind = { Halo: 0, Spark: 1 } as const;

const VERT = /* glsl */ `
attribute vec4 iPos;
attribute vec4 iCol;
varying vec2 vUv;
varying vec4 vCol;
void main() {
  vUv = position.xy;
  vCol = iCol;
  vec4 mv = modelViewMatrix * vec4( iPos.xyz, 1.0 );
  mv.xy += position.xy * iPos.w;
  gl_Position = projectionMatrix * mv;
#ifdef NEARER
  // Light is tested its own radius nearer the eye, or the ground cuts the card off in a straight line.
  vec4 near = projectionMatrix * vec4( mv.xy, min( mv.z + iPos.w, -1.0 ), 1.0 );
  gl_Position.z = near.z / near.w * gl_Position.w;
#endif
}
`;

/** Dust puffs: a soft round puff, colour as given, opacity in the fourth channel. */
const FRAG_DUST = /* glsl */ `
uniform float uFade;
varying vec2 vUv;
varying vec4 vCol;
void main() {
  float r = length( vUv );
  float h = max( 0.0, 1.0 - r );
  float a = h * h * ( 3.0 - 2.0 * h ) * vCol.a * uFade;
  if ( a < 0.004 ) discard;
  gl_FragColor = vec4( vCol.rgb, a );
  #include <colorspace_fragment>
}
`;

const FRAG = /* glsl */ `
uniform float uFade;
varying vec2 vUv;
varying vec4 vCol;
void main() {
  float r = length( vUv );
  float a;
  if ( vCol.a > 0.5 ) {
    // A four-pointed star with a bright core.
    float sx = max( 0.0, 1.0 - abs( vUv.x ) * 9.0 ) * max( 0.0, 1.0 - abs( vUv.y ) );
    float sy = max( 0.0, 1.0 - abs( vUv.y ) * 9.0 ) * max( 0.0, 1.0 - abs( vUv.x ) );
    a = max( sx, sy ) + pow( max( 0.0, 1.0 - r * 2.6 ), 2.0 );
  } else {
    float h = max( 0.0, 1.0 - r );
    a = h * h * h;
  }
  a *= uFade;
  if ( a < 0.003 ) discard;
  gl_FragColor = vec4( vCol.rgb * a, 1.0 );
  #include <colorspace_fragment>
}
`;

export class Glows {
  readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.InstancedBufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly fade: THREE.IUniform<number> = { value: 1 };
  private pos!: THREE.InstancedBufferAttribute;
  private col!: THREE.InstancedBufferAttribute;
  private capacity = 0;
  /** Reused upload ranges (no per-frame allocations). */
  private readonly posRange = { start: 0, count: 0 };
  private readonly colRange = { start: 0, count: 0 };
  count = 0;

  /** `dust`: normal blended puffs (colour, opacity) instead of additive glows. */
  constructor(parent: THREE.Object3D, capacity = 128, dust = false) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.geometry = g;
    this.allocate(capacity);
    this.material = new THREE.ShaderMaterial({
      uniforms: { uFade: this.fade },
      defines: dust ? {} : { NEARER: 1 },
      vertexShader: VERT,
      fragmentShader: dust ? FRAG_DUST : FRAG,
      transparent: true,
      depthWrite: false,
      blending: dust ? THREE.NormalBlending : THREE.AdditiveBlending,
      toneMapped: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.name = dust ? 'objective-dust' : 'objective-glows';
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = dust ? 5 : 6;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  begin(): void {
    this.count = 0;
  }

  /**
   * Add a glow at (x, y, z) of world radius `size`, linear colour (r, g, b) already scaled by its
   * brightness, and `kind` (GlowKind). In dust mode `kind` is the puff's opacity (0 to 1).
   */
  add(x: number, y: number, z: number, size: number, r: number, g: number, b: number, kind: number): void {
    if (size <= 0 || r + g + b <= 0) return;
    if (this.count >= this.capacity) this.grow();
    const i = this.count++;
    const p = this.pos.array as Float32Array;
    const c = this.col.array as Float32Array;
    p[i * 4] = x;
    p[i * 4 + 1] = y;
    p[i * 4 + 2] = z;
    p[i * 4 + 3] = size;
    c[i * 4] = r;
    c[i * 4 + 1] = g;
    c[i * 4 + 2] = b;
    c[i * 4 + 3] = kind;
  }

  /** Upload and fade the whole layer (strategic zoom). */
  end(fade: number): void {
    this.fade.value = fade;
    this.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0 && fade > 0.001;
    if (!this.mesh.visible) return;
    this.posRange.count = this.count * 4;
    this.colRange.count = this.count * 4;
    this.pos.updateRanges.length = 0;
    this.pos.updateRanges.push(this.posRange);
    this.pos.needsUpdate = true;
    this.col.updateRanges.length = 0;
    this.col.updateRanges.push(this.colRange);
    this.col.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }

  private allocate(capacity: number): void {
    const pos = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    const col = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    pos.setUsage(THREE.DynamicDrawUsage);
    col.setUsage(THREE.DynamicDrawUsage);
    if (this.pos) (pos.array as Float32Array).set(this.pos.array as Float32Array);
    if (this.col) (col.array as Float32Array).set(this.col.array as Float32Array);
    this.geometry.setAttribute('iPos', pos);
    this.geometry.setAttribute('iCol', col);
    this.pos = pos;
    this.col = col;
    this.capacity = capacity;
  }

  private grow(): void {
    // New buffers replace the old ones on the GPU too.
    this.geometry.dispose();
    this.allocate(this.capacity * 2);
  }
}
