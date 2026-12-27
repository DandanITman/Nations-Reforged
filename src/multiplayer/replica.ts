// Host → guest render state. Each delta is relative to the last reliable full frame, never
// another delta. Losing or reordering an update cannot leave a unit or a queue out of date.
import { allied } from '../sim/cities/sides';
import { setFootprint } from '../sim/cities/footprint';
import { peekTrees } from '../sim/economy/trees';
import { syncEarthworks } from '../sim/forts/earthwork';
import { setGate } from '../sim/structures';
import type { Building, City, SimEvent } from '../sim/types';
import type { World } from '../sim/World';
import { detailRows, installDetails, type DiscoveredTree } from './replicaDetails';
import { installSiege, siegeRows } from './replicaSiege';
import { applySquad, packMotion, packSquad } from './replicaUnits';

// Three possible cell states. Contiguous runs keep large maps cheap to transmit.
function packFog(world: World, seat: number): number[] {
  const visible = world.vision.visibleGrid(seat), explored = world.vision.exploredGrid(seat);
  if (!visible || !explored) return [];
  const runs: number[] = [];
  let last = -1, n = 0;
  for (let i = 0; i < visible.length; i++) {
    const cell = visible[i] ? 2 : explored[i];
    if (cell !== last) {
      if (n) runs.push(n * 3 + last);
      last = cell;
      n = 0;
    }
    n++;
  }
  if (n) runs.push(n * 3 + last);
  return runs;
}

function unpackFog(world: World, runs: number[]): Uint8Array {
  if (!runs.length) return new Uint8Array();
  const data = new Uint8Array(world.vision.cols * world.vision.rows);
  let start = 0;
  for (const run of runs) {
    const end = start + Math.floor(run / 3);
    if (!Number.isSafeInteger(run) || start >= end || end > data.length) throw new Error('Invalid fog run');
    data.fill(run % 3, start, end);
    start = end;
  }
  if (start !== data.length) throw new Error('Incomplete fog update');
  return data;
}

/** Buildings remain as last seen until a scout returns. No live production information. */
function visibleBuildings(world: World, viewer: number, seen: Map<number, Building>): Building[] {
  for (const [id, b] of seen) {
    if (world.vision.buildingInSight(viewer, b)) seen.delete(id);
  }
  const own: Building[] = [];
  for (const b of world.buildings) {
    if (allied(world, viewer, b.owner)) {
      seen.delete(b.id);
      own.push(b);
    } else if (world.vision.buildingInSight(viewer, b)) {
      seen.set(b.id, {
        ...b, workers: [], queue: [], repeat: null, rally: null, research: null, researchQueue: [],
        practice: undefined, practiceUntil: undefined, reserve: undefined, floorProgress: undefined,
        council: undefined, project: undefined, plantReadyAt: undefined,
        drawbridge: b.drawbridge && { ...b.drawbridge }, fort: b.fort && { ...b.fort },
      });
    }
  }
  return own.concat([...seen.values()].sort((a, b) => a.id - b.id));
}

function visibleCities(world: World, viewer: number, memory: Map<number, City>): City[] {
  for (const [id, c] of memory) {
    if (world.vision.visible(viewer, c.x, c.z)) memory.delete(id);
  }
  const cities: City[] = [];
  for (const c of world.cities) {
    if (allied(world, viewer, c.owner)) {
      memory.delete(c.id);
      cities.push(c);
      continue;
    }
    const hall = world.getBuilding(c.townHall);
    // A neutral trading partner remains selectable. Other hostile cities stay at their last
    // scouted location and level, even when the settlement packs up behind the fog.
    if (!c.freeCity && !(hall && world.vision.buildingInSight(viewer, hall))) continue;
    memory.set(c.id, {
      ...c, prefect: undefined, farmSlots: [], migration: undefined, curtain: undefined,
      campReadyAt: undefined, seasonalCamp: undefined, survey: undefined,
    });
  }
  return cities.concat([...memory.values()].sort((a, b) => a.id - b.id));
}

