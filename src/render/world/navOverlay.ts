// Nav grid debug overlay (?debug=1). Draped over the terrain surface: blocked cells red, slow cells yellow
// (stronger the slower). Shares the terrain's position buffer; the colours come from a DataTexture.

import * as THREE from 'three';
import type { NavGrid } from '../../sim/nav/NavGrid';

/** Speed bytes at or above this count as full speed (no tint). */
const FULL_SPEED = 250;

const VERT = /* glsl */ `
uniform vec2 uInvSize;
varying vec2 vUv;
void main() {
  vUv = position.xz * uInvSize;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAG = /* glsl */ `
uniform sampler2D uTex;
uniform vec2 uCells;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(uTex, vUv);
  if (c.a < 0.01) discard;
  vec2 g = fract(vUv * uCells);
  float edge = min(min(g.x, g.y), min(1.0 - g.x, 1.0 - g.y));
  float line = 1.0 - smoothstep(0.0, 0.08, edge);
  gl_FragColor = vec4(c.rgb * (1.0 - 0.4 * line), c.a);
}
`;

export class NavOverlay {
  readonly mesh: THREE.Mesh;
  private readonly nav: NavGrid;
  private readonly data: Uint8Array;
  private readonly texture: THREE.DataTexture;

  constructor(nav: NavGrid, terrain: THREE.BufferGeometry, surfaceVertexCount: number) {
    this.nav = nav;
    this.data = new Uint8Array(nav.cols * nav.rows * 4);
    this.texture = new THREE.DataTexture(this.data, nav.cols, nav.rows, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.texture.magFilter = THREE.NearestFilter;
    this.texture.minFilter = THREE.NearestFilter;
    this.texture.generateMipmaps = false;

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', terrain.getAttribute('position'));
    geometry.setDrawRange(0, surfaceVertexCount);
    geometry.boundingSphere = terrain.boundingSphere?.clone() ?? null;

    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTex: { value: this.texture },
        uInvSize: { value: new THREE.Vector2(1 / (nav.cols * nav.cell), 1 / (nav.rows * nav.cell)) },
        uCells: { value: new THREE.Vector2(nav.cols, nav.rows) },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });

    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = 'nav-overlay';
    this.mesh.renderOrder = 10;
    this.mesh.matrixAutoUpdate = false;
    this.refresh();
  }

  /** Re-read the nav grid into the texture. */
  refresh(): void {
    const s = this.nav.speed;
    const d = this.data;
    for (let i = 0, o = 0; i < s.length; i++, o += 4) {
      const v = s[i]!;
      if (v === 0) {
        d[o] = 225;
        d[o + 1] = 45;
        d[o + 2] = 35;
        d[o + 3] = 150;
      } else if (v < FULL_SPEED) {
        d[o] = 245;
        d[o + 1] = 205;
        d[o + 2] = 40;
        d[o + 3] = 50 + Math.round((1 - v / 255) * 150);
      } else {
        d[o + 3] = 0;
      }
    }
    this.texture.needsUpdate = true;
  }

  /** Frees the texture and material. The shared position buffer belongs to the terrain. */
  dispose(): void {
    this.texture.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
