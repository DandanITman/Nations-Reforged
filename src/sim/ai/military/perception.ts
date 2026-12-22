// Perception (docs/TECH.md section 25.1, GDD 10.5): what the AI's player sees now and remembers, and
// nothing else. Enemy squads it sees (world.vision squadVisible) are remembered with where and when;
// an enemy city is known once any of its buildings was seen (buildingSeen), with the walls, towers and
// gates seen of it; the biggest enemy group seen per enemy is kept as an army sighting; threats on its
// own land come from its attack spots (world.attackSpots) and enemy military seen inside its territory.

import type { Vec2 } from '../../../core/math';
import { CAMP_UNITS, type UnitLine } from '../../../data/units';
import { squadStrength } from '../../armies';
import { hostile } from '../../cities/sides';
import { isPiece } from '../../structures';
import type { City, SimEvent, Squad } from '../../types';
import { dist, type Mil } from './ctx';
import { ALL_LINES } from './forces';
import {
  ARMY_CLUSTER,
  ARMY_SIGHT_MEMORY,
  CITY_DEFENCE_R,
  FRESH,
  INTRUDER_STRENGTH,
  REACH_NEAR,
  REACH_NODES,
  REACH_RECHECK,
  SQUAD_MEMORY,
} from './tuning';

/** Attack alerts count as threats this long (s). */
const ALERT_KEEP = 10;
/** An attack off its land is answered within this far of an own city, when none of its soldiers is this near (m). */
const ROAD_HELP = 200;
const ROAD_ARMY = 60;
/** Robbers that stay on the road are remembered this long after the attack (s): the way there takes a while. */
const ROAD_KEEP = 90;

/** Fights this near a thieves' camp are with the thieves (m). */
const THIEVES_R = 60;

/** An enemy squad as last seen. */
export interface Sighting {
  id: number;
  owner: number;
  x: number;
  z: number;
  /** Sim time it was last seen. */
  at: number;
  line: UnitLine;
  military: boolean;
  /** A merchant (they work rare sites: the enemy's steady wealth). */
  merchant: boolean;
  /** On a horse or a chariot. */
  mounted: boolean;
  soldiers: number;
  strength: number;
  /** Seen at the latest think. */
  visible: boolean;
  /** Its last spot is in sight and it is not there any more: where it went is unknown. */
  gone: boolean;
  /** Sim time it was first seen inside the AI's territory this time, or NaN while outside. */
  insideAt: number;
}

/** An enemy (or neutral) city the AI has seen. */
export interface KnownCity {
  id: number;
  owner: number;
  name: string;
  neutral: boolean;
  capital: boolean;
  /** Its Town Hall (or the city centre). */
  x: number;
  z: number;
  region: number;
  /** Seen standing wall pieces, the towers and gates among them, their integrity, and the ring's reach. */
  pieces: number;
  towers: number;
  gates: number;
  wallHp: number;
  wallR: number;
  /** The Town Hall's integrity share. */
  hallShare: number;
  /** Fresh enemy military strength seen around it. */
  defence: number;
  /** 0 not checked yet, 1 reachable by land from home, 2 not. */
  reach: 0 | 1 | 2;
  reachAt: number;
  /** How far out from its hall the latest check started (walls seen later may put that inside them). */
  reachOut: number;
  /** Still an enemy city at the latest think. */
  live: boolean;
}

/** A spot on the AI's own land under threat. */
export interface ThreatPoint {
  x: number;
  z: number;
  /** Sim time the threat began (first hit, or first seen inside). */
  first: number;
  strength: number;
  /** Own city whose territory it is in, or -1; its region, or -1. */
  city: number;
  region: number;
  /** Not on its land: a caravan or merchant hit on a road near one of its cities. */
  road: boolean;
}

/** The biggest enemy group seen of one enemy player. */
export interface ArmySighting {
  owner: number;
  x: number;
  z: number;
  at: number;
  strength: number;
}

