// Trade (docs/TECH.md section 22.2, GDD 6.4): each city with a finished Market has routes to the
// 2 nearest other own cities. A caravan takes the nearest route without one and runs it back and
// forth along a cached nav path; each arrival pays 0.035 x path length (more with Commerce 1 and
// 3) through the wealth cap. A route without a caravan fires `routeMissing` every 30 s.
// Each route wears a dirt road along the path its caravan walks (roads.ts, TECH 33 trade roads).
// Play-test round 12 (caravan): with Commerce 1 (Trade Routes) each Market also gets routes to the 2
// nearest allied cities. Idle caravans take those first (the allied city with the fewest own caravans,
// then the longest route), else the nearest own route. Allied routes do not raise `routeMissing`. A
// caravan whose allied route is dropped (city lost, ally out) takes another route or walks home.

import type { Vec2 } from '../../core/math';
import { leadOf } from '../units/formation';
import { motionOf } from '../units/motion';
import type { Building, City, Squad, TradeRoute } from '../types';
import type { World } from '../World';
import { allied, inDanger } from '../cities/sides';
import { creditIndex } from './gather';
import { isNeutral } from './players';
import { easternDelivery, easternTradeMul } from '../nations/eastern';
import { newRoad, retireRoad, roadLay, roadSetOff, roadTrip, stepRoads } from './roads';
import { civOf, PHASE_WALK, RES_INDEX, type CivState, type EconState, type RouteState } from './state';
import {
  CARAVAN_ARRIVE,
  CARAVAN_START,
  MANUAL_HOLD,
  PATH_RETRY,
  PATH_TRIES,
  ALLY_REACH,
  ALLY_ROUTES_PER_MARKET,
  ALLY_TRADE_TECH,
  ROUTE_ALERT,
  ROUTE_FIRST_ALERT,
  ROUTES_PER_MARKET,
  TRADE_RATE,
} from './tuning';
import { clearWork, doorOf, endJob, walkHome, walkTo } from './work';

const WEALTH = RES_INDEX.wealth;
/** Ticks between checks for markets and cities changed by other systems (1 s at 20 Hz). */
const ROUTE_CHECK_TICKS = 20;
const a = { x: 0, z: 0 };
const b = { x: 0, z: 0 };

export function routeById(world: World, id: number): TradeRoute | undefined {
  const routes = world.routes;
  for (let i = 0; i < routes.length; i++) if (routes[i]!.id === id) return routes[i];
  return undefined;
}

/** A caravan let go of its route (killed, ordered away, reassigned). */
export function freeRoute(world: World, routeId: number, squadId: number): void {
  const r = routeById(world, routeId);
  if (r !== undefined && r.caravan === squadId) r.caravan = -1;
}

/** True when `player` trades with its allies (Commerce 1, Trade Routes). */
export function tradesWithAllies(world: World, player: number): boolean {
  const ps = world.playerStates[player];
  return ps !== undefined && ps.techs.includes(ALLY_TRADE_TECH);
}

/** True for a route to another player's city (an ally's; also one just taken from its owner). */
export function isAllyRoute(world: World, route: TradeRoute): boolean {
  const to = world.getCity(route.to);
  return to === undefined || to.owner !== route.owner;
}

/** True when `city` is an allied player's live city that `player` may trade with. */
function allyCity(world: World, player: number, city: City): boolean {
  if (city.migration) return false;
  if (city.owner === player || city.ruined || city.owner < 0 || isNeutral(world, city.owner)) return false;
  if (world.playerStates[city.owner]?.defeated !== false) return false;
  return allied(world, player, city.owner);
}

/** The finished Market of a city, or undefined. */
export function marketOf(world: World, city: City): Building | undefined {
  for (const bd of world.buildings) {
    if (bd.type === 'market' && bd.state === 'done' && bd.city === city.id && bd.owner === city.owner) return bd;
  }
  return undefined;
}

function pathLength(start: Vec2, path: readonly Vec2[]): number {
  let len = 0;
  let px = start.x;
  let pz = start.z;
  for (const p of path) {
    len += Math.hypot(p.x - px, p.z - pz);
    px = p.x;
    pz = p.z;
  }
  return len;
}

