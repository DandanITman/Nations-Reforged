// Attack waves (docs/TECH.md section 25.5): the home army gathers at its rally point; when it holds a
// wave's worth of soldiers (difficulty.firstWave x the nation's waveSize, more each wave), or the first
// attack time has come, it weighs the target ONCE: it waits a while for a general (only a led army can take
// a city), for siege in training and for odds against the defenders it knows. Then most of it leaves as a
// wave (a guard stays, more for wall builders) with the general, the siege and a supply wagon, and a Raid
// group splits off by the personality's raid share. From there on it is committed (armies/ctx.ts): Conquer
// City on the target (Chain Conquest at Hard and Expert), Siege when the walls are strong and it has nothing
// to break them. With no leader it goes out to sack: it burns what stands outside the walls, place after
// place, and comes home. A wave that took its city goes on to the next while strong enough; one that is
// beaten (armies.ts) goes home once and the AI regroups; one that stalls comes home.

import { ATTACK_AREA, DOCTRINES } from '../../../data/armies';
import { leadsArmies } from '../../../data/units';
import { CAPTURE } from '../../../data/forts';
import { allied, hostile } from '../../cities/sides';
import { aliveMen } from '../../combat/health';
import { attackAreaOnRegion, squadStrength } from '../../armies';
import { isTarget } from '../../structures';
import type { ArmyOrder, Building, City, Squad } from '../../types';
import { fightingMen, regroupTime, type ArmyManager } from './armies';
import { stepCamp } from './camp';
import { foeAtHome } from './defence';
import { dist } from './ctx';
import { pickRaiders, raidRegion } from './detachments';
import { canBreach, isFast, isFighter } from './forces';
import type { KnownCity } from './perception';
import { CLOCK_WORTH, targetScore } from './strategist';
import {
  BREACHERS_WANTED,
  CHAIN_MAX,
  CITY_DEFENCE_R,
  GUARD_SHARE,
  GUARD_WALL_SHARE,
  RETURN_MAX,
  RETURN_NEAR,
  STRONG_TOWERS,
  STRONG_WALL_HP,
  TOWER_WORTH,
  WAVE_GO_ON,
  WAVE_GROW,
  WAVE_INTERVAL,
  WAVE_MAX_GROW,
  WAVE_MIN_SHARE,
  WAVE_PRESSURE,
  WAVE_RESUME,
  WAVE_STALL,
  WAVE_WAIT,
} from './tuning';

/**
 * Send ordinary replacements at most this often (s), once near the target and down this share of
 * soldiers or too weak to engage. Missing siege support sets out as soon as it is ready.
 */
const REINFORCE_EVERY = 90;
const REINFORCE_LOST = 0.2;
/** The wave is near its target when its lead squad is this close to the city (m). */
const NEAR_TARGET = 200;
/** Getting this much closer to the target counts as progress (m). */
const PROGRESS_STEP = 10;
/** A sack burns enemy buildings at least this far from the city's centre and its walls (m), this many places at most. */
const SACK_CLEAR = 62;
const SACK_WALL = 22;
const SACK_MOST = 3;
/** Two sack circles nearer to each other than this are the same place (m). */
const SACK_STEP = 15;
/** The wave stands off a city it knows nothing to burn at, without a region, this far out (m). */
const PRESSURE_OUT = 130;
/** A wave's expected pace on the march, to time its arrival (m/s). */
const WAVE_PACE = 2.4;
/**
 * A wave stays this long in a city it took before it goes on (s): its Conquer City leaves a garrison
 * on its next think and starts to heal.
 */
const SETTLE = 20;
/** A wave whose order the sim refused gets it again after this long (s). */
const REORDER_AFTER = 3;
/** A siege storms the city once its water has been cut this long (s); a siege or pressure wave looks again this often (s). */
const SIEGE_STORM = 90;
const SIEGE_RECHECK = 10;

const centre = { x: 0, z: 0 };
const waveList: Squad[] = [];
const raidList: Squad[] = [];

/** Soldiers the next wave waits for. */
export function waveSize(mgr: ArmyManager): number {
  return mgr.m.difficulty.firstWave * mgr.m.personality.waveSize * (1 + Math.min(WAVE_MAX_GROW, WAVE_GROW * mgr.m.difficulty.waveGrow * mgr.waves));
}

