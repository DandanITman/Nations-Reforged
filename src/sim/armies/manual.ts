// Hand-ordered army squads: a direct order from the player (move, formation drag,
// stop, attack, attack move, structure or field work attack, man the walls, Shift-queued or not) ends the
// army's standing order for the squads it names. Those squads are marked here and the brain keeps off them
// (ctx.commandable). When every member but the general is marked, the army's order becomes None: it stands
// idle where the squads end up. A new army order (commands.ts giveOrder) takes the marked squads back at
// once (their Shift queue and attack move sweep end; the ARMY.overrideHold wait is skipped). A squad that
// leaves the army loses its mark.
// The marks live beside the world in a WeakMap; a replay makes them again from the recorded commands,
// so saves need nothing new. The AI gives its army squads no squad orders but the attack move on a
// thieves' camp (ai/military/thieves.ts), so nearly only players mark.

import type { Command, Squad } from '../types';
import type { World } from '../World';
import { leaveAreaGroups } from './groups';
import { setOrder } from './members';

interface Marks {
  /** Squad id to the army it was hand-ordered out of. */
  manual: Map<number, number>;
  /** Squad id to the sim time its army took it back with a new order. */
  taken: Map<number, number>;
}

const states = new WeakMap<World, Marks>();

function marksOf(world: World): Marks {
  let m = states.get(world);
  if (m === undefined) {
    m = { manual: new Map(), taken: new Map() };
    states.set(world, m);
  }
  return m;
}

/**
 * Squad orders that end the army's standing order for the squads they name. Not 'digIn': the army's own
 * Dig In order issues it for its squads (orders/field.ts), so it must not end that order.
 */
export const ENDS_ARMY_ORDER: ReadonlySet<string> = new Set(['move', 'stop', 'attackMove', 'attack', 'attackBuilding', 'attackFieldwork', 'manWall']);

/** True when the squad was hand-ordered out of its current army's order. */
export function isManual(world: World, sq: Squad): boolean {
  const m = states.get(world);
  return m !== undefined && m.manual.size > 0 && sq.army >= 0 && m.manual.get(sq.id) === sq.army;
}

/** True when a new army order took the squad back after its last hand order (the override wait is skipped). */
export function takenBack(world: World, sq: Squad): boolean {
  const m = states.get(world);
  if (m === undefined || m.taken.size === 0) return false;
  const t = m.taken.get(sq.id);
  return t !== undefined && t >= sq.manualAt;
}

/**
 * A new order for the army: its hand-ordered squads follow it again from now on. Their Shift queues and
 * attack move sweeps end (both would keep the brain off them).
 */
export function takeBack(world: World, army: number): void {
  const m = states.get(world);
  if (m === undefined || m.manual.size === 0) return;
  for (const [id, a] of m.manual) {
    if (a !== army) continue;
    m.manual.delete(id);
    const sq = world.getSquad(id);
    if (sq === undefined || sq.destroyed || sq.army !== army) continue;
    m.taken.set(id, world.time);
    sq.queue.length = 0;
    if (sq.order.sweep !== undefined) delete sq.order.sweep;
  }
}

/** Forget one squad's mark (it leaves the army, retreats, or joins one afresh). */
export function clearSquadManual(world: World, id: number): void {
  const m = states.get(world);
  if (m === undefined) return;
  m.manual.delete(id);
  m.taken.delete(id);
}

/** Drop marks of squads that are gone or no longer in the army they were marked for. */
export function pruneManual(world: World): void {
  const m = states.get(world);
  if (m === undefined) return;
  if (m.manual.size > 0) {
    for (const [id, a] of m.manual) {
      const sq = world.getSquad(id);
      if (sq === undefined || sq.destroyed || sq.army !== a) m.manual.delete(id);
    }
  }
  if (m.taken.size > 0) {
    for (const [id, t] of m.taken) {
      const sq = world.getSquad(id);
      if (sq === undefined || sq.destroyed || sq.army < 0 || sq.manualAt > t) m.taken.delete(id);
    }
  }
}

/** Members that count for "the whole army": living, not sheltered, not the general (he follows anyway). */
const counts = (sq: Squad | undefined): sq is Squad => sq !== undefined && !sq.destroyed && sq.garrison < 0 && sq.type.special !== 'general';

/** Squads of `squads` the command really orders (an attack move leaves supply wagons alone). */
const takes = (cmd: Command, sq: Squad): boolean => cmd.kind !== 'attackMove' || sq.type.role === 'military';

/**
 * World calls this for a direct squad order before it applies (`squads` as resolved, guards taken out).
 * Every named army squad is marked; an army left with no unmarked member but its general goes to None.
 */
export function endArmyOrders(world: World, squads: readonly Squad[], cmd: Command): void {
  if (!ENDS_ARMY_ORDER.has(cmd.kind)) return;
  // It also ends an Attack Area of squads outside armies (groups.ts).
  leaveAreaGroups(world, squads.filter((sq) => takes(cmd, sq)));
  let marks: Marks | null = null;
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    if (sq.army < 0 || !takes(cmd, sq)) continue;
    const a = world.getArmy(sq.army);
    if (a === undefined || a.order.kind === 'retreat') continue;
    marks ??= marksOf(world);
    marks.manual.set(sq.id, a.id);
    marks.taken.delete(sq.id);
  }
  if (marks === null) return;
  // Each army named: is any member still on its order? (An army set to None is skipped after.)
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    if (sq.army < 0 || !takes(cmd, sq)) continue;
    const a = world.getArmy(sq.army);
    if (a === undefined || a.order.kind === 'none' || a.order.kind === 'retreat') continue;
    let whole = true;
    let any = false;
    for (let k = 0; k < a.squads.length && whole; k++) {
      const m = world.getSquad(a.squads[k]!);
      if (!counts(m)) continue;
      any = true;
      if (marks.manual.get(m.id) !== a.id) whole = false;
    }
    // An army of a lone general: the general named is the whole army.
    if (!any) whole = sq.id === a.general;
    if (whole) setOrder(world, a, { kind: 'none' });
  }
}
