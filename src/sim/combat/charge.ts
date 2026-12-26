// Charges (docs/TECH.md section 15.4, GDD 9.5): an attack order inside 30 m becomes a charge with a
// speed burst in the last 8 m; each charger's first contact is its impact. Spears and pikes brace
// against charges coming at their front, and so does the front of a Roman testudo (play-test round 8).

import { angleDiff } from '../../core/math';
import { CHARGE_BOOST } from '../../data/abilities';
import { TESTUDO } from '../../data/rome';
import { runnersKill } from '../nations/egypt';
import { truced } from '../heroes/buffs';
import { armCuts, burstRange, chargeKnocks, chargeTaken, feintKill, holdSpears, kirikomiOn, outOfOrder, setBrace, shyForce, spearsSet, squareBrace, squareOn } from '../abilities/hooks';
import { KIRIKOMI } from '../../data/japan';
import type { Squad } from '../types';
import { motionOf } from '../units/motion';
import type { World } from '../World';
import {
  BRACE_ARC,
  BRACE_HOLD,
  BRACE_MIN,
  BRACE_THREAT,
  CHARGE_BURST,
  CHARGE_GRACE,
  CHARGE_KILL_FOOT,
  CHARGE_KILL_MOUNTED,
  CHARGE_RANGE,
  CHARGE_SLACK,
  FORCE_CHARGE,
  IMPACT_R,
  IMPACT_WINDOW,
  MAN_RADIUS,
  SHIELD_ARC,
} from './constants';
import { killSoldier, knockDown, markAttacked } from './damage';
import { wallApart } from './wallMen';
import { braceOf, canBrace } from './gear';
import { chargeIntoWorks } from './fieldworkHits';
import { volleyStops } from './ranged';
import { len, nearestSoldier } from './scan';
import { screened } from './screen';
import { foe } from './sides';
import { isBracing, isDown, isStanding, squadCombatOf, type CombatState } from './state';

/** Start charges, set the burst, and resolve the impact of every charger that made contact. */
export function stepCharges(world: World, cs: CombatState): void {
  const squads = world.squads;
  const time = world.time;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    const sc = cs.scs[q]!;
    sc.burst = false;
    if (sq.destroyed) continue;
    if (sq.retreating || sq.order.kind !== 'attack' || sq.garrison >= 0 || truced(sq, time)) {
      sq.charging = false;
      continue;
    }
    const t = world.getSquad(sq.order.target);
    // No charge at a general his guard screens (round 10b, screen.ts; targeting.ts turns the order onto a guard).
    if (t === undefined || t.destroyed || t.garrison >= 0 || screened(t)) {
      sq.charging = false;
      continue;
    }
    // Only a charge in progress, or a melee order that may still become one, needs the distance.
    if (!sq.charging && (!sc.chargeArmed || sq.engaged || sq.type.ranged !== null)) continue;
    const near = nearestSoldier(t, sq.anchor.x, sq.anchor.z);
    if (near === null) {
      sq.charging = false;
      continue;
    }
    const d = len(near.pos.x - sq.anchor.x, near.pos.z - sq.anchor.z);

    if (!sq.charging) {
      if (d > CHARGE_RANGE) continue;
      sq.charging = true;
      sc.chargeArmed = false;
      sc.impacted = false;
      sc.chargeAt = time;
      for (let i = 0; i < sq.soldiers.length; i++) cs.chargeHit[sq.soldiers[i]!.id] = 0;
    }
    const runIn = (CHARGE_RANGE / sq.type.runSpeed) * CHARGE_SLACK + CHARGE_GRACE;
    // Round 16b (guns, ranged.ts volleyStops): a closing volley that hit enough of the chargers stops the
    // charge before it hits home; they close and fight without the impact.
    if ((sc.impacted && time - sc.impactAt > IMPACT_WINDOW) || (!sc.impacted && (time - sc.chargeAt > runIn || volleyStops(sq, time)))) {
      // Done, or it never hit home (blocked by friends, or the enemy got away): fight on as usual.
      sq.charging = false;
      continue;
    }
    sc.burst = !sc.impacted && d <= burstRange(sq, CHARGE_BURST);
    // Horse and chariots that run into stakes, abatis, palisades, wire or tank traps are stopped
    // dead before they reach the line (TECH 24.4): no impact bonus.
    if (!sc.impacted && chargeIntoWorks(world, cs, sq)) {
      sq.charging = false;
      sc.burst = false;
      sc.chargeArmed = false;
      sc.impacted = true;
      sc.impactAt = time;
      if (sc.combatPath) {
        sq.path = [];
        sc.combatPath = false;
      }
      continue;
    }
    if (resolveImpacts(world, cs, sq)) {
      // Into braced spears: the charge stops dead.
      sq.charging = false;
      sc.burst = false;
      if (sc.combatPath) {
        sq.path = [];
        sc.combatPath = false;
      }
    }
  }
}

