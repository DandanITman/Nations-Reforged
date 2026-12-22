// Castle ditch and moat (docs/TECH.md section 33.x, play-test round 3). Dig ditch plans a trench round a
// city's wall rings: the nav cells DITCH.gap to gap + width out from the nearest wall piece, outside the
// ground the rings enclose (inside.ts), with a causeway of undug ground before every gate. The band is
// cut into pieces of at most DITCH.maxPiece along the wall each cell lies nearest to; each piece is a
// 'ditch' site (a Building with fort info, so builders, refunds and Rebuild treat it like a wall piece)
// that keeps its exact cells. Ground that cannot be dug (water, cliffs, buildings) is left out, and a
// piece that is mostly such ground is dropped.
//
// A finished piece is a dry ditch on the nav grid (NavGrid.setDitch): foot soldiers cross it at
// DITCH.footSpeed and their paths pay DITCH.navPenalty per cell, so they prefer the causeways; mounted,
// wheeled and crewed squads cannot enter it at all (nav/heavy.ts). Enemy foot fill it (combat/fill.ts);
// at 0 integrity it is razed: filled, open to all, and Rebuild digs it out again.
//
// Flood moat (Medieval age and up) turns a finished ditch within DITCH.waterReach of river or lake
// water into a moat over DITCH.floodTime: its pieces block everyone (nav obstacles, men in it step out)
// and take DITCH.moatMult times the filling. Pieces finished or dug again later in a flooded city are
// moats too. England's Square Fort includes the water as soon as its first tower is finished.
// State lives in a WeakMap per world and is rebuilt by replaying the saved commands.

import { AGES } from '../../data/ages';
import { DITCH } from '../../data/forts';
import { RESOURCES, type Cost } from '../../data/resources';
import { blockBatch } from '../cities/footprint';
import { footMask } from '../cities/geometry';
import { missing, notEnough, pay, refuse } from '../economy/players';
import { econOf } from '../economy/state';
import { heightAt } from '../map/heightfield';
import { NAV_BORDER } from '../nav/buildNav';
import { structureDefaults } from '../structures';
import type { Building, BuildingState, City, Command } from '../types';
import type { World } from '../World';
import { roundCost, styleOf } from './common';
import { placeDrawbridges } from './drawbridge';
import { cityInside, insideAt } from './inside';
import { blockCells } from './pieces';
import { SITE_SHARE } from './tuning';

/** One planned ditch piece: a rect for render and picking, and the exact nav cells it digs. */
export interface DitchDraft {
  x: number;
  z: number;
  /** Faces out of the ring like the wall it follows; w runs along the ditch, d across it. */
  rot: number;
  w: number;
  d: number;
  cells: Int32Array;
}

/** A Dig ditch plan: the pieces, total length (m), price and worker-seconds, and what blocks it (null when it can be dug now). */
export interface DitchPlan {
  pieces: DitchDraft[];
  length: number;
  cost: Cost;
  buildTime: number;
  problem: string | null;
}

/** A ditch piece the module watches. */
interface DitchRec {
  id: number;
  b: Building;
  cells: Int32Array;
  /** The cells are a dry ditch on the nav grid now, and a moat (obstacles) now. */
  dug: boolean;
  wet: boolean;
  /** State seen last tick. */
  state: BuildingState;
}

/** A city's flood: started at `start` (sim time), a moat once `done`. */
interface Flood {
  city: number;
  start: number;
  done: boolean;
}

interface DitchState {
  recs: DitchRec[];
  byId: Map<number, DitchRec>;
  /** world.buildings.length at the last scan for ditch pieces nobody tracks. */
  scanned: number;
  floods: Flood[];
  /** Towers of new English Square Forts, by city. The first tower completed earns the moat. */
  squareTowers: Map<number, Building[]>;
  /** UI offers: the last band planned per city and what it was planned on. */
  offers: Map<number, { sig: number; band: DitchPlan }>;
}

const states = new WeakMap<World, DitchState>();

function stateOf(world: World): DitchState {
  let s = states.get(world);
  if (s === undefined) {
    s = { recs: [], byId: new Map(), scanned: -1, floods: [], squareTowers: new Map(), offers: new Map() };
    states.set(world, s);
  }
  return s;
}

