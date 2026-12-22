// The AI's General (docs/TECH.md sections 25.1 and 25.5): it makes armies from its military squads
// (createArmy, armyAdd) and gives each a job through army orders, like the player's army bar. A home
// army holds a rally point by the capital and takes every new squad (reinforce on); waves, raids, an
// Auto Scout army and objective parties are split off it and come back to it. Defence lives in
// defence.ts, waves in waves.ts, raids, scouts and objectives in detachments.ts.

import { DOCTRINES, type Doctrine } from '../../../data/armies';
import { leadsArmies } from '../../../data/units';
import { soldiersOf, squadStrength } from '../../armies';
import { armyGaveUp } from '../../armies/caution';
import { regionAt } from '../../cities';
import { hostile } from '../../cities/sides';
import { aliveMen } from '../../combat/health';
import { atPeace } from '../../peace';
import type { Army, ArmyOrder, Squad } from '../../types';
import { dist, type Mil } from './ctx';
import { stepDefence } from './defence';
import { stepDetachments } from './detachments';
import type { Messenger } from './messages';
import type { ArmyView, Strategist } from './strategist';
import { HOME_R, RALLY_MOVE, RALLY_OUT, REGROUP_MIN, TOWER_WORTH } from './tuning';
import { resetProgress, stepWave, waveSize } from './waves';

export type ArmyRole = 'home' | 'wave' | 'raid' | 'scout' | 'objective';

/** One army the AI runs for a job. */
export interface Slot {
  readonly role: ArmyRole;
  /** Army id, or -1. */
  id: number;
  /** A createArmy is on its way: one of its squads (the new army is found by it) and when; -1 when none. */
  pendingSquad: number;
  pendingAt: number;
  /** 2: settings and the first order still to give; 1: the order; 0: set up. */
  setup: number;
  /** The order it was given (or will get once set up). */
  order: ArmyOrder | null;
  /** Sim time it got its current job. */
  since: number;
  /** On its way home to join the home army. */
  returning: boolean;
  returnAt: number;
}

/** A createArmy that has not shown up within this long was refused. */
const PENDING_MAX = 5;
/** The home army's hold order is given again at most this often (s). */
const HOME_REORDER = 8;
/** An army breaks off once it lost its doctrine's share and is worth under PRESS_ODDS x the enemy seen near it... */
const PRESS_ODDS = 0.8;
/** ...or once it lost ROUT_LOST and is worth under ROUT_ODDS x that enemy, or lost REMNANT whatever is near. */
const ROUT_LOST = 0.25;
const ROUT_ODDS = 0.4;
const REMNANT = 0.85;
/** It stays while the hall of its target is under this share of its strength and the front is this near it (m). */
const HALL_NEAR = 0.5;
const HALL_R = 60;
/** The enemy near it: seen within this far of its front (m), this lately (s). */
const BEATEN_R = 110;
const BEATEN_FRESH = 12;
/** Its own squads farther off (help on the road) count this much. */
const ON_THE_WAY = 0.5;
/** Towers of a city that shoot at one front at a time: the ones on its far side do not count. */
const TOWERS_MET = 4;

const newSlot = (role: ArmyRole): Slot => ({ role, id: -1, pendingSquad: -1, pendingAt: 0, setup: 0, order: null, since: 0, returning: false, returnAt: 0 });

export class ArmyManager implements ArmyView {
  readonly home = newSlot('home');
  readonly wave = newSlot('wave');
  readonly raid = newSlot('raid');
  readonly scout = newSlot('scout');
  readonly objective = newSlot('objective');
  readonly slots: readonly Slot[] = [this.home, this.wave, this.raid, this.scout, this.objective];

  // ---- Stats (tests, debug) ----
  /** Waves sent and raids sent; armies sent at an enemy in all. */
  waves = 0;
  raids = 0;
  attacks = 0;
  /** Defence orders given, and the sim time of the latest. */
  defendOrders = 0;
  lastDefendAt = -Infinity;

