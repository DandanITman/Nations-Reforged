// Marks on the ground (play-test round 8): craters where round shot and siege stones struck, gouges
// where a ball skipped, scorch where fire pots burst, and the blast mark in front of a gun. They stay a
// few minutes and fade; the oldest is replaced when the pool is full. Also the soft shadow blob under
// each ball and siege stone in flight, so the eye can follow it to where it lands. Both draw through
// GroundDecals (one draw call each), following the heightfield; the sim heightfield and nav are not
// changed. No allocations per frame.

import type * as THREE from 'three';
import { bridgeAt, terrainAt } from '../../sim/map/heightfield';
import { TerrainKind } from '../../sim/map/types';
import type { Projectile } from '../../sim/types';
import type { World } from '../../sim/World';
import { GroundDecals } from './GroundDecals';
import { idHash } from './math';
import { ballRadius } from './RoundShot';

/** Marks at once, how long one stays at full strength, and how long it then takes to fade (s). */
export const CRATER_CAP = 120;
export const CRATER_HOLD = 200;
export const CRATER_FADE = 60;
/** Gun blast marks fade sooner. */
const MUZZLE_HOLD = 60;
/** Seconds between fade updates (the fade is slow: no need to rewrite every frame). */
const FADE_EVERY = 0.5;
/** Shadow blobs at once (balls and stones in flight), and the height (m) above which none shows. */
export const SHADOW_CAP = 48;
const SHADOW_TOP = 90;

/** Mark kinds. */
export const MARK_CRATER = 0;
export const MARK_GOUGE = 1;
export const MARK_SCORCH = 2;
export const MARK_MUZZLE = 3;

/** Inner and outer colour (linear) and alpha per kind, and how ragged the edge is. */
const LOOK: readonly (readonly number[])[] = [
  // Crater: dark churned earth in the middle, a ring of thrown soil round it.
  [0.05, 0.035, 0.022, 0.78, 0.17, 0.12, 0.07, 0.42, 0.28],
  // Gouge: a skid of torn turf.
  [0.07, 0.05, 0.03, 0.62, 0.18, 0.13, 0.08, 0.32, 0.22],
  // Scorch: black burn, sooty edge.
  [0.02, 0.018, 0.016, 0.72, 0.07, 0.06, 0.05, 0.38, 0.3],
  // Gun blast: grass flattened and singed in front of the muzzle.
  [0.12, 0.1, 0.06, 0.32, 0.2, 0.17, 0.1, 0.22, 0.35],
];

export class Craters {
  count = 0;
  readonly decals: GroundDecals;
  private readonly born = new Float64Array(CRATER_CAP);
  private readonly hold = new Float32Array(CRATER_CAP);
  /** Last fade written per slot (1 full, 0 gone). */
  private readonly shown = new Float32Array(CRATER_CAP);
  private next = 0;
  private serial = 0;
  private clock = 0;
  private fadeAt = 0;

  constructor(
    scene: THREE.Scene,
    private readonly world: World,
  ) {
    this.decals = new GroundDecals(scene, CRATER_CAP, world.map, 1);
  }

  /**
   * A mark of `kind` at (x, z), `r` m in radius; a gouge stretches along the unit direction (hx, hz).
   * Nothing on water or a bridge deck.
   */
  add(kind: number, x: number, z: number, r: number, hx: number, hz: number): void {
    if (this.wet(x, z)) return;
    const i = this.next;
    this.next = (i + 1) % CRATER_CAP;
    if (this.count < CRATER_CAP) this.count++;
    const s = this.serial++;
    const l = LOOK[kind]!;
    const stretch = kind === MARK_GOUGE ? 1.9 : kind === MARK_MUZZLE ? 1.5 : 1 + 0.15 * idHash(s, 5);
    let dx = hx;
    let dz = hz;
    if (dx * dx + dz * dz < 1e-6 || kind === MARK_CRATER || kind === MARK_SCORCH) {
      // Round marks: a random turn so no two line up.
      const a = idHash(s, 6) * Math.PI * 2;
      dx = Math.cos(a);
      dz = Math.sin(a);
    }
    this.decals.write(i, x, z, r, stretch, dx, dz, idHash(s, 7), l[8]!, l[0]!, l[1]!, l[2]!, l[3]!, l[4]!, l[5]!, l[6]!, l[7]!);
    this.born[i] = this.clock;
    this.hold[i] = kind === MARK_MUZZLE ? MUZZLE_HOLD : CRATER_HOLD;
    this.shown[i] = 1;
  }