/**
 * Bring the routes in line with the cities and markets: keep the ones still wanted (with their
 * caravans), drop the rest (their caravans go idle) and add new ones with a cached nav path.
 */
export function rebuildRoutes(world: World, st: EconState): void {
  st.routesDirty = false;
  st.routeSig = routeSignature(world);
  const wanted: { from: City; to: City; market: Building }[] = [];
  const free = world.cities.filter(c => c.freeCity && !c.ruined && isNeutral(world, c.owner));
  for (const c of world.cities) {
    // The neutral side's city-states do not trade.
    if (c.ruined || isNeutral(world, c.owner)) continue;
    const market = marketOf(world, c);
    if (market === undefined) continue;
    // A single charter per nation and Free City. Avoid multiplying the same payment by
    // building a cluster of markets. The nearest surviving market takes over.
    for (const to of free) {
      const prev = wanted.find(w => w.from.owner === c.owner && w.to.id === to.id);
      if (!prev) wanted.push({ from: c, to, market });
      else if (Math.hypot(market.x - to.x, market.z - to.z) < Math.hypot(prev.market.x - to.x, prev.market.z - to.z)) {
        prev.market = market;
        prev.from = c;
      }
    }
    const others = world.cities
      .filter((o) => o.owner === c.owner && o.id !== c.id && !o.ruined && !o.migration)
      .sort((p, q) => (p.x - c.x) ** 2 + (p.z - c.z) ** 2 - ((q.x - c.x) ** 2 + (q.z - c.z) ** 2) || p.id - q.id);
    for (let i = 0; i < Math.min(ROUTES_PER_MARKET, others.length); i++) wanted.push({ from: c, to: others[i]!, market });
    // Trade Routes: the nearest allied cities too (play-test round 12).
    if (!tradesWithAllies(world, c.owner)) continue;
    const allies = world.cities
      .filter((o) => allyCity(world, c.owner, o))
      .sort((p, q) => (p.x - c.x) ** 2 + (p.z - c.z) ** 2 - ((q.x - c.x) ** 2 + (q.z - c.z) ** 2) || p.id - q.id);
    for (let i = 0; i < Math.min(ALLY_ROUTES_PER_MARKET, allies.length); i++) wanted.push({ from: c, to: allies[i]!, market });
  }
  const routes = world.routes;
  // Caravans of dropped allied routes: they look for another route below, or walk home.
  let orphans: Squad[] | null = null;
  // Drop routes no longer wanted.
  for (let i = routes.length - 1; i >= 0; i--) {
    const r = routes[i]!;
    // Conquest or liberation may keep the same endpoints but changes the gate access,
    // the place where deliveries happen and the source of the merchant's proceeds.
    const fair = st.routes.get(r.id)?.fair === true;
    if (wanted.some(w => w.from.id === r.from && w.to.id === r.to && w.from.owner === r.owner &&
        fair === (!!w.to.freeCity && isNeutral(world, w.to.owner)))) continue;
    const sq = r.caravan !== -1 ? world.getSquad(r.caravan) : undefined;
    const ally = fair || isAllyRoute(world, r);
    routes.splice(i, 1);
    const old = st.routes.get(r.id);
    if (old !== undefined) retireRoad(st, old.road);
    st.routes.delete(r.id);
    if (sq !== undefined && sq.job !== null && sq.job.kind === 'trade' && sq.job.route === r.id) {
      endJob(world, st, sq, false);
      if (ally && sq.job === null) (orphans ??= []).push(sq);
    }
  }
  // Add new ones.
  for (const w of wanted) {
    if (routes.some((r) => r.from === w.from.id && r.to === w.to.id)) continue;
    const route: TradeRoute = { id: world.newRouteId(), owner: w.from.owner, from: w.from.id, to: w.to.id, caravan: -1, length: 0 };
    const road = newRoad(route.id, route.owner, route.from, route.to);
    const rs: RouteState = { path: [], navVersion: -1, missingT: ROUTE_ALERT - ROUTE_FIRST_ALERT, road };
    if (!planRoute(world, route, rs)) continue;
    road.points = rs.path;
    routes.push(route);
    st.routes.set(route.id, rs);
    st.roads.push(road);
  }
  // Lowest squad id first (they were dropped in reverse order above): the same picks on every run.
  if (orphans !== null) {
    orphans.sort((p, q) => p.id - q.id);
    for (const sq of orphans) if (!sq.destroyed && !autoAssignCaravan(world, st, sq)) walkHome(world, sq);
  }
}

