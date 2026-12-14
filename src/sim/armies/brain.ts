// The army brain (docs/TECH.md section 24.2): each army thinks every ARMY.think seconds in its own
// slot (armies and players spread over the ticks), runs its order, and asks its general for skills when
// they help. Retreat is the player's button and the AI General's call (TECH 32); play-test round 16b: an army
// under a hands-off order that is clearly losing breaks off and falls back to a rally point by itself
// (caution.ts). Between thinks the module only keeps memberships tidy and
// hands new squads to armies that take reinforcements.

import { ARMY, AUTO_SKILLS, GENERAL_SKILLS, type AutoSkill, type GeneralSkill } from '../../data/armies';
import { hostile } from '../cities/sides';
import { signalUseful } from '../nations/nagashino';
import * as generals from '../generals';
import type { Army, ArmyOrder, SimEvent, Squad } from '../types';
import type { World } from '../World';
import { ctx, dist, fillCtx, type Ctx } from './ctx';
import { coverPoint, type CoverPoint } from '../generals/cover';
import { catchUp, findBody, separateReinforcements } from './catchup';
import { cautious, reins, wireCaution } from './caution';
import { beginTold, clearCover, moveTo, setCover } from './drive';
import { pruneManual } from './manual';
import { marchLeft } from './march';
import { pruneGroups } from './groups';
import { disband, firstGeneral, joinArmy, THINK_TICKS } from './members';
import { orderChainConquest, orderConquer, orderDefendCity, orderSiege } from './orders/city';
import { orderAttackRegion, orderCaptureObjective, orderDefendRegion, orderDigIn, orderHoldArea, orderNone, orderPatrol } from './orders/field';
import { orderFrontLine } from './orders/frontline';
import { orderEscort, orderRetreat } from './orders/move';
import { holdZone, stanceFor } from './orders/common';
import { orderRaid } from './orders/raid';
import { orderAutoScout } from './orders/scout';
import { endRally, keepRider, rallyRunning, stepRallies } from './rally';
import { armiesOf, brainOf, startTick, type ArmiesState, type Brain } from './state';

/** Forced March is worth it on marches longer than this (m). */
const FORCED_MARCH_LEFT = 200;
/** Inspire under fire: a squad this suppressed near the general. */
const INSPIRE_SUPPRESSION = 0.5;
/** Rally auto-cast: a squad near the general with at least this mean fatigue (0 to 1). */
const RALLY_FATIGUE = 0.5;
/** A skill is asked for at most this often while the request is on its way (s). */
const CAST_RETRY = 3;

const SKILLS: readonly AutoSkill[] = AUTO_SKILLS;

// caution.ts borrows two steps of the orders (a stance that does not chase, holding a point in line).
wireCaution(
  (sq) => stanceFor(sq, 'retreat'),
  (c, x, z, r, leash, facing) => {
    holdZone(c, x, z, r, leash, facing, 0, true);
  },
);

/** Ticks between thinks for this tick length. */
const thinkTicks = (dt: number): number => Math.max(1, Math.round(ARMY.think / (dt > 0 ? dt : 0.05)));

let evWorld: World | null = null;

/** unitTrained: a new military squad joins the owner's first army with reinforce on. */
function onEvent(e: SimEvent): void {
  if (e.kind !== 'unitTrained' || evWorld === null) return;
  const world = evWorld;
  const sq = world.getSquad(e.squad);
  if (sq === undefined || sq.destroyed || sq.army >= 0 || sq.type.role !== 'military') return;
  // An explicit forward-camp rally also overrides other armies' automatic recruitment.
  const source = world.getBuilding(e.building);
  if (source?.type === 'siege_camp' && source.rally !== null) return;
  const armies = world.armies;
  for (let i = 0; i < armies.length; i++) {
    const a = armies[i]!;
    if (a.owner !== sq.owner || !a.reinforce) continue;
    joinArmy(world, a, sq);
    // Think soon, so the new squad starts walking to the army (an idle army only stands: walk to it now).
    const st = armiesOf(world);
    brainOf(st, a.id, THINK_TICKS).now = true;
    if (a.order.kind === 'none') walkToArmy(world, st, a, sq);
    return;
  }
}

/** Send a squad that joined an idle army to the centre of the army's other squads. */
function walkToArmy(world: World, st: ArmiesState, a: Army, sq: Squad): void {
  let x = 0;
  let z = 0;
  let n = 0;
  for (let i = 0; i < a.squads.length; i++) {
    const m = world.getSquad(a.squads[i]!);
    if (m === undefined || m === sq || m.destroyed) continue;
    x += m.anchor.x;
    z += m.anchor.z;
    n++;
  }
  if (n > 0) moveTo(world, st, sq, x / n, z / n, Number.NaN);
}

