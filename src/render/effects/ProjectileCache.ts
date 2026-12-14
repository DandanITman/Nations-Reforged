// Remembers each projectile's latest flight direction and speed, and whether it is a javelin, so an
// 'impact' or 'shot' event can orient its effect even after the sim has removed the projectile. Fixed
// size, keyed by id.

import type { Projectile } from '../../sim/types';

/** Ids are handed out in order, so this many slots never collide while projectiles are in flight. */
const SIZE = 4096;
const MASK = SIZE - 1;

export class ProjectileCache {
  /** Result of the last successful `get`: unit direction and speed (m/s). */
  dirX = 0;
  dirY = 0;
  dirZ = 1;
  speed = 0;
  /** Whether it was a thrown javelin or pilum (round 10b). */
  javelin = false;

  private readonly ids = new Int32Array(SIZE).fill(-1);
  private readonly dx = new Float32Array(SIZE);
  private readonly dy = new Float32Array(SIZE);
  private readonly dz = new Float32Array(SIZE);
  private readonly sp = new Float32Array(SIZE);
  private readonly jav = new Uint8Array(SIZE);

  /** Record every projectile in flight. */
  update(projectiles: readonly Projectile[]): void {
    for (let i = 0; i < projectiles.length; i++) this.record(projectiles[i]!);
  }

  record(p: Projectile): void {
    const s = Math.sqrt(p.vx * p.vx + p.vy * p.vy + p.vz * p.vz);
    if (s < 1e-6) return;
    const k = p.id & MASK;
    this.ids[k] = p.id;
    this.dx[k] = p.vx / s;
    this.dy[k] = p.vy / s;
    this.dz[k] = p.vz / s;
    this.sp[k] = s;
    this.jav[k] = p.javelin === true ? 1 : 0;
  }

  /** Look up projectile `id`. Returns false when it was never seen. */
  get(id: number): boolean {
    const k = id & MASK;
    if (this.ids[k] !== id) return false;
    this.dirX = this.dx[k]!;
    this.dirY = this.dy[k]!;
    this.dirZ = this.dz[k]!;
    this.speed = this.sp[k]!;
    this.javelin = this.jav[k] === 1;
    return true;
  }
}