/** Version of the nav grid (bumped when buildings block or free cells), 0 when it has none. */
const navVersion = (world: World): number => (world.map.nav as { version?: number }).version ?? 0;

/**
 * Path a route from its Market's door to the far Town Hall's door and measure it. False when the
 * Market is gone or there is no path.
 */
function planRoute(world: World, route: TradeRoute, rs: RouteState): boolean {
  const from = world.getCity(route.from);
  const to = world.getCity(route.to);
  const market = from !== undefined ? marketOf(world, from) : undefined;
  if (to === undefined || market === undefined) return false;
  doorOf(world, market, 2.5, a);
  const th = world.getBuilding(to.townHall);
  if (to.freeCity && isNeutral(world, to.owner)) {
    rs.fair = true;
    // Trade at an open-air fair on the approach, outside the neutral city's closed gates.
    const dx = a.x - to.x, dz = a.z - to.z;
    const margin = 54 / Math.max(1, Math.hypot(dx, dz));
    b.x = to.x + dx * margin;
    b.z = to.z + dz * margin;
  } else if (th !== undefined) doorOf(world, th, 2.5, b);
  else {
    b.x = to.x;
    b.z = to.z;
  }
  // The route's caravans belong to its owner: only own gates are open to them.
  const nav = world.map.nav;
  const prev = nav.mover;
  nav.mover = route.owner;
  // Caravans are carts: they keep to the causeways of castle ditches (play-test round 3).
  nav.heavy = true;
  const path = nav.findPath(a, b);
  nav.mover = prev;
  nav.heavy = false;
  if (path === null || path.length === 0) return false;
  // An allied city behind walls closed to us, across water or out of reach: the path must end near it.
  if (to.owner !== route.owner) {
    const end = path[path.length - 1]!;
    if (to.freeCity && Math.hypot(end.x - to.x, end.z - to.z) > 80) return false;
    if ((end.x - b.x) ** 2 + (end.z - b.z) ** 2 > ALLY_REACH * ALLY_REACH) return false;
  }
  const start = { x: a.x, z: a.z };
  rs.path = [start, ...path];
  rs.navVersion = navVersion(world);
  route.length = pathLength(start, path);
  return true;
}

/**
 * 32-bit hash of what decides the routes: each city (id, owner), each finished Market (id, city,
 * owner) and each player's Trade Routes tech and defeat (allied routes). Allocation free.
 */
function routeSignature(world: World): number {
  let h = 0x811c9dc5 ^ world.cities.length;
  const cities = world.cities;
  for (let k = 0; k < cities.length; k++) {
    const c = cities[k]!;
    h = Math.imul(h ^ c.id, 0x01000193);
    h = Math.imul(h ^ (c.owner + 1), 0x01000193);
    h = Math.imul(h ^ (c.ruined ? 1 : 0), 0x01000193);
  }
  const list = world.buildings;
  for (let k = 0; k < list.length; k++) {
    const bd = list[k]!;
    if (bd.type !== 'market' || bd.state !== 'done') continue;
    h = Math.imul(h ^ bd.id, 0x01000193);
    h = Math.imul(h ^ (bd.city + 1), 0x01000193);
    h = Math.imul(h ^ (bd.owner + 1), 0x01000193);
  }
  const players = world.playerStates;
  for (let p = 0; p < players.length; p++) {
    const ps = players[p]!;
    h = Math.imul(h ^ ((ps.defeated ? 2 : 0) | (ps.techs.includes(ALLY_TRADE_TECH) ? 1 : 0)), 0x01000193);
  }
  return h >>> 0;
}

