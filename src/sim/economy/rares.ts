// Rare resources (docs/TECH.md section 31, GDD 6.3): as in Rise of Nations, a merchant is placed on a
// rare resource. It walks to the site's edge (RARE_RADIUS), stands facing the site and earns wealth
// through the wealth cap, like gathering. A site holds MERCHANTS_PER_RARE merchants of any players
// (friends and foes share it; foes may fight there as anywhere). The site's output grows a little with
// each merchant at work and is split evenly among them (data/rares.ts rareMerchantWealth); a merchant
// on enemy land (or the neutral side's) earns RARE_ENEMY_LAND_SHARE of its split and keeps working
// when the ground turns enemy. The Economy Governor never moves merchants, but an idle merchant standing
// by a site with room takes it. Each kind worked gives its owner its bonus once (data/rares.ts), worked
// out once a second.

import { MERCHANTS_PER_RARE, RARE_KINDS, RARE_RADIUS, RARES, rareMerchantWealth, type RareKind } from '../../data/rares';
import type { UnitTypeDef } from '../../data/units';
import { hostile } from '../cities/sides';
import { orderStop } from '../units/orders';
import type { Squad } from '../types';
import type { World } from '../World';
import { boostAll, refreshCaps } from './players';
import {
  civOf,
  econOf,
  freshRareBonus,
  PHASE_WALK,
  PHASE_WORK,
  RES_INDEX,
  type CivState,
  type EconState,
  type RareBonus,
} from './state';
import { AVOID_TIME, BONUS_PHASE, BONUS_TICKS, PATH_RETRY, PATH_TRIES, RARE_TAKE_MARGIN, RARE_TAKE_TICKS, WORK_R } from './tuning';
import { clearWork, endJob, leadOf, nearestFor, walkTo } from './work';

const WEALTH = RES_INDEX.wealth;
/** RareBonus.mask bit of each kind. */
const BIT = Object.fromEntries(RARE_KINDS.map((k, i) => [k, 1 << i])) as Record<RareKind, number>;
const NONE: Readonly<RareBonus> = freshRareBonus();
const spot = { x: 0, z: 0 };
/** Two merchants' spots on one site's edge keep this far apart (m); a spot is tried in this many directions. */
const SPOT_GAP = 3;
const SPOT_TURNS = 8;
/** The refusal when a site has no room left. */
export const SITE_FULL = `Site full (${MERCHANTS_PER_RARE} merchants)`;

/** A rare site as the UI and the AI see it (rareSitesOf, rareSiteInfo). Valid until the next economy tick. */
export interface RareSiteInfo {
  /** Index in map.rares. */
  site: number;
  kind: RareKind;
  x: number;
  z: number;
  /** Who owns the ground at the site (territory), or -1. */
  land: number;
  /** A merchant squad holding it (walking there or working; one at work first), or -1. */
  merchant: number;
  /** Owner of that merchant, or -1. */
  holder: number;
  /** That merchant stands at the site and earns (its kind's bonus counts). */
  worked: boolean;
  /** Merchants of every player holding it (walking there or working), at most MERCHANTS_PER_RARE. */
  merchants: number;
  /** Of them, those standing at work (the site's output is split among these). */
  working: number;
}

/** True for cavalry lines (Wild Horses train them faster). */
export const isCavalry = (type: UnitTypeDef): boolean => type.role === 'military' && (type.line === 'lightCav' || type.line === 'heavyCav');

/** A player's rare bonuses now (read-only; neutral values when none). */
export function rareBonusOf(world: World, player: number): Readonly<RareBonus> {
  return econOf(world).players[player]?.rare ?? NONE;
}

/**
 * True when the rare site `s` lies on land enemy to `player` (an enemy's or the neutral side's): its
 * merchants earn RARE_ENEMY_LAND_SHARE of their split there. Own, an ally's or no one's land is not.
 */
export function rareEnemyLand(world: World, player: number, s: { x: number; z: number }): boolean {
  return hostile(world, player, world.territory.ownerAt(s.x, s.z));
}

/** The squad avoid marker of a rare site (CivState.avoid; building ids are never negative). */
const avoidMark = (site: number): number => -2 - site;

// ---- Holders ----

/**
 * The holder table (merchant id per site slot, MERCHANTS_PER_RARE slots a site). One of another size
 * (made for another slot count or site count) is built again from the merchants' jobs, so no slot is
 * ever read with the wrong stride.
 */