export class Perception {
  /** Enemy squads remembered (iterate this list; `byId` finds one). */
  readonly sightings: Sighting[] = [];
  private readonly byId = new Map<number, Sighting>();
  /** Enemy squads seen at the latest think, and the strength of each (military only, else 0). */
  readonly visible: Squad[] = [];
  private readonly visibleStrength: number[] = [];
  /** Known enemy and neutral cities, in the order they were found. */
  readonly cities: KnownCity[] = [];
  /** The enemy city whose fall stops a countdown that would win the match (a wonder's, or a relic's temple), or -1; its wonder; when it ends. */
  readonly clock = { city: -1, building: -1, endsAt: Infinity };
  readonly threats: ThreatPoint[] = [];
  readonly armies: ArmySighting[] = [];
  /** Known enemy Town Halls and seen towers (scouts keep away from them): x, z pairs. */
  readonly danger: number[] = [];
  /** Remembered enemy military soldiers by line (the composition reads it). */
  readonly lines: Record<UnitLine, number> = { spear: 0, shock: 0, archers: 0, gunpowder: 0, lightCav: 0, heavyCav: 0, siege: 0, artillery: 0, support: 0 };

  private readonly cityById = new Map<number, KnownCity>();
  /** 'alert' attack events for the AI (x, z, sim time, region), kept ALERT_KEEP seconds. */
  private readonly alerts: number[] = [];
  /** The latest attack on a road (at NaN: none), until ROAD_KEEP or until nobody is seen there. */
  private readonly robbed = { x: 0, z: 0, first: 0, at: Number.NaN };
  private readonly pool: Sighting[] = [];
  private readonly threatPool: ThreatPoint[] = [];
  private readonly from: Vec2 = { x: 0, z: 0 };
  private readonly goal: Vec2 = { x: 0, z: 0 };

  constructor(private readonly m: Mil) {}

  /** One think: what is seen now, memory, cities, army sightings and threats. */
  update(): void {
    const time = this.m.world.time;
    this.seeSquads(time);
    this.forget(time);
    this.clusterArmies(time);
    this.seeCities(time);
    this.findThreats();
    for (let i = 0; i < ALL_LINES.length; i++) this.lines[ALL_LINES[i]!] = 0;
    const list = this.sightings;
    for (let i = 0; i < list.length; i++) if (list[i]!.military) this.lines[list[i]!.line] += list[i]!.soldiers;
  }

  /** Events the AI reads: its own attack alerts. */
  onEvent(e: SimEvent): void {
    if (e.kind === 'alert' && e.alert === 'attack' && e.owner === this.m.me) this.alerts.push(e.x, e.z, this.m.world.time, e.region);
  }

  /** Known city by id, or undefined. */
  city(id: number): KnownCity | undefined {
    const c = this.cityById.get(id);
    return c !== undefined && c.live ? c : undefined;
  }

  /** Fresh enemy military strength within `r` of (x, z) (of `owner` only when it is 0 or more). */
  strengthNear(x: number, z: number, r: number, owner = -1, fresh = FRESH): number {
    const time = this.m.world.time;
    let s = 0;
    const list = this.sightings;
    for (let i = 0; i < list.length; i++) {
      const e = list[i]!;
      if (!e.military || e.gone || time - e.at > fresh || (owner >= 0 && e.owner !== owner)) continue;
      if (dist(e.x, e.z, x, z) <= r) s += e.strength;
    }
    return s;
  }

  /** True when every hostile player (not the neutral side, not defeated) has a known city. */
  allEnemiesFound(): boolean {
    const world = this.m.world;
    for (let p = 0; p < world.players.length; p++) {
      const info = world.players[p]!;
      if (info.neutral === true || !hostile(world, this.m.me, p) || world.playerStates[p]?.defeated) continue;
      let found = false;
      for (let i = 0; i < this.cities.length && !found; i++) if (this.cities[i]!.live && this.cities[i]!.owner === p) found = true;
      if (!found) return false;
    }
    return true;
  }

  /** True when a known enemy player city (not a city-state) exists. */
  anyEnemyCity(): boolean {
    for (let i = 0; i < this.cities.length; i++) if (this.cities[i]!.live && !this.cities[i]!.neutral) return true;
    return false;
  }

