// War-map icons of the stone, metal and gold deposits (docs/TECH.md 32). In strategic zoom a 3D icon
// fades in over each deposit the viewer has explored: stone blocks, copper ingots or gold coins (the top
// bar's icons) on the rare markers' hexagonal plate, which takes the colour of the mine's owner when the
// viewer may see a mine there (fog of war), else a dark free grey. Same materials and instanced batches as
// the rare markers (render/rares). A frame allocates nothing: state is in typed arrays, instances go in
// through typed arrays and uniforms are written only when the zoom changes.

import * as THREE from 'three';
import { smoothstep } from '../../core/math';
import { NEUTRAL_COLOR } from '../../data/players';
import { depositShown, fillSeenMineOwners } from '../../sim/cities/deposits';
import type { World } from '../../sim/World';
import { createUniforms, type BuildingUniforms } from '../buildings/material';
import { Mesher } from '../buildings/kit/Mesher';
import { groundLevel } from '../buildings/placement';
import { groundUniformsFor } from '../fog/groundShader';
import { RareBatch } from '../rares/instances';
import { buildMarkerBase, type RareInstanceModel } from '../rares/kit';
import { createRareMaterials, type RareMaterials } from '../rares/material';
import { lin } from '../world/palette';

/** Base colour of a deposit with no mine the viewer may see (linear). */
export const FREE = lin(0x4a4f57);
/** The plate floats this far over the ground (clear of the boulders). */
const MARK_Y = 2.8;
/** Icon height over the plate, in model meters (the plate's top). */
const ICON_LIFT = 0.42;
/** Mine owners are re-read this often (s). */
const OWNER_PERIOD = 0.5;
/** Strategic tint of the markers (they keep their colours). */
const MARK_TINT = 0.3;

const KIND_CODE = { stone: 0, metal: 1, gold: 2, oil: 3 } as const;

/** Stone: three cut blocks. */
function stoneIcon(): RareInstanceModel {
  const m = new Mesher(6011);
  m.jitter = 0.05;
  m.set(lin(0xdad6cb));
  m.block(-0.6, 0, 0, 1.1, 0.7, 0.8);
  m.block(0.6, 0, 0, 1.1, 0.7, 0.8);
  m.block(0, 0.7, 0, 1.1, 0.7, 0.8);
  return finish(m, 'deposits:icon-stone');
}

/** Metal: three copper ingots. */
function metalIcon(): RareInstanceModel {
  const m = new Mesher(6029);
  m.jitter = 0.04;
  m.set(lin(0xd85124));
  m.frustum(0, 0.55, 0, 0.5, 1.9, 0.9, 1.4, 0.55);
  m.frustum(0, -0.55, 0, 0.5, 1.9, 0.9, 1.4, 0.55);
  m.set(lin(0xff8140));
  m.frustum(0, 0, 0.5, 1.0, 1.9, 0.9, 1.4, 0.55);
  return finish(m, 'deposits:icon-metal');
}

/** Gold: a small stack of coins. */
function goldIcon(): RareInstanceModel {
  const m = new Mesher(6047);
  m.jitter = 0.04;
  m.set(lin(0xf0c540));
  m.cyl(0, 0, 0, 0.22, 0.95, 0.95, 10);
  m.cyl(0.15, 0.1, 0.22, 0.44, 0.9, 0.9, 10);
  m.cyl(-0.1, 0.12, 0.44, 0.66, 0.85, 0.85, 10);
  return finish(m, 'deposits:icon-gold');
}

function finish(m: Mesher, name: string): RareInstanceModel {
  const out = m.build();
  out.geometry.name = name;
  return { geometry: out.geometry, height: out.max.y, radius: 1.5, triangles: out.triangles };
}

function setUniform(u: THREE.IUniform<number>, v: number): void {
  if (u.value !== v) u.value = v;
}

export class DepositMarks {
  private readonly world: World;
  private readonly viewer: number;
  readonly group = new THREE.Group();
  private readonly u: BuildingUniforms = createUniforms();
  private readonly mat: RareMaterials;
  private readonly models: RareInstanceModel[];
  /** Base plate, then the stone, metal and gold icons. */
  private readonly batches: RareBatch[];
  /** Per deposit (index in map.deposits): position, ground level, kind code, shown, explored, owner. */
  private readonly x: Float32Array;
  private readonly z: Float32Array;
  private readonly y: Float32Array;
  private readonly kind: Uint8Array;
  private readonly shown: Uint8Array;
  private readonly explored: Uint8Array;
  private readonly owners: Int16Array;
  private readonly lastOwners: Int16Array;
  private readonly playerRGB: Float32Array;
  private visionV = -1;
  private ownerClock = OWNER_PERIOD;
  private zoom = -1;
  private markFade = 0;
  private markK = 2.4;
  /** Markers drawn this frame (tests and debug). */
  markersDrawn = 0;

