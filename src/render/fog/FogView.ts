// Fog of war on the ground (docs/TECH.md section 24.7): unexplored ground black, explored ground dim and
// grey, visible ground clear, from world.vision for the viewer. The grids go into a small RGBA texture
// (one texel per vision cell, blurred, linear filtering) that the terrain, water and tree materials sample
// by world position (render/fog/groundShader.ts). The texture uploads only when the viewer's vision
// version changes; between versions the shader eases from the old grids to the new over FOG_EASE seconds.
// The vision stub has no grids: then nothing is fogged. Building one also turns the squad filter on for
// the viewer (render/fog/visibility.ts).

import * as THREE from 'three';
import { clamp } from '../../core/math';
import type { World } from '../../sim/World';
import { FogField } from './fogField';
import { clearFogTexture, groundUniformsFor, type GroundUniforms } from './groundShader';
import { squadVisibility } from './visibility';

export interface FogStats {
  /** Texture uploads so far (one per vision version change while the fog is on). */
  uploads: number;
  /** True while the fog is drawn. */
  on: boolean;
}

export class FogView {
  /** Shown fog values (tests and the minimap may read them). */
  readonly field: FogField;
  private readonly world: World;
  private readonly viewer: number;
  private readonly uniforms: GroundUniforms;
  private readonly texture: THREE.DataTexture;
  private version = Number.NaN;
  private readonly statsData: FogStats = { uploads: 0, on: false };

  constructor(scene: THREE.Scene, world: World, viewer: number) {
    this.world = world;
    this.viewer = viewer;
    this.uniforms = groundUniformsFor(scene);
    const vision = world.vision;
    this.field = new FogField(vision.cols, vision.rows);
    const tex = new THREE.DataTexture(this.field.data, this.field.cols, this.field.rows, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.name = 'fog-of-war';
    this.texture = tex;
    const map = world.map;
    this.uniforms.uFogMap.value.set(1 / (this.field.cols * vision.cell), 1 / (this.field.rows * vision.cell), map.width, map.depth);
    squadVisibility(world).viewer = viewer;
    this.update(0, 0);
  }

  get stats(): Readonly<FogStats> {
    return this.statsData;
  }

  update(dt: number, strategicT: number): void {
    const vision = this.world.vision;
    const v = vision.version(this.viewer);
    if (v !== this.version) {
      this.version = v;
      this.pull();
    }
    if (!this.statsData.on) return;
    this.field.advance(dt);
    const u = this.uniforms;
    u.uFogBlend.value = this.field.blend;
    u.uFogStrategic.value = clamp(strategicT, 0, 1);
  }

  dispose(): void {
    this.setOn(false);
    if (squadVisibility(this.world).viewer === this.viewer) squadVisibility(this.world).viewer = -1;
    this.texture.dispose();
  }

  /** Read the viewer's grids into the texture (the vision version moved). */
  private pull(): void {
    const vision = this.world.vision;
    const visible = vision.visibleGrid(this.viewer);
    const explored = vision.exploredGrid(this.viewer);
    const n = this.field.cols * this.field.rows;
    if (visible === null || explored === null || visible.length < n || explored.length < n) {
      this.setOn(false);
      return;
    }
    // Turning on shows the grids at once; later changes ease in.
    this.field.set(visible, explored, !this.statsData.on);
    this.texture.needsUpdate = true;
    this.statsData.uploads++;
    this.setOn(true);
  }

  private setOn(on: boolean): void {
    this.statsData.on = on;
    const u = this.uniforms;
    u.uFogOn.value = on ? 1 : 0;
    u.uFogTex.value = on ? this.texture : clearFogTexture();
    if (on) u.uFogBlend.value = this.field.blend;
  }
}