  /**
   * Check one known city's reachability by land when it is due (at most one bounded path search per
   * think; the result stays on the city for REACH_RECHECK seconds). The search runs from just outside
   * the city's walls (as seen) toward (x, z): a city in a pocket the AI cannot get into runs out of
   * ground before the node limit; a search cut short by the limit counts as reachable.
   */
  checkReach(x: number, z: number): void {
    const time = this.m.world.time;
    let due: KnownCity | null = null;
    for (let i = 0; i < this.cities.length; i++) {
      const c = this.cities[i]!;
      if (!c.live) continue;
      // Not reachable from a start that walls seen since then show was inside them: check again now.
      const recheck = c.reach === 0 || time - c.reachAt >= REACH_RECHECK || (c.reach === 2 && reachStart(c) > c.reachOut + 5);
      if (!recheck) continue;
      if (due === null || c.reachAt < due.reachAt) due = c;
    }
    if (due === null) return;
    const nav = this.m.world.map.nav;
    const d = Math.max(1e-6, dist(x, z, due.x, due.z));
    const out = Math.min(d, reachStart(due));
    this.goal.x = x;
    this.goal.z = z;
    due.reachAt = time;
    due.reachOut = reachStart(due);
    nav.mover = this.m.me;
    // The start on open ground near that point (a building may stand on it); none found: unknown, so reachable.
    if (!nav.nearestWalkableInto(due.x + ((x - due.x) / d) * out, due.z + ((z - due.z) / d) * out, 30, this.from)) {
      nav.mover = -1;
      due.reach = 1;
      return;
    }
    const path = nav.findPathLimited(this.from, this.goal, REACH_NODES);
    const expanded = nav.lastExpanded;
    nav.mover = -1;
    if (path === null || path.length === 0) due.reach = 2;
    else {
      const end = path[path.length - 1]!;
      due.reach = dist(end.x, end.z, x, z) <= REACH_NEAR || expanded >= REACH_NODES - 1 ? 1 : 2;
    }
  }

  // ---- Internals ----

  private seeSquads(time: number): void {
    const m = this.m;
    const world = m.world;
    const vision = world.vision;
    const territory = world.territory;
    const me = m.me;
    this.visible.length = 0;
    this.visibleStrength.length = 0;
    const list = this.sightings;
    for (let i = 0; i < list.length; i++) list[i]!.visible = false;
    const squads = world.squads;
    for (let i = 0; i < squads.length; i++) {
      const sq = squads[i]!;
      if (sq.destroyed || sq.owner === me || !hostile(world, me, sq.owner) || !vision.squadVisible(me, sq)) continue;
      // Thieves sit at their camp and never raid: no enemy army to arm against (./thieves.ts minds them).
      if (CAMP_UNITS.includes(sq.type) && world.players[sq.owner]?.neutral === true) continue;
      this.visible.push(sq);
      let s = this.byId.get(sq.id);
      if (s === undefined) {
        s = this.pool.pop() ?? newSighting();
        s.id = sq.id;
        s.insideAt = Number.NaN;
        this.byId.set(sq.id, s);
        list.push(s);
      }
      s.owner = sq.owner;
      s.x = sq.anchor.x;
      s.z = sq.anchor.z;
      s.at = time;
      s.line = sq.type.line;
      s.military = sq.type.role === 'military' || sq.type.role === 'guard';
      s.merchant = sq.type.role === 'merchant';
      s.mounted = sq.type.mount === 'horse' || sq.type.mount === 'chariot';
      let alive = 0;
      const so = sq.soldiers;
      for (let k = 0; k < so.length; k++) if (so[k]!.alive) alive++;
      s.soldiers = alive;
      s.strength = s.military ? squadStrength(sq) : 0;
      this.visibleStrength.push(s.strength);
      s.visible = true;
      s.gone = false;
      if (territory.ownerAt(s.x, s.z) === me) {
        if (s.insideAt !== s.insideAt) s.insideAt = time;
      } else s.insideAt = Number.NaN;
    }
  }