  // ---- Wave state ----
  waveTarget = -1;
  waveStart = 0;
  /** Progress marks of the wave: when it last made progress, its nearest distance, the target's hall and walls. */
  progressAt = 0;
  progressDist = Infinity;
  progressHall = Infinity;
  progressWall = Infinity;
  waveSoldiers0 = 0;
  /** Sim time the wave's target was first seen taken (its garrison and healing are left to finish), NaN while not. */
  doneAt = Number.NaN;
  /** Sim time the wave's order was last chosen again (refused, or a siege that turns into a storm). */
  reorderAt = -Infinity;
  /** Sim time the besieged target's water was cut, NaN while it is not. */
  cutSince = Number.NaN;
  lastWaveEnd = -Infinity;
  /** Places the wave has burnt on a sack. */
  sacked = 0;
  /** The wave was called home to defend, and how often. */
  recalled = false;
  recalls = 0;
  /** Sim time the home army first had a wave's worth, NaN when it has not. */
  readySince = Number.NaN;
  /** Sim time surplus home squads were last sent after the wave. */
  reinforceAt = -Infinity;

  // ---- Detachments ----
  lastRaidEnd = -Infinity;
  lastScoutEnd = -Infinity;
  nextObjectiveAt = 0;
  /** Objective the party goes for, and when each objective was last tried. */
  objectiveTarget = -1;
  readonly objectiveTried = new Map<number, number>();

  // ---- Home ----
  homeSoldiers = 0;
  homeStrength = 0;
  homeGeneral = false;
  rallyX = Number.NaN;
  rallyZ = Number.NaN;
  /** Sim time the home army's hold order was last given (-Infinity: give it again now). */
  homeOrderAt = -Infinity;

  // ---- Defence ----
  /** Answering an incident: the key of what it defends (city id, or region + 1e6, or -2, or -3 for a road). */
  defendKey = Number.NaN;

  // Scratch lists (a caller's list is done with before the next call that fills it).
  readonly list: Squad[] = [];
  readonly list2: Squad[] = [];

  constructor(
    readonly m: Mil,
    readonly strat: Strategist,
    readonly messages: Messenger,
  ) {}

  get waveActive(): boolean {
    return (this.wave.id >= 0 || this.wave.pendingSquad >= 0) && !this.wave.returning;
  }

  waveSize(): number {
    return waveSize(this);
  }

  /** One think of the General. */
  update(): void {
    this.sync();
    this.measureHome();
    this.placeRally();
    this.setUp();
    // Continue training, assembling and rallying the home army during the treaty.
    const peace = atPeace(this.m.world);
    if (!peace) {
      stepDefence(this);
      stepWave(this);
    }
    this.gatherFree();
    this.homeOrder();
    if (!peace) stepDetachments(this);
  }

  // ---- Armies and slots ----

  /** The live army of a slot, or undefined. */
  armyOf(slot: Slot): Army | undefined {
    if (slot.id < 0) return undefined;
    const a = this.m.world.getArmy(slot.id);
    return a !== undefined && a.owner === this.m.me ? a : undefined;
  }

  /** True when the slot has an army or one on its way. */
  busy(slot: Slot): boolean {
    return slot.id >= 0 || slot.pendingSquad >= 0;
  }

  /** Living squads of a slot's army (into `out`). */
  squadsOf(slot: Slot, out: Squad[]): Squad[] {
    const a = this.armyOf(slot);
    if (a === undefined) {
      out.length = 0;
      return out;
    }
    return this.m.forces.squadsOf(a, out);
  }

  /** Centre of the slot's squads into `out` ({x: NaN} when it has none). */
  centreOf(slot: Slot, out: { x: number; z: number }): void {
    const list = this.squadsOf(slot, this.list2);
    let x = 0;
    let z = 0;
    for (let i = 0; i < list.length; i++) {
      x += list[i]!.anchor.x;
      z += list[i]!.anchor.z;
    }
    out.x = list.length > 0 ? x / list.length : Number.NaN;
    out.z = list.length > 0 ? z / list.length : Number.NaN;
  }

