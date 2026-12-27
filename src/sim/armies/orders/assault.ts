// Conquer City, Chain Conquest and Siege (docs/TECH.md section 24.2, GDD 7.3 and 10.3), in phases the player can follow
// in the army's label:
//  1. scout and approach: a brisk march to a stage out of the walls' reach. An open town with a field force by it is met
//     as one battle line (openField) that goes straight on into the town;
//  2. stage: the foot form up for a moment, the engines go straight to their stands;
//  3. breach: the engines break the towers over the way in, then one wall piece beside the gate; rams take the gate;
//     the foot sap, torch and raise ladders under mantlets (footWork); the archers shoot the men on the walls from
//     behind pavises (cover). A siege that gets nowhere tries another side (tryElsewhere);
//  4. storm: the first piece down or ladder up is the way in. The foot gather at it and go in as one (column), the
//     riders and archers follow;
//  5. take the city: the Town Hall, the square, the garrison, healing.
// Defenders that come out against the army are met first (fieldThreat). Nobody walks back to a place farther from the
// town than where he stands out of its fire (post). A Siege also cuts the water with one squad.

import { wrapAngle, type Vec2 } from '../../../core/math';
import { CAPTURE, TOWER_FIRE } from '../../../data/forts';
import { RANGED } from '../../../data/weapons';
import { hallInfo, newHallInfo } from '../../capture/hall';
import { hallBreached, inSquare, isInfantry } from '../../capture/square';
import { allied } from '../../cities/sides';
import { screened } from '../../combat/screen';
import { fillsDitch, ditchTarget } from '../../combat/fill';
import { canBrace } from '../../combat/gear';
import { aliveMen, isHurt, poolHp } from '../../combat/health';
import { segDist2 } from '../../combat/scan';
import { attacksSquads, engineStandRange, siegeRole } from '../../combat/siege';
import { batteryOf, dropMantlets, HELP_REACH, helpEngine, MANTLET_COVER, setLadderMaking, setMantlets, stopVolley, TOWER_AIM, TOWER_SLOW, towerSuppression, volleyAt } from '../../combat/siegeCover';
import { raiseLadder } from '../../combat/ladders';
import { siegeOf, siegeStateOf } from '../../combat/siegeState';
import { shotGap, shotRange } from '../../combat/targeting';
import { squadCombatOf } from '../../combat/state';
import { SAP, throwsTorches, torchMaterial } from '../../combat/torches';
import { footprintDistance, nearestOnFootprint, segmentEntry, type RectPoint } from '../../combat/structureHits';
import { clearShot } from '../../combat/siegeShots';
import { armedTower, structureWeapon, towerCovers } from '../../combat/structureFire';
import { onWall, wallCity, wallPhase, wallPiece, wallRangeMult } from '../../combat/wallMen';
import { dropFieldwork } from '../../fieldworks/damage';
import { layGuardWorks, ownWorksNear, SIEGE_PAVISES } from '../../fieldworks/dig';
import { ditchFlooded } from '../../forts/ditch';
import { isHeavy } from '../../nav/heavy';
import { isPiece } from '../../structures';
import type { Army, ArmyOrder, Building, City, Fieldwork, Squad } from '../../types';
import type { World } from '../../World';
import { breachPiece, buildingSeenSafe, cityInfo, safeRadius, squareReachable, stagePoint, towersReaching, type CityInfo } from '../cityinfo';
import { dist, roleOf, stickyFacing, type Ctx } from '../ctx';
import { attackSquad, attackStructure, halt, moveTo, setStance, usesOwnTargets, wasTold } from '../drive';
import { advanceLine, formLine, releaseLine } from '../deploy';
import { addTarget, beginFight, fight, isTarget, keepsShot, placesSupport, setHomes, targetCount, wasSent } from '../engage';
import { approachSlots, boxSlots, lineSlots, slotX, slotZ } from '../layout';
import { laggard, marchTo } from '../march';
import { leaveArmy } from '../members';
import { squadStrength } from '../strength';
import { rallyBefore, rallyRunning } from '../rally';
import { writeLine } from '../route';
import { stageSiegeCamp } from '../siegeCamp';
import { armiesOf, clearMarch, recOf, setPhase, type Brain } from '../state';
import { addClose, addThreats, CLOSE, fightBack, holdFight, keepTargets, SELF_LEASH, stanceFor, stances } from './common';
import type { Contact } from '../state';
import { marchOpts, meetInLine, meetThreat } from './field';
import { razeAfterEntry, torchGate, torchHall } from './assaultParty';

/** Broken Town Hall state of the city being taken (scratch). */
const hall = newHallInfo();
/** Infantry stand this far around the square point; other squads farther out (m). */
const SQUARE_IN = 7;
const SQUARE_OUT = 17;
/** The general waits this far from the square point, toward the army's stage (m)... */
const GENERAL_BACK = 32;
/** ...and at least this far behind the infantry's mean distance from it while they go in (m). */
const GENERAL_GAP = 15;
/** Healing after a capture ends after this long at the latest (s). */
const HEAL_MAX = 60;
/** Siege: a ring squad goes for what comes out within this distance of its station (m). */
const SALLY_REACH = 70;
/** While a squad scouts the city, the army waits this far from it (m). */
const SCOUT_WAIT = 140;
/** Siege: squads walk around the ring to their stations in steps of this angle. */
const ARC_STEP = Math.PI / 6;
/** A wall piece whose end lies within this distance of a gate's stands beside it (m). */
const PIECE_TOUCH = 2;
/** A wall piece shorter than this (m) is no breach beside the gate (too narrow a gap to storm). */
const GAP_MIN = 4;
/** Defenders within this distance beyond the walls count as the city's (m). */
const DEFENCE_MARGIN = 25;
/** The stage stands this far beyond the city's reach (safeRadius's margin) (m). */
const STAGE_OUT = 15;
/** Engines shooting structures stand at this share of their range (combat's siege approach)... */
const GUN_STANDOFF = 0.85;
/** ...and the waiting line this far behind them (m). */
const BEHIND_GUNS = 22;
/** The foot form up at the stage for at most this long (s); late engines are not waited for. */
const STAGE_FORM = 10;
/** Stage: engines stand off the right wing of the line, this far out, this far apart and this far back (m). */
const ENGINE_SIDE = 10;
const ENGINE_GAP = 12;
const ENGINE_BACK = 6;
/**
 * Archers' support line: this share of their range out from the men on the walls by the piece they
 * cover.
 */
const SUPPORT_SHARE = 0.65;
/** Men on the walls within this distance of the covered piece set where the support line measures from (m). */
const WALL_MEN_NEAR = 30;
/** Support squads stand this far apart along the line (m). */
const SUPPORT_GAP = 3;
/** Archers shoot back at defenders within this share of their range (no walking closer). */
const SHOOT_SHARE = 0.95;
/** An archer squad within this distance of its support spot, standing, sets up its pavises (m). */
const AT_SPOT = 4;
/** Archers follow the storm once the melee are inside the walls, or this long after it began (s). */
const ARCHER_FOLLOW = 25;
/** Riders guard the flanks of the breach this far to its sides and this far out from it, toward the stage (m). */
const FLANK_SIDE = 26;
const FLANK_OUT = 60;
/** Stage, breach and storm: enemies outside the walls (beyond SALLY_WALL of them) within SALLY_NEAR of a squad are a sally (m). */
const SALLY_NEAR = 45;
const SALLY_WALL = 12;
/** A scout hit or shot at this recently has seen enough: the army goes on to the stage (s). */
const SCOUT_HURT = 4;
/**
 * The brace line (spears, pikes, bracing foot) stands BRACE_AHEAD in front
 * of the archers' support line, or BRACE_ENGINES in front of the engines without archers, and never
 * nearer the covered piece than BRACE_MIN (m).
 */
const BRACE_AHEAD = 4;
const BRACE_ENGINES = 12;
const BRACE_MIN = 14;
/** An engine pulls back from its work only with enemy melee within this distance of it (m). */
const ENGINE_SAFE = 15;
/** Men on the walls count at this share of their strength in the storm's strength check. */
const WALL_MEN_SHARE = 0.3;
/**
 * The storm forms a column outside the gap, the head COLUMN_OUT out and the next squads
 * COLUMN_GAP apart behind it (spears first), and goes in once a squad of it is within COLUMN_GO (m).
 */
const COLUMN_OUT = 8;
const COLUMN_GAP = 8;
const COLUMN_GO = 16;
const COLUMN_LAT = 7;
const COLUMN_NEAR = 34;
const COLUMN_SHARE = 0.7;
const COLUMN_WAIT = 12;
/** At most this many foot squads fill a dry ditch before the breach (engineers first). */
const FILLERS = 2;
/**
 * Before the storm the brace line and the archers stand REACH_PAD beyond the reach
 * of every seen tower of the city (its weapon's range from its centre) and of every seen enemy man on its
 * walls (his bow's range on the wall); the line is checked at its middle and at STANDOFF_HALF to each
 * side, stepping out STANDOFF_STEP at a time, at most STANDOFF_MAX from the walls (m).
 */
const REACH_PAD = 6;
const STANDOFF_HALF = 15;
const STANDOFF_STEP = 2;
const STANDOFF_MAX = 120;
/**
 * With no man on the walls seen, they are taken to reach this far out from the piece's face (m):
 * a bow on a high wall (a longbow on a 6 m wall reaches 48.4 m from the walk, 1 to 3 m inside the face).
 */
const WALL_REACH_GUESS = 46;
/** A tower covers a point within its weapon's range plus this (m), as towersCovering. */
const TOWER_PAD = 5;
/** The breach's approach (where rams, ladders and the column stand) lies this far out from the breach piece's face (m). */
const APPROACH_OUT = 4;
/**
 * The storm waits on the seen towers over the way in (the breach's approach, the gap
 * and the square) while they would take more than STORM_LOSS of the storm group's HP in STORM_EXPOSE s
 * (each tower: shots a second x damage x accuracy; a Town Hall is not counted, nothing breaks it).
 */
const STORM_EXPOSE = 60;
const STORM_LOSS = 0.8;
/** The same share for an army with no engine that breaks towers (towersReady). */
const STORM_BARE = 0.45;
/** The longest the storm waits on a part of the ring not seen yet, from the start of the breach (s). */
const RING_LOOK = 240;
/** The share of a wall shooter's point-blank hits that land on the storm in the square (range fall-off, cover; wallDps). */
const WALL_HIT = 0.5;
/** A shooter on the walls counts for the storm within this share of its range (the most the walls add, wallMen.ts). */
const WALL_REACH = 1.2;
/** The longest the men on the walls hold the storm, from the start of the breach (s; towersReady). */
const MEN_WAIT = 600;
/** A safety cap: with no siege hit on a piece of the city for this long the storm goes anyway (s). */
const STALL_WAIT = 120;
/** A permanent breach can wait for covering fire if the infantry have yet to reach it. */
const COVER_WAIT = 58;
/** Limit the initial bombardment while towers cover the approach. Never recall troops already released. */
const BOMBARD_FIRST = 55;
/** A larger army can guard the guns and send a full sapping party after setup. */
const BATTERY_SETUP = 12;
/** Engines walk round the ring this far beyond the reach of every seen tower and the Town Hall (m). */
const WALK_PAD = REACH_PAD + 4;
/** An engine's stands around a tower are tried this far apart (around the tower, either side of its outward line). */
const STAND_STEP = Math.PI / 18;
const STAND_MAX = Math.PI / 2;
/**
 * A stand costs this much more per STAND_STEP turned off the line out through its tower
 * (shots along the ring graze the next piece), and this much less per other tower of the way in it also
 * reaches (each move costs a set up and a reload) (m of walk).
 */
const STAND_TURN = 3;
const STAND_MORE = 25;
/** A tower that needs the engine to move costs this much more to pick (a set up and a reload lost) (m of walk). */
const STAND_MOVE = 80;
/** An engine counts as at its stand within this distance of it (m). */
const STAND_AT = 4;
/**
 * The brace and support lines keep this clear of a gun's line of fire beyond half their
 * frontage (m), shifting along the line at most LANE_SHIFT_MAX to do it (laneShift).
 */
const LANE_CLEAR = 4;
const LANE_SHIFT_MAX = 40;
/** The archers' support line walks up into the reach of at most this many towers (lineSpots). */
const LINE_TOWERS = 1;
/** At most this many foot squads work (sap, torch) at one piece (footWork). */
const SAPPERS = 4;
/** An army with no engines makes ladders for this long once it knows its wall piece, then raises one (improvise; s). */
const MAKE_LADDERS = 26;
/** An improvised ladder goes up by a foot squad within this distance of its wall piece (m). */
const LADDER_AT = 6;

const stage: Vec2 = { x: 0, z: 0 };
const wait: Vec2 = { x: 0, z: 0 };
/** Scratch squad lists (a part of the army handled on its own). */
const part: Squad[] = [];
/** Engines walking to a stand or holding on the field this think (goStand, rollOn): the waiting line leaves them be. Cleared on every order think. */
const busy: Squad[] = [];
const rest: Squad[] = [];

/** Facing from (x, z) toward the city centre. */
const toward = (o: CityInfo, x: number, z: number): number => Math.atan2(o.cx - x, o.cz - z);

/** True while the army is still taking the city (before the square). */
const attacking = (phase: string): boolean => phase === 'scout' || phase === 'approach' || phase === 'stage' || phase === 'breach' || phase === 'assault';

/** Run `fn` with c.squads swapped for `list` (a part of the army), then put the whole army back. */
function withSquads<T>(c: Ctx, list: Squad[], fn: () => T): T {
  const all = c.squads;
  c.squads = list;
  try {
    return fn();
  } finally {
    c.squads = all;
  }
}

/**
 * Visible enemy squads defending the city (inside its walls, or near the Town Hall) into the fight; their
 * strength. Not the men on the walls, nor those on their way up: the foot cannot reach them.
 */
function addDefenders(c: Ctx, o: CityInfo, r: number): number {
  let s = 0;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (!e.visible || dist(e.x, e.z, o.cx, o.cz) > r || wallPhase(e.sq) !== null) continue;
    addTarget(e);
    if (e.military) s += e.strength;
  }
  return s;
}

/** True when the squad shoots at structures (a ranged siege engine or a gun), not a ram or ladder. */
const shootsWalls = (sq: Squad): boolean => {
  const role = roleOf(sq);
  return (role === 'siege' || role === 'gun') && siegeRole(sq) === 'engine';
};

/** Siege engines, rams, ladders and guns. */
const isEngine = (sq: Squad): boolean => {
  const role = roleOf(sq);
  return role === 'siege' || role === 'gun';
};

/** Where a squad's engine stands, or the squad itself. */
const posOf = (sq: Squad): Readonly<Vec2> => sq.gun?.pos ?? sq.anchor;

/** The general and the support squads (surgeons, engineers) do not fight in the line; nor do the engines. */
const fighter = (sq: Squad): boolean => {
  const role = roleOf(sq);
  return !isEngine(sq) && role !== 'general' && role !== 'support';
};

// A ram belongs at the head of the breach. The battery's stand and
// fallback positions are for weapons that can shoot from there.
const isRam = (sq: Squad): boolean => sq.type.gun === 'ram';

function towerInReach(sq: Squad, t: Building): boolean {
  const pos = posOf(sq);
  return footprintDistance(t, pos.x, pos.z) <= RANGED[sq.type.ranged!].range;
}

/** Support the assault once the approach is open. Keep the current defender
 * while in reach. Otherwise close on a visible defender of this city, without
 * chasing a retreating squad across the map or overriding an individual stance. */
function supportAssault(c: Ctx, o: CityInfo, sq: Squad): boolean {
  if (!attacksSquads(sq) || sq.type.ranged === null || usesOwnTargets(sq)) return false;
  const range = RANGED[sq.type.ranged].range;
  const sc = squadCombatOf(sq);
  const reach = o.wallR + DEFENCE_MARGIN + 20;
  let best: Contact | null = null;
  let bestScore = Infinity;
  for (const e of c.contacts) {
    if (!e.visible || !e.military || e.sq.destroyed || e.sq.garrison >= 0 || screened(e.sq)) continue;
    if (dist(e.x, e.z, o.cx, o.cz) > reach) continue;
    const gap = shotGap(sq, sc, e.sq);
    // Prefer a shot from here over any move. Limit switches between equally
    // good targets while closing, especially as the defenders cross paths.
    const score = gap + (gap > range ? 2 * range : 0) - (sq.target === e.id ? range * .4 : 0);
    if (score < bestScore) {
      best = e;
      bestScore = score;
    }
  }
  if (best === null) return false;
  stanceFor(sq, 'hold');
  if (!attackSquad(c.world, c.st, sq, best.id)) return false;
  busy.push(sq);
  return true;
}

/** A battery with no target covers the square from the approach. Never
 * recall it to the staging point just because a wall or defender fell. */
function coverSquare(c: Ctx, o: CityInfo, sq: Squad): void {
  const range = RANGED[sq.type.ranged!].range;
  const gap = gapOf(c, o);
  const x = gap?.x ?? c.b.stageX, z = gap?.z ?? c.b.stageZ;
  const r = Math.max(o.wallR + STAND_GAP, range * .72);
  const a = Math.atan2(x - o.cx, z - o.cz);
  const lateral = ((sq.id % 5) - 2) * STAND_GAP;
  stanceFor(sq, 'hold');
  if (dist(sq.anchor.x, sq.anchor.z, o.cx, o.cz) <= r + STAND_GAP) halt(c.world, c.st, sq);
  else moveTo(c.world, c.st, sq, o.cx + Math.sin(a) * r + Math.cos(a) * lateral,
    o.cz + Math.cos(a) * r - Math.sin(a) * lateral, a + Math.PI);
  busy.push(sq);
}

/**
 * Guns and engines: the Town Hall of an unbreached capital, else the seen towers over the way in, the gap and the
 * square, each from a stand out of every reach (towerFor, goStand); with nothing to hit they help the storm, or wait.
 * A ram or ladder at work on a standing piece of the city keeps at it. `probe`: with no tower left, shoot at an open end
 * of the ring (towerFor). Returns the number given a target here.
 */
function engines(c: Ctx, o: CityInfo, probe = false): number {
  let n = 0;
  const capital = o.city.capital && !hallBreached(c.world, o.city);
  const gap = gapOf(c, o);
  const open = gap !== null || o.pieces.length === 0 || c.b.storm || c.b.phase === 'capture';
  if (!capital) stormTowers(c, o, gap ?? standingPiece(c, o, c.b.breachId));
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (!isEngine(sq)) continue;
    if (!shootsWalls(sq) && atWork(c, o, sq)) {
      // Told again (the same order: no new one is given), so the waiting line leaves it at its piece (waitAtStage).
      if (sq.order.kind === 'attackBuilding') attackStructure(c.world, c.st, sq, sq.targetBuilding);
      continue;
    }
    if (isRam(sq)) {
      // It rolls clear of the way in, so the men get through, and follows them through a demolished one to a
      // capital's hall (it cannot follow over a ladder).
      if (capital && (c.b.phase === 'capture' || (c.b.storm && footInside(c, o))) && o.hall && gap?.state === 'razed') {
        if (attackStructure(c.world, c.st, sq, o.hall.id)) n++;
      } else if (gap === null || !rollClear(c, sq, gap)) halt(c.world, c.st, sq);
      continue;
    }
    if (shootsWalls(sq)) {
      if (capital && o.hall !== null) {
        if (attackStructure(c.world, c.st, sq, o.hall.id)) n++;
        continue;
      }
      const t = towerFor(c, o, sq, probe);
      // Don't walk all the way around town for a distant tower while the
      // storm group is fighting in the square.
      if (open && (t === null || (approachTowers === 0 && !towerInReach(sq, t))) && supportAssault(c, o, sq)) {
        n++;
        continue;
      }
      if (t !== null) {
        goStand(c, o, sq, t);
        n++;
        continue;
      }
      if (open && Number.isFinite(c.b.stageX)) {
        coverSquare(c, o, sq);
        continue;
      }
    }
    if (c.b.stageX === c.b.stageX) {
      waitPoint(c, o, wait);
      // Round the ring, out of the walls' fire (engineTo).
      engineTo(c, o, sq, wait.x, wait.z, toward(o, wait.x, wait.z));
    }
  }
  return n;
}

/** Ram `sq` rolls out of the way in at `gap`, to its side of it, when it stands within RAM_CLEAR of its middle line (m). False when it is clear. */
function rollClear(c: Ctx, sq: Squad, gap: Building): boolean {
  const g = posOf(sq);
  if (dist(g.x, g.z, gap.x, gap.z) > RAM_CLEAR) return false;
  nearestOnFootprint(gap, c.b.stageX, c.b.stageZ, face);
  const f = Math.atan2(c.b.stageX - gap.x, c.b.stageZ - gap.z);
  const side = (g.x - gap.x) * Math.cos(f) - (g.z - gap.z) * Math.sin(f) >= 0 ? RAM_CLEAR : -RAM_CLEAR;
  stanceFor(sq, 'hold');
  moveTo(c.world, c.st, sq, face.x + Math.sin(f) * 8 + Math.cos(f) * side, face.z + Math.cos(f) * 8 - Math.sin(f) * side, f + Math.PI);
  return true;
}
const RAM_CLEAR = 14;

/** The standing piece `id` of the city, or null. */
function standingPiece(c: Ctx, o: CityInfo, id: number): Building | null {
  const p = c.world.getBuilding(id);
  return p !== undefined && p.state !== 'razed' && p.city === o.city.id ? p : null;
}

/** True when engine `sq` shoots flat (round shot, bolts): a structure in the line takes the shot. */
const shootsFlat = (sq: Squad): boolean => {
  const p = sq.type.ranged !== null ? RANGED[sq.type.ranged].projectile : null;
  return p === 'roundshot' || p === 'bolt';
};

/** An engine within this share of its range of its target shoots from where it stands (combat's SIEGE_IN_RANGE is 0.97). */
const STAND_IN_RANGE = 0.95;
const spot: Vec2 = { x: 0, z: 0 };
const snap: Vec2 = { x: 0, z: 0 };
/**
 * The stands given this think (goStand): the engine, its stand and its target. A later
 * engine takes no stand within STAND_GAP of one, nor in the line of one, nor with one in its own line
 * (crowded): two guns on one spot each blocked the other's shot (lineClear), and one never fired in 110 s.
 * Cleared on every order think.
 */
const standSq: Squad[] = [];
const standX: number[] = [];
const standZ: number[] = [];
const standT: Building[] = [];
const STAND_GAP = 8;

/** True when a stand at (x, z) on `t` for engine `sq` crowds another engine's stand (standSq). */
function crowded(sq: Squad, t: Building, x: number, z: number): boolean {
  for (let i = 0; i < standSq.length; i++) {
    if (standSq[i] === sq) continue;
    const ex = standX[i]!;
    const ez = standZ[i]!;
    const et = standT[i]!;
    if (dist(x, z, ex, ez) < STAND_GAP) return true;
    if (segDist2(ex, ez, x, z, t.x, t.z) < LANE_CLEAR * LANE_CLEAR) return true;
    if (segDist2(x, z, ex, ez, et.x, et.z) < LANE_CLEAR * LANE_CLEAR) return true;
  }
  return false;
}

/** Note engine `sq`'s stand at (x, z) on `t` (standSq). */
function noteStand(sq: Squad, t: Building, x: number, z: number): void {
  let i = standSq.indexOf(sq);
  if (i < 0) {
    i = standSq.length;
    standSq.push(sq);
  }
  standX[i] = x;
  standZ[i] = z;
  standT[i] = t;
}

// A moving gun earlier in the army list must not keep claiming the spot
// where another crew is already setting up. Reserve those lanes first.
function reserveBattery(c: Ctx): void {
  standSq.length = 0;
  for (const sq of c.squads) {
    const g = sq.gun;
    if (!g || !sq.type.ranged || sq.targetBuilding < 0) continue;
    const t = c.world.getBuilding(sq.targetBuilding);
    if (!t || t.state === 'razed') continue;
    const p = squadCombatOf(sq).stepping ? sq.path.at(-1) : g.pos;
    if (!p || footprintDistance(t, p.x, p.z) > RANGED[sq.type.ranged].range || crowded(sq, t, p.x, p.z)) continue;
    noteStand(sq, t, p.x, p.z);
  }
}

/**
 * True when (x, z) is out of the reach of every seen standing tower of the city and of
 * its Town Hall (REACH_PAD to spare): where an engine may stand.
 */
function standSafe(o: CityInfo, x: number, z: number): boolean {
  const hall = o.hall;
  if (hall !== null && o.hallRange > 0 && hall.state !== 'razed' && dist(hall.x, hall.z, x, z) <= o.hallRange + REACH_PAD) return false;
  return towersReaching(o, x, z, REACH_PAD) === 0;
}

/**
 * The reach of seen enemy shooter `e` over the engines: on the walls or on the ground inside
 * the ring as shotReach; standing outside the ring under the walls (nearWalls), its own range, also where it was
 * seen last (it outranged the gun crew's sight) (m; -1: none).
 * In the `outside` case a squad of longbows stood 16 m before the gate, under the towers, out of every rule's
 * count: the guns walked past it to their next stand and lost their crews to its arrows.
 */
function engineReach(o: CityInfo, e: Contact): number {
  const r = shotReach(o, e);
  if (r >= 0) return r;
  const w = e.sq.type.ranged;
  if (w === null || !e.military || e.siege || !nearWalls(o, e.x, e.z)) return -1;
  return RANGED[w].range;
}

/** True when a seen enemy shooter outside the ring under the walls (engineReach, not shotReach) reaches (x, z), `pad` to spare. */
function fieldShot(c: Ctx, o: CityInfo, x: number, z: number): boolean {
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (shotReach(o, e) >= 0) continue;
    const r = engineReach(o, e);
    if (r >= 0 && dist(e.x, e.z, x, z) <= r + REACH_PAD) return true;
  }
  return false;
}

/** True when the walls' fire reaches (x, z): a tower or the Town Hall (standSafe), the men on the walls or inside (reached), or shooters under the walls (fieldShot). */
const exposedAt = (c: Ctx, o: CityInfo, x: number, z: number): boolean => !standSafe(o, x, z) || reached(c, o, x, z) || fieldShot(c, o, x, z);

/**
 * Squad `sq` to its post at (x, z). One that already stands nearer the city, out of the walls' fire, holds there:
 * nobody walks back to a line only to come forward again.
 */
function post(c: Ctx, o: CityInfo, sq: Squad, x: number, z: number, f: number): void {
  stanceFor(sq, 'hold');
  const d = dist(sq.anchor.x, sq.anchor.z, o.cx, o.cz);
  if (d > o.wallR && d < dist(x, z, o.cx, o.cz) - KEEP_GROUND && !exposedAt(c, o, sq.anchor.x, sq.anchor.z)) halt(c.world, c.st, sq);
  else moveTo(c.world, c.st, sq, x, z, f);
}
const KEEP_GROUND = 3;

