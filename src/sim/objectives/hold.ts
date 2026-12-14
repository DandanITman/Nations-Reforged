// Hold squares (docs/TECH.md section 26.2): neutral forts, signal towers, the landmark and the sacred
// grove are taken by holding their square (OBJECTIVES holdRadius) with players' military squads for
// the kind's holdTime while no defender (the holder's side; a fort's neutral garrison) stands in it.
// Two hostile sides in the square stop the bar; an empty square drains it. The neutral side never
// takes anything. Taking one hands its building to the new holder (a fort then shoots, gives vision
// and pushes territory for them). City-states use the capture bar instead (syncCityState).

import { OBJECTIVES } from '../../data/objectives';
import { allied, teamOf } from '../cities/sides';
import { rebuildTerritory } from '../economy/players';
import { transferBuilding } from '../economy/ownership';
import type { Objective } from '../types';
import type { World } from '../World';
import { stepQuest, syncCityState } from './citystate';
import { refreshSight } from './effects';
import { pushOwnerChange } from './owners';
import { recOf, type ObjRec, type ObjState } from './state';
import { SQUAD_REACH } from './tuning';
import { fighter, soldiersIn } from './util';

/** Count every player's fighting soldiers in each holdable objective's square. */
function tally(world: World, st: ObjState): void {
  const list = st.holdable;
  const n = list.length;
  for (let k = 0; k < n; k++) list[k]!.inSquare.fill(0);
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (!fighter(sq)) continue;
    const ax = sq.anchor.x;
    const az = sq.anchor.z;
    for (let k = 0; k < n; k++) {
      const rec = list[k]!;
      const o = rec.o;
      const r = OBJECTIVES[o.kind].holdRadius;
      const reach = r + SQUAD_REACH;
      const dx = ax - o.x;
      const dz = az - o.z;
      if (dx * dx + dz * dz > reach * reach) continue;
      const c = soldiersIn(sq, o.x, o.z, r);
      if (c > 0 && sq.owner < rec.inSquare.length) rec.inSquare[sq.owner] = rec.inSquare[sq.owner]! + c;
    }
  }
}

/** One hold bar: defenders hold it, one hostile side fills it, contest freezes it, nobody drains it. */
function stepBar(world: World, st: ObjState, rec: ObjRec, dt: number): void {
  const o = rec.o;
  const time = OBJECTIVES[o.kind].holdTime;
  const holder = o.owner;
  const counts = rec.inSquare;
  let defenders = 0;
  let lead = -1;
  let leadN = 0;
  let side = 0;
  let contested = false;
  for (let p = 0; p < counts.length; p++) {
    const c = counts[p]!;
    if (c === 0) continue;
    if (holder >= 0 && allied(world, p, holder)) {
      defenders += c;
      continue;
    }
    const ps = world.playerStates[p];
    if (p === st.neutral || ps === undefined || ps.defeated) continue;
    const t = teamOf(world, p);
    if (lead < 0) {
      lead = p;
      leadN = c;
      side = t;
    } else if (t !== side) {
      contested = true;
    } else if (c > leadN) {
      lead = p;
      leadN = c;
    }
  }
  if (defenders > 0 || contested) return;
  if (lead < 0) {
    o.capture = Math.max(0, o.capture - dt / time);
    if (o.capture === 0) o.capturer = -1;
    return;
  }
  if (o.capturer >= 0 && o.capturer !== lead && !allied(world, o.capturer, lead)) {
    // Another side's bar empties before this one starts its own.
    o.capture = Math.max(0, o.capture - dt / time);
    if (o.capture === 0) o.capturer = -1;
    return;
  }
  o.capturer = lead;
  o.capture = Math.min(1, o.capture + dt / time);
  if (o.capture >= 1) take(world, st, o, lead);
}

/** `player` takes the objective: its building goes over, its sight follows, any old garrison stops guarding it. */
export function take(world: World, st: ObjState, o: Objective, player: number): void {
  const from = o.owner;
  o.owner = player;
  o.capture = 0;
  o.capturer = -1;
  recOf(world, st, o).guards.length = 0;
  const b = o.building >= 0 ? world.getBuilding(o.building) : undefined;
  if (b !== undefined && b.owner !== player) {
    transferBuilding(world, b, player);
    // A pass fort pushes territory for its new holder.
    if (b.type === 'border_fort') rebuildTerritory(world);
  }
  refreshSight(world, st, o);
  pushOwnerChange(world, st, o, from, player);
}

/** One hold pass (every HOLD_TICKS ticks, `dt` = the time since the last). */
export function stepHold(world: World, st: ObjState, dt: number): void {
  const list = st.holdable;
  list.length = 0;
  const objectives = world.objectives;
  for (let i = 0; i < objectives.length; i++) {
    const o = objectives[i]!;
    const rec = recOf(world, st, o);
    if (o.kind === 'cityState') {
      syncCityState(world, st, rec);
      stepQuest(world, st, rec, dt);
      continue;
    }
    if (OBJECTIVES[o.kind].holdRadius > 0) list.push(rec);
  }
  if (list.length === 0) return;
  tally(world, st);
  for (let k = 0; k < list.length; k++) stepBar(world, st, list[k]!, dt);
  list.length = 0;
}