  /** Make a new army for `slot` from `squads`; it is set up and given `order` once it exists. */
  create(slot: Slot, squads: readonly Squad[], order: ArmyOrder | null, reserve = 0): boolean {
    if (squads.length === 0 || this.busy(slot)) return false;
    const ids: number[] = [];
    for (let i = 0; i < squads.length; i++) ids.push(squads[i]!.id);
    if (!this.m.issue({ kind: 'createArmy', player: this.m.me, squadIds: ids }, reserve)) return false;
    slot.pendingSquad = ids[0]!;
    slot.pendingAt = this.m.world.time;
    slot.order = order;
    slot.setup = 2;
    slot.returning = false;
    slot.since = this.m.world.time;
    return true;
  }

  /** Give a slot's army an order now. */
  order(slot: Slot, order: ArmyOrder, reserve = 0): boolean {
    if (slot.id < 0 || slot.setup === 2) {
      slot.order = order;
      return false;
    }
    if (!this.m.issue({ kind: 'armyOrder', player: this.m.me, army: slot.id, order }, reserve)) return false;
    slot.order = order;
    slot.setup = 0;
    slot.since = this.m.world.time;
    return true;
  }

  /** Squads into the home army (one command). */
  addHome(squads: readonly Squad[], reserve = 0): boolean {
    if (squads.length === 0 || this.home.id < 0) return false;
    const ids: number[] = [];
    for (let i = 0; i < squads.length; i++) ids.push(squads[i]!.id);
    return this.m.issue({ kind: 'armyAdd', player: this.m.me, army: this.home.id, squadIds: ids }, reserve);
  }

  /**
   * A detachment (wave, raid, scout, party) joins the home army: its squads move into it (the emptied
   * army is disbanded), or, without a home army, it becomes the home army.
   */
  merge(slot: Slot): boolean {
    if (slot.id < 0) return false;
    if (this.home.id < 0 && !this.busy(this.home)) {
      this.home.id = slot.id;
      this.home.setup = 2;
      this.home.order = null;
      this.home.since = this.m.world.time;
      this.home.returning = false;
      clear(slot);
      return true;
    }
    if (!this.addHome(this.squadsOf(slot, this.list))) return false;
    clear(slot);
    return true;
  }