/** The samples a route is checked at (route), and the share of it near its end left out (the stand's own check). */
const ROUTE_STEP = 6;
const ROUTE_END = 8;

/** True when the straight walk from (x0, z0) to (x1, z1) keeps out of the walls' fire (exposedAt), its last ROUTE_END m aside. */
function routeClear(c: Ctx, o: CityInfo, x0: number, z0: number, x1: number, z1: number): boolean {
  const l = dist(x0, z0, x1, z1);
  const n = Math.floor((l - ROUTE_END) / ROUTE_STEP);
  for (let k = 1; k <= n; k++) {
    const t = (k * ROUTE_STEP) / l;
    if (exposedAt(c, o, x0 + (x1 - x0) * t, z0 + (z1 - z0) * t)) return false;
  }
  return true;
}

/** The radius engines walk round the ring at: walkRadius, and WALK_PAD beyond the reach of every seen shooter on or under the walls (engineReach). */
function engineRadius(c: Ctx, o: CityInfo): number {
  let r = walkRadius(o);
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    const reach = engineReach(o, e);
    if (reach >= 0) r = Math.max(r, dist(e.x, e.z, o.cx, o.cz) + reach + WALK_PAD);
  }
  return r;
}

// An intermediate point on the arc can fall in water. Snapping it to the
// near bank can reverse a gun already following a path around the shore.
// Leave the real destination to the pathfinder when the arc is blocked.
function openWaypoint(c: Ctx, sq: Squad, x: number, z: number): boolean {
  const nav = c.world.map.nav;
  nav.mover = sq.owner;
  nav.heavy = isHeavy(sq.type);
  const open = nav.isWalkable(x, z);
  nav.mover = -1;
  nav.heavy = false;
  return open;
}

/**
 * Engine `sq` walks to (x, z), facing `f` at the end. A straight walk
 * that keeps out of the walls' fire goes straight (routeClear); else it walks out to the engines' radius
 * (engineRadius) and round the ring along it, ARC_STEP about the city's centre at a time. Foot and riders (holdPursuit) take the
 * same way round when the straight walk crosses the ring (crossesRing): with a piece of it down, the shortest
 * path to the far side ran through the town, under its towers. `force`: out of a melee too.
 */
function engineTo(c: Ctx, o: CityInfo, sq: Squad, x: number, z: number, f: number, force = false, around = false): void {
  const { x: sx, z: sz } = posOf(sq);
  let wx = x;
  let wz = z;
  const d0 = dist(sx, sz, o.cx, o.cz);
  const r = o.pieces.length > 0 ? Math.max(engineRadius(c, o), d0) : 0;
  const a0 = Math.atan2(sx - o.cx, sz - o.cz);
  const diff = wrapAngle(Math.atan2(x - o.cx, z - o.cz) - a0);
  // On the radius right out from the goal there is no way round left: straight in (the goal's own choice).
  const there = d0 >= r - STAND_AT && Math.abs(diff) < ARC_STEP * 0.15;
  const round = around || crossesRing(o, sx, sz, x, z) || (isEngine(sq) && !routeClear(c, o, sx, sz, x, z));
  if (o.pieces.length > 0 && !there && round) {
    // Out to the radius first (the shortest way out of the fire), then a step along it.
    const a = d0 < r - STAND_AT ? a0 : a0 + Math.sign(diff) * Math.min(Math.abs(diff), ARC_STEP);
    const ax = o.cx + Math.sin(a) * r;
    const az = o.cz + Math.cos(a) * r;
    if (!sq.gun || openWaypoint(c, sq, ax, az)) {
      wx = ax;
      wz = az;
      f = Math.atan2(wx - sx, wz - sz);
    }
  }
  stanceFor(sq, 'hold');
  moveTo(c.world, c.st, sq, wx, wz, f, force);
}

/** True when the straight walk from (x0, z0) to (x1, z1) passes inside the city's ring (within its wall radius of the centre). */
const crossesRing = (o: CityInfo, x0: number, z0: number, x1: number, z1: number): boolean => o.wallR > 0 && segDist2(o.cx, o.cz, x0, z0, x1, z1) < o.wallR * o.wallR;

/** True when a waypoint of squad `sq`'s path lies inside the city's ring (outsideRing). */
function pathInside(o: CityInfo, sq: Squad): boolean {
  for (let i = 0; i < sq.path.length; i++) if (!outsideRing(o, sq.path[i]!.x, sq.path[i]!.z)) return true;
  return false;
}

/** True when squad `sq` walks to a goal out of the walls' fire by a path that runs into it (exposedAt): the shortest way hugged the ring. */
function pathExposed(c: Ctx, o: CityInfo, sq: Squad, gx: number, gz: number): boolean {
  if (sq.path.length < 2 || exposedAt(c, o, gx, gz)) return false;
  for (let i = 0; i < sq.path.length - 1; i++) if (exposedAt(c, o, sq.path[i]!.x, sq.path[i]!.z)) return true;
  return false;
}

/**
 * The walk from (x0, z0) to (x1, z1) round the ring (the arc about the city's centre at
 * the larger radius plus the change of radius), m.
 */
function walkCost(o: CityInfo, x0: number, z0: number, x1: number, z1: number): number {
  const r0 = dist(x0, z0, o.cx, o.cz);
  const r1 = dist(x1, z1, o.cx, o.cz);
  const a = Math.abs(wrapAngle(Math.atan2(x1 - o.cx, z1 - o.cz) - Math.atan2(x0 - o.cx, z0 - o.cz)));
  return a * Math.max(r0, r1) + Math.abs(r1 - r0);
}

/** The radius about the city's centre engines walk round the ring at: WALK_PAD beyond every seen tower's reach and the Town Hall's (m). */
function walkRadius(o: CityInfo): number {
  let r = o.hallRange > 0 ? o.hallRange + WALK_PAD : 0;
  for (let i = 0; i < o.pieces.length; i++) {
    const p = o.pieces[i]!;
    if (armedTower(p) && p.state === 'done') r = Math.max(r, dist(p.x, p.z, o.cx, o.cz) + structureWeapon(p).range + WALK_PAD);
  }
  return Math.max(r, o.wallR + WALK_PAD);
}

/**
 * Where engine `sq` shoots `t` from, into `out`: where it
 * stands when that is in range, safe (standSafe) and (a flat shot) has a clear line; else a stand
 * GUN_STANDOFF of its range out from `t`, turned up to STAND_MAX either side of the line out from the
 * city's centre through `t`, walkable, safe and with a clear line, the shortest walk round the ring
 * (stands in the reach of the men on the walls, or of shooters on the ground inside, cost more). False
 * when there is none (the tower is out of this engine's safe reach). A Town Hall's reach only rules out
 * stands, never a tower.
 */
function standSpot(c: Ctx, o: CityInfo, sq: Squad, t: Building, out: Vec2): boolean {
  if (sq.type.ranged === null) return false;
  const world = c.world;
  const range = RANGED[sq.type.ranged].range;
  const { x, z } = posOf(sq);
  const flat = shootsFlat(sq);
  // A battery keeps a usable shot as the fight shifts around it. Re-evaluate
  // a blocked line, a crowded position or a target that really is out of range.
  const working = sq.gun?.deployed || sq.targetBuilding === t.id;
  const inPosition = footprintDistance(t, x, z) <= (working ? engineStandRange(sq, range) : range * STAND_IN_RANGE)
    && (!flat || clearShot(world, sq, t, x, z)) && !crowded(sq, t, x, z);
  // When choosing a fresh stand, prefer a place beyond the defenders' reach.
  const here = inPosition && standSafe(o, x, z) && !fieldNear(x, z, false);
  if ((working && inPosition) || (here && !reached(c, o, x, z) && !fieldShot(c, o, x, z))) {
    out.x = x;
    out.z = z;
    return true;
  }
  const d = range * GUN_STANDOFF;
  const base = Math.atan2(t.x - o.cx, t.z - o.cz);
  const nav = world.map.nav;
  let best = Infinity;
  let bestReached = false;
  for (let k = 0; k * STAND_STEP <= STAND_MAX + 1e-9; k++) {
    for (let s = 1; s >= -1; s -= 2) {
      if (k === 0 && s < 0) break;
      const a = base + s * k * STAND_STEP;
      const px = t.x + Math.sin(a) * d;
      const pz = t.z + Math.cos(a) * d;
      if (!standSafe(o, px, pz)) continue;
      nav.mover = c.owner;
      nav.heavy = isHeavy(sq.type);
      const ok = nav.nearestWalkableInto(px, pz, 4, snap);
      nav.mover = -1;
      nav.heavy = false;
      if (!ok || !standSafe(o, snap.x, snap.z) || (flat && !clearShot(world, sq, t, snap.x, snap.z)) || crowded(sq, t, snap.x, snap.z)) continue;
      // Nor beside an enemy squad that stands outside the walls (the guns set up 20 m from
      // three squads before the gate and were cut down).
      if (fieldNear(snap.x, snap.z)) continue;
      // Nor in the reach of shooters under the walls (engineReach).
      if (fieldShot(c, o, snap.x, snap.z)) continue;
      const hit = reached(c, o, snap.x, snap.z);
      const cost = walkCost(o, x, z, snap.x, snap.z) + (hit ? 150 : 0) + k * STAND_TURN - STAND_MORE * reachable(t, snap.x, snap.z, range * STAND_IN_RANGE);
      if (cost < best) {
        best = cost;
        bestReached = hit;
        out.x = snap.x;
        out.z = snap.z;
      }
    }
  }
  // No stand out of the men's reach: the one it has (no walk from one such stand to another).
  if (here && (best === Infinity || bestReached)) {
    out.x = x;
    out.z = z;
    return true;
  }
  return best < Infinity;
}

/** The towers of towerList other than `t` within `r` of (x, z) (standSpot). */
function reachable(t: Building, x: number, z: number, r: number): number {
  let n = 0;
  for (let i = 0; i < towerList.length; i++) {
    const q = towerList[i]!;
    if (q !== t && footprintDistance(q, x, z) <= r) n++;
  }
  return n;
}

/**
 * Engine `sq` to work on `t` from its stand (standSpot). At the stand it is given the
 * structure; else it walks there round the ring, by points on the walk radius ARC_STEP apart about the
 * city's centre (a straight walk would cut through the towers' reach). With no stand at all it is given
 * the structure (it walks up as combat's siege approach has it). True when it works on `t` now.
 */
function goStand(c: Ctx, o: CityInfo, sq: Squad, t: Building): boolean {
  // Combat found a clear firing lane. A new formation move would cancel it.
  if (sq.targetBuilding === t.id && squadCombatOf(sq).stepping && sq.path.length > 0) {
    const end = sq.path[sq.path.length - 1]!;
    noteStand(sq, t, end.x, end.z);
    return attackStructure(c.world, c.st, sq, t.id);
  }
  if (!standSpot(c, o, sq, t, spot)) return attackStructure(c.world, c.st, sq, t.id);
  noteStand(sq, t, spot.x, spot.z);
  const { x, z } = posOf(sq);
  if (dist(x, z, spot.x, spot.z) <= STAND_AT) return attackStructure(c.world, c.st, sq, t.id);
  const a0 = Math.atan2(x - o.cx, z - o.cz);
  const a1 = Math.atan2(spot.x - o.cx, spot.z - o.cz);
  const diff = wrapAngle(a1 - a0);
  if (!busy.includes(sq)) busy.push(sq);
  if (Math.abs(diff) > ARC_STEP * 1.3) {
    const k = Math.floor((Math.abs(diff) - 1e-6) / ARC_STEP);
    const a = a1 - Math.sign(diff) * k * ARC_STEP;
    // Out of the shooters' reach on and under the walls too (engineRadius).
    const r = Math.max(engineRadius(c, o), dist(x, z, o.cx, o.cz));
    const wx = o.cx + Math.sin(a) * r;
    const wz = o.cz + Math.cos(a) * r;
    if (openWaypoint(c, sq, wx, wz)) {
      stanceFor(sq, 'hold');
      moveTo(c.world, c.st, sq, wx, wz, Math.atan2(t.x - wx, t.z - wz));
      return false;
    }
  }
  engineTo(c, o, sq, spot.x, spot.z, Math.atan2(t.x - spot.x, t.z - spot.z));
  return false;
}

/**
 * The seen standing towers over the way in (stormTowers): over the approach to `p` (the
 * gap, else the breach piece: APPROACH_OUT out from its face toward the stage) or its face, or over the
 * square or the middle of the way from `p` to it; whether each is over the approach, how many are, and the
 * approach point.
 */
const towerList: Building[] = [];
const towerOver: boolean[] = [];
let approachTowers = 0;

/** Fill towerList (see there) for the way in through `p` (null: the square only). Returns how many. */
function stormTowers(c: Ctx, o: CityInfo, p: Building | null): number {
  towerList.length = 0;
  towerOver.length = 0;
  approachTowers = 0;
  const b = c.b;
  let gx = o.sqX;
  let gz = o.sqZ;
  let ax = o.sqX;
  let az = o.sqZ;
  if (p !== null && b.stageX === b.stageX) {
    nearestOnFootprint(p, b.stageX, b.stageZ, face);
    gx = face.x;
    gz = face.z;
    ax = face.x + face.nx * APPROACH_OUT;
    az = face.z + face.nz * APPROACH_OUT;
  }
  const mx = (gx + o.sqX) * 0.5;
  const mz = (gz + o.sqZ) * 0.5;
  for (let i = 0; i < o.pieces.length; i++) {
    const t = o.pieces[i]!;
    if (!armedTower(t) || t.state !== 'done') continue;
    const r = structureWeapon(t).range + TOWER_PAD;
    const over = p !== null && ((dist(t.x, t.z, ax, az) <= r && towerCovers(t, o.city, ax, az)) ||
      (dist(t.x, t.z, gx, gz) <= r && towerCovers(t, o.city, gx, gz)));
    if (!over && !(dist(t.x, t.z, o.sqX, o.sqZ) <= r && towerCovers(t, o.city, o.sqX, o.sqZ)) &&
      !(dist(t.x, t.z, mx, mz) <= r && towerCovers(t, o.city, mx, mz))) continue;
    towerList.push(t);
    towerOver.push(over);
    if (over) approachTowers++;
  }
  return towerList.length;
}

/** A tower's expected damage a second on men in its reach (shots a second x damage x accuracy). */
function towerDps(t: Building): number {
  const w = structureWeapon(t);
  const f = TOWER_FIRE[t.fort?.weapon ?? 'arrows'];
  return (f.shots / f.period) * w.damage * w.accuracy;
}

/** Damage a second of tower `t` while suppressed by share `by` (siegeCover.ts). */
const suppressed = (t: Building, by: number): number => towerDps(t) * (1 - TOWER_SLOW * by) * (1 - TOWER_AIM * 0.5 * by);

/** Damage a second of `men` shooters with weapon `w` on the storm. */
const bowsDps = (men: number, w: (typeof RANGED)[keyof typeof RANGED]): number => (men * w.damage * w.accuracy * WALL_HIT * 2) / (w.reloadMin + w.reloadMax);

/**
 * The expected damage a second of the seen enemy shooters on the walls that reach the square
 * (men x damage x accuracy x WALL_HIT / mean reload): in the scenario runs the men on the walls, more than the
 * last towers, cut down the storm in the square.
 */
function wallDps(c: Ctx, o: CityInfo): number {
  let s = 0;
  const men = wallMenOf(c);
  for (const m of men.values()) {
    if (m.city !== o.city.id || dist(m.x, m.z, o.sqX, o.sqZ) > m.w.range * WALL_REACH + TOWER_PAD) continue;
    s += bowsDps(m.men, m.w);
  }
  return s;
}

/** A squad of enemy shooters the army saw on the walls of a city: where, how many men, their weapon and their piece. */
interface WallMen {
  city: number;
  x: number;
  z: number;
  men: number;
  w: (typeof RANGED)[keyof typeof RANGED];
  piece: Building | null;
  at: number;
}
const wallMenBy = new WeakMap<Brain, Map<number, WallMen>>();
const NO_MEN: Map<number, WallMen> = new Map();

/** The men on the walls the army remembers (rememberWallMen), by squad id. */
const wallMenOf = (c: Ctx): Map<number, WallMen> => wallMenBy.get(c.b) ?? NO_MEN;

/**
 * The army remembers the shooters it saw on the city's walls for as long as it has not
 * seen their place empty (the contacts forget a squad 45 s after it was last seen). Seen
 * now on the walls: noted. Not seen now: kept, until the owner sees the spot and they are not there. Runtime
 * only (rebuilt the same by a replay).
 */
function rememberWallMen(c: Ctx, o: CityInfo): void {
  let men = wallMenBy.get(c.b);
  if (men === undefined) {
    men = new Map();
    wallMenBy.set(c.b, men);
  }
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (!e.visible) continue;
    const up = e.sq.type.ranged !== null && wallPhase(e.sq) !== null && wallCity(e.sq) === o.city.id;
    if (!up) {
      men.delete(e.id);
      continue;
    }
    let m = men.get(e.id);
    if (m === undefined) {
      m = { city: o.city.id, x: e.x, z: e.z, men: 0, w: RANGED[e.sq.type.ranged!], piece: null, at: c.time };
      men.set(e.id, m);
    }
    m.city = o.city.id;
    m.x = e.x;
    m.z = e.z;
    m.men = aliveMen(e.sq);
    m.piece = wallPiece(e.sq);
    m.at = c.time;
  }
  for (const [id, m] of men) {
    if (m.at === c.time) continue;
    if (m.city !== o.city.id || m.men <= 0 || (m.piece !== null && m.piece.state === 'razed') || c.world.vision.visible(c.owner, m.x, m.z)) men.delete(id);
  }
}

/** A squad of the city's men the army saw by the city: its city, its strength then, and whether it stood on the walls. */
interface Held {
  city: number;
  strength: number;
  wall: boolean;
}
const heldBy = new WeakMap<Brain, Map<number, Held>>();

/**
 * The army remembers the city owner's fighting squads it saw within the storm's reach
 * of the city (a sally that fell back through its gate, the men in the square) after they go out of
 * sight: they are in the town still. One seen farther out is forgotten (a relief force that walks off), and
 * so is one that died. Runtime only (rebuilt the same by a replay).
 */
function rememberGarrison(c: Ctx, o: CityInfo): void {
  let held = heldBy.get(c.b);
  if (held === undefined) {
    held = new Map();
    heldBy.set(c.b, held);
  }
  const reach = o.wallR + DEFENCE_MARGIN + 20;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (!e.visible || !e.military || e.sq.owner !== o.city.owner) continue;
    if (dist(e.x, e.z, o.cx, o.cz) > reach) {
      held.delete(e.id);
      continue;
    }
    let h = held.get(e.id);
    if (h === undefined) {
      h = { city: o.city.id, strength: 0, wall: false };
      held.set(e.id, h);
    }
    h.city = o.city.id;
    h.strength = e.strength;
    h.wall = onWall(e.sq);
  }
  for (const [id, h] of held) {
    const sq = c.world.getSquad(id);
    if (h.city !== o.city.id || sq === undefined || sq.destroyed || sq.owner !== o.city.owner) held.delete(id);
  }
}

/**
 * The strength of the garrison the army remembers (rememberGarrison), the men on the walls
 * at WALL_MEN_SHARE; with `unseen` only the squads not among its contacts (defence counts those).
 */
function garrisonOf(c: Ctx, o: CityInfo, unseen: boolean): number {
  const held = heldBy.get(c.b);
  if (held === undefined) return 0;
  let s = 0;
  for (const [id, h] of held) {
    if (h.city !== o.city.id) continue;
    if (unseen) {
      let known = false;
      for (let k = 0; k < c.contacts.length && !known; k++) if (c.contacts[k]!.id === id) known = true;
      if (known) continue;
    }
    s += h.strength * (h.wall ? WALL_MEN_SHARE : 1);
  }
  return s;
}

/**
 * The piece under the men on the walls (menOver) engine `sq` clears ("Clearing the walls":
 * they fall when it is razed, wallMen.ts), the shortest walk to a stand (standSpot), or null. The
 * archers do not duel longbows that outrange them, the engines bring the men's wall down.
 */
function menPiece(c: Ctx, o: CityInfo, sq: Squad): Building | null {
  const { x, z } = posOf(sq);
  let best: Building | null = null;
  let bestS = Infinity;
  // The men it remembers on the walls (rememberWallMen), not only those in sight.
  for (const m of wallMenOf(c).values()) {
    if (m.city !== o.city.id || dist(m.x, m.z, o.sqX, o.sqZ) > m.w.range * WALL_REACH + TOWER_PAD) continue;
    const p = m.piece;
    if (p === null || p.state === 'razed' || !o.pieces.includes(p) || !standSpot(c, o, sq, p, spot)) continue;
    const s = walkCost(o, x, z, spot.x, spot.z);
    if (s < bestS) {
      bestS = s;
      best = p;
    }
  }
  return best;
}

/** The HP of the storm group's foot (melee and spears). */
function stormHp(c: Ctx): number {
  let hp = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    if (role === 'melee' || role === 'spear') hp += poolHp(sq);
  }
  return hp;
}

/** True when an engine of the army that shoots walls has a stand for tower `t` (standSpot). */
function breakable(c: Ctx, o: CityInfo, t: Building): boolean {
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (shootsWalls(sq) && standSpot(c, o, sq, t, spot)) return true;
  }
  return false;
}

/**
 * A safety cap on the wait for the towers: true once no piece of the city has taken a
 * hit for STALL_WAIT since the wait began (b.towersAt) or since the last hit.
 */
function stalled(c: Ctx, o: CityInfo): boolean {
  const b = c.b;
  if (b.towersAt !== b.towersAt) b.towersAt = c.time;
  if (c.time - b.towersAt < STALL_WAIT) return false;
  let last = b.towersAt;
  const list = c.world.buildings;
  for (let i = 0; i < list.length; i++) {
    const p = list[i]!;
    if (p.city === o.city.id && isPiece(p) && p.hitAt > last) last = p.hitAt;
  }
  return c.time - last >= STALL_WAIT;
}

/**
 * True when the storm need not wait on towers (fill
 * towerList first, stormTowers): no tower an engine can break (breakable) stands over the approach, and
 * those over the gap and the square would take at most STORM_LOSS of the storm's HP in STORM_EXPOSE s.
 * Also true without engines that shoot walls, and once the wait stalls (stalled).
 */
function towersReady(c: Ctx, o: CityInfo): boolean {
  // An army without engines that break towers weighs every tower too (its foot sap
  // them, footWork).
  const engined = hasWallShooters(c);
  // Part of the ring not seen yet may hide more towers over the square: the engines look first (probes,
  // towerFor), for at most RING_LOOK. No cap on the count of towers (was two): the
  // threat with cover and suppression decides.
  if (engined && ringOpen(c, o) && c.time - c.b.phaseAt < RING_LOOK) return stalled(c, o);
  // An army with no engine to break towers (it had none, or lost its last one) bears less
  // (STORM_BARE): it saps on, raises its ladder or holds.
  // The storm stays under that fire for as long as it fights the garrison in the square: the
  // exposure grows by the garrison's share of the army's strength (garrisonOf).
  const expose = STORM_EXPOSE * (1 + garrisonOf(c, o, false) / Math.max(1, c.strength));
  return stormThreat(c, o, 0) * expose <= (engined ? STORM_LOSS : STORM_BARE) * stormHp(c) || (engined && stalled(c, o));
}

/**
 * The fire a second the storm would be under (towersReady): the towers of towerList (those an
 * engine can break when the army has engines), each at its suppressed rate with its suppression taken as at
 * least `plan`, and the men on the walls for MEN_WAIT from the start of the breach.
 */
function stormThreat(c: Ctx, o: CityInfo, plan: number): number {
  const engined = hasWallShooters(c);
  let threat = 0;
  for (let i = 0; i < towerList.length; i++) {
    const t = towerList[i]!;
    if (engined && !breakable(c, o, t)) continue;
    // Mantlets cover the column on the approach (no more APPROACH_WEIGHT there), and
    // a tower the archers suppress shoots slower and worse (siegeCover.ts).
    threat += suppressed(t, Math.max(plan, towerSuppression(c.world, t)));
  }
  // The men on the walls count for at most MEN_WAIT from the start of the breach (they may climb back up
  // on the next piece for ever).
  if (c.time - c.b.phaseAt < MEN_WAIT) threat += wallDps(c, o);
  return threat;
}

/** This think's cover is the storm volley (stormVolley): every shooter squad volleys a tower (volleyPick). */
let volleyAll = false;
/** The storm volley: the suppression the archers are taken to reach on the towers (2 squads on a tower hold it at 0.6 to 0.8), how long one try lasts (s), and the fewest shooter squads for it. */
const VOLLEY_PLAN = 0.6;
const VOLLEY_MAX = 45;
const VOLLEY_SQUADS = 2;
const VOLLEY_SURE = 0.85;
interface VolleyTry {
  serial: number;
  at: number;
  towers: number;
}
const volleyTries = new WeakMap<Brain, VolleyTry>();

/**
 * True while the archers should go up
 * and volley the towers over the open way in: the storm is not ready, but would be with those towers
 * suppressed to VOLLEY_PLAN. They stand up at their range behind mantlets and shoot (cover, volleyPick), the
 * suppression builds in about 15 s, and the storm goes as soon as the real numbers allow it (towersReady), a
 * tower or two sooner than the engines alone would have it. One try per tower count, VOLLEY_MAX s at most:
 * if the volleys do not do it, the archers go back and the engines break the next tower.
 */
function stormVolley(c: Ctx, o: CityInfo): boolean {
  if (!hasWallShooters(c) || towerList.length === 0) return false;
  let shooters = 0;
  for (let i = 0; i < c.squads.length; i++) if (roleOf(c.squads[i]!) === 'ranged') shooters++;
  if (shooters < VOLLEY_SQUADS) return false;
  const limit = STORM_LOSS * stormHp(c);
  // With VOLLEY_SURE to spare: the real suppression must get the storm there within the try.
  if (stormThreat(c, o, 0) * STORM_EXPOSE <= limit || stormThreat(c, o, VOLLEY_PLAN) * STORM_EXPOSE > limit * VOLLEY_SURE) return false;
  let v = volleyTries.get(c.b);
  if (v === undefined) {
    v = { serial: -1, at: 0, towers: -1 };
    volleyTries.set(c.b, v);
  }
  if (v.serial !== c.b.serial || v.towers !== towerList.length) {
    v.serial = c.b.serial;
    v.towers = towerList.length;
    v.at = c.time;
  }
  return c.time - v.at <= VOLLEY_MAX;
}

/** Seen pieces of the city, standing or razed, and the open ends among them (ringOpen scratch). */
const ringList: Building[] = [];
const openList: Building[] = [];

