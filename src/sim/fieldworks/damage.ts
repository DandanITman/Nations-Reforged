// Damage to field works (docs/TECH.md section 24.4): works are not Buildings, so siege fire reaches
// them through this small path. Round shot, bolts, stones and fire pots take integrity by the work's
// material (combat's damage table), charging horse wears anti-cavalry works down. Every hit pushes
// `fieldworkHit` (TECH 30); at 0 the work is razed: it frees its nav cells, pushes `fieldworkRazed` and
// lingers as debris for a while.

import type { Fieldwork, StructureHitCause } from '../types';
import type { World } from '../World';
import { atPeace } from '../peace';
import { freeWork } from './footprint';
import { fieldStateOf } from './state';
import { FIELDWORK_HEIGHT, SITE_TOP } from './tuning';
import { FIELDWORKS } from '../../data/fieldworks';

/** Height of a work's top above its ground (m); sites rise with progress. */
export function fieldworkTop(f: Fieldwork): number {
  const full = FIELDWORK_HEIGHT[f.kind];
  if (f.state !== 'site') return full;
  const t = FIELDWORKS[f.kind].buildTime;
  const k = t > 0 ? f.progress / t : 1;
  return full * Math.max(SITE_TOP, Math.min(1, k));
}

/**
 * Take `amount` integrity off a standing work (site or finished) and push `fieldworkHit` with the hit's
 * cause and point (by default the middle of the work; charging horse counts as 'melee'). At 0 it is
 * razed. Returns true when this hit razed it.
 */
export function damageFieldwork(
  world: World,
  f: Fieldwork,
  amount: number,
  cause: StructureHitCause = 'melee',
  x = f.x,
  y = Number.NaN,
  z = f.z,
): boolean {
  if (atPeace(world) || f.state === 'razed' || !(amount > 0)) return false;
  f.integrity = Math.max(0, f.integrity - amount);
  const hy = y === y ? y : world.groundY(f.x, f.z) + fieldworkTop(f) * 0.5;
  world.events.push({ kind: 'fieldworkHit', fieldwork: f.id, owner: f.owner, cause, damage: amount, x, y: hy, z }, world.tick);
  if (f.integrity > 0) return false;
  razeFieldwork(world, f);
  return true;
}

/** Raze a work: it stops covering and blocking, and stays as debris for RAZED_LINGER seconds. */
export function razeFieldwork(world: World, f: Fieldwork): void {
  if (f.state === 'razed') return;
  f.state = 'razed';
  f.integrity = 0;
  freeWork(world, f.id);
  const st = fieldStateOf(world);
  st.razedAt.set(f.id, world.time);
  st.workedAt.delete(f.id);
  world.events.push({ kind: 'fieldworkRazed', fieldwork: f.id, owner: f.owner, x: f.x, z: f.z }, world.tick);
}

/** Take a work out of the world now (debris cleared, or a site given up). */
export function dropFieldwork(world: World, id: number): void {
  freeWork(world, id);
  const st = fieldStateOf(world);
  st.razedAt.delete(id);
  st.workedAt.delete(id);
  world.removeFieldwork(id);
}
