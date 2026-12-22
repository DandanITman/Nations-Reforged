// The Last Bell (play-test round 17, data/lastBell.ts): once a match, while the capital's Town Hall is broken
// and an enemy's capture countdown runs, its owner may ring. Every nation makes its own last stand, out of
// effects the game already has. ringLastBell runs the command, stepLastBells every tick what goes on
// after it (bellState.ts BellRun). Every one of them ends by itself: a bell never makes a match endless.
// Deterministic: world.rng only.

import { hpPerMan } from '../../data/counters';
import { AVALANCHE, EMPTY_FORT, FIRE_RING, HALL_STONE, LAST_LEVY, LOOSE_ELEPHANTS, MILITIA, MUD, ROME_HOLDS, SAMURAI, SMOKE_AWAY, TEN_THOUSAND, TENT, YEOMEN } from '../../data/lastBell';
import type { NationId } from '../../data/nations';
import { unitForAge } from '../../data/roster';
import { enemyMen, tire } from '../abilities/sense';
import { hostile } from '../cities/sides';
import { releaseCombat } from '../combat';
import { ignite } from '../combat/burning';
import { FORCE_CHARGE } from '../combat/constants';
import { hitShare, knockDown, markAttacked } from '../combat/damage';
import { healSquad } from '../combat/health';
import { launchFrom } from '../combat/projectiles';
import { combatStateOf } from '../combat/state';
import { orderAttackMove } from '../combat/sweep';
import { reinforce } from '../economy/cityHeal';
import { placeBuilding } from '../economy/construction';
import { foundCity } from '../economy/growth';
import { retype } from '../economy/lines';
import { boostSquad, nationOf, refuse, spawnFor } from '../economy/players';
import { civilTypeId } from '../economy/skirmish';
import { econOf } from '../economy/state';
import { gatherLimit } from '../../data/buildings';
import { assignJob, canGather, countJobs, doorOf, endJob, nearestFor, walkTo } from '../economy/work';
import { ringBell } from '../fieldworks';
import { heroBuffOf, truced } from '../heroes/buffs';
import { levyPairs, musterLevy } from '../nations/levy';
import { warMarks } from '../nations/warState';
import { clearSpot, fitSpot } from '../objectives/sites';
import { vanish } from '../objectives/util';
import { setGate } from '../structures';
import type { Building, City, Squad } from '../types';
import { aliveCount } from '../units/formation';
import { moveSquadTo } from '../units/orders';
import { SIM_DT, type World } from '../World';
import { bellRuns, setLoose, vanishUntil, type BellMan, type BellRun } from './bellState';
import { defeat, flipCity } from './flip';
import { captureOf, type CityCap } from './state';

const spot = { x: 0, z: 0 };
const near = (sq: Squad, x: number, z: number, r: number): boolean => (sq.anchor.x - x) ** 2 + (sq.anchor.z - z) ** 2 <= r * r;
const man = (sq: Squad, job = -1, dx = 0, dz = 0): BellMan => ({ sq, job, dx, dz, order: null });

// ---- Who can come ----

/** Citizens who can take a bow: in the open near the hall, or sheltered in it. */
function yeomen(world: World, owner: number, hall: Building): Squad[] {
  return world.squads.filter((sq) => sq.owner === owner && !sq.destroyed && sq.type.role === 'citizen' && near(sq, hall.x, hall.z, YEOMEN.reach));
}

/** Own foot that can slip away: not fleeing, not in a building. */
function foot(world: World, owner: number, hall: Building): Squad[] {
  return world.squads.filter((sq) => sq.owner === owner && !sq.destroyed && !sq.retreating && sq.garrison < 0 && sq.type.role === 'military' &&
    sq.type.mount === 'none' && sq.gun === null && near(sq, hall.x, hall.z, SMOKE_AWAY.reach));
}