function visibleEvent(world: World, seat: number, e: SimEvent): boolean {
  switch (e.kind) {
    case 'victory': case 'playerDefeated': case 'damBroken': case 'countdown': case 'aiMessage':
      return true;
    case 'refused': case 'alert': case 'tradeArrived': case 'delivered': case 'goldRush': case 'marketTraded':
      return e.owner === seat;
    case 'eventAnnounced': case 'eventStarted': case 'eventEnded':
      return e.target === seat;
    case 'lastBell':
      return allied(world, seat, e.owner) || allied(world, seat, e.by) || world.vision.visible(seat, e.x, e.z);
    case 'swing':
      return [e.attacker, e.target].some(id => {
        const sq = world.squadOfSoldier(id);
        return sq && world.vision.squadVisible(seat, sq);
      });
  }
  if ('owner' in e && allied(world, seat, e.owner)) return true;
  if ('x' in e && 'z' in e && world.vision.visible(seat, e.x, e.z)) return true;
  if ('squad' in e) {
    const sq = world.getSquad(e.squad);
    if (sq && world.vision.squadVisible(seat, sq)) return true;
    if ('soldier' in e) {
      const pos = world.soldier(e.soldier)?.pos;
      if (pos && world.vision.visible(seat, pos.x, pos.z)) return true;
    }
  }
  return false;
}

/** An enemy war cry in sight can reach a place in the fog (Wu Zetian's Barracks): that place is left out. */
function inSight<E extends SimEvent>(world: World, seat: number, e: E): E {
  if (e.kind !== 'heroAbility' || e.at === undefined || allied(world, seat, e.owner)) return e;
  return { ...e, at: e.at.filter(p => world.vision.visible(seat, p.x, p.z)) };
}

// The seat keeps its discoveries across transport reconnects. A new world starts fresh.
interface Discoveries {
  buildings: Map<number, Building>;
  cities: Map<number, City>;
  plantings: Map<number, DiscoveredTree>;
}
const discoveries = new WeakMap<World, Map<number, Discoveries>>();

function view(world: World, viewer: number, seen: Discoveries, fog: number[]) {
  const friendly = ({ owner }: { owner: number }) => allied(world, viewer, owner);
  const visible = (item: { owner: number; x: number; z: number }) => friendly(item) || world.vision.visible(viewer, item.x, item.z);
  const squads = world.squads.filter(sq => friendly(sq) || world.vision.squadVisible(viewer, sq));
  const buildings = visibleBuildings(world, viewer, seen.buildings);
  const cities = visibleCities(world, viewer, seen.cities);
  const details = detailRows(world, viewer, cities, seen.plantings);
  const firstPlanted = peekTrees(world)?.plantedFrom ?? Infinity;
  return {
    fog: [fog],
    players: world.playerStates.map(p => p.id === viewer || world.outcome ? p : { id: p.id, age: p.age, defeated: p.defeated }),
    squads: squads.map(sq => {
      const row = packSquad(world, viewer, sq);
      if (row.work && row.work.tree >= firstPlanted) row.work.tree = seen.plantings.get(row.work.tree)?.index ?? -1;
      return row;
    }),
    motion: squads.map(packMotion),
    buildings, cities,
    armies: world.armies.filter(friendly),
    traps: world.traps.filter(t => t.seenBy & (1 << viewer)).map(t => ({ ...t, seenBy: 1 << viewer })),
    routes: world.routes.filter(friendly),
    spots: world.attackSpots.filter(s => s.owner === viewer),
    fieldworks: world.fieldworks.filter(visible),
    projectiles: world.projectiles.filter(visible),
    objectives: world.objectives.map(o => o.used ? o : { ...o, reward: null }),
    relics: world.relics.filter(r => r.owner < 0 || visible(r)),
    events: world.mapEvents.filter(e => e.target === viewer),
    countdowns: world.countdowns,
    history: world.outcome ? world.history : [],
    ...details,
    ...siegeRows(world, viewer, squads, buildings),
  };
}
type View = ReturnType<typeof view>;
type Table = keyof View;
type Delta = { [K in Table]?: (View[K][number] | null)[] };
interface Frame {
  viewer: number;
  tick: number;
  time: number;
  outcome: World['outcome'];
  base: number;
  full: boolean;
  events: SimEvent[];
  rows: Delta;
}