/** True when pieces `p` and `q` touch (their ends within PIECE_TOUCH, by their longer sides). */
const touching = (p: Building, q: Building): boolean => dist(p.x, p.z, q.x, q.z) - (Math.max(p.w, p.d) + Math.max(q.w, q.d)) * 0.5 <= PIECE_TOUCH;

/**
 * True while part of the
 * ring is unseen: a seen standing piece of the city that no shot has struck yet touches fewer than two
 * seen pieces (standing or razed). Those open ends go into openList for the engines to probe (a struck
 * piece shows what lies beyond it, structureHits: an end still open after a strike is the wall's real
 * end, and counts no more).
 */
function ringOpen(c: Ctx, o: CityInfo): boolean {
  ringList.length = 0;
  openList.length = 0;
  if (o.pieces.length === 0) return false;
  const world = c.world;
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const p = list[i]!;
    if (p.city === o.city.id && isPiece(p) && buildingSeenSafe(world, c.owner, p)) ringList.push(p);
  }
  for (let i = 0; i < o.pieces.length; i++) {
    const p = o.pieces[i]!;
    if (p.integrity < p.maxIntegrity) continue;
    let n = 0;
    for (let j = 0; j < ringList.length && n < 2; j++) if (ringList[j] !== p && touching(p, ringList[j]!)) n++;
    if (n < 2) openList.push(p);
  }
  return openList.length > 0;
}

/** The open end of the ring (openList, ringOpen first) engine `sq` probes: the shortest walk to a stand, or null. */
function probePiece(c: Ctx, o: CityInfo, sq: Squad): Building | null {
  const { x, z } = posOf(sq);
  let best: Building | null = null;
  let bestS = Infinity;
  for (let i = 0; i < openList.length; i++) {
    const p = openList[i]!;
    if (!standSpot(c, o, sq, p, spot)) continue;
    const s = walkCost(o, x, z, spot.x, spot.z);
    if (s < bestS) {
      bestS = s;
      best = p;
    }
  }
  return best;
}

/** TowersReady for the way in through the gap (or the square alone with none). */
function stormReady(c: Ctx, o: CityInfo): boolean {
  stormTowers(c, o, gapOf(c, o));
  return towersReady(c, o);
}

function pressOpening(c: Ctx, gap: Building | null): boolean {
  const b = c.b;
  if (!Number.isFinite(b.openingAt)) b.openingAt = c.time;
  // A ladder only stays open while the crew lives. Exploit it at once. Do not
  // restart a countdown every time artillery finds another target behind the wall.
  if (gap !== null) {
    // The assault phase itself is the commitment. Rechecking distance
    // while the front ranks fight or die sent the second rank back out.
    if (gap.state !== 'razed' || b.phase === 'assault') return true;
    for (const sq of c.squads) {
      // Once torch squads are on the run, keep them going through a hole
      // the battery opened ahead of them. Do not recall them to the guns.
      const charging = sq.order.kind === 'attackBuilding' && c.world.getBuilding(sq.targetBuilding)?.city === gap.city;
      if (isInfantry(sq) && footprintDistance(gap, sq.anchor.x, sq.anchor.z) < (charging ? 40 : COLUMN_GO)) return true;
    }
  }
  return c.time - b.openingAt >= (hasWallShooters(c) ? COVER_WAIT : 5);
}

/**
 * The tower of towerList engine `sq` breaks, or null: the first engine's pick (all on
 * one tower, so a volley breaks it), else its own. The pick: a tower over the approach first, then one
 * already hit (finish it), then the shortest walk to a stand (standSpot). With none and `probe`, an
 * open end of the ring (probePiece) while part of it is unseen.
 */
function towerFor(c: Ctx, o: CityInfo, sq: Squad, probe: boolean): Building | null {
  for (let i = 0; i < c.squads.length; i++) {
    const lead = c.squads[i]!;
    if (!shootsWalls(lead)) continue;
    if (lead === sq) break;
    const t = pickFor(c, o, lead);
    if (t !== null && standSpot(c, o, sq, t, spot)) return t;
    break;
  }
  const t = pickFor(c, o, sq);
  if (t !== null || !probe) return t;
  // With no tower to break and part of the ring unseen: a shot at an open end shows what lies beyond.
  return ringOpen(c, o) ? probePiece(c, o, sq) : null;
}

/**
 * Engine `sq`'s own pick: a tower over the approach first (pickTower), then the wall under
 * the men on the walls who reach the square (menPiece: a squad of bows up there shoots like three towers), then the other towers.
 */
function pickFor(c: Ctx, o: CityInfo, sq: Squad): Building | null {
  const t = towerList.length > 0 ? pickTower(c, o, sq) : null;
  if (t !== null && towerOver[towerList.indexOf(t)] === true) return t;
  return menPiece(c, o, sq) ?? t;
}

/** Engine `sq`'s own pick of towerList (towerFor), or null when it has a stand for none. */
function pickTower(c: Ctx, o: CityInfo, sq: Squad): Building | null {
  const { x, z } = posOf(sq);
  let best: Building | null = null;
  let bestS = Infinity;
  for (let i = 0; i < towerList.length; i++) {
    const t = towerList[i]!;
    if (!standSpot(c, o, sq, t, spot)) continue;
    const d = dist(x, z, spot.x, spot.z);
    let s = walkCost(o, x, z, spot.x, spot.z) + (d > STAND_AT ? STAND_MOVE : 0);
    if (towerOver[i]) s -= 2000;
    if (t.integrity < t.maxIntegrity) s -= 1000;
    if (s < bestS) {
      bestS = s;
      best = t;
    }
  }
  return best;
}

/** True when ram or ladder `sq` is ordered at a standing piece of the city, or its ladder stands. */
function atWork(c: Ctx, o: CityInfo, sq: Squad): boolean {
  if (siegeOf(sq).ladder !== null) return true;
  if (sq.order.kind !== 'attackBuilding' || sq.targetBuilding < 0) return false;
  const t = c.world.getBuilding(sq.targetBuilding);
  return t !== undefined && t.state !== 'razed' && t.city === o.city.id;
}

/** An opening can lead only into the space between two rings. If the square is still
 * disconnected, shoot through that opening at the next visible wall across the approach.
 * Use the actual footprints, since an inner wall can be part of the same fortification.
 */
function nextBarrier(c: Ctx, o: CityInfo, gap: Building): Building | null {
  const nav = c.world.map.nav;
  nav.mover = c.owner;
  const start = nav.cellAt(c.b.stageX, c.b.stageZ);
  const square = nav.cellAt(o.sqX, o.sqZ);
  if (nav.connected(start, square)) {
    nav.mover = -1;
    return null;
  }
  let best: Building | null = null;
  let first = Infinity;
  for (const p of o.pieces) {
    if (p === gap || (p.type !== 'wall' && p.type !== 'gate')) continue;
    const t = segmentEntry(p, 0, gap.x, 0, gap.z, o.cx, 0, o.cz);
    let score = t;
    if (t <= 0) {
      // A tower or joint can lie on the exact line. Prefer the nearest span separating
      // the approach from the square over a second hole in the already opened ring.
      const d = p.d * 0.5 + nav.cell * 2;
      const dx = Math.sin(p.rot) * d, dz = Math.cos(p.rot) * d;
      const a = nav.cellAt(p.x - dx, p.z - dz), b = nav.cellAt(p.x + dx, p.z + dz);
      if (!(nav.connected(start, a) && nav.connected(square, b)) && !(nav.connected(start, b) && nav.connected(square, a))) continue;
      score = 1 + dist(gap.x, gap.z, p.x, p.z);
    }
    if (score < first) {
      first = score;
      best = p;
    }
  }
  nav.mover = -1;
  return best;
}

/**
 * The way in the army has opened, or null: its breach piece razed, else a razed piece of the
 * city it has seen on its side (nearest the stage; a razed gate is open to all), else a piece its ladders stand
 * against. A breach counts even before the square's reachability search has caught up with it.
 */
function gapOf(c: Ctx, o: CityInfo): Building | null {
  if (o.innerBreach !== null) return null;
  const b = c.b;
  const world = c.world;
  const cur = world.getBuilding(b.breachId);
  if (cur !== undefined && cur.state === 'razed' && cur.city === o.city.id && cur.type !== 'tower') return cur;
  const sx = b.stageX === b.stageX ? b.stageX : c.cx;
  const sz = b.stageX === b.stageX ? b.stageZ : c.cz;
  let best: Building | null = null;
  let bestD = Infinity;
  // Only a razed piece on the army's side (no farther from the stage than the city's centre),
  // as gateOf: an old gap on the far side can lie behind a moat or a second ring.
  const side = dist(o.cx, o.cz, sx, sz);
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const p = list[i]!;
    // A fallen tower can still have continuous wall behind it. Count a gap
    // there only when squareReachable actually finds a route through the ring.
    if (p.city !== o.city.id || p.state !== 'razed' || !isPiece(p) || p.type === 'tower' || !buildingSeenSafe(world, c.owner, p)) continue;
    const d = dist(p.x, p.z, sx, sz);
    if (d <= side && d < bestD) {
      bestD = d;
      best = p;
    }
  }
  if (best !== null) return best;
  for (const op of siegeStateOf(world).openings.values()) {
    if (op.owner !== c.owner || op.building.city !== o.city.id) continue;
    const d = dist(op.building.x, op.building.z, sx, sz);
    if (d < bestD) {
      bestD = d;
      best = op.building;
    }
  }
  return best;
}

/** Keep a full capture company, or a majority of the surviving foot, fighting inside after a ladder falls. */
function holdsFoothold(c: Ctx, o: CityInfo): boolean {
  let inside = 0;
  let outside = 0;
  for (const sq of c.squads) {
    if (!isInfantry(sq) || sq.retreating) continue;
    for (const soldier of sq.soldiers) {
      if (!soldier.alive) continue;
      if (inSquare(c.world, o.city, soldier.pos.x, soldier.pos.z)) {
        inside++;
        if (inside >= CAPTURE.fullCompany) return true;
      } else outside++;
    }
  }
  return inside > outside;
}

/** The fastest commandable squad that is not the general or an engine (the scout), or null. */
function fastest(c: Ctx): Squad | null {
  let fast: Squad | null = null;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    if (role === 'general' || role === 'siege' || role === 'gun') continue;
    if (fast === null || sq.type.runSpeed > fast.type.runSpeed) fast = sq;
  }
  return fast;
}

/** True when any squad of the army can shoot at walls. */
function hasWallShooters(c: Ctx): boolean {
  for (let i = 0; i < c.squads.length; i++) if (shootsWalls(c.squads[i]!)) return true;
  return false;
}

/** The squad best left behind as the garrison: infantry nearest the Town Hall. */
function garrisonPick(c: Ctx, o: CityInfo): Squad | null {
  let best: Squad | null = null;
  let bestD = Infinity;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (!isInfantry(sq) || sq.type.special !== null) continue;
    const d = dist(sq.anchor.x, sq.anchor.z, o.cx, o.cz);
    if (d < bestD) {
      bestD = d;
      best = sq;
    }
  }
  return best;
}

/** True while any living soldier of the army is wounded. */
function wounded(c: Ctx): boolean {
  // A squad's HP pool below its living men's full HP (combat/health.ts).
  for (let i = 0; i < c.members.length; i++) if (isHurt(c.members[i]!)) return true;
  return false;
}

/**
 * Hold the near side of the hall. Crossing the whole square walks the
 * attackers back into reach of the far towers the battery left intact.
 */
function capturePosition(c: Ctx, o: CityInfo): void {
  if (!Number.isFinite(c.b.stageX) || o.pieces.length === 0) return;
  const a = Math.atan2(c.b.stageX - o.cx, c.b.stageZ - o.cz);
  for (let k = 0; k <= 6; k++) {
    const f = a + Math.ceil(k / 2) * Math.PI / 6 * (k % 2 === 0 ? -1 : 1);
    const x = o.cx + Math.sin(f) * 10;
    const z = o.cz + Math.cos(f) * 10;
    if (!c.world.map.nav.isWalkable(x, z) || !inSquare(c.world, o.city, x, z)) continue;
    o.sqX = x;
    o.sqZ = z;
    return;
  }
}

/**
 * Infantry into the square, close around its most interior point (soldiers within the square radius
 * of the Town Hall fill the bar); the others a little farther out. Squads this think's fight sent at a
 * defender keep at it (`fighting`). Returns the infantry squads of the army.
 */
function takeSquare(c: Ctx, o: CityInfo, fighting: boolean): number {
  let inf = 0;
  for (let i = 0; i < c.squads.length; i++) if (isInfantry(c.squads[i]!)) inf++;
  const spread = o.pieces.length > 0 ? 4 : SQUARE_IN;
  const others = c.squads.length - inf;
  let k = 0;
  let m = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    if (role === 'siege' || role === 'gun') continue;
    if (role === 'general') {
      // The general never goes into the square: he follows the infantry in from behind, on the side
      // the army came in, never nearer the square than they are.
      const b = c.b;
      const fx = b.stageX === b.stageX ? b.stageX : c.cx;
      const fz = b.stageX === b.stageX ? b.stageZ : c.cz;
      const d = Math.max(1, dist(fx, fz, o.sqX, o.sqZ));
      let foot = 0;
      let n = 0;
      for (let j = 0; j < c.squads.length; j++) {
        const q = c.squads[j]!;
        if (!isInfantry(q)) continue;
        foot += dist(q.anchor.x, q.anchor.z, o.sqX, o.sqZ);
        n++;
      }
      const back = Math.min(d, Math.max(GENERAL_BACK, n > 0 ? foot / n + GENERAL_GAP : GENERAL_BACK));
      const gx = o.sqX + ((fx - o.sqX) / d) * back;
      const gz = o.sqZ + ((fz - o.sqZ) / d) * back;
      stanceFor(sq, 'hold');
      moveTo(c.world, c.st, sq, gx, gz, Math.atan2(o.sqX - gx, o.sqZ - gz));
      continue;
    }
    const foot = isInfantry(sq);
    const a = foot ? (k++ / Math.max(1, inf)) * Math.PI * 2 : ((m++ + 0.5) / Math.max(1, others)) * Math.PI * 2;
    const r = foot ? (inf > 1 ? spread : 0) : SQUARE_OUT;
    const x = o.sqX + Math.sin(a) * r;
    const z = o.sqZ + Math.cos(a) * r;
    // Keep the order issued by burnAt this turn. Once the hall breaks, fill the square as usual.
    if (sq.order.kind === 'attackBuilding' && sq.targetBuilding === o.city.townHall && wasTold(sq)) continue;
    if (fighting) {
      const rec = recOf(c.st, sq);
      if (rec.kind === 'attack' && isTarget(rec.target)) continue;
    }
    stanceFor(sq, foot ? 'square' : 'hold');
    moveTo(c.world, c.st, sq, x, z, Math.atan2(x - o.cx, z - o.cz));
  }
  return inf;
}

/**
 * One think of Conquer City on `city`. Returns true when the conquest is over (taken, destroyed, or
 * lost to someone else) and healed; `step` is the chain's "(2 of 3)" text, or ''.
 */
export function conquerCity(c: Ctx, city: City | undefined, step: string): boolean {
  // Squads a small field threat took off the siege this think (detach) are out of c.squads
  // while the order thinks, and back in it after.
  detached.length = 0;
  danger.length = 0;
  outs.length = 0;
  busy.length = 0;
  reserveBattery(c);
  // Per-think scratch starts the same for every army and world (no carry-over from another army's think: a
  // test's result must not hang on the order the tests ran in).
  helpList.length = 0;
  coverNeed = true;
  volleyAll = false;
  workOutside = false;
  ladderPiece = null;
  guard = null;
  clearing = false;
  whole.length = 0;
  // A landing holds one squad in place. Never send its bearers off on a
  // rally, a sally or a move into the square before the others get through.
  let held = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    whole.push(sq);
    if (city !== undefined && !city.ruined && siegeOf(sq).ladder?.building.city === city.id && !allied(c.world, c.owner, city.owner)) held++;
    else c.squads[i - held] = sq;
  }
  c.squads.length -= held;
  const done = conquerThink(c, city, step);
  if (held > 0 || detached.length > 0) {
    c.squads.length = 0;
    for (let i = 0; i < whole.length; i++) c.squads.push(whole[i]!);
  }
  if (!done && city !== undefined) holdPursuit(c, city);
  dropPavises(c);
  return done;
}

/** One think of Conquer City (conquerCity). */
function conquerThink(c: Ctx, city: City | undefined, step: string): boolean {
  const b = c.b;
  const world = c.world;
  if (city === undefined) {
    c.army.label = 'Unknown city';
    return true;
  }
  if (b.city !== city.id) {
    b.city = city.id;
    setPhase(b, 'scout', c.time);
    b.reachVersion = -1;
    b.stageX = Number.NaN;
    b.towersAt = Number.NaN;
    b.openingAt = Number.NaN;
    b.storm = false;
    b.breachId = -1;
    b.wallCommitted = false;
    b.stormAt = Number.NaN;
    b.baseX = Number.NaN;
    b.baseZ = Number.NaN;
    clearMarch(b);
  }
  const name = city.name + step;
  const o = cityInfo(world, c.owner, city);
  if (city.ruined) {
    c.army.label = `${city.name} destroyed`;
    c.army.path.length = 0;
    return true;
  }
  if (allied(world, c.owner, city.owner) && (attacking(b.phase) || b.phase === 'capture')) setPhase(b, city.owner === c.owner ? 'garrison' : 'done', c.time);
  if (o.pieces.length && (b.phase === 'stage' || b.phase === 'breach' || b.phase === 'assault' || b.phase === 'capture')) {
    const gap = gapOf(c, o);
    if (gap) o.innerBreach = nextBarrier(c, o, gap);
    // Fog can hide the second ring until the column has already started through the first.
    if (o.innerBreach && (b.phase === 'assault' || b.phase === 'capture') && !holdsFoothold(c, o)) {
      setPhase(b, 'breach', c.time);
      b.storm = false;
      b.openingAt = b.stormAt = Number.NaN;
    }
  }
  // Defenders that come out onto the field (and enemies on top of the army) are met in the open
  // first, in every phase before the square (a storm under way fights on: storm()).
  if (b.phase === 'stage' || b.phase === 'breach' || b.phase === 'assault') {
    rememberWallMen(c, o);
    rememberGarrison(c, o);
    // Stop looking for new wall sections even if a fight at the gate keeps
    // interrupting staging. The charge goes straight through.
    if (!b.storm && gapOf(c, o)?.state === 'razed') {
      setPhase(b, 'assault', c.time);
      b.storm = true;
      b.stormAt = c.time;
      b.towersAt = Number.NaN;
    }
  }
  // A town with no wall in sight and a field force by it: whoever scouted comes back to the body, the army marches on
  // as one and fights the field battle first (openField). No squad is sent at what it meets on the way.
  const field = attacking(b.phase) && !b.storm && o.pieces.length === 0 && !rallyRunning(b) && fieldBattle(c, o);
  if (field) {
    if (b.phase === 'scout') setPhase(b, 'approach', c.time);
    if (b.phase !== 'assault') recallScouts(c, o);
    if (openField(c, o, name)) return false;
  }
  // Bring cover up with the infantry when a picket screens the walls.
  if (b.phase === 'approach' && o.pieces.length > 0 &&
      c.contacts.some((e) => e.military && wallPhase(e.sq) === null && outsideRing(o, e.x, e.z))) mantlets(c, o);
  // A scout on foot should report a defensive line before starting a
  // fight, while the rest of the army is still on the road.
  if (b.phase === 'scout' && fastest(c)?.type.mount === 'none' &&
      c.contacts.some((e) => e.visible && e.military && wallPhase(e.sq) === null && dist(e.x, e.z, o.cx, o.cz) <= cityCover(o))) {
    setPhase(b, 'approach', c.time);
  } else if (!field && attacking(b.phase) && !b.storm && !rallyRunning(b) && sally(c, o, name)) return false;
  // The stage point: on the army's side when there is none yet (a field battle can go straight on into the town) or it
  // is still on the way; later on its own side but farther out, when towers seen only on arrival reach it.
  if ((b.phase === 'approach' || b.phase === 'stage' || b.phase === 'breach' || b.phase === 'assault') &&
      !(dist(b.stageX, b.stageZ, o.cx, o.cz) >= safeRadius(o) - STAGE_OUT + 2)) {
    const own = b.phase !== 'approach' && b.stageX === b.stageX;
    stagePoint(world, c.owner, o, own ? b.stageX : c.cx, own ? b.stageZ : c.cz, stage);
    b.stageX = stage.x;
    b.stageZ = stage.z;
  }
  switch (b.phase) {
    case 'scout': {
      // Known: the Town Hall or a piece of its walls has been seen.
      if ((o.hall !== null && buildingSeenSafe(world, c.owner, o.hall)) || o.pieces.length > 0) {
        setPhase(b, 'approach', c.time);
        return conquerThink(c, city, step);
      }
      // Nothing known: the fastest squad (never the general or an engine) rides ahead; the army
      // follows to a safe distance at a brisk march.
      const fast = fastest(c);
      // A scout under fire turns back instead of riding on into the city alone.
      if (fast !== null && hurt(c, fast)) {
        setPhase(b, 'approach', c.time);
        return conquerThink(c, city, step);
      }
      if (fast === null) {
        setPhase(b, 'approach', c.time);
        return conquerThink(c, city, step);
      }
      moveTo(world, c.st, fast, o.cx, o.cz, Number.NaN);
      // The others wait at a safe distance on their side, a point fixed when scouting began.
      if (b.baseX !== b.baseX) {
        const a = Math.atan2(c.cx - o.cx, c.cz - o.cz);
        b.baseX = o.cx + Math.sin(a) * SCOUT_WAIT;
        b.baseZ = o.cz + Math.cos(a) * SCOUT_WAIT;
      }
      const i = c.squads.indexOf(fast);
      c.squads.splice(i, 1);
      stances(c, 'march');
      marchTo(c, b.baseX, b.baseZ, marchOpts(c, b.baseX, b.baseZ, false, Number.NaN, true));
      c.squads.splice(i, 0, fast);
      c.army.label = `Scouting ${name}`;
      return false;
    }
    case 'approach': {
      // A brisk march (no gathering first): the foot keep a quick pace, the engines catch up at the stage.
      stances(c, 'march');
      const ms = marchTo(c, b.stageX, b.stageZ, marchOpts(c, b.stageX, b.stageZ, false, toward(o, b.stageX, b.stageZ), true));
      if (ms === 'arrived') setPhase(b, 'stage', c.time);
      else {
        c.army.label = ms === 'wait' ? 'Planning route' : `Marching to ${name}`;
        return false;
      }
      return conquerThink(c, city, step);
    }
    case 'stage': {
      if (stageSiegeCamp(c, o)) return false;
      // An open city (or a way in already open): straight to the storm.
      if (gapOf(c, o) !== null || (!blocksColumn(c, o) && squareReachable(world, c.st, b, c.owner, o, b.stageX, b.stageZ))) {
        setPhase(b, 'assault', c.time);
        return conquerThink(c, city, step);
      }
      // The guns go straight to the stand for their first tower (a gun that forms up first sets up twice). The foot
      // form up for at most STAGE_FORM; late engines go to their work from wherever they are when they come up.
      if (c.time - b.phaseAt < STAGE_FORM) {
        stageGuns(c, o);
        formStage(c, o);
        if (!standing(c)) {
          c.army.label = 'Forming up';
          return false;
        }
      }
      setPhase(b, 'breach', c.time);
      return conquerThink(c, city, step);
    }
    case 'breach': {
      // The first piece down (or a ladder up) is the moment to storm. Once the
      // engines have broken the towers and the archers stand on their spots. The storm
      // goes once the way in is open and the towers over it are down (towersReady), not on a timer; the men
      // on the walls hold nothing up (the archers shoot them).
      const piece = breachTarget(c, o);
      const gap = gapOf(c, o);
      stormTowers(c, o, gap ?? piece);
      // A narrow path round a fallen tower can technically reach the square
      // but leaves the gate intact. Let troops already attacking finish it.
      const finishWall = c.time - b.phaseAt < BOMBARD_FIRST + 40;
      const open = gap !== null || (!finishWall && squareReachable(world, c.st, b, c.owner, o, b.stageX, b.stageZ));
      if (!open) b.openingAt = Number.NaN;
      if (open && (pressOpening(c, gap) || (towersReady(c, o) && !coverWalking(c, o, gap ?? piece)))) {
        setPhase(b, 'assault', c.time);
        // The wait on the towers over the square starts afresh (a safety cap only: stalled).
        b.towersAt = Number.NaN;
        return conquerThink(c, city, step);
      }
      breach(c, o);
      return false;
    }
    case 'assault': {
      // A ladder can fall behind the column. Losing the route from the stage mustn't recall it from the square.
      if (gapOf(c, o) === null && !squareReachable(world, c.st, b, c.owner, o, b.stageX, b.stageZ) && !holdsFoothold(c, o)) {
        setPhase(b, 'breach', c.time);
        b.storm = false;
        b.openingAt = Number.NaN;
        b.stormAt = Number.NaN;
        breach(c, o);
        return false;
      }
      // Our broken Town Hall countdown runs: go and hold by the hall now.
      if (hallInfo(world, city, hall) && hall.by === c.owner) {
        setPhase(b, 'capture', c.time);
        return conquerThink(c, city, step);
      }
      // A slow and safe general lets the engines bring down the towers over the square first; the
      // archers keep shooting from their line meanwhile, the rest wait out of reach. Not once the storm is under way. The same
      // rule as the breach's (towersReady), so the two waits never add up.
      if (!b.storm && c.doc.waitForBreach && !pressOpening(c, gapOf(c, o)) && !stormReady(c, o)) {
        // Mantlets for all outside the ring. The foot wait out of reach (sent to the
        // towers over an open way in, they walked through it to the towers' inner faces, into the town's fire).
        mantlets(c, o);
        engines(c, o, true);
        // The foot serve the engines meanwhile (battery), the riders watch the rear.
        guard = null;
        coverNeed = false;
        const helpers = battery(c, o, true);
        const shooters = cover(c, o, coverPoint(c, o));
        restOf(c, shooters);
        for (let i = rest.length - 1; i >= 0; i--) if (helpers.includes(rest[i]!)) rest.splice(i, 1);
        withSquads(c, rest, () => waitAtStage(c, o));
        stormTowers(c, o, gapOf(c, o));
        c.army.label = towersLabel();
        return false;
      }
      // Protect a battery from a sally. Without one, fight the gate guards
      // as part of the storm so a guard crossing the ring cannot reset it.
      if (!b.storm && hasWallShooters(c) && clearField(c, o, name)) return false;
      // The way in is open: the general's rally before the storm (rally.ts), for the storm group.
      if (!(b.storm && c.army.order.kind === 'siege') && !laddersUp(c) && stormRally(c, o)) return false;
      beginFight();
      const reach = o.wallR + DEFENCE_MARGIN + 20;
      const enemy = addDefenders(c, o, reach);
      if (targetCount() > 0 && enemy > 0) {
        if (!b.storm) b.stormAt = c.time;
        b.storm = true;
        storm(c, o, reach);
        c.army.label = `Storming ${name}`;
        writeLine(c.army, b, c.cx, c.cz, o.sqX, o.sqZ);
        return false;
      }
      setPhase(b, 'capture', c.time);
      return conquerThink(c, city, step);
    }
    case 'capture': {
      if (o.pieces.length > 0) mantlets(c, o);
      capturePosition(c, o);
      beginFight();
      const enemy = addDefenders(c, o, CAPTURE.squareRadius + 30);
      const party = assaultParty(c, o, enemy > 0);
      // Our broken Town Hall countdown runs: hold by the hall, whatever the towers do.
      const ours = hallInfo(world, city, hall) && hall.by === c.owner;
      // No backing out to wait for towers once in the square: the engines keep on them from where they stand.
      // A capital needs its hall breached first. Keep a committed assault moving through the gap
      // alongside the engines. Sending the foot back to the staging line here undoes the advance.
      if (city.capital && !hallBreached(world, city) && !party) {
        const n = engines(c, o);
        const burners = burnAt(c, city.townHall);
        takeSquare(c, o, false);
        c.army.label = n > 0 ? 'Breaching the hall' : burners > 0 ? 'Burning the hall' :
          !c.members.some(isInfantry) ? 'Needs infantry to capture' : 'Needs siege to breach the hall';
        return false;
      }
      engines(c, o);
      placesSupport();
      const fighting = targetCount() > 0 && fight(c, Number.NaN, Number.NaN, Infinity, true) > 0;
      const inf = takeSquare(c, o, fighting);
      writeLine(c.army, b, c.cx, c.cz, o.cx, o.cz);
      if (party) c.army.label = 'Burning the hall';
      else if (inf === 0) c.army.label = 'Needs infantry to capture';
      else if (targetCount() > 0) c.army.label = 'Clearing the square';
      else if (city.capturer === c.owner && city.capture > 0) c.army.label = `Capturing ${Math.round(city.capture * 100)}%`;
      // It stays "Clearing" until the bar moves, whatever enemy comes and goes meanwhile.
      else if (c.army.label !== 'Clearing the square') c.army.label = `Taking ${name}`;
      if (ours) c.army.label = `Taking ${name} in ${Math.max(0, Math.ceil(hall.left - 1e-9))} s`;
      return false;
    }
    case 'garrison': {
      // Leave one squad behind as the garrison (not the last one), then heal.
      if (c.members.length > 1) {
        const g = garrisonPick(c, o);
        if (g !== null) {
          leaveArmy(world, g);
          stanceFor(g, 'hold');
          const i = c.squads.indexOf(g);
          if (i >= 0) c.squads.splice(i, 1);
        }
      }
      b.healAt = c.time;
      setPhase(b, 'heal', c.time);
      return conquerThink(c, city, step);
    }
    case 'heal': {
      guardSquare(c, o, Math.max(city.radius, o.wallR + 30));
      c.army.label = 'Healing';
      if (!wounded(c) || c.time - b.healAt >= HEAL_MAX) setPhase(b, 'done', c.time);
      return false;
    }
    default:
      return true;
  }
}