/** The Persian shock squads. */
const shock = (world: World, owner: number): Squad[] =>
  world.squads.filter((sq) => sq.owner === owner && !sq.destroyed && sq.type.nation === 'persians' && sq.type.line === 'shock' && sq.type.special === null);

/** The own capital, its hall and its capture state while an enemy's countdown runs there, else null. */
function falling(world: World, player: number): { city: City; hall: Building; cap: CityCap } | null {
  const city = world.getCity(world.playerStates[player]?.capital ?? -1);
  const cap = city && captureOf(world).cities.get(city.id);
  const hall = city && world.getBuilding(city.townHall);
  return city && cap && hall && city.owner === player && !city.ruined && cap.hallBy >= 0 ? { city, hall, cap } : null;
}

/** Why `player` cannot ring the Last Bell now (short UI text), or null when it can. */
export function lastBellProblem(world: World, player: number): string | null {
  const ps = world.playerStates[player];
  if (ps === undefined || ps.defeated || world.outcome !== null) return 'The battle is over';
  if (ps.bellUsed) return 'The Last Bell has rung already';
  const f = falling(world, player);
  if (f === null) return 'Only while an enemy takes your capital';
  switch (nationOf(world, player)) {
    case 'england': return yeomen(world, player, f.hall).length > 0 ? null : 'No citizens left in town';
    case 'haudenosaunee': return foot(world, player, f.hall).length > 0 ? null : 'No foot near the hall';
    case 'mexica': return levyPairs(world, player, f.hall, LAST_LEVY.reach).length >= 2 ? null : 'Needs two citizens';
    default: return null;
  }
}

/** The `lastBell` command. */
export function ringLastBell(world: World, player: number, cityId: number): void {
  const why = lastBellProblem(world, player);
  const f = falling(world, player);
  if (why !== null || f === null || f.city.id !== cityId) {
    refuse(world, player, why ?? 'Only your capital has a Last Bell');
    return;
  }
  const { city, hall, cap } = f;
  const nation = nationOf(world, player);
  const time = world.time;
  const run: BellRun = { nation, owner: player, city: city.id, by: cap.hallBy, x: hall.x, z: hall.z, at: time, until: time, n: 0, men: [], goal: null };
  world.playerStates[player]!.bellUsed = true;
  START[nation](world, run, city, hall, cap);
  world.events.push({ kind: 'lastBell', nation, city: city.id, owner: player, by: run.by, x: run.x, z: run.z, until: run.until }, world.tick);
  if (STEP[nation] !== undefined) bellRuns(world).push(run);
  // The town goes with the wagon's leaving, after the card that says why.
  if (nation === 'mongols') flipCity(world, city, run.by);
}

/** One tick of every bell that still does something. */
export function stepLastBells(world: World): void {
  const list = bellRuns(world);
  let k = 0;
  for (let i = 0; i < list.length; i++) if (!STEP[list[i]!.nation]!(world, list[i]!)) list[k++] = list[i]!;
  list.length = k;
}

/** Send squads at the enemy near (x, z), free of their army's orders for a while. */
function fight(world: World, squads: Squad[], x: number, z: number): void {
  for (const sq of squads) sq.manualAt = world.time;
  orderAttackMove(world, squads, { kind: 'attackMove', squadIds: squads.map((s) => s.id), target: { x, z }, facing: null, frontage: null });
}

/** Enemy soldiers within `radius` of the hall are shaken (nations/warState.ts) for `time` s from now, and suppressed by `rattle` at least. */
function unnerve(world: World, r: BellRun, radius: number, rattle: number, time = 1, weary = 0): void {
  for (const sq of world.squads) {
    if (sq.destroyed || sq.type.role !== 'military' || !hostile(world, r.owner, sq.owner) || !near(sq, r.x, r.z, radius)) continue;
    const m = warMarks(sq);
    m.shaken = Math.max(m.shaken, world.time + time);
    sq.suppression = Math.max(sq.suppression, rattle);
    if (weary > 0) tire(sq, weary);
  }
}

