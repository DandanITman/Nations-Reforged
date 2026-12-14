// Trap markers in the world (GDD 8.8, docs/TECH.md 23.4): every trap the viewer may see (their own,
// and others' they have seen: Trap.seenBy) as a small instanced prop. Step traps stand on the ground;
// gate and tower traps sit on their host (FortRenderer gives the anchor). Arming traps rise out of the
// ground (site clip), spent ones look empty. One instanced draw per marker model in use.

import * as THREE from 'three';
import type { NationId } from '../../data/nations';
import { getTrap, TRAP_ARM_TIME } from '../../data/traps';
import { heightAt } from '../../sim/map/heightfield';
import type { Trap } from '../../sim/types';
import type { World } from '../../sim/World';
import { ModelBatch, NO_CLIP } from '../buildings/Batch';
import { Mesher } from '../buildings/kit/Mesher';
import type { BuildingMaterials } from '../buildings/material';
import { trapMarker, trapMount, type TrapMount } from './kit/traps';

export interface TrapModel {
  readonly id: number;
  readonly geometry: THREE.BufferGeometry;
  readonly top: number;
  readonly triangles: number;
  readonly mount: TrapMount;
}

/** Where a host's traps stand: a point, its facing and (for 'front') ground height in front of it. */
export interface Anchor {
  x: number;
  y: number;
  z: number;
  rot: number;
}

/** Host anchor lookup (FortRenderer): false when the host is gone or razed. */
export type AnchorFn = (host: number, mount: TrapMount, out: Anchor) => boolean;

/** Trap marker models per (type, nation, spent), built on first use. */
export class TrapModelCache {
  private readonly models = new Map<string, TrapModel>();
  private next = 0;
  built = 0;

  get(type: string, nation: NationId, spent: boolean): TrapModel {
    const k = `${type}|${nation}|${spent ? 1 : 0}`;
    let m = this.models.get(k);
    if (!m) {
      const def = getTrap(type);
      const me = new Mesher(this.next * 7 + 11);
      trapMarker(me, type, def, nation, spent);
      const out = me.build();
      out.geometry.name = `trap:${k}`;
      m = { id: this.next++, geometry: out.geometry, top: Math.max(0.3, out.max.y), triangles: out.triangles, mount: trapMount(type, def?.trigger) };
      this.models.set(k, m);
      this.built++;
    }
    return m;
  }

  dispose(): void {
    for (const m of this.models.values()) m.geometry.dispose();
    this.models.clear();
    this.built = 0;
  }
}

interface TrapState {
  trap: Trap;
  seen: number;
  owner: number;
  spent: boolean;
  model: TrapModel;
  /** Ground height of a step trap (cached; traps do not move). */
  y: number;
  x: number;
  z: number;
}

export class TrapMarkers {
  readonly cache = new TrapModelCache();
  private readonly parent: THREE.Object3D;
  private readonly materials: BuildingMaterials;
  private readonly main = new Map<number, ModelBatch>();
  private readonly site = new Map<number, ModelBatch>();
  private readonly batches: ModelBatch[] = [];
  private readonly byId = new Map<number, TrapState>();
  private readonly list: TrapState[] = [];
  /** Arming batches draw a copy of the marker geometry (a batch owns its geometry's instance data). */
  private readonly copies: THREE.BufferGeometry[] = [];
  private readonly sphere = new THREE.Sphere();
  private readonly anchor: Anchor = { x: 0, y: 0, z: 0, rot: 0 };
  private pass = 0;
  /** Markers drawn this frame (tests and debug). */
  drawn = 0;

  constructor(parent: THREE.Object3D, materials: BuildingMaterials) {
    this.parent = parent;
    this.materials = materials;
  }

  /** True when `viewer` may see trap t (-1 sees every trap). */
  static visible(t: Trap, viewer: number): boolean {
    return viewer < 0 || t.owner === viewer || ((t.seenBy >>> viewer) & 1) === 1;
  }

