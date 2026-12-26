// Thieves on the Hill (play-test round 17): in most matches every start has a small thieves' camp about
// 110 m away, all of one kind and at one distance, on open ground the player can walk to. The thieves
// stand at their post, fight soldiers who come near, chase no farther than a short leash and never raid.
// Who beats them chooses one prize (data/objectives.ts THIEVES); a camp nobody beat packs up. While they
// hold the camp Objective.owner is the neutral side and `timer` the seconds until they leave; then the
// winner and the seconds he has to choose. Placement has its own random stream, so raids stay as they were.

import { hash32, Rng } from '../../core/rng';
import { OBJECTIVES, THIEF_CAMPS, THIEF_NATIONS, THIEVES, type ThiefKind, type ThiefPrize } from '../../data/objectives';
import { RESOURCES, type Cost } from '../../data/resources';
import { getUnitType } from '../../data/units';
import { hostile } from '../cities/sides';
import { orderStance, releaseCombat } from '../combat';
import { squadCombatOf } from '../combat/state';
import { missing, nationOf, notEnough, pay, refund, scaleCost } from '../economy/players';
import { civilTypeId } from '../economy/skirmish';
import { doorOf, walkTo } from '../economy/work';
import { heightAt } from '../map/heightfield';
import { navClear } from '../map/kinds/sites';
import type { MapData } from '../map/types';
import { wayOut } from '../nations/ways';
import { peaceDuration } from '../peace';
import type { Command, Objective, Squad } from '../types';
import type { World } from '../World';
import { atEase } from './campLife';
import { objOf, recOf, type ObjState } from './state';
import { dist2, fighter, refuse, soldiersIn, spawnNear, vanish, walk } from './util';

/** A camp's own bookkeeping (ObjRec.camp). */
export interface Camp {
  /** The player whose start it lies by. */
  home: number;
  /** The thieves' squad and its post. */
  squad: number;
  x: number;
  z: number;
  facing: number;
  /** Players told about it (bits). */
  found: number;
  /** The player last seen fighting them, or -1. */
  foe: number;
  /** On the way home after a chase: they look at nobody until they are back. */
  homing: boolean;
  alert: boolean;
}

/** Thieves robbing a player's caravans for another. */
export interface Rob {
  by: number;
  from: number;
  left: number;
}

/** A squad on its last walk: thieves who leave, or the stolen cart with its load. */
export interface Trip {
  squad: number;
  x: number;
  z: number;
  /** Sim time they are given up. */
  until: number;
  load?: Cost;
}

// ---- Ground ----

/** Open ground a camp needs round it (m), and how far it keeps from ore, rare goods and other sites. */
const CLEAR = 8;
const DEPOSIT_GAP = 14;
const SITE_GAP = 40;
/** A camp is at least this much nearer to its own start than to any other (m). */
const OWN_SIDE = 60;
/** The walk there is at most this many times the straight line. */
const DETOUR = 1.4;
/** It lies this far to the side of the way to the middle of the map (radians), out of the armies' road. */
const SIDE_MIN = 0.7;
const SIDE_MAX = 2.3;
/** Ground this far out tells how high a camp stands (m); a meter of rise is worth this much of the angle wished for. */
const RISE_RING = 26;
const RISE_WORTH = 0.45;
const MAP_MARGIN = 26;
const PATH_NODES = 20000;
const PATH_TRIES = 6;

/** Longest walks out of sight and of the cart to the town (s). */
const GONE = 120;
const CART_TIME = 240;
const door = { x: 0, z: 0 };

interface Spot {
  x: number;
  z: number;
  score: number;
}

const near = (list: readonly { x: number; z: number }[], x: number, z: number, r: number): boolean =>
  list.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < r * r);

/** Meters the ground at (x, z) stands over the land round it. */
export function riseAt(map: MapData, x: number, z: number): number {
  let sum = 0;
  for (let i = 0; i < 8; i++) sum += heightAt(map, x + Math.sin((i * Math.PI) / 4) * RISE_RING, z + Math.cos((i * Math.PI) / 4) * RISE_RING);
  return heightAt(map, x, z) - sum / 8;
}