/** Slow the countdown and the capture bar until `until`. */
function hold(cap: CityCap, until: number, clock: number, bar: number): void {
  cap.bellUntil = until;
  cap.bellClock = clock;
  cap.bellBar = bar;
}

// ---- What each bell does at once ----

type Start = (world: World, r: BellRun, city: City, hall: Building, cap: CityCap) => void;

const START: Readonly<Record<NationId, Start>> = {
  japan(world, r, _city, hall) {
    doorOf(world, hall, 3, spot);
    const sq = world.spawnSquad(r.owner, SAMURAI.unit, { x: spot.x, z: spot.z }, hall.rot, SAMURAI.men);
    boostSquad(world, sq);
    sq.name = 'The Seven';
    sq.rank = SAMURAI.rank;
    sq.levyPop = 0;
    const b = heroBuffOf(sq);
    r.until = b.cryUntil = world.time + SAMURAI.time;
    b.crySpare = SAMURAI.spare;
    fight(world, [sq], hall.x + Math.sin(hall.rot) * 14, hall.z + Math.cos(hall.rot) * 14);
  },
  egypt(world, r, _city, _hall, cap) {
    r.until = world.time + MUD.time;
    hold(cap, r.until, MUD.clock, MUD.clock);
  },
  england(world, r, city, hall) {
    r.until = world.time + YEOMEN.time;
    // Out of the shelters first.
    if (city.bell) ringBell(world, r.owner, city.id, false);
    const st = econOf(world);
    const men = yeomen(world, r.owner, hall);
    releaseCombat(world, men);
    for (const sq of men) {
      r.men.push(man(sq, sq.job !== null && sq.job.kind === 'gather' ? sq.job.building : -1));
      sq.garrison = -1;
      sq.jobQueue.length = sq.queue.length = 0;
      endJob(world, st, sq, false);
      sq.levyPop = sq.type.pop;
      swap(world, sq, YEOMEN.unit);
      sq.rank = YEOMEN.rank;
      setLoose(sq, true);
      const b = heroBuffOf(sq);
      b.cryUntil = r.until;
      b.crySpare = YEOMEN.spare;
    }
    fight(world, men, hall.x, hall.z);
  },
  rome(world, r, city, _hall, cap) {
    cap.hallLeft = cap.hallTotal = ROME_HOLDS.time;
    city.capture = 0;
    r.until = world.time + ROME_HOLDS.time;
    hold(cap, r.until, 1, ROME_HOLDS.bar);
  },
  inca(world, r) {
    r.until = world.time + AVALANCHE.gap * (AVALANCHE.waves - 1);
  },
  mexica(world, r, _city, hall) {
    const men = musterLevy(world, r.owner, levyPairs(world, r.owner, hall, LAST_LEVY.reach).slice(0, LAST_LEVY.most * 2), LAST_LEVY.men);
    fight(world, men, hall.x, hall.z);
  },
  mongols(world, r, city, hall) {
    r.until = world.time + TENT.limit;
    doorOf(world, hall, 3, spot);
    const cart = world.spawnSquad(r.owner, civilTypeId('mongols', 'caravan'), { x: spot.x, z: spot.z }, hall.rot, TENT.men);
    cart.name = 'The Great Tent';
    cart.levyPop = 0;
    cart.delivery = true;
    cart.speedMult = TENT.speed;
    r.men.push(man(cart));
    // The capital leaves with the tent, so the town falls without its owner (ringLastBell flips it).
    city.capital = false;
    world.playerStates[r.owner]!.capital = -1;
    leave(world, r, cart);
  },
  haudenosaunee(world, r, _city, hall, cap) {
    r.until = world.time + SMOKE_AWAY.hide;
    hold(cap, r.until, 0, 0);
    const men = foot(world, r.owner, hall);
    releaseCombat(world, men);
    for (const sq of men) {
      r.men.push(man(sq));
      vanishUntil(sq, r.until);
      sq.manualAt = world.time;
      // Away from the hall, where the enemy crowds.
      const d = Math.max(1, Math.hypot(sq.anchor.x - r.x, sq.anchor.z - r.z));
      go(world, sq, sq.anchor.x + ((sq.anchor.x - r.x) / d) * SMOKE_AWAY.step, sq.anchor.z + ((sq.anchor.z - r.z) / d) * SMOKE_AWAY.step);
    }
  },
  khmer(world, r, _city, hall) {
    r.until = world.time + LOOSE_ELEPHANTS.time;
    for (let i = 0; i < LOOSE_ELEPHANTS.count; i++) {
      const a = hall.rot + (i * 2 * Math.PI) / LOOSE_ELEPHANTS.count;
      const dx = Math.sin(a);
      const dz = Math.cos(a);
      if (!nearestFor(world, r.owner, hall.x + dx * 10, hall.z + dz * 10, 12, spot)) continue;
      const sq = world.spawnSquad(r.owner, LOOSE_ELEPHANTS.unit, { x: spot.x, z: spot.z }, a, 1);
      sq.name = 'Loose elephant';
      sq.levyPop = 0;
      sq.riderless = true;
      setLoose(sq, true);
      sq.speedMult = LOOSE_ELEPHANTS.speed;
      r.men.push(man(sq, -1, dx, dz));
    }
  },
  byzantines(world, r, _city, _hall, cap) {
    r.until = world.time + FIRE_RING.time;
    hold(cap, world.time + FIRE_RING.hold, 0, 0);
  },
  kievan_rus(world, r, city, hall) {
    r.until = world.time + 60;
    const ps = world.playerStates[r.owner]!;
    const type = ps.lineUnit.spear ?? unitForAge('kievan_rus', 'spear', ps.age)!;
    const far = (c: City): number => Math.hypot(c.x - hall.x, c.z - hall.z);
    const towns = world.cities.filter((c) => c.owner === r.owner && c !== city && !c.ruined && !c.migration).sort((a, b) => far(a) - far(b) || a.id - b.id).slice(0, MILITIA.most);
    for (let i = 0; i < Math.max(MILITIA.least, towns.length); i++) {
      // Already on the road when the bell is heard: a run from the far town would come too late.
      const t = towns[i];
      const a = t === undefined ? hall.rot + i : Math.atan2(t.x - hall.x, t.z - hall.z);
      const d = t === undefined ? MILITIA.road : Math.min(MILITIA.road, far(t));
      if (!nearestFor(world, r.owner, hall.x + Math.sin(a) * d, hall.z + Math.cos(a) * d, 24, spot)) continue;
      const sq = spawnFor(world, r.owner, type, spot.x, spot.z, a + Math.PI);
      sq.levyPop = 0;
      sq.speedMult = MILITIA.speed;
      r.men.push(man(sq));
    }
    fight(world, r.men.map((m) => m.sq), hall.x, hall.z);
  },
  chinese(world, r, city, _hall, cap) {
    r.until = world.time + EMPTY_FORT.time;
    hold(cap, r.until, 0, 0);
    for (const b of world.buildings) if (b.city === city.id && b.owner === r.owner) setGate(world, b, false);
  },
  persians(world, r, _city, hall) {
    const st = econOf(world);
    const men = shock(world, r.owner);
    const type = world.playerStates[r.owner]!.lineUnit.shock ?? unitForAge('persians', 'shock', world.playerStates[r.owner]!.age)!;
    const home: Squad[] = men.filter((sq) => !sq.retreating && near(sq, r.x, r.z, TEN_THOUSAND.reach));
    while (home.length < TEN_THOUSAND.guard) {
      doorOf(world, hall, 3, spot);
      const sq = spawnFor(world, r.owner, type, spot.x, spot.z, hall.rot);
      sq.levyPop = 0;
      home.push(sq);
    }
    for (const sq of men) {
      for (let n = sq.type.squadSize - aliveCount(sq); n > 0; n--) reinforce(world, st, sq, null);
      healSquad(sq);
      for (const so of sq.soldiers) so.fatigue = 0;
    }
    fight(world, home, hall.x + Math.sin(hall.rot) * 14, hall.z + Math.cos(hall.rot) * 14);
  },
};