  sync(world: World, viewer: number, frustum: THREE.Frustum, show: boolean, nationOf: (owner: number) => NationId, colorOf: (owner: number) => THREE.Color, anchorOf: AnchorFn): void {
    const pass = ++this.pass;
    for (let i = 0; i < this.batches.length; i++) this.batches[i]!.count = 0;
    this.drawn = 0;
    const traps = world.traps;
    for (let i = 0; i < traps.length; i++) {
      const t = traps[i]!;
      let s = this.byId.get(t.id);
      const spent = t.state === 'spent';
      if (s === undefined || s.trap !== t) {
        if (s !== undefined) this.drop(s);
        s = { trap: t, seen: 0, owner: t.owner, spent, model: this.cache.get(t.type, nationOf(t.owner), spent), y: heightAt(world.map, t.x, t.z), x: t.x, z: t.z };
        this.byId.set(t.id, s);
        this.list.push(s);
      }
      s.seen = pass;
      if (s.spent !== spent || s.owner !== t.owner) {
        s.spent = spent;
        s.owner = t.owner;
        s.model = this.cache.get(t.type, nationOf(t.owner), spent);
      }
      if (t.x !== s.x || t.z !== s.z) {
        s.x = t.x;
        s.z = t.z;
        s.y = heightAt(world.map, t.x, t.z);
      }
      if (!show || !TrapMarkers.visible(t, viewer)) continue;
      const a = this.anchor;
      const mount = s.model.mount;
      if (t.host >= 0 && mount !== 'ground') {
        if (!anchorOf(t.host, mount, a)) continue;
      } else {
        a.x = t.x;
        a.y = s.y - 0.02;
        a.z = t.z;
        a.rot = 0;
      }
      this.sphere.center.set(a.x, a.y + 0.6, a.z);
      this.sphere.radius = 3.5;
      if (!frustum.intersectsSphere(this.sphere)) continue;
      const col = colorOf(t.owner);
      const arming = t.state === 'arming';
      const batch = this.batch(s.model, arming);
      const k = arming ? Math.max(0, Math.min(1, 1 - t.timer / TRAP_ARM_TIME)) : 1;
      batch.add(a.x, a.y, a.z, Math.cos(a.rot), Math.sin(a.rot), 1, 1, col.r, col.g, col.b, arming ? 0.05 + (s.model.top - 0.05) * k : NO_CLIP);
      this.drawn++;
    }
    const list = this.list;
    for (let i = list.length - 1; i >= 0; i--) {
      const s = list[i]!;
      if (s.seen === pass) continue;
      this.byId.delete(s.trap.id);
      list[i] = list[list.length - 1]!;
      list.pop();
    }
    for (let i = 0; i < this.batches.length; i++) this.batches[i]!.commit();
  }

  private drop(s: TrapState): void {
    const i = this.list.indexOf(s);
    if (i >= 0) this.list.splice(i, 1);
  }

  private batch(model: TrapModel, arming: boolean): ModelBatch {
    const map = arming ? this.site : this.main;
    let b = map.get(model.id);
    if (!b) {
      let geo = model.geometry;
      if (arming) {
        geo = geo.clone();
        geo.deleteAttribute('iData');
        this.copies.push(geo);
      }
      b = new ModelBatch(this.parent, geo, arming ? this.materials.site : this.materials.main, this.materials.depth, `traps:${model.geometry.name}:${arming ? 'arming' : 'set'}`, 4);
      map.set(model.id, b);
      this.batches.push(b);
    }
    return b;
  }

  /** Visible instanced draws this frame. */
  get drawCalls(): number {
    let n = 0;
    for (const b of this.batches) if (b.mesh.visible) n++;
    return n;
  }

  dispose(): void {
    for (const b of this.batches) b.dispose();
    this.batches.length = 0;
    this.main.clear();
    this.site.clear();
    this.byId.clear();
    this.list.length = 0;
    for (const g of this.copies) g.dispose();
    this.copies.length = 0;
    this.cache.dispose();
  }
}