/** Length of the walk between two points, or Infinity. */
function walkLength(map: MapData, ax: number, az: number, bx: number, bz: number): number {
  const from = map.nav.nearestWalkable({ x: ax, z: az }, 40);
  if (from === null) return Infinity;
  const path = map.nav.findPathLimited(from, { x: bx, z: bz }, PATH_NODES);
  if (path === null) return Infinity;
  let len = 0;
  let p = from;
  for (const q of path) {
    len += Math.hypot(q.x - p.x, q.z - p.z);
    p = q;
  }
  return Math.hypot(p.x - bx, p.z - bz) > 3 ? Infinity : len;
}

/** One camp spot per start in `homes`, all at one distance, or null when some start has none. */
function findSpots(world: World, rng: Rng, kind: ThiefKind, homes: readonly { x: number; z: number }[]): Spot[] | null {
  const map = world.map;
  const wish = rng.range(SIDE_MIN + 0.3, SIDE_MAX - 0.6);
  const steps = Math.floor((THIEVES.far - THIEVES.near) / THIEVES.slack);
  const first = rng.int(0, steps);
  const open = (x: number, z: number, d: number): boolean =>
    x > MAP_MARGIN && z > MAP_MARGIN && x < map.width - MAP_MARGIN && z < map.depth - MAP_MARGIN &&
    heightAt(map, x, z) > map.waterLevel + 0.8 &&
    map.starts.filter((s) => Math.hypot(s.x - x, s.z - z) < d + OWN_SIDE).length <= 1 &&
    navClear(map, x, z, CLEAR) &&
    !near(world.objectives, x, z, SITE_GAP) &&
    !near(map.rares, x, z, DEPOSIT_GAP + 6) &&
    !map.deposits.some((q) => Math.hypot(q.x - x, q.z - z) < q.radius + DEPOSIT_GAP) &&
    !near(map.rocks, x, z, CLEAR) &&
    !near(map.trees, x, z, CLEAR + 1) &&
    !world.buildings.some((b) => Math.hypot(b.x - x, b.z - z) < CLEAR + Math.max(b.w, b.d));
  for (let i = 0; i <= steps; i++) {
    const d = THIEVES.near + ((first + i) % (steps + 1)) * THIEVES.slack;
    const out: Spot[] = [];
    for (const h of homes) {
      const ahead = Math.atan2(map.width / 2 - h.x, map.depth / 2 - h.z);
      const list: Spot[] = [];
      for (let a = SIDE_MIN; a <= SIDE_MAX; a += 0.07) {
        for (const side of [1, -1]) {
          const x = h.x + Math.sin(ahead + a * side) * d;
          const z = h.z + Math.cos(ahead + a * side) * d;
          if (!open(x, z, d)) continue;
          // Bowmen like a rise.
          const rise = kind === 'thief_bow' ? Math.min(5, riseAt(map, x, z)) * RISE_WORTH : 0;
          list.push({ x, z, score: Math.abs(a - wish) - rise });
        }
      }
      list.sort((p, q) => p.score - q.score);
      const spot = list.slice(0, PATH_TRIES).find((p) => walkLength(map, h.x, h.z, p.x, p.z) <= d * DETOUR);
      if (spot === undefined) break;
      out.push(spot);
    }
    if (out.length === homes.length) return out;
  }
  return null;
}

/** Put this match's camps on the map (after every other objective), or none. */
export function placeThieves(world: World, st: ObjState, add: (kind: 'thievesCamp', x: number, z: number) => Objective): void {
  const rules = world.rules;
  if (st.neutral < 0 || rules.events === false || rules.raiders === false || peaceDuration(world) > 0) return;
  const rng = new Rng(hash32((world.map.seed ^ 0x74686966) >>> 0));
  if (rng.next() < THIEVES.none) return;
  const kind = rng.pick(Object.keys(THIEF_CAMPS) as ThiefKind[]);
  const homes = world.players.filter((p) => p.neutral !== true && world.map.starts[p.id] !== undefined);
  if (homes.length === 0) return;
  const spots = findSpots(world, rng, kind, homes.map((p) => world.map.starts[p.id]!));
  if (spots === null) return;
  for (let i = 0; i < homes.length; i++) {
    const at = spots[i]!;
    const home = world.map.starts[homes[i]!.id]!;
    const facing = Math.atan2(home.x - at.x, home.z - at.z);
    // They stand before the camp, on the side their visitors come from.
    const x = at.x + Math.sin(facing) * 5;
    const z = at.z + Math.cos(facing) * 5;
    const sq = spawnNear(world, st.neutral, kind, x, z, facing);
    if (sq === null) continue;
    sq.stance = 'holdFire';
    const o = add('thievesCamp', at.x, at.z);
    o.owner = st.neutral;
    o.unit = kind;
    o.timer = THIEVES.leaveAt;
    recOf(world, st, o).camp = { home: homes[i]!.id, squad: sq.id, x, z, facing, found: 0, foe: -1, homing: false, alert: false };
  }
}

