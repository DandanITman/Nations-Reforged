// Auto Scout for single scouts (docs/TECH.md section 32, scouts). The player switches it on with the
// setAutoScout command; brain.ts then drives the scout. Any direct order to the scout turns it off.

import { releaseCombat } from '../combat';
import { dropTask } from '../objectives';
import type { Command, Squad } from '../types';
import { orderStop } from '../units/orders';
import type { World } from '../World';
import { recOf, scoutsOf } from './state';

export { stepScouts } from './brain';

/** Squad orders that turn Auto Scout off for the squads they name. */
export const AUTO_SCOUT_CLEARS: ReadonlySet<string> = new Set([
  'move',
  'attackMove',
  'stop',
  'attack',
  'attackBuilding',
  'attackFieldwork',
  'exploreRuin',
  'disarmTrap',
  'digIn',
  'work',
  'build',
  'workRare',
  'pickRelic',
  'houseRelic',
  'retreat',
]);

/** True when the command is a squad order that turns Auto Scout off. */
export function clearsAutoScout(cmd: Command): cmd is Extract<Command, { squadIds: number[] }> {
  return AUTO_SCOUT_CLEARS.has(cmd.kind) && 'squadIds' in cmd;
}

/** Turn Auto Scout off for the squads (the new order takes over; the brain's ruin task ends). */
export function clearAutoScout(world: World, ids: readonly number[]): void {
  const st = scoutsOf(world);
  for (const id of ids) {
    const sq = world.getSquad(id);
    if (sq === undefined || !sq.autoScout) continue;
    sq.autoScout = false;
    if (st.recs.get(id)?.mode === 'ruin') dropTask(world, id);
    st.recs.delete(id);
  }
}

/** setAutoScout: on starts the brain for each scout listed; off halts it where it stands, like Stop. */
export function applyScoutCommand(world: World, cmd: Extract<Command, { kind: 'setAutoScout' }>): void {
  const st = scoutsOf(world);
  const seen: Squad[] = [];
  let scouts = 0;
  for (const id of cmd.squadIds) {
    const sq = world.getSquad(id);
    if (sq === undefined || sq.destroyed || seen.includes(sq)) continue;
    seen.push(sq);
    if (sq.type.role !== 'scout') continue;
    scouts++;
    if (cmd.on) {
      if (sq.autoScout) continue;
      sq.autoScout = true;
      // Ends a ruin task or disarm job the player gave earlier.
      sq.manualAt = world.time;
      dropTask(world, sq.id);
      st.recs.delete(sq.id);
      recOf(st, sq);
    } else if (sq.autoScout) {
      sq.autoScout = false;
      st.recs.delete(sq.id);
      sq.manualAt = world.time;
      dropTask(world, sq.id);
      releaseCombat(world, [sq]);
      orderStop(sq);
    }
  }
  if (cmd.on && scouts === 0 && seen.length > 0) {
    world.events.push({ kind: 'refused', owner: seen[0]!.owner, reason: 'Only scouts can auto scout' }, world.tick);
  }
}