/** Guest ditch meshes read flood timers, without running the local digging or flooding simulation. */
export function setReplicaMoats(world: World, levels: [number, number][]): void {
  const s = stateOf(world);
  s.floods = levels.map(([city, level]) => ({ city, start: world.time - level * DITCH.floodTime, done: level === 1 }));
  s.byId.clear();
  for (const b of world.buildings) {
    if (b.type !== 'ditch' || b.state !== 'done' || !floodOf(s, b.city)?.done) continue;
    s.byId.set(b.id, { id: b.id, b, cells: new Int32Array(0), dug: true, wet: true, state: b.state });
  }
}

const isRingPiece = (b: Building): boolean => b.fort !== null && (b.type === 'wall' || b.type === 'gate' || b.type === 'tower');

/** The age a moat needs, by name. */
const MOAT_AGE = AGES[DITCH.moatAge - 1]!.name;

// ---- Queries ----

/** True when `cityId` has a ditch piece (any state: a filled one comes back with Rebuild). */
export function hasDitch(world: World, cityId: number): boolean {
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) if (list[i]!.type === 'ditch' && list[i]!.city === cityId) return true;
  return false;
}

/** True when ditch piece `b` is a moat now (flooded, finished, not filled). Pure read for render and UI. */
export function ditchFlooded(world: World, b: Building): boolean {
  const rec = states.get(world)?.byId.get(b.id);
  return rec !== undefined && rec.b === b && rec.wet;
}

/** How far a city's flood has come: 0 none, rising to 1 once its ditch is a moat. Pure read for render. */
export function moatLevel(world: World, cityId: number): number {
  const s = states.get(world);
  if (s === undefined) return 0;
  for (const f of s.floods) {
    if (f.city !== cityId) continue;
    return f.done ? 1 : Math.min(1, Math.max(0, (world.time - f.start) / DITCH.floodTime));
  }
  return 0;
}

function floodOf(s: DitchState, cityId: number): Flood | null {
  const list = s.floods;
  for (let i = 0; i < list.length; i++) if (list[i]!.city === cityId) return list[i]!;
  return null;
}

// ---- Planning ----

/** Distance from (px, pz) to a building's footprint rect (0 inside). */
function rectDist(b: Building, px: number, pz: number): number {
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  const dx = px - b.x;
  const dz = pz - b.z;
  const ox = Math.abs(dx * c - dz * s) - b.w * 0.5;
  const oz = Math.abs(dx * s + dz * c) - b.d * 0.5;
  const ax = ox > 0 ? ox : 0;
  const az = oz > 0 ? oz : 0;
  return Math.sqrt(ax * ax + az * az);
}

/** Price of `meters` of ditch, to a tenth. */
function priceOf(meters: number): Cost {
  const out: Cost = {};
  for (const r of RESOURCES) {
    const v = DITCH.costPerMeter[r];
    if (v !== undefined && v > 0) out[r] = Math.round(v * meters * 10) / 10;
  }
  return out;
}

const none = (problem: string): DitchPlan => ({ pieces: [], length: 0, cost: {}, buildTime: 0, problem });

/**
 * The ditch band of a city, cut into pieces, with its price; `problem` says why it cannot be dug at all
 * (not the stock: planDitch adds that). Allocates (command and offer time only).
 */
