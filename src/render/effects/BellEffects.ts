// What a rung Last Bell looks like (play-test round 17, sim/capture/lastBell.ts): a flourish and a ring of
// light at the hall for every nation, and then its own: mud over the cut dykes, a ring of Greek Fire, the
// musician of the empty fort, smoke where men vanish, dust under what rushes out. The men, stones and
// elephants are the sim's and are drawn as such.

import * as THREE from 'three';
import { AVALANCHE, FIRE_RING, MUD, SMOKE_AWAY } from '../../data/lastBell';
import type { Rng } from '../../core/rng';
import type { SimEvent } from '../../sim/types';
import type { World } from '../../sim/World';
import { FRAME_TWINKLE } from './atlas';
import type { ArmyEffects } from './ArmyEffects';
import type { Emitters } from './Fires';
import { GroundDecals } from './GroundDecals';
import { puff } from './recipes';

type Bell = Extract<SimEvent, { kind: 'lastBell' }>;

/** Patches of mud under one flood, and seconds it takes to come and to dry. */
const PATCHES = 44;
const MUD_IN = 2;
const MUD_OUT = 5;
/** Fire patches round the hall. */
const FIRES = 26;
/** Notes a second from the musician. */
const NOTES = 5;
const NOTE = puff({ life: 3.2, lifeJitter: 0.3, size0: 0.55, size1: 0.3, alpha: 1, r: 2.6, g: 2, b: 0.8, drag: 0.4, lift: 0.5, wind: 0.5, fadeIn: 0.1, fadePow: 1.2, frame: FRAME_TWINKLE, spin: 1 });

const GOLDEN = 2.399963;

