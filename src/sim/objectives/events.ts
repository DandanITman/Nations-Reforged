// Map events (docs/TECH.md section 26.3, GDD 12.3): barbarian raiders and the gold rush, each
// announced EVENT_ANNOUNCE seconds before it starts. After RAIDERS.first, every RAIDERS.min to max
// seconds a wave hits one player (the leading player RAIDERS.leaderWeight times as often) at their
// outlying city, or their capital's farms when they have no other city. Every GOLD_RUSH.min to max
// seconds the holder of the main gold mine gets GOLD.rushPayout wealth over GOLD.rushDuration.

import { LAST_AGE } from '../../data/ages';
import { EVENT_ANNOUNCE, GOLD_RUSH, RAIDERS } from '../../data/events';
import { GOLD } from '../../data/objectives';
import type { City, MapEvent } from '../types';
import type { World } from '../World';
import { atPeace, peaceDuration } from '../peace';
import { announceRaid, stepRaids } from './raiders';
import type { ObjState } from './state';

/** How far ahead a player is (city levels, age, soldiers), to find the leader. */
function scoreOf(world: World, player: number): number {
  let s = world.player(player).age * 20;
  for (const c of world.cities) if (c.owner === player && !c.ruined) s += c.level * 10;
  for (const sq of world.squads) {
    if (sq.owner !== player || sq.destroyed || sq.type.role !== 'military') continue;
    for (const so of sq.soldiers) if (so.alive) s += 0.05;
  }
  return s;
}

/** Players a raid may hit: in the match, with a city. */
function raidTargets(world: World, st: ObjState): number[] {
  const out: number[] = [];
  for (const p of world.players) {
    const ps = world.playerStates[p.id];
    if (p.id === st.neutral || ps === undefined || ps.defeated) continue;
    if (world.cities.some((c) => c.owner === p.id && !c.ruined)) out.push(p.id);
  }
  return out;
}

/** Where a raid on `player` goes: the outlying city farthest from their capital, else the capital's farms. */
function raidPoint(world: World, player: number): { x: number; z: number; city: number } | null {
  const ps = world.player(player);
  const capital = world.getCity(ps.capital);
  let best: City | undefined;
  let bestD = -1;
  for (const c of world.cities) {
    if (c.owner !== player || c.ruined || c.capital) continue;
    const d = capital !== undefined ? (c.x - capital.x) ** 2 + (c.z - capital.z) ** 2 : 0;
    if (d > bestD) {
      bestD = d;
      best = c;
    }
  }
  if (best !== undefined) return { x: best.x, z: best.z, city: best.id };
  const home = capital ?? world.cities.find((c) => c.owner === player && !c.ruined);
  if (home === undefined) return null;
  // The capital's fields: their middle, or the city itself when it has none yet.
  let sx = 0;
  let sz = 0;
  let n = 0;
  for (const b of world.buildings) {
    if (b.type !== 'farm' || b.city !== home.id || b.state === 'razed') continue;
    sx += b.x;
    sz += b.z;
    n++;
  }
  return { x: n > 0 ? sx / n : home.x, z: n > 0 ? sz / n : home.z, city: home.id };
}

/** Pick a player (the leader weighted up) and announce a wave on them. */
function scheduleRaid(world: World, st: ObjState): void {
  const targets = raidTargets(world, st);
  if (targets.length === 0) return;
  let leader = targets[0]!;
  let top = -Infinity;
  for (const p of targets) {
    const s = scoreOf(world, p);
    if (s > top) {
      top = s;
      leader = p;
    }
  }
  let total = 0;
  for (const p of targets) total += p === leader ? RAIDERS.leaderWeight : 1;
  let roll = st.rng.range(0, total);
  let player = targets[targets.length - 1]!;
  for (const p of targets) {
    roll -= p === leader ? RAIDERS.leaderWeight : 1;
    if (roll < 0) {
      player = p;
      break;
    }
  }
  const at = raidPoint(world, player);
  if (at === null) return;
  const age = Math.max(1, Math.min(world.player(player).age, world.rules.lastAge, LAST_AGE));
  announceRaid(world, st, player, -1, at, age, RAIDERS.squads[age] ?? 2);
}

