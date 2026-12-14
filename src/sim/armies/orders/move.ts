// Retreat and Escort (docs/TECH.md sections 24.2 and 32). Retreat: every member runs to the nearest
// own city on its own (../retreat.ts); the order only follows them, sends late joiners after them and
// turns into Defend City once none is retreating. Escort keeps the army around a friendly squad and
// fights what threatens it.

import { ARMY } from '../../../data/armies';
import { allied } from '../../cities/sides';
import type { ArmyOrder } from '../../types';
import { cityInfo } from '../cityinfo';
import { dist, roleOf, stickyFacing, type Ctx } from '../ctx';
import { moveTo } from '../drive';
import { beginFight, fight, isTarget, placesSupport, targetCount } from '../engage';
import { slotX, slotZ } from '../layout';
import { marchTo, type MarchOpts } from '../march';
import { setOrder } from '../members';
import { retreatCity } from '../retreat';
import { writeLine } from '../route';
import { recOf } from '../state';
import { addClose, addWithin, keepTargets, stanceFor, stances } from './common';

const joinOpts: MarchOpts = { gather: false, facing: Number.NaN, force: false };

/**
 * Retreat (GDD 10.3): the members run on their own (retreat.ts). The army follows the city they run
 * to, sends squads that joined on the way after them, and once none is retreating defends that city.
 */
export function orderRetreat(c: Ctx): void {
  const b = c.b;
  let left = 0;
  for (let i = 0; i < c.members.length; i++) {
    const id = retreatCity(c.members[i]!);
    if (id < 0) continue;
    left++;
    b.city = id;
  }
  const home = c.world.getCity(b.city);
  const ok = home !== undefined && !home.ruined && home.owner === c.owner;
  if (left === 0) {
    setOrder(c.world, c.army, ok ? { kind: 'defendCity', city: home.id } : { kind: 'none' });
    return;
  }
  if (!ok) {
    c.army.label = 'Retreating';
    c.army.path.length = 0;
    return;
  }
  const o = cityInfo(c.world, c.owner, home);
  // c.squads holds only squads that are not retreating: those that joined on the way.
  for (let i = 0; i < c.squads.length; i++) moveTo(c.world, c.st, c.squads[i]!, o.sqX, o.sqZ, Number.NaN, true);
  c.army.label = `Retreating to ${home.name}`;
  writeLine(c.army, b, c.cx, c.cz, o.sqX, o.sqZ);
}

/** Escort stations stand this far around the escorted squad (m). */
const ESCORT_R = 16;
/** The stations are laid out again when the escorted squad moved this far (m). */
const ESCORT_MOVE = 6;
/** Stations lead a moving escorted squad by this many seconds of its walk (s). */
const LEAD_TIME = 4;

export function orderEscort(c: Ctx, o: Extract<ArmyOrder, { kind: 'escort' }>): void {
  const b = c.b;
  const e = c.world.getSquad(o.squad);
  if (e === undefined || e.destroyed || !allied(c.world, c.owner, e.owner)) {
    c.army.label = 'Escort lost';
    c.army.path.length = 0;
    return;
  }
  // The escorted squad was put into this army later: it is the one guarded, not a guard.
  const self = c.squads.indexOf(e);
  if (self >= 0) c.squads.splice(self, 1);
  if (c.squads.length === 0) {
    c.army.label = `Escorting ${e.name}`;
    return;
  }
  const ex = e.anchor.x;
  const ez = e.anchor.z;
  // Threats to the escorted squad (and to the army) are fought within reach of it.
  beginFight();
  addClose(c, 30);
  addWithin(c, ex, ez, ARMY.escortRange + 15);
  if (targetCount() > 0) keepTargets(c, ex, ez, ARMY.escortRange + 25);
  placesSupport();
  const sent = targetCount() > 0 ? fight(c, ex, ez, ARMY.escortRange + 25) : 0;
  // Stations around it in its own frame (ahead, both sides, behind), led a little ahead while it moves.
  const moving = e.order.kind === 'move' || e.path.length > 0;
  const lead = moving ? e.type.runSpeed * LEAD_TIME : 0;
  const bx = ex + Math.sin(e.facing) * lead;
  const bz = ez + Math.cos(e.facing) * lead;
  if (b.baseX !== b.baseX || dist(b.baseX, b.baseZ, bx, bz) > ESCORT_MOVE) {
    b.baseX = bx;
    b.baseZ = bz;
    b.goalFacing = e.facing;
  }
  const n = c.squads.length;
  slotX.length = n;
  slotZ.length = n;
  const f = stickyFacing(c, e.facing);
  const far = dist(c.cx, c.cz, ex, ez) > 80;
  if (far) {
    // Catch up first, as one.
    stances(c, 'march');
    marchTo(c, ex, ez, joinOpts);
    c.army.label = `Joining ${e.name}`;
    return;
  }
  // The general rides behind the escorted squad (he never leads into a fight); the others spread around.
  let gens = 0;
  for (let i = 0; i < n; i++) if (roleOf(c.squads[i]!) === 'general') gens++;
  const ring = Math.max(1, n - gens);
  let k = 0;
  for (let i = 0; i < n; i++) {
    const general = roleOf(c.squads[i]!) === 'general';
    const a = general ? f + Math.PI : f + (k++ / ring) * Math.PI * 2;
    const r = general ? ESCORT_R + 8 : ESCORT_R;
    slotX[i] = b.baseX + Math.sin(a) * r;
    slotZ[i] = b.baseZ + Math.cos(a) * r;
  }
  for (let i = 0; i < n; i++) {
    const sq = c.squads[i]!;
    const rec = recOf(c.st, sq);
    const out = dist(sq.anchor.x, sq.anchor.z, ex, ez) > ARMY.escortRange + 25;
    if (!out && sent > 0 && rec.kind === 'attack' && isTarget(rec.target)) continue;
    stanceFor(sq, 'hold');
    moveTo(c.world, c.st, sq, slotX[i]!, slotZ[i]!, f, out);
  }
  c.army.label = sent > 0 ? `Guarding ${e.name}` : `Escorting ${e.name}`;
  writeLine(c.army, b, c.cx, c.cz, ex, ez);
}
