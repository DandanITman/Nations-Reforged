// Barbarian raiders (docs/TECH.md section 26.3, GDD 12.3): a neutral wave announced 30 to 60 s before
// it spawns at the map edge nearest its target. A raid on a player hunts that player's citizens,
// caravans and ordinary buildings around its target (standing in a field pillages its farm), fights whatever
// comes, and leaves after RAIDERS.stay; a quest raid marches on a city-state's square and stays until
// the quest ends. Raiders that reach their way out leave the map.

import { EVENT_ANNOUNCE, RAIDERS } from '../../data/events';
import { unitForAge } from '../../data/roster';
import type { UnitLine } from '../../data/units';
import { OBJECTIVES } from '../../data/objectives';
import { TORCH } from '../../data/weapons';
import { orderAttack, orderAttackBuilding, orderStance, releaseCombat } from '../combat';
import { buildingFire, canSustainFire, throwsTorches } from '../combat/torches';
import { pointInRect } from '../cities/geometry';
import { NAV_BORDER } from '../nav/buildNav';
import { damageBuilding } from '../structures';
import type { Building, MapEvent, Squad } from '../types';
import { leadOf } from '../units/formation';
import { orderStop } from '../units/orders';
import type { World } from '../World';
import { atPeace } from '../peace';
import type { ObjState, Raid } from './state';
import {
  EDGE_INSET,
  BUILDING_SEEK,
  LEAVE_REACH,
  PILLAGE_DAMAGE,
  RAID_REACH,
  RAID_SEEK,
  RAIDER_GAP,
} from './tuning';
import { dist2, flavourOf, spawnNear, vanish, walk } from './util';

const spot = { x: 0, z: 0 };
const from = { x: 0, z: 0 };
const to = { x: 0, z: 0 };
/** Nodes the reachability check of a raid's way in may expand. */
const EDGE_NODES = 40000;
/** A quest raider stopped short of the square breaks a wall piece within this distance (m). */
const BREAK_IN = 70;

/**
 * The point at the map edge a raid on (tx, tz) comes from: the nearest edge first, each tried for a
 * walkable spot from which the neutral side can walk to the target. Null when none can.
 */
function edgePoint(world: World, neutral: number, tx: number, tz: number): { x: number; z: number } | null {
  const map = world.map;
  const nav = map.nav;
  const m = EDGE_INSET + NAV_BORDER * nav.cell;
  const xs = [m, map.width - m, tx, tx];
  const zs = [tz, tz, m, map.depth - m];
  const order = [0, 1, 2, 3].sort((a, b) => (xs[a]! - tx) ** 2 + (zs[a]! - tz) ** 2 - ((xs[b]! - tx) ** 2 + (zs[b]! - tz) ** 2) || a - b);
  const prev = nav.mover;
  nav.mover = neutral;
  try {
    for (const k of order) {
      if (!nav.nearestWalkableInto(xs[k]!, zs[k]!, 40, spot)) continue;
      from.x = spot.x;
      from.z = spot.z;
      to.x = tx;
      to.z = tz;
      const path = nav.findPathLimited(from, to, EDGE_NODES);
      if (path === null || path.length === 0) continue;
      const end = path[path.length - 1]!;
      if ((end.x - tx) ** 2 + (end.z - tz) ** 2 > RAID_REACH * RAID_REACH) continue;
      return { x: from.x, z: from.z };
    }
  } finally {
    nav.mover = prev;
  }
  return null;
}

/**
 * Announce a raider wave of `count` squads of `age` on (tx, tz): on player `player`, or on the
 * city-state of objective `quest` (player -1). Null when the neutral side cannot get there.
 */
export function announceRaid(
  world: World,
  st: ObjState,
  player: number,
  quest: number,
  { x: tx, z: tz, city }: { x: number; z: number; city: number },
  age: number,
  count: number,
): Raid | null {
  const neutral = st.neutral;
  if (world.rules.raiders === false || atPeace(world) || neutral < 0 || count <= 0) return null;
  const edge = edgePoint(world, neutral, tx, tz);
  if (edge === null) return null;
  const target = player >= 0 ? player : neutral;
  const event: MapEvent = {
    id: world.newEventId(),
    kind: 'raiders',
    target,
    raid: { fromX: edge.x, fromZ: edge.z, city },
    x: tx,
    z: tz,
    announceAt: world.time,
    startAt: world.time + st.rng.range(EVENT_ANNOUNCE.min, EVENT_ANNOUNCE.max),
    state: 'announced',
  };
  world.mapEvents.push(event);
  const raid: Raid = { event, quest, player, age, count, squads: [], ex: edge.x, ez: edge.z, tx, tz, leaveAt: Infinity, leaving: false };
  st.raids.push(raid);
  world.events.push(
    { kind: 'eventAnnounced', event: event.id, eventKind: 'raiders', target, startAt: event.startAt, x: tx, z: tz },
    world.tick,
  );
  return raid;
}