// ---- The thieves' day ----

/** Is somebody to fight near the camp? Remembers who. Scouts and workers may look. */
function lookOut(world: World, st: ObjState, o: Objective, c: Camp, sq: Squad): boolean {
  let best = THIEF_CAMPS[o.unit as ThiefKind].notice;
  let foe = -1;
  for (const e of world.squads) {
    if (e.owner === st.neutral || !fighter(e)) continue;
    const sc = squadCombatOf(e);
    const d = Math.hypot(sc.cx - o.x, sc.cz - o.z) - sc.radius;
    if (d < best) {
      best = d;
      foe = e.owner;
    }
  }
  const sc = squadCombatOf(sq);
  const hurt = world.time - sc.attackedAt < 6;
  if (foe < 0 && hurt) foe = world.getSquad(sc.attackedBy)?.owner ?? -1;
  if (foe >= 0 && foe !== st.neutral) c.foe = foe;
  return foe >= 0 || hurt;
}

/** The player with the most soldiers at the camp, else the last one who fought it, else the one it lies by. */
function winnerOf(world: World, st: ObjState, o: Objective, c: Camp): number {
  const men = new Map<number, number>();
  for (const sq of world.squads) {
    if (sq.owner !== st.neutral && fighter(sq)) men.set(sq.owner, (men.get(sq.owner) ?? 0) + soldiersIn(sq, o.x, o.z, 60));
  }
  let best = c.foe >= 0 ? c.foe : c.home;
  let most = 0;
  for (const [p, n] of men) {
    if (n > most) {
      most = n;
      best = p;
    }
  }
  return best;
}

/** Walk a squad out of sight: into a wood or off the map. Nobody hunts it, and it looks at nobody. */
function sendOff(world: World, st: ObjState, sq: Squad): void {
  releaseCombat(world, [sq]);
  atEase(sq, null, 0);
  orderStance([sq], 'holdFire');
  const to = wayOut(world, sq.owner, sq.anchor, sq.id);
  if (to === undefined || !walkTo(world, sq, to.x, to.z, Math.atan2(to.x - sq.anchor.x, to.z - sq.anchor.z))) return vanish(sq);
  st.trips.push({ squad: sq.id, ...to, until: world.time + GONE });
}

/** The camp is `player`'s: any thieves left go, and he has a while to choose. */
function won(world: World, o: Objective, c: Camp, player: number, paid: boolean): void {
  const sq = world.getSquad(c.squad);
  if (sq !== undefined) sendOff(world, objOf(world), sq);
  o.owner = player;
  o.timer = THIEVES.choose;
  world.events.push({ kind: 'thievesBeaten', objective: o.id, owner: player, paid, x: o.x, z: o.z }, world.tick);
}

/** Post, short leash, alarm. */
function mind(world: World, st: ObjState, o: Objective, c: Camp, sq: Squad): void {
  const away = Math.sqrt(dist2(sq, c.x, c.z));
  if (away > THIEF_CAMPS[o.unit as ThiefKind].leash && !c.homing) {
    releaseCombat(world, [sq]);
    sq.path = [];
    c.homing = true;
  } else if (away < 8) c.homing = false;
  orderStance([sq], c.alert && !c.homing ? 'aggressive' : 'holdFire');
  const atPost = Math.hypot(sq.anchor.x - c.x, sq.anchor.z - c.z) <= 4;
  atEase(sq, c.alert || c.homing || !atPost ? null : o, c.facing);
  if (c.homing ? sq.order.kind !== 'move' : !c.alert && !atPost && !sq.engaged && sq.path.length === 0) walk(world, st, sq, c.x, c.z, c.facing);
}