// ---- Phases ----

/**
 * A sally: visible enemies outside the walls near the army (in the march: CLOSE of any squad; at the
 * stage and the walls: beyond SALLY_WALL of the walls, within SALLY_NEAR of a squad) are fought in the
 * open. On the march the engines wait behind the line meanwhile. At the
 * walls the spears' brace line meets the sally and a player-ordered battery keeps at its piece.
 * True when the army turned on a sally this think.
 */
function sally(c: Ctx, o: CityInfo, name: string): boolean {
  const marching = c.b.phase === 'scout' || c.b.phase === 'approach';
  // At the walls of a walled city the army meets a field force as a line, out of the
  // walls' reach (fieldThreat).
  if (!marching && o.pieces.length > 0) return fieldThreat(c, o, name);
  const wallOut = marching ? 4 : SALLY_WALL;
  // Enemies under the cover of the towers and the men on the walls are the walls' own too:
  // the army does not go at them there (it marched into three squads before a gate, under nine towers).
  // On the march the ring is known in part at most: enemies within the reach it is taken to have (cityCover)
  // are left to the siege too (the scout saw them, the line formed, the scout came back, and so on for ever).
  const cover = marching ? cityCover(o) : 0;
  // A scout that was hit turns back (the scout case below): the army does not stand and fight for it by the walls.
  if (c.b.phase === 'scout') {
    const fast = fastest(c);
    if (fast !== null && hurt(c, fast)) return false;
  }
  const skip = (e: Contact): boolean => byWalls(o, e, wallOut) || underCover(c, o, e.x, e.z) || dist(e.x, e.z, o.cx, o.cz) <= cover;
  beginFight();
  let s = addCloseOutside(c, o, marching ? CLOSE : SALLY_NEAR, wallOut, cover);
  if (marching) {
    // On the march the squads that are hit (or have an enemy at their side) stop
    // and fight back, a short leash from the route; the rest wait; the march goes on once it is quiet.
    // An army met in the open (a sally, a relief army)
    // is met in line; defenders by their walls are no field army.
    if (meetInLine(c, s > 0, skip)) return true;
    // A force near any squad of the column (the engines behind
    // it too) is fought by the whole army, not by the squads next to it on a short leash.
    if (meetThreat(c, skip, `Fighting near ${name}`)) return true;
    s += addThreats(c, skip);
    if (s <= 0 || fightBack(c) === 0) return false;
    escortEngines(c);
  } else {
    if (s <= 0) return false;
    fight(c, Number.NaN, Number.NaN, Infinity, true);
  }
  if (c.b.stageX === c.b.stageX) {
    waitPoint(c, o, wait);
    for (let i = 0; i < c.squads.length; i++) {
      const sq = c.squads[i]!;
      if (!isEngine(sq) || (!marching && !shouldWithdraw(c, sq))) continue;
      if (marching && shootsWalls(sq) && wasTold(sq)) continue;
      stanceFor(sq, 'hold');
      moveTo(c.world, c.st, sq, wait.x, wait.z, toward(o, wait.x, wait.z));
    }
  }
  c.army.label = `Fighting near ${name}`;
  return true;
}

// ---- A town with no walls and its field force ----

/** An open town's field force: enemy military squads seen within OPEN_SEE of its centre, or OPEN_WATCH of a squad of the army (m); those within OPEN_TOWN of the centre are the storm's business. */
const OPEN_SEE = 150;
const OPEN_WATCH = 70;
const OPEN_TOWN = 30;
/** A field force is one of OPEN_FORCE squads or more, or of OPEN_SHARE of the army's strength. */
const OPEN_FORCE = 2;
const OPEN_SHARE = 0.2;
/** The army forms its line once the nearest of them is this near its body (m), waits OPEN_WAIT s at most for its stragglers, and goes in at once when one comes within OPEN_GO (m). */
const OPEN_MUSTER = 85;
const OPEN_WAIT = 10;
const OPEN_GO = 45;
/** The line goes at squads this near its body, and at any nearer the town than itself (m); it never follows one farther from the town than OPEN_LEASH beyond where it stands. */
const OPEN_REACH = 60;
const OPEN_LEASH = 15;
/** A squad the fight has nothing for does not walk back more than this to close up (m). */
const OPEN_BACK = 6;
/** With nobody in a melee for this long the field fight is over and the army goes for the square (s). */
const OPEN_FIGHT = 25;
/** ...as it is with nobody out there in sight for this long (s). */
const OPEN_LOST = 5;
/** An army this near the town after the field fight goes straight in (m), else it marches on. */
const OPEN_IN = 130;

/** One army's field battle at an open town (per brain, runtime only: the brain is not saved, saves replay the commands). */
interface Open {
  serial: number;
  city: number;
  /** The line's place and facing, and when it was laid out (NaN: not yet). */
  x: number;
  z: number;
  f: number;
  at: number;
  /** When the line went in, or last fought hand to hand (NaN: not yet). */
  goAt: number;
  /** The line has stood, or its time was up. */
  formed: boolean;
  /** An enemy in the open was last in sight. */
  seenAt: number;
  /** The field fight is over: the rest is the storm's. */
  done: boolean;
}
const opens = new WeakMap<Brain, Open>();
const openFoes: Contact[] = [];
/** Riders this far ahead of the body come back to it when a field force is out (m). */
const SCOUT_LEAD = 25;
/** ...or wait for it where they are, with no enemy squad known within this (m). */
const SCOUT_SAFE = 75;

/** The field battle is over: near the town the army goes straight in, else it marches on. False: the order goes on. */
function endField(c: Ctx, st: Open, out: number): false {
  st.done = true;
  if (out <= OPEN_IN) setPhase(c.b, 'assault', c.time);
  return false;
}

/** Run `fn` for the army without its engines: they walk on behind the line at their own pace. */
function withoutEngines<T>(c: Ctx, fn: () => T): T {
  return withPart(c, c.squads.filter((sq) => !isEngine(sq)), fn);
}

/** True while this order has a field battle to fight at the town: its line is on the way, or a field force was seen (openField). */
function fieldBattle(c: Ctx, o: CityInfo): boolean {
  const b = c.b;
  const st = opens.get(b);
  if (st === undefined || st.serial !== b.serial || st.city !== b.city) return fieldForce(c, o);
  return !st.done && (st.formed || fieldForce(c, o));
}

/** True when a field force (OPEN_FORCE squads, or OPEN_SHARE of the army's strength) was seen lately within OPEN_SEE of the town. */
function fieldForce(c: Ctx, o: CityInfo): boolean {
  let n = 0;
  let s = 0;
  for (const e of c.contacts) {
    if (!e.military || e.sq.retreating || e.sq.garrison >= 0 || dist(e.x, e.z, o.cx, o.cz) > OPEN_SEE) continue;
    n++;
    s += e.strength;
  }
  return n >= OPEN_FORCE || (n > 0 && s >= c.strength * OPEN_SHARE);
}

/**
 * Riders, or whoever scouted, that are SCOUT_LEAD ahead of the army's body come back to it at once, out of a melee too,
 * and take no other order this think.
 */
function recallScouts(c: Ctx, o: CityInfo): void {
  const fast = fastest(c);
  let x = 0;
  let z = 0;
  let n = 0;
  for (const sq of c.squads) {
    if (sq === fast || isEngine(sq) || roleOf(sq) === 'cavalry' || roleOf(sq) === 'general' || roleOf(sq) === 'support') continue;
    x += sq.anchor.x;
    z += sq.anchor.z;
    n++;
  }
  if (n === 0) return;
  x /= n;
  z /= n;
  const lead = dist(x, z, o.cx, o.cz) - SCOUT_LEAD;
  for (let i = c.squads.length - 1; i >= 0; i--) {
    const sq = c.squads[i]!;
    if ((sq !== fast && roleOf(sq) !== 'cavalry') || dist(sq.anchor.x, sq.anchor.z, o.cx, o.cz) > lead) continue;
    stanceFor(sq, 'hold');
    // Nobody near it: it waits where it is for the others to come up.
    const alone = !sq.engaged && !c.contacts.some((e) => e.military && !e.sq.retreating && dist(e.x, e.z, sq.anchor.x, sq.anchor.z) < SCOUT_SAFE);
    if (alone) halt(c.world, c.st, sq);
    else moveTo(c.world, c.st, sq, x, z, toward(o, x, z), true);
    c.squads.splice(i, 1);
    detached.push(sq);
  }
}

/**
 * A town with no walls and a field force by it: the army forms ONE battle line where it stands (deploy.ts
 * formLine), goes in together at whoever is out there, and then on into the square. It never steps back to dress a
 * line again, never walks after enemies it only remembers, and never follows one away from the town. True when the think
 * was spent; false when the order goes on.
 */
function openField(c: Ctx, o: CityInfo, name: string): boolean {
  const b = c.b;
  let st = opens.get(b);
  if (st === undefined || st.serial !== b.serial || st.city !== b.city) {
    st = { serial: b.serial, city: b.city, x: 0, z: 0, f: 0, at: Number.NaN, goAt: Number.NaN, formed: false, seenAt: c.time, done: false };
    opens.set(b, st);
  }
  if (st.done) return false;
  // The army's body: its foot and shooters (riders scout ahead, engines trail).
  hands.length = 0;
  let bx = 0;
  let bz = 0;
  let melee = false;
  for (const sq of c.squads) {
    const role = roleOf(sq);
    if (role !== 'melee' && role !== 'spear' && role !== 'ranged') continue;
    hands.push(sq);
    bx += sq.anchor.x;
    bz += sq.anchor.z;
    if (sq.engaged) melee = true;
  }
  if (hands.length === 0) return false;
  bx /= hands.length;
  bz /= hands.length;
  const out = dist(bx, bz, o.cx, o.cz);
  // The field force (those the scouts saw count until the army has gone in), and the nearest of it.
  openFoes.length = 0;
  let strength = 0;
  let count = 0;
  let gap = Infinity;
  let nx = 0;
  let nz = 0;
  for (const e of c.contacts) {
    if (!e.military || e.sq.retreating || e.sq.garrison >= 0) continue;
    const town = dist(e.x, e.z, o.cx, o.cz);
    if (town <= OPEN_TOWN) continue;
    let d = Infinity;
    for (const sq of hands) d = Math.min(d, dist(sq.anchor.x, sq.anchor.z, e.x, e.z));
    if (d > OPEN_WATCH && town > OPEN_SEE) continue;
    if (e.visible && (d <= OPEN_REACH || town <= out)) openFoes.push(e);
    count++;
    strength += e.strength;
    if (d < gap) {
      gap = d;
      nx = e.x;
      nz = e.z;
    }
  }
  if (st.at !== st.at) {
    if ((count < OPEN_FORCE && strength < c.strength * OPEN_SHARE) || (!melee && gap > OPEN_MUSTER)) return false;
    st.f = Math.atan2(nx - bx, nz - bz);
    st.x = bx + Math.sin(st.f) * 8;
    st.z = bz + Math.cos(st.f) * 8;
    st.at = c.time;
    clearMarch(b);
  }
  if (st.goAt !== st.goAt) {
    // First the line, then on in it until somebody is in sight and the town is known to be open.
    if (!st.formed && !melee && gap > OPEN_GO && c.time - st.at < OPEN_WAIT && !withoutEngines(c, () => formLine(c, st.x, st.z, st.f))) {
      c.army.path.length = 0;
      c.army.label = `Forming a line near ${name}`;
      return true;
    }
    st.formed = true;
    if (openFoes.length === 0 || (gap > OPEN_GO && (o.hall === null || !buildingSeenSafe(c.world, c.owner, o.hall)))) {
      if (gap === Infinity && out <= OPEN_GO) return endField(c, st, out);
      withoutEngines(c, () => advanceLine(c, o.cx, o.cz));
      c.army.path.length = 0;
      c.army.label = `Advancing on ${name}`;
      return true;
    }
    st.goAt = c.time;
  }
  c.army.path.length = 0;
  // Nobody in sight for a while: they are gone, on to the town.
  if (openFoes.length > 0) st.seenAt = c.time;
  else if (c.time - st.seenAt > OPEN_LOST) return endField(c, st, out);
  else {
    withoutEngines(c, () => advanceLine(c, o.cx, o.cz));
    c.army.label = `Fighting near ${name}`;
    return true;
  }
  if (melee) st.goAt = c.time;
  if (c.time - st.goAt > OPEN_FIGHT) return endField(c, st, out);
  beginFight();
  for (const e of openFoes) addTarget(e);
  if (releaseLine(c, o.cx, o.cz, out + OPEN_LEASH) === 0 && !melee) return false;
  // Whoever the fight left with nothing closes up behind it.
  lineSlots(c.squads, bx, bz, st.f);
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (wasSent(sq) || wasTold(sq) || sq.engaged) continue;
    stanceFor(sq, 'hold');
    // Nobody ahead of the others walks back to them: it waits where it stands.
    if (dist(slotX[i]!, slotZ[i]!, o.cx, o.cz) > dist(sq.anchor.x, sq.anchor.z, o.cx, o.cz) + OPEN_BACK) halt(c.world, c.st, sq);
    else moveTo(c.world, c.st, sq, slotX[i]!, slotZ[i]!, st.f);
  }
  c.army.label = `Fighting near ${name}`;
  return true;
}

// ---- Attacks on the besieging army ----

/** A field enemy (military, seen, outside the ring, not on the walls) within this of the guard point, or FIELD_NEAR of a squad, is the army's business (m). */
const FIELD_SEE = 110;
const FIELD_NEAR = 60;
/** A field force of less than this share of the army's strength is met by a detachment... */
const FIELD_SMALL = 0.15;
/** ...of at least this many times its strength (riders and free squads first); more than FIELD_ALL of the army's squads: all hands. */
const FIELD_DETACH = 2;
const FIELD_ALL = 0.6;
/** The line forms this far before the guard point (the engines, else the wait point) toward the threat (m). */
const FIELD_AHEAD = 22;
/** The line goes in once a field enemy out of cover is this near one of its squads (m), or FIELD_HOLD s after it formed. */
const FIELD_GO = 45;
const FIELD_HOLD = 8;
/** A line that stands is laid out again only for a threat that moved its place by this much (m) or its facing by FIELD_TURN. */
const FIELD_SHIFT = 25;
const FIELD_TURN = Math.PI / 3;
/** An enemy under the walls' cover within this of a squad is on top of it (m): that squad and those within FIELD_HELP of the enemy fight it there. */
const FIELD_ON = 14;
const FIELD_HELP = 28;
/** A line squad may go at an enemy under cover that came within this of a squad of the line (m). */
const FIELD_MELEE = 20;
/**
 * An enemy under cover counts as out of it (the army goes at him) when the cover's fire where he stands
 * (coverDps) for FIELD_FIGHT s takes no more than FIELD_LOSS of the HP of the army's foot.
 */
const FIELD_FIGHT = 30;
const FIELD_LOSS = 0.12;
/** In a field fight an engine with enemy melee within this of it rolls behind the line (m; ENGINE_SAFE at other times). */
const ENGINE_ALERT = 20;
/** No foot, ram or ladder works at a piece within this of an enemy hand-to-hand squad standing outside the walls (m). */
const WORK_DANGER = 40;

/** One army's line against a field threat (per brain, runtime only: the brain is not saved, saves replay the commands). */
interface Field {
  serial: number;
  on: boolean;
  x: number;
  z: number;
  f: number;
  /** When the line was laid out, and when it stood formed (NaN: not yet). */
  at: number;
  formedAt: number;
}
const fields = new WeakMap<Brain, Field>();

/** Squads a detachment took off the siege this think, the army's squads before that, and the field enemies under the walls' cover this think (conquerCity clears them). */
const detached: Squad[] = [];
const whole: Squad[] = [];
const danger: Contact[] = [];
/** Field enemies out of the walls' cover, and those under it on top of a squad of the army (fieldEnemies). */
const outs: Contact[] = [];
const onTop: Contact[] = [];
const hands: Squad[] = [];
const gp: Vec2 = { x: 0, z: 0 };

/**
 * True when (x, z) lies under the cover of the city: in the range of a seen standing tower
 * or of a seen enemy shooter on its walls (or on the ground inside the ring). Men who fight there are shot
 * from the walls.
 */
function underCover(c: Ctx, o: CityInfo, x: number, z: number): boolean {
  if (towersReaching(o, x, z, 0) > 0) return true;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    const r = shotReach(o, e);
    if (r >= 0 && dist(e.x, e.z, x, z) <= r) return true;
  }
  return false;
}

/** How far from its centre a city's cover is taken to reach while its ring is not known: with no piece seen yet UNKNOWN_COVER, else WALL_REACH_GUESS beyond the seen walls (m). */
const UNKNOWN_COVER = 110;
const cityCover = (o: CityInfo): number => (o.pieces.length === 0 ? UNKNOWN_COVER : o.wallR + WALL_REACH_GUESS + REACH_PAD);

/** The point the army guards against the field: the middle of its engines that shoot walls, else the wait point. */
function guardPoint(c: Ctx, o: CityInfo, out: Vec2): void {
  let x = 0;
  let z = 0;
  let n = 0;
  for (let i = 0; i < c.members.length; i++) {
    const sq = c.members[i]!;
    if (!shootsWalls(sq)) continue;
    x += posOf(sq).x;
    z += posOf(sq).z;
    n++;
  }
  if (n > 0) {
    out.x = x / n;
    out.z = z / n;
  } else if (c.b.stageX === c.b.stageX) waitPoint(c, o, out);
  else {
    out.x = c.cx;
    out.z = c.cz;
  }
}

/** Run `fn` with c.squads swapped for `list` and the centre set to theirs (a part of the army that fights on its own), then put the whole army back. */
function withPart<T>(c: Ctx, list: Squad[], fn: () => T): T {
  const all = c.squads;
  const cx = c.cx;
  const cz = c.cz;
  let x = 0;
  let z = 0;
  for (let i = 0; i < list.length; i++) {
    x += list[i]!.anchor.x;
    z += list[i]!.anchor.z;
  }
  c.squads = list;
  if (list.length > 0) {
    c.cx = x / list.length;
    c.cz = z / list.length;
  }
  try {
    return fn();
  } finally {
    c.squads = all;
    c.cx = cx;
    c.cz = cz;
  }
}

/**
 * The field enemies seen this think: into outs (those the army may go at: out of the
 * walls' cover, or under so little of it that the fight there costs little, coverDps), danger (under cover)
 * and onTop (under cover, within FIELD_ON of a squad of the army). Returns the strength of the outs.
 */
function fieldEnemies(c: Ctx, o: CityInfo): number {
  outs.length = 0;
  onTop.length = 0;
  danger.length = 0;
  guardPoint(c, o, gp);
  const bear = (FIELD_LOSS * stormHp(c)) / FIELD_FIGHT;
  let open = -1;
  let s = 0;
  const breached = c.b.phase === 'assault' && gapOf(c, o)?.state === 'razed';
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (!e.visible || !e.military || wallPhase(e.sq) !== null || !outsideRing(o, e.x, e.z)) continue;
    // A stationary gate guard belongs to the assault once there is a gap.
    // Forming a separate field line here keeps the infantry out of town forever.
    if (breached && byWalls(o, e, SALLY_WALL) && !comesOn(e.sq)) continue;
    let near = dist(e.x, e.z, gp.x, gp.z) <= FIELD_SEE;
    let gap = Infinity;
    for (let i = 0; i < c.members.length; i++) {
      const sq = c.members[i]!;
      gap = Math.min(gap, dist(sq.anchor.x, sq.anchor.z, e.x, e.z));
    }
    if (gap <= FIELD_NEAR) near = true;
    if (!near) continue;
    // While part of the ring is still unseen, one who stands within WALL_REACH_GUESS of a seen piece is taken to
    // be under cover too: the towers behind him may not have been seen yet.
    let covered = crossesRing(o, gp.x, gp.z, e.x, e.z) || (underCover(c, o, e.x, e.z) && coverDps(c, o, e.x, e.z) > bear);
    if (!covered && nearWalls(o, e.x, e.z)) {
      if (open < 0) open = ringOpen(c, o) ? 1 : 0;
      covered = open === 1;
    }
    if (covered) {
      danger.push(e);
      // Only one that comes on (holdPursuit lets one that walks home or stands go).
      if (gap <= FIELD_ON && comesOn(e.sq)) onTop.push(e);
    } else if (gap <= FIELD_GO || comesOn(e.sq)) {
      // One who stands off to the side is let be: going for him pulled the whole army away from the walls.
      outs.push(e);
      s += e.strength;
    }
  }
  return s;
}

/** True when (x, z) lies within WALL_REACH_GUESS of a seen standing piece of the city. */
function nearWalls(o: CityInfo, x: number, z: number): boolean {
  for (let i = 0; i < o.pieces.length; i++) if (footprintDistance(o.pieces[i]!, x, z) <= WALL_REACH_GUESS) return true;
  return false;
}

/**
 * The expected damage a second the city's cover does to men who fight at (x, z): its seen
 * towers in range (towerDps, less when suppressed) and the seen shooters on its walls in range (as wallDps).
 */
function coverDps(c: Ctx, o: CityInfo, x: number, z: number): number {
  let s = 0;
  for (let i = 0; i < o.pieces.length; i++) {
    const t = o.pieces[i]!;
    if (!armedTower(t) || t.state !== 'done' || dist(t.x, t.z, x, z) > structureWeapon(t).range || !towerCovers(t, o.city, x, z)) continue;
    s += suppressed(t, towerSuppression(c.world, t));
  }
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    const r = shotReach(o, e);
    if (r < 0 || dist(e.x, e.z, x, z) > r) continue;
    s += bowsDps(aliveMen(e.sq), RANGED[e.sq.type.ranged!]);
  }
  return s;
}

/** An engine takes no stand within this of an enemy hand-to-hand squad outside the walls (m). */
const STAND_DANGER = 55;

/** True when an enemy hand-to-hand squad outside the walls (under their cover or out of it: fieldEnemies first) stands within STAND_DANGER of (x, z). */
function fieldNear(x: number, z: number, all = true): boolean {
  for (let k = 0; k < danger.length; k++) {
    const e = danger[k]!;
    if (!e.ranged && !e.siege && dist(e.x, e.z, x, z) <= STAND_DANGER) return true;
  }
  // An engine at work keeps its stand when a force comes out at it (`all` false): the line meets that.
  for (let k = 0; k < outs.length && all; k++) {
    const e = outs[k]!;
    if (!e.ranged && !e.siege && dist(e.x, e.z, x, z) <= STAND_DANGER) return true;
  }
  return false;
}

/** True when an enemy hand-to-hand squad stands outside the walls under their cover within WORK_DANGER of piece `p` (fieldEnemies first). */
function pieceDanger(p: Building): boolean {
  for (let k = 0; k < danger.length; k++) {
    const e = danger[k]!;
    if (!e.ranged && !e.siege && footprintDistance(p, e.x, e.z) <= WORK_DANGER) return true;
  }
  return false;
}

/** True when contact `e` fights hand to hand (foot or riders, not shooters, engines or a general). */
const handFoe = (e: Contact): boolean => !e.ranged && !e.siege && e.sq.type.special !== 'general';

/**
 * The besieging army and a field
 * force (a sally, a relief army, squads standing outside the walls). It never goes at enemies under the
 * cover of the towers and the men on the walls (fieldEnemies: danger): those keep the foot, rams and ladders
 * off the pieces near them (pieceDanger) and the engines' stands away (fieldNear). A small force is met by a
 * detachment while the siege goes on (detachment, detach). For a real one all hands but the engines leave
 * their work: the army forms a battle line (deploy.ts formLine) before its engines toward the threat, out of
 * the walls' reach, and stands to. It goes in (releaseLine) once an enemy out of cover is near, or one comes
 * on top of the line from under it, or FIELD_HOLD after it formed against enemies out of cover; a squad left
 * with no enemy he may go at comes back to the line. The battery works on while its escort responds.
 * With the field clear the siege goes on from where it was. True when the think was spent.
 */