/** Route bookkeeping each tick: rebuild when needed, notice lost caravans, alert missing ones. */
export function stepRoutes(world: World, st: EconState, dt: number): void {
  // Once a second, catch markets and cities changed by other systems (razed, captured).
  if (!st.routesDirty && world.tick % ROUTE_CHECK_TICKS === 0 && routeSignature(world) !== st.routeSig) st.routesDirty = true;
  if (st.routesDirty) rebuildRoutes(world, st);
  stepRoads(st, dt);
  const routes = world.routes;
  for (let i = 0; i < routes.length; i++) {
    const r = routes[i]!;
    const rs = st.routes.get(r.id);
    if (rs === undefined) continue;
    if (r.caravan !== -1) {
      const sq = world.getSquad(r.caravan);
      if (sq === undefined || sq.destroyed || sq.job === null || sq.job.kind !== 'trade' || sq.job.route !== r.id) r.caravan = -1;
    }
    if (r.caravan !== -1) {
      rs.missingT = ROUTE_ALERT - ROUTE_FIRST_ALERT;
      if (rs.proceeds && rs.proceeds > 0 && easternTradeMul(world,r) > 0) {
        const due = Math.min(rs.proceeds, dt * 3);
        creditIndex(world, st, r.owner, WEALTH, due);
        rs.proceeds -= due;
      }
      continue;
    }
    rs.missingT += dt;
    if (rs.missingT < ROUTE_ALERT) continue;
    rs.missingT = 0;
    const from = world.getCity(r.from);
    // Allied routes are extra income, not a duty: no alert for them.
    if (from === undefined || isAllyRoute(world, r)) continue;
    world.events.push(
      { kind: 'routeMissing', owner: r.owner, route: r.id, region: from.region, x: from.x, z: from.z },
      world.tick,
    );
  }
}

/** A city can have just one charter per trading nation, including pending orders. */
export function reservedCaravan(buildings: readonly Building[], owner: number, to: number) {
  for (const b of buildings) {
    if (b.owner !== owner || b.type !== 'market' || b.state !== 'done') continue;
    const item = b.queue.find(q => q.tradeTo === to);
    if (item) return item;
  }
}

export function freeCityRoute(world: World, owner: number, to: number): TradeRoute | undefined {
  const city = world.getCity(to);
  if (!city?.freeCity || city.ruined || !isNeutral(world, city.owner)) return;
  return world.routes.find(r => r.owner === owner && r.to === to);
}

/** Leave assigned traders, migration carts and recent manual orders alone. */
export function idleCaravan(world: World, owner: number, reserved?: Map<number, number>): Squad | undefined {
  return world.squads.find(sq => sq.owner === owner && sq.type.role === 'caravan' && sq.job === null &&
    !sq.destroyed && !sq.delivery && !sq.retreating && sq.garrison < 0 && sq.migrationCity === undefined &&
    world.time - sq.manualAt >= MANUAL_HOLD && leadOf(sq) && !reserved?.has(sq.id));
}

/** Put a caravan on `route` and send it down the first leg. */
export function assignRoute(world: World, st: EconState, sq: Squad, route: TradeRoute): void {
  if (sq.delivery || sq.migrationCity !== undefined) return;
  const c = civOf(st, sq);
  clearWork(world, st, sq, c);
  sq.job = { kind: 'trade', route: route.id };
  route.caravan = sq.id;
  startRoute(world, st, sq, c, route);
}

function startRoute(world: World, st: EconState, sq: Squad, c: CivState, route: TradeRoute): void {
  c.route = route.id;
  c.leg = 0;
  c.phase = PHASE_WALK;
  c.repathT = 0;
  const rs = st.routes.get(route.id);
  const lead = leadOf(sq);
  if (rs === undefined || lead === undefined) return;
  const start = rs.path[0]!;
  const near = (lead.pos.x - start.x) ** 2 + (lead.pos.z - start.z) ** 2 <= CARAVAN_START * CARAVAN_START;
  c.legPays = near;
  c.tries = 0;
  if (near) followLeg(world, route, sq, c, rs);
  else {
    const end = rs.path[rs.path.length - 1]!;
    c.sx = end.x;
    c.sz = end.z;
    walkTo(world, sq, end.x, end.z, sq.facing);
  }
}

/**
 * Follow the cached route path toward the end of leg `c.leg` (0 outbound, 1 home to the market).
 * A path planned before buildings changed the nav grid is planned again first.
 */
