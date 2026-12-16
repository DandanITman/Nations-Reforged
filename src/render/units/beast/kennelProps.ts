// Kennel props (play-test round 5, sim/guards): a small pen by a walled city's Town Hall where its
// guard animals live. England: a timber kennel with a fenced run. Egypt: a mudbrick lion pen with a
// bronze grille and a palm shade. Japan: a raised plank hut with a dark roof and a fence. Rome: the
// Molossian Kennel, a stuccoed hut under a terracotta tile roof with a red door cloth and a bronze
// plaque, a stone trough and a low stone-walled run. A pennant in the owner's colour flies over each.
// A handful exist at most, so each is a small group of meshes.

import { fromKits, nationKit } from '../../../data/nations';
import * as THREE from 'three';
import type { NationId } from '../../../data/nations';
import { kennels } from '../../../sim/guards';
import { surfaceAt } from '../../../sim/map/heightfield';
import type { World } from '../../../sim/World';
import { box, cone, cyl, slab } from '../visuals/shapes';

type Part = [color: number, geo: THREE.BufferGeometry];

const TIMBER = 0x6e4c2e;
const PLANK = 0x8a6440;
const DARK = 0x1a1410;
const STRAW = 0xb89a5a;
const MUD = 0xb08a5e;
const MUD_DARK = 0x8a6a46;
const BRONZE = 0x9a7838;
const PALM = 0x5a7a34;
const ROOF_JP = 0x3a3430;
const POLE = 0x4a3a2a;
const STUCCO = 0xd9cdb0;
const TILE = 0xa8532e;
const TILE_DARK = 0x8a3f22;
const STONE = 0xa29a88;
const STONE_DARK = 0x857d6c;
const WATER = 0x4a6a78;
const ROMAN_RED = 0x7d1a1a;
const ROMAN_BRONZE = 0xa8743a;

function fence(parts: Part[], w: number, d: number, z0: number, color: number): void {
  // Posts and two rails round a run of w by d in front of the hut (open at the hut side).
  const posts: [number, number][] = [];
  for (let i = 0; i <= 3; i++) {
    const x = -w / 2 + (w * i) / 3;
    posts.push([x, z0 + d]);
  }
  for (let i = 1; i <= 2; i++) {
    posts.push([-w / 2, z0 + (d * i) / 3], [w / 2, z0 + (d * i) / 3]);
  }
  for (const [x, z] of posts) parts.push([color, box(0.08, 0.8, 0.08, [x, 0.4, z])]);
  for (const y of [0.35, 0.68]) {
    parts.push([color, box(w, 0.05, 0.05, [0, y, z0 + d])]);
    parts.push([color, box(0.05, 0.05, d, [-w / 2, y, z0 + d / 2])]);
    parts.push([color, box(0.05, 0.05, d, [w / 2, y, z0 + d / 2])]);
  }
}

function england(): Part[] {
  const p: Part[] = [];
  p.push([PLANK, box(1.6, 1.0, 2.0, [0, 0.5, -0.6])]);
  // Gabled roof: two slabs.
  p.push([TIMBER, box(1.05, 0.08, 2.2, [-0.42, 1.25, -0.6], [0, 0, 32])]);
  p.push([TIMBER, box(1.05, 0.08, 2.2, [0.42, 1.25, -0.6], [0, 0, -32])]);
  p.push([PLANK, box(1.6, 0.5, 0.06, [0, 1.15, 0.38], [0, 0, 0])]);
  p.push([DARK, box(0.6, 0.7, 0.05, [0, 0.35, 0.41])]);
  fence(p, 2.6, 2.2, 0.42, TIMBER);
  p.push([TIMBER, box(0.12, 0.12, 0.3, [0.5, 0.06, 1.2])]);
  return p;
}

function egypt(): Part[] {
  const p: Part[] = [];
  // Low mudbrick walls round a square pen, a grille of bronze bars at the front.
  const w = 3.6;
  const d = 3.4;
  p.push([MUD, box(w, 1.2, 0.3, [0, 0.6, -d / 2])]);
  p.push([MUD, box(0.3, 1.2, d, [-w / 2, 0.6, 0])]);
  p.push([MUD, box(0.3, 1.2, d, [w / 2, 0.6, 0])]);
  p.push([MUD_DARK, box(w + 0.1, 0.12, 0.38, [0, 1.24, -d / 2])]);
  p.push([MUD, box(0.9, 1.2, 0.3, [-w / 2 + 0.45, 0.6, d / 2])]);
  p.push([MUD, box(0.9, 1.2, 0.3, [w / 2 - 0.45, 0.6, d / 2])]);
  for (let i = 0; i < 8; i++) p.push([BRONZE, cyl(0.03, 0.03, 1.3, 4, [-0.85 + (1.7 * i) / 7, 0.65, d / 2])]);
  p.push([BRONZE, box(1.8, 0.06, 0.06, [0, 1.25, d / 2])]);
  // Palm frond shade over the back half on four poles.
  for (const [x, z] of [
    [-1.4, -1.4],
    [1.4, -1.4],
    [-1.4, 0],
    [1.4, 0],
  ] as const) {
    p.push([POLE, cyl(0.05, 0.05, 1.9, 5, [x, 0.95, z])]);
  }
  p.push([PALM, box(3.1, 0.07, 1.8, [0, 1.92, -0.7], [-6, 0, 0])]);
  return p;
}