function fieldThreat(c: Ctx, o: CityInfo, name: string): boolean {
  const b = c.b;
  let fs = fields.get(b);
  if (fs === undefined) {
    fs = { serial: -1, on: false, x: 0, z: 0, f: 0, at: 0, formedAt: Number.NaN };
    fields.set(b, fs);
  }
  if (fs.serial !== b.serial) {
    fs.serial = b.serial;
    fs.on = false;
  }
  const threat = fieldEnemies(c, o);
  // Where the threat is (the strength-weighted centre of its hand-to-hand squads, out of cover first), and
  // how strong the part of it under cover is.
  let tx = 0;
  let tz = 0;
  let tw = 0;
  let cov = 0;
  for (let k = 0; k < outs.length; k++) {
    const e = outs[k]!;
    const w = Math.max(1, e.strength);
    tx += e.x * w;
    tz += e.z * w;
    tw += w;
  }
  // Of those under cover only the ones that come on make the force bigger: guards who stand by their gate do not.
  let coming = 0;
  for (let k = 0; k < danger.length; k++) {
    const e = danger[k]!;
    if (!handFoe(e)) continue;
    cov += e.strength;
    if (!comesOn(e.sq)) continue;
    coming += e.strength;
    if (outs.length > 0) continue;
    const w = Math.max(1, e.strength);
    tx += e.x * w;
    tz += e.z * w;
    tw += w;
  }
  // Once the column is moving, engage the gate guard in front of it.
  // Keep the ram and battery on their targets during the fight.
  if (b.phase === 'breach' && b.wallCommitted && outs.length === 0 && cov > 0 && hasWallShooters(c)) {
    hands.length = 0;
    const reserves = hasSappersAndGuard(c);
    for (const sq of c.squads) {
      // Keep the crossing crew at work even when the escort is short.
      // Reassigning them here can leave a ram waiting at a dry ditch.
      if (ditchTarget(c.world, sq) || (reserves && atStructure(c, sq))) continue;
      const role = roleOf(sq);
      if (role === 'melee' || role === 'spear' || role === 'ranged') hands.push(sq);
    }
    detach(c, hands, danger);
    fs.on = false;
    return false;
  }
  // Enemies that only stand under the walls' cover (none out of it, none coming on) are the
  // walls' own: the siege goes on round them (pieceDanger, fieldNear and engineReach keep the work and the
  // engines away). Standing to for them held the army at its stage for good (squads before the gate on guard).
  if (outs.length === 0 && coming <= 0) {
    fs.on = false;
    return false;
  }
  // Do not keep recalling crews to face guards that never leave the walls.
  // Continue meeting a real sally as soon as it reaches the siege line.
  if (outs.length === 0 && onTop.length === 0 && fs.on && c.time - fs.at > FIELD_HOLD) return false;
  tx /= tw;
  tz /= tw;
  // A small force: a detachment meets what is out of cover, the squads right there fight one that came on
  // top of them from under it, and the siege goes on.
  // Once the column is moving, guards still under the walls are a local
  // fight. Pull only nearby squads off the work, never the whole column.
  const atWall = outs.length === 0 && (b.wallCommitted || b.phase === 'assault') && !hasWallShooters(c);
  if (atWall || threat + coming < c.strength * (fs.on ? FIELD_SMALL / 2 : FIELD_SMALL)) {
    fs.on = false;
    if (outs.length > 0) {
      if (detachment(c, tx, tz, threat)) {
        detach(c, hands, outs);
        return false;
      }
    } else {
      helpOnTop(c);
      return false;
    }
  }
  // All hands. But first: squads an enemy came on top of under the walls' cover fight him where they stand,
  // with those within FIELD_HELP of him (they cannot get away); nobody else goes in under the walls for them.
  if (onTop.length > 0) {
    helpOnTop(c);
  }
  hands.length = 0;
  for (let i = 0; i < c.squads.length; i++) if (!isEngine(c.squads[i]!)) hands.push(c.squads[i]!);
  if (hands.length === 0) return false;
  // The line's place: FIELD_AHEAD before the guard point toward the threat, stepped out of the walls' reach.
  let ux = tx - gp.x;
  let uz = tz - gp.z;
  const l = Math.hypot(ux, uz);
  if (l < 1e-6) {
    ux = gp.x - o.cx;
    uz = gp.z - o.cz;
  }
  const ul = Math.max(1e-6, Math.hypot(ux, uz));
  ux /= ul;
  uz /= ul;
  let px = gp.x + ux * Math.min(FIELD_AHEAD, l * 0.5);
  let pz = gp.z + uz * Math.min(FIELD_AHEAD, l * 0.5);
  for (let k = 0; k < 25 && reached(c, o, px, pz); k++) {
    const d = Math.max(1e-6, dist(px, pz, o.cx, o.cz));
    px += ((px - o.cx) / d) * 4;
    pz += ((pz - o.cz) / d) * 4;
  }
  const f = Math.atan2(tx - px, tz - pz);
  if (!fs.on || dist(px, pz, fs.x, fs.z) > FIELD_SHIFT || Math.abs(wrapAngle(f - fs.f)) > FIELD_TURN) {
    fs.x = px;
    fs.z = pz;
    fs.f = f;
    fs.at = c.time;
    fs.formedAt = Number.NaN;
  }
  fs.on = true;
  // Who the line may go at: the enemies out of cover, and one under it that came within FIELD_MELEE of a squad of
  // the line (which stands out of the walls' reach).
  beginFight();
  let go = outs.length > 0 && (c.time - fs.formedAt >= FIELD_HOLD || c.time - fs.at > 12);
  for (let k = 0; k < outs.length; k++) {
    const e = outs[k]!;
    addTarget(e);
    for (let i = 0; i < hands.length && !go; i++) if (dist(hands[i]!.anchor.x, hands[i]!.anchor.z, e.x, e.z) <= FIELD_GO) go = true;
  }
  for (let k = 0; k < danger.length; k++) {
    const e = danger[k]!;
    let close = false;
    for (let i = 0; i < hands.length && !close; i++) if (dist(hands[i]!.anchor.x, hands[i]!.anchor.z, e.x, e.z) <= FIELD_MELEE) close = true;
    // One that comes on; one that walks home under the walls is let go (holdPursuit).
    if (!close || !comesOn(e.sq)) continue;
    addTarget(e);
    go = true;
  }
  mantlets(c, o);
  const line = fs;
  let sent = 0;
  withPart(c, hands, () => {
    if (!go) {
      for (let i = 0; i < hands.length; i++) stopVolley(c.world, hands[i]!);
      if (formLine(c, line.x, line.z, line.f) && line.formedAt !== line.formedAt) line.formedAt = c.time;
      return;
    }
    sent = releaseLine(c);
    // Whoever the fight left with nothing (his enemy went back under the walls) comes back to the line.
    lineSlots(c.squads, line.x, line.z, line.f);
    for (let i = 0; i < hands.length; i++) {
      const sq = hands[i]!;
      if (wasSent(sq) || wasTold(sq) || sq.engaged) continue;
      stopVolley(c.world, sq);
      stanceFor(sq, 'hold');
      moveTo(c.world, c.st, sq, slotX[i]!, slotZ[i]!, line.f);
    }
  });
  sent += guardEngines(c, o);
  // The battery keeps working.
  if (b.phase === 'breach') {
    const piece = breachTarget(c, o);
    bombard(c, o, piece, gateOf(c, o), ditchBefore(c, o, piece));
  } else if (b.phase === 'assault') engines(c, o, true);
  else stageGuns(c, o);
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (!isEngine(sq) || isRam(sq) || !shouldWithdraw(c, sq, ENGINE_ALERT, o)) continue;
    engineTo(c, o, sq, fs.x - Math.sin(fs.f) * 30, fs.z - Math.cos(fs.f) * 30, fs.f);
  }
  c.army.label = go && sent > 0 ? `Fighting near ${name}` : outs.length > 0 ? `Forming a line near ${name}` : `Standing to: enemy outside ${name}`;
  c.army.path.length = 0;
  return true;
}

/** The squads within FIELD_HELP of an enemy on top of the army fight him where they stand. */
function helpOnTop(c: Ctx): void {
  hands.length = 0;
  for (const sq of c.squads) if (fighter(sq) && onTop.some((e) => dist(sq.anchor.x, sq.anchor.z, e.x, e.z) <= FIELD_HELP)) hands.push(sq);
  detach(c, hands, onTop);
}

/**
 * The detachment for a small field force of strength `threat` about (tx, tz), into `hands`:
 * riders first, then squads not at a structure, nearest first, until they have FIELD_DETACH times its
 * strength. False when that takes more than FIELD_ALL of the army's fighting squads (all hands then).
 */
function detachment(c: Ctx, tx: number, tz: number, threat: number): boolean {
  hands.length = 0;
  let pool = 0;
  for (const sq of c.squads) if (fighter(sq)) pool++;
  let s = 0;
  while (s < threat * FIELD_DETACH) {
    let best: Squad | null = null;
    let bestS = Infinity;
    for (let i = 0; i < c.squads.length; i++) {
      const sq = c.squads[i]!;
      if (!fighter(sq) || hands.includes(sq) || siegeOf(sq).ladder !== null) continue;
      const k = dist(sq.anchor.x, sq.anchor.z, tx, tz) + (sq.order.kind === 'attackBuilding' ? 60 : 0) - (roleOf(sq) === 'cavalry' ? 40 : 0);
      if (k < bestS) {
        bestS = k;
        best = sq;
      }
    }
    if (best === null) return false;
    hands.push(best);
    s += squadStrength(best);
    if (hands.length > pool * FIELD_ALL) return false;
  }
  return hands.length > 0;
}

/**
 * Squads `list` fight contacts `cands` on their own this think (engage.ts fight); those
 * sent leave c.squads until the think is over (detached), so the siege goes on without them.
 */
function detach(c: Ctx, list: Squad[], cands: readonly Contact[]): void {
  if (list.length === 0 || cands.length === 0) return;
  withPart(c, list, () => {
    beginFight();
    for (let k = 0; k < cands.length; k++) addTarget(cands[k]!);
    placesSupport();
    fight(c, Number.NaN, Number.NaN, Infinity, true);
  });
  for (let i = 0; i < list.length; i++) {
    const sq = list[i]!;
    if (!wasSent(sq)) continue;
    const k = c.squads.indexOf(sq);
    if (k >= 0) c.squads.splice(k, 1);
    detached.push(sq);
  }
}

/**
 * True when enemy squad `t` comes on to fight (an attack order), not one that walks home
 * (a beaten sally falls back on a move order, still in a melee with its pursuers) or stands on guard.
 */
const comesOn = (t: Squad): boolean => t.order.kind === 'attack';

/**
 * The pursuit stops at the walls. Before the
 * storm no squad of the army fights inside the ring, nor follows an enemy into it or onto the walls, nor
 * follows one that walks home under the walls' cover (coverDps over what the army bears: fieldEnemies); it
 * breaks off and walks back to the wait point. An enemy under cover that comes on at a squad is fought where
 * it stands (onTop). Shooters keep their marks (the archers shoot the men on the walls from their line).
 */
function holdPursuit(c: Ctx, city: City): void {
  const b = c.b;
  if (b.storm || (b.phase !== 'stage' && b.phase !== 'breach' && b.phase !== 'assault')) return;
  if (b.phase === 'assault' && (clearing || !hasWallShooters(c))) return;
  const o = cityInfo(c.world, c.owner, city);
  if (o.pieces.length === 0) return;
  const bear = (FIELD_LOSS * stormHp(c)) / FIELD_FIGHT;
  let back = false;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (sq.retreating || siegeOf(sq).ladder !== null || ((b.wallCommitted || c.army.order.kind === 'siege') && detached.includes(sq))) continue;
    if (isEngine(sq)) {
      // An engine's walk through the town goes round it too.
      if (sq.order.kind === 'move' && pathInside(o, sq)) engineTo(c, o, sq, sq.order.target.x, sq.order.target.z, sq.order.facing, false, true);
      continue;
    }
    // The work at the walls (sapping, burning, a ladder to raise) is the siege's own: a squad at a piece may stand
    // on the town's side of the ring's line.
    if (sq.order.kind === 'attackBuilding') continue;
    if (b.phase === 'breach' && roleOf(sq) === 'ranged' && sq.order.kind === 'move') continue;
    let off = !outsideRing(o, sq.anchor.x, sq.anchor.z);
    if (!off && roleOf(sq) !== 'ranged' && sq.order.kind === 'attack') {
      const t = c.world.getSquad(sq.order.target);
      if (t !== undefined && !t.destroyed) {
        if (onWall(t) || !outsideRing(o, t.anchor.x, t.anchor.z)) off = true;
        // (Not while the army clears the field before its storm: clearField.)
        else if (!clearing && !comesOn(t) && coverDps(c, o, t.anchor.x, t.anchor.z) > bear) off = true;
        // Nor at one beyond the ring (the chase ran through a gap and the town to the far side).
        else if (crossesRing(o, sq.anchor.x, sq.anchor.z, t.anchor.x, t.anchor.z) || pathInside(o, sq)) off = true;
      }
    }
    if (!off) {
      if (sq.order.kind !== 'move') continue;
      let gx = sq.order.target.x;
      let gz = sq.order.target.z;
      // The general (and the carts) keep close behind a fight (engage.ts keepClose), but out of the walls' fire:
      // his place steps out from the city until it is (he followed a sally back to its gate and fell there).
      const role = roleOf(sq);
      let moved = false;
      if (role === 'general' || role === 'support') {
        for (let k = 0; k < 25 && exposedAt(c, o, gx, gz); k++) {
          const d = Math.max(1e-6, dist(gx, gz, o.cx, o.cz));
          gx += ((gx - o.cx) / d) * 4;
          gz += ((gz - o.cz) / d) * 4;
          moved = true;
        }
      }
      // A walk whose path runs through the town (a gap in the ring) or along under its walls goes round them (the
      // general walked to his place behind the line through the square).
      if (moved || pathInside(o, sq) || pathExposed(c, o, sq, gx, gz)) engineTo(c, o, sq, gx, gz, sq.order.facing, false, !moved);
      continue;
    }
    // Out of the walls' fire it stops where it is; else back to its own place in the waiting line.
    if (outsideRing(o, sq.anchor.x, sq.anchor.z) && !exposedAt(c, o, sq.anchor.x, sq.anchor.z)) {
      moveTo(c.world, c.st, sq, sq.anchor.x, sq.anchor.z, Number.NaN, true);
      continue;
    }
    if (!back) {
      waitPoint(c, o, wait);
      lineSlots(c.squads, wait.x, wait.z, toward(o, wait.x, wait.z));
      back = true;
    }
    engineTo(c, o, sq, slotX[i]!, slotZ[i]!, toward(o, wait.x, wait.z), true);
  }
}

/** True while the army clears the field before its storm this think (clearField; conquerCity clears it). */
let clearing = false;

/**
 * Enemy foot or riders who stand outside the walls within the storm's reach (fieldEnemies:
 * danger, under the walls' cover) are fought first, by all hands but the engines, before the storm goes: else they
 * fall on its flank and rear. The towers over the way in are down by then (towersReady). True when the think was spent.
 */
function clearField(c: Ctx, o: CityInfo, name: string): boolean {
  const reach = o.wallR + DEFENCE_MARGIN + 20;
  beginFight();
  for (let k = 0; k < danger.length; k++) {
    const e = danger[k]!;
    if (handFoe(e) && dist(e.x, e.z, o.cx, o.cz) <= reach) addTarget(e);
  }
  if (targetCount() === 0) return false;
  clearing = true;
  engines(c, o, true);
  fight(c, Number.NaN, Number.NaN, Infinity, true);
  c.army.label = `Clearing the field before ${name}`;
  return true;
}

/** An enemy hand-to-hand squad outside the walls within this of an engine is at the engines (m)... */
const GUARD_ALERT = 30;
/** ...and the free foot or riders within this of it go at it at once, at most GUARD_MAX squads, until they match its strength (m). */
const GUARD_REACH = 50;
const GUARD_MAX = 2;

/**
 * The engines' guard. An enemy foot or rider squad outside the walls
 * (fieldEnemies) that comes within GUARD_ALERT of an engine that shoots walls is met at once by the nearest free hand-to-hand
 * squads (not in a melee, not on another enemy at the engines), whatever the line does: an engine cannot
 * outrun foot, and the line formed or went in at the threat's centre while one squad of the sally ran down
 * the guns. Returns the squads sent.
 */
function guardEngines(c: Ctx, o: CityInfo): number {
  let n = 0;
  for (let pass = 0; pass < 2; pass++) {
    const list = pass === 0 ? outs : danger;
    for (let k = 0; k < list.length; k++) {
      const e = list[k]!;
      if (!handFoe(e)) continue;
      let at = false;
      for (let i = 0; i < c.squads.length && !at; i++) {
        const q = c.squads[i]!;
        if (!shootsWalls(q)) continue;
        if (dist(posOf(q).x, posOf(q).z, e.x, e.z) <= GUARD_ALERT && outsideRing(o, e.x, e.z)) at = true;
      }
      if (!at) continue;
      let s = 0;
      let sentHere = 0;
      for (let i = 0; i < c.squads.length; i++) {
        const q = c.squads[i]!;
        if (q.order.kind === 'attack' && q.order.target === e.id) {
          s += squadStrength(q);
          sentHere++;
        }
      }
      while (sentHere < GUARD_MAX && s < e.strength) {
        let best: Squad | null = null;
        let bestD = GUARD_REACH;
        for (let i = 0; i < c.squads.length; i++) {
          const q = c.squads[i]!;
          const role = roleOf(q);
          if ((role !== 'melee' && role !== 'spear' && role !== 'cavalry') || q.engaged || q.retreating) continue;
          if (guarding.includes(q)) continue;
          if (q.order.kind === 'attack' && q.order.target === e.id) continue;
          const d = dist(q.anchor.x, q.anchor.z, e.x, e.z);
          if (d < bestD) {
            bestD = d;
            best = q;
          }
        }
        if (best === null) break;
        setStance(best, 'aggressive');
        attackSquad(c.world, c.st, best, e.id);
        guarding.push(best);
        s += squadStrength(best);
        sentHere++;
        n++;
      }
    }
  }
  guarding.length = 0;
  return n;
}

/** Squads guardEngines sent this think. */
const guarding: Squad[] = [];

/**
 * Should the engine withdraw from nearby melee? A battery stays in place. A raised
 * ladder never counts as threatened. With the city `o` given, men inside its ring are no
 * threat to an engine outside it (a standing wall is between them: at a tight ring the garrison in the square
 * stood 14 m from the rams at the wall, and the rams rolled back and came on again for ever). Men who come
 * out by a gate are outside the ring and count.
 */
function shouldWithdraw(c: Ctx, sq: Squad, r = ENGINE_SAFE, o: CityInfo | null = null): boolean {
  // A gun stays: crossing this radius again and again would cancel its setup before the first shot.
  if (shootsWalls(sq)) return false;
  if (siegeOf(sq).ladder !== null) return false;
  const { x, z } = posOf(sq);
  const walled = o !== null && o.pieces.length > 0 && outsideRing(o, x, z);
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (!e.visible || !e.military || e.ranged || e.siege) continue;
    if (dist(e.x, e.z, x, z) > r) continue;
    if (walled && !outsideRing(o!, e.x, e.z)) continue;
    return true;
  }
  return false;
}

/**
 * Stage: the battle line at the wait point, facing the city (melee in front, archers behind them,
 * the general behind, riders on the wings), the engines in a row off its right wing so their shots
 * pass clear of the foot. Returns the engines and carts not yet at their places.
 */
function formStage(c: Ctx, o: CityInfo): void {
  waitPoint(c, o, wait);
  const f = toward(o, wait.x, wait.z);
  const width = approachSlots(c.squads, wait.x, wait.z, f);
  const rx = Math.cos(f);
  const rz = -Math.sin(f);
  const fx = Math.sin(f);
  const fz = Math.cos(f);
  let k = 0;
  for (let i = 0; i < c.squads.length; i++) {
    if (!isEngine(c.squads[i]!)) continue;
    const lat = width / 2 + ENGINE_SIDE + k++ * ENGINE_GAP;
    slotX[i] = wait.x + rx * lat - fx * ENGINE_BACK;
    slotZ[i] = wait.z + rz * lat - fz * ENGINE_BACK;
  }
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    stanceFor(sq, 'hold');
    if (atStructure(c, sq) || isRam(sq) || busy.includes(sq)) continue;
    if (laggard(sq)) moveTo(c.world, c.st, sq, slotX[i]!, slotZ[i]!, f);
    else post(c, o, sq, slotX[i]!, slotZ[i]!, f);
  }
  c.army.path.length = 0;
}

/**
 * At the stage, the engines that shoot walls walk to the stand for their first tower
 * over the way in while the storm would wait on them (towersReady, towerFor, goStand), else for the
 * breach piece; the stage waits for them (formStage).
 */
function stageGuns(c: Ctx, o: CityInfo): void {
  const piece = breachTarget(c, o);
  stormTowers(c, o, piece);
  // As bombard: towers only while the storm would wait on them.
  const ready = approachTowers === 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (!shootsWalls(sq)) continue;
    // A moving engine is expected to be packed. Halting it on that basis
    // would let it travel for just one think between full setup cycles.
    const t = (ready ? null : towerFor(c, o, sq, false)) ?? piece;
    if (t === null) continue;
    goStand(c, o, sq, t);
    if (!busy.includes(sq)) busy.push(sq);
  }
}

/** True when every squad but the engines and carts stands in its place (no move order, no path left). */
function standing(c: Ctx): boolean {
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (laggard(sq)) continue;
    if (sq.order.kind === 'move' || sq.path.length > 0) return false;
  }
  return true;
}

// A single scout can sometimes path around a corner or reach the edge of a
// small capture square from outside. A column still needs a way through the
// near wall. Ignore unrelated fortifications and leave genuine openings alone.
function blocksColumn(c: Ctx, o: CityInfo): boolean {
  const dx = c.b.stageX - o.cx;
  const dz = c.b.stageZ - o.cz;
  const length = Math.hypot(dx, dz);
  if (!length) return false;
  for (const p of o.pieces) {
    if (p.type !== 'wall' && p.type !== 'gate') continue;
    const x = p.x - o.cx;
    const z = p.z - o.cz;
    const along = x * dx + z * dz;
    if (along <= 0 || along >= length * length) continue;
    if (Math.abs(x * dz - z * dx) <= length * (Math.max(p.w, p.d) / 2 + 4)) return true;
  }
  return false;
}

/** Keep working a damaged piece. Prefer the wall beside a gate so the engines and rams break in together. */
function breachTarget(c: Ctx, o: CityInfo): Building | null {
  const b = c.b;
  if (o.innerBreach !== null) {
    b.breachId = o.innerBreach.id;
    return o.innerBreach;
  }
  const cur = c.world.getBuilding(b.breachId);
  const held = cur !== undefined && cur.state !== 'razed' && cur.city === o.city.id && o.pieces.includes(cur) ? cur : null;
  // A piece already hit is finished first; an untouched one gives way to the rule's
  // pick, which changes as more of the ring is seen (from the stage only the
  // tall towers show).
  if (held !== null && !givenUp(b, held) && (held.integrity < held.maxIntegrity || held.type === 'wall')) return held;
  const gate = gateOf(c, o);
  let p = gate !== null ? besideGate(o, gate, b.stageX, b.stageZ, (q) => givenUp(b, q)) : null;
  // A crew needs a real span. Tall towers and gates are visible before
  // wall pieces, so switch to a suitable wall as soon as one is spotted.
  if (p === null && c.squads.some((sq) => siegeRole(sq) === 'ladder')) {
    let d = dist(b.stageX, b.stageZ, o.cx, o.cz);
    for (const span of o.pieces) {
      if (span.type !== 'wall' || span.w < GAP_MIN || givenUp(b, span)) continue;
      const near = dist(b.stageX, b.stageZ, span.x, span.z);
      if (near < d) {
        p = span;
        d = near;
      }
    }
  }
  if (p === null) p = gate ?? breachPiece(o, b.stageX, b.stageZ, false, (q) => givenUp(b, q)) ?? held;
  b.breachId = p !== null ? p.id : -1;
  return p;
}

/**
 * The seen standing gate of the city nearest the stage, or null (the rams' piece). Only a gate
 * on the army's side (no nearer the city's centre than the stage is): a ram never crosses the city.
 */
function gateOf(c: Ctx, o: CityInfo): Building | null {
  if (o.innerBreach !== null) return o.innerBreach.type === 'gate' ? o.innerBreach : null;
  let best: Building | null = null;
  let bestD = dist(o.cx, o.cz, c.b.stageX, c.b.stageZ);
  for (let i = 0; i < o.gates.length; i++) {
    const g = o.gates[i]!;
    const d = dist(g.x, g.z, c.b.stageX, c.b.stageZ);
    if (d < bestD && !givenUp(c.b, g)) {
      bestD = d;
      best = g;
    }
  }
  return best;
}