function bandOf(world: World, city: City): DitchPlan {
  if (city.ruined) return none('The city is in ruins');
  if (hasDitch(world, city.id)) return none('The city has a ditch');
  if (states.get(world)?.squareTowers.has(city.id)) return none('Finish a Square Fort tower for a free moat');
  if (world.player(city.owner).age < DITCH.minAge) return none(`Needs the ${AGES[DITCH.minAge - 1]!.name}`);
  const pieces: Building[] = [];
  for (const b of world.buildings) if (b.city === city.id && isRingPiece(b)) pieces.push(b);
  if (pieces.length === 0) return none('Needs walls first');

  const map = world.map;
  const nav = map.nav;
  const cell = nav.cell;
  const gap = DITCH.gap;
  const outer = DITCH.gap + DITCH.width;
  const reach = outer + cell;
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  let anyWall = false;
  for (const b of pieces) {
    const r = 0.5 * Math.hypot(b.w, b.d);
    x0 = Math.min(x0, b.x - r);
    z0 = Math.min(z0, b.z - r);
    x1 = Math.max(x1, b.x + r);
    z1 = Math.max(z1, b.z + r);
    if (b.type === 'wall') anyWall = true;
  }
  const cx0 = Math.max(0, Math.floor((x0 - reach) / cell));
  const cz0 = Math.max(0, Math.floor((z0 - reach) / cell));
  const cx1 = Math.min(nav.cols - 1, Math.floor((x1 + reach) / cell));
  const cz1 = Math.min(nav.rows - 1, Math.floor((z1 + reach) / cell));
  const inside = cityInside(world, city);
  const gates = pieces.filter((b) => b.type === 'gate');
  const half = DITCH.causeway * 0.5;

  // Band cells: index, the wall piece it follows, and whether it cannot be dug.
  const idx: number[] = [];
  const owner: number[] = [];
  const bad: boolean[] = [];
  for (let cz = cz0; cz <= cz1; cz++) {
    const pz = (cz + 0.5) * cell;
    for (let cx = cx0; cx <= cx1; cx++) {
      const px = (cx + 0.5) * cell;
      if (inside !== null && insideAt(inside, px, pz)) continue;
      let best = Infinity;
      let bi = -1;
      let bestWall = Infinity;
      let wi = -1;
      for (let k = 0; k < pieces.length; k++) {
        const p = pieces[k]!;
        const d = rectDist(p, px, pz);
        if (d < best) {
          best = d;
          bi = k;
        }
        if (anyWall && p.type === 'wall' && d < bestWall) {
          bestWall = d;
          wi = k;
        }
      }
      if (!(best > gap && best <= outer)) continue;
      const near = pieces[bi]!;
      // Rings that do not close round the Town Hall: the outer side is the way the nearest piece faces.
      if (inside === null && (px - near.x) * Math.sin(near.rot) + (pz - near.z) * Math.cos(near.rot) <= 0) continue;
      let causeway = false;
      for (const g of gates) {
        const dx = px - g.x;
        const dz = pz - g.z;
        const u = dx * Math.cos(g.rot) - dz * Math.sin(g.rot);
        const v = dx * Math.sin(g.rot) + dz * Math.cos(g.rot);
        if (Math.abs(u) < half && v > 0 && v < reach + g.d) {
          causeway = true;
          break;
        }
      }
      if (causeway) continue;
      const i = nav.index(cx, cz);
      const rim = cx < NAV_BORDER || cz < NAV_BORDER || cx >= nav.cols - NAV_BORDER || cz >= nav.rows - NAV_BORDER;
      const blocked = rim || nav.terrainSpeed(i) === 0 || nav.hasObstacle(i) || heightAt(map, px, pz) < map.waterLevel;
      idx.push(i);
      owner.push(wi >= 0 ? wi : bi);
      bad.push(blocked);
    }
  }
  if (idx.length === 0) return none('No room for a ditch here');
  let badCount = 0;
  for (const v of bad) if (v) badCount++;
  if (badCount > idx.length * DITCH.maxBadShare) return none('The ground here cannot be dug');

  // Cut each wall's cells into pieces along the wall: at most maxPiece long, split where the band breaks.
  const drafts: DitchDraft[] = [];
  const split = cell * 1.6;
  for (let k = 0; k < pieces.length; k++) {
    const p = pieces[k]!;
    const ax = Math.cos(p.rot);
    const az = -Math.sin(p.rot);
    const nx = Math.sin(p.rot);
    const nz = Math.cos(p.rot);
    const mine: { i: number; u: number; v: number; bad: boolean }[] = [];
    for (let n = 0; n < idx.length; n++) {
      if (owner[n] !== k) continue;
      const i = idx[n]!;
      const cx = i % nav.cols;
      const cz = (i - cx) / nav.cols;
      const dx = (cx + 0.5) * cell - p.x;
      const dz = (cz + 0.5) * cell - p.z;
      mine.push({ i, u: dx * ax + dz * az, v: dx * nx + dz * nz, bad: bad[n]! });
    }
    if (mine.length === 0) continue;
    mine.sort((a, b) => a.u - b.u || a.i - b.i);
    let start = 0;
    for (let n = 1; n <= mine.length; n++) {
      const cut = n === mine.length || mine[n]!.u - mine[n - 1]!.u > split || mine[n]!.u - mine[start]!.u > DITCH.maxPiece - cell;
      if (!cut) continue;
      const draft = draftOf(mine, start, n, p, ax, az, nx, nz, cell);
      if (draft !== null) drafts.push(draft);
      start = n;
    }
  }
  if (drafts.length === 0) return none('The ground here cannot be dug');
  let length = 0;
  for (const d of drafts) length += d.w;
  return {
    pieces: drafts,
    length,
    cost: roundCost(priceOf(length)),
    buildTime: DITCH.buildPerMeter * length,
    problem: null,
  };
}

