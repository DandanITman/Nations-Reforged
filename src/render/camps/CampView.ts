// Siege camp rings on the ground (play-test round 5, sim/camps). The tents themselves are a building
// model (render/buildings/kit/camp.ts, drawn by the BuildingRenderer, which owns this view). Here: a
// faint dashed ring at the camp's rest radius (SIEGE_CAMP.radius) round the viewer's own and allied
// camps, and while a camp goes up a progress ring that fills round it (own, allied, and enemy camps in
// sight). Each camp's ring meshes are built once, draped on the ground (the camp never moves), and
// dropped when it leaves; a frame only changes draw ranges and visibility. Rings fade in strategic zoom.

import * as THREE from 'three';
import { BUILDINGS } from '../../data/buildings';
import { SIEGE_CAMP } from '../../data/camps';
import { NEUTRAL_COLOR } from '../../data/players';
import { campList, type CampRec } from '../../sim/camps';
import { allied } from '../../sim/cities/sides';
import { surfaceAt } from '../../sim/map/heightfield';
import type { MapData } from '../../sim/map/types';
import type { World } from '../../sim/World';

/** Dashes of the rest ring and their share of each step. */
const DASHES = 48;
const DASH_FILL = 0.55;
/** Rest ring width (m) and its lift above the ground (m). */
const REST_W = 0.35;
const LIFT = 0.12;
/** Progress ring: radius just outside the tents, width (m) and segments. */
const PROGRESS_R = 8.4;
const PROGRESS_W = 0.6;
const PROGRESS_SEGS = 64;
/** Rings fade out over this strategic zoom range. */
const FADE_FROM = 0.35;
const FADE_TO = 0.55;
const REST_OPACITY = 0.5;
const PROGRESS_OPACITY = 0.85;
/** Seconds a camp takes to go up (its build time). */
const BUILD_TIME = BUILDINGS.siege_camp.buildTime;

interface CampMesh {
  rec: CampRec;
  rest: THREE.Mesh;
  progress: THREE.Mesh;
  /** Pass mark: seen in the camp list this frame. */
  pass: number;
}

/**
 * A flat ring strip draped on the ground: `segs` quads from angle 0 (forward +z) round, each spanning
 * `fill` of its step (1 = solid). Index order follows the angle, so a draw range shows an arc.
 */
function ringGeometry(map: MapData, cx: number, cz: number, r: number, w: number, segs: number, fill: number): THREE.BufferGeometry {
  const pos = new Float32Array(segs * 4 * 3);
  const idx = new Uint16Array(segs * 6);
  const r0 = r - w / 2;
  const r1 = r + w / 2;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + fill) / segs) * Math.PI * 2;
    const pts = [
      [a0, r0],
      [a0, r1],
      [a1, r1],
      [a1, r0],
    ] as const;
    for (let k = 0; k < 4; k++) {
      const [a, rr] = pts[k]!;
      const x = cx + Math.sin(a) * rr;
      const z = cz + Math.cos(a) * rr;
      const o = (i * 4 + k) * 3;
      pos[o] = x;
      pos[o + 1] = surfaceAt(map, x, z) + LIFT;
      pos[o + 2] = z;
    }
    const v = i * 4;
    idx.set([v, v + 2, v + 1, v, v + 3, v + 2], i * 6);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

function ringMaterial(color: number, opacity: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

export class CampView {
  /** Player the rings are drawn for; -1 shows every camp's rings. */
  viewer = -1;
  private readonly group = new THREE.Group();
  private readonly world: World;
  private readonly byBuilding = new Map<number, CampMesh>();
  private readonly list: CampMesh[] = [];
  private readonly ownerColor: number[] = [];
  private pass = 0;
  private fade = 1;

  constructor(parent: THREE.Object3D, world: World) {
    this.world = world;
    this.group.name = 'camp-rings';
    parent.add(this.group);
    for (const p of world.players) this.ownerColor[p.id] = p.neutral === true ? NEUTRAL_COLOR : p.color;
  }

  /** Camps drawn now (tests, debug). */
  get count(): number {
    return this.list.length;
  }

  /** Follow the sim's camps for this frame. */
  sync(strategicT: number): void {
    const world = this.world;
    const camps = campList(world);
    const pass = ++this.pass;
    const t = Math.min(1, Math.max(0, (strategicT - FADE_FROM) / (FADE_TO - FADE_FROM)));
    const fade = 1 - t;
    const faded = fade !== this.fade;
    this.fade = fade;
    for (let i = 0; i < camps.length; i++) {
      const c = camps[i]!;
      let m = this.byBuilding.get(c.b.id);
      if (m === undefined || m.rec !== c) {
        if (m !== undefined) this.drop(m);
        m = this.make(c);
      }
      m.pass = pass;
      const v = this.viewer;
      const friend = v < 0 || c.owner === v || allied(world, v, c.owner);
      const seen = friend || world.vision.visible(v, c.x, c.z);
      const b = c.b;
      const up = b.state === 'done';
      const going = b.state === 'site';
      m.rest.visible = friend && up && fade > 0;
      m.progress.visible = seen && going && fade > 0;
      if (m.progress.visible) {
        const share = Math.min(1, Math.max(0, b.progress / BUILD_TIME));
        m.progress.geometry.setDrawRange(0, Math.max(1, Math.round(share * PROGRESS_SEGS)) * 6);
      }
      if (faded) {
        (m.rest.material as THREE.MeshBasicMaterial).opacity = REST_OPACITY * fade;
        (m.progress.material as THREE.MeshBasicMaterial).opacity = PROGRESS_OPACITY * fade;
      }
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const m = this.list[i]!;
      if (m.pass !== pass) this.drop(m);
    }
  }

  private make(c: CampRec): CampMesh {
    const map = this.world.map;
    const col = this.ownerColor[c.owner] ?? NEUTRAL_COLOR;
    const rest = new THREE.Mesh(ringGeometry(map, c.x, c.z, SIEGE_CAMP.radius, REST_W, DASHES, DASH_FILL), ringMaterial(col, REST_OPACITY * this.fade));
    rest.name = 'camp-rest-ring';
    rest.renderOrder = 2;
    const progress = new THREE.Mesh(ringGeometry(map, c.x, c.z, PROGRESS_R, PROGRESS_W, PROGRESS_SEGS, 1), ringMaterial(0xf0d080, PROGRESS_OPACITY * this.fade));
    progress.name = 'camp-progress-ring';
    progress.renderOrder = 3;
    rest.visible = false;
    progress.visible = false;
    this.group.add(rest, progress);
    const m: CampMesh = { rec: c, rest, progress, pass: this.pass };
    this.byBuilding.set(c.b.id, m);
    this.list.push(m);
    return m;
  }

  private drop(m: CampMesh): void {
    this.group.remove(m.rest, m.progress);
    for (const mesh of [m.rest, m.progress]) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    if (this.byBuilding.get(m.rec.b.id) === m) this.byBuilding.delete(m.rec.b.id);
    const i = this.list.indexOf(m);
    if (i >= 0) this.list.splice(i, 1);
  }

  dispose(): void {
    for (let i = this.list.length - 1; i >= 0; i--) this.drop(this.list[i]!);
    this.group.removeFromParent();
  }
}
