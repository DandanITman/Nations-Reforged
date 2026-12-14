// Right click on an enemy field work (docs/TECH.md sections 24.4 and 30): siege engines that shoot and field
// guns fire on the work under the click. The pick reads only what the human sees (fog of war, TECH 24.5).
// Plain functions over sim data, no DOM, so they are easy to test.
//
// The order itself goes through a Command like every other (TECH 3). sim/types has no field work attack
// command yet (contract request: `{ kind: 'attackFieldwork'; squadIds; target }`, routed by World to
// sim/combat `orderAttackFieldwork`) through the attackFieldwork command.

import { rectDistance } from '../sim/cities/geometry';
import { hostile } from '../sim/cities/sides';
import type { Command, Fieldwork, Squad } from '../sim/types';
import type { World } from '../sim/World';

/** A click within this distance (m) of a work's footprint picks it (works are low and thin). */
export const FIELDWORK_PICK_PAD = 1.5;

/** True for squads that can fire on field works: siege engines that shoot and field guns (not rams or ladders). */
export function shootsWorks(sq: Squad): boolean {
  const g = sq.type.gun;
  return g !== null && g !== 'ram' && g !== 'ladder';
}

/** True when any squad of the list can fire on field works. */
export function anyShootsWorks(squads: readonly Squad[]): boolean {
  for (let i = 0; i < squads.length; i++) if (shootsWorks(squads[i]!)) return true;
  return false;
}

/** `viewer` sees some of the work now: its middle or a footprint corner (works are not remembered like buildings). */
export function fieldworkSeen(world: World, viewer: number, f: Fieldwork): boolean {
  const v = world.vision;
  if (v.visible(viewer, f.x, f.z)) return true;
  const c = Math.cos(f.rot);
  const s = Math.sin(f.rot);
  const hw = f.w * 0.5;
  const hd = f.d * 0.5;
  for (let i = 0; i < 4; i++) {
    const lx = i & 1 ? hw : -hw;
    const lz = i & 2 ? hd : -hd;
    if (v.visible(viewer, f.x + lx * c + lz * s, f.z - lx * s + lz * c)) return true;
  }
  return false;
}

/**
 * The standing (built or being built) field work of a side hostile to `viewer` whose footprint, grown by
 * `pad`, holds the ground point (x, z) and that `viewer` sees, nearest first; null when there is none.
 */
export function enemyFieldworkAt(world: World, viewer: number, x: number, z: number, pad = FIELDWORK_PICK_PAD): Fieldwork | null {
  const works = world.fieldworks;
  let best: Fieldwork | null = null;
  let bestD = Infinity;
  for (let i = 0; i < works.length; i++) {
    const f = works[i]!;
    if (f.state === 'razed') continue;
    const hw = f.w * 0.5 + pad;
    const hd = f.d * 0.5 + pad;
    const dx = x - f.x;
    const dz = z - f.z;
    if (dx * dx + dz * dz > hw * hw + hd * hd) continue;
    const d = rectDistance(x, z, f.x, f.z, f.w * 0.5, f.d * 0.5, f.rot);
    if (d > pad || d >= bestD) continue;
    if (!hostile(world, viewer, f.owner) || !fieldworkSeen(world, viewer, f)) continue;
    best = f;
    bestD = d;
  }
  return best;
}

/**
 * The order sending `squadIds` (engines and field guns) to fire on field work `target`, or null while the
 * sim takes no such command (see the note at the top of this file).
 */
export function attackFieldworkCommand(squadIds: number[], target: number): Command | null {
  return { kind: 'attackFieldwork', squadIds, fieldwork: target };
}

/** True when right clicks on enemy works give orders (the cursor shows the attack crosshair over them). */
export const FIELDWORK_ORDERS: boolean = attackFieldworkCommand([], -1) !== null;