/** One piece from cells [from, to) of a wall's sorted band, or null when it is mostly ground that cannot be dug. */
function draftOf(
  mine: readonly { i: number; u: number; v: number; bad: boolean }[],
  from: number,
  to: number,
  p: Building,
  ax: number,
  az: number,
  nx: number,
  nz: number,
  cell: number,
): DitchDraft | null {
  let good = 0;
  let umin = Infinity;
  let umax = -Infinity;
  let vmin = Infinity;
  let vmax = -Infinity;
  for (let n = from; n < to; n++) {
    const c = mine[n]!;
    if (c.bad) continue;
    good++;
    umin = Math.min(umin, c.u);
    umax = Math.max(umax, c.u);
    vmin = Math.min(vmin, c.v);
    vmax = Math.max(vmax, c.v);
  }
  if (good === 0 || good * 2 < to - from) return null;
  const cells = new Int32Array(good);
  let k = 0;
  for (let n = from; n < to; n++) if (!mine[n]!.bad) cells[k++] = mine[n]!.i;
  const uc = (umin + umax) * 0.5;
  const vc = (vmin + vmax) * 0.5;
  return {
    x: p.x + ax * uc + nx * vc,
    z: p.z + az * uc + nz * vc,
    rot: p.rot,
    w: umax - umin + cell,
    d: DITCH.width,
    cells,
  };
}

/** The Dig ditch plan of a city now, with what blocks it (the stock too). Plans afresh (a few ms). */
export function planDitch(world: World, city: City): DitchPlan {
  const plan = bandOf(world, city);
  if (plan.problem !== null) return plan;
  const r = missing(world.player(city.owner), plan.cost);
  if (r !== null) plan.problem = notEnough(r);
  return plan;
}

/** Hash of what a city's band depends on (cheap): its ring pieces, the building count and the owner's age. */
function bandSignature(world: World, city: City): number {
  let h = 0x811c9dc5;
  const mix = (v: number): void => {
    h = Math.imul(h ^ (v | 0), 0x01000193);
  };
  mix(city.id);
  mix(city.owner);
  mix(city.ruined ? 1 : 0);
  mix(world.buildings.length);
  mix(world.player(city.owner).age);
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.city !== city.id) continue;
    if (b.type === 'ditch') mix(-7);
    else if (isRingPiece(b)) {
      mix(b.id);
      mix(b.state === 'razed' ? 2 : b.state === 'site' ? 1 : 0);
    }
  }
  return h >>> 0;
}

/**
 * The Dig ditch button of a city (UI and AI): its price, length and what blocks it (null when it can be
 * dug now). Null when the button is not offered: no wall pieces, or the city has a ditch. The band is
 * cached until the city's walls or buildings change; the order plans afresh.
 */
export function ditchOffer(world: World, cityId: number): { cost: Cost; length: number; pieces: number; problem: string | null } | null {
  const city = world.getCity(cityId);
  if (city === undefined || world.playerStates[city.owner] === undefined || city.ruined) return null;
  if (city.fortLayout === null || hasDitch(world, city.id)) return null;
  const s = stateOf(world);
  if (s.squareTowers.has(city.id)) return null;
  const sig = bandSignature(world, city);
  let hit = s.offers.get(city.id);
  if (hit === undefined || hit.sig !== sig) {
    hit = { sig, band: bandOf(world, city) };
    s.offers.set(city.id, hit);
  }
  const band = hit.band;
  if (band.problem === 'Needs walls first' || band.problem === 'The city has a ditch') return null;
  let problem = band.problem;
  if (problem === null) {
    const r = missing(world.player(city.owner), band.cost);
    if (r !== null) problem = notEnough(r);
  }
  return { cost: band.cost, length: band.length, pieces: band.pieces.length, problem };
}