/** The standing wall piece that touches `gate` (ends within PIECE_TOUCH), nearest (sx, sz), or null. */
function besideGate(o: CityInfo, gate: Building, sx: number, sz: number, skip: (p: Building) => boolean): Building | null {
  let best: Building | null = null;
  let bestD = Infinity;
  for (let i = 0; i < o.pieces.length; i++) {
    const p = o.pieces[i]!;
    // A short end piece between the gate and its tower opens no way in; the gate itself then.
    if (p.type !== 'wall' || p.w < GAP_MIN || skip(p)) continue;
    if (dist(p.x, p.z, gate.x, gate.z) - (Math.max(p.w, p.d) + Math.max(gate.w, gate.d)) * 0.5 > PIECE_TOUCH) continue;
    const d = dist(p.x, p.z, sx, sz);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

/**
 * A dry ditch piece of the city on the line from the stage to the middle of piece `p` (rams,
 * ladders and engines cannot enter one: sim/forts/ditch.ts), or null. Seen, finished and not a moat. A
 * gate has its causeway, so the line to it crosses none.
 */
function ditchBefore(c: Ctx, o: CityInfo, p: Building | null): Building | null {
  if (p === null) return null;
  const b = c.b;
  const world = c.world;
  const list = world.buildings;
  let best: Building | null = null;
  let bestT = 2;
  for (let i = 0; i < list.length; i++) {
    const d = list[i]!;
    if (d.type !== 'ditch' || d.city !== o.city.id || d.state !== 'done' || ditchFlooded(world, d) || !buildingSeenSafe(world, c.owner, d)) continue;
    const t = segmentEntry(d, 1e6, b.stageX, 0, b.stageZ, p.x, 0, p.z);
    if (t >= 0 && t < bestT) {
      bestT = t;
      best = d;
    }
  }
  return best;
}

/**
 * Up to FILLERS foot squads fill ditch piece `d` (combat/fill.ts): engineers first, then
 * swordsmen and other melee, then spears; never a squad already at another structure. Returns the
 * number sent.
 */
function fillDitch(c: Ctx, d: Building): number {
  let n = 0;
  for (let pass = 0; pass < 3 && n < FILLERS; pass++) {
    for (let i = 0; i < c.squads.length && n < FILLERS; i++) {
      const sq = c.squads[i]!;
      const role = roleOf(sq);
      const want = pass === 0 ? sq.type.special === 'engineer' : pass === 1 ? role === 'melee' : role === 'spear';
      if (!want || !fillsDitch(sq)) continue;
      const rec = recOf(c.st, sq);
      if (rec.kind === 'building' && rec.target !== d.id && sq.order.kind === 'attackBuilding') continue;
      if (attackStructure(c.world, c.st, sq, d.id)) n++;
    }
  }
  return n;
}

/** Can the column protect the battery and still send a full crew forward? */
function hasSappersAndGuard(c: Ctx): boolean {
  let available = 0;
  for (const sq of c.squads) {
    const role = roleOf(sq);
    if ((role === 'melee' || role === 'spear') && !sq.engaged && throwsTorches(sq)) available++;
    if (available >= SAPPERS + GUARD_MAX) return true;
  }
  return false;
}

function coveredApproach(c: Ctx, o: CityInfo): boolean {
  // A battery with a flat trajectory needs a clear line to the archers'
  // wall before the foot cross it. A stone thrower can shoot over them.
  return approachTowers > 0 || (towerList.length > 0 && wallDps(c, o) > 0 && c.squads.some(shootsFlat));
}

function holdForBattery(c: Ctx): boolean {
  if (c.b.wallCommitted || !hasWallShooters(c)) return false;
  const elapsed = c.time - c.b.phaseAt;
  if (elapsed >= BOMBARD_FIRST || (elapsed >= BATTERY_SETUP && hasSappersAndGuard(c))) return false;
  return c.squads.some((sq) => isEngine(sq) && (!shootsWalls(sq) || shootsFlat(sq)));
}

/** What bombard() set to work this think: engines in all, those shooting walls, rams at a gate. */
let bombSiege = 0;
let bombShooting = 0;
let bombRams = 0;
/** The tower the engines break first this think (towerFor), or null. */
let bombTower: Building | null = null;

/**
 * The engines at their work: guns and engines on the breach piece `piece`, rams at `gate`
 * (else the piece), ladders at the piece (a wall piece beside it when the piece is the gate: siege.ts);
 * a ram or ladder whose way a dry ditch cuts (`ditch` before the piece, ditchBefore the gate) waits at
 * the stage until it is filled, and a ladder crew with enemy melee near it (shouldWithdraw) pulls back there
 * until they are gone. A raised ladder is never moved. While towers cover the
 * breach the engines break them first. The engines walk round the ring to stands out
 * of every reach (towerFor, goStand) and break the towers over the way in, then the breach piece (not the
 * gate while a ram works at it).
 */
function bombard(c: Ctx, o: CityInfo, piece: Building | null, gate: Building | null, ditch: Building | null): void {
  bombSiege = 0;
  bombShooting = 0;
  bombRams = 0;
  bombTower = null;
  const gap = gapOf(c, o);
  stormTowers(c, o, gap ?? piece);
  const ready = !coveredApproach(c, o) || c.time - c.b.phaseAt >= BOMBARD_FIRST;
  const clearing = !ready && gap === null && holdForBattery(c);
  // A ram at work on the gate breaks it: the guns leave the gate to it.
  let ramOn = false;
  for (let i = 0; i < c.squads.length && gate !== null; i++) {
    const sq = c.squads[i]!;
    if (siegeRole(sq) === 'ram' && sq.order.kind === 'attackBuilding' && sq.targetBuilding === gate.id) ramOn = true;
  }
  let ramDitch: Building | null = null;
  let ramChecked = false;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (!isEngine(sq)) continue;
    // A raised ladder stays where it stands (its piece is open to the army while it does).
    if (siegeOf(sq).ladder !== null) {
      bombSiege++;
      continue;
    }
    if (shootsWalls(sq)) {
      const sharedGate = ramOn && piece === gate;
      const tower = !ready || gap !== null || sharedGate ? towerFor(c, o, sq, false) : null;
      const t = tower ?? (gap === null ? piece : null);
      if (t !== null) {
        if (tower !== null) bombTower = tower;
        bombSiege++;
        if (goStand(c, o, sq, t)) bombShooting++;
        continue;
      }
      if (gap !== null) {
        if (!supportAssault(c, o, sq)) coverSquare(c, o, sq);
        continue;
      }
    } else {
      const ram = siegeRole(sq) === 'ram';
      // Keep rolling on the same piece whoever weaves in and out of melee range. Nearby foot handle the guard while the crew works.
      if (ram && atWork(c, o, sq) && (!o.innerBreach || sq.targetBuilding === o.innerBreach.id)) {
        attackStructure(c.world, c.st, sq, sq.targetBuilding);
        bombSiege++;
        if (sq.targetBuilding === gate?.id) bombRams++;
        continue;
      }
      const t = ram ? (gate ?? piece) : piece?.type === 'wall' ? piece : null;
      if (ram && gate !== null && !ramChecked) {
        ramDitch = ditchBefore(c, o, gate);
        ramChecked = true;
      }
      // With a piece of the ring down no ram batters on and no new ladder goes up.
      const open = gap !== null && gap.state === 'razed';
      if (t !== null && !open && (!clearing || atWork(c, o, sq)) && (ram || !shouldWithdraw(c, sq, ENGINE_SAFE, o))) {
        const cut = ram && gate !== null ? ramDitch !== null : ditch !== null;
        if (!cut && attackStructure(c.world, c.st, sq, t.id)) {
          bombSiege++;
          if (ram && t.type === 'gate' && sq.order.kind === 'attackBuilding') bombRams++;
          continue;
        }
      }
      // While the guns set up or a ditch is being filled, finish the
      // approach in place instead of reversing behind the battery.
      if (ram) {
        // Mark the wait as intentional so catch-up cannot send a parked
        // ram after an isolated squad on the other side of the city.
        if (sq.order.kind !== 'move') halt(c.world, c.st, sq);
        continue;
      }
    }
    waitPoint(c, o, wait);
    engineTo(c, o, sq, wait.x, wait.z, toward(o, wait.x, wait.z));
  }
}

/** Seen standing towers of the city over the approach to `p` (APPROACH_OUT out from its face toward the stage). */
function overApproach(c: Ctx, o: CityInfo, p: Building): number {
  nearestOnFootprint(p, c.b.stageX, c.b.stageZ, face);
  return towersReaching(o, face.x + face.nx * APPROACH_OUT, face.z + face.nz * APPROACH_OUT, TOWER_PAD);
}

/** True when a seen standing tower of the city that shoots round shot reaches (x, z). */
const heavyAt = (o: CityInfo, x: number, z: number): boolean => heavyCount(o, x, z) > 0;

/** Seen standing towers of the city that shoot round shot and reach (x, z). */
function heavyCount(o: CityInfo, x: number, z: number): number {
  let n = 0;
  for (let i = 0; i < o.pieces.length; i++) {
    const t = o.pieces[i]!;
    if (!armedTower(t) || t.state !== 'done' || structureWeapon(t).projectile !== 'roundshot') continue;
    if (dist(t.x, t.z, x, z) <= structureWeapon(t).range + TOWER_PAD && towerCovers(t, o.city, x, z)) n++;
  }
  return n;
}

/**
 * Breach: engines bombard one piece until it falls, rams go for a gate, ladders for a wall; without
 * engines (or with a bold general) the foot burn the gate, or with no gate the wall, with torches
 *. The archers cover the work from their support line behind pavises; the rest
 * wait out of reach. The engines take the piece beside the gate the rams
 * batter, foot fill a dry ditch on the rams' and ladders' way first, and the spears brace in front of
 * the archers and engines to meet a sally.
 */
function breach(c: Ctx, o: CityInfo): void {
  const b = c.b;
  mantlets(c, o);
  tryElsewhere(c, o);
  const piece = breachTarget(c, o);
  const gate = gateOf(c, o);
  const ditch = ditchBefore(c, o, piece);
  // No filling once a way in is open (the foot cross a ditch, the gate has its causeway).
  // Under mantlets the fillers go whatever towers stand over the ditch.
  const fill = ditch ?? ditchBefore(c, o, gate);
  const filling = fill !== null && gapOf(c, o) === null ? fill : null;
  const fillers = filling !== null ? fillDitch(c, filling) : 0;
  bombard(c, o, piece, gate, ditch);
  const siege = bombSiege;
  const shooting = bombShooting;
  const rams = bombRams;
  // The foot work at the walls under mantlets while the engines shoot: they sap and
  // burn the breach piece and the gate, or once a way in is open the towers over it (footWork). An army with
  // no engines first makes ladders (MAKE_LADDERS) and raises one at its piece (improvise).
  const gap = gapOf(c, o);
  workList.length = 0;
  const siegeOrder = c.army.order.kind === 'siege';
  const gateParty = siegeOrder && gap === null && gate !== null && filling === null ? torchGate(c, gate, detached) : 0;
  const engined = hasWallShooters(c);
  const engineless = !anyEngine(c);
  // Ladder or sapping. An army with no engines at a wall that saps slowly (stone, brick,
  // hesco, concrete: LADDER_SAP) sends one squad to the wall piece first, to raise the ladder it made; the
  // others sap the towers. Wood, earth, mudbrick and sand give way to sapping sooner than a ladder helps.
  ladderPiece = engineless ? ladderWall(c, o) : null;
  // Keep a single point of attack. Deploy the archers first, then send the
  // torch squads in under their cover. A delayed bow squad cannot stall it.
  const focus = ladderPiece ?? piece ?? gate;
  const clearing = gap === null && coveredApproach(c, o) && holdForBattery(c);
  const settingUp = !b.wallCommitted && gap === null && focus !== null && c.time - b.phaseAt < 7 && c.squads.some((sq) => roleOf(sq) === 'ranged') &&
    !c.squads.some((sq) => isInfantry(sq) && footprintDistance(focus, sq.anchor.x, sq.anchor.z) < COLUMN_GO);
  if (focus !== null && !clearing && !settingUp) b.wallCommitted = true;
  if (gap === null) {
    if (ladderPiece !== null) workList.push(ladderPiece);
    if (piece !== null && (!siegeOrder || piece !== gate) && !workList.includes(piece)) workList.push(piece);
    if (!siegeOrder && gate !== null && !workList.includes(gate)) workList.push(gate);
    overTowers(c, o, workList, false);
  } else if (!engined) {
    // A way in is open (a ladder, a sapped piece) but the towers would still cut the storm
    // down, and no engine breaks them (the army had none, or lost its last one): the foot sap them on from
    // outside. They stood idle under "Ladders up" or "Needs siege engines" for good.
    stormTowers(c, o, gap);
    overTowers(c, o, workList, true);
  }
  guard = null;
  workOutside = gap !== null;
  let hackers = gateParty;
  if (!clearing && !settingUp && filling === null) hackers += footWork(c, o, workList);
  // If all the foot are gone, the remaining torch-capable archers or riders
  // can still finish the breach. Keep them out of the cover and patrol lines.
  const lastResort = engineless && !settingUp && gap === null && focus !== null && hackers === 0 && fillers === 0;
  if (lastResort) hackers = burnAt(c, focus.id);
  const known = dead.get(b)!;
  if (ladderPiece !== null) known.ladderAt = Math.min(known.ladderAt, c.time);
  const making = engineless && !lastResort && ladderPiece !== null && c.time - known.ladderAt < MAKE_LADDERS;
  if (making) setLadderMaking(c.world, c.army.id);
  if (engineless && !making && gap === null && ladderPiece !== null) improvise(c, ladderPiece);
  // The foot with no safe work at the walls serve the engines (battery), and so do the
  // archers while nobody works at the walls for them to cover.
  // The archers cover where the work is: the engines' piece, else the gate the rams and torches are at.
  const at = gap ?? focus;
  // Archers whose line may not stand up at its range (too many towers over it) serve the engines too.
  // With no work to cover, or a line that may not stand up at its range (too many towers over it), the
  // archers serve the engines too, and whoever finds no place there keeps the picket's beat in the waiting line
  // (waitAtStage): no cover line, no brace line (the line against a sally is fieldThreat's).
  helpList.length = 0;
  // The storm volley (stormVolley): a way in is open and suppressed towers would let the storm go: the archers
  // stand up at their range and volley the towers over it.
  const volley = gap !== null && stormVolley(c, o);
  const vp = volley ? coverPoint(c, o) : null;
  // Do not send a lone archer line into gate guards while its own foot
  // are still serving the guns. The infantry will take them on together.
  const guards = engined && (!b.wallCommitted || !hasSappersAndGuard(c)) && danger.some((e) => handFoe(e) && !comesOn(e.sq));
  const covering = volley ? vp !== null : !lastResort && !clearing && !guards && at !== null;
  // A short setup is not enough time to run back behind a cannon, serve
  // it and return. Keep the assault line in place until it can advance.
  const holdLine = clearing && hasSappersAndGuard(c);
  const helpers = holdLine || (settingUp && !clearing) ? helpList : battery(c, o, !covering);
  volleyAll = volley;
  const shooters = cover(c, o, covering ? (volley ? vp : at) : null, true);
  volleyAll = false;
  if (!covering) for (let i = 0; i < c.squads.length; i++) if (roleOf(c.squads[i]!) === 'ranged' && !helpers.includes(c.squads[i]!)) stopVolley(c.world, c.squads[i]!);
  const braced = covering && !settingUp && !volley && at !== null ? brace(c, o, at, shooters) : null;
  // The way in is shut but no wall has been seen yet: the fastest squad goes closer to look.
  const look = o.pieces.length === 0 ? fastest(c) : null;
  if (look !== null) moveTo(c.world, c.st, look, o.cx, o.cz, Number.NaN);
  rest.length = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (sq !== look && (shooters === null || !shooters.includes(sq)) && (braced === null || !braced.includes(sq)) && !helpers.includes(sq)) rest.push(sq);
  }
  if (holdLine) {
    for (const sq of rest) if (sq.order.kind !== 'attack') halt(c.world, c.st, sq);
  } else withSquads(c, rest, () => waitAtStage(c, o));
  if (o.pieces.length === 0) c.army.label = 'Finding a way in';
  else if (settingUp && bombTower === null) c.army.label = 'Deploying archers';
  else if (gateParty > 0) c.army.label = 'Torching the gate';
  else if (siege === 0 && hackers === 0 && fillers === 0 && !c.members.some(isInfantry)) c.army.label = 'Needs infantry to capture';
  else if (siege === 0 && hackers === 0) c.army.label = fillers > 0 ? 'Filling the ditch' : engined ? 'Positioning artillery' : 'Needs siege engines';
  else if (siege === 0) c.army.label = making ? 'Making ladders' : laddersUp(c) ? 'Ladders up' : gap !== null ? towersLabel() : 'Sapping the wall';
  else if (volley) c.army.label = 'Suppressing the towers';
  else if (shooting > 0) c.army.label = bombTower !== null ? (bombTower.type === 'tower' ? towersLabel() : 'Clearing the walls') : piece !== null && piece.type === 'gate' ? 'Breaking gate' : 'Breaking wall';
  // Guns walking round the ring to their next stand break towers, they raise no ladder.
  else c.army.label = rams > 0 ? 'Breaking gate' : bombTower !== null ? (bombTower.type === 'tower' ? towersLabel() : 'Clearing the walls') : laddersUp(c) ? 'Ladders up' : 'Raising ladders';
  writeLine(c.army, b, c.cx, c.cz, piece?.x ?? o.cx, piece?.z ?? o.cz);
}

/** "Breaking towers (3 left)": the seen towers over the way in (towerList, stormTowers first), so the wait reads as progress. */
const towersLabel = (): string => (towerList.length > 0 ? `Breaking towers (${towerList.length} left)` : 'Breaking towers');

/** The pavises an army's squads set up at its siege (runtime only, as `opens`). */
const pavises = new WeakMap<Brain, Fieldwork[]>();
/** A pavise with no squad of the army within this of it is taken away (m). */
const PAVISE_LEFT = 12;

/** Wall pieces an army leaves out at its siege (runtime only, as `opens`). */
interface Dead {
  serial: number;
  /** When the siege last got somewhere. */
  at: number;
  /** How many pieces were seen when their ground was last looked at. */
  seen: number;
  /** When the wall piece for the ladders was first known. */
  ladderAt: number;
  pieces: Set<number>;
}
const dead = new WeakMap<Brain, Dead>();
/** Nobody hurt the city, walked to work or moved an engine for this long: the army tries another place (s). */
const NO_PROGRESS = 60;
/** How far out of a piece its workers stand (m). */
const FOOT_OUT = 5;

const givenUp = (b: Brain, p: Building): boolean => {
  const d = dead.get(b);
  return d !== undefined && d.serial === b.serial && d.pieces.has(p.id);
};

/** True when foot at cell `from` can walk up to the outer side of piece `p`. */
function footReaches(c: Ctx, o: CityInfo, p: Building, from: number): boolean {
  const nav = c.world.map.nav;
  const out = (Math.min(p.w, p.d) * 0.5 + FOOT_OUT) / Math.max(1e-6, dist(p.x, p.z, o.cx, o.cz));
  nav.mover = c.owner;
  const ok = nav.nearestWalkableInto(p.x + (p.x - o.cx) * out, p.z + (p.z - o.cz) * out, FOOT_OUT, spot) && nav.connected(from, nav.cellAt(spot.x, spot.z));
  nav.mover = -1;
  return ok;
}

/**
 * Leaves out the pieces nobody can walk up to (a river before the wall) as they are seen, and those the siege was at when
 * it got nowhere for NO_PROGRESS. When the nearest piece is out, the siege goes on from the side of the nearest one left.
 */
function tryElsewhere(c: Ctx, o: CityInfo): void {
  const b = c.b;
  let d = dead.get(b);
  if (d === undefined || d.serial !== b.serial) dead.set(b, (d = { serial: b.serial, at: c.time, seen: 0, ladderAt: Infinity, pieces: new Set() }));
  d.at = Math.max(d.at, b.phaseAt);
  for (const p of c.world.buildings) if (p.city === o.city.id && p.hitAt > d.at) d.at = p.hitAt;
  if (c.squads.some((sq) => sq.engaged || (sq.path.length > 0 && (isEngine(sq) || atStructure(c, sq) || ditchTarget(c.world, sq))))) d.at = c.time;
  const stuck = c.time - d.at >= NO_PROGRESS;
  // Guns shoot over the water: with them only a siege that is stuck moves.
  if (!stuck && (d.seen === o.pieces.length || hasWallShooters(c))) return;
  if (stuck) {
    d.at = c.time;
    d.pieces.add(b.breachId);
    for (const sq of c.squads) if (atStructure(c, sq)) d.pieces.add(sq.targetBuilding);
  }
  d.seen = o.pieces.length;
  // Nobody left to order (the last squad runs, or the player moves it by hand).
  const foot = c.squads.find(isInfantry) ?? c.squads[0];
  if (foot === undefined) return;
  const from = c.world.map.nav.cellAt(foot.anchor.x, foot.anchor.z);
  let near: Building | null = null;
  let nearD = Infinity;
  let next: Building | null = null;
  let nextD = Infinity;
  for (const p of o.pieces) {
    if (!d.pieces.has(p.id) && !footReaches(c, o, p, from)) d.pieces.add(p.id);
    if (p.type === 'tower') continue;
    const l = dist(p.x, p.z, b.stageX, b.stageZ);
    if (l < nearD) {
      near = p;
      nearD = l;
    }
    if (l < nextD && !d.pieces.has(p.id)) {
      next = p;
      nextD = l;
    }
  }
  if (near === next) return;
  if (next === null) {
    // Nothing left to try: start over.
    d.pieces.clear();
    return;
  }
  b.breachId = -1;
  b.wallCommitted = false;
  stagePoint(c.world, c.owner, o, next.x, next.z, stage);
  b.stageX = stage.x;
  b.stageZ = stage.z;
}

/** Squad `sq` sets up free pavises in front of it, facing `f`, once per spot (`key`). */
function layPavises(c: Ctx, sq: Squad, key: number, f: number): void {
  const rec = recOf(c.st, sq);
  if (rec.pavise === key) return;
  rec.pavise = key;
  if (ownWorksNear(c.world, sq.owner, sq.anchor.x + Math.sin(f) * 2, sq.anchor.z + Math.cos(f) * 2, 3)) return;
  const n = layGuardWorks(c.world, sq, f, SIEGE_PAVISES);
  if (n === 0) return;
  let list = pavises.get(c.b);
  if (list === undefined) pavises.set(c.b, (list = []));
  list.push(...c.world.fieldworks.slice(-n));
}

/** Takes the army's pavises away that nobody stands behind any more. */
function dropPavises(c: Ctx): void {
  const list = pavises.get(c.b);
  if (list === undefined) return;
  for (let i = list.length - 1; i >= 0; i--) {
    const p = list[i]!;
    if (c.members.some((sq) => dist(sq.anchor.x, sq.anchor.z, p.x, p.z) <= PAVISE_LEFT)) continue;
    if (p.state !== 'razed') dropFieldwork(c.world, p.id);
    list.splice(i, 1);
  }
}

/** True when a ladder of the army stands against the walls. */
function laddersUp(c: Ctx): boolean {
  for (let i = 0; i < c.members.length; i++) if (siegeOf(c.members[i]!).ladder !== null) return true;
  return false;
}

/** True when the army has any siege engine, ram, ladder or gun. */
function anyEngine(c: Ctx): boolean {
  for (let i = 0; i < c.squads.length; i++) if (isEngine(c.squads[i]!)) return true;
  return false;
}

/**
 * Mantlets (combat/siegeCover.ts) for the army's foot, archers and ladder crews outside the ring, facing the city,
 * once they come within MANTLET_PAD of the reach of its walls; taken away elsewhere. Riders, the general and the
 * other engines go without.
 */
function mantlets(c: Ctx, o: CityInfo): void {
  // The walls' reach: their towers', and that of the men up there.
  let reach = 0;
  for (const p of o.pieces) if (armedTower(p) && p.state === 'done') reach = Math.max(reach, structureWeapon(p).range);
  for (const e of c.contacts) if (onWall(e.sq)) reach = Math.max(reach, shotReach(o, e));
  for (const sq of c.squads) {
    const role = roleOf(sq);
    if (role === 'cavalry' || role === 'general' || (isEngine(sq) && siegeRole(sq) !== 'ladder')) continue;
    if (outsideRing(o, sq.anchor.x, sq.anchor.z) && ringD <= reach + MANTLET_PAD) setMantlets(c.world, sq, o.cx, o.cz);
    else dropMantlets(c.world, sq);
  }
}
const MANTLET_PAD = 20;

/** How far the last point given to outsideRing lies from the nearest seen standing piece (m). */
let ringD = Infinity;

/**
 * True when (x, z) lies outside the city's ring: farther from the centre than the
 * centre of the seen standing piece nearest it (o.wallR runs out to the corner towers, so it will not do).
 */
function outsideRing(o: CityInfo, x: number, z: number): boolean {
  let best: Building | null = null;
  ringD = Infinity;
  for (let i = 0; i < o.pieces.length; i++) {
    const p = o.pieces[i]!;
    const d = footprintDistance(p, x, z);
    if (d < ringD) {
      ringD = d;
      best = p;
    }
  }
  return best !== null && dist(x, z, o.cx, o.cz) > dist(best.x, best.z, o.cx, o.cz);
}

/** The pieces the foot work at this think (footWork), in order. */
const workList: Building[] = [];

/**
 * The towers over the way in (towerList, stormTowers first) on the army's side of the
 * ring (no farther from the stage than the city's centre), or `all` of them, onto `list`: those over the
 * approach first.
 */
function overTowers(c: Ctx, o: CityInfo, list: Building[], all: boolean): void {
  const b = c.b;
  const side = all ? Infinity : dist(o.cx, o.cz, b.stageX, b.stageZ);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < towerList.length; i++) {
      const t = towerList[i]!;
      if (towerOver[i] !== (pass === 0) || list.includes(t) || givenUp(b, t) || !(dist(t.x, t.z, b.stageX, b.stageZ) <= side)) continue;
      list.push(t);
    }
  }
}

/**
 * The melee and spear squads go to work at the
 * pieces of `list` in order, at most SAPPERS at each, under their mantlets: they burn it with torches and sap
 * its foot (combat/torches.ts). A squad keeps the piece it works at while that one is on the list; squads
 * filling a ditch or holding an improvised ladder keep at it. Returns the squads at work.
 */