/** The wave arrives: its squads spawn in a line along the edge, facing the target, and march. */
function startRaid(world: World, st: ObjState, raid: Raid): void {
  const ev = raid.event;
  ev.state = 'active';
  const nation = flavourOf('', st);
  const facing = Math.atan2(raid.tx - raid.ex, raid.tz - raid.ez);
  const rx = Math.cos(facing);
  const rz = -Math.sin(facing);
  for (let k = 0; k < raid.count; k++) {
    // Age-matched infantry and light cavalry, in turn.
    const line: UnitLine = k % 2 === 0 ? 'shock' : 'lightCav';
    const typeId = unitForAge(nation, line, raid.age) ?? unitForAge(nation, 'shock', raid.age) ?? unitForAge(nation, 'spear', raid.age);
    if (typeId === null) continue;
    const off = (k - (raid.count - 1) / 2) * RAIDER_GAP;
    const sq = spawnNear(world, st.neutral, typeId, raid.ex + rx * off, raid.ez + rz * off, facing);
    if (sq === null) continue;
    sq.stance = 'aggressive';
    raid.squads.push(sq.id);
  }
  raid.leaveAt = raid.quest < 0 ? world.time + RAIDERS.stay : Infinity;
  world.events.push({ kind: 'eventStarted', event: ev.id, eventKind: 'raiders', target: ev.target, x: raid.tx, z: raid.tz }, world.tick);
  // March at once where the budget allows; the brain sends the rest.
  for (const id of raid.squads) {
    const sq = world.getSquad(id);
    if (sq !== undefined) walk(world, st, sq, raid.tx, raid.tz, facing);
  }
}

/** The raid is over (time is up, the quest ended, or every raider fell): survivors head for the edge. */
export function endRaid(world: World, st: ObjState, raid: Raid): void {
  if (raid.leaving) return;
  raid.leaving = true;
  const ev = raid.event;
  if (ev.state !== 'over') {
    ev.state = 'over';
    world.events.push({ kind: 'eventEnded', event: ev.id, eventKind: 'raiders', target: ev.target }, world.tick);
  }
  const leavers: Squad[] = [];
  for (const id of raid.squads) {
    const sq = world.getSquad(id);
    if (sq !== undefined && !sq.destroyed) leavers.push(sq);
  }
  // They fight back on the way out but chase nobody.
  releaseCombat(world, leavers);
  orderStance(leavers, 'defensive');
  for (const sq of leavers) walk(world, st, sq, raid.ex, raid.ez, Math.atan2(raid.ex - raid.tx, raid.ez - raid.tz));
}

/** Every tick: waves arrive, time runs out, the fallen are dropped and finished raids forgotten. */
export function stepRaids(world: World, st: ObjState): void {
  const raids = st.raids;
  let n = 0;
  for (let i = 0; i < raids.length; i++) {
    const raid = raids[i]!;
    const ev = raid.event;
    // A raid announced against an annexed trading town ends if that town is liberated.
    if (!raid.leaving && raid.player >= 0 && ev.raid) {
      const city = world.getCity(ev.raid.city);
      if (city?.freeCity && city.owner === st.neutral) endRaid(world, st, raid);
    }
    if (ev.state === 'announced') {
      if (world.time >= ev.startAt) startRaid(world, st, raid);
      raids[n++] = raid;
      continue;
    }
    const squads = raid.squads;
    let alive = 0;
    for (let k = 0; k < squads.length; k++) {
      const sq = world.getSquad(squads[k]!);
      if (sq !== undefined && !sq.destroyed) squads[alive++] = squads[k]!;
    }
    squads.length = alive;
    if (!raid.leaving && world.time >= raid.leaveAt) endRaid(world, st, raid);
    if (alive === 0) {
      // Every raider fell or left: the event is over.
      endRaid(world, st, raid);
      continue;
    }
    raids[n++] = raid;
  }
  raids.length = n;
}

/** The nearest living civil unit of `player` (citizens, caravans, wagons) within `r` of (x, z), or undefined. */
function civilNear(world: World, player: number, x: number, z: number, r: number): Squad | undefined {
  let best: Squad | undefined;
  let bestD = r * r;
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.destroyed || sq.owner !== player || sq.type.role === 'military' || sq.garrison >= 0) continue;
    const d = (sq.anchor.x - x) ** 2 + (sq.anchor.z - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = sq;
    }
  }
  return best;
}

/** Pick an unlit target around the announced point. Squads without torches can only pillage farms. */
function raidBuilding(world: World, raid: Raid, torches: boolean): Building | undefined {
  let best: Building | undefined;
  let bestD = BUILDING_SEEK * BUILDING_SEEK;
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.owner !== raid.player || b.state === 'razed' || b.concealed || !canSustainFire(b)) continue;
    if (!torches && b.type !== 'farm') continue;
    const d = (b.x - raid.tx) ** 2 + (b.z - raid.tz) ** 2;
    if (d < bestD && buildingFire(world, b) < TORCH.sustained) {
      bestD = d;
      best = b;
    }
  }
  return best;
}