/** One think of the wave: watch it while out or on its way home, else launch one when ready. */
export function stepWave(mgr: ArmyManager): void {
  if (mgr.busy(mgr.wave)) watch(mgr);
  else if (ready(mgr)) launch(mgr);
}

// ---- Launch ----

function ready(mgr: ArmyManager): boolean {
  const m = mgr.m;
  const strat = mgr.strat;
  const time = m.world.time;
  const t = strat.target;
  // An enemy army by one of its cities is dealt with first; a small raid is the guard's work and holds nobody back
  // (the time a wave has waited still counts meanwhile).
  if (foeAtHome(mgr, HOME_CLEAR)) return false;
  if ((!lastCall(mgr) && ((strat.phase !== 'build' && strat.phase !== 'defend') || time < strat.regroupUntil)) || t === null || mgr.home.id < 0 || mgr.home.setup !== 0) {
    mgr.readySince = Number.NaN;
    return false;
  }
  const need = waveSize(mgr);
  // The last chance to stop a countdown that wins the enemy the match: whoever is home goes, whatever the odds.
  if (lastCall(mgr)) return mgr.homeSoldiers > 0;
  const ps = m.world.player(m.me);
  const capped = ps.pop >= ps.popCap - 4;
  const interval = WAVE_INTERVAL * m.difficulty.think * m.personality.waveEvery;
  // The first attack time is when the wave should strike: it leaves a march earlier.
  const march = mgr.rallyX === mgr.rallyX ? dist(mgr.rallyX, mgr.rallyZ, t.x, t.z) / WAVE_PACE : 0;
  const due = time + march >= m.difficulty.firstAttack;
  const enough =
    mgr.homeSoldiers >= need ||
    (mgr.homeSoldiers >= need * WAVE_MIN_SHARE && (due || capped || (mgr.waves > 0 && time - mgr.lastWaveEnd >= interval)));
  // Easy and Normal hold the first wave until firstLeave and rest between waves (play-test round 11).
  if (!enough || time < m.difficulty.firstLeave || time - mgr.lastWaveEnd < m.difficulty.waveRest) {
    mgr.readySince = Number.NaN;
    return false;
  }
  // Rush protection (GDD 13.4): a capital's first minutes are left alone (the wave arrives after them).
  if (t.capital && time + march < CAPTURE.rushGuard + 30) return false;
  if (mgr.readySince !== mgr.readySince) mgr.readySince = time;
  // The one weighing, before it goes: a leader, engines on their way, and odds against the defenders it knows.
  const waited = time - mgr.readySince;
  const f = m.forces;
  if (!mgr.homeGeneral && waited < LEADER_WAIT) return false;
  if ((t.capital || t.pieces > 0) && f.breachers < BREACHERS_WANTED && f.breachersAll > f.breachers && waited < WAVE_WAIT) return false;
  if (!capped && waited < ODDS_WAIT && Math.min(mgr.homeStrength * (1 - GUARD_SHARE), waveMost(mgr)) < LAUNCH_ODDS * defenders(mgr, t)) return false;
  return !m.slips();
}

/** No wave leaves within this long of an enemy army by one of its cities (s). */
const HOME_CLEAR = 30;
/** Only a led army can take a city: a wave with no general at home waits this long for one before it goes out to sack (s). */
const LEADER_WAIT = 180;
/** A wave waits until it is worth LAUNCH_ODDS x the defenders it knows, this long at most (s). */
const LAUNCH_ODDS = 1.1;
const ODDS_WAIT = 150;

/** Time a wave needs at a city to stop a countdown in it (s). */
const CLOCK_FIGHT = 300;

/** The target holds a countdown that wins the enemy the match, and a wave must leave now to be in time. */
function lastCall(mgr: ArmyManager): boolean {
  const t = mgr.strat.target;
  const clock = mgr.m.seen.clock;
  if (t === null || t.id !== clock.city) return false;
  const march = mgr.rallyX === mgr.rallyX ? dist(mgr.rallyX, mgr.rallyZ, t.x, t.z) / WAVE_PACE : 0;
  return clock.endsAt - mgr.m.world.time < march + CLOCK_FIGHT;
}