  /** Drop old sightings; mark those whose spot is in sight but empty. */
  private forget(time: number): void {
    const vision = this.m.world.vision;
    const me = this.m.me;
    const list = this.sightings;
    let w = 0;
    for (let i = 0; i < list.length; i++) {
      const s = list[i]!;
      if (!s.visible && time - s.at > SQUAD_MEMORY) {
        this.byId.delete(s.id);
        this.pool.push(s);
        continue;
      }
      list[w++] = s;
      if (s.visible) continue;
      if (!s.gone && vision.visible(me, s.x, s.z)) {
        s.gone = true;
        s.insideAt = Number.NaN;
      }
    }
    list.length = w;
  }

  /** The strongest group of each enemy seen now becomes its army sighting. */
  private clusterArmies(time: number): void {
    const vis = this.visible;
    const str = this.visibleStrength;
    for (let i = 0; i < vis.length; i++) {
      const a = vis[i]!;
      if (a.type.role !== 'military') continue;
      let s = 0;
      for (let k = 0; k < vis.length; k++) {
        const b = vis[k]!;
        if (b.owner !== a.owner || b.type.role !== 'military') continue;
        if (dist(a.anchor.x, a.anchor.z, b.anchor.x, b.anchor.z) <= ARMY_CLUSTER) s += str[k]!;
      }
      let rec: ArmySighting | null = null;
      for (let k = 0; k < this.armies.length; k++) if (this.armies[k]!.owner === a.owner) rec = this.armies[k]!;
      if (rec === null) {
        rec = { owner: a.owner, x: 0, z: 0, at: -Infinity, strength: 0 };
        this.armies.push(rec);
      }
      // A fresher sighting this think replaces an old one; within one think the strongest group wins.
      if (rec.at < time || s > rec.strength) {
        rec.x = a.anchor.x;
        rec.z = a.anchor.z;
        rec.at = time;
        rec.strength = s;
      }
    }
    for (let k = 0; k < this.armies.length; k++) {
      const r = this.armies[k]!;
      if (time - r.at > ARMY_SIGHT_MEMORY) r.strength = 0;
    }
  }