/** True while the squad already heads for (x, z) or stands near it. */
function heading(sq: Squad, x: number, z: number, near: number): boolean {
  if (sq.order.kind === 'move') {
    const t = sq.order.target;
    return (t.x - x) ** 2 + (t.z - z) ** 2 <= near * near;
  }
  return (sq.anchor.x - x) ** 2 + (sq.anchor.z - z) ** 2 <= near * near;
}

/** Once a second: every raider picks what to do next; leavers that reached the edge go. */
export function thinkRaids(world: World, st: ObjState): void {
  for (const raid of st.raids) {
    if (raid.event.state === 'announced') continue;
    for (const id of raid.squads) {
      const sq = world.getSquad(id);
      if (sq === undefined || sq.destroyed) continue;
      if (raid.leaving) {
        if (dist2(sq, raid.ex, raid.ez) <= LEAVE_REACH * LEAVE_REACH) {
          vanish(sq);
          continue;
        }
        if (!sq.engaged && sq.path.length === 0 && !sq.retreating) {
          walk(world, st, sq, raid.ex, raid.ez, sq.facing);
        }
        continue;
      }
      if (sq.retreating || sq.engaged) continue;
      if (sq.order.kind === 'attack') {
        const t = world.getSquad(sq.order.target);
        if (t !== undefined && !t.destroyed && t.garrison < 0) continue;
      }
      const lead = leadOf(sq);
      if (lead === undefined) continue;
      if (raid.quest >= 0) {
        thinkQuestRaider(world, st, raid, sq, lead.pos.x, lead.pos.z);
        continue;
      }
      if (sq.order.kind !== 'attackBuilding') pillage(world, sq, raid.player);
      // Raids hunt people first. Move on as soon as the blaze can finish the job.
      const prey = civilNear(world, raid.player, lead.pos.x, lead.pos.z, RAID_SEEK);
      if (prey !== undefined) {
        orderAttack(world, [sq], prey.id);
        continue;
      }
      const torches = throwsTorches(sq);
      const b = raidBuilding(world, raid, torches);
      if (b !== undefined) {
        if (torches) {
          if (sq.order.kind !== 'attackBuilding' || sq.order.target !== b.id) orderAttackBuilding(world, [sq], b.id);
        } else if (!heading(sq, b.x, b.z, 4)) walk(world, st, sq, b.x, b.z, sq.facing);
        continue;
      }
      if (sq.order.kind === 'attackBuilding') {
        releaseCombat(world, [sq]);
        orderStop(sq);
      }
      if (!heading(sq, raid.tx, raid.tz, 12) && sq.path.length === 0) walk(world, st, sq, raid.tx, raid.tz, sq.facing);
    }
  }
}

/** The standing wall piece of a city nearest (x, z), gates first, within `r`; or undefined. */
function pieceNear(world: World, city: number, x: number, z: number, r: number): Building | undefined {
  let best: Building | undefined;
  let bestScore = r;
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    // A castle ditch is no way in (play-test round 3): raiders break walls and gates.
    if (b.city !== city || b.fort === null || b.state === 'razed' || b.type === 'ditch') continue;
    const score = Math.hypot(b.x - x, b.z - z) - (b.type === 'gate' ? 20 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = b;
    }
  }
  return best;
}

/**
 * A quest raider marches on the city-state's square and holds it. Stopped short by walls whose gates
 * are shut to it (the town's defenses went over to a player), it breaks in through the nearest gate.
 */
function thinkQuestRaider(world: World, st: ObjState, raid: Raid, sq: Squad, x: number, z: number): void {
  if (sq.order.kind === 'attackBuilding') {
    const b = world.getBuilding(sq.order.target);
    if (b !== undefined && b.state !== 'razed') return;
  }
  const r = OBJECTIVES.cityState.holdRadius;
  if ((x - raid.tx) ** 2 + (z - raid.tz) ** 2 <= r * r || sq.path.length > 0) return;
  const city = world.getObjective(raid.quest)?.city ?? -1;
  const piece = city >= 0 ? pieceNear(world, city, x, z, BREAK_IN) : undefined;
  if (piece !== undefined && piece.owner !== sq.owner) {
    orderAttackBuilding(world, [sq], piece.id);
    return;
  }
  walk(world, st, sq, raid.tx, raid.tz, sq.facing);
}

/** A raider standing in a field (and not fighting) wrecks its farm a little each second. */
function pillage(world: World, sq: Squad, player: number): void {
  const a = sq.anchor;
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.type !== 'farm' || b.state === 'razed' || b.owner !== player || buildingFire(world, b) >= TORCH.sustained) continue;
    if (!pointInRect(a.x, a.z, b.x, b.z, b.w * 0.5, b.d * 0.5, b.rot, 2)) continue;
    damageBuilding(world, b, PILLAGE_DAMAGE, 'melee', a.x, world.groundY(a.x, a.z) + 1, a.z);
    return;
  }
}

/** True when `squad` is a raider (render draws their banners). */
export function raiderSquad(st: ObjState, squad: number): boolean {
  for (const raid of st.raids) if (raid.squads.includes(squad)) return true;
  return false;
}