// ---- What goes on after it (true: done) ----

const STEP: Readonly<Partial<Record<NationId, (world: World, r: BellRun) => boolean>>> = {
  egypt(world, r) {
    unnerve(world, r, MUD.radius, MUD.rattle, 1, MUD.tire * SIM_DT);
    return world.time >= r.until;
  },
  england(world, r) {
    if (world.time < r.until) {
      unnerve(world, r, YEOMEN.fear, YEOMEN.rattle);
      return false;
    }
    const st = econOf(world);
    for (const { sq, job } of r.men) {
      setLoose(sq, false);
      if (sq.destroyed || sq.owner !== r.owner || sq.type.role !== 'military') continue;
      const army = world.getArmy(sq.army);
      if (army !== undefined) army.squads.splice(army.squads.indexOf(sq.id), 1);
      sq.army = -1;
      releaseCombat(world, [sq]);
      sq.retreating = false;
      sq.queue.length = 0;
      sq.path = [];
      sq.order = { kind: 'hold' };
      sq.rank = 0;
      delete sq.levyPop;
      swap(world, sq, civilTypeId('england', 'citizen'));
      sq.manualAt = -Infinity;
      const b = world.getBuilding(job);
      if (b !== undefined && b.owner === sq.owner && b.state === 'done' && canGather(sq, b) && countJobs(world, b, 'gather') < gatherLimit(b)) assignJob(world, st, sq, b, 'gather');
    }
    return true;
  },
  inca(world, r) {
    if (world.time < r.at + r.n * AVALANCHE.gap) return false;
    stones(world, r);
    return ++r.n >= AVALANCHE.waves;
  },
  mongols: rollTent,
  haudenosaunee(world, r) {
    if (world.time < r.until) return false;
    const men = r.men.map((m) => m.sq).filter((sq) => !sq.destroyed && !sq.retreating);
    for (const sq of men) {
      warMarks(sq).strike = world.time + SMOKE_AWAY.strike;
      for (const so of sq.soldiers) so.fatigue = 0;
    }
    unnerve(world, r, SMOKE_AWAY.reach, SMOKE_AWAY.rattle, SMOKE_AWAY.shaken);
    const cap = captureOf(world).cities.get(r.city);
    if (cap !== undefined && cap.hallBy >= 0) hold(cap, world.time + SMOKE_AWAY.strike, SMOKE_AWAY.clock, SMOKE_AWAY.clock);
    fight(world, men, r.x, r.z);
    return true;
  },
  khmer: runWild,
  byzantines(world, r) {
    unnerve(world, r, FIRE_RING.fear, FIRE_RING.rattle);
    if ((world.tick + r.owner) % Math.round(FIRE_RING.every * 20) === 0) {
      enemyMen(world, r.owner, r.x, r.z, FIRE_RING.outer, (so, sq, d) => {
        if (d >= FIRE_RING.inner && world.rng.chance(FIRE_RING.ignite)) ignite(world, so, sq);
      });
    }
    return world.time >= r.until;
  },
  kievan_rus(world, r) {
    if (world.time < r.until) return false;
    for (const { sq } of r.men) sq.speedMult = 1;
    return true;
  },
  chinese(world, r) {
    unnerve(world, r, EMPTY_FORT.radius, EMPTY_FORT.rattle, 1, EMPTY_FORT.tire * SIM_DT);
    if (world.time < r.until) return false;
    for (const b of world.buildings) if (b.city === r.city && b.owner === r.owner && b.state === 'done') setGate(world, b, true);
    return true;
  },
};