function footWork(c: Ctx, o: CityInfo, list: readonly Building[]): number {
  if (list.length === 0) return 0;
  guard = hasWallShooters(c) ? engineGuard(c) : null;
  let n = 0;
  workCount.length = list.length;
  workCount.fill(0);
  // A piece a gun or bolt thrower of the army shoots at is left to it: men at its foot stand in the line of
  // fire, and a flat shot waits for a clear line past friends (the guns held their fire for minutes).
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (!shootsWalls(sq) || !shootsFlat(sq)) continue;
    const k = list.findIndex((p) => p.id === sq.targetBuilding);
    if (k >= 0) workCount[k] = SAPPERS;
  }
  // Nor at a piece an enemy squad stands by outside the walls, under their cover (pieceDanger).
  // Nor, with engines to do the job, where the walls' fire would cost too much behind mantlets (workSafe). One
  // squad raises the ladder (ladderPiece).
  const engined = hasWallShooters(c);
  for (let k = 0; k < list.length; k++) {
    const p = list[k]!;
    const focus = (p.type === 'wall' || p.type === 'gate');
    if (!focus && (pieceDanger(p) || (engined && !workSafe(c, o, p)))) workCount[k] = SAPPERS;
    else if (p === ladderPiece) workCount[k] = SAPPERS - 1;
  }
  // Replace a fallen ladder bearer. If the other squads all have ongoing
  // sapping orders, waiting for a free worker leaves the ladder unused forever.
  if (ladderPiece !== null && list[0] === ladderPiece && workCount[0] === SAPPERS - 1 && !laddersUp(c)) {
    let bearer: Squad | null = null;
    let best = Infinity;
    for (let i = 0; i < c.squads.length; i++) {
      const sq = c.squads[i]!;
      const role = roleOf(sq);
      if ((role !== 'melee' && role !== 'spear') || !throwsTorches(sq) || ditchTarget(c.world, sq)) continue;
      if (sq.order.kind === 'attackBuilding' && sq.targetBuilding === ladderPiece.id) {
        bearer = null;
        break;
      }
      const d = footprintDistance(ladderPiece, sq.anchor.x, sq.anchor.z);
      if (d < best && !sq.engaged) {
        best = d;
        bearer = sq;
      }
    }
    if (bearer !== null) {
      stanceFor(bearer, 'square');
      attackStructure(c.world, c.st, bearer, ladderPiece.id);
    }
  }
  freeWorkers.length = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    if ((role !== 'melee' && role !== 'spear') || !throwsTorches(sq) || ditchTarget(c.world, sq) || sq === guard) continue;
    if (siegeOf(sq).ladder !== null) {
      n++;
      continue;
    }
    const k = sq.order.kind === 'attackBuilding' ? list.indexOf(c.world.getBuilding(sq.targetBuilding) as Building) : -1;
    // A moving gun can select a piece the infantry are already burning.
    // Keep them on it. The gun's reserved slot only blocks new arrivals.
    const keep = k >= 0 && (list[k]!.type === 'wall' || list[k]!.type === 'gate');
    if (k >= 0 && (keep || workCount[k]! < SAPPERS) && attackStructure(c.world, c.st, sq, list[k]!.id)) {
      workCount[k]!++;
      n++;
    } else freeWorkers.push(sq);
  }
  for (let i = 0; i < freeWorkers.length; i++) {
    const sq = freeWorkers[i]!;
    for (let k = 0; k < list.length; k++) {
      if (workCount[k]! >= SAPPERS) continue;
      // A wall worker stands his ground: on the hold stance he goes in alone through the gap his own piece leaves.
      stanceFor(sq, 'square');
      // With a way in open the squad first walks to the piece's outer side (OUTER_OUT beyond it, away from the
      // city's centre): sent straight at it, it goes in through the gap to the tower's inner face.
      const p = list[k]!;
      if (workOutside) {
        const d = Math.max(1e-6, dist(p.x, p.z, o.cx, o.cz));
        const ox = p.x + ((p.x - o.cx) / d) * (Math.max(p.w, p.d) * 0.5 + OUTER_OUT);
        const oz = p.z + ((p.z - o.cz) / d) * (Math.max(p.w, p.d) * 0.5 + OUTER_OUT);
        const rec = recOf(c.st, sq);
        const there = rec.kind === 'move' && sq.order.kind === 'hold' && sq.path.length === 0 && dist(rec.gx, rec.gz, ox, oz) < 4;
        if (!there && dist(sq.anchor.x, sq.anchor.z, ox, oz) > OUTER_NEAR) {
          moveTo(c.world, c.st, sq, ox, oz, Math.atan2(o.cx - ox, o.cz - oz));
          if (!busy.includes(sq)) busy.push(sq);
          workCount[k]!++;
          n++;
          break;
        }
      }
      if (attackStructure(c.world, c.st, sq, p.id)) {
        workCount[k]!++;
        n++;
      }
      break;
    }
  }
  freeWorkers.length = 0;
  return n;
}
/** The foot work at pieces from their outer side this think (a way in is open): footWork. */
let workOutside = false;
const OUTER_OUT = 5;
const OUTER_NEAR = 9;
const workCount: number[] = [];
const freeWorkers: Squad[] = [];
/** The wall piece an army with no engines raises its ladder at this think (breach), or null. */
let ladderPiece: Building | null = null;
/** An army with no engines raises a ladder first at a wall whose material saps no faster than this (integrity a second per man). */
const LADDER_SAP = 0.1;

/**
 * The wall piece an army with no engines raises its ladder at, or null: a seen standing
 * wall piece on the army's side, wide enough for a way in (GAP_MIN), of a material that saps slowly
 * (LADDER_SAP), the nearest to the stage with the fewest towers over its foot (each counts LADDER_TOWER m). The
 * breach piece itself will not do: beside a gate it is often a short end piece, or the gate.
 */
function ladderWall(c: Ctx, o: CityInfo): Building | null {
  const inner = o.innerBreach;
  if (inner !== null) return inner.type === 'wall' && inner.w >= GAP_MIN && SAP[torchMaterial(inner)] <= LADDER_SAP ? inner : null;
  const b = c.b;
  const side = dist(o.cx, o.cz, b.stageX, b.stageZ);
  let best: Building | null = null;
  let bestS = Infinity;
  for (let i = 0; i < o.pieces.length; i++) {
    const p = o.pieces[i]!;
    if (p.type !== 'wall' || p.w < GAP_MIN || SAP[torchMaterial(p)] > LADDER_SAP || givenUp(b, p)) continue;
    const d = dist(p.x, p.z, b.stageX, b.stageZ);
    if (d > side) continue;
    const s = d + LADDER_TOWER * overApproach(c, o, p);
    if (s < bestS) {
      bestS = s;
      best = p;
    }
  }
  return best;
}
const LADDER_TOWER = 15;
/**
 * The foot of an army with engines work at a piece only while the walls' fire at its foot
 * (coverDps), with WORK_LEAK of it coming through the mantlets, takes no more than WORK_BEAR of the HP of the
 * army's foot in a minute. Under more they left a third of their men at the wall in a minute, for a tower the
 * engines broke anyway.
 */
const WORK_BEAR = 0.1;
const WORK_LEAK = 1 - MANTLET_COVER.bullet;

/** True when the foot may work at piece `p` (WORK_BEAR). */
function workSafe(c: Ctx, o: CityInfo, p: Building): boolean {
  nearestOnFootprint(p, c.b.stageX, c.b.stageZ, face);
  return coverDps(c, o, face.x + face.nx * 2, face.z + face.nz * 2) * WORK_LEAK * 60 <= WORK_BEAR * stormHp(c);
}

/** At most this many foot squads serve one engine, standing HELP_BACK behind it and HELP_SIDE to its sides (m). */
const HELP_SQUADS = 4;
const HELP_BACK = 7;
const HELP_SIDE = 9;
/** Somebody works at the walls this think (foot at a piece, a ram at the gate, a ladder): the archers' line covers them (lineSpots). */
let coverNeed = false;
/** The squads on battery work this think (battery), the engines they serve and how many serve each. */
const helpList: Squad[] = [];
const engList: Squad[] = [];
const helpCount: number[] = [];

/**
 * Battery work. The melee
 * and spear squads (and with `archers` the bow and gun squads) with no work at the walls this think (not the engines' guard, not at a piece, a ditch or a
 * ladder) go to the engines that shoot walls, at most HELP_SQUADS to each, and stand beside and behind them,
 * out of their line of fire. There they serve the piece (combat/siegeCover.ts helpEngine: it sets up and loads
 * faster) and are its guard: a sally at the engines meets them first. A squad keeps its engine and walks with
 * it to its next stand. Returns the squads (empty with no engine).
 */
function battery(c: Ctx, o: CityInfo, archers: boolean): Squad[] {
  helpList.length = 0;
  engList.length = 0;
  for (let i = 0; i < c.squads.length; i++) if (shootsWalls(c.squads[i]!)) engList.push(c.squads[i]!);
  if (engList.length === 0) return helpList;
  helpCount.length = engList.length;
  helpCount.fill(0);
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    if ((role !== 'melee' && role !== 'spear' && !(archers && role === 'ranged')) || sq === guard || sq.engaged) continue;
    if (ditchTarget(c.world, sq) || siegeOf(sq).ladder !== null || (wasTold(sq) && atStructure(c, sq))) continue;
    // An archer with a live shot keeps it.
    if (role === 'ranged' && keepsShot(c, sq)) continue;
    const mine = batteryOf(c.world, sq);
    let best = -1;
    let bestS = Infinity;
    for (let k = 0; k < engList.length; k++) {
      if (helpCount[k]! >= HELP_SQUADS) continue;
      const e = engList[k]!;
      const s = e.id === mine ? -1 : dist(sq.anchor.x, sq.anchor.z, e.anchor.x, e.anchor.z) + helpCount[k]! * 40;
      if (s < bestS) {
        bestS = s;
        best = k;
      }
    }
    if (best < 0) continue;
    const e = engList[best]!;
    const n = helpCount[best]!++;
    const st = standSq.indexOf(e);
    const gx = st >= 0 ? standX[st]! : posOf(e).x;
    const gz = st >= 0 ? standZ[st]! : posOf(e).z;
    const t = st >= 0 ? standT[st]! : undefined;
    let ux = (t !== undefined ? t.x : o.cx) - gx;
    let uz = (t !== undefined ? t.z : o.cz) - gz;
    const l = Math.max(1e-6, Math.hypot(ux, uz));
    ux /= l;
    uz /= l;
    const back = n >= 2 ? HELP_BACK * 2.2 : HELP_BACK;
    const side = (n % 2 === 0 ? 1 : -1) * (n >= 2 ? HELP_SIDE * 0.6 : HELP_SIDE);
    if (role === 'ranged') stopVolley(c.world, sq);
    // Also back from nearer the city (not post): halted there it stood in the guns' line of fire and served none.
    stanceFor(sq, 'hold');
    moveTo(c.world, c.st, sq, gx - ux * back + uz * side, gz - uz * back - ux * side, Math.atan2(ux, uz));
    if (dist(sq.anchor.x, sq.anchor.z, posOf(e).x, posOf(e).z) <= HELP_REACH + 4) helpEngine(c.world, sq, e);
    helpList.push(sq);
  }
  return helpList;
}
/** The squad kept back from the work this think to brace before the engines (engineGuard), or null. */
let guard: Squad | null = null;

/**
 * While the foot work at the walls, the first spear squad (else melee squad that
 * braces) of an army whose engines shoot the walls stays back and braces before the engines against a sally
 * (brace): with every foot squad at the walls a sally killed the engine crews.
 */
function engineGuard(c: Ctx): Squad | null {
  let melee: Squad | null = null;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (ditchTarget(c.world, sq) || siegeOf(sq).ladder !== null) continue;
    const role = roleOf(sq);
    if (role === 'spear') return sq;
    if (melee === null && role === 'melee' && canBrace(sq)) melee = sq;
  }
  return melee;
}

/**
 * An army with no engines makes its own ladders (MAKE_LADDERS, free): then the first
 * foot squad at work within LADDER_AT of wall piece `p` raises one against it (combat/ladders.ts; the piece
 * opens to the army while the squad holds it there). True when one stands.
 */
function improvise(c: Ctx, p: Building | null): boolean {
  if (p === null || p.type !== 'wall' || p.w < GAP_MIN) return false;
  for (let i = 0; i < c.squads.length; i++) if (siegeOf(c.squads[i]!).ladder !== null) return true;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    if (role !== 'melee' && role !== 'spear') continue;
    if (sq.order.kind !== 'attackBuilding' || sq.targetBuilding !== p.id || sq.path.length > 0) continue;
    if (footprintDistance(p, sq.anchor.x, sq.anchor.z) > LADDER_AT) continue;
    raiseLadder(c.world, sq, p);
    return siegeOf(sq).ladder !== null;
  }
  return false;
}

/** The point the archers cover in the storm and while the engines break towers: the breach, else the nearest gate, else the walls on the army's side. */
function coverPoint(c: Ctx, o: CityInfo): Building | null {
  const b = c.b;
  const cur = c.world.getBuilding(b.breachId);
  if (cur !== undefined && cur.city === o.city.id) return cur;
  return breachPiece(o, b.stageX, b.stageZ, true);
}

/** Archer squads of the support line (filled by cover), and the brace line (filled by brace). */
const shooterList: Squad[] = [];
const braceList: Squad[] = [];
/** Where the lines measure from: a point and the unit vector out from it toward the stage. */
const from = { x: 0, z: 0, ux: 0, uz: 1 };
/** The support line's mean distance out from `from` this think (m), 0 when cover sent nobody. */
let supportOut = 0;
/** How far out from `from` the lines stand out of reach this think (standOff), NaN before it is measured. */
let standOut = Number.NaN;
const face: RectPoint = { x: 0, z: 0, nx: 0, nz: 0 };

/**
 * Where the lines at piece `p` measure from: the seen men on the walls within WALL_MEN_NEAR of
 * it (their mean place on the wall walk), else the face of `p` toward the stage; and the way out from
 * there toward the stage (from the city's centre through the piece when the stage is on the point).
 */
function lineFrom(c: Ctx, o: CityInfo, p: Building): void {
  const b = c.b;
  let sx = 0;
  let sz = 0;
  let n = 0;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    // Men on the walls seen lately count too (they stay at their posts).
    if (!onWall(e.sq) || footprintDistance(p, e.x, e.z) > WALL_MEN_NEAR) continue;
    sx += e.x;
    sz += e.z;
    n++;
  }
  nearestOnFootprint(p, b.stageX, b.stageZ, face);
  // Never from behind the piece's face (men on the next wall of a tight ring stand inside of it).
  if (n > 0 && (sx / n - face.x) * (b.stageX - face.x) + (sz / n - face.z) * (b.stageZ - face.z) >= 0) {
    from.x = sx / n;
    from.z = sz / n;
  } else {
    from.x = face.x;
    from.z = face.z;
  }
  let ux = b.stageX - from.x;
  let uz = b.stageZ - from.z;
  if (Math.hypot(ux, uz) < 1e-6) {
    ux = p.x - o.cx;
    uz = p.z - o.cz;
  }
  const l = Math.max(1e-6, Math.hypot(ux, uz));
  from.ux = ux / l;
  from.uz = uz / l;
}

/**
 * The archers' support line: foot archers, crossbows and gunners stand in a line
 * SUPPORT_SHARE of their range out from the men on the walls by piece `p` (lineFrom; its
 * face when none are seen), on the army's side, facing it; once there they set up free pavises in
 * front (fieldworks layGuardWorks with SIEGE_PAVISES, once per spot) and shoot back at the defenders in
 * range, those on the walls first. Returns the squads sent (null when none, or no piece). The
 * line walks up to its spots only when the way in is `open` (the storm), when the army
 * has no engine to break towers, or once no tower covers any of its spots; else it stands BRACE_AHEAD
 * behind the brace line, out of reach of the towers and the wall men (standOff), with its pavises.
 */
function cover(c: Ctx, o: CityInfo, p: Building | null, open = false): Squad[] | null {
  if (p === null) {
    shooterList.length = 0;
    supportOut = 0;
    standOut = Number.NaN;
    return null;
  }
  if (!lineSpots(c, o, p, open)) return null;
  const up = lineUp;
  const f = Math.atan2(-from.ux, -from.uz);
  const key = c.b.serial * 1e6 + p.id;
  for (let k = 0; k < shooterList.length; k++) {
    const sq = shooterList[k]!;
    const rec = recOf(c.st, sq);
    // Every other squad (all with no man on the walls in range) volleys at a tower over
    // the way in, to suppress it (siegeCover.ts); the others shoot the men on the walls.
    const tower = up ? volleyPick(c, sq, k) : null;
    if (tower === null) stopVolley(c.world, sq);
    // Keep a shot on the wall even under a tower. Never chase a defender out of range.
    if (up && !tower && rec.kind === 'attack' && shootWall(c, o, sq)) continue;
    // Shooting a defender in range: keep at it (on the line up only).
    if (tower === null && up && rec.kind === 'attack' && sq.order.kind === 'attack' && inRange(c, sq, rec.target) && towersReaching(o, spotX[k]!, spotZ[k]!, TOWER_PAD) === 0) continue;
    stanceFor(sq, 'square');
    moveTo(c.world, c.st, sq, spotX[k]!, spotZ[k]!, f);
    if (sq.order.kind !== 'hold' || sq.path.length > 0 || dist(sq.anchor.x, sq.anchor.z, rec.ex, rec.ez) > AT_SPOT) continue;
    // At the spot: pavises in front (once per spot), then shoot back.
    layPavises(c, sq, key, f);
    // In a tower's reach the squad holds its spot and shoots what its stand ground
    // stance picks (an attack order walked it on to the foot of the wall, into every tower's fire).
    if (tower !== null) volleyAt(c.world, sq, tower);
    else if (up && !shootWall(c, o, sq) && towersReaching(o, spotX[k]!, spotZ[k]!, TOWER_PAD) === 0) shootBack(c, sq);
  }
  return shooterList;
}

/**
 * The tower of towerList support squad `sq` (the k-th) volleys at, or null: the nearest
 * within SHOOT_SHARE of its range; none for every even squad while a man on the walls is in range (they shoot
 * the men), nor for volley weapons (guns fire by rank at squads).
 */
function volleyPick(c: Ctx, sq: Squad, k: number): Building | null {
  // Gun squads volley at a tower too (guns: ranged.ts structureVolley), and in the storm volley
  // (volleyAll, stormVolley) every squad takes a tower, none the men on the walls.
  if (sq.type.ranged === null) return null;
  const r = RANGED[sq.type.ranged].range * SHOOT_SHARE;
  if (k % 2 === 0 && !volleyAll) {
    for (let j = 0; j < c.contacts.length; j++) {
      const e = c.contacts[j]!;
      if (e.visible && onWall(e.sq) && dist(e.x, e.z, sq.anchor.x, sq.anchor.z) <= r) return null;
    }
  }
  let best: Building | null = null;
  let bestD = r;
  for (let i = 0; i < towerList.length; i++) {
    const t = towerList[i]!;
    const d = footprintDistance(t, sq.anchor.x, sq.anchor.z);
    if (d <= bestD) {
      bestD = d;
      best = t;
    }
  }
  return best;
}

/** The support line's spots this think (lineSpots), by shooterList index, and whether it stands up at its range. */
const spotX: number[] = [];
const spotZ: number[] = [];
let lineUp = false;

/**
 * The support line at piece `p` (cover): its squads into shooterList, their spots
 * into spotX and spotZ, lineUp, supportOut and standOut. Up at SUPPORT_SHARE of their range when `open`,
 * when the army has no engine that breaks walls, or when no seen tower covers any spot; else out of reach
 * BRACE_AHEAD behind the brace line (standOff). False when the army has no shooters.
 */
function lineSpots(c: Ctx, o: CityInfo, p: Building, open: boolean): boolean {
  shooterList.length = 0;
  supportOut = 0;
  standOut = Number.NaN;
  lineUp = false;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    // Not the archers on battery work this think (battery).
    if (roleOf(sq) === 'ranged' && !helpList.includes(sq)) shooterList.push(sq);
  }
  if (shooterList.length === 0) return false;
  lineFrom(c, o, p);
  const ux = from.ux;
  const uz = from.uz;
  const f = Math.atan2(-ux, -uz);
  const rx = Math.cos(f);
  const rz = -Math.sin(f);
  let width = 0;
  for (let k = 0; k < shooterList.length; k++) width += lineWidth(shooterList[k]!) + (k > 0 ? SUPPORT_GAP : 0);
  let up = open || !hasWallShooters(c);
  let lat = -width / 2;
  // And only while somebody works at the walls (coverNeed).
  for (let k = 0; k < shooterList.length && !up && coverNeed; k++) {
    const sq = shooterList[k]!;
    const w = lineWidth(sq);
    const out = (sq.type.ranged !== null ? RANGED[sq.type.ranged].range : 40) * SUPPORT_SHARE;
    const sx = from.x + ux * out + rx * (lat + w / 2);
    const sz = from.z + uz * out + rz * (lat + w / 2);
    // Behind mantlets and pavises the line walks up into the reach of the men on the
    // walls and of one tower, which it suppresses (volleyPick). Round shot (no mantlet stops it) keeps it back.
    if (towersReaching(o, sx, sz, TOWER_PAD) > LINE_TOWERS || heavyAt(o, sx, sz)) break;
    lat += w + SUPPORT_GAP;
    if (k === shooterList.length - 1) up = true;
  }
  if (!up) standOut = standOff(c, o);
  lineUp = up;
  spotX.length = shooterList.length;
  spotZ.length = shooterList.length;
  lat = -width / 2;
  for (let k = 0; k < shooterList.length; k++) {
    const sq = shooterList[k]!;
    const w = lineWidth(sq);
    const range = sq.type.ranged !== null ? RANGED[sq.type.ranged].range : 40;
    const out = up ? range * SUPPORT_SHARE : standOut + BRACE_AHEAD;
    supportOut += out / shooterList.length;
    spotX[k] = from.x + ux * out + rx * (lat + w / 2);
    spotZ[k] = from.z + uz * out + rz * (lat + w / 2);
    lat += w + SUPPORT_GAP;
  }
  // Out of the guns' lines of fire (laneShift).
  const s = laneShift(c, shooterList, spotX, spotZ, rx, rz);
  for (let k = 0; k < shooterList.length; k++) {
    spotX[k] = spotX[k]! + rx * s;
    spotZ[k] = spotZ[k]! + rz * s;
  }
  return true;
}

/** The fire lanes of the army's flat-shooting engines this think (gun to the structure it batters), as segments. */
const laneAx: number[] = [];
const laneAz: number[] = [];
const laneBx: number[] = [];
const laneBz: number[] = [];
const lanePt: RectPoint = { x: 0, z: 0, nx: 0, nz: 0 };

/**
 * How far along the line (rx, rz) squads `list` at (xs, zs)
 * shift so that none stands within half its frontage plus LANE_CLEAR of a fire lane of the army's
 * flat-shooting engines (a gun holds its shot while friends stand in its line, ranged.ts lineClear: the
 * brace line in front of the guns held them up to 50 s a shot), and no shifted spot is in reach
 * (reached). Steps STANDOFF_STEP each way, nearer first, up to LANE_SHIFT_MAX; 0 when none is needed or
 * none is found.
 */
function laneShift(c: Ctx, list: readonly Squad[], xs: readonly number[], zs: readonly number[], rx: number, rz: number): number {
  laneAx.length = 0;
  laneAz.length = 0;
  laneBx.length = 0;
  laneBz.length = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (!shootsWalls(sq) || !shootsFlat(sq)) continue;
    const t = c.world.getBuilding(sq.targetBuilding);
    if (t === undefined || t.state === 'razed') continue;
    const { x: gx, z: gz } = posOf(sq);
    nearestOnFootprint(t, gx, gz, lanePt);
    laneAx.push(gx);
    laneAz.push(gz);
    laneBx.push(lanePt.x);
    laneBz.push(lanePt.z);
  }
  if (laneAx.length === 0) return 0;
  for (let k = 0; k <= LANE_SHIFT_MAX / STANDOFF_STEP; k++) {
    for (let side = 1; side >= -1; side -= 2) {
      const s = side * k * STANDOFF_STEP;
      let ok = true;
      for (let j = 0; j < list.length && ok; j++) {
        const x = xs[j]! + rx * s;
        const z = zs[j]! + rz * s;
        const r = lineWidth(list[j]!) / 2 + LANE_CLEAR;
        for (let l = 0; l < laneAx.length && ok; l++) if (segDist2(x, z, laneAx[l]!, laneAz[l]!, laneBx[l]!, laneBz[l]!) < r * r) ok = false;
      }
      if (ok) return s;
      if (k === 0) break;
    }
  }
  return 0;
}

/**
 * How far enemy `e` shoots at the army outside the walls (m): a man on the walls his
 * weapon's range times wallRangeMult; a shooter on the ground inside the ring (the men of a razed wall
 * piece shoot on from there) his range; -1 for anyone else.
 */
function shotReach(o: CityInfo, e: Contact): number {
  const w = e.sq.type.ranged;
  if (w === null) return -1;
  if (onWall(e.sq)) return RANGED[w].range * wallRangeMult(e.sq);
  if (!e.military || e.siege || o.wallR <= 0 || dist(e.x, e.z, o.cx, o.cz) > o.wallR) return -1;
  return RANGED[w].range;
}

/**
 * True while the support line at piece `p` may stand up (lineSpots) and a squad of
 * it is still on its way there: the storm waits for its cover, and the archers on their spots see the
 * men on the walls and the towers behind for the engines.
 */
function coverWalking(c: Ctx, o: CityInfo, p: Building | null): boolean {
  if (p === null || !lineSpots(c, o, p, false) || !lineUp) return false;
  for (let k = 0; k < shooterList.length; k++) {
    const sq = shooterList[k]!;
    // Only while it walks (one that stopped beside a blocked spot held the storm for good).
    if (dist(sq.anchor.x, sq.anchor.z, spotX[k]!, spotZ[k]!) > 2 * AT_SPOT && (sq.order.kind === 'move' || sq.path.length > 0)) return true;
  }
  return false;
}

/**
 * True when (x, z) lies within REACH_PAD of the reach of a seen tower of the city
 * (towersReaching) or of a seen enemy man on a wall (his weapon's range times wallRangeMult). Or of an enemy shooter on the ground inside the ring (shotReach).
 */
function reached(c: Ctx, o: CityInfo, x: number, z: number): boolean {
  if (towersReaching(o, x, z, REACH_PAD) > 0) return true;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    const r = shotReach(o, e);
    if (r >= 0 && dist(e.x, e.z, x, z) <= r + REACH_PAD) return true;
  }
  return false;
}

/**
 * How far out from `from` (lineFrom, along its way out) a line STANDOFF_HALF to each
 * side of it stands out of reach (reached), stepping out STANDOFF_STEP from BRACE_MIN to STANDOFF_MAX (m).
 * With no man on the walls seen, they are taken to reach WALL_REACH_GUESS out from `from`.
 */
function standOff(c: Ctx, o: CityInfo): number {
  let seen = false;
  for (let k = 0; k < c.contacts.length && !seen; k++) {
    const e = c.contacts[k]!;
    if (shotReach(o, e) >= 0) seen = true;
  }
  const rx = from.uz;
  const rz = -from.ux;
  for (let d = BRACE_MIN; d < STANDOFF_MAX; d += STANDOFF_STEP) {
    if (!seen && d < WALL_REACH_GUESS + REACH_PAD) continue;
    let ok = true;
    for (let k = -1; k <= 1 && ok; k++) {
      if (reached(c, o, from.x + from.ux * d + rx * STANDOFF_HALF * k, from.z + from.uz * d + rz * STANDOFF_HALF * k)) ok = false;
    }
    if (ok) return d;
  }
  return STANDOFF_MAX;
}

/**
 * The brace line. Spears, pikes and other bracing foot (combat/gear canBrace) stand
 * in a line BRACE_AHEAD in front of the archers' support line at piece `p` (cover ran this think and
 * sent `shooters`), or BRACE_ENGINES in front of the engines without archers, facing the walls (a
 * standing spear squad braces against a charge by itself, combat/charge.ts): a sally meets the spears
 * first. Squads at a structure (torches, a ditch) are left to it. Returns the squads sent (null when
 * none, or nowhere to stand: no archers and no engines). Never inside the reach
 * of the towers and the men on the walls (standOff): the spears stand out of reach in front of the
 * archers there, or behind them once the archers have walked up.
 */