function holders(world: World, st: EconState): Int32Array {
  const need = world.map.rares.length * MERCHANTS_PER_RARE;
  if (st.rareHolder.length !== need) {
    const h = new Int32Array(need).fill(-1);
    const squads = world.squads;
    for (let i = 0; i < squads.length; i++) {
      const sq = squads[i]!;
      const c = st.civ.get(sq);
      if (c === undefined || c.rare < 0 || !holds(world, sq.id, c.rare)) continue;
      const base = c.rare * MERCHANTS_PER_RARE;
      for (let k = 0; k < MERCHANTS_PER_RARE; k++) {
        if (h[base + k] !== -1) continue;
        h[base + k] = sq.id;
        break;
      }
    }
    st.rareHolder = h;
    st.rareVersion++;
  }
  return st.rareHolder;
}

/** True when squad `id` holds `site` now: alive, and its job names the site. */
function holds(world: World, id: number, site: number): boolean {
  if (id < 0) return false;
  const sq = world.getSquad(id);
  return sq !== undefined && !sq.destroyed && sq.job !== null && sq.job.kind === 'rare' && sq.job.site === site;
}

/** True when holder `id` of `site` stands at work there (its civil state is in the site's work phase). */
function atWork(world: World, st: EconState, id: number, site: number): boolean {
  const sq = world.getSquad(id);
  const c = sq !== undefined ? st.civ.get(sq) : undefined;
  return c !== undefined && c.rare === site && c.phase === PHASE_WORK;
}

/** Merchants standing at work on `site` now (no side effects). */
function workingAt(world: World, st: EconState, site: number): number {
  const h = st.rareHolder;
  const base = site * MERCHANTS_PER_RARE;
  let n = 0;
  for (let k = 0; k < MERCHANTS_PER_RARE; k++) {
    const id = h[base + k] ?? -1;
    if (holds(world, id, site) && atWork(world, st, id, site)) n++;
  }
  return n;
}

/**
 * The holder slot of `site` for squad `id`: the one it holds, else a free one, else -1 (taken).
 * Slots of merchants that left are freed on the way.
 */
function slotFor(world: World, st: EconState, site: number, id: number): number {
  const h = holders(world, st);
  const base = site * MERCHANTS_PER_RARE;
  let free = -1;
  for (let k = 0; k < MERCHANTS_PER_RARE; k++) {
    const cur = h[base + k]!;
    if (cur === id) return k;
    if (cur !== -1 && !holds(world, cur, site)) {
      h[base + k] = -1;
      st.rareVersion++;
    }
    if (h[base + k] === -1 && free < 0) free = k;
  }
  return free;
}

/** Let go of the rare site a merchant holds (clearWork calls it). */
export function releaseRare(st: EconState, sq: Squad, c: CivState): void {
  if (c.rare < 0) return;
  const h = st.rareHolder;
  const base = c.rare * MERCHANTS_PER_RARE;
  for (let k = 0; k < MERCHANTS_PER_RARE; k++) if (h[base + k] === sq.id) h[base + k] = -1;
  c.rare = -1;
  st.rareVersion++;
}

/** True when (x, z) keeps SPOT_GAP from the spots of the other merchants holding `site`. */
function clearOfMates(world: World, st: EconState, id: number, site: number, x: number, z: number): boolean {
  const h = st.rareHolder;
  const base = site * MERCHANTS_PER_RARE;
  for (let k = 0; k < MERCHANTS_PER_RARE; k++) {
    const other = h[base + k] ?? -1;
    if (other === id || !holds(world, other, site)) continue;
    const c = st.civ.get(world.getSquad(other)!);
    if (c === undefined || c.rare !== site) continue;
    if ((c.sx - x) ** 2 + (c.sz - z) ** 2 < SPOT_GAP * SPOT_GAP) return false;
  }
  return true;
}

/**
 * Where merchant `sq` works `site`: on its edge, on the side facing the merchant, turned round the edge
 * (45 degrees at a time, one way then the other) until it keeps SPOT_GAP from the other merchants
 * there, then moved onto ground walkable for its owner.
 */
function edgeSpot(world: World, st: EconState, sq: Squad, site: number, out: { x: number; z: number }): void {
  const s = world.map.rares[site]!;
  const lead = leadOf(sq);
  let dx = lead !== undefined ? lead.pos.x - s.x : 0;
  let dz = lead !== undefined ? lead.pos.z - s.z : 1;
  const len = Math.sqrt(dx * dx + dz * dz);
  if (len < 1e-3) {
    dx = 0;
    dz = 1;
  } else {
    dx /= len;
    dz /= len;
  }
  let x = s.x + dx * RARE_RADIUS;
  let z = s.z + dz * RARE_RADIUS;
  for (let t = 1; t < SPOT_TURNS && !clearOfMates(world, st, sq.id, site, x, z); t++) {
    const a = (t % 2 === 1 ? 1 : -1) * ((t + 1) >> 1) * ((Math.PI * 2) / SPOT_TURNS);
    const c = Math.cos(a);
    const sn = Math.sin(a);
    x = s.x + (dx * c + dz * sn) * RARE_RADIUS;
    z = s.z + (dz * c - dx * sn) * RARE_RADIUS;
  }
  if (nearestFor(world, sq.owner, x, z, 8, out)) return;
  out.x = x;
  out.z = z;
}