/** One encoder per connection. Keep it across periodic full frames so scouting memories survive. */
export function createReplica(world: World, viewer: number) {
  const baseline = new Map<Table, string[]>();
  const seats = discoveries.get(world) ?? new Map<number, Discoveries>();
  const seen = seats.get(viewer) ?? { buildings: new Map(), cities: new Map(), plantings: new Map() };
  seats.set(viewer, seen);
  discoveries.set(world, seats);
  let base = -1, fogVersion = -1, fog: number[] = [];
  let lastSeq = 0;
  let recent: SimEvent[] = [];
  return {
    capture(full: boolean): string {
      full ||= base === -1;
      if (full) base = world.tick;
      const version = world.vision.version(viewer);
      if (version !== fogVersion) {
        fog = packFog(world, viewer);
        fogVersion = version;
      }
      // Repeat a short tail so a dropped motion update doesn't swallow a shot or an alert.
      const earliest = world.tick - 10;
      recent = recent.filter(e => e.tick >= earliest);
      lastSeq = world.events.forEachSince(lastSeq, e => {
        if (e.tick >= earliest && visibleEvent(world, viewer, e)) recent.push(inSight(world, viewer, e));
      });
      const state = view(world, viewer, seen, fog);
      const frame: Frame = { viewer, tick: world.tick, time: world.time, outcome: world.outcome, base, full, events: recent, rows: {} };
      for (const k of Object.keys(state) as Table[]) {
        const table = state[k];
        const prior = baseline.get(k);
        const encoded = table.map(item => JSON.stringify(item));
        if (full) {
          baseline.set(k, encoded);
          Object.assign(frame.rows, { [k]: table });
        } else if (prior?.length !== encoded.length || encoded.some((s, i) => s !== prior[i])) {
          // An omitted table reuses the baseline. Within a changed table null means same row.
          Object.assign(frame.rows, { [k]: table.map((item, i) => encoded[i] === prior?.[i] ? null : item) });
        }
      }
      return JSON.stringify(frame);
    },
  };
}

interface Receiver {
  base: number;
  rows: View;
  seq: number;
  received: number;
  interval: number;
  fog: string;
}
const receivers = new WeakMap<World, Receiver>();

/** Use the existing renderer's previous/current poses between network updates. */
export function replicaAlpha(world: World): number {
  const r = receivers.get(world);
  return r ? Math.min(1, (performance.now() - r.received) / r.interval) : 1;
}

/** Preserve identities used by renderer caches and UI selections, including when optional fields clear. */
function sync<T extends { id: number }>(list: T[], rows: T[]): void {
  const before = new Map(list.map(item => [item.id, item]));
  list.length = 0;
  for (const row of rows) {
    const item = before.get(row.id);
    if (item) for (const key in item) if (!Object.hasOwn(row, key)) delete item[key];
    list.push(Object.assign(item ?? {}, row));
  }
}

