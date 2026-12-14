// Traps for input and UI (docs/TECH.md sections 23.3 and 23.4): which traps a player sees, picking an own
// step trap under the cursor, and the gate or tower a gate or tower trap goes on. Plain functions, no DOM.

import { getTrap, type TrapTrigger } from '../data/traps';
import type { Building, Trap } from '../sim/types';
import type { World } from '../sim/World';

/** A trap marker picks within its radius times TRAP_PICK_SCALE, kept between these sizes (m). */
export const TRAP_PICK_MIN = 1.5;
export const TRAP_PICK_MAX = 3.5;
const TRAP_PICK_SCALE = 0.6;

/** True when `viewer` may see the trap: its owner, or a player it was revealed to (TECH 23.3). */
export function trapVisible(t: Trap, viewer: number): boolean {
  return t.owner === viewer || (viewer >= 0 && viewer < 31 && (t.seenBy & (1 << viewer)) !== 0);
}

/** Click radius around a trap marker (m). */
export function trapPickRadius(type: string): number {
  const def = getTrap(type);
  const r = def ? def.radius * TRAP_PICK_SCALE : TRAP_PICK_MIN;
  return Math.min(TRAP_PICK_MAX, Math.max(TRAP_PICK_MIN, r));
}

/**
 * `player`'s step trap whose marker holds the ground point (x, z), the nearest one where markers overlap,
 * or null. Gate and tower traps sit on their host; the host's card lists them.
 */
export function trapAt(world: World, player: number, x: number, z: number): Trap | null {
  let best: Trap | null = null;
  let bestD2 = Infinity;
  const list = world.traps;
  for (let i = 0; i < list.length; i++) {
    const t = list[i]!;
    if (t.owner !== player || t.host >= 0) continue;
    const dx = t.x - x;
    const dz = t.z - z;
    const d2 = dx * dx + dz * dz;
    const r = trapPickRadius(t.type);
    if (d2 <= r * r && d2 < bestD2) {
      bestD2 = d2;
      best = t;
    }
  }
  return best;
}

/** True when `b` can take a `trigger` trap for `player`: an own finished gate (gate traps) or tower (tower traps). */
export function canHostTrap(b: Building, player: number, trigger: TrapTrigger): boolean {
  if (b.owner !== player || b.state !== 'done') return false;
  return (trigger === 'gate' && b.type === 'gate') || (trigger === 'tower' && b.type === 'tower');
}

/** The host id for a `trigger` trap with building `b` under the cursor, or -1 (step traps never have one). */
export function trapHostFor(b: Building | null, player: number, trigger: TrapTrigger): number {
  if (trigger === 'step' || b === null) return -1;
  return canHostTrap(b, player, trigger) ? b.id : -1;
}

/** Cursor note while a gate or tower trap has no host under the cursor ('' for step traps). */
export function hostHint(trigger: TrapTrigger): string {
  if (trigger === 'gate') return 'Put it on one of your finished gates';
  if (trigger === 'tower') return 'Put it on one of your finished towers';
  return '';
}

/** Traps hosted on building `id`, into `out` (cleared first). */
export function trapsOn(world: World, id: number, out: Trap[]): Trap[] {
  out.length = 0;
  const list = world.traps;
  for (let i = 0; i < list.length; i++) if (list[i]!.host === id) out.push(list[i]!);
  return out;
}

/** Number of `player`'s traps. */
export function trapCount(world: World, player: number): number {
  let n = 0;
  const list = world.traps;
  for (let i = 0; i < list.length; i++) if (list[i]!.owner === player) n++;
  return n;
}
