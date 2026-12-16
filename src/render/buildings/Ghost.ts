// Placement ghost (docs/TECH.md 22.5): a see-through model of the building at the cursor, tinted green
// when the spot is valid and red when not, plus its footprint outline. A depth pre-pass keeps only the
// front surface, so the ghost reads as one clean translucent shape.

import * as THREE from 'three';
import type { BuildingTypeId } from '../../data/buildings';
import type { NationId } from '../../data/nations';
import type { MapData } from '../../sim/map/types';
import type { ModelCache } from './models';
import { patchFaceDepth } from './material';
import { FootprintOutline } from './Outline';
import { fieldTilt, standLevel, type Tilt } from './placement';
import { lin } from '../world/palette';

const VALID = lin(0x5dff7a);
const INVALID = lin(0xff4a3a);

export class Ghost {
  private readonly group = new THREE.Group();
  private readonly prepass: THREE.Mesh;
  private readonly body: THREE.Mesh;
  private readonly material: THREE.MeshLambertMaterial;
  private readonly depthOnly: THREE.MeshBasicMaterial;
  private readonly tint = { value: new THREE.Color() };
  private readonly outline: FootprintOutline;
  private readonly cache: ModelCache;
  private readonly empty = new THREE.BufferGeometry();
  private readonly map: MapData;
  private type: BuildingTypeId | null = null;
  private nation: NationId | null = null;
  private era = 0;
  private variant = -1;
  private w = 1;
  private d = 1;
  private x = NaN;
  private z = NaN;
  private rot = NaN;
  private valid: boolean | null = null;
  private readonly tiltOut: Tilt = { y: 0, gx: 0, gz: 0 };

  constructor(parent: THREE.Object3D, cache: ModelCache, map: MapData) {
    this.cache = cache;
    this.map = map;
    this.group.name = 'building-ghost';
    this.group.visible = false;
    // The ghost stands as the building will: its matrix is set by hand (a farm leans with its slope).
    this.group.matrixAutoUpdate = false;
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false });
    this.material.onBeforeCompile = (shader) => {
      patchFaceDepth(shader);
      shader.uniforms.uGhostTint = this.tint;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uGhostTint;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix( diffuseColor.rgb, uGhostTint, 0.55 );')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uGhostTint * 0.22;');
    };
    this.material.customProgramCacheKey = () => 'rw-building-ghost-2';
    this.depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false });
    this.depthOnly.onBeforeCompile = patchFaceDepth;
    this.prepass = new THREE.Mesh(this.empty, this.depthOnly);
    this.prepass.renderOrder = 30;
    this.body = new THREE.Mesh(this.empty, this.material);
    this.body.renderOrder = 31;
    for (const m of [this.prepass, this.body]) {
      m.frustumCulled = false;
      m.castShadow = false;
      m.receiveShadow = false;
      this.group.add(m);
    }
    parent.add(this.group);
    this.outline = new FootprintOutline(parent, map, 0.85, 32, 'ghost-outline', 64);
  }

  /**
   * Show the ghost of `type` in `nation`'s `era` style at (x, z) facing `rot`, or hide it (null).
   * `variant` picks a wonder (a WONDERS index) or a landmark age, as for the model cache.
   */
  set(type: BuildingTypeId | null, nation: NationId, era: number, x: number, z: number, rot: number, valid: boolean, variant = -1): void {
    if (type === null) {
      if (this.type !== null) {
        this.type = null;
        this.group.visible = false;
        this.outline.begin();
        this.outline.end();
      }
      return;
    }
    if (type !== this.type || nation !== this.nation || era !== this.era || variant !== this.variant) {
      const model = this.cache.model(type, nation, era, variant);
      this.prepass.geometry = model.geometry;
      this.body.geometry = model.geometry;
      this.type = type;
      this.nation = nation;
      this.era = era;
      this.variant = variant;
      this.w = model.w;
      this.d = model.d;
      this.x = NaN;
    }
    this.group.visible = true;
    if (valid !== this.valid) {
      this.valid = valid;
      const c = valid ? VALID : INVALID;
      this.tint.value.setRGB(c[0], c[1], c[2]);
      this.x = NaN;
    }
    if (x === this.x && z === this.z && rot === this.rot) return;
    this.x = x;
    this.z = z;
    this.rot = rot;
    const scale = type==='farm' && nation==='haudenosaunee' ? Math.sqrt(3) : 1;
    const w = this.w*scale;
    const d = this.d*scale;
    let y: number;
    let gx = 0;
    let gz = 0;
    if (type === 'farm') {
      const t = fieldTilt(this.map, x, z, rot, w, d, this.tiltOut);
      y = t.y;
      gx = t.gx;
      gz = t.gz;
    } else {
      y = standLevel(this.map, { type, x, z, rot, w, d });
    }
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    // Columns as ModelBatch.addTilted: local x (c, gx, -s), y up, local z (s, gz, c).
    this.group.matrix.set(c*scale, 0, s*scale, x, gx*scale, 1, gz*scale, y, -s*scale, 0, c*scale, z, 0, 0, 0, 1);
    this.group.position.set(x, y, z);
    this.group.rotation.set(0, rot, 0);
    this.group.updateMatrixWorld(true);
    const tint = valid ? VALID : INVALID;
    this.outline.begin();
    this.outline.rect(x, z, rot, w, d, 0.15, 0.3, tint[0], tint[1], tint[2]);
    this.outline.end();
  }

  get visible(): boolean {
    return this.group.visible;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.empty.dispose();
    this.material.dispose();
    this.depthOnly.dispose();
    this.outline.dispose();
  }
}