// ---- Dig ditch ----

/** Next ring id (rings are numbered per world; the ditch takes its own, so builders go piece to piece along it). */
function nextRing(world: World): number {
  let top = 0;
  for (const b of world.buildings) if (b.fort !== null && b.fort.ring > top) top = b.fort.ring;
  return top + 1;
}

/** Full fill points of a ditch piece `w` long: dry, or as a moat. */
const integrityOf = (w: number, wet: boolean): number => Math.round(DITCH.integrityPerMeter * w) * (wet ? DITCH.moatMult : 1);

/** Place one planned piece as a site and start watching it. */
function placeDitch(world: World, owner: number, city: City, d: DitchDraft, ring: number, era: number): Building {
  const max = integrityOf(d.w, false);
  const b: Building = {
    id: world.newBuildingId(),
    type: 'ditch',
    owner,
    city: city.id,
    x: d.x,
    z: d.z,
    rot: d.rot,
    state: 'site',
    progress: 0,
    integrity: max * SITE_SHARE,
    maxIntegrity: max,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era,
    ...structureDefaults('ditch'),
    w: d.w,
    d: d.d,
    fort: {
      ring,
      layout: city.fortLayout ?? 'tight',
      era,
      material: 'earth',
      buildTime: DITCH.buildPerMeter * d.w,
      paid: priceOf(d.w),
      weapon: null,
      height: 0,
    },
  };
  world.addBuilding(b);
  track(world, b, d.cells);
  return b;
}

/** The digDitch command: plan the band now, pay and place every piece as a site. */
export function digDitch(world: World, cmd: Extract<Command, { kind: 'digDitch' }>): void {
  const p = cmd.player;
  const city = world.getCity(cmd.city);
  if (city === undefined || city.owner !== p) {
    refuse(world, p, 'Not your city');
    return;
  }
  const plan = planDitch(world, city);
  if (plan.problem !== null) {
    refuse(world, p, plan.problem);
    return;
  }
  pay(world.player(p), plan.cost);
  const ring = nextRing(world);
  const { era } = styleOf(world, p);
  for (const d of plan.pieces) placeDitch(world, p, city, d, ring, era);
  stateOf(world).offers.delete(city.id);
  world.events.push({ kind: 'ditchPlaced', city: city.id, owner: p, pieces: plan.pieces.length }, world.tick);
  // Idle citizens go to the new sites at the next governor run.
  const pe = econOf(world).players[p];
  if (pe !== undefined) pe.govT = Math.min(pe.govT, 0);
}

/**
 * A free ditch round a city's rings (play-test round 10b: Rome's Theodosian Walls, sim/nations/theodosian.ts):
 * the Dig ditch band, placed at no cost and already dug. Rebuild after it is filled costs the usual price.
 * Returns the pieces placed (0 when the city has a ditch or the band cannot be dug).
 */
export function freeDitch(world: World, city: City): number {
  const plan = bandOf(world, city);
  if (plan.problem !== null) return 0;
  placeFreeDitch(world, city, plan);
  world.events.push({ kind: 'ditchPlaced', city: city.id, owner: city.owner, pieces: plan.pieces.length }, world.tick);
  return plan.pieces.length;
}

function placeFreeDitch(world: World, city: City, plan: DitchPlan): void {
  const p = city.owner;
  const ring = nextRing(world);
  const { era } = styleOf(world, p);
  const s = stateOf(world);
  for (const d of plan.pieces) {
    const b = placeDitch(world, p, city, d, ring, era);
    b.state = 'done';
    b.progress = b.fort!.buildTime;
    b.integrity = b.maxIntegrity;
    const rec = s.byId.get(b.id);
    if (rec !== undefined) apply(world, s, rec, b);
  }
  s.offers.delete(city.id);
}

/** Watch just this new ring. A cancelled plan must not leave a free moat behind. */
export function squareMoat(world: World, city: City, ring: number): void {
  const s = stateOf(world);
  if (city.fortLayout !== 'squareFort' || hasDitch(world, city.id) || floodOf(s, city.id)) return;
  const towers = world.buildings.filter((b) => b.city === city.id && b.type === 'tower' && b.fort?.ring === ring);
  if (towers.length) s.squareTowers.set(city.id, towers);
}