function followLeg(world: World, route: TradeRoute, sq: Squad, c: CivState, rs: RouteState): void {
  if (rs.navVersion !== navVersion(world)) planRoute(world, route, rs);
  roadSetOff(rs.road, rs.path);
  c.tries = 0;
  c.repathT = 0;
  const p = rs.path;
  const n = p.length;
  const path: Vec2[] = [];
  if (c.leg === 0) for (let i = 1; i < n; i++) path.push({ x: p[i]!.x, z: p[i]!.z });
  else for (let i = n - 2; i >= 0; i--) path.push({ x: p[i]!.x, z: p[i]!.z });
  const end = path[path.length - 1] ?? p[0]!;
  c.sx = end.x;
  c.sz = end.z;
  const prev = path.length > 1 ? path[path.length - 2]! : sq.anchor;
  sq.path = path;
  sq.order = { kind: 'move', target: { x: end.x, z: end.z }, facing: Math.atan2(end.x - prev.x, end.z - prev.z), frontage: null };
  sq.moving = true;
  motionOf(sq).settle = 0;
}

/** One tick of a caravan on its route. */
export function stepCaravan(world: World, st: EconState, sq: Squad, c: CivState, routeId: number, dt: number): void {
  const route = routeById(world, routeId);
  if (route === undefined || route.owner !== sq.owner || sq.type.role !== 'caravan') {
    endJob(world, st, sq, false);
    return;
  }
  if (route.caravan !== sq.id) {
    if (route.caravan !== -1) {
      endJob(world, st, sq, false);
      return;
    }
    route.caravan = sq.id;
  }
  if (c.route !== routeId) {
    clearWork(world, st, sq, c);
    startRoute(world, st, sq, c, route);
    return;
  }
  const rs = st.routes.get(routeId);
  const lead = leadOf(sq);
  // Retreating and fighting caravans belong to combat for now.
  if (rs === undefined || lead === undefined || sq.retreating || sq.engaged) return;
  const travelling = sq.path.length > 0 || sq.order.kind === 'move';
  // The first caravan lays the road behind it as it goes (leg 0 from the Market, leg 1 from the far end).
  if (c.legPays && travelling) roadLay(rs.road, rs.path, c.leg === 1, lead.pos.x, lead.pos.z);
  const dx = lead.pos.x - c.sx;
  const dz = lead.pos.z - c.sz;
  const d2 = dx * dx + dz * dz;
  // Arrived, or as close as it can get after a few tries (a crowd or a new building at the door).
  const arrived = d2 <= CARAVAN_ARRIVE * CARAVAN_ARRIVE || (c.tries >= PATH_TRIES && !sq.moving);
  if (!travelling && arrived) {
    // Waits at the door while an enemy army stands by the road.
    if (rs.path.some((p, i) => i > 0 && inDanger(world, sq.owner, rs.path[i - 1]!.x, rs.path[i - 1]!.z, p.x, p.z))) return;
    // A caravan that gave up far from the end has not made the trip: no pay, and the next leg
    // does not start at this end either.
    const close = d2 <= CARAVAN_START * CARAVAN_START;
    const trade = c.legPays && close ? easternTradeMul(world,route) : 0;
    if (trade > 0) {
      const pe = st.players[sq.owner]!;
      // Commerce, the Golden Scale and trade wonders, and Silk (TECH 31) raise the income.
      const mul = pe.fx.caravanMul * pe.bonus.trade * pe.rare.tradeIncome * trade;
      const city = world.getCity(route.to);
      let amount: number;
      if (city?.freeCity && isNeutral(world, city.owner) && !city.ruined) {
        const f = city.freeCity;
        const rate = world.players[sq.owner]?.nation !== 'persians' ? 25 : f.protector === sq.owner ? 90 : 60;
        // Nominal per-minute return at caravan speed, contingent on actual deliveries.
        const value = rate * route.length / (60 * sq.type.runSpeed) * (1 + 0.15 * (f.level - 1)) * mul;
        amount = creditIndex(world, st, sq.owner, WEALTH, Math.min(8, value));
        rs.proceeds = (rs.proceeds ?? 0) + Math.max(0, value - 8);
        if (c.leg === 0) {
          f.deliveries++;
          easternDelivery(world, route);
          creditIndex(world, st, sq.owner, RES_INDEX[f.specialty], f.embassies.includes(sq.owner) ? 12 : 6);
        }
      } else amount = creditIndex(world, st, sq.owner, WEALTH, TRADE_RATE * route.length * mul);
      world.events.push(
        { kind: 'tradeArrived', owner: sq.owner, route: route.id, amount, x: lead.pos.x, z: lead.pos.z },
        world.tick,
      );
      // The leg just walked followed rs.path (planned at its start): the road wears in on that line.
      roadTrip(rs.road, rs.path);
    }
    c.leg = 1 - c.leg;
    c.legPays = close;
    if (close) {
      followLeg(world, route, sq, c, rs);
      return;
    }
    // Head straight for the other end from where it stands; the round trips pay again from there.
    const end = c.leg === 0 ? rs.path[rs.path.length - 1]! : rs.path[0]!;
    c.sx = end.x;
    c.sz = end.z;
    c.tries = 0;
    c.repathT = PATH_RETRY;
    walkTo(world, sq, end.x, end.z, sq.facing);
    return;
  }
  // Stopped short of the end (an order, a crowd): walk on after a moment.
  if (travelling || sq.moving) return;
  c.repathT -= dt;
  if (c.repathT > 0 || st.pathBudget <= 0) return;
  st.pathBudget--;
  c.tries++;
  c.repathT = PATH_RETRY;
  walkTo(world, sq, c.sx, c.sz, sq.facing);
}