function brace(c: Ctx, o: CityInfo, p: Building, shooters: readonly Squad[] | null): Squad[] | null {
  braceList.length = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    if (role !== 'spear' && !(role === 'melee' && canBrace(sq))) continue;
    if (sq !== guard && recOf(c.st, sq).kind === 'building' && sq.order.kind === 'attackBuilding') continue;
    if (helpList.includes(sq)) continue;
    // Whoever a fight took up to the piece works at it: no walk back out through the fire.
    if (c.b.wallCommitted && footprintDistance(p, sq.anchor.x, sq.anchor.z) < COLUMN_NEAR && attackStructure(c.world, c.st, sq, p.id)) continue;
    braceList.push(sq);
  }
  if (braceList.length === 0) return null;
  let out: number;
  if (shooters !== null && supportOut > 0) out = supportOut - BRACE_AHEAD;
  else {
    lineFrom(c, o, p);
    let d = 0;
    let n = 0;
    for (let i = 0; i < c.squads.length; i++) {
      const sq = c.squads[i]!;
      if (!shootsWalls(sq)) continue;
      d += (sq.anchor.x - from.x) * from.ux + (sq.anchor.z - from.z) * from.uz;
      n++;
    }
    if (n === 0) {
      braceList.length = 0;
      return null;
    }
    out = d / n - BRACE_ENGINES;
  }
  out = Math.max(BRACE_MIN, out);
  // Out of reach of the towers and the wall men while the engines work (the storm column goes in).
  if (standOut !== standOut) standOut = standOff(c, o);
  out = Math.max(out, standOut);
  const x = from.x + from.ux * out;
  const z = from.z + from.uz * out;
  const f = Math.atan2(-from.ux, -from.uz);
  lineSlots(braceList, x, z, f);
  // Out of the guns' lines of fire (laneShift).
  const lx = Math.cos(f);
  const lz = -Math.sin(f);
  const s = laneShift(c, braceList, slotX, slotZ, lx, lz);
  for (let i = 0; i < braceList.length; i++) {
    slotX[i] = slotX[i]! + lx * s;
    slotZ[i] = slotZ[i]! + lz * s;
  }
  const key = c.b.serial * 1e6 + p.id;
  for (let i = 0; i < braceList.length; i++) {
    const sq = braceList[i]!;
    post(c, o, sq, slotX[i]!, slotZ[i]!, f);
    // At the spot: free pavises in front as the archers have (once per spot), against the arrows from the walls.
    const rec = recOf(c.st, sq);
    if (sq.order.kind !== 'hold' || sq.path.length > 0 || dist(sq.anchor.x, sq.anchor.z, rec.ex, rec.ez) > AT_SPOT) continue;
    layPavises(c, sq, key, f);
  }
  return braceList;
}

/** Frontage of a squad in its current layout plus a little (m). */
const lineWidth = (sq: Squad): number => sq.files * sq.type.spacing * 1.1 + 1;

/** True when enemy squad `id` is seen and within SHOOT_SHARE of the squad's range. */
function inRange(c: Ctx, sq: Squad, id: number): boolean {
  if (sq.type.ranged === null) return false;
  const r = RANGED[sq.type.ranged].range * SHOOT_SHARE;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (e.id === id) return e.visible && dist(e.x, e.z, sq.anchor.x, sq.anchor.z) <= r;
  }
  return false;
}

/** Give a ranged squad a real shot at the target city's wall walk. The closest living defender
 * counts for range, and a squad keeps its current mark while it can still hit it.
 */
function shootWall(c: Ctx, o: CityInfo, sq: Squad): boolean {
  if (sq.type.ranged === null || sq.engaged || usesOwnTargets(sq)) return false;
  const sc = squadCombatOf(sq);
  const range = shotRange(sq, sc);
  let target = -1;
  let best = Infinity;
  for (const e of c.contacts) {
    if (!e.visible || !e.military || !onWall(e.sq) || wallCity(e.sq) !== o.city.id || screened(e.sq)) continue;
    const gap = shotGap(sq, sc, e.sq);
    if (gap > range) continue;
    if (e.id === sq.target) {
      target = e.id;
      break;
    }
    if (gap < best) {
      best = gap;
      target = e.id;
    }
  }
  if (target < 0 || !attackSquad(c.world, c.st, sq, target)) return false;
  stopVolley(c.world, sq);
  return true;
}

/** Without a wall target, the support line returns fire on the nearest enemy shooter. */
function shootBack(c: Ctx, sq: Squad): void {
  if (sq.type.ranged === null) return;
  const r = RANGED[sq.type.ranged].range * SHOOT_SHARE;
  let best = -1;
  let bestS = r;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    // Not a general his guard screens (combat/screen.ts).
    if (!e.visible || !e.military || !e.ranged || onWall(e.sq) || screened(e.sq)) continue;
    const d = dist(e.x, e.z, sq.anchor.x, sq.anchor.z);
    if (d <= bestS) {
      bestS = d;
      best = e.id;
    }
  }
  if (best >= 0) attackSquad(c.world, c.st, sq, best);
}

/** The army's squads but those in `list` (a scratch list). */
function restOf(c: Ctx, list: readonly Squad[] | null): Squad[] {
  rest.length = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (list === null || !list.includes(sq)) rest.push(sq);
  }
  return rest;
}

/**
 * The general's rally before the storm, for the storm group only (melee, spears, riders and the
 * general at the stage) while the archers and engines go on at the walls. True while it holds.
 */
function stormRally(c: Ctx, o: CityInfo): boolean {
  part.length = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const role = roleOf(c.squads[i]!);
    if (role === 'melee' || role === 'spear' || role === 'cavalry' || role === 'general') part.push(c.squads[i]!);
  }
  if (part.length === c.squads.length) return rallyBefore(c, o.cx, o.cz);
  const hold = withSquads(c, part, () => rallyBefore(c, o.cx, o.cz));
  if (!hold) return false;
  // The archers keep covering and the engines keep at their work while the general rides.
  cover(c, o, coverPoint(c, o), true);
  engines(c, o);
  return true;
}

/** True when the melee of the army stand inside the walls (on mean), or it has no melee. */
function footInside(c: Ctx, o: CityInfo): boolean {
  let d = 0;
  let n = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    if (role !== 'melee' && role !== 'spear') continue;
    d += dist(sq.anchor.x, sq.anchor.z, o.cx, o.cz);
    n++;
  }
  return n === 0 || d / n < Math.max(o.wallR, 10);
}

/** Reserve the hall party before the fight assigns every squad a defender. Once the way is
 * clear, Siege can resume demolishing other buildings with spare troops inside the square.
 */
function assaultParty(c: Ctx, o: CityInfo, contested: boolean): boolean {
  const capital = o.city.capital && !hallBreached(c.world, o.city);
  // The ground fight leaves out the men on the walls: half the archers shoot them. Once nobody else is left in a town
  // that needs no burnt hall, a full company on foot stands in the square instead; fewer than that still shoot.
  const foot = c.squads.reduce((n, sq) => n + (isInfantry(sq) ? aliveMen(sq) : 0), 0);
  if ((contested || capital || foot < CAPTURE.fullCompany) && o.pieces.length > 0 && c.contacts.some((e) => e.visible && onWall(e.sq) && wallCity(e.sq) === o.city.id)) {
    const archers = c.squads.filter((sq) => sq.type.ranged !== null && (roleOf(sq) === 'ranged' || roleOf(sq) === 'cavalry'));
    let slots = Math.ceil(archers.length / 2);
    for (const sq of archers) {
      if (!shootWall(c, o, sq)) continue;
      c.squads.splice(c.squads.indexOf(sq), 1);
      detached.push(sq);
      if (--slots === 0) break;
    }
    contested = true;
  }
  if (contested && capital && torchHall(c, o, detached)) return true;
  if (c.army.order.kind === 'siege' && !capital && gapOf(c, o)?.state === 'razed') {
    razeAfterEntry(c, o.city, detached);
  }
  return false;
}

/**
 * The storm: the melee and spears (and the engines on the towers) go at the defenders within `reach`;
 * the archers shoot over them from the support line and follow once the foot are inside (or after
 * ARCHER_FOLLOW); the riders guard the flanks of the breach and run down what comes out there.
 * Through a breach the melee and spears go in as a column, spears in
 * front (column), and the ladders stay up.
 */
function storm(c: Ctx, o: CityInfo, reach: number): void {
  const b = c.b;
  // Mantlets until inside the ring.
  mantlets(c, o);
  assaultParty(c, o, true);
  const p = coverPoint(c, o);
  const hostileWall = c.contacts.some((e) => e.visible && e.ranged && onWall(e.sq) && dist(e.x, e.z, o.cx, o.cz) < reach);
  const follow = (!hostileWall && footInside(c, o)) || c.time - b.stormAt >= ARCHER_FOLLOW;
  const shooters = follow ? null : cover(c, o, p, true);
  if (follow) for (let i = 0; i < c.squads.length; i++) stopVolley(c.world, c.squads[i]!);
  // The riders: flank posts beside the breach (or the line's wings at the stage when no piece is known).
  part.length = 0;
  // They keep the flanks covered while the foot go in, and finish the fight when the foot fell.
  const flank = o.pieces.length > 0 && c.squads.some((sq) => roleOf(sq) === 'melee' || roleOf(sq) === 'spear');
  if (flank) for (let i = 0; i < c.squads.length; i++) if (roleOf(c.squads[i]!) === 'cavalry') part.push(c.squads[i]!);
  // The storm group: everyone else. But a foot squad holding an improvised ladder holds
  // it on (taken off its piece, the ladder falls and the way in shuts).
  const stormers = restOf(c, shooters);
  for (let i = stormers.length - 1; i >= 0; i--) {
    const sq = stormers[i]!;
    const l = isEngine(sq) ? null : siegeOf(sq).ladder;
    if (l !== null) attackStructure(c.world, c.st, sq, l.building.id);
    if ((flank && roleOf(sq) === 'cavalry') || l !== null) stormers.splice(i, 1);
  }
  const gap = gapOf(c, o);
  withSquads(c, stormers, () => {
    beginFight();
    addDefenders(c, o, reach);
    engines(c, o);
    if (gap !== null && !column(c, o, gap)) return;
    fight(c, Number.NaN, Number.NaN, Infinity, true);
  });
  if (part.length > 0) withSquads(c, part, () => flanks(c, o, p));
}

/** Melee and spear squads of the storm column, spears first (scratch). */
const columnList: Squad[] = [];

/**
 * The storm column at `gap`. The melee and spears (spears first) gather two abreast out from the gap toward the
 * stage and go in as one mass: once COLUMN_SHARE of them stand near it (or inside), one is in a melee, or
 * COLUMN_WAIT s after the storm began. True when it goes in (or has no foot).
 */
function column(c: Ctx, o: CityInfo, gap: Building): boolean {
  columnList.length = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < c.squads.length; i++) {
      const sq = c.squads[i]!;
      if (roleOf(sq) === (pass === 0 ? 'spear' : 'melee')) columnList.push(sq);
    }
  }
  if (columnList.length === 0) return true;
  let near = 0;
  for (const sq of columnList) {
    if (sq.engaged) return true;
    if (footprintDistance(gap, sq.anchor.x, sq.anchor.z) < COLUMN_NEAR || dist(sq.anchor.x, sq.anchor.z, o.cx, o.cz) < o.wallR - 4) near++;
  }
  if (near >= columnList.length * COLUMN_SHARE || c.time - c.b.stormAt > COLUMN_WAIT) return true;
  const b = c.b;
  nearestOnFootprint(gap, b.stageX, b.stageZ, face);
  let ux = b.stageX - face.x;
  let uz = b.stageZ - face.z;
  const l = Math.max(1e-6, Math.hypot(ux, uz));
  ux /= l;
  uz /= l;
  const f = Math.atan2(-ux, -uz);
  for (let i = 0; i < columnList.length; i++) {
    const sq = columnList[i]!;
    const out = COLUMN_OUT + (i >> 1) * COLUMN_GAP;
    const lat = columnList.length > 1 ? (i % 2 === 0 ? COLUMN_LAT : -COLUMN_LAT) : 0;
    stanceFor(sq, 'hold');
    moveTo(c.world, c.st, sq, face.x + ux * out + uz * lat, face.z + uz * out - ux * lat, f);
  }
  return false;
}

/** Riders on two flank posts beside the breach, facing the walls, fighting what comes out near them. */
function flanks(c: Ctx, o: CityInfo, p: Building | null): void {
  const b = c.b;
  const px = p !== null ? p.x : o.cx + ((b.stageX - o.cx) / Math.max(1, dist(b.stageX, b.stageZ, o.cx, o.cz))) * o.wallR;
  const pz = p !== null ? p.z : o.cz + ((b.stageZ - o.cz) / Math.max(1, dist(b.stageX, b.stageZ, o.cx, o.cz))) * o.wallR;
  let ux = b.stageX - px;
  let uz = b.stageZ - pz;
  const n = Math.max(1e-6, Math.hypot(ux, uz));
  ux /= n;
  uz /= n;
  const f = Math.atan2(-ux, -uz);
  const rx = Math.cos(f);
  const rz = -Math.sin(f);
  const out = FLANK_OUT;
  slotX.length = c.squads.length;
  slotZ.length = c.squads.length;
  for (let i = 0; i < c.squads.length; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const lat = side * (FLANK_SIDE + Math.floor(i / 2) * 12);
    slotX[i] = px + ux * out + rx * lat;
    slotZ[i] = pz + uz * out + rz * lat;
  }
  beginFight();
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (!e.visible || dist(e.x, e.z, o.cx, o.cz) <= o.wallR + 4) continue;
    for (let i = 0; i < c.squads.length; i++) {
      if (dist(e.x, e.z, slotX[i]!, slotZ[i]!) < SALLY_REACH) {
        addTarget(e);
        break;
      }
    }
  }
  setHomes(slotX, slotZ, SALLY_REACH);
  const sent = targetCount() > 0 ? fight(c) : 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (sent > 0 && recOf(c.st, sq).kind === 'attack') continue;
    stanceFor(sq, 'hold');
    moveTo(c.world, c.st, sq, slotX[i]!, slotZ[i]!, f);
  }
}

/**
 * Send the army's torch throwers at a building (TECH 33, torches): melee and spear squads, plus
 * archers and riders when `all` (archers shoot defenders first). Returns how many went.
 */
function burnAt(c: Ctx, building: number, all = true): number {
  let n = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    const go = role === 'melee' || role === 'spear' || (all && (role === 'ranged' || role === 'cavalry'));
    // Squads filling a ditch keep at it.
    if (go && throwsTorches(sq) && !ditchTarget(c.world, sq) && attackStructure(c.world, c.st, sq, building)) n++;
  }
  return n;
}

/**
 * Where the squads not at a structure wait: the stage, or farther back on the same side when the
 * army has guns or bolt throwers, so the waiting line never stands in their line of fire (flat shots
 * wait for a clear line past friends).
 */
function waitPoint(c: Ctx, o: CityInfo, out: Vec2): void {
  const b = c.b;
  let r = dist(b.stageX, b.stageZ, o.cx, o.cz);
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (!shootsWalls(sq) || sq.type.ranged === null || RANGED[sq.type.ranged].projectile === 'stone') continue;
    r = Math.max(r, o.wallR + RANGED[sq.type.ranged].range * GUN_STANDOFF + BEHIND_GUNS);
  }
  const a = Math.atan2(b.stageX - o.cx, b.stageZ - o.cz);
  const x = o.cx + Math.sin(a) * r;
  const z = o.cz + Math.cos(a) * r;
  const nav = c.world.map.nav;
  nav.mover = c.owner;
  if (!nav.nearestWalkableInto(x, z, 20, out)) {
    out.x = b.stageX;
    out.z = b.stageZ;
  }
  nav.mover = -1;
}

/**
 * The squads not at a structure wait in line out of reach, and fight what comes out at them: enemies
 * outside the walls on top of the army, and enemies near the wait point beyond the city's reach. The
 * defenders standing inside (the ones the army waits for the breach or for more units to face) are
 * left alone.
 */
function waitAtStage(c: Ctx, o: CityInfo): void {
  waitPoint(c, o, wait);
  const f = toward(o, wait.x, wait.z);
  lineSlots(c.squads, wait.x, wait.z, f);
  beginFight();
  addCloseOutside(c, o, 45, 4);
  const reach = safeRadius(o) - STAGE_OUT;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (e.visible && dist(e.x, e.z, wait.x, wait.z) <= 70 && dist(e.x, e.z, o.cx, o.cz) > reach) addTarget(e);
  }
  placesSupport();
  // Only reserves defend the staging line. Giving the same sappers a
  // second order in this think cancels their path back to the wall.
  let fighting = false;
  if (targetCount() > 0) {
    if (c.b.wallCommitted) {
      hands.length = 0;
      for (const sq of c.squads) if (!(wasTold(sq) && atStructure(c, sq))) hands.push(sq);
      fighting = withSquads(c, hands, () => fight(c, wait.x, wait.z, 90, true)) > 0;
    } else fighting = fight(c, wait.x, wait.z, 90, true) > 0;
  }
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const rec = recOf(c.st, sq);
    // At a structure only while it stands (the record outlived the razed piece: the wall
    // workers stood on in the gap, and went in after the men who fell from the walls).
    // Nor one the brain did not send there this think (work called off: losses, an enemy by the piece).
    if (isRam(sq) || siegeOf(sq).ladder !== null || (wasTold(sq) && atStructure(c, sq)) || (fighting && rec.kind === 'attack') || busy.includes(sq)) continue;
    stanceFor(sq, 'hold');
    // The archer setup line is farther back than the march. Hold advanced infantry in place
    // during that brief wait instead of recalling them to camp.
    if (c.b.phase === 'breach' && (roleOf(sq) === 'spear' || roleOf(sq) === 'melee') &&
        dist(sq.anchor.x, sq.anchor.z, o.cx, o.cz) + COLUMN_GAP < dist(slotX[i]!, slotZ[i]!, o.cx, o.cz)) {
      halt(c.world, c.st, sq);
      continue;
    }
    post(c, o, sq, slotX[i]!, slotZ[i]!, f);
  }
}

/** True while squad `sq` is on the brain's order at a structure that still stands (or a ditch it fills). */
function atStructure(c: Ctx, sq: Squad): boolean {
  if (recOf(c.st, sq).kind !== 'building' || sq.order.kind !== 'attackBuilding') return false;
  const t = c.world.getBuilding(sq.targetBuilding);
  return t !== undefined && t.state !== 'razed';
}

/** True when `e` stands within `wallOut` of the city's walls or inside them (the walls' own defenders). */
function byWalls(o: CityInfo, e: Contact, wallOut: number): boolean {
  return o.wallR > 0 && dist(e.x, e.z, o.cx, o.cz) <= o.wallR + wallOut;
}

/** True when the squad was hit by an enemy or shot at by a structure in the last SCOUT_HURT s. */
function hurt(c: Ctx, sq: Squad): boolean {
  const sc = squadCombatOf(sq);
  return c.time - sc.attackedAt <= SCOUT_HURT || c.time - sc.shotAt <= SCOUT_HURT;
}

/**
 * While the army fights on the way the engines walk on: the nearest foot squad
 * not in the fight goes along with them when they are farther than SELF_LEASH from it.
 */
function escortEngines(c: Ctx): void {
  let ex = 0;
  let ez = 0;
  let n = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (!isEngine(sq)) continue;
    ex += sq.anchor.x;
    ez += sq.anchor.z;
    n++;
  }
  if (n === 0) return;
  ex /= n;
  ez /= n;
  let best: Squad | null = null;
  let bestD = Infinity;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    if ((role !== 'melee' && role !== 'spear') || wasSent(sq) || sq.engaged) continue;
    const d = dist(sq.anchor.x, sq.anchor.z, ex, ez);
    if (d < bestD) {
      bestD = d;
      best = sq;
    }
  }
  if (best === null || bestD <= SELF_LEASH) return;
  stanceFor(best, 'hold');
  moveTo(c.world, c.st, best, ex, ez, Number.NaN);
}

/**
 * Visible enemies within `r` of any commandable squad into the fight (addClose), but not those inside
 * the city's walls (or within `wallOut` beyond them): behind a shut ring they cannot be reached, and
 * going for them means standing at the walls under the towers. Returns their military strength.
 */
function addCloseOutside(c: Ctx, o: CityInfo, r: number, wallOut: number, cover = 0): number {
  const inside = o.wallR > 0 ? o.wallR + wallOut : 0;
  let s = 0;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (!e.visible || dist(e.x, e.z, o.cx, o.cz) <= inside) continue;
    // One under the cover of the walls only when he is on top of a squad (FIELD_ON).
    // On the march also one within the reach the ring is taken to have (`cover`, cityCover).
    const lim = (o.pieces.length > 0 && underCover(c, o, e.x, e.z)) || dist(e.x, e.z, o.cx, o.cz) <= cover ? Math.min(r, FIELD_ON) : r;
    let near = false;
    for (let i = 0; i < c.squads.length && !near; i++) {
      const sq = c.squads[i]!;
      if (dist(sq.anchor.x, sq.anchor.z, e.x, e.z) < lim) near = true;
    }
    if (!near) continue;
    addTarget(e);
    if (e.military) s += e.strength;
  }
  return s;
}

/** Visible enemies within r of (x, z) into the fight; their military strength. */
function addWithinOf(c: Ctx, x: number, z: number, r: number): number {
  let s = 0;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (!e.visible || dist(e.x, e.z, x, z) > r) continue;
    addTarget(e);
    if (e.military) s += e.strength;
  }
  return s;
}

/** Stand around the city square (after a capture, or guarding a taken city) and fight what comes. */
function guardSquare(c: Ctx, o: CityInfo, reach: number): void {
  const f = stickyFacing(c, Math.atan2(c.cx - o.cx, c.cz - o.cz));
  boxSlots(c.squads, o.sqX, o.sqZ, f, 26);
  beginFight();
  const close = addClose(c);
  const enemy = close + addWithinOf(c, o.cx, o.cz, reach);
  keepTargets(c, o.cx, o.cz, reach + 25);
  holdFight(c, o.cx, o.cz, reach + 25, f, 0, close, enemy);
}

// ---- Conquer City and Chain Conquest ----

export function orderConquer(c: Ctx, o: Extract<ArmyOrder, { kind: 'conquer' }>): void {
  const city = c.world.getCity(o.city);
  if (conquerCity(c, city, '')) holdTaken(c, city);
}

/** After a conquest: guard the city when it is ours, else stand where the army is. */
function holdTaken(c: Ctx, city: City | undefined): void {
  if (city !== undefined && !city.ruined && city.owner === c.owner) {
    const o = cityInfo(c.world, c.owner, city);
    guardSquare(c, o, Math.max(city.radius, o.wallR + 30));
    c.army.label = c.b.attacking > 0 ? `Defending ${city.name}` : `Holding ${city.name}`;
  } else if (city !== undefined && city.ruined) {
    c.army.label = `${city.name} destroyed`;
  } else {
    c.army.label = city !== undefined && city.owner !== c.owner && !allied(c.world, c.owner, city.owner) ? `${city.name} not taken` : 'Holding';
  }
  c.army.path.length = 0;
}

export function orderChainConquest(c: Ctx, o: Extract<ArmyOrder, { kind: 'chainConquest' }>): void {
  const b = c.b;
  const n = o.cities.length;
  // Skip cities that are gone or already friendly before the army set out for them.
  while (b.idx < n) {
    const city = c.world.getCity(o.cities[b.idx]!);
    if (city !== undefined && !city.ruined && (b.city === city.id || !allied(c.world, c.owner, city.owner))) break;
    b.idx++;
    b.city = -1;
  }
  if (b.idx >= n) {
    holdTaken(c, c.world.getCity(o.cities[n - 1] ?? -1));
    if (c.b.attacking === 0) c.army.label = 'Conquest done';
    return;
  }
  const city = c.world.getCity(o.cities[b.idx]!);
  if (conquerCity(c, city, n > 1 ? ` (${b.idx + 1} of ${n})` : '')) {
    b.idx++;
    b.city = -1;
    clearMarch(b);
  }
}

// ---- The plan line (the army chip's tooltip) ----

const STEPS: Readonly<Record<string, string>> = {
  scout: '1 of 5: march (scouting ahead)',
  approach: '1 of 5: march to the stage',
  stage: '2 of 5: form up out of reach',
  breach: '3 of 5: breach (engines on the wall, archers covering)',
  assault: '4 of 5: storm the breach',
  capture: '5 of 5: take the square',
  garrison: '5 of 5: leave a garrison',
  heal: '5 of 5: heal',
};

/** "Plan: 3 of 5: breach (...)" for an army on Conquer City or Chain Conquest, '' otherwise. */
export function conquerPlanText(world: World, army: Army): string {
  const k = army.order.kind;
  if (k !== 'conquer' && k !== 'chainConquest' && k !== 'siege') return '';
  const b = armiesOf(world).brains.get(army.id);
  if (b === undefined) return '';
  const s = STEPS[b.phase];
  return s !== undefined ? `Plan: ${s}` : '';
}

// ---- Siege ----

const besiegers: Squad[] = [];

/**
 * A Siege sends one spare squad to the bank while the rest break in. Keep the same
 * squad there, even if a different squad gets nearer. Never drain the army one squad
 * at a time if the bank is defended, or take a squad back from a manual command.
 */
function cutWater(c: Ctx, city: City): Squad | null {
  const b = c.b;
  const water = city.water;
  if (water === null || city.waterCut || (b.phase !== 'stage' && b.phase !== 'breach')) return null;
  if (b.waterGuard >= 0) return c.squads.find((sq) => sq.id === b.waterGuard) ?? null;
  const o = cityInfo(c.world, c.owner, city);
  if (dist(water.x, water.z, o.cx, o.cz) <= o.wallR + 2) return null;
  let pick: Squad | null = null;
  let best = Infinity;
  let count = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    if (role !== 'melee' && role !== 'spear' && role !== 'cavalry') continue;
    count++;
    if (sq.engaged || sq.order.kind === 'attackBuilding') continue;
    const d = dist(sq.anchor.x, sq.anchor.z, water.x, water.z);
    if (d < best) {
      best = d;
      pick = sq;
    }
  }
  if (count < 3 || pick === null) return null;
  b.waterGuard = pick.id;
  return pick;
}

export function orderSiege(c: Ctx, o: Extract<ArmyOrder, { kind: 'siege' }>): void {
  const world = c.world;
  const city = world.getCity(o.city);
  if (city === undefined) {
    c.army.label = 'Siege over';
    c.army.path.length = 0;
    return;
  }
  // The same breach plan as Conquer City handles sapping, ladders, the assault and the garrison, and
  // it goes on after the last engine falls. One squad cuts the water meanwhile.
  const pick = city.ruined || allied(world, c.owner, city.owner) ? null : cutWater(c, city);
  if (pick === null || city.water === null) {
    if (conquerCity(c, city, '')) holdTaken(c, city);
    return;
  }
  stanceFor(pick, 'hold');
  if (!pick.engaged) moveTo(world, c.st, pick, city.water.x, city.water.z, Math.atan2(city.x - city.water.x, city.z - city.water.z));
  besiegers.length = 0;
  for (let i = 0; i < c.squads.length; i++) if (c.squads[i] !== pick) besiegers.push(c.squads[i]!);
  withPart(c, besiegers, () => conquerCity(c, city, ''));
}