/** Give `sq` the job at `site` in holder slot `k` (its old work is already cleared). */
function takeSite(world: World, st: EconState, sq: Squad, c: CivState, site: number, k: number): void {
  holders(world, st)[site * MERCHANTS_PER_RARE + k] = sq.id;
  c.rare = site;
  if (sq.job === null || sq.job.kind !== 'rare' || sq.job.site !== site) sq.job = { kind: 'rare', site };
  edgeSpot(world, st, sq, site, spot);
  c.sx = spot.x;
  c.sz = spot.z;
  c.phase = PHASE_WALK;
  c.tries = 0;
  c.repathT = 0;
  c.fresh = true;
  st.rareVersion++;
}

// ---- The command ----

const refuse = (world: World, owner: number, reason: string): void => {
  world.events.push({ kind: 'refused', owner, reason }, world.tick);
};

/**
 * The workRare command (TECH 31): the player's merchants among `squads` (already own and alive)
 * work `site`, nearest first while it has room, on any land (enemy land pays less). Refused when
 * none is a merchant, or when the site had no room for some of them (SITE_FULL).
 */
export function orderRare(world: World, st: EconState, player: number, squads: readonly Squad[], site: number): void {
  const rares = world.map.rares;
  if (!Number.isInteger(site) || site < 0 || site >= rares.length || squads.length === 0) return;
  const s = rares[site]!;
  const cands: Squad[] = [];
  let merchants = 0;
  for (const sq of squads) {
    if (sq.type.role !== 'merchant') continue;
    merchants++;
    // One already working it keeps its place.
    if (sq.job !== null && sq.job.kind === 'rare' && sq.job.site === site) continue;
    if (!sq.retreating && leadOf(sq) !== undefined) cands.push(sq);
  }
  if (merchants === 0) {
    refuse(world, player, 'Only merchants trade rare goods');
    return;
  }
  const dist = (sq: Squad): number => {
    const p = leadOf(sq)!.pos;
    return (p.x - s.x) ** 2 + (p.z - s.z) ** 2;
  };
  cands.sort((a, b) => dist(a) - dist(b) || a.id - b.id);
  let placed = 0;
  for (const sq of cands) {
    const k = slotFor(world, st, site, sq.id);
    if (k < 0) break;
    const c = civOf(st, sq);
    clearWork(world, st, sq, c);
    takeSite(world, st, sq, c, site, k);
    placed++;
  }
  // Some had no room (merchants already there keep their places).
  if (placed < cands.length) refuse(world, player, SITE_FULL);
}

// ---- Merchants at work ----

/**
 * One tick of a merchant's rare job: hold the site (leave idle when it is full), walk to the edge,
 * then stand facing the site and earn its share (less on enemy land; the job stays when the ground
 * turns enemy).
 */