/** Impacts of chargers that touched an enemy this tick. Returns true when the charge was braced. */
function resolveImpacts(world: World, cs: CombatState, sq: Squad): boolean {
  const sc = squadCombatOf(sq);
  const time = world.time;
  const rng = world.rng;
  const hash = cs.hash;
  const hx = hash.xs;
  const hz = hash.zs;
  const nbuf = cs.nbuf;
  const items = cs.items;
  const itemSquad = cs.itemSquad;
  const type = sq.type;
  const reachR = IMPACT_R + Math.max(0, type.radius - MAN_RADIUS);
  // Lances: the lance itself, or a spear couched from horseback (weapon kind lance).
  const lance = type.melee === 'lance' || type.weapon === 'lance';
  const horse = type.mount === 'horse' || type.mount === 'chariot';
  // Egypt's Chariot Runners (round 10b): runners behind the chariots finish more of the men knocked flat.
  const runners = runnersKill(world, sq);
  const horseKill = runners >= 0 ? runners : CHARGE_KILL_MOUNTED;
  // Charge! (abilities, round 10b): foot knock men flat as cavalry do, and kill more of them.
  const knocks = !horse && chargeKnocks(sq);
  let braced = false;

  for (let i = 0; i < sq.soldiers.length; i++) {
    const c = sq.soldiers[i]!;
    if (!c.alive || cs.chargeHit[c.id] !== 0 || isDown(c, time)) continue;
    const n = hash.query(c.pos.x, c.pos.z, reachR, nbuf);
    const r2 = reachR * reachR;
    let nearest = -1;
    let nd = Infinity;
    let spears = 0;
    for (let k = 0; k < n; k++) {
      const j = nbuf[k]!;
      const e = items[j]!;
      const esq = itemSquad[j]!;
      if (!e.alive || !foe(cs, esq.owner, sq.owner) || wallApart(world, sq, c, esq, e)) continue;
      const dx = hx[j]! - c.pos.x;
      const dz = hz[j]! - c.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > r2) continue;
      if (d2 < nd) {
        nd = d2;
        nearest = j;
      }
      // Gunners with Plug Bayonets (Forge, play-test round 10b) brace as spears do (gear.ts braceOf).
      // Men who chased a feint (Mongols, round 17) are out of order: their spears stop nobody.
      if (isBracing(e, time) && !outOfOrder(esq, time)) {
        const brace = braceOf(esq);
        // Set Spears (abilities/hooks.ts, round 10b): +0.1 against a charge at the front half, none from behind.
        const set = setBrace(esq, e, Math.atan2(-dx, -dz));
        if (brace > BRACE_MIN && set >= 0) spears = Math.max(spears, brace + set);
      }
      // A testudo meets a charge at its shield front as braced spears do.
      else if (esq.testudo && e.foe === -1 && !isDown(e, time) && Math.abs(angleDiff(e.facing, Math.atan2(-dx, -dz))) <= SHIELD_ARC) {
        spears = Math.max(spears, TESTUDO.brace);
      }
      // England's Hollow Square (abilities/hooks.ts, round 10b): every face of a formed square meets a charge braced.
      spears = Math.max(spears, squareBrace(esq, e, Math.atan2(-dx, -dz), time));
    }
    if (nearest === -1) continue;
    cs.chargeHit[c.id] = 1;
    const def = itemSquad[nearest]!;
    const force = ((type.mass * c.speed) / 1000) * shyForce(sq, time);
    const intoSpears = spears > 0;

    if (!sc.impacted) {
      sc.impacted = true;
      sc.impactAt = time;
      braced = intoSpears;
      // Charge! and Kirikomi often fire together. They share the same two cuts.
      if (!intoSpears && knocks && type.nation === 'japan' && type.line === 'shock' && type.weapon === 'sword' && !kirikomiOn(sq)) {
        armCuts(sq, time + KIRIKOMI.chargeWindow);
      }
      world.events.push(
        { kind: 'chargeImpact', squad: sq.id, target: def.id, x: c.pos.x, z: c.pos.z, force, braced: intoSpears },
        world.tick,
      );
      markAttacked(world, def, sq);
    }

    if (intoSpears) {
      // Horses rear on the spears: riders (and chariot fighters) die or fall. Men on foot are just stopped.
      // Play-test round 13: a "kill" is one man's HP off the squad pool (damage.ts killSoldier).
      // Japan's Kirikomi (abilities/hooks.ts, round 16): swordsmen cutting in run onto the points as riders do.
      if (type.mount === 'horse' || type.mount === 'chariot' || kirikomiOn(sq)) {
        const e = items[nearest]!;
        if (rng.chance((horse ? 0.35 : KIRIKOMI.spearKill) * spears)) killSoldier(world, cs, c, sq, def, 'charge', e.pos.x, e.pos.z, FORCE_CHARGE);
        else knockDown(world, cs, c, sq, e.pos.x, e.pos.z, Math.min(1, force / 6));
      }
      continue;
    }
    // A lion's impact starts one pounce in melee. Its claws never sweep the whole contact area.
    if (type.melee === 'claw') {
      cs.swingT[c.id] = 0;
      continue;
    }
    // Unbraced: defenders in contact are knocked flat (some killed), and the charger strikes at once.
    for (let k = 0; k < n; k++) {
      const j = nbuf[k]!;
      const e = items[j]!;
      const esq = itemSquad[j]!;
      if (!e.alive || !foe(cs, esq.owner, sq.owner) || wallApart(world, sq, c, esq, e)) continue;
      const dx = hx[j]! - c.pos.x;
      const dz = hz[j]! - c.pos.z;
      if (dx * dx + dz * dz > r2) continue;
      // A lighter charger cannot bowl over an elephant for an instant full-HP kill.
      // Braced spears still stop the herd before the unbraced impact loop.
      if (esq.type.melee === 'tusks' && type.mass < esq.type.mass) continue;
      if (time - cs.impactAt[e.id]! < IMPACT_WINDOW * 2) continue;
      cs.impactAt[e.id] = time;
      if (!rng.chance(knocks ? Math.max(CHARGE_BOOST.knock, Math.min(0.9, 0.25 * force)) : Math.min(0.9, 0.25 * force))) continue;
      // Couched Lances (Forge, play-test round 10b) raise the lance kill (gear.ts; CHARGE_KILL_LANCE without).
      // Play-test round 13: the kill roll is the hit roll, a hit one man's HP off the pool (killSoldier).
      // Men cutting in (Kirikomi, round 16) have no ranks to hold a cavalry charge: more of them die (chargeTaken).
      if (rng.chance((lance ? squadCombatOf(sq).gear.lanceKill : horse ? horseKill : knocks ? CHARGE_BOOST.kill : CHARGE_KILL_FOOT) * chargeTaken(esq, horse) * feintKill(sq, esq, time))) killSoldier(world, cs, e, esq, sq, 'charge', c.pos.x, c.pos.z, FORCE_CHARGE);
      else knockDown(world, cs, e, esq, c.pos.x, c.pos.z, Math.min(1, force / 6));
    }
    cs.swingT[c.id] = 0;
  }
  return braced;
}