/**
 * Squads that left the world (destroyed on an earlier tick) leave their armies; a dead general leaves
 * Army.general -1 (another general squad of the army takes over); an army left empty is disbanded.
 * A squad destroyed this tick stays listed until the next one, so the generals module still sees it.
 */
function prune(world: World): void {
  const armies = world.armies;
  for (let i = armies.length - 1; i >= 0; i--) {
    const a = armies[i]!;
    const ids = a.squads;
    let w = 0;
    for (let k = 0; k < ids.length; k++) {
      const sq = world.getSquad(ids[k]!);
      if (sq === undefined || sq.army !== a.id) {
        armiesOf(world).brains.get(a.id)?.joining.delete(ids[k]!);
        continue;
      }
      ids[w++] = ids[k]!;
    }
    if (w !== ids.length) ids.length = w;
    // A general that left (or was taken out by another module, a city-state's handover) is replaced
    // by the next general squad of the army, if any.
    if (a.general < 0 ? w > 0 : !ids.includes(a.general)) a.general = firstGeneral(world, a);
    if (ids.length === 0) disband(world, a);
  }
}

/** One sim tick of armies. */
export function stepArmies(world: World, dt: number): void {
  const st = armiesOf(world);
  if (world.armies.length === 0 && st.groups.length === 0) {
    st.seq = world.events.lastSeq;
    return;
  }
  startTick(world, st);
  evWorld = world;
  st.seq = world.events.forEachSince(st.seq, onEvent);
  evWorld = null;
  prune(world);
  pruneManual(world);
  pruneGroups(world, st);
  const n = thinkTicks(dt);
  const phase = world.tick % n;
  const armies = world.armies;
  for (let i = 0; i < armies.length; i++) {
    const a = armies[i]!;
    const b = brainOf(st, a.id, n);
    let due = b.slot % n === phase;
    if (!due && b.now && st.extraLeft > 0) {
      st.extraLeft--;
      due = true;
    }
    if (!due) continue;
    b.now = false;
    think(world, st, a, b);
  }
  // Attack Area groups of squads outside armies think the same way (groups.ts).
  const groups = st.groups;
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i]!;
    const b = brainOf(st, g.id, n);
    let due = b.slot % n === phase;
    if (!due && b.now && st.extraLeft > 0) {
      st.extraLeft--;
      due = true;
    }
    if (!due) continue;
    b.now = false;
    think(world, st, g, b);
  }
  // The generals' pre-battle rallies ride every tick (rally.ts).
  stepRallies(world);
}

const cover: CoverPoint = { x: 0, z: 0, facing: 0 };

/** One think of an army. */
export function think(world: World, st: ArmiesState, a: Army, b: Brain): void {
  if (!fillCtx(world, st, a, b)) return;
  const c = ctx;
  separateReinforcements(c);
  b.attacking = 0;
  // A general on his rally ride is left alone; an order that no longer asks for the rally ends it.
  b.rallyAsked = false;
  if (rallyRunning(b)) keepRider(c);
  // Roman testudo foot in a fight: the general stands close behind them (the testudo needs him near).
  const g = a.general >= 0 && !rallyRunning(b) ? world.getSquad(a.general) : undefined;
  const covering = g !== undefined && c.squads.includes(g) && g.garrison < 0 && !g.retreating && coverPoint(world, c.members, cover);
  if (covering) setCover(g.id, cover.x, cover.z, cover.facing);
  // Play-test round 12: squads away from the army's main body on an attack order catch up (catchup.ts).
  beginTold();
  findBody(c);
  // Play-test round 16b (caution.ts): an army that broke off a losing fight falls back and holds at its rally
  // point instead of running its order; after the order, squads that ran ahead or chase too far are reined in.
  if (!cautious(c)) runOrder(c, a.order);
  reins(c);
  if (covering) {
    moveTo(world, st, g, cover.x, cover.z, cover.facing);
    clearCover();
  }
  catchUp(c, rallyRunning(b) ? a.general : -1);
  if (rallyRunning(b) && !b.rallyAsked) endRally(world, a, b, true);
  else if (b.rally === 'form' && !b.rallyAsked) b.rally = 'done';
  autoSkills(c);
}