/** What the AI knows to defend `t`: every enemy squad it remembers there, or that enemy's army seen elsewhere, and the towers. */
function defenders(mgr: ArmyManager, t: KnownCity): number {
  const seen = mgr.m.seen;
  const army = seen.armies.find((a) => a.owner === t.owner)?.strength ?? 0;
  return Math.max(army, seen.strengthNear(t.x, t.z, Math.max(CITY_DEFENCE_R, t.wallR + 25), t.owner, Infinity)) + t.towers * TOWER_WORTH;
}

/**
 * Most fighters a wave takes: Easy and Normal send waveTake x the wave size (play-test round 11), but Normal at
 * least WAVE_SHARE of its army, or it trickles out in handfuls while most of it stands at home.
 */
function waveMost(mgr: ArmyManager): number {
  const d = mgr.m.difficulty;
  if (d.waveTake <= 0 || lastCall(mgr)) return Infinity;
  return Math.max(d.waveTake * waveSize(mgr), d.id === 'easy' ? 0 : mgr.homeSoldiers * WAVE_SHARE);
}
const WAVE_SHARE = 0.6;

function launch(mgr: ArmyManager): void {
  const m = mgr.m;
  const t = mgr.strat.target!;
  const time = m.world.time;
  pickWave(mgr, waveList);
  if (waveList.length === 0) return;
  // The raid group by personality, from the wave's riders.
  raidList.length = 0;
  const region = mgr.busy(mgr.raid) || lastCall(mgr) ? -1 : raidRegion(mgr);
  if (region >= 0) pickRaiders(waveList, raidList, m.personality.raidShare);
  // Not when it would leave too small a wave.
  if (fightingMen(waveList) - fightingMen(raidList) < waveSize(mgr) * WAVE_MIN_SHARE) raidList.length = 0;
  if (raidList.length > 0) {
    for (let i = 0; i < raidList.length; i++) waveList.splice(waveList.indexOf(raidList[i]!), 1);
  }
  if (waveList.length === 0) return;
  const order = waveOrder(mgr, t, waveList);
  if (!mgr.create(mgr.wave, waveList, order)) return;
  mgr.waves++;
  mgr.attacks++;
  mgr.waveTarget = t.id;
  mgr.waveStart = time;
  resetProgress(mgr);
  mgr.waveSoldiers0 = fightingMen(waveList);
  mgr.readySince = Number.NaN;
  mgr.recalled = false;
  mgr.recalls = 0;
  mgr.sacked = 0;
  if (mgr.waves === 1) mgr.messages.say('firstAttack', t.name);
  if (raidList.length > 0 && mgr.create(mgr.raid, raidList, { kind: 'raid', region })) {
    mgr.raids++;
    mgr.attacks++;
  }
}

/**
 * Split the home army: a guard stays (ranged and spears first, more for wall builders, none when the
 * army is small), the rest goes with one general, the siege and a free supply wagon.
 */
function pickWave(mgr: ArmyManager, out: Squad[]): void {
  const m = mgr.m;
  out.length = 0;
  const home = mgr.squadsOf(mgr.home, mgr.list);
  let total = 0;
  let fighters = 0;
  for (let i = 0; i < home.length; i++) {
    total += squadStrength(home[i]!);
    if (isFighter(home[i]!)) fighters++;
  }
  const need = lastCall(mgr) ? 0 : total * (GUARD_SHARE + GUARD_WALL_SHARE * m.personality.wallEagerness);
  let kept = 0;
  const guard = mgr.list2;
  guard.length = 0;
  // Do not post the only gunners or their only spear screen on the walls.
  // Pick a pair before allocating the guard so both can go even on a capped wave.
  const most = waveMost(mgr);
  const guns = home.find((s) => isFighter(s) && s.type.line === 'gunpowder');
  const pikes = guns && home.find((s) => isFighter(s) && s.type.line === 'spear');
  const pair = guns && pikes && guns.soldiers.length + pikes.soldiers.length <= most;
  if (pair) {
    // This is a scratch list. Keep every other squad in its original order.
    const priority = (s: Squad): number => s === pikes ? 0 : s === guns ? 1 : 2;
    home.sort((a, b) => priority(a) - priority(b));
  }
  if (fighters >= 4) {
    // Ranged first (they hold walls), but at most half of them: a wave needs its own. Then spears, then the rest of
    // the foot; never riders.
    let bows = Math.ceil(home.reduce((n, s) => n + (isFighter(s) && !isFast(s) && s.type.ranged !== null ? 1 : 0), 0) / 2);
    for (let pass = 0; pass < 3 && kept < need; pass++) {
      for (let i = 0; i < home.length && kept < need; i++) {
        const sq = home[i]!;
        if (pair && i < 2) continue;
        if (!isFighter(sq) || isFast(sq) || guard.includes(sq)) continue;
        const cls = sq.type.ranged !== null ? 0 : sq.type.line === 'spear' ? 1 : 2;
        if (cls !== pass || (cls === 0 && bows-- <= 0)) continue;
        guard.push(sq);
        kept += squadStrength(sq);
      }
    }
  }
  let generals = 0;
  // Easy and Normal send fighters up to waveTake x the wave size (at least one squad); the rest stays
  // home (play-test round 11).
  let sent = 0;
  for (let i = 0; i < home.length; i++) {
    const sq = home[i]!;
    if (guard.includes(sq)) continue;
    if (sq.type.special === 'general' && generals++ > 0) continue;
    if (isFighter(sq)) {
      const alive = aliveMen(sq);
      if (sent > 0 && sent + alive > most) continue;
      sent += alive;
    }
    out.push(sq);
  }
  // Supply wagons go along into enemy land.
  const free = m.forces.free;
  for (let i = 0; i < free.length; i++) if (free[i]!.type.role === 'supply') out.push(free[i]!);
}