  constructor(parent: THREE.Object3D, scene: THREE.Scene, world: World, viewer: number) {
    this.world = world;
    this.viewer = viewer;
    this.group.name = 'deposit-marks';
    parent.add(this.group);
    this.mat = createRareMaterials(this.u, groundUniformsFor(scene));
    this.models = [buildMarkerBase(), stoneIcon(), metalIcon(), goldIcon()];
    const names = ['deposits:marker-base', 'deposits:marker-stone', 'deposits:marker-metal', 'deposits:marker-gold'];
    const list = world.map.deposits;
    const cap = Math.max(4, list.length);
    this.batches = this.models.map((md, i) => new RareBatch(this.group, md.geometry, this.mat.main, null, names[i]!, cap));
    for (const b of this.batches) b.mesh.castShadow = false;
    const n = list.length;
    this.x = new Float32Array(n);
    this.z = new Float32Array(n);
    this.y = new Float32Array(n);
    this.kind = new Uint8Array(n);
    this.shown = new Uint8Array(n);
    this.explored = new Uint8Array(n);
    this.owners = new Int16Array(n).fill(-1);
    this.lastOwners = new Int16Array(n).fill(-1);
    for (let i = 0; i < n; i++) {
      const d = list[i]!;
      this.x[i] = d.x;
      this.z[i] = d.z;
      this.y[i] = groundLevel(world.map, d.x, d.z, 0, 2, 2);
      this.kind[i] = KIND_CODE[d.kind];
      this.shown[i] = d.kind !== 'oil' && depositShown(d) ? 1 : 0;
    }
    const color = new THREE.Color();
    const players = world.players;
    this.playerRGB = new Float32Array((players.length + 1) * 3);
    for (let i = 0; i <= players.length; i++) {
      const p = players[i];
      color.setHex(p === undefined || p.id !== i || p.neutral === true ? NEUTRAL_COLOR : p.color);
      this.playerRGB[i * 3] = color.r;
      this.playerRGB[i * 3 + 1] = color.g;
      this.playerRGB[i * 3 + 2] = color.b;
    }
  }

  sync(strategicT: number, dt: number): void {
    const st = Math.min(1, Math.max(0, strategicT));
    const zoomChanged = st !== this.zoom;
    if (zoomChanged) this.setZoom(st);
    // The clock runs on while the markers are hidden, so they fade in with fresh owners.
    this.ownerClock += dt;
    const visible = this.markFade > 0 && this.x.length > 0;
    if (!visible) {
      // Clear once on zooming in. Newly created and already hidden batches are empty.
      if (this.markersDrawn === 0) return;
    } else {
      const previousVision = this.visionV;
      this.updateFog();
      let dirty = zoomChanged || previousVision !== this.visionV;
      if (this.ownerClock >= OWNER_PERIOD) {
        this.ownerClock = 0;
        fillSeenMineOwners(this.world, this.viewer, this.owners);
        for (let i = 0; i < this.owners.length; i++) {
          if (this.owners[i] === this.lastOwners[i]) continue;
          this.lastOwners[i] = this.owners[i]!;
          dirty = true;
        }
      }
      // Marker transforms and tints stay valid until zoom, fog or mine ownership changes.
      if (!dirty) return;
    }
    const batches = this.batches;
    for (let i = 0; i < batches.length; i++) batches[i]!.count = 0;
    this.markersDrawn = 0;
    if (visible) this.draw();
    for (let i = 0; i < batches.length; i++) batches[i]!.commit();
  }

  /** Draw calls this frame (tests and debug). */
  get drawCalls(): number {
    let n = 0;
    for (const b of this.batches) if (b.mesh.visible) n++;
    return n;
  }

  dispose(): void {
    for (const b of this.batches) b.dispose();
    for (const md of this.models) md.geometry.dispose();
    this.mat.main.dispose();
    this.mat.depth.dispose();
    this.group.removeFromParent();
  }

  private setZoom(st: number): void {
    this.zoom = st;
    this.markFade = smoothstep(0.2, 0.6, st);
    this.markK = 2.4 + 2.2 * smoothstep(0.2, 1, st);
    setUniform(this.u.uCoreFade, this.markFade);
    setUniform(this.u.uStrategic, st * MARK_TINT);
  }

  private updateFog(): void {
    const viewer = this.viewer;
    const vision = this.world.vision;
    const v = viewer >= 0 ? vision.version(viewer) : 0;
    if (v === this.visionV) return;
    this.visionV = v;
    for (let i = 0; i < this.x.length; i++) this.explored[i] = viewer < 0 || vision.explored(viewer, this.x[i]!, this.z[i]!) ? 1 : 0;
  }

  private draw(): void {
    const k = this.markK;
    const base = this.batches[0]!;
    const rgb = this.playerRGB;
    const last = rgb.length / 3 - 1;
    for (let i = 0; i < this.x.length; i++) {
      if (this.shown[i] === 0 || this.explored[i] === 0) continue;
      const x = this.x[i]!;
      const y = this.y[i]! + MARK_Y;
      const z = this.z[i]!;
      const b = base.next;
      b[0] = x;
      b[1] = y;
      b[2] = z;
      b[3] = 1;
      b[4] = 0;
      b[5] = k;
      const owner = this.owners[i]!;
      if (owner >= 0) {
        const o = (owner < last ? owner : last) * 3;
        b[6] = rgb[o]!;
        b[7] = rgb[o + 1]!;
        b[8] = rgb[o + 2]!;
      } else {
        b[6] = FREE[0];
        b[7] = FREE[1];
        b[8] = FREE[2];
      }
      base.add();
      const icon = this.batches[1 + this.kind[i]!]!;
      const n = icon.next;
      n[0] = x;
      n[1] = y + ICON_LIFT * k;
      n[2] = z;
      n[3] = 1;
      n[4] = 0;
      n[5] = k;
      n[6] = 1;
      n[7] = 1;
      n[8] = 1;
      icon.add();
      this.markersDrawn++;
    }
  }
}