/** The Square Fort supplies its own water and a movable deck across each gate's opening. */
function stepSquareMoats(world: World, s: DitchState): void {
  for (const [id, towers] of s.squareTowers) {
    const city = world.getCity(id);
    if (city?.fortLayout !== 'squareFort' || !towers.some((b) => world.getBuilding(b.id) === b)) {
      s.squareTowers.delete(id);
      continue;
    }
    if (!towers.some((b) => b.state === 'done' && world.getBuilding(b.id) === b)) continue;
    s.squareTowers.delete(id);
    const plan = bandOf(world, city);
    if (plan.problem !== null) continue;
    s.floods.push({ city: id, start: world.time, done: true });
    blockBatch(world, () => placeFreeDitch(world, city, plan));
    placeDrawbridges(world, city, towers[0]!.fort!.ring);
    world.events.push({ kind: 'moatFlooded', city: id, owner: city.owner, done: true, x: city.x, z: city.z }, world.tick);
  }
}

// ---- Flood moat ----

/** True when river or lake water lies within `r` of (x, z): a height-grid vertex under the water level. */
function waterNear(world: World, x: number, z: number, r: number): boolean {
  const map = world.map;
  const res = map.heightRes;
  const h = map.heights;
  const sea = map.waterLevel;
  const ix0 = Math.max(0, Math.floor((x - r) / res));
  const ix1 = Math.min(map.hw - 1, Math.ceil((x + r) / res));
  const iz0 = Math.max(0, Math.floor((z - r) / res));
  const iz1 = Math.min(map.hd - 1, Math.ceil((z + r) / res));
  const r2 = r * r;
  for (let iz = iz0; iz <= iz1; iz++) {
    const dz = iz * res - z;
    for (let ix = ix0; ix <= ix1; ix++) {
      const dx = ix * res - x;
      if (dx * dx + dz * dz <= r2 && h[iz * map.hw + ix]! < sea) return true;
    }
  }
  return false;
}

/** True when a piece of the list lies within DITCH.waterReach of water (`done` pieces only when asked). */
function ditchNearWater(world: World, cityId: number, done: boolean): boolean {
  for (const b of world.buildings) {
    if (b.type !== 'ditch' || b.city !== cityId || b.state === 'razed') continue;
    if (done && b.state !== 'done') continue;
    if (waterNear(world, b.x, b.z, DITCH.waterReach + b.w * 0.5)) return true;
  }
  return false;
}

/**
 * The Flood moat button of a city: its price and what blocks it (null when it can be flooded now). Null
 * when it is not offered: no ditch, no water within reach, or a Square Fort with its own moat.
 */
export function moatOffer(world: World, cityId: number): { cost: Cost; problem: string | null } | null {
  const city = world.getCity(cityId);
  if (city === undefined || world.playerStates[city.owner] === undefined || city.ruined) return null;
  if (city.fortLayout === 'squareFort' && moatLevel(world, city.id) === 1) return null;
  if (!hasDitch(world, city.id) || !ditchNearWater(world, city.id, false)) return null;
  return { cost: DITCH.floodCost, problem: moatProblem(world, city) };
}

/** Why a city's ditch cannot be flooded now, or null. */
function moatProblem(world: World, city: City): string | null {
  const f = floodOf(stateOf(world), city.id);
  if (f !== null) return f.done ? 'The ditch is a moat' : 'The moat is filling';
  if (world.player(city.owner).age < DITCH.moatAge) return `Needs the ${MOAT_AGE}`;
  for (const b of world.buildings) {
    if (b.type === 'ditch' && b.city === city.id && b.state === 'site') return 'Finish digging the ditch first';
  }
  if (!ditchNearWater(world, city.id, true)) return 'No water near the ditch';
  const r = missing(world.player(city.owner), DITCH.floodCost);
  return r === null ? null : notEnough(r);
}

/** The floodMoat command: pay, and the water comes in over DITCH.floodTime. */
export function floodMoat(world: World, cmd: Extract<Command, { kind: 'floodMoat' }>): void {
  const p = cmd.player;
  const city = world.getCity(cmd.city);
  if (city === undefined || city.owner !== p) {
    refuse(world, p, 'Not your city');
    return;
  }
  if (!hasDitch(world, city.id)) {
    refuse(world, p, 'Needs a ditch first');
    return;
  }
  const problem = moatProblem(world, city);
  if (problem !== null) {
    refuse(world, p, problem);
    return;
  }
  pay(world.player(p), DITCH.floodCost);
  stateOf(world).floods.push({ city: city.id, start: world.time, done: false });
  world.events.push({ kind: 'moatFlooded', city: city.id, owner: p, done: false, x: city.x, z: city.z }, world.tick);
}