/** The wave's order on `t` for the squads going. */
function waveOrder(mgr: ArmyManager, t: KnownCity, squads: readonly Squad[]): ArmyOrder {
  const m = mgr.m;
  let general = false;
  let breach = 0;
  let rams = 0;
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    // A hero leads like a general (play-test round 10).
    if (leadsArmies(sq.type)) general = true;
    if (canBreach(sq.type)) breach++;
    if (sq.type.gun === 'ram' || sq.type.gun === 'ladder') rams++;
  }
  const id = m.difficulty.id;
  // Easy opens with a sack: a new player gets one attack that is not after the city itself.
  const opening = id === 'easy' && mgr.waves + (mgr.waveTarget < 0 ? 1 : 0) <= 1;
  if (!general || opening) return sack(mgr, t);
  // Foot burn gates and halls (GDD 13.1), so only strong walls ask for engines, rams or ladders.
  const strong = t.towers >= STRONG_TOWERS || t.wallHp >= STRONG_WALL_HP;
  if (strong && breach === 0 && rams === 0) return { kind: 'siege', city: t.id };
  if (id === 'hard' || id === 'expert') {
    const list = chainList(mgr, t, breach > 0);
    if (list.length > 1) return { kind: 'chainConquest', cities: list };
  }
  return { kind: 'conquer', city: t.id };
}

/** True for an enemy building the AI has seen standing, that an army can attack (map sites are taken, not burnt). */
const burnable = (m: ArmyManager['m'], b: Building): boolean =>
  b.state !== 'razed' && !b.concealed && b.type !== 'town_hall' && isTarget(b) && hostile(m.world, m.me, b.owner) && m.world.vision.buildingSeen(m.me, b);

/**
 * A wave that cannot take `t` sacks it: Attack Area on the seen enemy building nearest the wave that stands
 * clear of the hall and the walls; with none known, on the region's centre, else it holds ground before the city.
 */
function sack(mgr: ArmyManager, t: KnownCity): ArmyOrder {
  const m = mgr.m;
  // The wonder that is about to win the match comes first, wherever it stands.
  const wonder = t.id === m.seen.clock.city ? m.world.getBuilding(m.seen.clock.building) : undefined;
  if (wonder !== undefined) return { kind: 'attackRegion', x: wonder.x, z: wonder.z, r: ATTACK_AREA.radius };
  mgr.centreOf(mgr.wave.id >= 0 ? mgr.wave : mgr.home, centre);
  const clear = Math.max(SACK_CLEAR, t.wallR + SACK_WALL);
  let best: Building | null = null;
  let bestD = Infinity;
  for (const b of m.world.buildings) {
    if (b.owner !== t.owner || !burnable(m, b) || dist(b.x, b.z, t.x, t.z) < clear) continue;
    const d = dist(b.x, b.z, centre.x, centre.z);
    if (d < bestD) {
      bestD = d;
      best = b;
    }
  }
  if (best !== null) return { kind: 'attackRegion', x: best.x, z: best.z, r: ATTACK_AREA.radius };
  const area = t.region >= 0 ? attackAreaOnRegion(m.world, t.region) : null;
  if (area !== null) return area;
  const cx = mgr.rallyX === mgr.rallyX ? mgr.rallyX : mgr.m.world.map.width / 2;
  const cz = mgr.rallyZ === mgr.rallyZ ? mgr.rallyZ : mgr.m.world.map.depth / 2;
  const d = Math.max(1e-6, dist(cx, cz, t.x, t.z));
  const out = Math.min(PRESSURE_OUT, d * 0.5);
  return { kind: 'holdArea', x: t.x + ((cx - t.x) / d) * out, z: t.z + ((cz - t.z) / d) * out, r: 50 };
}