/** Change a squad's type in place, its wound no bigger than a man of the new type. */
function swap(world: World, sq: Squad, type: string): void {
  retype(world, sq, type);
  boostSquad(world, sq);
  sq.hurt = Math.min(sq.hurt, hpPerMan(sq.type) - 1e-3);
}

/** March a squad to walkable ground near (x, z). */
function go(world: World, sq: Squad, x: number, z: number): boolean {
  if (!nearestFor(world, sq.owner, x, z, 20, spot)) return false;
  const nav = world.map.nav;
  const prev = nav.mover;
  nav.mover = sq.owner;
  const ok = moveSquadTo(nav, sq, spot, Math.atan2(spot.x - sq.anchor.x, spot.z - sq.anchor.z), sq.files, null);
  nav.mover = prev;
  return ok;
}

/** One wave of stones, from the foot of the hall on all sides. */
function stones(world: World, r: BellRun): void {
  const cs = combatStateOf(world);
  const rng = world.rng;
  const hall = world.getBuilding(world.getCity(r.city)?.townHall ?? -1);
  for (let i = 0; i < AVALANCHE.stones; i++) {
    const a = ((i + r.n / AVALANCHE.waves + rng.range(-0.2, 0.2)) * 2 * Math.PI) / AVALANCHE.stones;
    const dx = Math.sin(a);
    const dz = Math.cos(a);
    // The hall's wall lies 6 m out along its axes and more towards its corners.
    const out = 6.4 / Math.max(Math.abs(Math.cos(a - (hall?.rot ?? 0))), Math.abs(Math.sin(a - (hall?.rot ?? 0))));
    const x = r.x + dx * out;
    const z = r.z + dz * out;
    const y = world.groundY(x, z);
    const f = launchFrom(world, cs, 'roundshot', HALL_STONE, r.owner, -1, null, hall?.id ?? -1, x, y, z, x + dx * 10, y, z + dz * 10, 10 / (AVALANCHE.speed * rng.range(0.85, 1.15)), null, null, 'wound');
    f.rolling = true;
    f.proj.roll = AVALANCHE.drag;
    f.structures = false;
  }
}