function japan(): Part[] {
  const p: Part[] = [];
  // A plank hut raised on short posts, a dark hipped roof, a step and a low bamboo fence.
  for (const [x, z] of [
    [-0.75, -1.5],
    [0.75, -1.5],
    [-0.75, 0.1],
    [0.75, 0.1],
  ] as const) {
    p.push([POLE, box(0.1, 0.3, 0.1, [x, 0.15, z])]);
  }
  p.push([PLANK, box(1.7, 0.9, 1.8, [0, 0.75, -0.7])]);
  p.push([ROOF_JP, cone(1.45, 0.75, 4, [0, 1.57, -0.7], [0, 45, 0], [1.0, 1, 1.05])]);
  p.push([DARK, box(0.55, 0.6, 0.05, [0, 0.62, 0.22])]);
  p.push([PLANK, box(0.7, 0.08, 0.35, [0, 0.12, 0.42])]);
  fence(p, 2.4, 2.0, 0.25, STRAW);
  return p;
}

function rome(): Part[] {
  const p: Part[] = [];
  // Stuccoed hut on a stone plinth, a low terracotta gable with imbrex ridges and a ridge tile.
  p.push([STONE_DARK, box(1.9, 0.16, 2.1, [0, 0.08, -0.65])]);
  p.push([STUCCO, box(1.7, 1.0, 1.9, [0, 0.66, -0.65])]);
  p.push([ROMAN_RED, box(1.72, 0.12, 1.92, [0, 0.22, -0.65])]);
  for (const s of [1, -1]) {
    p.push([TILE, box(1.08, 0.07, 2.2, [0.48 * s, 1.31, -0.65], [0, 0, -17 * s])]);
    for (let i = 0; i < 5; i++) {
      const t = 0.12 + i * 0.2;
      p.push([TILE_DARK, cyl(0.035, 0.035, 2.2, 4, [t * s, 1.5 - t * 0.306, -0.65], [90, 0, 0])]);
    }
  }
  p.push([TILE_DARK, cyl(0.07, 0.07, 2.24, 5, [0, 1.5, -0.65], [90, 0, 0])]);
  // Front gable in stucco, the dark doorway with a red cloth over its top half.
  const gable: [number, number][] = [
    [-0.85, 0],
    [0.85, 0],
    [0, 0.25],
  ];
  p.push([STUCCO, slab(gable, 0.05, [0, 1.16, 0.28])]);
  p.push([DARK, box(0.6, 0.72, 0.05, [0, 0.52, 0.31])]);
  p.push([ROMAN_RED, box(0.66, 0.3, 0.03, [0, 0.76, 0.35])]);
  p.push([STONE, box(0.8, 0.08, 0.1, [0, 0.92, 0.33])]);
  // Bronze plaque beside the door.
  p.push([ROMAN_BRONZE, box(0.36, 0.24, 0.03, [0.58, 0.72, 0.33])]);
  p.push([0x6a4a22, box(0.26, 0.04, 0.035, [0.58, 0.74, 0.335])]);
  // Run: a low stone wall round the yard in front, open toward the city, cope stones on top.
  const w = 2.8;
  const d = 2.3;
  const z0 = 0.36;
  p.push([STONE, box(0.22, 0.55, d, [-w / 2, 0.275, z0 + d / 2])]);
  p.push([STONE, box(0.22, 0.55, d, [w / 2, 0.275, z0 + d / 2])]);
  for (const s of [1, -1]) p.push([STONE, box(0.95, 0.55, 0.22, [s * (w / 2 - 0.47), 0.275, z0 + d])]);
  for (const x of [-w / 2, w / 2]) p.push([STONE_DARK, box(0.28, 0.06, d + 0.06, [x, 0.58, z0 + d / 2])]);
  for (const s of [1, -1]) {
    p.push([STONE_DARK, box(0.98, 0.06, 0.28, [s * (w / 2 - 0.47), 0.58, z0 + d])]);
    p.push([STONE_DARK, box(0.3, 0.8, 0.3, [s * (w / 2 - 0.95), 0.4, z0 + d])]);
  }
  // Stone water trough along the right wall, and a bone by the door.
  p.push([STONE, box(0.36, 0.3, 1.0, [w / 2 - 0.35, 0.15, z0 + 0.95])]);
  p.push([WATER, box(0.26, 0.02, 0.88, [w / 2 - 0.35, 0.28, z0 + 0.95])]);
  p.push([0xe8dcc0, box(0.04, 0.04, 0.24, [-0.45, 0.04, z0 + 0.5], [0, 30, 0])]);
  return p;
}