/** The wave stands in its sack circle and nothing in it is left to burn or fight: on to the next place, or home. */
function sackDone(mgr: ArmyManager, o: Extract<ArmyOrder, { kind: 'attackRegion' }>): boolean {
  const m = mgr.m;
  mgr.centreOf(mgr.wave, centre);
  if (!(dist(centre.x, centre.z, o.x, o.z) <= o.r + ATTACK_AREA.leash)) return false;
  if (m.seen.strengthNear(o.x, o.z, o.r + ATTACK_AREA.leash, -1, 5) > 0) return false;
  return !m.world.buildings.some((b) => dist(b.x, b.z, o.x, o.z) <= o.r && burnable(m, b));
}

/** Chain Conquest: the target first, then the next weakest known enemy cities (a capital last, with siege). */
function chainList(mgr: ArmyManager, first: KnownCity, breach: boolean): number[] {
  const m = mgr.m;
  const out = [first.id];
  const home = m.forces.capital;
  if (home === null) return out;
  const list = m.seen.cities;
  while (out.length < CHAIN_MAX) {
    let best: KnownCity | null = null;
    let bestS = Infinity;
    for (let i = 0; i < list.length; i++) {
      const c = list[i]!;
      if (!c.live || c.neutral || c.reach === 2 || out.includes(c.id) || (c.capital && !breach)) continue;
      const s = targetScore(c, home.x, home.z, breach) + (c.capital ? 1000 : 0) - (c.id === m.seen.clock.city ? CLOCK_WORTH : 0);
      if (s < bestS) {
        bestS = s;
        best = c;
      }
    }
    if (best === null) break;
    out.push(best.id);
  }
  return out;
}

// ---- Watch ----