/** The riderless elephants: out, back through the crowd, out the next side, and at the end away for good. */
function runWild(world: World, r: BellRun): boolean {
  const cs = combatStateOf(world);
  const time = world.time;
  const last = time >= r.until;
  let left = false;
  for (const m of r.men) {
    const sq = m.sq;
    if (sq.destroyed) continue;
    const far = !near(sq, r.x, r.z, LOOSE_ELEPHANTS.run - 6);
    if (last && (!near(sq, r.x, r.z, LOOSE_ELEPHANTS.run + 30) || time >= r.until + 15)) {
      vanish(sq);
      continue;
    }
    left = true;
    // Whatever combat or its owner tells it, it runs on.
    if (sq.order !== m.order || !sq.moving) {
      if (m.order !== null && far && !last) {
        const dx = m.dx;
        m.dx = -m.dz;
        m.dz = dx;
      }
      releaseCombat(world, [sq]);
      const d = LOOSE_ELEPHANTS.run + (last ? 45 : 0);
      if (!go(world, sq, r.x + m.dx * d, r.z + m.dz * d)) [m.dx, m.dz] = [m.dz, -m.dx];
      m.order = sq.order;
    }
    const beast = sq.soldiers.find((so) => so.alive);
    // Jigonhsasee's truce holds beasts too: it runs on and treads on nobody.
    if (beast === undefined || truced(sq, time)) continue;
    const { x, z } = beast.pos;
    const reach = LOOSE_ELEPHANTS.tread + sq.type.radius;
    const n = cs.hash.query(x, z, reach, cs.nbuf);
    // A copy: hits use the same buffer.
    for (const j of cs.nbuf.slice(0, n)) {
      const so = cs.items[j]!;
      const vsq = cs.itemSquad[j]!;
      if (!so.alive || vsq.garrison >= 0 || vsq.type.mass >= sq.type.mass || time - cs.impactAt[so.id]! < LOOSE_ELEPHANTS.again || Math.hypot(so.pos.x - x, so.pos.z - z) > reach) continue;
      cs.impactAt[so.id] = time;
      markAttacked(world, vsq, sq);
      hitShare(world, cs, so, vsq, sq, LOOSE_ELEPHANTS.harm, 'charge', x, z, FORCE_CHARGE);
      if (so.alive) knockDown(world, cs, so, vsq, x, z, 1);
    }
  }
  return !left;
}