  /** Fade share (1 full, 0 gone) of slot `i` (tests). */
  strength(i: number): number {
    return this.shown[i]!;
  }

  update(dt: number): void {
    this.clock += dt;
    if (this.clock < this.fadeAt) return;
    this.fadeAt = this.clock + FADE_EVERY;
    for (let i = 0; i < this.count; i++) {
      const was = this.shown[i]!;
      if (was <= 0) continue;
      const age = this.clock - this.born[i]! - this.hold[i]!;
      if (age <= 0) continue;
      const k = Math.max(0, 1 - age / CRATER_FADE);
      this.shown[i] = k;
      this.decals.fade(i, k);
    }
  }

  write(visible: boolean): void {
    this.decals.commit(this.count, visible);
  }

  clear(): void {
    for (let i = 0; i < this.count; i++) this.decals.clear(i);
    this.count = 0;
    this.next = 0;
  }

  dispose(): void {
    this.decals.dispose();
  }

  /** Water or a bridge deck (the mark would lie on the river bed under it). */
  private wet(x: number, z: number): boolean {
    const map = this.world.map;
    if (map.bridges.length > 0 && bridgeAt(map, x, z) !== null) return true;
    const k = terrainAt(map, x, z);
    return k === TerrainKind.Shallow || k === TerrainKind.Deep;
  }
}

/** The soft blob under each round shot and siege stone in flight: wider and fainter the higher it flies. */
export class ShotShadows {
  readonly decals: GroundDecals;

  constructor(
    scene: THREE.Scene,
    private readonly world: World,
  ) {
    this.decals = new GroundDecals(scene, SHADOW_CAP, world.map, 1);
  }

  /** Write a blob under every visible ball and stone. `stoneR(id)` gives a stone's radius. `mask` hides the fogged. */
  write(
    projectiles: readonly Projectile[],
    alpha: number,
    camX: number,
    camY: number,
    camZ: number,
    stoneR: (id: number) => number,
    visible: boolean,
    mask: Uint8Array | null,
  ): number {
    if (!visible) {
      this.decals.commit(0, false);
      return 0;
    }
    const world = this.world;
    let n = 0;
    for (let p = 0; p < projectiles.length && n < SHADOW_CAP; p++) {
      const pr = projectiles[p]!;
      if (pr.kind !== 'roundshot' && pr.kind !== 'stone') continue;
      if (mask !== null && mask[p] === 0) continue;
      const x = pr.px + (pr.x - pr.px) * alpha;
      const y = pr.py + (pr.y - pr.py) * alpha;
      const z = pr.pz + (pr.z - pr.pz) * alpha;
      const gy = world.surfaceY(x, z);
      const h = y - gy;
      if (h > SHADOW_TOP || h < -0.5) continue;
      const base = pr.kind === 'roundshot' ? Math.max(0.2, ballRadius(x - camX, y - camY, z - camZ) * 1.5) : stoneR(pr.id) * 1.7;
      const up = Math.max(0, h);
      const r = base * (1 + up * 0.025);
      const a = 0.55 / (1 + up * 0.07);
      this.decals.write(n, x, z, r, 1, 1, 0, 0, 0, 0.02, 0.02, 0.025, a, 0.02, 0.02, 0.025, a * 0.35);
      n++;
    }
    this.decals.commit(n, n > 0);
    return n;
  }

  dispose(): void {
    this.decals.dispose();
  }
}