function watch(mgr: ArmyManager): void {
  const m = mgr.m;
  const s = mgr.wave;
  const a = mgr.armyOf(s);
  if (a === undefined || s.setup !== 0) return;
  const time = m.world.time;
  if (s.returning) {
    mgr.centreOf(s, centre);
    if (time - s.returnAt >= RETURN_MAX || nearOwnCity(mgr, centre.x, centre.z)) {
      if (mgr.merge(s)) {
        mgr.lastWaveEnd = time;
        mgr.waveTarget = -1;
      }
    }
    return;
  }
  // The wave lost its doctrine's share (or is already falling back): it failed; it falls back and the AI regroups.
  if (a.order.kind === 'retreat' || mgr.beaten(s)) {
    if (a.order.kind !== 'retreat') {
      mgr.sendHome(s);
      if (!s.returning) return;
    } else {
      s.returning = true;
      s.returnAt = time;
    }
    mgr.strat.regroupUntil = Math.max(mgr.strat.regroupUntil, time + regroupTime(mgr));
    mgr.lastWaveEnd = time;
    // Said to the player who beat it, so only when that is a human.
    const owner = m.world.getCity(mgr.waveTarget)?.owner;
    if (owner !== undefined && m.world.players[owner]?.isHuman === true && hostile(m.world, m.me, owner)) mgr.messages.say('waveBroken');
    return;
  }
  if (mgr.recalled) return;
  // The sim refused the order (the general died on the way, say): give the order again for the target.
  if (a.order.kind === 'none') {
    if (time - s.since >= REORDER_AFTER && time - mgr.reorderAt >= REORDER_AFTER) {
      mgr.reorderAt = time;
      const t = mgr.m.seen.city(mgr.waveTarget);
      if (t === undefined) mgr.sendHome(s);
      else mgr.order(s, waveOrder(mgr, t, mgr.squadsOf(s, mgr.list)));
    }
    return;
  }
  if (a.order.kind === 'chainConquest') chainTarget(mgr, a.order.cities);
  if (targetDone(mgr, a.order)) {
    // A city taken: the army leaves its garrison and heals a little before it goes on.
    const city = m.world.getCity(mgr.waveTarget);
    if (mgr.doneAt !== mgr.doneAt) mgr.doneAt = time;
    if (city !== undefined && !city.ruined && city.owner === m.me && time - mgr.doneAt < SETTLE) return;
    onToNext(mgr);
    return;
  }
  mgr.doneAt = Number.NaN;
  const kind = a.order.kind;
  if ((kind === 'siege' || kind === 'attackRegion' || kind === 'holdArea') && storm(mgr, kind === 'siege')) return;
  if (a.order.kind === 'attackRegion' && sackDone(mgr, a.order)) {
    const t = m.seen.city(mgr.waveTarget);
    const next = t !== undefined && mgr.sacked + 1 < SACK_MOST ? sack(mgr, t) : null;
    if (next === null || next.kind !== 'attackRegion' || dist(next.x, next.z, a.order.x, a.order.z) < SACK_STEP) mgr.sendHome(s);
    else if (mgr.order(s, next)) {
      mgr.sacked++;
      resetProgress(mgr);
    }
    return;
  }
  // No way forward: come home and try again later. Progress is getting closer, the target's walls or
  // hall losing integrity, fighting, filling the capture bar, or holding its water cut in a siege; a
  // slow siege train keeps progressing.
  const city = m.world.getCity(mgr.waveTarget);
  if (progressed(mgr, city, kind === 'siege')) mgr.progressAt = time;
  const limit = kind === 'attackRegion' || kind === 'holdArea' ? WAVE_PRESSURE : WAVE_STALL;
  if (time - mgr.progressAt > limit) {
    mgr.sendHome(s);
    mgr.strat.regroupUntil = Math.max(mgr.strat.regroupUntil, time + regroupTime(mgr) * 0.5);
    return;
  }
  supply(mgr);
  // Play-test round 5: the general pitches a siege camp near the target, out of tower reach (camp.ts).
  stepCamp(mgr);
  if (city !== undefined) reinforce(mgr, leadDistance(mgr, city.x, city.z) < NEAR_TARGET);
}

/** The wave made progress since the last think (and the marks move on). */
function progressed(mgr: ArmyManager, city: City | undefined, siege: boolean): boolean {
  const m = mgr.m;
  if (city === undefined) return false;
  let any = false;
  if (city.capturer === m.me && city.capture > 0) any = true;
  if (siege && city.waterCut) any = true;
  mgr.centreOf(mgr.wave, centre);
  const d = dist(centre.x, centre.z, city.x, city.z);
  if (d < mgr.progressDist - PROGRESS_STEP) {
    mgr.progressDist = d;
    any = true;
  }
  const t = m.seen.city(city.id);
  if (t !== undefined) {
    if (t.hallShare < mgr.progressHall - 0.01) any = true;
    if (t.wallHp < mgr.progressWall - 50) any = true;
    mgr.progressHall = Math.min(mgr.progressHall, t.hallShare);
    mgr.progressWall = Math.min(mgr.progressWall, t.wallHp);
  }
  if (!any) {
    const list = mgr.squadsOf(mgr.wave, mgr.list2);
    for (let i = 0; i < list.length && !any; i++) if (list[i]!.engaged || list[i]!.target >= 0) any = true;
  }
  return any;
}

/** A new target: progress is counted from here. */
export function resetProgress(mgr: ArmyManager): void {
  mgr.progressAt = mgr.m.world.time;
  mgr.progressDist = Infinity;
  mgr.progressHall = Infinity;
  mgr.progressWall = Infinity;
  mgr.doneAt = Number.NaN;
  mgr.cutSince = Number.NaN;
}

/**
 * A siege or a pressure wave turns into a storm (Conquer City) once it can: a general and engines
 * that can break the walls joined it, or a siege has held the city's water cut long enough (thirst wears
 * its defenders down). True when the new order was given. Play-test
 * round 13 (conquer): a Siege order with engines, rams or ladders along bombards and storms by itself
 * meanwhile (armies/orders/assault.ts orderSiege), a capital too.
 */