/** Once a second. */
export function thinkThieves(world: World, st: ObjState, dt: number): void {
  for (const o of world.objectives) {
    if (o.kind !== 'thievesCamp' || o.used) continue;
    const c = recOf(world, st, o).camp!;
    if (o.owner !== st.neutral) {
      o.timer = Math.max(0, o.timer - dt);
      // Nobody left to choose: the camp is gone.
      if (world.player(o.owner).defeated) o.used = true;
      else if (o.timer === 0) give(world, st, o, o.owner, 'cart');
      continue;
    }
    for (const p of world.players) {
      if (p.neutral === true || (c.found & (1 << p.id)) !== 0 || !world.vision.explored(p.id, o.x, o.z)) continue;
      c.found |= 1 << p.id;
      world.events.push({ kind: 'thievesFound', objective: o.id, owner: p.id, x: o.x, z: o.z }, world.tick);
    }
    const sq = world.getSquad(c.squad);
    c.alert = sq !== undefined && lookOut(world, st, o, c, sq);
    if (sq === undefined || sq.soldiers.filter((s) => s.alive).length <= THIEVES.giveUp) {
      won(world, o, c, winnerOf(world, st, o, c), false);
      continue;
    }
    o.timer = Math.max(0, THIEVES.leaveAt - world.time);
    if (o.timer === 0 && !c.alert && !sq.engaged) {
      sendOff(world, st, sq);
      o.used = true;
      for (const p of world.players) {
        if ((c.found & (1 << p.id)) !== 0) world.events.push({ kind: 'thievesLeft', objective: o.id, owner: p.id, x: o.x, z: o.z }, world.tick);
      }
      continue;
    }
    mind(world, st, o, c, sq);
  }
  travel(world, st);
  rob(world, st);
}

/** Those who left are gone once they are out of sight; a cart hands its load in at the hall. */
function travel(world: World, st: ObjState): void {
  st.trips = st.trips.filter((t) => {
    const sq = world.getSquad(t.squad);
    // A cart the enemy caught is lost.
    if (sq === undefined || sq.destroyed) return false;
    const there = dist2(sq, t.x, t.z) < (t.load !== undefined ? 10 : 36);
    if (!there && world.time < t.until && (sq.moving || walkTo(world, sq, t.x, t.z, 0))) return true;
    if (t.load !== undefined) handIn(world, sq.owner, t.load, t.x, t.z);
    vanish(sq);
    return false;
  });
}

/** Goods into a player's stores, with a number over the place for each. */
function handIn(world: World, owner: number, load: Cost, x: number, z: number): void {
  refund(world.player(owner), load);
  // Side by side, so each number can be read.
  let side = -2.8;
  for (const res of RESOURCES) {
    const amount = load[res] ?? 0;
    if (amount < 1) continue;
    world.events.push({ kind: 'delivered', owner, res, amount, x: x + side, z }, world.tick);
    side += 2.8;
  }
}

// ---- Prizes ----

/** What the stolen cart holds for `player`. */
export const cartOf = (world: World, player: number): Cost => scaleCost(THIEVES.cart, THIEF_NATIONS[nationOf(world, player)]?.cart ?? 1);

/** True for a nation that may pay thieves to go. */
export const paysThieves = (world: World, player: number): boolean => THIEF_NATIONS[nationOf(world, player)]?.pay === true;

/** Where a player's town is: his capital, else his start. */
const townOf = (world: World, player: number): { x: number; z: number } =>
  world.getCity(world.player(player).capital) ?? world.map.starts[player] ?? { x: 0, z: 0 };

/** The enemy whose town is nearest to `player`'s own, or -1. */
function nearestEnemy(world: World, player: number): number {
  const own = townOf(world, player);
  let best = -1;
  let bestD = Infinity;
  for (const p of world.players) {
    if (p.neutral === true || !hostile(world, player, p.id) || world.player(p.id).defeated) continue;
    const c = townOf(world, p.id);
    const d = (c.x - own.x) ** 2 + (c.z - own.z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = p.id;
    }
  }
  return best;
}

/** Why `player` cannot take this choice at camp `o` now, or null when he can. A remote player's copy of the match asks too: it has no Camp. */
export function thievesProblem(world: World, st: ObjState, player: number, o: Objective, choice: ThiefPrize | 'pay'): string | null {
  const ps = world.playerStates[player];
  if (ps === undefined || world.players[player]?.neutral === true || o.kind !== 'thievesCamp') return 'Not a thieves\' camp';
  if (ps.defeated) return 'You are out of the match';
  if (o.used) return 'The thieves are gone';
  if (choice === 'pay') {
    if (world.players[o.owner]?.neutral !== true) return 'They are beaten already';
    if (!paysThieves(world, player)) return 'Your nation does not pay thieves';
    if (recOf(world, st, o).camp?.alert === true) return 'Not during a fight';
    const r = OBJECTIVES.thievesCamp.effectRadius;
    if (!world.squads.some((sq) => sq.owner === player && !sq.destroyed && dist2(sq, o.x, o.z) <= r * r)) return 'Needs a squad or a scout at the camp';
    const short = missing(ps, THIEVES.pay);
    return short !== null ? notEnough(short) : null;
  }
  if (o.owner !== player) return 'Beat the thieves first';
  if (choice === 'join' && ps.pop + getUnitType(o.unit).pop > ps.popCap) return 'Population cap reached. Build houses';
  if (choice === 'enemy' && nearestEnemy(world, player) < 0) return 'No enemy left';
  return null;
}