/** The main gold mine objective, or undefined. */
const goldMineOf = (world: World) => world.objectives.find((o) => o.kind === 'goldMine');

/** Announce a gold rush for the gold mine's holder (none while nobody holds it). */
function announceRush(world: World, st: ObjState): void {
  const o = goldMineOf(world);
  if (o === undefined || o.owner < 0 || o.owner === st.neutral) return;
  const event: MapEvent = {
    id: world.newEventId(),
    kind: 'goldRush',
    target: o.owner,
    x: o.x,
    z: o.z,
    announceAt: world.time,
    startAt: world.time + st.rng.range(EVENT_ANNOUNCE.min, EVENT_ANNOUNCE.max),
    state: 'announced',
  };
  world.mapEvents.push(event);
  st.rushes.push({ event, perSec: 0, left: 0, endsAt: Infinity });
  world.events.push(
    { kind: 'eventAnnounced', event: event.id, eventKind: 'goldRush', target: o.owner, startAt: event.startAt, x: o.x, z: o.z },
    world.tick,
  );
}

/** Every tick: rushes start (paying whoever holds the mine then), pay out and end. */
function stepRushes(world: World, st: ObjState, dt: number): void {
  const list = st.rushes;
  let n = 0;
  for (let i = 0; i < list.length; i++) {
    const r = list[i]!;
    const ev = r.event;
    if (ev.state === 'announced') {
      if (world.time < ev.startAt) {
        list[n++] = r;
        continue;
      }
      const o = goldMineOf(world);
      if (o === undefined || o.owner < 0 || o.owner === st.neutral) {
        // Nobody holds the mine any more: the rush comes to nothing.
        ev.state = 'over';
        world.events.push({ kind: 'eventEnded', event: ev.id, eventKind: 'goldRush', target: ev.target }, world.tick);
        continue;
      }
      ev.target = o.owner;
      ev.state = 'active';
      r.perSec = GOLD.rushPayout / GOLD.rushDuration;
      r.left = GOLD.rushPayout;
      r.endsAt = world.time + GOLD.rushDuration;
      world.events.push({ kind: 'eventStarted', event: ev.id, eventKind: 'goldRush', target: ev.target, x: ev.x, z: ev.z }, world.tick);
      world.events.push({ kind: 'goldRush', owner: ev.target, amount: GOLD.rushPayout, x: ev.x, z: ev.z }, world.tick);
    }
    const done = world.time + dt >= r.endsAt - 1e-9;
    const pay = done ? r.left : Math.min(r.left, r.perSec * dt);
    const ps = world.playerStates[ev.target];
    if (ps !== undefined && pay > 0) {
      ps.resources.wealth += pay;
      ps.stats.gathered.wealth += pay;
    }
    r.left -= pay;
    if (!done && r.left > 1e-9) {
      list[n++] = r;
      continue;
    }
    ev.state = 'over';
    world.events.push({ kind: 'eventEnded', event: ev.id, eventKind: 'goldRush', target: ev.target }, world.tick);
  }
  list.length = n;
}

/** Every tick: the schedule, waves arriving and leaving, rushes paying. */
export function stepEvents(world: World, st: ObjState, dt: number): void {
  const time = world.time;
  if (world.rules.events === false) {
    stepRaids(world, st);
    stepRushes(world, st, dt);
    return;
  }
  if (time >= st.nextRaid && world.rules.raiders !== false && !atPeace(world)) {
    st.nextRaid = time + st.rng.range(RAIDERS.min, RAIDERS.max);
    scheduleRaid(world, st);
  }
  if (time >= st.nextRush) {
    st.nextRush = time + st.rng.range(GOLD_RUSH.min, GOLD_RUSH.max);
    announceRush(world, st);
  }
  stepRaids(world, st);
  stepRushes(world, st, dt);
}

/** Sim times of the first raid and gold rush for a match starting now. */
export function scheduleEvents(world: World, st: ObjState): void {
  // Keep the same preparation time after a treaty. Gold rushes run on their usual clock.
  st.nextRaid = Math.max(world.time, peaceDuration(world) + RAIDERS.first);
  st.nextRush = world.objectives.some((o) => o.kind === 'goldMine') ? Math.max(world.time, GOLD_RUSH.first) : Infinity;
}