const BUILDERS: Record<NationId, () => Part[]> = fromKits<() => Part[]>({ england, egypt, japan, rome });

interface Prop {
  group: THREE.Group;
  flag: THREE.Mesh;
  nation: NationId;
  owner: number;
  seen: boolean;
  /** Sync count when its kennel was last in the list. */
  stamp: number;
}

export class KennelProps {
  private readonly scene: THREE.Scene;
  private readonly world: World;
  private readonly props = new Map<number, Prop>();
  private readonly materials = new Map<number, THREE.MeshStandardMaterial>();
  private readonly flagMats = new Map<number, THREE.MeshStandardMaterial>();
  private readonly geos = new Map<NationId, Part[]>();
  private readonly flagGeo = box(0.5, 0.32, 0.02, [0.27, 0, 0]);
  private readonly poleGeo = cyl(0.03, 0.03, 2.4, 5, [0, 1.2, 0]);
  private stamp = 0;

  constructor(scene: THREE.Scene, world: World) {
    this.scene = scene;
    this.world = world;
  }

  /**
   * Show the kennels the viewer has explored (`viewer` -1: all), in strategic zoom too (they are
   * small). `clock` waves the pennants.
   */
  sync(viewer: number, clock: number, strategicT: number): void {
    const world = this.world;
    const list = kennels(world);
    const stamp = ++this.stamp;
    for (const k of list) {
      const nation = nationKit(world.players[k.owner]?.nation ?? 'england');
      let prop = this.props.get(k.city);
      if (prop !== undefined && (prop.nation !== nation || prop.owner !== k.owner)) {
        this.drop(k.city);
        prop = undefined;
      }
      if (prop === undefined) prop = this.make(k.city, k.x, k.z, k.facing, nation, k.owner);
      if (!prop.seen && (viewer < 0 || world.vision.explored(viewer, k.x, k.z))) prop.seen = true;
      prop.group.visible = prop.seen && strategicT < 1;
      prop.flag.rotation.y = 0.35 * Math.sin(clock * 2 + k.city);
      prop.stamp = stamp;
    }
    // Kennels gone from the list (their city fell or was ruined) leave the scene.
    for (const [id, prop] of this.props) if (prop.stamp !== stamp) this.drop(id);
  }

  dispose(): void {
    for (const id of [...this.props.keys()]) this.drop(id);
    for (const parts of this.geos.values()) for (const [, g] of parts) g.dispose();
    this.geos.clear();
    for (const m of this.materials.values()) m.dispose();
    for (const m of this.flagMats.values()) m.dispose();
    this.flagGeo.dispose();
    this.poleGeo.dispose();
  }

  private material(color: number): THREE.MeshStandardMaterial {
    let m = this.materials.get(color);
    if (m === undefined) {
      m = new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true });
      this.materials.set(color, m);
    }
    return m;
  }

  private make(city: number, x: number, z: number, facing: number, nation: NationId, owner: number): Prop {
    let parts = this.geos.get(nation);
    if (parts === undefined) {
      parts = BUILDERS[nation]();
      this.geos.set(nation, parts);
    }
    const group = new THREE.Group();
    group.name = `kennel:${city}`;
    for (const [color, geo] of parts) {
      const mesh = new THREE.Mesh(geo, this.material(color));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    const pole = new THREE.Mesh(this.poleGeo, this.material(POLE));
    pole.position.set(nation === 'egypt' ? 1.5 : nation === 'rome' ? -1.08 : -0.9, 0, nation === 'egypt' ? -1.5 : -1.4);
    group.add(pole);
    const hex = this.world.players[owner]?.color ?? 0x888888;
    let fm = this.flagMats.get(hex);
    if (fm === undefined) {
      fm = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.8, side: THREE.DoubleSide });
      this.flagMats.set(hex, fm);
    }
    const flag = new THREE.Mesh(this.flagGeo, fm);
    flag.position.set(pole.position.x, 2.22, pole.position.z);
    group.add(flag);
    group.position.set(x, surfaceAt(this.world.map, x, z), z);
    group.rotation.y = facing;
    this.scene.add(group);
    const prop: Prop = { group, flag, nation, owner, seen: false, stamp: this.stamp };
    this.props.set(city, prop);
    return prop;
  }

  private drop(city: number): void {
    const prop = this.props.get(city);
    if (prop === undefined) return;
    this.scene.remove(prop.group);
    this.props.delete(city);
  }
}