/** The stolen cart rolls from the camp to the hall's `door`; with no hall or no way there its load counts at once. */
function bringCart(world: World, st: ObjState, o: Objective, player: number, hall: boolean): void {
  const load = cartOf(world, player);
  const sq = hall ? spawnNear(world, player, civilTypeId(nationOf(world, player), 'caravan'), o.x, o.z, Math.atan2(door.x - o.x, door.z - o.z)) : null;
  if (sq !== null) {
    sq.name = 'Stolen cart';
    sq.levyPop = 0;
    sq.delivery = true;
    if (walkTo(world, sq, door.x, door.z, 0)) {
      st.trips.push({ squad: sq.id, x: door.x, z: door.z, until: world.time + CART_TIME, load });
      return;
    }
    vanish(sq);
  }
  handIn(world, player, load, o.x, o.z);
}

/** Hand the winner a prize; the camp is done. */
function give(world: World, st: ObjState, o: Objective, player: number, prize: ThiefPrize): void {
  const hall = world.getBuilding(world.getCity(world.player(player).capital)?.townHall ?? -1);
  if (hall !== undefined) doorOf(world, hall, 2, door);
  if (prize === 'join') {
    // Out of their tents and off to the town of their new lord.
    const sq = spawnNear(world, player, o.unit, o.x, o.z, 0);
    if (sq === null) prize = 'cart';
    else if (hall !== undefined) walkTo(world, sq, door.x, door.z, hall.rot);
  } else if (prize === 'enemy') {
    const enemy = nearestEnemy(world, player);
    const town = townOf(world, enemy);
    world.vision.reveal(player, town.x, town.z, THIEVES.showRadius, THIEVES.showTime);
    if (st.robs.length === 0) st.robSeq = world.events.lastSeq;
    st.robs.push({ by: player, from: enemy, left: THIEVES.rob });
  }
  if (prize === 'cart') bringCart(world, st, o, player, hall !== undefined);
  o.used = true;
  world.events.push({ kind: 'thievesPrize', objective: o.id, owner: player, prize, x: o.x, z: o.z }, world.tick);
}

/** The `thieves` command: the winner's choice, or the price a trader nation pays them to go. */
export function thievesOrder(world: World, st: ObjState, cmd: Extract<Command, { kind: 'thieves' }>): void {
  const o = world.getObjective(cmd.objective);
  if (o === undefined) return;
  const why = thievesProblem(world, st, cmd.player, o, cmd.choice);
  if (why !== null) refuse(world, cmd.player, why);
  else if (cmd.choice === 'pay') {
    pay(world.player(cmd.player), THIEVES.pay);
    won(world, o, recOf(world, st, o).camp!, cmd.player, true);
  } else give(world, st, o, cmd.player, cmd.choice);
}

/** Thieves who work for a player take their share when a caravan of his enemy brings money home. */
function rob(world: World, st: ObjState): void {
  if (st.robs.length === 0) return;
  const paid = new Map<number, number>();
  st.robSeq = world.events.forEachSince(st.robSeq, (e) => {
    if (e.kind === 'tradeArrived' && e.visitor !== true) paid.set(e.owner, (paid.get(e.owner) ?? 0) + e.amount);
  });
  for (const r of st.robs) {
    const purse = world.player(r.from).resources;
    const take = Math.floor(Math.min(r.left, paid.get(r.from) ?? 0, purse.wealth));
    if (take < 1) continue;
    r.left -= take;
    purse.wealth -= take;
    world.player(r.by).resources.wealth += take;
    world.events.push({ kind: 'thievesRobbed', owner: r.by, other: r.from, amount: take }, world.tick);
    world.events.push({ kind: 'thievesRobbed', owner: r.from, other: r.by, amount: -take }, world.tick);
  }
  st.robs = st.robs.filter((r) => r.left >= 1);
}