function install(world: World, viewer: number, rows: View): void {
  rows.players.forEach((p, i) => Object.assign(world.player(i), p));
  const squads = rows.squads.map((s, i) => applySquad(world, s, rows.motion[i]));
  world.squads.length = 0;
  for (const sq of squads) world.squads.push(sq);
  const buildings = new Map(rows.buildings.map(b => [b.id, b]));
  for (const b of world.buildings) {
    const next = buildings.get(b.id);
    if (!next || next.state === 'razed' || next.owner !== b.owner || next.x !== b.x || next.z !== b.z || next.rot !== b.rot) {
      setFootprint(world, b, false);
      setGate(world, b, false);
    }
  }
  sync(world.buildings, rows.buildings);
  for (const b of world.buildings) {
    b.hitAt ??= -Infinity;
    if (b.type === 'gate') setGate(world, b, b.state === 'done');
    else if (b.state !== 'razed') setFootprint(world, b, true, false);
  }
  sync(world.cities, rows.cities);
  syncEarthworks(world);
  sync(world.armies, rows.armies);
  sync(world.fieldworks, rows.fieldworks);
  sync(world.traps, rows.traps);
  sync(world.objectives, rows.objectives);
  sync(world.relics, rows.relics);
  sync(world.routes, rows.routes);
  sync(world.mapEvents, rows.events);
  const old = new Map(world.projectiles.map(p => [p.id, p]));
  world.projectiles.length = 0;
  for (const p of rows.projectiles) {
    const prev = old.get(p.id);
    world.projectiles.push(prev ? { ...p, px: prev.x, py: prev.y, pz: prev.z } : { ...p });
  }
  world.attackSpots.splice(0, world.attackSpots.length, ...rows.spots);
  world.countdowns.splice(0, world.countdowns.length, ...rows.countdowns);
  world.history.splice(0, world.history.length, ...rows.history);
  world.indexReplica();
  world.territory.sync(world.cities, world.buildings);
  installDetails(world, viewer, rows);
  installSiege(world, rows);
}

/** Ignore stale or orphaned deltas. A new reliable frame establishes a fresh baseline. */
export function applyReplica(world: World, payload: string, viewer: number): void {
  const frame: Frame = JSON.parse(payload, (key, value) => {
    if (key === '__proto__' || key === 'prototype' || key === 'constructor') throw new Error('Invalid replica key');
    return value;
  });
  if (frame.viewer !== viewer || !Number.isSafeInteger(frame.tick) || frame.tick < world.tick) return;
  const prior = receivers.get(world);
  if (!frame.full && (!prior || frame.base !== prior.base || frame.tick === world.tick)) return;
  const rows = (frame.full ? {} : { ...prior?.rows }) as View;
  for (const [k, values] of Object.entries(frame.rows)) {
    const table = frame.full ? undefined : prior?.rows[k as Table];
    const decoded = values.map((item, i) => item ?? table?.[i]);
    if (decoded.includes(undefined)) throw new Error('Missing replica row');
    Object.assign(rows, { [k]: decoded });
  }
  // Hosts still running the pre-planting build have no grove table.
  rows.plantings ??= [];
  if (rows.players.length !== world.players.length || rows.squads.length !== rows.motion.length) throw new Error('Mismatched replica');
  // Network ids also index typed arrays and rendering pools. Reject non-game-sized ids before allocating.
  const checkId = (id: number): void => {
    if (!Number.isSafeInteger(id) || id < 1 || id > 1_000_000) throw new Error('Invalid replica id');
  };
  for (const b of rows.buildings) checkId(b.id);
  for (const sq of rows.motion) {
    checkId(sq.id);
    for (const man of sq.men) checkId(man[0]);
  }
  // Measure network cadence in real time. Changing the host's game speed affects distance
  // travelled per snapshot, not the time available to interpolate that distance.
  const received = performance.now();
  const interval = prior ? 0.8 * prior.interval + 0.2 * Math.max(50, Math.min(160, received - prior.received)) : 100;
  const fog = JSON.stringify(rows.fog[0]);
  const grid = frame.full || fog !== prior?.fog || frame.rows.buildings ? unpackFog(world, rows.fog[0]) : undefined;
  world.tick = frame.tick;
  world.time = frame.time;
  world.outcome = frame.outcome;
  install(world, viewer, rows);
  if (grid) world.vision.setReplica(world, viewer, grid);
  world.events.trim(world.tick);
  let seq = prior?.seq ?? 0;
  for (const e of frame.events) {
    if (e.seq <= seq) continue;
    world.events.push(e, e.tick);
    seq = e.seq;
  }
  receivers.set(world, { base: frame.base, rows: frame.full ? rows : prior!.rows, seq, received, interval, fog });
}