export function stepMerchant(world: World, st: EconState, sq: Squad, c: CivState, site: number, dt: number): void {
  const s = world.map.rares[site];
  if (s === undefined) {
    endJob(world, st, sq, false);
    return;
  }
  if (c.rare !== site) {
    // The job was set elsewhere (or moved): hold the site, or leave when it is full.
    clearWork(world, st, sq, c);
    const k = slotFor(world, st, site, sq.id);
    if (k < 0) {
      endJob(world, st, sq, false);
      return;
    }
    takeSite(world, st, sq, c, site, k);
  }
  const lead = leadOf(sq);
  if (lead === undefined) return;
  // Retreating and fighting merchants belong to combat for now.
  if (sq.retreating || sq.engaged) {
    c.phase = PHASE_WALK;
    return;
  }
  const dx = lead.pos.x - c.sx;
  const dz = lead.pos.z - c.sz;
  const near = dx * dx + dz * dz <= WORK_R * WORK_R;
  const facing = Math.atan2(s.x - c.sx, s.z - c.sz);
  if (c.fresh) {
    if (near) {
      c.fresh = false;
      if (sq.path.length > 0 || sq.order.kind === 'move') orderStop(sq);
    } else {
      if (st.pathBudget <= 0) return;
      st.pathBudget--;
      c.fresh = false;
      c.tries = 1;
      c.repathT = PATH_RETRY;
      walkTo(world, sq, c.sx, c.sz, facing);
      return;
    }
  }
  const travelling = sq.path.length > 0 || sq.order.kind === 'move';
  if (!travelling && near) {
    if (c.phase !== PHASE_WORK) {
      // At the stall: face the site and stand still; render reads squad.job and civilPhase.
      c.phase = PHASE_WORK;
      c.tries = 0;
      sq.facing = facing;
      if (lead.action !== 'knockdown' && lead.action !== 'hit') {
        lead.action = 'none';
        lead.actionDur = 0;
      }
    }
    // An even split among the merchants at work there now (this one counted), less on enemy land.
    const pe = st.players[sq.owner]!;
    const perMinute = rareMerchantWealth(workingAt(world, st, site), rareEnemyLand(world, sq.owner, s));
    pe.pending[WEALTH] += (perMinute / 60) * dt;
    pe.rareHeld |= BIT[s.kind];
    return;
  }
  c.phase = PHASE_WALK;
  if (travelling || sq.moving) return;
  c.repathT -= dt;
  if (c.repathT > 0 || st.pathBudget <= 0) return;
  if (c.tries >= PATH_TRIES) {
    // Cannot reach the edge: leave the site, and do not take it again on its own for a while.
    c.avoid = avoidMark(site);
    c.avoidUntil = world.time + AVOID_TIME;
    endJob(world, st, sq, false);
    return;
  }
  st.pathBudget--;
  c.tries++;
  c.repathT = PATH_RETRY;
  edgeSpot(world, st, sq, site, spot);
  c.sx = spot.x;
  c.sz = spot.z;
  walkTo(world, sq, c.sx, c.sz, Math.atan2(s.x - c.sx, s.z - c.sz));
}

/**
 * An idle merchant (no job) standing within RARE_RADIUS + RARE_TAKE_MARGIN of a site with room (on
 * any land, shared or not) takes the nearest one on its own (looked at once a second per merchant).
 */
export function idleMerchant(world: World, st: EconState, sq: Squad): void {
  const rares = world.map.rares;
  if (rares.length === 0 || (sq.id + world.tick) % RARE_TAKE_TICKS !== 0) return;
  if (sq.retreating || sq.engaged || sq.garrison >= 0) return;
  if (sq.moving || sq.path.length > 0 || sq.order.kind === 'move') return;
  const lead = leadOf(sq);
  if (lead === undefined) return;
  const c = st.civ.get(sq);
  const avoid = c !== undefined && world.time < c.avoidUntil ? c.avoid : -1;
  const reach = RARE_RADIUS + RARE_TAKE_MARGIN;
  let best = -1;
  let bestK = -1;
  let bestD = reach * reach;
  for (let i = 0; i < rares.length; i++) {
    const s = rares[i]!;
    const dx = s.x - lead.pos.x;
    const dz = s.z - lead.pos.z;
    const d = dx * dx + dz * dz;
    if (d > bestD || avoidMark(i) === avoid) continue;
    const k = slotFor(world, st, i, sq.id);
    if (k < 0) continue;
    best = i;
    bestK = k;
    bestD = d;
  }
  if (best < 0) return;
  const civ = civOf(st, sq);
  clearWork(world, st, sq, civ);
  takeSite(world, st, sq, civ, best, bestK);
}

// ---- Bonuses ----

/** Set `r` to what the kinds in `mask` give (each kind once). */
function fillBonus(r: RareBonus, mask: number): void {
  r.mask = mask;
  r.kinds.length = 0;
  r.cavalryTrain = 1;
  r.foodGather = 1;
  r.tradeIncome = 1;
  r.wealthCap = 1;
  r.skill = 0;
  r.allCaps = 1;
  for (let i = 0; i < RARE_KINDS.length; i++) {
    if ((mask & (1 << i)) === 0) continue;
    const kind = RARE_KINDS[i]!;
    const def = RARES[kind];
    r.kinds.push(kind);
    switch (def.bonus) {
      case 'cavalryTrain':
        r.cavalryTrain = 1 - def.value;
        break;
      case 'foodGather':
        r.foodGather = 1 + def.value;
        break;
      case 'tradeIncome':
        r.tradeIncome = 1 + def.value;
        break;
      case 'wealthCap':
        r.wealthCap = 1 + def.value;
        break;
      case 'skill':
        r.skill = def.value;
        break;
      case 'allCaps':
        r.allCaps = 1 + def.value;
        break;
    }
  }
}