/** Run the army's order for this think. */
function runOrder(c: Ctx, o: ArmyOrder): void {
  switch (o.kind) {
    case 'none':
      orderNone(c);
      break;
    case 'attackRegion':
      orderAttackRegion(c, o);
      break;
    case 'defendRegion':
      orderDefendRegion(c, o);
      break;
    case 'conquer':
      orderConquer(c, o);
      break;
    case 'chainConquest':
      orderChainConquest(c, o);
      break;
    case 'captureObjective':
      orderCaptureObjective(c, o);
      break;
    case 'siege':
      orderSiege(c, o);
      break;
    case 'holdArea':
      orderHoldArea(c, o);
      break;
    case 'defendCity':
      orderDefendCity(c, o);
      break;
    case 'digIn':
      orderDigIn(c, o);
      break;
    case 'frontLine':
      orderFrontLine(c, o);
      break;
    case 'patrol':
      orderPatrol(c, o);
      break;
    case 'raid':
      orderRaid(c, o);
      break;
    case 'escort':
      orderEscort(c, o);
      break;
    case 'retreat':
      orderRetreat(c);
      break;
    case 'autoScout':
      orderAutoScout(c);
      break;
  }
}

/** The generals module's cast function, when it has one: castSkill(world, squadId, skill). */
type CastFn = (world: World, squad: number, skill: GeneralSkill) => unknown;

/** Ask the general for a skill: through the generals module's cast function, else by command. */
function cast(c: Ctx, g: Squad, skill: AutoSkill): void {
  c.b.castAt[skill] = c.time;
  // Looked up when used, so a module still loading (or without the function) never breaks this one.
  const castFn = (generals as unknown as Record<string, unknown>)['castSkill'];
  if (typeof castFn === 'function') (castFn as CastFn)(c.world, g.id, skill);
  else c.world.issue({ kind: 'generalSkill', player: c.owner, squad: g.id, skill });
}

/**
 * Auto-cast (GDD 10.2): Rally when squads near the general are tired, Inspire under fire, Forced March
 * on long marches. Inspire before a charge goes out at the rally's point (rally.ts).
 */
function autoSkills(c: Ctx): void {
  const a = c.army;
  if (a.general < 0) return;
  const g = c.world.getSquad(a.general);
  if (g === undefined || g.destroyed) return;
  for (let k = 0; k < SKILLS.length; k++) {
    const skill = SKILLS[k]!;
    if (!a.autoSkills[skill] || c.time - c.b.castAt[skill] < CAST_RETRY) continue;
    if (generals.skillCooldown(c.world, g.id, skill) !== 0) continue;
    if (useful(c, g, skill)) cast(c, g, skill);
  }
  // Nagashino Volley (play-test round 10b, Japan) has no switch: AI generals give the signal when their
  // gunners face an enemy; players give it by hand.
  if (c.world.players[a.owner]?.isHuman === false && c.time - (nagashinoAsked.get(a) ?? -Infinity) >= CAST_RETRY && generals.skillProblem(c.world, g, 'nagashino') === null) {
    const lead = g.soldiers.find((so) => so.alive);
    if (lead !== undefined && signalUseful(c.world, a.owner, lead.pos.x, lead.pos.z, (x, y) => hostile(c.world, x, y))) {
      nagashinoAsked.set(a, c.time);
      generals.castSkill(c.world, g, 'nagashino');
    }
  }
}

/** When each army last asked for Nagashino Volley (it has no castAt slot: not an auto skill). */
const nagashinoAsked = new WeakMap<Army, number>();

/** Mean fatigue (0 to 1) of a squad's living soldiers; 0 when none live. */
function meanFatigue(sq: Squad): number {
  let sum = 0;
  let n = 0;
  for (let i = 0; i < sq.soldiers.length; i++) {
    const so = sq.soldiers[i]!;
    if (!so.alive) continue;
    sum += so.fatigue;
    n++;
  }
  return n > 0 ? sum / n : 0;
}

function useful(c: Ctx, g: Squad, skill: AutoSkill): boolean {
  const r = GENERAL_SKILLS[skill].radius;
  switch (skill) {
    case 'rally':
      for (let i = 0; i < c.members.length; i++) {
        const sq = c.members[i]!;
        if (meanFatigue(sq) >= RALLY_FATIGUE && dist(sq.anchor.x, sq.anchor.z, g.anchor.x, g.anchor.z) <= r) return true;
      }
      return false;
    case 'inspire':
      for (let i = 0; i < c.members.length; i++) {
        const sq = c.members[i]!;
        if (sq === g || dist(sq.anchor.x, sq.anchor.z, g.anchor.x, g.anchor.z) > r) continue;
        if (sq.suppression >= INSPIRE_SUPPRESSION) return true;
      }
      return false;
    case 'forcedMarch': {
      if (c.army.order.kind === 'retreat') {
        // A long retreat: the squads run on their own, so the march does not count.
        const city = c.world.getCity(c.b.city);
        return city !== undefined && dist(c.cx, c.cz, city.x, city.z) > FORCED_MARCH_LEFT;
      }
      return c.b.march === 'march' && marchLeft(c) > FORCED_MARCH_LEFT;
    }
  }
}