/**
 * Bracing (TECH 15.4): a squad whose melee weapon braces above 0.5, standing, not engaged, with a
 * charging enemy inside 20 m within 60 degrees of its front, sets its front rank to `brace`.
 * Within 30 m it also stops any advance of its own (braceHold).
 */
export function stepBracing(world: World, cs: CombatState): void {
  const squads = world.squads;
  const time = world.time;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    const sc = cs.scs[q]!;
    sc.braceHold = false;
    if (sq.destroyed || sq.retreating || !canBrace(sq)) continue;
    // Set Spears (abilities/hooks.ts, round 10b): the set ranks hold their brace with no charger near.
    if (spearsSet(sq) && holdSpears(sq, time, cs, motionOf(sq))) {
      sc.braceHold = true;
      continue;
    }
    // A hollow square (round 10b) keeps its places and its aim: it braces on every face at the impact instead.
    if (squareOn(sq)) {
      sc.braceHold = true;
      continue;
    }
    let threat = false;
    for (let e = 0; e < squads.length; e++) {
      const en = squads[e]!;
      if (!en.charging || en.destroyed || !foe(cs, en.owner, sq.owner)) continue;
      const dx = en.anchor.x - sq.anchor.x;
      const dz = en.anchor.z - sq.anchor.z;
      const d = len(dx, dz);
      if (d > BRACE_HOLD) continue;
      if (Math.abs(angleDiff(sq.facing, Math.atan2(dx, dz))) > BRACE_ARC) continue;
      sc.braceHold = true;
      if (d <= BRACE_THREAT) threat = true;
    }
    if (!threat || sq.engaged || !isStanding(sq, sc)) continue;
    const files = Math.max(1, sq.files);
    for (let i = 0; i < sq.soldiers.length; i++) {
      const so = sq.soldiers[i]!;
      if (!so.alive || so.slot >= files || so.foe !== -1 || isDown(so, time)) continue;
      if (!isBracing(so, time)) {
        so.action = 'brace';
        so.actionStart = time;
      }
      // Hold the brace while the threat lasts, and half a second after.
      so.actionDur = time - so.actionStart + 0.5;
    }
  }
}