  /** Enemy cities: known once any building of theirs was seen; walls, towers and gates as seen. */
  private seeCities(time: number): void {
    const m = this.m;
    const world = m.world;
    const vision = world.vision;
    const me = m.me;
    for (let i = 0; i < this.cities.length; i++) {
      const c = this.cities[i]!;
      c.live = false;
      c.pieces = 0;
      c.towers = 0;
      c.gates = 0;
      c.wallHp = 0;
      c.wallR = 0;
    }
    this.danger.length = 0;
    this.seeClock(time);
    const list = world.buildings;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.owner === me || b.state === 'razed' || !hostile(world, me, b.owner)) continue;
      if (b.city < 0) {
        // A standalone fort or tower outside cities: scouts keep away once seen.
        if (b.type !== 'tower' && b.type !== 'border_fort' && b.type !== 'river_fort' && b.type !== 'siege_fort') continue;
        if (!vision.buildingSeen(me, b)) continue;
        this.danger.push(b.x, b.z);
        continue;
      }
      let c = this.cityById.get(b.city);
      if (c === undefined) {
        if (!vision.buildingSeen(me, b)) continue;
        const city = world.getCity(b.city);
        if (city === undefined || city.ruined || !hostile(world, me, city.owner)) continue;
        c = this.know(city, time);
      }
      if (!isPiece(b) && b.type !== 'town_hall') continue;
      if (!vision.buildingSeen(me, b)) continue;
      if (b.type === 'town_hall' || b.type === 'tower') this.danger.push(b.x, b.z);
      if (!isPiece(b)) continue;
      c.pieces++;
      if (b.type === 'tower') c.towers++;
      else if (b.type === 'gate') c.gates++;
      // Integrity as seen now; a piece out of sight counts as whole (it may have been repaired).
      c.wallHp += vision.buildingInSight(me, b) ? b.integrity : b.maxIntegrity;
      const r = dist(b.x, b.z, c.x, c.z) + Math.max(b.w, b.d) * 0.5;
      if (r > c.wallR) c.wallR = r;
    }
    for (let i = 0; i < this.cities.length; i++) {
      const c = this.cities[i]!;
      const city = world.getCity(c.id);
      if (city === undefined || city.ruined || !hostile(world, me, city.owner)) continue;
      c.live = true;
      c.owner = city.owner;
      c.neutral = world.players[city.owner]?.neutral === true;
      c.capital = city.capital;
      c.name = city.name;
      // The Town Hall's state as seen now (kept while out of sight).
      const hall = world.getBuilding(city.townHall);
      if (hall === undefined || hall.state === 'razed') c.hallShare = 0;
      else if (hall.maxIntegrity > 0 && vision.buildingInSight(me, hall)) c.hallShare = hall.integrity / hall.maxIntegrity;
      c.defence = this.strengthNear(c.x, c.z, Math.max(CITY_DEFENCE_R, c.wallR + 25), c.owner);
    }
  }

  /** An enemy countdown is told to all players, so its city is known even if no scout has been there. */
  private seeClock(time: number): void {
    const world = this.m.world;
    const clock = this.clock;
    clock.city = -1;
    clock.building = -1;
    clock.endsAt = Infinity;
    for (const c of world.countdowns) {
      if (c.endsAt >= clock.endsAt || !hostile(world, this.m.me, c.player)) continue;
      const temple = world.relics.find((r) => r.temple >= 0 && hostile(world, this.m.me, r.owner))?.temple ?? -1;
      const city = world.getCity(world.getBuilding(c.kind === 'wonder' ? c.building : temple)?.city ?? -1);
      if (city === undefined || city.ruined || !hostile(world, this.m.me, city.owner)) continue;
      if (!this.cityById.has(city.id)) this.know(city, time);
      clock.city = city.id;
      clock.building = c.kind === 'wonder' ? c.building : -1;
      clock.endsAt = c.endsAt;
    }
  }

  private know(city: City, time: number): KnownCity {
    const hall = this.m.world.getBuilding(city.townHall);
    const c: KnownCity = {
      id: city.id,
      owner: city.owner,
      name: city.name,
      neutral: false,
      capital: city.capital,
      x: hall !== undefined ? hall.x : city.x,
      z: hall !== undefined ? hall.z : city.z,
      region: city.region,
      pieces: 0,
      towers: 0,
      gates: 0,
      wallHp: 0,
      wallR: 0,
      hallShare: 1,
      defence: 0,
      reach: 0,
      reachAt: time - REACH_RECHECK,
      reachOut: 0,
      live: false,
    };
    this.cities.push(c);
    this.cityById.set(c.id, c);
    return c;
  }

  /** Attack spots on own land and enemy military seen inside the territory. */
  private findThreats(): void {
    const m = this.m;
    const world = m.world;
    const me = m.me;
    for (let i = 0; i < this.threats.length; i++) this.threatPool.push(this.threats[i]!);
    this.threats.length = 0;
    const spots = world.attackSpots;
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i]!;
      if (s.owner !== me || this.byThieves(s.x, s.z)) continue;
      if (this.ownLand(s.x, s.z)) this.addThreat(s.x, s.z, s.first, s.region);
      else if (this.nearRoad(s.x, s.z)) this.addThreat(s.x, s.z, s.first, s.region, true);
    }
    // Attack alerts of the last seconds (a spot may have ended between two thinks).
    const time = world.time;
    let w = 0;
    const al = this.alerts;
    for (let i = 0; i < al.length; i += 4) {
      if (time - al[i + 2]! > ALERT_KEEP) continue;
      al[w++] = al[i]!;
      al[w++] = al[i + 1]!;
      al[w++] = al[i + 2]!;
      al[w++] = al[i + 3]!;
    }
    al.length = w;
    for (let i = 0; i < al.length; i += 4) {
      const x = al[i]!;
      const z = al[i + 1]!;
      if (this.nearThreat(x, z, 50) || this.byThieves(x, z)) continue;
      if (this.ownLand(x, z)) this.addThreat(x, z, al[i + 2]!, al[i + 3]!);
      else if (this.nearRoad(x, z)) this.addThreat(x, z, al[i + 2]!, al[i + 3]!, true);
    }
    const r = this.robbed;
    for (const t of this.threats) {
      if (!t.road) continue;
      r.x = t.x;
      r.z = t.z;
      r.first = t.first;
      r.at = time;
    }
    if (time - r.at < ROAD_KEEP && !this.nearThreat(r.x, r.z, 50) && this.strengthNear(r.x, r.z, ROAD_ARMY, -1, 30) > 0) this.addThreat(r.x, r.z, r.first, -1, true);
    // Enemy military inside the territory: a threat before it strikes once it is strong enough.
    const list = this.sightings;
    for (let i = 0; i < list.length; i++) {
      const s = list[i]!;
      if (!s.military || !s.visible || s.insideAt !== s.insideAt || this.nearThreat(s.x, s.z, 50)) continue;
      if (this.strengthNear(s.x, s.z, 60, -1, 1) < INTRUDER_STRENGTH) continue;
      this.addThreat(s.x, s.z, s.insideAt, -1);
    }
  }

  /** A blow struck round a thieves' camp with no enemy army by: its own party is at work there, nothing to defend. */
  private byThieves(x: number, z: number): boolean {
    return this.m.world.objectives.some((o) => o.kind === 'thievesCamp' && dist(o.x, o.z, x, z) < THIEVES_R) && this.strengthNear(x, z, THIEVES_R, -1, 30) === 0;
  }

  /** A threat point is already within r of (x, z). */
  private nearThreat(x: number, z: number, r: number): boolean {
    for (let k = 0; k < this.threats.length; k++) if (dist(this.threats[k]!.x, this.threats[k]!.z, x, z) < r) return true;
    return false;
  }

  private addThreat(x: number, z: number, first: number, region: number, road = false): void {
    const world = this.m.world;
    const t = this.threatPool.pop() ?? { x: 0, z: 0, first: 0, strength: 0, city: -1, region: -1, road: false };
    t.x = x;
    t.z = z;
    t.first = first;
    t.strength = this.strengthNear(x, z, 90);
    const cityId = world.territory.cityAt(x, z);
    const city = cityId >= 0 ? world.getCity(cityId) : undefined;
    t.city = city !== undefined && city.owner === this.m.me && !city.ruined ? city.id : -1;
    t.region = region >= 0 ? region : city !== undefined ? city.region : -1;
    t.road = road;
    this.threats.push(t);
  }

  /** Near an own city with none of its soldiers by: a caravan or merchant is being robbed there, not an army of its own fighting. */
  private nearRoad(x: number, z: number): boolean {
    const f = this.m.forces;
    for (const sq of f.military) if (dist(sq.anchor.x, sq.anchor.z, x, z) < ROAD_ARMY) return false;
    return f.cities.some((c) => dist(c.x, c.z, x, z) < ROAD_HELP);
  }

  /** Enemy soldiers seen within `fresh` s outside their own land, within `r` of (x, z): they came for it. */
  besiegers(x: number, z: number, r: number, fresh: number): number {
    const world = this.m.world;
    let s = 0;
    for (const e of this.sightings) {
      if (!e.military || e.gone || world.time - e.at > fresh || dist(e.x, e.z, x, z) > r) continue;
      if (world.territory.ownerAt(e.x, e.z) !== e.owner) s += e.strength;
    }
    return s;
  }

  /** Inside own territory, or by an own standalone fort. */
  private ownLand(x: number, z: number): boolean {
    const world = this.m.world;
    if (world.territory.ownerAt(x, z) === this.m.me) return true;
    const list = world.buildings;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.owner === this.m.me && b.city < 0 && b.state !== 'razed' && dist(b.x, b.z, x, z) < 45) return true;
    }
    return false;
  }
}

/** How far out from a known city's hall its reachability search starts: just outside its walls as seen. */
const reachStart = (c: KnownCity): number => Math.max(30, c.wallR + 25);

function newSighting(): Sighting {
  return { id: 0, owner: -1, x: 0, z: 0, at: 0, line: 'spear', military: false, merchant: false, mounted: false, soldiers: 0, strength: 0, visible: false, gone: false, insideAt: Number.NaN };
}