// ---- The pieces on the nav grid ----

/** Start watching a ditch piece with its cells (placed now, or adopted from the world with its rect's cells). */
function track(world: World, b: Building, cells: Int32Array | null): void {
  const s = stateOf(world);
  if (s.byId.has(b.id)) return;
  let own = cells;
  if (own === null) {
    const m = footMask(world.map.nav, b.x, b.z, b.w * 0.5, b.d * 0.5, b.rot);
    own = m.foot.slice(0, m.footCount);
  }
  const rec: DitchRec = { id: b.id, b, cells: own, dug: false, wet: false, state: b.state };
  s.byId.set(b.id, rec);
  s.recs.push(rec);
  apply(world, s, rec, b);
}

/** True when the city's flood is done. */
function flooded(s: DitchState, cityId: number): boolean {
  const f = floodOf(s, cityId);
  return f !== null && f.done;
}

/** Bring the nav grid and the piece's fill points in line with its state and its city's flood. */
function apply(world: World, s: DitchState, rec: DitchRec, b: Building): void {
  const nav = world.map.nav;
  const dug = b.state === 'done';
  const wet = dug && flooded(s, b.city);
  rec.state = b.state;
  if (dug === rec.dug && wet === rec.wet) return;
  if (rec.wet && !wet) {
    nav.removeObstacle(rec.cells);
    rec.wet = false;
  }
  if (dug !== rec.dug) {
    nav.ditchCost = DITCH.navPenalty;
    nav.setDitch(rec.cells, dug, DITCH.footSpeed);
    rec.dug = dug;
  }
  if (wet && !rec.wet) {
    blockCells(world, rec.cells);
    rec.wet = true;
  }
  // A moat takes DITCH.moatMult times the filling; the share filled so far carries over.
  const max = integrityOf(b.w, wet);
  if (b.maxIntegrity !== max) {
    const share = b.maxIntegrity > 0 ? b.integrity / b.maxIntegrity : 1;
    b.maxIntegrity = max;
    if (b.state !== 'razed') b.integrity = share * max;
  }
}

/** Take a removed piece off the nav grid. */
function release(world: World, rec: DitchRec): void {
  const nav = world.map.nav;
  if (rec.wet) nav.removeObstacle(rec.cells);
  if (rec.dug) nav.setDitch(rec.cells, false, DITCH.footSpeed);
  rec.wet = false;
  rec.dug = false;
}

/**
 * One sim tick of ditches (in the forts tick): adopt pieces nobody tracks, finish floods, and follow each
 * piece's state (finished: dug; filled: open; removed: gone). Allocates nothing in a steady world.
 */
export function stepDitches(world: World): void {
  const st = stateOf(world);
  if (st.squareTowers.size) stepSquareMoats(world, st);
  const list = world.buildings;
  if (st.scanned !== list.length) {
    st.scanned = list.length;
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      if (b.type === 'ditch' && !st.byId.has(b.id)) track(world, b, null);
    }
  }
  const floods = st.floods;
  let changed = false;
  for (let i = 0; i < floods.length; i++) {
    const f = floods[i]!;
    if (f.done || world.time + 1e-9 < f.start + DITCH.floodTime) continue;
    f.done = true;
    changed = true;
    const c = world.getCity(f.city);
    world.events.push({ kind: 'moatFlooded', city: f.city, owner: c?.owner ?? -1, done: true, x: c?.x ?? 0, z: c?.z ?? 0 }, world.tick);
  }
  const recs = st.recs;
  let n = 0;
  for (let i = 0; i < recs.length; i++) {
    const rec = recs[i]!;
    const b = world.getBuilding(rec.id);
    if (b === undefined || b !== rec.b) {
      release(world, rec);
      st.byId.delete(rec.id);
      continue;
    }
    recs[n++] = rec;
    if (!changed && b.state === rec.state) continue;
    apply(world, st, rec, b);
  }
  recs.length = n;
}