// ---- The Great Tent on its wagon ----

/** Pick the way out with the fewest enemies on it and ground for a hall at its end, and roll. */
function leave(world: World, r: BellRun, cart: Squad): void {
  const foes = world.squads.filter((sq) => !sq.destroyed && sq.type.role === 'military' && hostile(world, r.owner, sq.owner));
  const ways: { x: number; z: number; clear: number }[] = [];
  for (let i = 0; i < 24; i++) {
    const a = (i * Math.PI) / 12;
    for (let d = TENT.away + 12; d <= TENT.most; d += 34) {
      const x = r.x + Math.sin(a) * d;
      const z = r.z + Math.cos(a) * d;
      if (x < 20 || z < 20 || x > world.map.width - 20 || z > world.map.depth - 20) continue;
      let clear = 200 - d * 0.25;
      for (const f of foes) {
        // How close the way (its near half) passes to the enemy.
        for (const k of [0.15, 0.4, 0.7]) clear = Math.min(clear, Math.hypot(r.x + Math.sin(a) * d * k - f.anchor.x, r.z + Math.cos(a) * d * k - f.anchor.z));
      }
      ways.push({ x, z, clear });
    }
  }
  ways.sort((a, b) => b.clear - a.clear || a.x - b.x || a.z - b.z);
  for (const w of ways) {
    const at = site(world, r, w.x, w.z);
    if (at === null || !walkTo(world, cart, at.x, at.z, 0)) continue;
    const end = cart.path[cart.path.length - 1]!;
    if (Math.hypot(end.x - at.x, end.z - at.z) > 8) continue;
    r.goal = at;
    return;
  }
}

/** Ground for the tent near (x, z), far enough from the old hall. */
function site(world: World, r: BellRun, x: number, z: number): { x: number; z: number } | null {
  const at = fitSpot(world, r.owner, 'town_hall', x, z, 0, 12, 12);
  return at !== null && Math.hypot(at.x - r.x, at.z - r.z) >= TENT.away ? at : null;
}

/** The wagon rolls. It is lost with its last man, or when it is still near the old hall at the end. */
function rollTent(world: World, r: BellRun): boolean {
  const cart = r.men[0]!.sq;
  if (world.playerStates[r.owner]!.defeated) return true;
  const away = !cart.destroyed && !near(cart, r.x, r.z, TENT.away);
  const late = world.time >= r.until;
  if (cart.destroyed || (late && !away)) {
    vanish(cart);
    defeat(world, r.owner, r.by);
    return true;
  }
  if (cart.moving && !late) return false;
  const { x, z } = cart.anchor;
  const at = away ? (site(world, r, x, z) ?? (late ? clearSpot(world, r.owner, 'town_hall', x, z, 0, 12, 12) : null)) : null;
  if (at !== null) {
    vanish(cart);
    const hall = placeBuilding(world, r.owner, 'town_hall', at.x, at.z, 0, -1, true);
    hall.integrity *= TENT.integrity;
    foundCity(world, econOf(world), hall);
    return true;
  }
  // Stopped short, by its owner or by a crowd: on again.
  if ((world.tick + r.owner) % 40 === 0 && r.goal !== null) walkTo(world, cart, r.goal.x, r.goal.z, 0);
  return false;
}