export class BellEffects {
  private mud: GroundDecals | null = null;
  private flood: Bell | null = null;
  private player: THREE.Group | null = null;
  private song: Bell | null = null;
  private notes = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly world: World,
    private readonly rng: Rng,
    private readonly army: ArmyEffects,
    private readonly emitters: Emitters,
  ) {}

  handle(e: Bell): void {
    const r = this.army.recipes;
    r.rally(e.owner, e.x, e.z);
    r.inspire(e.x, e.z, 34);
    if (e.nation === 'egypt') this.pour(e);
    else if (e.nation === 'byzantines') this.ring(e);
    else if (e.nation === 'chinese') this.seat(e);
    else if (e.nation === 'haudenosaunee') for (let i = 0; i < 5; i++) r.smokeBomb(e.x + Math.sin(i * GOLDEN) * 20, e.z + Math.cos(i * GOLDEN) * 20, 13, SMOKE_AWAY.hide * 0.6);
    else if (e.nation === 'inca') for (let i = 0; i < AVALANCHE.waves; i++) this.stamp(e, 8);
    else if (e.nation === 'khmer' || e.nation === 'mongols') this.stamp(e, 10);
  }

  /** Dust on all sides of the hall, `d` m out. */
  private stamp(e: Bell, d: number): void {
    for (let i = 0; i < 6; i++) {
      const a = ((i + this.rng.next()) / 6) * Math.PI * 2;
      this.army.recipes.marchCast(e.x + Math.sin(a) * d, e.z + Math.cos(a) * d);
    }
  }

  private pour(e: Bell): void {
    const mud = (this.mud ??= new GroundDecals(this.scene, PATCHES, this.world.map, 1));
    this.flood = e;
    for (let i = 0; i < PATCHES; i++) {
      const a = i * GOLDEN;
      const d = Math.sqrt((i + 0.5) / PATCHES) * MUD.radius;
      const wet = 0.7 + this.rng.next() * 0.5;
      mud.write(i, e.x + Math.sin(a) * d, e.z + Math.cos(a) * d, 5 + this.rng.next() * 3, 1.3, Math.sin(a), Math.cos(a), this.rng.next(), 0.3,
        0.06 * wet, 0.05 * wet, 0.035 * wet, 0.72, 0.1, 0.07, 0.04, 0.6);
    }
  }

  private ring(e: Bell): void {
    const life = e.until - this.world.time;
    for (let i = 0; i < FIRES; i++) {
      const a = (i / FIRES) * Math.PI * 2;
      const d = FIRE_RING.inner + (FIRE_RING.outer - FIRE_RING.inner) * (i % 2 === 0 ? 0.25 : 0.7);
      this.emitters.fire(e.x + Math.sin(a) * d, e.z + Math.cos(a) * d, 2.4, life, 1);
    }
  }

  /** The man with the zither, before the hall's door on a low platform. */
  private seat(e: Bell): void {
    this.leave();
    const hall = this.world.getBuilding(this.world.getCity(e.city)?.townHall ?? -1);
    const rot = hall?.rot ?? 0;
    const x = e.x + Math.sin(rot) * 9.5;
    const z = e.z + Math.cos(rot) * 9.5;
    const g = (this.player = musician());
    g.position.set(x, this.world.surfaceY(x, z), z);
    g.rotation.y = rot;
    this.scene.add(g);
    this.song = e;
  }

  private leave(): void {
    this.song = null;
    this.player?.removeFromParent();
    this.player?.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        (o.geometry as THREE.BufferGeometry).dispose();
        (o.material as THREE.Material).dispose();
      }
    });
    this.player = null;
  }

  update(dt: number): void {
    const time = this.world.time;
    const f = this.flood;
    if (f !== null) {
      const k = Math.min(1, (time - (f.until - MUD.time)) / MUD_IN, (f.until + MUD_OUT - time) / MUD_OUT);
      for (let i = 0; i < PATCHES; i++) this.mud!.fade(i, Math.max(0, k));
      this.mud!.commit(PATCHES, k > 0);
      if (time > f.until + MUD_OUT) this.flood = null;
    }
    const g = this.player;
    if (this.song === null || g === null) return;
    if (time >= this.song.until) {
      this.leave();
      return;
    }
    this.notes += dt * NOTES;
    for (; this.notes >= 1; this.notes--) {
      const y = g.position.y;
      this.army.glow.emit(NOTE, g.position.x + this.rng.next() - 0.5, y + 2.4, g.position.z + this.rng.next() - 0.5, (this.rng.next() - 0.5) * 1.5, 1.1, (this.rng.next() - 0.5) * 1.5, -1e9);
    }
  }

  dispose(): void {
    this.leave();
    this.mud?.dispose();
  }
}

/** A seated man in a pale robe and a black cap, a zither on the low table before him. */
function musician(): THREE.Group {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, color: number, x: number, y: number, z: number, rx = 0): void => {
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.85 }));
    m.position.set(x, y, z);
    m.rotation.x = rx;
    m.castShadow = true;
    g.add(m);
  };
  add(new THREE.BoxGeometry(3.2, 0.9, 2.8), 0x6b3a24, 0, 0.45, 0);
  add(new THREE.BoxGeometry(2.8, 0.06, 2.4), 0xa3212a, 0, 0.93, 0);
  add(new THREE.CylinderGeometry(0.24, 0.62, 0.95, 12), 0xeee6d2, 0, 1.42, -0.35);
  add(new THREE.CylinderGeometry(0.1, 0.13, 0.62, 8), 0xeee6d2, -0.34, 1.62, -0.02, 1.15);
  add(new THREE.CylinderGeometry(0.1, 0.13, 0.62, 8), 0xeee6d2, 0.34, 1.62, -0.02, 1.15);
  add(new THREE.SphereGeometry(0.17, 12, 10), 0xd6a67c, 0, 2.07, -0.33);
  add(new THREE.CylinderGeometry(0.15, 0.18, 0.17, 10), 0x17151a, 0, 2.24, -0.35);
  add(new THREE.BoxGeometry(1.7, 0.4, 0.4), 0x3c2015, 0, 1.15, 0.42);
  add(new THREE.BoxGeometry(1.6, 0.08, 0.3), 0xb98242, 0, 1.4, 0.42);
  return g;
}