  /** Find armies made by createArmy, drop gone ones, and adopt armies of the AI it does not run. */
  private sync(): void {
    const world = this.m.world;
    const time = world.time;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]!;
      if (s.id >= 0 && this.armyOf(s) === undefined) this.gone(s);
      if (s.pendingSquad < 0) continue;
      const sq = world.getSquad(s.pendingSquad);
      if (sq !== undefined && !sq.destroyed && sq.army >= 0 && !this.runs(sq.army)) {
        s.id = sq.army;
        s.pendingSquad = -1;
      } else if (time - s.pendingAt > PENDING_MAX) {
        s.pendingSquad = -1;
        this.gone(s);
      }
    }
    // Armies of the AI no slot runs (after a load, or a createArmy that was taken for refused): an army
    // on a job a free slot runs keeps it (a wave out on a conquest goes on after a load), the first
    // other one becomes the home army, and the rest join it.
    const armies = world.armies;
    for (let i = 0; i < armies.length; i++) {
      const a = armies[i]!;
      if (a.owner !== this.m.me || this.runs(a.id) || this.pendingFor(a)) continue;
      const job = this.jobSlot(a);
      if (job !== null) this.adopt(job, a);
      else if (!this.busy(this.home)) {
        this.home.id = a.id;
        this.home.setup = 2;
        this.home.order = null;
        this.home.since = time;
      } else if (this.home.id >= 0) {
        const list = this.m.forces.squadsOf(a, this.list);
        this.addHome(list, 1);
      }
    }
  }

  /** The free slot whose job an army's order is (a wave, a raid, Auto Scout, an objective), or null. */
  private jobSlot(a: Army): Slot | null {
    let s: Slot;
    switch (a.order.kind) {
      case 'conquer':
      case 'chainConquest':
      case 'siege':
      case 'attackRegion':
      case 'retreat':
        s = this.wave;
        break;
      case 'raid':
        s = this.raid;
        break;
      case 'autoScout':
        s = this.scout;
        break;
      case 'captureObjective':
        s = this.objective;
        break;
      default:
        return null;
    }
    return this.busy(s) ? null : s;
  }

  /** Run an army that is already on its slot's job: its order is kept (not given again). */
  private adopt(s: Slot, a: Army): void {
    const time = this.m.world.time;
    clear(s);
    s.id = a.id;
    s.order = a.order;
    s.since = time;
    if (a.order.kind === 'retreat') {
      s.returning = true;
      s.returnAt = time;
    }
    if (s === this.wave) {
      const o = a.order;
      this.waveTarget = o.kind === 'conquer' || o.kind === 'siege' ? o.city : o.kind === 'chainConquest' ? (o.cities[0] ?? -1) : o.kind === 'attackRegion' ? this.regionCity(regionAt(this.m.world.map, o.x, o.z)) : -1;
      this.waveStart = time;
      resetProgress(this);
      this.waveSoldiers0 = fightingMen(this.m.forces.squadsOf(a, this.list2));
      // Its first attack was made before.
      if (this.waves === 0) this.waves = 1;
    }
  }

  /** An enemy city in a region (a wave pressing it with Attack Area), or -1. */
  private regionCity(region: number): number {
    const world = this.m.world;
    for (let i = 0; i < world.cities.length; i++) {
      const c = world.cities[i]!;
      if (c.region === region && !c.ruined && hostile(world, this.m.me, c.owner)) return c.id;
    }
    return -1;
  }

  /** True when a slot runs army `id`. */
  private runs(id: number): boolean {
    for (let i = 0; i < this.slots.length; i++) if (this.slots[i]!.id === id) return true;
    return false;
  }

  /** True when the army holds a squad a pending createArmy waits for. */
  private pendingFor(a: Army): boolean {
    for (let i = 0; i < this.slots.length; i++) {
      const p = this.slots[i]!.pendingSquad;
      if (p >= 0 && a.squads.includes(p)) return true;
    }
    return false;
  }

  /** A slot's army is gone (all dead, or merged away). */
  private gone(s: Slot): void {
    const time = this.m.world.time;
    if (s === this.wave && s.id >= 0) {
      // Every squad of the wave died: the wave failed.
      if (!s.returning) this.strat.regroupUntil = Math.max(this.strat.regroupUntil, time + regroupTime(this));
      this.lastWaveEnd = time;
      this.waveTarget = -1;
      this.doneAt = Number.NaN;
      this.recalled = false;
    } else if (s === this.raid && s.id >= 0) this.lastRaidEnd = time;
    else if (s === this.scout && s.id >= 0) this.lastScoutEnd = time;
    clear(s);
  }

  /** Doctrine and reinforce, then the first order, for armies that just showed up. */
  private setUp(): void {
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]!;
      if (s.id < 0 || s.setup === 0) continue;
      if (s.setup === 2) {
        const doctrine: Doctrine = s.role === 'raid' ? 'raider' : s.role === 'scout' ? 'raider' : this.m.personality.doctrine;
        const cmd = { kind: 'armySettings', player: this.m.me, army: s.id, doctrine, reinforce: s.role === 'home', autoSkills: null } as const;
        if (!this.m.issue(cmd)) return;
        s.setup = 1;
      }
      const order = s.order ?? (s.role === 'home' ? this.holdOrder() : null);
      if (order === null) {
        s.setup = 0;
        continue;
      }
      if (!this.order(s, order)) return;
      if (s.role === 'home') this.homeOrderAt = this.m.world.time;
    }
  }

  // ---- Home ----

  private measureHome(): void {
    const list = this.squadsOf(this.home, this.list);
    let n = 0;
    let s = 0;
    let general = false;
    for (let i = 0; i < list.length; i++) {
      const sq = list[i]!;
      if (leadsArmies(sq.type)) {
        general = true;
        continue;
      }
      if (sq.type.role !== 'military') continue;
      n += aliveMen(sq);
      s += squadStrength(sq);
    }
    this.homeSoldiers = n;
    this.homeStrength = s;
    this.homeGeneral = general;
  }

  /** The home army's rally: out from the capital's Town Hall toward the target (or the map centre). */
  private placeRally(): void {
    const m = this.m;
    const cap = m.forces.capital;
    if (cap === null) return;
    const hall = m.world.getBuilding(cap.townHall);
    const hx = hall !== undefined ? hall.x : cap.x;
    const hz = hall !== undefined ? hall.z : cap.z;
    const t = this.strat.target;
    const tx = t !== null ? t.x : m.world.map.width / 2;
    const tz = t !== null ? t.z : m.world.map.depth / 2;
    const d = Math.max(1e-6, dist(hx, hz, tx, tz));
    const out = Math.min(RALLY_OUT, d * 0.5);
    let x = hx + ((tx - hx) / d) * out;
    let z = hz + ((tz - hz) / d) * out;
    const nav = m.world.map.nav;
    nav.mover = m.me;
    const spot = rallySpot;
    if (nav.nearestWalkableInto(x, z, 30, spot)) {
      x = spot.x;
      z = spot.z;
    }
    nav.mover = -1;
    if (this.rallyX !== this.rallyX || dist(x, z, this.rallyX, this.rallyZ) > RALLY_MOVE) {
      this.rallyX = x;
      this.rallyZ = z;
    }
  }

  holdOrder(): ArmyOrder | null {
    if (this.rallyX !== this.rallyX) return null;
    return { kind: 'holdArea', x: this.rallyX, z: this.rallyZ, r: HOME_R };
  }

  /** Free military squads join the home army (or make it); squads standing in an outlying own city stay as its garrison. */
  private gatherFree(): void {
    const m = this.m;
    const free = m.forces.free;
    const take = this.list;
    take.length = 0;
    for (let i = 0; i < free.length; i++) {
      const sq = free[i]!;
      if (sq.type.role !== 'military' || this.inPending(sq.id) || this.garrisons(sq)) continue;
      take.push(sq);
    }
    if (take.length === 0) return;
    if (this.home.id >= 0) this.addHome(take, 1);
    else if (!this.busy(this.home)) this.create(this.home, take, null, 1);
  }

  /** The squad is the first squad of a createArmy on its way. */
  private inPending(id: number): boolean {
    for (let i = 0; i < this.slots.length; i++) if (this.slots[i]!.pendingSquad === id) return true;
    return false;
  }

  /** A free squad inside an own city other than the capital holds it (a garrison left by a conquest). */
  private garrisons(sq: Squad): boolean {
    const cities = this.m.forces.cities;
    const cap = this.m.forces.capital;
    for (let i = 0; i < cities.length; i++) {
      const c = cities[i]!;
      if (c === cap) continue;
      if (dist(sq.anchor.x, sq.anchor.z, c.x, c.z) < c.radius) return true;
    }
    return false;
  }

  /** Outside a defence, the home army holds its rally point. */
  private homeOrder(): void {
    const a = this.armyOf(this.home);
    if (a === undefined || this.home.setup !== 0 || !Number.isNaN(this.defendKey)) return;
    const time = this.m.world.time;
    if (time - this.homeOrderAt < HOME_REORDER) return;
    const o = a.order;
    if (o.kind === 'holdArea' && dist(o.x, o.z, this.rallyX, this.rallyZ) <= RALLY_MOVE) return;
    // A home army falling back is left to finish (the sim refuses orders until its squads arrive).
    if (o.kind === 'retreat') return;
    // It does not walk out of a fight it can win.
    if (this.squadsOf(this.home, this.list).some((q) => q.engaged) && !this.beaten(this.home)) return;
    const order = this.holdOrder();
    if (order === null) return;
    if (this.order(this.home, order, 1)) this.homeOrderAt = time;
  }

  /**
   * True when the slot's army has lost its fight and should go home, once and for good (players press
   * Retreat). It pushes on while it is winning: an army past its doctrine's fall-back share breaks off only
   * when the enemy near it is a match for what is left, or when it is down to a remnant; one that is being
   * routed breaks off sooner.
   */
  beaten(slot: Slot): boolean {
    const a = this.armyOf(slot);
    if (a === undefined || a.order.kind === 'retreat' || a.order.kind === 'none' || a.strength0 <= 0) return false;
    // Play-test round 16b (armies/caution.ts): the army broke off a lost fight on its own, or holds back from
    // an enemy too strong for it: the same call home.
    if (armyGaveUp(this.m.world, a)) return true;
    const lost = 1 - soldiersOf(this.m.world, a) / a.strength0;
    if (lost < ROUT_LOST) return false;
    if (lost >= REMNANT) return true;
    // Weighed at its front, the squad nearest the target (or in a fight): with reinforcements on the road the
    // army's centre lies on empty ground far behind it.
    const list = this.squadsOf(slot, this.list2);
    const t = slot === this.wave ? this.m.seen.city(this.waveTarget) : undefined;
    let front: Squad | undefined;
    let key = Infinity;
    for (const sq of list) {
      const k = (sq.engaged ? -1e6 : 0) + (t !== undefined ? dist(sq.anchor.x, sq.anchor.z, t.x, t.z) : 0);
      if (k < key) {
        key = k;
        front = sq;
      }
    }
    if (front === undefined) return true;
    const { x, z } = front.anchor;
    // With the hall half down it finishes the job: a wave turned round while it burned the hall.
    if (t !== undefined && t.hallShare < HALL_NEAR && dist(t.x, t.z, x, z) <= HALL_R) return false;
    let own = 0;
    for (const sq of list) own += squadStrength(sq) * (dist(sq.anchor.x, sq.anchor.z, x, z) <= BEATEN_R ? 1 : ON_THE_WAY);
    const towers = t !== undefined && dist(t.x, t.z, x, z) <= BEATEN_R ? Math.min(t.towers, TOWERS_MET) * TOWER_WORTH : 0;
    const foe = this.m.seen.strengthNear(x, z, BEATEN_R, -1, BEATEN_FRESH) + towers;
    const share = (DOCTRINES[a.doctrine] ?? DOCTRINES.methodical).fallBackAt;
    return own < foe * (lost >= share ? PRESS_ODDS : ROUT_ODDS);
  }

  /** A detachment heads home: retreat to the nearest own city, then it joins the home army. */
  sendHome(slot: Slot): void {
    if (slot.id < 0 || slot.returning) return;
    if (this.order(slot, { kind: 'retreat' })) {
      slot.returning = true;
      slot.returnAt = this.m.world.time;
    }
  }
}

/** Fighting soldiers alive in `squads` (no general, wagons or workers). */
export function fightingMen(squads: readonly Squad[]): number {
  let n = 0;
  for (const sq of squads) if (sq.type.special === null && sq.type.role === 'military') n += aliveMen(sq);
  return n;
}

/** How long a failed wave regroups (longer after each wave). */
export function regroupTime(mgr: ArmyManager): number {
  return REGROUP_MIN * (1 + 0.5 * Math.min(2, mgr.waves));
}

function clear(s: Slot): void {
  s.id = -1;
  s.pendingSquad = -1;
  s.setup = 0;
  s.order = null;
  s.returning = false;
}

const rallySpot = { x: 0, z: 0 };