/** Work out a player's rare bonuses from the kinds held this tick; caps and skill follow at once. */
export function refreshRareBonus(world: World, st: EconState, player: number): void {
  const pe = st.players[player];
  if (pe === undefined) return;
  const r = pe.rare;
  const mask = pe.rareHeld;
  if (mask === r.mask) return;
  const skill = r.skill;
  const allCaps = r.allCaps;
  const wealthCap = r.wealthCap;
  fillBonus(r, mask);
  if (r.allCaps !== allCaps || r.wealthCap !== wealthCap) refreshCaps(world, player);
  if (r.skill !== skill) {
    // Boosted unit types carry the skill: build them again and give every squad its type now.
    pe.types.clear();
    boostAll(world, player);
  }
}

/** Once a second (on BONUS_PHASE, after the merchants' tick): every player's rare bonuses. */
export function stepRares(world: World, st: EconState): void {
  if (world.tick % BONUS_TICKS !== BONUS_PHASE) return;
  for (let p = 0; p < st.players.length; p++) refreshRareBonus(world, st, p);
}

// ---- Views for UI, render and the AI ----

interface SiteCache {
  /** EconState.steps it was built at. */
  step: number;
  version: number;
  land: number;
  infos: RareSiteInfo[];
  /** Sites in each player's land, by player id. */
  byPlayer: RareSiteInfo[][];
}

const caches = new WeakMap<World, SiteCache>();
const EMPTY: readonly RareSiteInfo[] = [];

/**
 * The views, built at most once per economy tick (and again when a holder or the territory changed).
 * Keyed by EconState.steps, not World.tick: a UI read between two ticks must not hand stale data to
 * the AI later in the next tick (that would make the AI's choices depend on the UI). Read-only.
 */
function siteCache(world: World): SiteCache {
  const st = econOf(world);
  let cache = caches.get(world);
  if (cache === undefined) {
    cache = { step: -1, version: -1, land: -1, infos: [], byPlayer: [] };
    caches.set(world, cache);
  }
  const rares = world.map.rares;
  const t = world.territory;
  // The holder table at its size first (it may be built again, which bumps the version).
  holders(world, st);
  if (cache.step === st.steps && cache.version === st.rareVersion && cache.land === t.version && cache.infos.length === rares.length) {
    return cache;
  }
  cache.step = st.steps;
  cache.version = st.rareVersion;
  cache.land = t.version;
  const infos = cache.infos;
  infos.length = Math.min(infos.length, rares.length);
  const n = world.playerStates.length;
  while (cache.byPlayer.length < n) cache.byPlayer.push([]);
  for (let p = 0; p < cache.byPlayer.length; p++) cache.byPlayer[p]!.length = 0;
  for (let i = 0; i < rares.length; i++) {
    const s = rares[i]!;
    let info = infos[i];
    if (info === undefined) {
      info = { site: i, kind: s.kind, x: s.x, z: s.z, land: -1, merchant: -1, holder: -1, worked: false, merchants: 0, working: 0 };
      infos.push(info);
    }
    info.kind = s.kind;
    info.x = s.x;
    info.z = s.z;
    info.land = t.ownerAt(s.x, s.z);
    // Every holder; the one shown is the first at work, else the first walking there.
    let id = -1;
    let worked = false;
    let merchants = 0;
    let working = 0;
    const h = st.rareHolder;
    const base = i * MERCHANTS_PER_RARE;
    for (let k = 0; k < MERCHANTS_PER_RARE; k++) {
      const cur = h[base + k] ?? -1;
      if (!holds(world, cur, i)) continue;
      merchants++;
      const busy = atWork(world, st, cur, i);
      if (busy) working++;
      if (id < 0 || (busy && !worked)) {
        id = cur;
        worked = busy;
      }
    }
    info.merchant = id;
    info.holder = id >= 0 ? world.getSquad(id)!.owner : -1;
    info.worked = worked;
    info.merchants = merchants;
    info.working = working;
    if (info.land >= 0) cache.byPlayer[info.land]?.push(info);
  }
  return cache;
}

/**
 * The rare sites in `player`'s land with who holds them (UI cards and notices, the AI's free
 * sites). The list and its entries are reused: valid until the next economy tick.
 */
export function rareSitesOf(world: World, player: number): readonly RareSiteInfo[] {
  return siteCache(world).byPlayer[player] ?? EMPTY;
}

/**
 * One rare site (map.rares index) with its land and holder, or null for an unknown index. It tells
 * the truth about every site: the AI checks world.vision before acting on one it has not seen.
 */
export function rareSiteInfo(world: World, site: number): Readonly<RareSiteInfo> | null {
  return siteCache(world).infos[site] ?? null;
}