/** Caravans of `owner` already running a route to city `to`. */
function caravansTo(world: World, owner: number, to: number): number {
  let n = 0;
  const routes = world.routes;
  for (let i = 0; i < routes.length; i++) {
    const r = routes[i]!;
    if (r.owner === owner && r.to === to && r.caravan !== -1) n++;
  }
  return n;
}

/**
 * Put an idle caravan on a route that has none: an allied route first (Trade Routes, play-test round
 * 12: the allied city with the fewest own caravans, then the longest route, which pays the most per
 * trip), else the nearest own route.
 */
export function autoAssignCaravan(world: World, st: EconState, sq: Squad): boolean {
  if (sq.job !== null || sq.destroyed || sq.type.role !== 'caravan' || sq.delivery || sq.migrationCity !== undefined) return false;
  if (world.time - sq.manualAt < MANUAL_HOLD) return false;
  const lead = leadOf(sq);
  if (lead === undefined) return false;
  let best: TradeRoute | undefined;
  let bestD = Infinity;
  let ally: TradeRoute | undefined;
  let allyTaken = Infinity;
  for (const r of world.routes) {
    if (r.owner !== sq.owner || r.caravan !== -1) continue;
    if (world.getCity(r.to)?.freeCity && reservedCaravan(world.buildings, r.owner, r.to)) continue;
    const rs = st.routes.get(r.id);
    if (rs === undefined) continue;
    if (isAllyRoute(world, r)) {
      const taken = caravansTo(world, sq.owner, r.to);
      if (taken < allyTaken || (taken === allyTaken && ally !== undefined && r.length > ally.length)) {
        allyTaken = taken;
        ally = r;
      }
      continue;
    }
    const s = rs.path[0]!;
    const d = (s.x - lead.pos.x) ** 2 + (s.z - lead.pos.z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = r;
    }
  }
  const pick = ally ?? best;
  if (pick === undefined) return false;
  assignRoute(world, st, sq, pick);
  return true;
}

/** Every idle caravan of a player looks for a route (governor cadence). */
export function autoAssignCaravans(world: World, st: EconState, player: number): void {
  if (st.routesDirty) rebuildRoutes(world, st);
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.owner === player && sq.type.role === 'caravan' && sq.job === null) autoAssignCaravan(world, st, sq);
  }
}

/** Routes starting at `city` without a caravan, nearest start first (the `work` order on a Market). */
export function openRoutesOf(world: World, st: EconState, city: number, x: number, z: number): TradeRoute | undefined {
  let best: TradeRoute | undefined;
  let bestD = Infinity;
  for (const r of world.routes) {
    if (r.from !== city || r.caravan !== -1) continue;
    if (world.getCity(r.to)?.freeCity && reservedCaravan(world.buildings, r.owner, r.to)) continue;
    const rs = st.routes.get(r.id);
    if (rs === undefined) continue;
    const d = (rs.path[0]!.x - x) ** 2 + (rs.path[0]!.z - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = r;
    }
  }
  return best;
}