function storm(mgr: ArmyManager, siege: boolean): boolean {
  const m = mgr.m;
  const time = m.world.time;
  const id = mgr.waveTarget;
  const city = m.world.getCity(id);
  const t = m.seen.city(id);
  if (city === undefined || t === undefined) return false;
  if (!siege || !city.waterCut) mgr.cutSince = Number.NaN;
  else if (mgr.cutSince !== mgr.cutSince) mgr.cutSince = time;
  if (time - mgr.reorderAt < SIEGE_RECHECK) return false;
  let order = waveOrder(mgr, t, mgr.squadsOf(mgr.wave, mgr.list));
  if (order.kind === 'siege') {
    if (!siege || !(time - mgr.cutSince >= SIEGE_STORM)) return false;
    order = { kind: 'conquer', city: id };
  } else if (order.kind !== 'conquer' && order.kind !== 'chainConquest') return false;
  mgr.reorderAt = time;
  if (!mgr.order(mgr.wave, order)) return false;
  resetProgress(mgr);
  return true;
}

/**
 * Chain Conquest: the wave's target is the first city of the chain not yet taken (the army works down
 * the list), so progress, reinforcements and the next target follow the city it is on now.
 */
function chainTarget(mgr: ArmyManager, cities: readonly number[]): void {
  for (let i = 0; i < cities.length; i++) {
    const id = cities[i]!;
    if (cityDone(mgr, id)) continue;
    if (id !== mgr.waveTarget) {
      mgr.waveTarget = id;
      mgr.waveStart = mgr.m.world.time;
      resetProgress(mgr);
    }
    return;
  }
}

/** Supply wagons made while the wave is out follow it. */
function supply(mgr: ArmyManager): void {
  const m = mgr.m;
  const free = m.forces.free;
  let ids: number[] | null = null;
  for (let i = 0; i < free.length; i++) {
    if (free[i]!.type.role !== 'supply') continue;
    ids ??= [];
    ids.push(free[i]!.id);
  }
  if (ids !== null) m.issue({ kind: 'armyAdd', player: m.me, army: mgr.wave.id, squadIds: ids }, 1);
}

/** The wave's city (every city of a chain) is taken, destroyed or no longer an enemy's. */
function targetDone(mgr: ArmyManager, order: ArmyOrder): boolean {
  if (order.kind === 'chainConquest') {
    for (let i = 0; i < order.cities.length; i++) if (!cityDone(mgr, order.cities[i]!)) return false;
    return true;
  }
  return cityDone(mgr, mgr.waveTarget);
}

function cityDone(mgr: ArmyManager, id: number): boolean {
  const m = mgr.m;
  const city = m.world.getCity(id);
  return city === undefined || city.ruined || allied(m.world, m.me, city.owner);
}

/** The land is quiet again: a called back wave that kept most of its soldiers goes on with its attack. */
export function resumeWave(mgr: ArmyManager): boolean {
  const t = mgr.m.seen.city(mgr.waveTarget);
  if (t === undefined || !t.live || cityDone(mgr, t.id) || waveSoldiers(mgr) < mgr.waveSoldiers0 * WAVE_RESUME) return false;
  if (!mgr.order(mgr.wave, waveOrder(mgr, t, mgr.squadsOf(mgr.wave, mgr.list)))) return false;
  resetProgress(mgr);
  return true;
}

/** A won wave goes on to the next target while it kept enough soldiers; else it comes home. */
function onToNext(mgr: ArmyManager): void {
  const m = mgr.m;
  const s = mgr.wave;
  const next = mgr.strat.target;
  const soldiers = waveSoldiers(mgr);
  const list = mgr.squadsOf(s, mgr.list);
  if (next !== null && next.id !== mgr.waveTarget && !mgr.strat.defending && soldiers >= mgr.waveSoldiers0 * WAVE_GO_ON) {
    if (mgr.order(s, waveOrder(mgr, next, list))) {
      mgr.waveTarget = next.id;
      mgr.waveStart = m.world.time;
      resetProgress(mgr);
      mgr.attacks++;
    }
    return;
  }
  mgr.sendHome(s);
}

/** Send a leader to a wave without one, and the missing siege train even when the waiting infantry have taken no losses. */
function reinforce(mgr: ArmyManager, near: boolean): void {
  const m = mgr.m;
  const time = m.world.time;
  if (mgr.strat.defending || !Number.isNaN(mgr.defendKey) || mgr.home.id < 0) return;
  // Only a led army can take a city: a general or hero trained since the wave left goes after it.
  if (!mgr.squadsOf(mgr.wave, mgr.list2).some((q) => leadsArmies(q.type))) {
    const leader = mgr.squadsOf(mgr.home, mgr.list).find((q) => leadsArmies(q.type) && !q.engaged);
    if (leader !== undefined) {
      m.issue({ kind: 'armyAdd', player: m.me, army: mgr.wave.id, squadIds: [leader.id] }, 1);
      return;
    }
  }
  const replace = near && time - mgr.reinforceAt >= REINFORCE_EVERY &&
    (waveSoldiers(mgr) <= mgr.waveSoldiers0 * (1 - REINFORCE_LOST) || tooWeak(mgr));
  const target = m.seen.city(mgr.waveTarget);
  let missing = target && (target.capital || target.pieces > 0) ? BREACHERS_WANTED : 1;
  // Count engines already on their way as well as those firing at the front.
  for (const sq of mgr.squadsOf(mgr.wave, mgr.list2)) if (canBreach(sq.type)) missing--;
  if (!replace && missing <= 0) return;
  const home = mgr.squadsOf(mgr.home, mgr.list);
  const guardNeed = m.forces.strength * (GUARD_SHARE + GUARD_WALL_SHARE * m.personality.wallEagerness);
  let spare = mgr.homeStrength - guardNeed;
  const send = mgr.list2;
  send.length = 0;
  // Guns belong to the assault, as at launch. Leave the foot guarding the rally point.
  for (let i = 0; i < home.length && missing > 0; i++) {
    const sq = home[i]!;
    if (!canBreach(sq.type) || sq.engaged) continue;
    send.push(sq);
    spare -= squadStrength(sq);
    missing--;
  }
  const support = send.length;
  if (!replace && support === 0) return;
  for (let i = 0; replace && i < home.length && spare > 0; i++) {
    const sq = home[i]!;
    if (!isFighter(sq) && (sq.type.gun === null || sq.engaged || send.includes(sq))) continue;
    const s = squadStrength(sq);
    if (s > spare && send.length > 0) continue;
    send.push(sq);
    spare -= s;
  }
  // Worth a walk across the map only in numbers (or for siege engines).
  let engines = 0;
  for (let i = 0; i < send.length; i++) if (send[i]!.type.gun !== null) engines++;
  if (send.length < 2 && engines === 0) return;
  const ids: number[] = [];
  for (let i = 0; i < send.length; i++) ids.push(send[i]!.id);
  if (m.issue({ kind: 'armyAdd', player: m.me, army: mgr.wave.id, squadIds: ids }, 1) && send.length > support) {
    mgr.reinforceAt = time;
  }
}

/** The wave is short of its doctrine's engage ratio against the enemy seen at its target. */
function tooWeak(mgr: ArmyManager): boolean {
  const m = mgr.m;
  const a = mgr.armyOf(mgr.wave);
  const t = m.seen.city(mgr.waveTarget);
  if (a === undefined || t === undefined) return false;
  const enemy = m.seen.strengthNear(t.x, t.z, Math.max(120, t.wallR + 60), t.owner);
  if (enemy <= 0) return false;
  const list = mgr.squadsOf(mgr.wave, mgr.list2);
  let own = 0;
  for (let i = 0; i < list.length; i++) own += squadStrength(list[i]!);
  return own < enemy * DOCTRINES[a.doctrine].engageRatio;
}

/** Fighting soldiers alive in the wave. */
function waveSoldiers(mgr: ArmyManager): number {
  return fightingMen(mgr.squadsOf(mgr.wave, mgr.list2));
}

/** Distance from (x, z) to the wave's nearest squad. */
function leadDistance(mgr: ArmyManager, x: number, z: number): number {
  const list = mgr.squadsOf(mgr.wave, mgr.list2);
  let d = Infinity;
  for (let i = 0; i < list.length; i++) d = Math.min(d, dist(list[i]!.anchor.x, list[i]!.anchor.z, x, z));
  return d;
}

/** (x, z) is within RETURN_NEAR of an own city (or its territory). */
export function nearOwnCity(mgr: ArmyManager, x: number, z: number): boolean {
  if (x !== x) return true;
  const cities = mgr.m.forces.cities;
  for (let i = 0; i < cities.length; i++) if (dist(cities[i]!.x, cities[i]!.z, x, z) < Math.max(RETURN_NEAR, cities[i]!.radius)) return true;
  return false;
}
