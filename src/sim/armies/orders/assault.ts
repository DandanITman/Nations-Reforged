// Conquer City, Chain Conquest and Siege (docs/TECH.md section 24.2, GDD 7.3 and 10.3), moved out of
// city.ts in play-test round 8 and reworked into phases the player can follow in the army's label:
//  1. scout and approach: a brisk march to a stage out of the walls' reach (engines and carts walk
//     on their own and catch up there, march.ts laggard);
//  2. stage: form up there (melee in front, archers behind, riders on the wings, engines on their
//     side) and wait for the engines;
//  3. breach: engines bombard one piece (the gate or the weakest wall facing the army) until it falls,
//     rams go for the gate, ladders for a wall, or (no engines, or a bold general) the foot torch the
//     gate; meanwhile the archers walk up to a support line in range of the wall, set up free pavises
//     and shoot the defenders on the walls, and the melee waits out of reach behind them;
//  4. storm: once the way in is open the general rallies the storm group, the melee charge in, the
//     archers shoot over them and follow once the foot are inside, the riders guard the flanks;
//  5. take the city: the square, the garrison, healing (unchanged from round 2).
// Defenders that come out onto the field are met there first (a sally): the engines stop and wait
// behind the line meanwhile. A player Siege cuts water while the main army presses the attack.
// Play-test round 10: on the march (and on Siege's walk around the ring) squads that are hit, or have an
// enemy at their side, stop and fight back on a short leash (common.ts fightBack, SELF_LEASH); the rest
// wait, the engines walk on with a foot escort; a scout under fire turns back.
// Play-test round 13 (conquer, "sieges that work"): bombard, cover, brace, breach, charge. The engines
// all take the wall piece beside the gate the rams batter (foot fill a dry ditch on the rams' and
// ladders' way first); the archers stand at 0.65 of their range from the men on the walls and shoot
// them; the spears brace in front of the archers and engines, so a sally meets them. A player's battery
// keeps its firing position. The first piece down (or a ladder up) is the breach: no more
// waiting on towers, the men on the walls count for 0.3 in the strength check, the ladders stay up, and
// the melee go in as a column, spears in front. An AI siege with engines does the same.
// Play-test round 13b (siegetune, "the army just surrounds the city"): siege breaks the defences from
// outside, then the army storms, as in Rise of Nations. While the engines work, the archers and the
// spears' brace line stand beyond the reach of the towers and the men on the walls (standOff); the
// archers walk up to shoot the wall men only once no tower covers their spot. The engines first break
// the towers on the army's side that cover the breach's approach or the square while two or more stand
// (towerFirst; guns pick a tower they have a clear line to), then the breach piece; the rams and
// ladders go in once those towers are down. The storm waits for them too.
// Play-test round 13c (siege2, "timers decide"): towerFirst and the tower timers are gone. The engines
// walk round the ring outside every tower's and the Town Hall's reach to a stand for the next tower over
// the way in (towerFor, goStand; two engines never share a stand or a line of fire) and, while part of
// the ring is unseen, shoot at its open ends to see beyond (ringOpen). The storm goes once the way in is
// open and no seen tower stands over it, and the rest would cost the storm group little (towersReady);
// STALL_WAIT is only a safety cap. Rams and ladders commit once set off (rollOn), ladders go up under
// the archers' cover (ladderCover), the brace and archer lines keep out of the guns' lines of fire
// (laneShift), and enemy shooters on the ground inside the ring count as threats (shotReach).

import { wrapAngle, type Vec2 } from '../../../core/math';
import { CAPTURE, TOWER_FIRE } from '../../../data/forts';
import { RANGED } from '../../../data/weapons';
import { hallInfo, newHallInfo } from '../../capture/hall';
import { hallBreached, inSquare, isInfantry } from '../../capture/square';
import { allied } from '../../cities/sides';
import { screened } from '../../combat/screen';
import { fillsDitch, ditchTarget } from '../../combat/fill';
import { canBrace } from '../../combat/gear';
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
import { structureWeapon, towerCovers } from '../../combat/structureFire';
import { onWall, wallCity, wallPhase, wallPiece, wallRangeMult } from '../../combat/wallMen';
import { layGuardWorks, ownWorksNear, SIEGE_PAVISES } from '../../fieldworks/dig';
import { ditchFlooded } from '../../forts/ditch';
import { isHeavy } from '../../nav/heavy';
import { isPiece } from '../../structures';
import type { Army, ArmyOrder, Building, City, Squad } from '../../types';
import type { World } from '../../World';
import { breachPiece, buildingSeenSafe, cityInfo, safeRadius, squareReachable, stagePoint, towersCovering, towersReaching, type CityInfo } from '../cityinfo';
import { committed, dist, roleOf, squadsShort, stickyFacing, waitLabel, type Ctx } from '../ctx';
import { attackSquad, attackStructure, halt, moveTo, setStance, usesOwnTargets, wasTold } from '../drive';
import { fieldPhase, holdBack, reachOf, standOff as keepOff, towersValue, weighPlace } from '../caution';
import { advanceLine, formLine, releaseLine } from '../deploy';
import { addTarget, beginFight, fight, isTarget, keepsShot, placesSupport, setHomes, setReach, targetCount, wasSent } from '../engage';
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

import { aliveMen, isHurt, poolHp } from '../../combat/health';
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
/** Round 13: a wall piece whose end lies within this distance of a gate's stands beside it (m). */
const PIECE_TOUCH = 2;
/** Round 13 verify: a wall piece shorter than this (m) is no breach beside the gate (too narrow a gap to storm). */
const GAP_MIN = 4;
/** Defenders within this distance beyond the walls count as the city's (m). */
const DEFENCE_MARGIN = 25;
/** A storm under way holds on down to this share of the doctrine's engage ratio. */
const STORM_HOLD = 0.7;
/** The stage stands this far beyond the city's reach (safeRadius's margin) (m). */
const STAGE_OUT = 15;
/** Engines shooting structures stand at this share of their range (combat's siege approach)... */
const GUN_STANDOFF = 0.85;
/** ...and the waiting line this far behind them (m). */
const BEHIND_GUNS = 22;
/** Stage: the engines count as there within this distance of their places (m)... */
const ENGINE_NEAR = 25;
/** Round 16 (siege): the foot form up at the stage for at most this long (s); late engines are not waited for. */
const STAGE_FORM = 10;
/** Stage: engines stand off the right wing of the line, this far out, this far apart and this far back (m). */
const ENGINE_SIDE = 10;
const ENGINE_GAP = 12;
const ENGINE_BACK = 6;
/**
 * Archers' support line: this share of their range out from the men on the walls by the piece they
 * cover (play-test round 13, conquer: 0.65 measured to the men, was 0.8 out from the piece's centre,
 * which left the wall men out of reach).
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
 * Play-test round 13 (conquer): the brace line (spears, pikes, bracing foot) stands BRACE_AHEAD in front
 * of the archers' support line, or BRACE_ENGINES in front of the engines without archers, and never
 * nearer the covered piece than BRACE_MIN (m).
 */
const BRACE_AHEAD = 4;
const BRACE_ENGINES = 12;
const BRACE_MIN = 14;
/** Round 13: an engine pulls back from its work only with enemy melee within this distance of it (m). */
const ENGINE_SAFE = 15;
/** Round 13: men on the walls count at this share of their strength in the storm's strength check. */
const WALL_MEN_SHARE = 0.3;
/**
 * Round 13: the storm forms a column outside the gap, the head COLUMN_OUT out and the next squads
 * COLUMN_GAP apart behind it (spears first), and goes in once a squad of it is within COLUMN_GO (m).
 */
const COLUMN_OUT = 8;
const COLUMN_GAP = 8;
const COLUMN_GO = 16;
/** Round 13: at most this many foot squads fill a dry ditch before the breach (engineers first). */
const FILLERS = 2;
/**
 * Round 13b (siegetune): before the storm the brace line and the archers stand REACH_PAD beyond the reach
 * of every seen tower of the city (its weapon's range from its centre) and of every seen enemy man on its
 * walls (his bow's range on the wall); the line is checked at its middle and at STANDOFF_HALF to each
 * side, stepping out STANDOFF_STEP at a time, at most STANDOFF_MAX from the walls (m).
 */
const REACH_PAD = 6;
const STANDOFF_HALF = 15;
const STANDOFF_STEP = 2;
const STANDOFF_MAX = 120;
/**
 * Round 13b: with no man on the walls seen, they are taken to reach this far out from the piece's face (m):
 * a bow on a high wall (a longbow on a 6 m wall reaches 48.4 m from the walk, 1 to 3 m inside the face).
 */
const WALL_REACH_GUESS = 46;
/** Round 13b: a tower covers a point within its weapon's range plus this (m), as towersCovering. */
const TOWER_PAD = 5;
/** Round 13b: the breach's approach (where rams, ladders and the column stand) lies this far out from the breach piece's face (m). */
const APPROACH_OUT = 4;
/**
 * Round 13c (siege2): the storm waits on the seen towers over the way in (the breach's approach, the gap
 * and the square) while they would take more than STORM_LOSS of the storm group's HP in STORM_EXPOSE s
 * (each tower: shots a second x damage x accuracy; a Town Hall is not counted, nothing breaks it).
 */
const STORM_EXPOSE = 60;
const STORM_LOSS = 0.8;
/** Round 16b (siege3): the same share for an army with no engine that breaks towers (towersReady). */
const STORM_BARE = 0.45;
/** Round 16 (siege): the longest the storm waits on a part of the ring not seen yet, from the start of the breach (s). */
const RING_LOOK = 240;
/** Round 16 (siege): the share of a wall shooter's point-blank hits that land on the storm in the square (range fall-off, cover; wallDps). */
const WALL_HIT = 0.5;
/** Round 16 (siege): a shooter on the walls counts for the storm within this share of its range (the most the walls add, wallMen.ts). */
const WALL_REACH = 1.2;
/** Round 16 (siege): the longest the men on the walls hold the storm, from the start of the breach (s; towersReady). */
const MEN_WAIT = 600;
/** Round 13c: a safety cap: with no siege hit on a piece of the city for this long the storm goes anyway (s). */
const STALL_WAIT = 120;
/** A permanent breach can wait for covering fire if the infantry have yet to reach it. */
const COVER_WAIT = 58;
/** Limit the initial bombardment while towers cover the approach. Never recall troops already released. */
const BOMBARD_FIRST = 55;
/** A larger army can guard the guns and send a full sapping party after setup. */
const BATTERY_SETUP = 12;
/** Round 13c: engines walk round the ring this far beyond the reach of every seen tower and the Town Hall (m). */
const WALK_PAD = REACH_PAD + 4;
/** Round 13c: an engine's stands around a tower are tried this far apart (around the tower, either side of its outward line). */
const STAND_STEP = Math.PI / 18;
const STAND_MAX = Math.PI / 2;
/**
 * Round 13c (siege2): a stand costs this much more per STAND_STEP turned off the line out through its tower
 * (shots along the ring graze the next piece), and this much less per other tower of the way in it also
 * reaches (each move costs a set up and a reload) (m of walk).
 */
const STAND_TURN = 3;
const STAND_MORE = 25;
/** Round 13c: a tower that needs the engine to move costs this much more to pick (a set up and a reload lost) (m of walk). */
const STAND_MOVE = 80;
/** Round 13c: an engine counts as at its stand within this distance of it (m). */
const STAND_AT = 4;
/** Round 13c: a ladder goes up only with no seen enemy shooter on the walls within this distance of its piece, or under the archers' cover (m). */
const LADDER_COVER = 30;
/** Round 16 (siege): a ladder sets off with at most this many seen towers over its piece's approach (was none). */
const LADDER_TOWERS = 1;
/**
 * Round 13c: the brace and support lines keep this clear of a gun's line of fire beyond half their
 * frontage (m), shifting along the line at most LANE_SHIFT_MAX to do it (laneShift).
 */
const LANE_CLEAR = 4;
const LANE_SHIFT_MAX = 40;
/** Round 16 (siege pass 2): the archers' support line walks up into the reach of at most this many towers (lineSpots). */
const LINE_TOWERS = 1;
/** Round 16 (siege pass 2): at most this many foot squads work (sap, torch) at one piece (footWork). */
const SAPPERS = 4;
/** Round 16 (siege pass 2): an army with no engines makes ladders for this long from the start of the breach, then raises one (improvise; s). */
const MAKE_LADDERS = 45;
/** Round 16 (siege pass 2): an improvised ladder goes up by a foot squad within this distance of its wall piece (m). */
const LADDER_AT = 6;
/** Round 16 (siege pass 2): an army that lost this share of its men stops the foot's wall work while its engines go on (armyLoss). */
const WORK_LOSS = 0.3;
/** Round 16 (siege pass 2): an army with no engine that breaks towers and this share of its men lost holds out of reach ("Too weak to storm"). */
const HOLD_LOSS = 0.4;

const stage: Vec2 = { x: 0, z: 0 };
const wait: Vec2 = { x: 0, z: 0 };
/** Scratch squad lists (a part of the army handled on its own). */
const part: Squad[] = [];
/** Round 13c (siege2): engines walking to a stand or holding on the field this think (goStand, rollOn): the waiting line leaves them be. Cleared on every order think. */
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
 * strength. Round 13b (siegetune): the men on the walls only when `walls` (foot in the storm cannot reach
 * them: they stood under the wall at them, in the towers' fire).
 */
function addDefenders(c: Ctx, o: CityInfo, r: number, walls = true): number {
  let s = 0;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    // Round 16b (siege3): nor men going up to the walls or walking along them (wallPhase): the foot went after
    // them along the outside of the ring instead of into the square.
    if (!e.visible || dist(e.x, e.z, o.cx, o.cz) > r || (!walls && wallPhase(e.sq) !== null)) continue;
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

// A ram belongs at the head of a player-ordered breach. The battery's
// stand and fallback positions are for weapons that can shoot from there.
const pushingRam = (c: Ctx, sq: Squad): boolean => sq.type.gun === 'ram' && committed(c);

function towerInReach(sq: Squad, t: Building): boolean {
  const pos = sq.gun?.pos ?? sq.anchor;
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
 * Guns and engines: the Town Hall of an unbreached capital, else the seen towers over the way in, the gap
 * and the square (round 13c, siege2: towerFor; they walk round the ring to a stand out of every reach,
 * goStand); rams and ladders take `fallback`. With nothing to hit they wait at the stage (once there is
 * one). Play-test round 13 (conquer): with no `fallback` a ram or ladder at work on a standing piece of the
 * city keeps at it (a raised ladder stays up until the storm is over: pulled back, it fell and shut the way
 * in again). `probe`: with no tower left, shoot at an open end of the ring (towerFor). Returns the number
 * given a target here.
 */
function engines(c: Ctx, o: CityInfo, fallback: number, probe = false): number {
  let n = 0;
  // An AI column waiting for covering towers to fall needs the battery on those towers.
  // Aiming past them at the hall exposed the crews while the infantry waited outside.
  const clearTowers = probe && o.city.capital && !c.b.storm && !committed(c);
  const capital = !clearTowers && o.city.capital && !hallBreached(c.world, o.city);
  const gap = gapOf(c, o);
  const open = gap !== null || o.pieces.length === 0 || c.b.storm || c.b.phase === 'capture';
  if (!capital) stormTowers(c, o, gap ?? standingPiece(c, o, c.b.breachId));
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (!isEngine(sq)) continue;
    if (fallback < 0 && !shootsWalls(sq) && atWork(c, o, sq)) {
      // Told again (the same order: no new one is given), so the waiting line leaves it at its piece (waitAtStage).
      if (sq.order.kind === 'attackBuilding') attackStructure(c.world, c.st, sq, sq.targetBuilding);
      continue;
    }
    if (fallback < 0 && pushingRam(c, sq)) {
      // Keep the ram at its breach. It can continue through a demolished
      // gate to the capital, but cannot follow infantry over a ladder.
      if (capital && c.b.phase === 'capture' && o.hall && gapOf(c, o)?.state === 'razed') {
        if (attackStructure(c.world, c.st, sq, o.hall.id)) n++;
      } else halt(c.world, c.st, sq);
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
      if (open && (t === null || (!clearTowers && approachTowers === 0 && !towerInReach(sq, t))) && supportAssault(c, o, sq)) {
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
    } else if (fallback >= 0 && attackStructure(c.world, c.st, sq, fallback)) {
      n++;
      continue;
    }
    if (c.b.stageX === c.b.stageX) {
      waitPoint(c, o, wait);
      // Round 16b (engines): round the ring, out of the walls' fire (engineTo).
      engineTo(c, o, sq, wait.x, wait.z, toward(o, wait.x, wait.z));
    }
  }
  return n;
}

/** The standing piece `id` of the city, or null. */
function standingPiece(c: Ctx, o: CityInfo, id: number): Building | null {
  const p = c.world.getBuilding(id);
  return p !== undefined && p.state !== 'razed' && p.city === o.city.id ? p : null;
}

/** Round 13b: true when engine `sq` shoots flat (round shot, bolts): a structure in the line takes the shot. */
const shootsFlat = (sq: Squad): boolean => {
  const p = sq.type.ranged !== null ? RANGED[sq.type.ranged].projectile : null;
  return p === 'roundshot' || p === 'bolt';
};

/** Round 13c (siege2): an engine within this share of its range of its target shoots from where it stands (combat's SIEGE_IN_RANGE is 0.97). */
const STAND_IN_RANGE = 0.95;
const spot: Vec2 = { x: 0, z: 0 };
const snap: Vec2 = { x: 0, z: 0 };
/**
 * Round 13c (siege2): the stands given this think (goStand): the engine, its stand and its target. A later
 * engine takes no stand within STAND_GAP of one, nor in the line of one, nor with one in its own line
 * (crowded): two guns on one spot each blocked the other's shot (lineClear), and one never fired in 110 s.
 * Cleared on every order think.
 */
const standSq: Squad[] = [];
const standX: number[] = [];
const standZ: number[] = [];
const standT: Building[] = [];
const STAND_GAP = 8;

/** Round 13c (siege2): true when a stand at (x, z) on `t` for engine `sq` crowds another engine's stand (standSq). */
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

/** Round 13c (siege2): note engine `sq`'s stand at (x, z) on `t` (standSq). */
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
  if (!committed(c)) return;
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
 * Round 13c (siege2): true when (x, z) is out of the reach of every seen standing tower of the city and of
 * its Town Hall (REACH_PAD to spare): where an engine may stand.
 */
function standSafe(o: CityInfo, x: number, z: number): boolean {
  const hall = o.hall;
  if (hall !== null && o.hallRange > 0 && hall.state !== 'razed' && dist(hall.x, hall.z, x, z) <= o.hallRange + REACH_PAD) return false;
  return towersReaching(o, x, z, REACH_PAD) === 0;
}

/**
 * Round 16b (engines): the reach of seen enemy shooter `e` over the engines: on the walls or on the ground inside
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

/** Round 16b (engines): true when a seen enemy shooter outside the ring under the walls (engineReach, not shotReach) reaches (x, z), `pad` to spare. */
function fieldShot(c: Ctx, o: CityInfo, x: number, z: number, pad: number): boolean {
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (shotReach(o, e) >= 0) continue;
    const r = engineReach(o, e);
    if (r >= 0 && dist(e.x, e.z, x, z) <= r + pad) return true;
  }
  return false;
}

/** Round 16b (engines): true when the walls' fire reaches (x, z): a tower or the Town Hall (standSafe), the men on the walls or inside (reached), or shooters under the walls (fieldShot). */
const exposedAt = (c: Ctx, o: CityInfo, x: number, z: number): boolean => !standSafe(o, x, z) || reached(c, o, x, z) || fieldShot(c, o, x, z, REACH_PAD);

/** Round 16b (engines): the samples a route is checked at (route), and the share of it near its end left out (the stand's own check). */
const ROUTE_STEP = 6;
const ROUTE_END = 8;

/** Round 16b (engines): true when the straight walk from (x0, z0) to (x1, z1) keeps out of the walls' fire (exposedAt), its last ROUTE_END m aside. */
function routeClear(c: Ctx, o: CityInfo, x0: number, z0: number, x1: number, z1: number): boolean {
  const l = dist(x0, z0, x1, z1);
  const n = Math.floor((l - ROUTE_END) / ROUTE_STEP);
  for (let k = 1; k <= n; k++) {
    const t = (k * ROUTE_STEP) / l;
    if (exposedAt(c, o, x0 + (x1 - x0) * t, z0 + (z1 - z0) * t)) return false;
  }
  return true;
}

/** Round 16b (engines): the radius engines walk round the ring at: walkRadius, and WALK_PAD beyond the reach of every seen shooter on or under the walls (engineReach). */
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
 * Round 16b (engines, "guns and engines die"): engine `sq` walks to (x, z), facing `f` at the end. A straight walk
 * that keeps out of the walls' fire goes straight (routeClear); else it walks out to the engines' radius
 * (engineRadius) and round the ring along it, ARC_STEP about the city's centre at a time. The engines died on
 * their way more than at their stands: a gun walked past the bows before a gate to its next stand, a trebuchet
 * crossed the front of the ring to the wait point under the bows inside. Foot and riders (holdPursuit) take the
 * same way round when the straight walk crosses the ring (crossesRing): with a piece of it down, the shortest
 * path to the far side ran through the town, under its towers. `force`: out of a melee too.
 */
function engineTo(c: Ctx, o: CityInfo, sq: Squad, x: number, z: number, f: number, force = false, around = false): void {
  const g = sq.gun;
  const sx = g !== null ? g.pos.x : sq.anchor.x;
  const sz = g !== null ? g.pos.z : sq.anchor.z;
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
    if (!g || openWaypoint(c, sq, ax, az)) {
      wx = ax;
      wz = az;
      f = Math.atan2(wx - sx, wz - sz);
    }
  }
  stanceFor(sq, 'hold');
  moveTo(c.world, c.st, sq, wx, wz, f, force);
}

/** Round 16b (engines): true when the straight walk from (x0, z0) to (x1, z1) passes inside the city's ring (within its wall radius of the centre). */
const crossesRing = (o: CityInfo, x0: number, z0: number, x1: number, z1: number): boolean => o.wallR > 0 && segDist2(o.cx, o.cz, x0, z0, x1, z1) < o.wallR * o.wallR;

/** Round 16b (engines): true when a waypoint of squad `sq`'s path lies inside the city's ring (outsideRing). */
function pathInside(o: CityInfo, sq: Squad): boolean {
  for (let i = 0; i < sq.path.length; i++) if (!outsideRing(o, sq.path[i]!.x, sq.path[i]!.z)) return true;
  return false;
}

/** Round 16b (engines): true when squad `sq` walks to a goal out of the walls' fire by a path that runs into it (exposedAt): the shortest way hugged the ring. */
function pathExposed(c: Ctx, o: CityInfo, sq: Squad, gx: number, gz: number): boolean {
  if (sq.path.length < 2 || exposedAt(c, o, gx, gz)) return false;
  for (let i = 0; i < sq.path.length - 1; i++) if (exposedAt(c, o, sq.path[i]!.x, sq.path[i]!.z)) return true;
  return false;
}

/**
 * Round 13c (siege2): the walk from (x0, z0) to (x1, z1) round the ring (the arc about the city's centre at
 * the larger radius plus the change of radius), m.
 */
function walkCost(o: CityInfo, x0: number, z0: number, x1: number, z1: number): number {
  const r0 = dist(x0, z0, o.cx, o.cz);
  const r1 = dist(x1, z1, o.cx, o.cz);
  const a = Math.abs(wrapAngle(Math.atan2(x1 - o.cx, z1 - o.cz) - Math.atan2(x0 - o.cx, z0 - o.cz)));
  return a * Math.max(r0, r1) + Math.abs(r1 - r0);
}

/** Round 13c (siege2): the radius about the city's centre engines walk round the ring at: WALK_PAD beyond every seen tower's reach and the Town Hall's (m). */
function walkRadius(o: CityInfo): number {
  let r = o.hallRange > 0 ? o.hallRange + WALK_PAD : 0;
  for (let i = 0; i < o.pieces.length; i++) {
    const p = o.pieces[i]!;
    if (p.type === 'tower' && p.state === 'done') r = Math.max(r, dist(p.x, p.z, o.cx, o.cz) + structureWeapon(p).range + WALK_PAD);
  }
  return Math.max(r, o.wallR + WALK_PAD);
}

/**
 * Round 13c (siege2, "engines walk round the ring"): where engine `sq` shoots `t` from, into `out`: where it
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
  const g = sq.gun;
  const x = g !== null ? g.pos.x : sq.anchor.x;
  const z = g !== null ? g.pos.z : sq.anchor.z;
  const flat = shootsFlat(sq);
  // A player's battery keeps a usable shot as the fight shifts around it. Re-evaluate
  // a blocked line, a crowded position or a target that really is out of range.
  const working = committed(c) && (g?.deployed || sq.targetBuilding === t.id);
  const inPosition = footprintDistance(t, x, z) <= (working ? engineStandRange(sq, range) : range * STAND_IN_RANGE)
    && (!flat || clearShot(world, sq, t, x, z)) && !crowded(sq, t, x, z);
  // When choosing a fresh stand, prefer a place beyond the defenders' reach.
  const here = inPosition && standSafe(o, x, z) && !fieldNear(x, z, false);
  if ((working && inPosition) || (here && !reached(c, o, x, z) && !fieldShot(c, o, x, z, REACH_PAD))) {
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
      // Round 16b (siege3): nor beside an enemy squad that stands outside the walls (the guns set up 20 m from
      // three squads before the gate and were cut down).
      if (fieldNear(snap.x, snap.z)) continue;
      // Round 16b (engines): nor in the reach of shooters under the walls (engineReach).
      if (fieldShot(c, o, snap.x, snap.z, REACH_PAD)) continue;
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

/** Round 13c (siege2): the towers of towerList other than `t` within `r` of (x, z) (standSpot). */
function reachable(t: Building, x: number, z: number, r: number): number {
  let n = 0;
  for (let i = 0; i < towerList.length; i++) {
    const q = towerList[i]!;
    if (q !== t && footprintDistance(q, x, z) <= r) n++;
  }
  return n;
}

/**
 * Round 13c (siege2): engine `sq` to work on `t` from its stand (standSpot). At the stand it is given the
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
  const g = sq.gun;
  const x = g !== null ? g.pos.x : sq.anchor.x;
  const z = g !== null ? g.pos.z : sq.anchor.z;
  if (dist(x, z, spot.x, spot.z) <= STAND_AT) return attackStructure(c.world, c.st, sq, t.id);
  const a0 = Math.atan2(x - o.cx, z - o.cz);
  const a1 = Math.atan2(spot.x - o.cx, spot.z - o.cz);
  const diff = wrapAngle(a1 - a0);
  if (!busy.includes(sq)) busy.push(sq);
  if (Math.abs(diff) > ARC_STEP * 1.3) {
    const k = Math.floor((Math.abs(diff) - 1e-6) / ARC_STEP);
    const a = a1 - Math.sign(diff) * k * ARC_STEP;
    // Round 16b (engines): out of the shooters' reach on and under the walls too (engineRadius).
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
 * Round 13c (siege2): the seen standing towers over the way in (stormTowers): over the approach to `p` (the
 * gap, else the breach piece: APPROACH_OUT out from its face toward the stage) or its face, or over the
 * square or the middle of the way from `p` to it; whether each is over the approach, how many are, and the
 * approach point.
 */
const towerList: Building[] = [];
const towerOver: boolean[] = [];
let approachTowers = 0;
let apX = 0;
let apZ = 0;

/** Round 13c (siege2): fill towerList (see there) for the way in through `p` (null: the square only). Returns how many. */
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
  apX = ax;
  apZ = az;
  const mx = (gx + o.sqX) * 0.5;
  const mz = (gz + o.sqZ) * 0.5;
  for (let i = 0; i < o.pieces.length; i++) {
    const t = o.pieces[i]!;
    if (t.type !== 'tower' || t.state !== 'done') continue;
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

/** Round 13c (siege2): a tower's expected damage a second on men in its reach (shots a second x damage x accuracy). */
function towerDps(t: Building): number {
  const w = structureWeapon(t);
  const f = TOWER_FIRE[t.fort?.weapon ?? 'arrows'];
  return (f.shots / f.period) * w.damage * w.accuracy;
}

/**
 * Round 16 (siege): the expected damage a second of the seen enemy shooters on the walls that reach the square
 * (men x damage x accuracy x WALL_HIT / mean reload): in the scenario runs the men on the walls, more than the
 * last towers, cut down the storm in the square.
 */
function wallDps(c: Ctx, o: CityInfo): number {
  let s = 0;
  const men = wallMenOf(c);
  for (const m of men.values()) {
    if (m.city !== o.city.id || dist(m.x, m.z, o.sqX, o.sqZ) > m.w.range * WALL_REACH + TOWER_PAD) continue;
    s += (m.men * m.w.damage * m.w.accuracy * WALL_HIT * 2) / (m.w.reloadMin + m.w.reloadMax);
  }
  return s;
}

/** Round 16b (siege3): a squad of enemy shooters the army saw on the walls of a city: where, how many men, their weapon and their piece. */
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

/** Round 16b (siege3): the men on the walls the army remembers (rememberWallMen), by squad id. */
const wallMenOf = (c: Ctx): Map<number, WallMen> => wallMenBy.get(c.b) ?? NO_MEN;

/**
 * Round 16b (siege3): the army remembers the shooters it saw on the city's walls for as long as it has not
 * seen their place empty (the contacts forget a squad 45 s after it was last seen: the army walked round the
 * ring with its engine, forgot the bows on the west wall, stormed, and was shot down in the square). Seen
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

/** Round 16b (engines): a squad of the city's men the army saw by the city: its city, its strength then, and whether it stood on the walls. */
interface Held {
  city: number;
  strength: number;
  wall: boolean;
}
const heldBy = new WeakMap<Brain, Map<number, Held>>();

/**
 * Round 16b (engines): the army remembers the city owner's fighting squads it saw within the storm's reach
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
 * Round 16b (engines): the strength of the garrison the army remembers (rememberGarrison), the men on the walls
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
 * Round 16 (siege): true when contact `e` shoots from the walls into the square: a ranged squad going up, up
 * or walking along the walls (wallPhase: one moving between posts flickered off, and the storm went) of
 * this city, with the square within WALL_REACH of its range.
 */
function menOver(o: CityInfo, e: Contact): boolean {
  if (e.sq.type.ranged === null || wallPhase(e.sq) === null || wallCity(e.sq) !== o.city.id) return false;
  return dist(e.x, e.z, o.sqX, o.sqZ) <= RANGED[e.sq.type.ranged].range * WALL_REACH + TOWER_PAD;
}

/**
 * Round 16 (siege): the piece under the men on the walls (menOver) engine `sq` clears ("Clearing the walls":
 * they fall when it is razed, wallMen.ts), the shortest walk to a stand (standSpot), or null. Round 13b's
 * rule: the archers do not duel longbows that outrange them, the engines bring the men's wall down.
 */
function menPiece(c: Ctx, o: CityInfo, sq: Squad): Building | null {
  const g = sq.gun;
  const x = g !== null ? g.pos.x : sq.anchor.x;
  const z = g !== null ? g.pos.z : sq.anchor.z;
  let best: Building | null = null;
  let bestS = Infinity;
  // Round 16b (siege3): the men it remembers on the walls (rememberWallMen), not only those in sight.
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

/** Round 13c (siege2): the HP of the storm group's foot (melee and spears). */
function stormHp(c: Ctx): number {
  let hp = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    if (role === 'melee' || role === 'spear') hp += poolHp(sq);
  }
  return hp;
}

/** Round 13c (siege2): true when an engine of the army that shoots walls has a stand for tower `t` (standSpot). */
function breakable(c: Ctx, o: CityInfo, t: Building): boolean {
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (shootsWalls(sq) && standSpot(c, o, sq, t, spot)) return true;
  }
  return false;
}

/**
 * Round 13c (siege2): a safety cap on the wait for the towers: true once no piece of the city has taken a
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
 * Round 13c (siege2, "storm when the way in is clear"): true when the storm need not wait on towers (fill
 * towerList first, stormTowers): no tower an engine can break (breakable) stands over the approach, and
 * those over the gap and the square would take at most STORM_LOSS of the storm's HP in STORM_EXPOSE s.
 * Also true without engines that shoot walls, and once the wait stalls (stalled).
 */
function towersReady(c: Ctx, o: CityInfo): boolean {
  // Round 16 (siege pass 2): an army without engines that break towers weighs every tower too (its foot sap
  // them, footWork); it no longer storms into the whole ring.
  const engined = hasWallShooters(c);
  // Part of the ring not seen yet may hide more towers over the square: the engines look first (probes,
  // towerFor), for at most RING_LOOK. Round 16 (siege pass 2): no cap on the count of towers (was two): the
  // threat with cover and suppression decides.
  if (engined && ringOpen(c, o) && c.time - c.b.phaseAt < RING_LOOK) return stalled(c, o);
  // Round 16b (siege3): an army with no engine to break towers (it had none, or lost its last one) bears less
  // (STORM_BARE): it saps on, raises its ladder or holds; it stormed four gun towers and was wiped.
  // Round 16b (engines): the storm stays under that fire for as long as it fights the garrison in the square: the
  // exposure grows by the garrison's share of the army's strength (garrisonOf). It stormed a Defend City garrison
  // under two towers, as if into an empty square, and lost 60 of 102 men in 50 s.
  const expose = STORM_EXPOSE * (1 + garrisonOf(c, o, false) / Math.max(1, c.strength));
  return stormThreat(c, o, 0) * expose <= (engined ? STORM_LOSS : STORM_BARE) * stormHp(c) || (engined && stalled(c, o));
}

/**
 * Round 16b (siege3): the fire a second the storm would be under (towersReady): the towers of towerList (those an
 * engine can break when the army has engines), each at its suppressed rate with its suppression taken as at
 * least `plan`, and the men on the walls for MEN_WAIT from the start of the breach.
 */
function stormThreat(c: Ctx, o: CityInfo, plan: number): number {
  const engined = hasWallShooters(c);
  let threat = 0;
  for (let i = 0; i < towerList.length; i++) {
    const t = towerList[i]!;
    if (engined && !breakable(c, o, t)) continue;
    // Round 16 (siege pass 2): mantlets cover the column on the approach (no more APPROACH_WEIGHT there), and
    // a tower the archers suppress shoots slower and worse (siegeCover.ts).
    const s = Math.max(plan, towerSuppression(c.world, t));
    threat += towerDps(t) * (1 - TOWER_SLOW * s) * (1 - TOWER_AIM * 0.5 * s);
  }
  // The men on the walls count for at most MEN_WAIT from the start of the breach (they may climb back up
  // on the next piece for ever).
  if (c.time - c.b.phaseAt < MEN_WAIT) threat += wallDps(c, o);
  return threat;
}

/** Round 16b (siege3): this think's cover is the storm volley (stormVolley): every shooter squad volleys a tower (volleyPick). */
let volleyAll = false;
/** Round 16b (siege3): the storm volley: the suppression the archers are taken to reach on the towers (2 squads on a tower hold it at 0.6 to 0.8), how long one try lasts (s), and the fewest shooter squads for it. */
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
 * Round 16b (siege3, "archers and guns on the towers make a difference"): true while the archers should go up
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

/** Round 13c (siege2): seen pieces of the city, standing or razed, and the open ends among them (ringOpen scratch). */
const ringList: Building[] = [];
const openList: Building[] = [];

/** Round 13c (siege2): true when pieces `p` and `q` touch (their ends within PIECE_TOUCH, by their longer sides). */
const touching = (p: Building, q: Building): boolean => dist(p.x, p.z, q.x, q.z) - (Math.max(p.w, p.d) + Math.max(q.w, q.d)) * 0.5 <= PIECE_TOUCH;

/**
 * Round 13c (siege2, "the army has seen fewer towers than the ring has segments"): true while part of the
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

/** Round 13c (siege2): the open end of the ring (openList, ringOpen first) engine `sq` probes: the shortest walk to a stand, or null. */
function probePiece(c: Ctx, o: CityInfo, sq: Squad): Building | null {
  const g = sq.gun;
  const x = g !== null ? g.pos.x : sq.anchor.x;
  const z = g !== null ? g.pos.z : sq.anchor.z;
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

/** Round 13c (siege2): towersReady for the way in through the gap (or the square alone with none). */
function stormReady(c: Ctx, o: CityInfo): boolean {
  stormTowers(c, o, gapOf(c, o));
  return towersReady(c, o);
}

function pressOpening(c: Ctx, gap: Building | null): boolean {
  if (!committed(c)) return false;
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
 * Round 13c (siege2): the tower of towerList engine `sq` breaks, or null: the first engine's pick (all on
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
 * Round 16b (siege3): engine `sq`'s own pick: a tower over the approach first (pickTower), then the wall under
 * the men on the walls who reach the square (menPiece: a squad of bows up there shoots like three towers, and
 * the storm that went in under them once the towers were down was cut to pieces), then the other towers.
 */
function pickFor(c: Ctx, o: CityInfo, sq: Squad): Building | null {
  const t = towerList.length > 0 ? pickTower(c, o, sq) : null;
  if (t !== null && towerOver[towerList.indexOf(t)] === true) return t;
  return menPiece(c, o, sq) ?? t;
}

/** Round 13c (siege2): engine `sq`'s own pick of towerList (towerFor), or null when it has a stand for none. */
function pickTower(c: Ctx, o: CityInfo, sq: Squad): Building | null {
  const g = sq.gun;
  const x = g !== null ? g.pos.x : sq.anchor.x;
  const z = g !== null ? g.pos.z : sq.anchor.z;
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

/** True when ram or ladder `sq` is ordered at a standing piece of the city, or its ladder stands (round 13). */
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
 * Round 13: the way in the army has opened, or null: its breach piece razed, else a razed piece of the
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
  // Review: only a razed piece on the army's side (no farther from the stage than the city's centre),
  // as gateOf: an old gap on the far side (behind a moat or a second ring) held the storm on a way in
  // the army could not reach, forever.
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

/** Round 13: military strength of the defenders known within `r` of the city, the men on its walls at WALL_MEN_SHARE. */
function defence(c: Ctx, o: CityInfo, r: number): number {
  let s = 0;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (!e.military || dist(e.x, e.z, o.cx, o.cz) > r) continue;
    s += e.strength * (onWall(e.sq) ? WALL_MEN_SHARE : 1);
  }
  // Round 16b (engines): and the garrison it saw go back into the town (rememberGarrison).
  return s + garrisonOf(c, o, true);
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
  // Play-test round 13: a squad's HP pool below its living men's full HP (combat/health.ts).
  for (let i = 0; i < c.members.length; i++) if (isHurt(c.members[i]!)) return true;
  return false;
}

/**
 * Hold the near side of the hall. Crossing the whole square walks the
 * attackers back into reach of the far towers the battery left intact.
 */
function capturePosition(c: Ctx, o: CityInfo): void {
  if (!committed(c) || !Number.isFinite(c.b.stageX) || o.pieces.length === 0) return;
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
  const spread = committed(c) && o.pieces.length > 0 ? 4 : SQUARE_IN;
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
  // Round 16b (siege3): squads a small field threat took off the siege this think (detach) are out of c.squads
  // while the order thinks, and back in it after.
  detached.length = 0;
  danger.length = 0;
  outs.length = 0;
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
  if (committed(c) && o.pieces.length && (b.phase === 'stage' || b.phase === 'breach' || b.phase === 'assault' || b.phase === 'capture')) {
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
    // interrupting staging. A player-ordered charge goes straight through.
    // AI armies keep their strength and tower checks in the assault phase.
    if (!b.storm && gapOf(c, o)?.state === 'razed') {
      setPhase(b, 'assault', c.time);
      if (committed(c)) {
        b.storm = true;
        b.stormAt = c.time;
        b.towersAt = Number.NaN;
      }
    }
  }
  // Round 16b (guard): a town with no walls seen and a field force by it is a field battle first (openField).
  // Only a town known to be open: its Town Hall seen and no wall (an unseen town may be walled, and squads
  // before its gate are under its cover: sally, cityCover).
  if (attacking(b.phase) && !b.storm && o.pieces.length === 0 && o.hall !== null && buildingSeenSafe(world, c.owner, o.hall) && !rallyRunning(b) && openField(c, o, name)) return false;
  // Bring cover up with the infantry when a picket screens the walls.
  if (b.phase === 'approach' && committed(c) && o.pieces.length > 0 &&
      c.contacts.some((e) => e.military && wallPhase(e.sq) === null && outsideRing(o, e.x, e.z))) mantlets(c, o);
  // A scout on foot should report a defensive line before starting a
  // fight, while the rest of the army is still on the road.
  if (b.phase === 'scout' && committed(c) && fastest(c)?.type.mount === 'none' &&
      c.contacts.some((e) => e.visible && e.military && wallPhase(e.sq) === null && dist(e.x, e.z, o.cx, o.cz) <= cityCover(o))) {
    setPhase(b, 'approach', c.time);
  } else if (attacking(b.phase) && !b.storm && !rallyRunning(b) && sally(c, o, name)) return false;
  // Towers seen only on arrival can reach the stage (it stands STAGE_OUT out of reach, snapped up to
  // 12 m onto ground): stage again farther out on the same side.
  if ((b.phase === 'stage' || b.phase === 'breach' || b.phase === 'assault') && b.stageX === b.stageX && dist(b.stageX, b.stageZ, o.cx, o.cz) < safeRadius(o) - STAGE_OUT + 2) {
    stagePoint(world, c.owner, o, b.stageX, b.stageZ, stage);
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
      // Play-test round 10: a scout under fire turns back instead of riding on into the city alone.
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
      // Round 16b (siege3): and again when towers seen on the way reach it (it marched on to a stage under them).
      if (b.stageX !== b.stageX || dist(b.stageX, b.stageZ, o.cx, o.cz) < safeRadius(o) - STAGE_OUT + 2) {
        stagePoint(world, c.owner, o, c.cx, c.cz, stage);
        b.stageX = stage.x;
        b.stageZ = stage.z;
      }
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
      // Round 13c (siege2): the guns go straight to the stand for their first tower (no forming up first:
      // a gun that walks to its slot and then on to its stand sets up twice). Round 16 (siege, "they wait
      // a lot"): the army no longer waits at the stage for late engines (up to 2 minutes before): the foot
      // form up for at most STAGE_FORM and the siege begins; engines, rams and ladders go to their work
      // from wherever they are when they come up.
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
      // Round 13: the first piece down (or a ladder up) is the moment to storm. Round 13b: once the
      // engines have broken the towers and the archers stand on their spots. Round 13c (siege2): the storm
      // goes once the way in is open and the towers over it are down (towersReady), not on a timer; the men
      // on the walls hold nothing up (the archers shoot them).
      if (holdOff(c, o)) return false;
      const piece = breachTarget(c, o);
      const gap = gapOf(c, o);
      stormTowers(c, o, gap ?? piece);
      // A narrow path round a fallen tower can technically reach the square
      // but leaves the gate intact. Let troops already attacking finish it.
      const finishWall = committed(c) && c.time - b.phaseAt < BOMBARD_FIRST + 40;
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
      // Our broken Town Hall countdown runs (play-test round 2): go and hold by the hall now.
      if (hallInfo(world, city, hall) && hall.by === c.owner) {
        setPhase(b, 'capture', c.time);
        return conquerThink(c, city, step);
      }
      // A slow and safe general lets the engines bring down the towers over the square first; the
      // archers keep shooting from their line meanwhile (round 13b: from out of reach while towers cover
      // it), the rest wait out of reach. Not once the storm is under way. Round 13c (siege2): the same
      // rule as the breach's (towersReady), so the two waits never add up.
      if (!b.storm && holdOff(c, o)) return false;
      if (!b.storm && c.doc.waitForBreach && !pressOpening(c, gapOf(c, o)) && !stormReady(c, o)) {
        // Round 16 (siege pass 2): mantlets for all outside the ring. The foot wait out of reach (sent to the
        // towers over an open way in, they walked through it to the towers' inner faces, into the town's fire).
        mantlets(c, o);
        engines(c, o, -1, true);
        // Round 16b (siege3): the foot serve the engines meanwhile (battery), the riders watch the rear.
        guard = null;
        coverNeed = false;
        const helpers = battery(c, o, true);
        const shooters = cover(c, o, coverPoint(c, o));
        const watch = rearWatch(c, o, null);
        restOf(c, shooters);
        for (let i = rest.length - 1; i >= 0; i--) if (helpers.includes(rest[i]!) || watch.includes(rest[i]!)) rest.splice(i, 1);
        withSquads(c, rest, () => waitAtStage(c, o, true));
        stormTowers(c, o, gapOf(c, o));
        c.army.label = towersLabel();
        return false;
      }
      // Protect a battery from a sally. Without one, fight the gate guards
      // as part of the storm so a guard crossing the ring cannot reset it.
      if (!b.storm && !pressOnFoot(c) && clearField(c, o, name)) return false;
      // The way in is open: the general's rally before the storm (rally.ts), for the storm group.
      if (!(b.storm && c.army.order.kind === 'siege' && committed(c)) && !laddersUp(c) && stormRally(c, o)) return false;
      beginFight();
      const reach = o.wallR + DEFENCE_MARGIN + 20;
      const enemy = addDefenders(c, o, reach, false);
      // The doctrine's engage ratio over the defenders known (seen now or lately): short of it, wait
      // at the stage for more. A storm under way holds on a little longer. Round 13: the men on the
      // walls count at WALL_MEN_SHARE (they cannot all come down to the gap), and meanwhile the engines
      // widen the breach, the archers cover it and the spears brace as in the breach.
      const known = committed(c) ? 0 : defence(c, o, reach);
      if (known > 0 && c.strength < known * c.doc.engageRatio * (b.storm ? STORM_HOLD : 1)) {
        b.storm = false;
        b.stormAt = Number.NaN;
        if (o.pieces.length > 0) breach(c, o);
        else {
          // No walls at all: nothing to breach and nothing to look for, so all wait at the stage.
          engines(c, o, -1);
          waitAtStage(c, o);
        }
        c.army.label = waitLabel(squadsShort(c, known, c.doc.engageRatio));
        return false;
      }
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
      const enemy = addDefenders(c, o, CAPTURE.squareRadius + 30, false);
      const party = assaultParty(c, o, enemy > 0);
      // Our broken Town Hall countdown runs (play-test round 2): hold by the hall, whatever the towers do.
      const ours = hallInfo(world, city, hall) && hall.by === c.owner;
      // Round 13b (siegetune): no backing out to wait for towers once in the square (that walked the
      // men back and forth under the towers, play-test 13 "no loop back to stage"): the engines keep
      // on the towers from where they stand.
      // A capital needs its hall breached first. Keep a committed assault moving through the gap
      // alongside the engines. Sending the foot back to the staging line here undoes the advance.
      if (city.capital && !hallBreached(world, city) && !party) {
        const n = engines(c, o, -1);
        const press = committed(c);
        const burners = press || n === 0 || !c.doc.waitForBreach ? burnAt(c, city.townHall) : 0;
        if (press) takeSquare(c, o, false);
        else waitAtStage(c, o);
        c.army.label = n > 0 ? 'Breaching the hall' : burners > 0 ? 'Burning the hall' :
          press && !c.members.some(isInfantry) ? 'Needs infantry to capture' : 'Needs siege to breach the hall';
        return false;
      }
      engines(c, o, -1);
      placesSupport();
      const fighting = targetCount() > 0 && fight(c, Number.NaN, Number.NaN, Infinity, true) > 0;
      const inf = takeSquare(c, o, fighting);
      writeLine(c.army, b, c.cx, c.cz, o.cx, o.cz);
      if (party) c.army.label = 'Burning the hall';
      else if (inf === 0) c.army.label = 'Needs infantry to capture';
      else if (targetCount() > 0) c.army.label = 'Clearing the square';
      else if (city.capturer === c.owner && city.capture > 0) c.army.label = `Capturing ${Math.round(city.capture * 100)}%`;
      else c.army.label = `Taking ${name}`;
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
 * open. On the march the engines wait behind the line meanwhile. Play-test round 13 (conquer): at the
 * walls the spears' brace line meets the sally and a player-ordered battery keeps at its piece.
 * True when the army turned on a sally this think.
 */
function sally(c: Ctx, o: CityInfo, name: string): boolean {
  const marching = c.b.phase === 'scout' || c.b.phase === 'approach';
  // Round 16b (siege3): at the walls of a walled city the army meets a field force as a line, out of the
  // walls' reach (fieldThreat).
  if (!marching && o.pieces.length > 0) return fieldThreat(c, o, name);
  const wallOut = marching ? 4 : SALLY_WALL;
  // Round 16b (siege3): enemies under the cover of the towers and the men on the walls are the walls' own too:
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
    // Play-test round 10: on the march the squads that are hit (or have an enemy at their side) stop
    // and fight back, a short leash from the route; the rest wait; the march goes on once it is quiet.
    // Round 16 pass 2 (battleline, field.ts meetInLine): an army met in the open (a sally, a relief army)
    // is met in line; defenders by their walls are no field army.
    if (meetInLine(c, s > 0, skip)) return true;
    // Round 16b (armybrain, field.ts meetThreat): a force near any squad of the column (the engines behind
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
      if (marching && committed(c) && shootsWalls(sq) && wasTold(sq)) continue;
      stanceFor(sq, 'hold');
      moveTo(c.world, c.st, sq, wait.x, wait.z, toward(o, wait.x, wait.z));
    }
  }
  c.army.label = `Fighting near ${name}`;
  return true;
}

// ---- Round 16b (guard): a town with no walls and its field force ----

/** The defenders of an open town: enemy military squads seen within this of its centre, or WATCH of a squad of the army (m)... */
const OPEN_SEE = 170;
const OPEN_WATCH = 80;
/**
 * Not the town's own garrison: squads within OPEN_TOWN of its centre are the storm's business, as before (the
 * engage ratio at the stage, the rally, the storm). And a field force is one of OPEN_FORCE squads or more, or
 * of OPEN_SHARE of the army's strength (a lone squad is answered on the march as before).
 */
const OPEN_TOWN = 30;
const OPEN_FORCE = 2;
const OPEN_SHARE = 0.2;
/** ...and remembered for this long after they were last seen (s: the army sees 45 to 60 m, the brain's own memory is 45 s). */
const OPEN_REMEMBER = 150;
/** The army forms its line this far from the nearest of them (m); a body already nearer than OPEN_MIN steps back to that. */
const OPEN_MUSTER = 100;
const OPEN_MIN = 58;
/** The line waits for its stragglers (the engines, the general, the rear guard) until all stand within OPEN_SLOT m of their places, OPEN_WAIT s at most. */
const OPEN_WAIT = 20;
const OPEN_SLOT = 14;
/** A line that goes in does so once a seen defender is this near a squad of its body (m); one that stands to, once an enemy hand-to-hand squad comes within OPEN_CHARGE of one (m). */
const OPEN_GO = 45;
const OPEN_CHARGE = 30;
/**
 * The odds (its value against the defenders', the town's fire counted when they stand under it), scaled with
 * the doctrine: OPEN_SURE or better, it advances in line and goes in; under that it goes in too unless the
 * enemy is too strong to close with (caution.ts holdBack, COMMIT). Round 16c: no standing to.
 */
const OPEN_SURE = 0.6;
const OPEN_DOCTRINE = 1.4;
/** A gun squad that stands counts this much more against an army that must charge it (the closing volley, combat/ranged.ts: a gun squad beats foot of its price that charges it three times in four). */
const OPEN_GUNS = 1;
/** The town's fire is hot where its weighing value (caution.ts towersValue) is over this share of the army's: nobody follows an enemy there unless the army took that fight. A lone Town Hall is not, for a whole army. */
const OPEN_HOT = 0.15;
/** Against shooters with no foot before them (a gun line), the foot hold out of their shot and go in only at a squad the riders have in a melee, or with this many men to each of theirs (OPEN_RUSH_LATE after OPEN_GUNLINE_MAX s of it). */
const OPEN_RUSH = 1.5;
const OPEN_RUSH_LATE = 1;
const OPEN_GUNLINE_MAX = 30;
/** In a gun line fight the army's own shooters step up and shoot when they have this many times the enemy shooters' men; neither they nor the riders go at shooters under the town's fire (its arrows, and the town heals its own). */
const OPEN_OUTSHOT = 1.5;
/** Against a gun line the line's front stands this far from the nearest of them (m: out of a musket's shot, its own field gun in range behind it). */
const OPEN_STAND = 55;

/** A defender the army remembers: where it was last seen, its strength, and when. */
interface OpenFoe {
  x: number;
  z: number;
  s: number;
  at: number;
  /** Its men when last seen, when it is a bow or gun squad (else 0), and whether it fights hand to hand. */
  shots: number;
  hand: boolean;
  /** Seen this think (the contact), else null. */
  now: Contact | null;
  /** Its last place was seen empty since: it is somewhere, nobody knows where. */
  gone: boolean;
}

/** One army's field battle at an open town (per brain, runtime only: the brain is not saved, saves replay the commands). */
interface Open {
  serial: number;
  on: boolean;
  /** The line's place and facing, and when it was laid out. */
  x: number;
  z: number;
  f: number;
  at: number;
  /** 'form', 'stand' (standing to out of musket shot), 'shoot' (at its shooters' range), 'go' (advancing to go in). `since`: when the mode began. */
  mode: 'form' | 'stand' | 'shoot' | 'go';
  since: number;
  /** The line fought since it was laid out (the next one is laid where the army stands). */
  fought: boolean;
  /** The army goes in under the town's fire (it weighed that fight and took it). */
  goIn: boolean;
  /** The defenders it remembers, by squad id. */
  foes: Map<number, OpenFoe>;
  /** A gun line fight (gunLine): when it began, and when it last ran. */
  gunAt: number;
  gunSeen: number;
}
const opens = new WeakMap<Brain, Open>();
const op: Vec2 = { x: 0, z: 0 };

/**
 * Round 16b (guard; the lead's play-test: "Conquer City against an unwalled town with a defending army still
 * gets the player's army killed piecemeal"): a town with no walls seen and a field force by it. The army does
 * not march on to the stage in its column and fight squad by squad under the Town Hall's fire. It halts
 * OPEN_MUSTER from the nearest defender it knows, out of the town's fire, forms its battle line there
 * (deploy.ts formLine: foot in front, shooters behind, engines and the general in the third row, riders on the
 * wings) and waits for every squad. Then it weighs the fight (the defenders it has seen, standing gun squads a
 * little more, the town's fire when they stand under it). It advances in line and goes in together
 * (releaseLine: the foot on the enemy's foot, the riders round the wings at his shooters), unless the enemy is
 * too strong to close with: then it holds back as an Attack Area does (caution.ts holdBack). Round 16c: a fair
 * fight is taken, and after a fight it goes on at the defenders who are left. Defenders who come out are met by the line where it stands; nobody
 * follows them back under the town's fire unless the army took that fight. While this runs the army's sense
 * weighs the fight too and breaks off a lost one (caution.ts fieldPhase). True when the think was spent; false
 * with no field force known (the order goes on).
 */
function openField(c: Ctx, o: CityInfo, name: string): boolean {
  const b = c.b;
  let st = opens.get(b);
  if (st === undefined) {
    st = { serial: -1, on: false, x: 0, z: 0, f: 0, at: 0, mode: 'form', since: 0, fought: false, goIn: false, foes: new Map(), gunAt: 0, gunSeen: -Infinity };
    opens.set(b, st);
  }
  if (st.serial !== b.serial) {
    st.serial = b.serial;
    st.on = false;
    st.goIn = false;
    st.fought = false;
    st.foes.clear();
  }
  // The army's body (its foot and shooters; riders scout ahead, engines trail).
  let bx = 0;
  let bz = 0;
  let bn = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    if (role !== 'melee' && role !== 'spear' && role !== 'ranged') continue;
    bx += sq.anchor.x;
    bz += sq.anchor.z;
    bn++;
  }
  if (bn === 0) return false;
  bx /= bn;
  bz /= bn;
  // The defenders: seen now (on the ground by the town, or near the army), and those remembered.
  for (const m of st.foes.values()) m.now = null;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (!e.visible || !e.military || e.sq.retreating || e.sq.garrison >= 0) continue;
    const dc = dist(e.x, e.z, o.cx, o.cz);
    if (dc <= OPEN_TOWN) {
      st.foes.delete(e.id);
      continue;
    }
    let by = dc <= OPEN_SEE;
    for (let i = 0; i < c.squads.length && !by; i++) if (dist(c.squads[i]!.anchor.x, c.squads[i]!.anchor.z, e.x, e.z) <= OPEN_WATCH) by = true;
    if (!by) continue;
    let m = st.foes.get(e.id);
    if (m === undefined) {
      m = { x: 0, z: 0, s: 0, at: 0, shots: 0, hand: false, now: null, gone: false };
      st.foes.set(e.id, m);
    }
    m.x = e.x;
    m.z = e.z;
    m.s = e.strength;
    m.shots = e.ranged && !e.siege ? aliveMen(e.sq) : 0;
    m.hand = !e.ranged && !e.siege && e.sq.type.special !== 'general';
    m.at = c.time;
    m.now = e;
    m.gone = false;
  }
  let ex = 0;
  let ez = 0;
  let ew = 0;
  let known = 0;
  let total = 0;
  let gap = Infinity;
  let nx = 0;
  let nz = 0;
  let near = false;
  let charge = false;
  let guns = 0;
  let under = 0;
  let handFoes = 0;
  let shooters = 0;
  let shotMen = 0;
  let shotAll = 0;
  const own = c.strength;
  const hot = (x: number, z: number): boolean => towersValue(c, x, z, 0) > own * OPEN_HOT;
  for (const [id, m] of st.foes) {
    const sq = c.world.getSquad(id);
    if (sq === undefined || sq.destroyed || sq.retreating || c.time - m.at > OPEN_REMEMBER) {
      st.foes.delete(id);
      continue;
    }
    const w = Math.max(1, m.s);
    total += w;
    shotAll += m.shots;
    if (m.now === null && !m.gone && c.world.vision.visible(c.owner, m.x, m.z)) m.gone = true;
    if (m.hand) handFoes++;
    if (m.gone) continue;
    ex += m.x * w;
    ez += m.z * w;
    ew += w;
    if (hot(m.x, m.z)) under += w;
    let d = Infinity;
    for (let i = 0; i < c.squads.length; i++) {
      const role = roleOf(c.squads[i]!);
      if (role === 'melee' || role === 'spear' || role === 'ranged') d = Math.min(d, dist(c.squads[i]!.anchor.x, c.squads[i]!.anchor.z, m.x, m.z));
    }
    if (d < gap) {
      gap = d;
      nx = m.x;
      nz = m.z;
    }
    const e = m.now;
    if (e === null) continue;
    known += w;
    if (d <= OPEN_GO) near = true;
    if (d <= OPEN_CHARGE && !e.ranged && !e.siege) charge = true;
    if (e.ranged && !e.sq.moving && RANGED[e.sq.type.ranged!].volley) guns += e.strength;
    if (e.ranged && !e.siege) {
      shooters++;
      shotMen += aliveMen(e.sq);
    }
  }
  if (ew <= 0 || (st.foes.size < OPEN_FORCE && total < c.strength * OPEN_SHARE)) {
    // None known, nobody knows where they went, or no force worth a line: the order goes on (they are
    // remembered when seen again).
    st.on = false;
    st.goIn = false;
    st.fought = false;
    return false;
  }
  ex /= ew;
  ez /= ew;
  let melee = false;
  for (let i = 0; i < c.squads.length; i++) if (c.squads[i]!.engaged && roleOf(c.squads[i]!) !== 'cavalry') melee = true;
  // Still far from them, and no line yet: march on (the scout rides, the column closes up at the line).
  if (!st.on && !melee && !near && gap > OPEN_MUSTER + 15) return false;
  fieldPhase(c);
  b.storm = false;
  // The line's place: OPEN_MUSTER from the nearest of them toward the body (a body nearer than that stays where
  // it is, one nearer than OPEN_MIN steps back), out of the town's fire.
  if (!st.on) {
    const l = Math.max(1e-6, dist(bx, bz, nx, nz));
    // After a fight the line is dressed where the army stands (no step back out of a won field).
    const want = Math.max(st.fought ? OPEN_STAND - 8 : OPEN_MIN, Math.min(OPEN_MUSTER, l));
    let px = nx + ((bx - nx) / l) * want;
    let pz = nz + ((bz - nz) / l) * want;
    if (keepOff(c, px, pz, px + (px - o.cx), pz + (pz - o.cz), 12, op)) {
      px = op.x;
      pz = op.z;
    }
    st.on = true;
    st.x = px;
    st.z = pz;
    st.f = Math.atan2(ex - px, ez - pz);
    st.at = c.time;
    st.mode = 'form';
    st.since = c.time;
    st.goIn = false;
    st.fought = false;
    clearMarch(b);
  }
  c.army.path.length = 0;
  // Only shooters left of them (none that fights hand to hand is remembered): a gun line, or what a won fight
  // left by the hall. The foot do not charge it (gunLine).
  if (!committed(c) && handFoes === 0 && shooters > 0 && near && st.mode !== 'form') return gunLine(c, o, st, name, shotMen, nx, nz, ex, ez);
  // In contact (a squad of the body in a melee, an enemy hand-to-hand squad coming on, or the line that goes in
  // is near): the line goes in. Defenders under hot fire from the town are left there unless the army took that
  // fight (goIn) or one is on top of a squad.
  if (melee || charge || (near && st.mode === 'go')) {
    // A melee under the town's fire is the army's fight now: all go in, nobody is left to fight it alone.
    for (let i = 0; i < c.squads.length && !st.goIn; i++) {
      const sq = c.squads[i]!;
      if (sq.engaged && roleOf(sq) !== 'cavalry' && hot(sq.anchor.x, sq.anchor.z)) st.goIn = true;
    }
    beginFight();
    for (const m of st.foes.values()) {
      const e = m.now;
      if (e === null) continue;
      if (!committed(c) && !st.goIn && hot(e.x, e.z)) {
        let on = false;
        for (let i = 0; i < c.squads.length && !on; i++) if (dist(c.squads[i]!.anchor.x, c.squads[i]!.anchor.z, e.x, e.z) <= FIELD_MELEE) on = true;
        if (!on) continue;
      }
      addTarget(e);
    }
    const sent = targetCount() > 0 ? releaseLine(c) : 0;
    // Whoever the fight left with nothing (his enemy went back under the town's fire) comes back to the line.
    lineSlots(c.squads, st.x, st.z, st.f);
    for (let i = 0; i < c.squads.length; i++) {
      const sq = c.squads[i]!;
      if (wasSent(sq) || wasTold(sq) || sq.engaged) continue;
      if (isEngine(sq) && sq.order.kind !== 'attack') continue;
      stanceFor(sq, 'hold');
      moveTo(c.world, c.st, sq, slotX[i]!, slotZ[i]!, st.f);
    }
    // An engine with enemy melee at it rolls behind the line.
    for (let i = 0; i < c.squads.length; i++) {
      const sq = c.squads[i]!;
      if (!isEngine(sq) || !shouldWithdraw(c, sq, ENGINE_ALERT)) continue;
      stanceFor(sq, 'hold');
      moveTo(c.world, c.st, sq, st.x - Math.sin(st.f) * 30, st.z - Math.cos(st.f) * 30, st.f, true);
    }
    st.fought = true;
    c.army.label = sent > 0 ? `Fighting near ${name}` : `Holding the line near ${name}`;
    return true;
  }
  // The fight is over and defenders are left: dress a new line where the army stands, and weigh again.
  // Round 16c: after a fight the army does not dress a new line and weigh again (the user: "they keep forming
  // a line and falling back"). It goes on at the defenders who are left.
  if (st.fought) {
    st.fought = false;
    st.mode = 'go';
    st.since = c.time;
    st.goIn = true;
  }
  // Form the line and wait for every squad.
  if (st.mode === 'form') {
    const formed = formLine(c, st.x, st.z, st.f);
    let late = 0;
    for (let i = 0; i < c.squads.length; i++) if (dist(c.squads[i]!.anchor.x, c.squads[i]!.anchor.z, slotX[i]!, slotZ[i]!) > OPEN_SLOT) late++;
    if ((!formed || late > 0) && c.time - st.at < OPEN_WAIT) {
      c.army.label = formed ? 'Gathering the army' : `Forming a line near ${name}`;
      return true;
    }
    st.mode = 'stand';
    st.since = c.time;
  }
  // Weigh the fight: the defenders it remembers (those in sight weighed squad by squad, caution.ts weighPlace,
  // the rest by their share), and the town's fire when most of them stand under it. Gun squads are weighed at
  // their worth against foot in strength.ts (GUN_CLOSE, round 16b weigh), so `guns` and OPEN_GUNS are no longer added.
  const covered = under > ew * 0.5;
  const w = weighPlace(c, ex, ez, OPEN_SEE);
  const foe = (known > 0 && w.foe > 0 ? w.foe * Math.max(1, total / known) : total) + (covered ? towersValue(c, ex, ez, 30) : 0);
  const ratio = foe > 0 ? w.own / foe : Infinity;
  const scale = c.doc.engageRatio / OPEN_DOCTRINE;
  // Round 16c (the user: "they keep forming a line and retreating instead of attacking"): a fair fight is
  // taken. Only an enemy too strong to close with (caution.ts holdBack) stops it; there is no standing to.
  if (st.mode !== 'go') {
    if (ratio < OPEN_SURE * scale && holdBack(c, ex, ez, OPEN_SEE)) {
      // Too strong to close with (caution.ts): it shoots from its shooters' range, waits out of reach, or falls back.
      st.on = false;
      return true;
    }
    st.mode = 'go';
    st.since = c.time;
    st.goIn = covered;
  }
  // Advance in line on them, without the engines (a ram or a limbered gun in the line held the whole line to
  // its pace; the engines that shoot squads come on behind it: the fight sends them, engage.ts).
  hands.length = 0;
  for (let i = 0; i < c.squads.length; i++) if (!isEngine(c.squads[i]!)) hands.push(c.squads[i]!);
  withPart(c, hands, () => advanceLine(c, nx, nz));
  return true;
}

/**
 * Round 16b (guard): the army against shooters with no foot before them (a gun line; the gunmen a won fight
 * left standing by their Town Hall). A gun squad's closing volley beats foot that charges it (combat/ranged.ts),
 * so the foot do not: the line stands out of musket shot, the riders charge the shooters (a volley does not
 * stop horse), the army's own shooters step up and shoot when they clearly outshoot them (OPEN_OUTSHOT), the
 * field gun fires over the line, and the foot go in only at a squad that is in a melee already, or with
 * OPEN_RUSH men to each of theirs (OPEN_RUSH_LATE after OPEN_GUNLINE_MAX s). Shooters under the town's fire
 * are left to the field gun until the rush. (nx, nz): the nearest of them; (ex, ez): their centre; `shotMen`: their men.
 */
function gunLine(c: Ctx, o: CityInfo, st: Open, name: string, shotMen: number, nx: number, nz: number, ex: number, ez: number): boolean {
  let footMen = 0;
  let ownShot = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    if (role === 'melee' || role === 'spear') footMen += aliveMen(sq);
    else if (role === 'ranged') ownShot += aliveMen(sq);
  }
  if (c.time - st.gunSeen > 10) st.gunAt = c.time;
  st.gunSeen = c.time;
  const rush = footMen >= shotMen * (c.time - st.gunAt > OPEN_GUNLINE_MAX ? OPEN_RUSH_LATE : OPEN_RUSH);
  const l = Math.max(1e-6, dist(st.x, st.z, nx, nz));
  if (Math.abs(l - OPEN_STAND) > 6) {
    st.x = nx + ((st.x - nx) / l) * OPEN_STAND;
    st.z = nz + ((st.z - nz) / l) * OPEN_STAND;
    st.f = Math.atan2(ex - st.x, ez - st.z);
  }
  lineSlots(c.squads, st.x, st.z, st.f);
  let busyNow = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    const gun = isEngine(sq) && sq.type.ranged !== null && attacksSquads(sq);
    const foot = role === 'melee' || role === 'spear';
    // Who it may go at: riders any of them, the foot one in a melee (or any, in a rush), shooters and the gun
    // the nearest they reach.
    let best: Contact | null = null;
    let bestD = Infinity;
    if (role === 'cavalry' || foot || gun || (role === 'ranged' && ownShot >= shotMen * OPEN_OUTSHOT)) {
      if (gun) bestD = RANGED[sq.type.ranged!].range * 0.95;
      for (const m of st.foes.values()) {
        const e = m.now;
        if (e === null || !e.ranged || e.siege) continue;
        if (foot && !rush && !e.sq.engaged) continue;
        if (!foot && !gun && !rush && reachOf(c, e.x, e.z, 0) > 0) continue;
        const d = dist(e.x, e.z, sq.anchor.x, sq.anchor.z) - (e.sq.engaged && !gun ? 20 : 0);
        if (d < bestD) {
          bestD = d;
          best = e;
        }
      }
    }
    if (best !== null) {
      if (!isEngine(sq)) setStance(sq, 'aggressive');
      if (keepsShot(c, sq) || attackSquad(c.world, c.st, sq, best.id)) {
        busyNow++;
        continue;
      }
    }
    if (sq.engaged) continue;
    stanceFor(sq, 'hold');
    moveTo(c.world, c.st, sq, slotX[i]!, slotZ[i]!, st.f);
  }
  c.b.attacking += busyNow;
  st.fought = false;
  st.mode = 'stand';
  c.army.label = busyNow > 0 ? `Shooting from range at ${name}` : `Closing on the gunmen at ${name}`;
  return true;
}

// ---- Round 16b (siege3): attacks on the besieging army ----

/** A field enemy (military, seen, outside the ring, not on the walls) within this of the guard point, or FIELD_NEAR of a squad, is the army's business (m). */
const FIELD_SEE = 110;
const FIELD_NEAR = 60;
/** A field force of less than this share of the army's strength, and fewer than FIELD_SQUADS squads, is met by a detachment... */
const FIELD_SMALL = 0.15;
const FIELD_SQUADS = 3;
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
/** The riders' rear watch stands this far behind the guard point, away from the city (m). */
const REAR_WATCH = 30;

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
 * Round 16b (siege3): true when (x, z) lies under the cover of the city: in the range of a seen standing tower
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

/** Round 16b (siege3): how far from its centre a city's cover is taken to reach while its ring is not known: with no piece seen yet UNKNOWN_COVER, else WALL_REACH_GUESS beyond the seen walls (m). */
const UNKNOWN_COVER = 110;
const cityCover = (o: CityInfo): number => (o.pieces.length === 0 ? UNKNOWN_COVER : o.wallR + WALL_REACH_GUESS + REACH_PAD);

/** Round 16b (siege3): the point the army guards against the field: the middle of its engines that shoot walls, else the wait point. */
function guardPoint(c: Ctx, o: CityInfo, out: Vec2): void {
  let x = 0;
  let z = 0;
  let n = 0;
  for (let i = 0; i < c.members.length; i++) {
    const sq = c.members[i]!;
    if (!shootsWalls(sq)) continue;
    const g = sq.gun;
    x += g !== null ? g.pos.x : sq.anchor.x;
    z += g !== null ? g.pos.z : sq.anchor.z;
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
 * Round 16b (siege3): the field enemies seen this think: into outs (those the army may go at: out of the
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
    // be under cover too (the army came up, saw three squads before the gate and none of the seven towers yet,
    // went in, and lost 32 men to arrows).
    let covered = underCover(c, o, e.x, e.z) && coverDps(c, o, e.x, e.z) > bear;
    if (!covered && nearWalls(o, e.x, e.z)) {
      if (open < 0) open = ringOpen(c, o) ? 1 : 0;
      covered = open === 1;
    }
    if (covered) {
      danger.push(e);
      // Round 16b (engines): only one that comes on (holdPursuit lets one that walks home or stands go).
      if (gap <= FIELD_ON && comesOn(e.sq)) onTop.push(e);
    } else {
      outs.push(e);
      s += e.strength;
    }
  }
  return s;
}

/** Round 16b (siege3): true when (x, z) lies within WALL_REACH_GUESS of a seen standing piece of the city. */
function nearWalls(o: CityInfo, x: number, z: number): boolean {
  for (let i = 0; i < o.pieces.length; i++) if (footprintDistance(o.pieces[i]!, x, z) <= WALL_REACH_GUESS) return true;
  return false;
}

/**
 * Round 16b (siege3): the expected damage a second the city's cover does to men who fight at (x, z): its seen
 * towers in range (towerDps, less when suppressed) and the seen shooters on its walls in range (as wallDps).
 */
function coverDps(c: Ctx, o: CityInfo, x: number, z: number): number {
  let s = 0;
  for (let i = 0; i < o.pieces.length; i++) {
    const t = o.pieces[i]!;
    if (t.type !== 'tower' || t.state !== 'done' || dist(t.x, t.z, x, z) > structureWeapon(t).range || !towerCovers(t, o.city, x, z)) continue;
    const sup = towerSuppression(c.world, t);
    s += towerDps(t) * (1 - TOWER_SLOW * sup) * (1 - TOWER_AIM * 0.5 * sup);
  }
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    const r = shotReach(o, e);
    if (r < 0 || dist(e.x, e.z, x, z) > r) continue;
    const w = RANGED[e.sq.type.ranged!];
    s += (aliveMen(e.sq) * w.damage * w.accuracy * WALL_HIT * 2) / (w.reloadMin + w.reloadMax);
  }
  return s;
}

/** Round 16b (siege3): an engine takes no stand within this of an enemy hand-to-hand squad outside the walls (m). */
const STAND_DANGER = 55;

/** Round 16b (siege3): true when an enemy hand-to-hand squad outside the walls (under their cover or out of it: fieldEnemies first) stands within STAND_DANGER of (x, z). */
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

/** Round 16b (siege3): true when an enemy hand-to-hand squad stands outside the walls under their cover within WORK_DANGER of piece `p` (fieldEnemies first). */
function pieceDanger(p: Building): boolean {
  for (let k = 0; k < danger.length; k++) {
    const e = danger[k]!;
    if (!e.ranged && !e.siege && footprintDistance(p, e.x, e.z) <= WORK_DANGER) return true;
  }
  return false;
}

/** Round 16b (siege3): true when contact `e` fights hand to hand (foot or riders, not shooters, engines or a general). */
const handFoe = (e: Contact): boolean => !e.ranged && !e.siege && e.sq.type.special !== 'general';

/**
 * Round 16b (siege3, "they get attacked by other units and get suicided"): the besieging army and a field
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
  let squads = outs.length;
  for (let k = 0; k < outs.length; k++) {
    const e = outs[k]!;
    const w = Math.max(1, e.strength);
    tx += e.x * w;
    tz += e.z * w;
    tw += w;
  }
  let coming = false;
  for (let k = 0; k < danger.length; k++) {
    const e = danger[k]!;
    if (!handFoe(e)) continue;
    cov += e.strength;
    squads++;
    if (comesOn(e.sq)) coming = true;
    if (outs.length > 0) continue;
    const w = Math.max(1, e.strength);
    tx += e.x * w;
    tz += e.z * w;
    tw += w;
  }
  // Once the column is moving, engage the gate guard in front of it.
  // Keep the ram and battery on their targets during the fight.
  if (committed(c) && b.phase === 'breach' && b.wallCommitted && outs.length === 0 && cov > 0 && hasWallShooters(c)) {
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
  // Round 16b (engines): enemies that only stand under the walls' cover (none out of it, none coming on) are the
  // walls' own: the siege goes on round them (pieceDanger, fieldNear and engineReach keep the work and the
  // engines away). Standing to for them held the army at its stage for good (squads before the gate on guard).
  if (outs.length === 0 && (cov <= 0 || !coming)) {
    fs.on = false;
    return false;
  }
  // Do not keep recalling crews to face guards that never leave the walls.
  // Continue meeting a real sally as soon as it reaches the siege line.
  if (committed(c) && outs.length === 0 && onTop.length === 0 && fs.on && c.time - fs.at > FIELD_HOLD) return false;
  tx /= tw;
  tz /= tw;
  // A small force: a detachment meets what is out of cover, the squads right there fight one that came on
  // top of them from under it, and the siege goes on.
  // Once the column is moving, guards still under the walls are a local
  // fight. Pull only nearby squads off the work, never the whole column.
  const atWall = outs.length === 0 && (b.wallCommitted || b.phase === 'assault') && pressOnFoot(c);
  if (atWall || (!fs.on && threat + cov < c.strength * FIELD_SMALL && squads < FIELD_SQUADS)) {
    fs.on = false;
    if (outs.length > 0) {
      if (detachment(c, tx, tz, threat)) {
        detach(c, hands, outs);
        return false;
      }
    } else {
      hands.length = 0;
      for (let i = 0; i < c.squads.length && onTop.length > 0; i++) {
        const sq = c.squads[i]!;
        const role = roleOf(sq);
        if (isEngine(sq) || role === 'general' || role === 'support') continue;
        for (let k = 0; k < onTop.length; k++) {
          if (dist(sq.anchor.x, sq.anchor.z, onTop[k]!.x, onTop[k]!.z) <= FIELD_HELP) {
            hands.push(sq);
            break;
          }
        }
      }
      detach(c, hands, onTop);
      return false;
    }
  }
  // All hands. But first: squads an enemy came on top of under the walls' cover fight him where they stand,
  // with those within FIELD_HELP of him (they cannot get away); nobody else goes in under the walls for them.
  if (onTop.length > 0) {
    hands.length = 0;
    for (let i = 0; i < c.squads.length; i++) {
      const sq = c.squads[i]!;
      const role = roleOf(sq);
      if (isEngine(sq) || role === 'general' || role === 'support') continue;
      for (let k = 0; k < onTop.length; k++) {
        if (dist(sq.anchor.x, sq.anchor.z, onTop[k]!.x, onTop[k]!.z) <= FIELD_HELP) {
          hands.push(sq);
          break;
        }
      }
    }
    detach(c, hands, onTop);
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
  let go = outs.length > 0 && (c.time - fs.formedAt >= FIELD_HOLD || (committed(c) && c.time - fs.at > 12));
  for (let k = 0; k < outs.length; k++) {
    const e = outs[k]!;
    addTarget(e);
    for (let i = 0; i < hands.length && !go; i++) if (dist(hands[i]!.anchor.x, hands[i]!.anchor.z, e.x, e.z) <= FIELD_GO) go = true;
  }
  for (let k = 0; k < danger.length; k++) {
    const e = danger[k]!;
    let close = false;
    for (let i = 0; i < hands.length && !close; i++) if (dist(hands[i]!.anchor.x, hands[i]!.anchor.z, e.x, e.z) <= FIELD_MELEE) close = true;
    // Round 16b (engines): one that comes on; one that walks home under the walls is let go (holdPursuit).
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
  // A player's battery keeps working. Uncommitted engines may fall back behind the line.
  if (b.phase === 'breach') {
    const piece = breachTarget(c, o);
    bombard(c, o, piece, gateOf(c, o), ditchBefore(c, o, piece));
  } else if (b.phase === 'assault') engines(c, o, -1, true);
  else stageGuns(c, o);
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (!isEngine(sq) || pushingRam(c, sq) || !shouldWithdraw(c, sq, ENGINE_ALERT, o)) continue;
    engineTo(c, o, sq, fs.x - Math.sin(fs.f) * 30, fs.z - Math.cos(fs.f) * 30, fs.f);
  }
  c.army.label = go && sent > 0 ? `Fighting near ${name}` : outs.length > 0 ? `Forming a line near ${name}` : `Standing to: enemy outside ${name}`;
  c.army.path.length = 0;
  return true;
}

/**
 * Round 16b (siege3): the detachment for a small field force of strength `threat` about (tx, tz), into `hands`:
 * riders first, then squads not at a structure, nearest first, until they have FIELD_DETACH times its
 * strength. False when that takes more than FIELD_ALL of the army's fighting squads (all hands then).
 */
function detachment(c: Ctx, tx: number, tz: number, threat: number): boolean {
  hands.length = 0;
  let pool = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const role = roleOf(c.squads[i]!);
    if (!isEngine(c.squads[i]!) && role !== 'general' && role !== 'support') pool++;
  }
  let s = 0;
  while (s < threat * FIELD_DETACH) {
    let best: Squad | null = null;
    let bestS = Infinity;
    for (let i = 0; i < c.squads.length; i++) {
      const sq = c.squads[i]!;
      const role = roleOf(sq);
      if (isEngine(sq) || role === 'general' || role === 'support' || hands.includes(sq) || siegeOf(sq).ladder !== null) continue;
      const k = dist(sq.anchor.x, sq.anchor.z, tx, tz) + (sq.order.kind === 'attackBuilding' ? 60 : 0) - (role === 'cavalry' ? 40 : 0);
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
 * Round 16b (siege3): squads `list` fight contacts `cands` on their own this think (engage.ts fight); those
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
 * Round 16b (engines): true when enemy squad `t` comes on to fight (an attack order), not one that walks home
 * (a beaten sally falls back on a move order, still in a melee with its pursuers) or stands on guard.
 */
const comesOn = (t: Squad): boolean => t.order.kind === 'attack';

/**
 * Round 16b (engines, "a garrison that sallies again and again"): the pursuit stops at the walls. Before the
 * storm no squad of the army fights inside the ring, nor follows an enemy into it or onto the walls, nor
 * follows one that walks home under the walls' cover (coverDps over what the army bears: fieldEnemies); it
 * breaks off and walks back to the wait point. An enemy under cover that comes on at a squad is fought where
 * it stands (onTop). Shooters keep their marks (the archers shoot the men on the walls from their line). In
 * the Defend City case a beaten sally fell back through its gate, and the line ran after it into the gate and
 * the square, where the towers and the bows on the walls shot it down (the army lost 40 to 70 men a sally).
 */
function holdPursuit(c: Ctx, city: City): void {
  const b = c.b;
  if (b.storm || (b.phase !== 'stage' && b.phase !== 'breach' && b.phase !== 'assault')) return;
  if (b.phase === 'assault' && committed(c) && (clearing || !hasWallShooters(c))) return;
  const o = cityInfo(c.world, c.owner, city);
  if (o.pieces.length === 0) return;
  const bear = (FIELD_LOSS * stormHp(c)) / FIELD_FIGHT;
  let back = false;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (sq.retreating || siegeOf(sq).ladder !== null || (committed(c) && (b.wallCommitted || c.army.order.kind === 'siege') && detached.includes(sq))) continue;
    if (isEngine(sq)) {
      // An engine's walk through the town goes round it too.
      if (sq.order.kind === 'move' && pathInside(o, sq)) engineTo(c, o, sq, sq.order.target.x, sq.order.target.z, sq.order.facing, false, true);
      continue;
    }
    // The work at the walls (sapping, burning, a ladder to raise) is the siege's own: a squad at a piece may stand
    // on the town's side of the ring's line.
    if (sq.order.kind === 'attackBuilding') continue;
    if (b.phase === 'breach' && committed(c) && roleOf(sq) === 'ranged' && sq.order.kind === 'move') continue;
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
    if (!back) {
      waitPoint(c, o, wait);
      back = true;
    }
    engineTo(c, o, sq, wait.x, wait.z, toward(o, wait.x, wait.z), true);
  }
}

/** Round 16b (engines): true while the army clears the field before its storm this think (clearField; conquerCity clears it). */
let clearing = false;

/**
 * Round 16b (engines): enemy foot or riders who stand outside the walls within the storm's reach (fieldEnemies:
 * danger, under the walls' cover) are fought first, by all hands but the engines, before the storm goes. The
 * storm went past them into the gap and they fell on its flank and rear (the "outside" runs lost 60 to 80 men
 * that way). The towers over the way in are down by then (towersReady). Not when the army is too weak for
 * them (the storm's wait on the defence holds it then). True when the think was spent.
 */
function clearField(c: Ctx, o: CityInfo, name: string): boolean {
  const reach = o.wallR + DEFENCE_MARGIN + 20;
  beginFight();
  let s = 0;
  for (let k = 0; k < danger.length; k++) {
    const e = danger[k]!;
    if (!handFoe(e) || dist(e.x, e.z, o.cx, o.cz) > reach) continue;
    addTarget(e);
    s += e.strength;
  }
  if (targetCount() === 0 || (!committed(c) && c.strength < s * c.doc.engageRatio)) return false;
  clearing = true;
  engines(c, o, -1, true);
  fight(c, Number.NaN, Number.NaN, Infinity, true);
  c.army.label = `Clearing the field before ${name}`;
  return true;
}

/** Round 16b (engines): an enemy hand-to-hand squad outside the walls within this of an engine is at the engines (m)... */
const GUARD_ALERT = 30;
/** ...and the free foot or riders within this of it go at it at once, at most GUARD_MAX squads, until they match its strength (m). */
const GUARD_REACH = 50;
const GUARD_MAX = 2;

/**
 * Round 16b (engines, "guns and engines die"): the engines' guard. An enemy foot or rider squad outside the walls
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
        const g = q.gun;
        if (dist(g !== null ? g.pos.x : q.anchor.x, g !== null ? g.pos.z : q.anchor.z, e.x, e.z) <= GUARD_ALERT && outsideRing(o, e.x, e.z)) at = true;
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

/** Round 16b (engines): squads guardEngines sent this think. */
const guarding: Squad[] = [];

/**
 * Should the engine withdraw from nearby melee? A player-committed battery stays in place. A raised
 * ladder never counts as threatened. Round 16b (guard): with the city `o` given, men inside its ring are no
 * threat to an engine outside it (a standing wall is between them: at a tight ring the garrison in the square
 * stood 14 m from the rams at the wall, and the rams rolled back and came on again for ever). Men who come
 * out by a gate are outside the ring and count.
 */
function shouldWithdraw(c: Ctx, sq: Squad, r = ENGINE_SAFE, o: CityInfo | null = null): boolean {
  // Crossing this radius repeatedly used to cancel setup before the first shot.
  if (committed(c) && shootsWalls(sq)) return false;
  if (siegeOf(sq).ladder !== null) return false;
  const g = sq.gun;
  const x = g !== null ? g.pos.x : sq.anchor.x;
  const z = g !== null ? g.pos.z : sq.anchor.z;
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
function formStage(c: Ctx, o: CityInfo): number {
  waitPoint(c, o, wait);
  const f = toward(o, wait.x, wait.z);
  const width = (committed(c) ? approachSlots : lineSlots)(c.squads, wait.x, wait.z, f);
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
  let late = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    stanceFor(sq, 'hold');
    if (atStructure(c, sq) || pushingRam(c, sq)) continue;
    // Round 13c (siege2): an engine on its way to its stand (stageGuns) is waited for until it is there.
    if (busy.includes(sq)) {
      if (laggard(sq) && recOf(c.st, sq).kind === 'move') late++;
      continue;
    }
    moveTo(c.world, c.st, sq, slotX[i]!, slotZ[i]!, f);
    if (laggard(sq) && dist(sq.anchor.x, sq.anchor.z, slotX[i]!, slotZ[i]!) > ENGINE_NEAR) late++;
  }
  c.army.path.length = 0;
  return late;
}

/**
 * Round 13c (siege2): at the stage, the engines that shoot walls walk to the stand for their first tower
 * over the way in while the storm would wait on them (towersReady, towerFor, goStand), else for the
 * breach piece; the stage waits for them (formStage).
 */
function stageGuns(c: Ctx, o: CityInfo): void {
  const piece = breachTarget(c, o);
  stormTowers(c, o, piece);
  // As bombard: towers only while the storm would wait on them.
  const ready = committed(c) ? approachTowers === 0 : towersReady(c, o);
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
  if (!committed(c)) return false;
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
  // Round 13 verify: a piece already hit is finished first; an untouched one gives way to the rule's
  // pick, which changes as more of the ring is seen (from the stage only the tall towers show, so the
  // first pick was a tower, kept for good once the gate came into view).
  if (held !== null && (held.integrity < held.maxIntegrity || (committed(c) && held.type === 'wall'))) return held;
  const gate = gateOf(c, o);
  let p = gate !== null ? besideGate(o, gate, b.stageX, b.stageZ) : null;
  // A crew needs a real span. Tall towers and gates are visible before
  // wall pieces, so switch to a suitable wall as soon as one is spotted.
  if (committed(c) && p === null && c.squads.some((sq) => siegeRole(sq) === 'ladder')) {
    let d = dist(b.stageX, b.stageZ, o.cx, o.cz);
    for (const span of o.pieces) {
      if (span.type !== 'wall' || span.w < GAP_MIN) continue;
      const near = dist(b.stageX, b.stageZ, span.x, span.z);
      if (near < d) {
        p = span;
        d = near;
      }
    }
  }
  if (p === null) p = gate ?? breachPiece(o, b.stageX, b.stageZ, false) ?? held;
  b.breachId = p !== null ? p.id : -1;
  return p;
}

/**
 * The seen standing gate of the city nearest the stage, or null (round 13: the rams' piece). Only a gate
 * on the army's side (no nearer the city's centre than the stage is): a ram never crosses the city.
 */
function gateOf(c: Ctx, o: CityInfo): Building | null {
  if (o.innerBreach !== null) return o.innerBreach.type === 'gate' ? o.innerBreach : null;
  let best: Building | null = null;
  let bestD = dist(o.cx, o.cz, c.b.stageX, c.b.stageZ);
  for (let i = 0; i < o.gates.length; i++) {
    const g = o.gates[i]!;
    const d = dist(g.x, g.z, c.b.stageX, c.b.stageZ);
    if (d < bestD) {
      bestD = d;
      best = g;
    }
  }
  return best;
}

/** The standing wall piece that touches `gate` (ends within PIECE_TOUCH), nearest (sx, sz), or null. */
function besideGate(o: CityInfo, gate: Building, sx: number, sz: number): Building | null {
  let best: Building | null = null;
  let bestD = Infinity;
  for (let i = 0; i < o.pieces.length; i++) {
    const p = o.pieces[i]!;
    // Round 13 verify: a short end piece between the gate and its tower opens no way in; the gate itself then.
    if (p.type !== 'wall' || p.w < GAP_MIN) continue;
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
 * Round 13: a dry ditch piece of the city on the line from the stage to the middle of piece `p` (rams,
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
 * Round 13: up to FILLERS foot squads fill ditch piece `d` (combat/fill.ts): engineers first, then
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

function pressOnFoot(c: Ctx): boolean {
  return committed(c) && !hasWallShooters(c);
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
/** Round 13b: the tower the engines break first this think (towerFor), or null. */
let bombTower: Building | null = null;

/**
 * Round 13: the engines at their work: guns and engines on the breach piece `piece`, rams at `gate`
 * (else the piece), ladders at the piece (a wall piece beside it when the piece is the gate: siege.ts);
 * a ram or ladder whose way a dry ditch cuts (`ditch` before the piece, ditchBefore the gate) waits at
 * the stage until it is filled, and an uncommitted engine with enemy melee near it (shouldWithdraw) pulls back there
 * until they are gone. A raised ladder is never moved. Round 13b (siegetune): while towers cover the
 * breach the engines break them first. Round 13c (siege2): the engines walk round the ring to stands out
 * of every reach (towerFor, goStand) and break the towers over the way in until the storm need not wait
 * on them (towersReady), then the breach piece (not the gate while a ram works at it). A ram or ladder
 * sets off once no tower stands over its own approach (a ladder also once the men on the walls by its
 * piece are gone or under the archers' cover: ladderCover), and once off it commits: it goes on inside a
 * tower's reach, and outside one it holds where it stands (rollOn) instead of walking back to the stage.
 */
function bombard(c: Ctx, o: CityInfo, piece: Building | null, gate: Building | null, ditch: Building | null): void {
  bombSiege = 0;
  bombShooting = 0;
  bombRams = 0;
  bombTower = null;
  const gap = gapOf(c, o);
  stormTowers(c, o, gap ?? piece);
  const press = committed(c);
  const ready = press ? !coveredApproach(c, o) || c.time - c.b.phaseAt >= BOMBARD_FIRST : towersReady(c, o);
  const clearing = press && !ready && gap === null && holdForBattery(c);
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
      const tower = !ready || gap !== null || sharedGate ? towerFor(c, o, sq, !press && !ready) : null;
      const t = tower ?? (gap === null && (press || !sharedGate) ? piece : null);
      if (t !== null && !shouldWithdraw(c, sq, ENGINE_SAFE, o)) {
        if (tower !== null) bombTower = tower;
        bombSiege++;
        if (goStand(c, o, sq, t)) bombShooting++;
        continue;
      }
      if (t === null && gap !== null) {
        if (!supportAssault(c, o, sq)) coverSquare(c, o, sq);
        continue;
      }
    } else {
      const ram = siegeRole(sq) === 'ram';
      // A guard weaving in and out of melee range used to alternate an
      // attack and a long retreat every think. Keep rolling on the same
      // piece. Nearby foot handle the guard while the crew works.
      if (press && ram && atWork(c, o, sq) && (!o.innerBreach || sq.targetBuilding === o.innerBreach.id)) {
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
      // Round 16b (siege3): with a piece of the ring down no ram batters on and no new ladder goes up (the ram
      // went on from the open gate to the next wall and died there; the ladder crew climbed into the town), nor
      // at a piece an enemy squad stands by outside the walls (pieceDanger).
      const open = gap !== null && gap.state === 'razed';
      if (t !== null && !open && (!clearing || atWork(c, o, sq)) && (press || !pieceDanger(t)) && ((press && ram) || !shouldWithdraw(c, sq, ENGINE_SAFE, o))) {
        const cut = ram && gate !== null ? ramDitch !== null : ditch !== null;
        // Once off it commits (atWork): only a tower over its approach stops it (rollOn). Round 16 (siege):
        // a ram goes at once under its roof (it sheds arrows and bullets, combat/tables.ts ROOF_BLOCK), only
        // a tower that shoots round shot holds it; a ladder goes up with at most LADDER_TOWERS over its piece.
        const go = !cut && (press || (ram ? heavyOver(c, o, t) === 0 : overApproach(c, o, t) <= LADDER_TOWERS && (atWork(c, o, sq) || ladderCover(c, o, t))));
        if ((go && attackStructure(c.world, c.st, sq, t.id)) || (!cut && rollOn(c, o, sq, t))) {
          bombSiege++;
          if (ram && t.type === 'gate' && sq.order.kind === 'attackBuilding') bombRams++;
          continue;
        }
      }
      // While the guns set up or a ditch is being filled, finish the
      // approach in place instead of reversing behind the battery.
      if (press && ram) {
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

/** Round 13c (siege2): seen standing towers of the city over the approach to `p` (APPROACH_OUT out from its face toward the stage). */
function overApproach(c: Ctx, o: CityInfo, p: Building): number {
  nearestOnFootprint(p, c.b.stageX, c.b.stageZ, face);
  return towersReaching(o, face.x + face.nx * APPROACH_OUT, face.z + face.nz * APPROACH_OUT, TOWER_PAD);
}

/** Round 16 (siege): seen standing towers over the approach to `p` that shoot round shot (a ram's roof does not stop it). */
function heavyOver(c: Ctx, o: CityInfo, p: Building): number {
  nearestOnFootprint(p, c.b.stageX, c.b.stageZ, face);
  return heavyCount(o, face.x + face.nx * APPROACH_OUT, face.z + face.nz * APPROACH_OUT);
}

/** Round 16 (siege pass 2): true when a seen standing tower of the city that shoots round shot reaches (x, z). */
const heavyAt = (o: CityInfo, x: number, z: number): boolean => heavyCount(o, x, z) > 0;

/** Round 16 (siege): seen standing towers of the city that shoot round shot and reach (x, z). */
function heavyCount(o: CityInfo, x: number, z: number): number {
  let n = 0;
  for (let i = 0; i < o.pieces.length; i++) {
    const t = o.pieces[i]!;
    if (t.type !== 'tower' || t.state !== 'done' || structureWeapon(t).projectile !== 'roundshot') continue;
    if (dist(t.x, t.z, x, z) <= structureWeapon(t).range + TOWER_PAD && towerCovers(t, o.city, x, z)) n++;
  }
  return n;
}

/**
 * Round 13c (siege2): a ram or ladder that set off and may not go on (a tower over its approach): once out
 * on the field (nearer the walls than the wait point) it commits. Inside a tower's reach it goes on to `t`;
 * outside every reach it holds where it stands until the tower is down (the ram walked 85 m back to the
 * stage for a newly seen tower and out again). True when it was told here; false back at the stage.
 */
function rollOn(c: Ctx, o: CityInfo, sq: Squad, t: Building): boolean {
  const g = sq.gun;
  const x = g !== null ? g.pos.x : sq.anchor.x;
  const z = g !== null ? g.pos.z : sq.anchor.z;
  waitPoint(c, o, wait);
  if (dist(x, z, o.cx, o.cz) > dist(wait.x, wait.z, o.cx, o.cz) - ENGINE_NEAR) return false;
  if (towersReaching(o, x, z, TOWER_PAD) > 0) return attackStructure(c.world, c.st, sq, t.id);
  const rec = recOf(c.st, sq);
  const hx = rec.kind === 'move' && dist(rec.gx, rec.gz, x, z) < STAND_AT * 2 ? rec.gx : x;
  const hz = rec.kind === 'move' && dist(rec.gx, rec.gz, x, z) < STAND_AT * 2 ? rec.gz : z;
  stanceFor(sq, 'hold');
  moveTo(c.world, c.st, sq, hx, hz, Math.atan2(t.x - hx, t.z - hz));
  if (!busy.includes(sq)) busy.push(sq);
  return true;
}

/**
 * Round 13c (siege2): a ladder goes up to piece `p` under cover: no seen enemy shooter on the walls within
 * LADDER_COVER of the piece, or the archers' support line stands up at its spots and shoots them (the
 * crew died at the wall before the ladder was up).
 */
function ladderCover(c: Ctx, o: CityInfo, p: Building): boolean {
  let men = false;
  for (let k = 0; k < c.contacts.length && !men; k++) {
    const e = c.contacts[k]!;
    if (e.sq.type.ranged !== null && onWall(e.sq) && footprintDistance(p, e.x, e.z) <= LADDER_COVER) men = true;
  }
  if (!men) return true;
  if (!lineSpots(c, o, p, false) || !lineUp) return false;
  for (let k = 0; k < shooterList.length; k++) {
    const sq = shooterList[k]!;
    if (dist(sq.anchor.x, sq.anchor.z, spotX[k]!, spotZ[k]!) > 2 * AT_SPOT) return false;
  }
  return true;
}

/**
 * Breach: engines bombard one piece until it falls, rams go for a gate, ladders for a wall; without
 * engines (or with a bold general) the foot burn the gate, or with no gate the wall, with torches
 * (play-test round 2). The archers cover the work from their support line behind pavises; the rest
 * wait out of reach. Play-test round 13 (conquer): the engines take the piece beside the gate the rams
 * batter, foot fill a dry ditch on the rams' and ladders' way first, and the spears brace in front of
 * the archers and engines to meet a sally.
 */
function breach(c: Ctx, o: CityInfo): void {
  const b = c.b;
  const press = committed(c);
  mantlets(c, o);
  const piece = breachTarget(c, o);
  const gate = gateOf(c, o);
  const ditch = ditchBefore(c, o, piece);
  // Round 16 (siege): no filling once a way in is open (the foot cross a ditch, the gate has its causeway).
  // Pass 2: under mantlets the fillers go whatever towers stand over the ditch (was at most LADDER_TOWERS).
  const fill = ditch ?? ditchBefore(c, o, gate);
  const work = canWork(c);
  const filling = fill !== null && gapOf(c, o) === null && work ? fill : null;
  const fillers = filling !== null ? fillDitch(c, filling) : 0;
  bombard(c, o, piece, gate, ditch);
  const siege = bombSiege;
  const shooting = bombShooting;
  const rams = bombRams;
  // Round 16 (siege pass 2): the foot work at the walls under mantlets while the engines shoot: they sap and
  // burn the breach piece and the gate, or once a way in is open the towers over it (footWork). An army with
  // no engines first makes ladders (MAKE_LADDERS) and raises one at its piece (improvise).
  const gap = gapOf(c, o);
  workList.length = 0;
  const siegeOrder = press && c.army.order.kind === 'siege';
  const gateParty = siegeOrder && gap === null && gate !== null && filling === null ? torchGate(c, gate, detached) : 0;
  const engined = hasWallShooters(c);
  const engineless = !anyEngine(c);
  // Round 16b (siege3): ladder or sapping. An army with no engines at a wall that saps slowly (stone, brick,
  // hesco, concrete: LADDER_SAP) sends one squad to the wall piece first, to raise the ladder it made; the
  // others sap the towers. Wood, earth, mudbrick and sand give way to sapping sooner than a ladder helps.
  ladderPiece = engineless ? ladderWall(c, o) : null;
  // Keep a single point of attack. Deploy the archers first, then send the
  // torch squads in under their cover. A delayed bow squad cannot stall it.
  const focus = ladderPiece ?? piece ?? gate;
  const clearing = press && gap === null && coveredApproach(c, o) && holdForBattery(c);
  const settingUp = press && !b.wallCommitted && gap === null && focus !== null && c.time - b.phaseAt < 7 && c.squads.some((sq) => roleOf(sq) === 'ranged') &&
    !c.squads.some((sq) => isInfantry(sq) && footprintDistance(focus, sq.anchor.x, sq.anchor.z) < COLUMN_GO);
  if (press && focus !== null && !clearing && !settingUp) b.wallCommitted = true;
  if (gap === null) {
    // With no engine to break them the towers come first: every one over the way in or the square, from
    // outside (none once a way in is open: see the assault's wait).
    if (ladderPiece !== null) workList.push(ladderPiece);
    if (!press && !engined) overTowers(c, o, workList, true);
    if (piece !== null && (!siegeOrder || piece !== gate) && !workList.includes(piece)) workList.push(piece);
    if (!siegeOrder && gate !== null && !workList.includes(gate)) workList.push(gate);
    if (engined || press) overTowers(c, o, workList, false);
  } else if (!engined) {
    // Round 16b (siege3): a way in is open (a ladder, a sapped piece) but the towers would still cut the storm
    // down, and no engine breaks them (the army had none, or lost its last one): the foot sap them on from
    // outside. They stood idle under "Ladders up" or "Needs siege engines" for good.
    stormTowers(c, o, gap);
    overTowers(c, o, workList, true);
  }
  guard = null;
  workOutside = gap !== null;
  let hackers = gateParty;
  if (work && !clearing && !settingUp && filling === null) hackers += footWork(c, o, workList);
  // If all the foot are gone, the remaining torch-capable archers or riders
  // can still finish the breach. Keep them out of the cover and patrol lines.
  const lastResort = press && engineless && !settingUp && gap === null && focus !== null && hackers === 0 && fillers === 0;
  if (lastResort) hackers = burnAt(c, focus.id);
  const making = engineless && !lastResort && ladderPiece !== null && c.time - b.phaseAt < (press ? 26 : MAKE_LADDERS);
  if (making) setLadderMaking(c.world, c.army.id);
  if (engineless && !making && gap === null && ladderPiece !== null) improvise(c, ladderPiece);
  // Round 16b (siege3): the foot with no safe work at the walls serve the engines (battery), and so do the
  // archers while nobody works at the walls for them to cover.
  coverNeed = press || !engined || hackers > 0 || fillers > 0 || rams > 0 || ladderGoing(c);
  // The archers cover where the work is: the engines' piece, else the gate the rams and torches are at.
  const at = press ? (gap ?? focus) : shooting > 0 ? piece : (gate ?? piece);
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
  const guards = press && engined && (!b.wallCommitted || !hasSappersAndGuard(c)) && danger.some((e) => handFoe(e) && !comesOn(e.sq));
  const covering = volley ? vp !== null : !lastResort && !clearing && !guards && coverNeed && at !== null && (press || (lineSpots(c, o, at, false) && (lineUp || !engined)));
  // A short setup is not enough time to run back behind a cannon, serve
  // it and return. Keep the assault line in place until it can advance.
  const holdLine = clearing && hasSappersAndGuard(c);
  const helpers = holdLine || (settingUp && !clearing) ? helpList : battery(c, o, !covering);
  volleyAll = volley;
  const shooters = cover(c, o, covering ? (volley ? vp : at) : null, press || volley);
  volleyAll = false;
  if (!covering) for (let i = 0; i < c.squads.length; i++) if (roleOf(c.squads[i]!) === 'ranged' && !helpers.includes(c.squads[i]!)) stopVolley(c.world, c.squads[i]!);
  const braced = covering && !settingUp && !volley && at !== null ? brace(c, o, at, shooters) : null;
  // The way in is shut but no wall has been seen yet: the fastest squad goes closer to look.
  const look = o.pieces.length === 0 ? fastest(c) : null;
  if (look !== null) moveTo(c.world, c.st, look, o.cx, o.cz, Number.NaN);
  const watch = rearWatch(c, o, look);
  rest.length = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (sq !== look && (shooters === null || !shooters.includes(sq)) && (braced === null || !braced.includes(sq)) && !watch.includes(sq) && !helpers.includes(sq)) rest.push(sq);
  }
  if (holdLine) {
    for (const sq of rest) if (sq.order.kind !== 'attack') halt(c.world, c.st, sq);
  } else withSquads(c, rest, () => waitAtStage(c, o, engined));
  if (o.pieces.length === 0) c.army.label = 'Finding a way in';
  else if (settingUp && bombTower === null) c.army.label = 'Deploying archers';
  else if (gateParty > 0) c.army.label = 'Torching the gate';
  else if (press && siege === 0 && hackers === 0 && fillers === 0 && !c.members.some(isInfantry)) c.army.label = 'Needs infantry to capture';
  else if (siege === 0 && hackers === 0) c.army.label = fillers > 0 ? 'Filling the ditch' : engined ? 'Positioning artillery' : 'Needs siege engines';
  else if (siege === 0) c.army.label = making ? 'Making ladders' : laddersUp(c) ? 'Ladders up' : gap !== null ? towersLabel() : 'Sapping the wall';
  else if (volley) c.army.label = 'Suppressing the towers';
  else if (shooting > 0) c.army.label = bombTower !== null ? (bombTower.type === 'tower' ? towersLabel() : 'Clearing the walls') : piece !== null && piece.type === 'gate' ? 'Breaking gate' : 'Breaking wall';
  // Review (siege2): guns walking round the ring to their next stand break towers, they raise no ladder.
  else c.army.label = rams > 0 ? 'Breaking gate' : bombTower !== null ? (bombTower.type === 'tower' ? towersLabel() : 'Clearing the walls') : laddersUp(c) ? 'Ladders up' : 'Raising ladders';
  writeLine(c.army, b, c.cx, c.cz, piece?.x ?? o.cx, piece?.z ?? o.cz);
}

/** Round 16b (siege3): the riders of the rear watch this think (rearWatch). */
const watchList: Squad[] = [];

/**
 * Round 16b (siege3, "a guard on its engines and its rear"): while the engines work the riders stand REAR_WATCH
 * behind the guard point (the engines), facing away from the city: they see a relief force come up behind the
 * army (a rider sees 55 m) and are the first to meet it (fieldThreat). Not `skip` (the squad that looks for
 * the walls). Returns them.
 */
function rearWatch(c: Ctx, o: CityInfo, skip: Squad | null): Squad[] {
  watchList.length = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (sq !== skip && roleOf(sq) === 'cavalry' && !wasTold(sq)) watchList.push(sq);
  }
  if (watchList.length === 0) return watchList;
  guardPoint(c, o, gp);
  const d = Math.max(1e-6, dist(gp.x, gp.z, o.cx, o.cz));
  const ux = (gp.x - o.cx) / d;
  const uz = (gp.z - o.cz) / d;
  const f = Math.atan2(ux, uz);
  lineSlots(watchList, gp.x + ux * REAR_WATCH, gp.z + uz * REAR_WATCH, f);
  for (let i = 0; i < watchList.length; i++) {
    const sq = watchList[i]!;
    stanceFor(sq, 'hold');
    moveTo(c.world, c.st, sq, slotX[i]!, slotZ[i]!, f);
  }
  return watchList;
}

/** Round 16 (siege): "Breaking towers (3 left)": the seen towers over the way in (towerList, stormTowers first), so the wait reads as progress. */
const towersLabel = (): string => (towerList.length > 0 ? `Breaking towers (${towerList.length} left)` : 'Breaking towers');

/** Round 16b (siege3): true when a ladder crew of the army is at a wall (on its way, raising, or up). */
function ladderGoing(c: Ctx): boolean {
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (siegeRole(sq) === 'ladder' && (siegeOf(sq).ladder !== null || sq.order.kind === 'attackBuilding')) return true;
  }
  return false;
}

/** Round 16 (siege): true when a ladder of the army stands against the walls. */
function laddersUp(c: Ctx): boolean {
  for (let i = 0; i < c.members.length; i++) if (siegeOf(c.members[i]!).ladder !== null) return true;
  return false;
}

/** Round 16 (siege pass 2): true when the army has any siege engine, ram, ladder or gun. */
function anyEngine(c: Ctx): boolean {
  for (let i = 0; i < c.squads.length; i++) if (isEngine(c.squads[i]!)) return true;
  return false;
}

/**
 * Round 16 (siege pass 2): mantlets (combat/siegeCover.ts) for the army's foot, archers and ladder crews outside
 * the ring, facing the city; taken away inside it. Riders, the general and the other engines go without.
 */
function mantlets(c: Ctx, o: CityInfo): void {
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    if (role === 'cavalry' || role === 'general' || (isEngine(sq) && siegeRole(sq) !== 'ladder')) continue;
    if (outsideRing(o, sq.anchor.x, sq.anchor.z)) setMantlets(c.world, sq, o.cx, o.cz);
    else dropMantlets(c.world, sq);
  }
}

/**
 * Round 16 (siege pass 2): true when (x, z) lies outside the city's ring: farther from the centre than the
 * centre of the seen standing piece nearest it (o.wallR runs out to the corner towers, so it will not do).
 */
function outsideRing(o: CityInfo, x: number, z: number): boolean {
  let best: Building | null = null;
  let bestD = Infinity;
  for (let i = 0; i < o.pieces.length; i++) {
    const p = o.pieces[i]!;
    const d = footprintDistance(p, x, z);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best !== null && dist(x, z, o.cx, o.cz) > dist(best.x, best.z, o.cx, o.cz);
}

/** Round 16 (siege pass 2): share of the army's men lost since the order (Army.strength0). */
function armyLoss(c: Ctx): number {
  const s0 = c.army.strength0;
  if (!(s0 > 0)) return 0;
  let alive = 0;
  for (let i = 0; i < c.members.length; i++) alive += aliveMen(c.members[i]!);
  return Math.max(0, 1 - alive / s0);
}

/** Round 16 (siege pass 2): the foot may work at the walls: less than WORK_LOSS of the men lost (HOLD_LOSS with no engine to break towers). */
const canWork = (c: Ctx): boolean => committed(c) || armyLoss(c) < (hasWallShooters(c) ? WORK_LOSS : HOLD_LOSS);

/** Round 16 (siege pass 2): no engine to break towers and HOLD_LOSS of the men lost: the storm is hopeless ("Too weak to storm"). */
const hopeless = (c: Ctx): boolean => !hasWallShooters(c) && armyLoss(c) >= HOLD_LOSS;

/**
 * Round 16 (siege pass 2, "never storm into certain death"): a hopeless army (hopeless) stops its work at the
 * walls and holds out of reach at the stage: "Too weak to storm: needs siege engines". True when it holds.
 */
function holdOff(c: Ctx, o: CityInfo): boolean {
  if (committed(c) || !hopeless(c)) return false;
  waitPoint(c, o, wait);
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    stopVolley(c.world, sq);
    if (sq.order.kind !== 'attackBuilding') continue;
    stanceFor(sq, 'hold');
    moveTo(c.world, c.st, sq, wait.x, wait.z, toward(o, wait.x, wait.z));
  }
  waitAtStage(c, o);
  c.army.label = 'Too weak to storm: needs siege engines';
  return true;
}

/** Round 16 (siege pass 2): the pieces the foot work at this think (footWork), in order. */
const workList: Building[] = [];

/**
 * Round 16 (siege pass 2): the towers over the way in (towerList, stormTowers first) on the army's side of the
 * ring (no farther from the stage than the city's centre), or `all` of them, onto `list`: those over the
 * approach first.
 */
function overTowers(c: Ctx, o: CityInfo, list: Building[], all: boolean): void {
  const b = c.b;
  const side = all ? Infinity : dist(o.cx, o.cz, b.stageX, b.stageZ);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < towerList.length; i++) {
      const t = towerList[i]!;
      if (towerOver[i] !== (pass === 0) || list.includes(t) || !(dist(t.x, t.z, b.stageX, b.stageZ) <= side)) continue;
      list.push(t);
    }
  }
}

/**
 * Round 16 (siege pass 2, "no melee squad waits out of reach"): the melee and spear squads go to work at the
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
  // Round 16b (siege3): nor at a piece an enemy squad stands by outside the walls, under their cover (pieceDanger).
  // Nor, with engines to do the job, where the walls' fire would cost too much behind mantlets (workSafe). One
  // squad raises the ladder (ladderPiece).
  const engined = hasWallShooters(c);
  for (let k = 0; k < list.length; k++) {
    const p = list[k]!;
    const focus = committed(c) && (p.type === 'wall' || p.type === 'gate');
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
    const keep = k >= 0 && committed(c) && (list[k]!.type === 'wall' || list[k]!.type === 'gate');
    if (k >= 0 && (keep || workCount[k]! < SAPPERS) && attackStructure(c.world, c.st, sq, list[k]!.id)) {
      workCount[k]!++;
      n++;
    } else freeWorkers.push(sq);
  }
  for (let i = 0; i < freeWorkers.length; i++) {
    const sq = freeWorkers[i]!;
    for (let k = 0; k < list.length; k++) {
      if (workCount[k]! >= SAPPERS) continue;
      // Round 16b (siege3): a wall worker stands his ground (on the hold stance the men went in through the gap
      // their own piece left, after the men who fell from the walls with it, and died in the town).
      stanceFor(sq, 'square');
      // With a way in open the squad first walks to the piece's outer side (OUTER_OUT beyond it, away from the
      // city's centre): sent straight at it, it went in through the gap to the tower's inner face and died there.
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
/** Round 16b (siege3): the foot work at pieces from their outer side this think (a way in is open): footWork. */
let workOutside = false;
const OUTER_OUT = 5;
const OUTER_NEAR = 9;
const workCount: number[] = [];
const freeWorkers: Squad[] = [];
/** Round 16b (siege3): the wall piece an army with no engines raises its ladder at this think (breach), or null. */
let ladderPiece: Building | null = null;
/** Round 16b (siege3): an army with no engines raises a ladder first at a wall whose material saps no faster than this (integrity a second per man). */
const LADDER_SAP = 0.1;

/**
 * Round 16b (siege3): the wall piece an army with no engines raises its ladder at, or null: a seen standing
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
    if (p.type !== 'wall' || p.w < GAP_MIN || SAP[torchMaterial(p)] > LADDER_SAP) continue;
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
 * Round 16b (siege3): the foot of an army with engines work at a piece only while the walls' fire at its foot
 * (coverDps), with WORK_LEAK of it coming through the mantlets, takes no more than WORK_BEAR of the HP of the
 * army's foot in a minute. Under more they left a third of their men at the wall in a minute, for a tower the
 * engines broke anyway.
 */
const WORK_BEAR = 0.1;
const WORK_LEAK = 1 - MANTLET_COVER.bullet;

/** Round 16b (siege3): true when the foot may work at piece `p` (WORK_BEAR). */
function workSafe(c: Ctx, o: CityInfo, p: Building): boolean {
  nearestOnFootprint(p, c.b.stageX, c.b.stageZ, face);
  return coverDps(c, o, face.x + face.nx * 2, face.z + face.nz * 2) * WORK_LEAK * 60 <= WORK_BEAR * stormHp(c);
}

/** Round 16b (siege3): at most this many foot squads serve one engine, standing HELP_BACK behind it and HELP_SIDE to its sides (m). */
const HELP_SQUADS = 4;
const HELP_BACK = 7;
const HELP_SIDE = 9;
/** Round 16b (siege3): somebody works at the walls this think (foot at a piece, a ram at the gate, a ladder): the archers' line covers them (lineSpots). */
let coverNeed = false;
/** Round 16b (siege3): the squads on battery work this think (battery), the engines they serve and how many serve each. */
const helpList: Squad[] = [];
const engList: Squad[] = [];
const helpCount: number[] = [];

/**
 * Round 16b (siege3, "no foot squad stands idle while the engines break the towers"): battery work. The melee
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
    const g = e.gun;
    const gx = g !== null ? g.pos.x : e.anchor.x;
    const gz = g !== null ? g.pos.z : e.anchor.z;
    const t = c.world.getBuilding(e.targetBuilding);
    let ux = (t !== undefined ? t.x : o.cx) - gx;
    let uz = (t !== undefined ? t.z : o.cz) - gz;
    const l = Math.max(1e-6, Math.hypot(ux, uz));
    ux /= l;
    uz /= l;
    const back = n >= 2 ? HELP_BACK * 2.2 : HELP_BACK;
    const side = (n % 2 === 0 ? 1 : -1) * (n >= 2 ? HELP_SIDE * 0.6 : HELP_SIDE);
    if (role === 'ranged') stopVolley(c.world, sq);
    stanceFor(sq, 'hold');
    moveTo(c.world, c.st, sq, gx - ux * back + uz * side, gz - uz * back - ux * side, Math.atan2(ux, uz));
    if (dist(sq.anchor.x, sq.anchor.z, gx, gz) <= HELP_REACH + 4) helpEngine(c.world, sq, e);
    helpList.push(sq);
  }
  return helpList;
}
/** Round 16 (siege pass 2): the squad kept back from the work this think to brace before the engines (engineGuard), or null. */
let guard: Squad | null = null;

/**
 * Round 16 (siege pass 2): while the foot work at the walls, the first spear squad (else melee squad that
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
 * Round 16 (siege pass 2): an army with no engines makes its own ladders (MAKE_LADDERS, free): then the first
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
/** Where the lines measure from (round 13, lineFrom): a point and the unit vector out from it toward the stage. */
const from = { x: 0, z: 0, ux: 0, uz: 1 };
/** The support line's mean distance out from `from` this think (m), 0 when cover sent nobody. */
let supportOut = 0;
/** Round 13b: how far out from `from` the lines stand out of reach this think (standOff), NaN before it is measured. */
let standOut = Number.NaN;
const face: RectPoint = { x: 0, z: 0, nx: 0, nz: 0 };

/**
 * Round 13: where the lines at piece `p` measure from: the seen men on the walls within WALL_MEN_NEAR of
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
    // Round 13b: men on the walls seen lately count too (they stay at their posts).
    if (!onWall(e.sq) || footprintDistance(p, e.x, e.z) > WALL_MEN_NEAR) continue;
    sx += e.x;
    sz += e.z;
    n++;
  }
  nearestOnFootprint(p, b.stageX, b.stageZ, face);
  // Round 16b (siege3): never from behind the piece's face (men on the next wall of a tight ring stand inside
  // of it: the archers' line stood 10 m from the wall and lost 20 of 24).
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
 * The archers' support line (play-test round 8): foot archers, crossbows and gunners stand in a line
 * SUPPORT_SHARE of their range out from the men on the walls by piece `p` (round 13, lineFrom; its
 * face when none are seen), on the army's side, facing it; once there they set up free pavises in
 * front (fieldworks layGuardWorks with SIEGE_PAVISES, once per spot) and shoot back at the defenders in
 * range, those on the walls first. Returns the squads sent (null when none, or no piece). Round 13b
 * (siegetune): the line walks up to its spots only when the way in is `open` (the storm), when the army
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
    // Round 16 (siege pass 2): every other squad (all with no man on the walls in range) volleys at a tower over
    // the way in, to suppress it (siegeCover.ts); the others shoot the men on the walls.
    const tower = up ? volleyPick(c, sq, k) : null;
    if (tower === null) stopVolley(c.world, sq);
    // Keep a shot on the wall even under a tower. Never chase a defender out of range.
    if (up && !tower && rec.kind === 'attack' && shootWall(c, o, sq)) continue;
    // Shooting a defender in range: keep at it (round 13b: on the line up only).
    if (tower === null && up && rec.kind === 'attack' && sq.order.kind === 'attack' && inRange(c, sq, rec.target) && towersReaching(o, spotX[k]!, spotZ[k]!, TOWER_PAD) === 0) continue;
    stanceFor(sq, 'square');
    moveTo(c.world, c.st, sq, spotX[k]!, spotZ[k]!, f);
    if (sq.order.kind !== 'hold' || sq.path.length > 0 || dist(sq.anchor.x, sq.anchor.z, rec.ex, rec.ez) > AT_SPOT) continue;
    // At the spot: pavises in front (once per spot), then shoot back.
    if (rec.pavise !== key) {
      rec.pavise = key;
      if (!ownWorksNear(c.world, sq.owner, sq.anchor.x + Math.sin(f) * 2, sq.anchor.z + Math.cos(f) * 2, 3)) layGuardWorks(c.world, sq, f, SIEGE_PAVISES);
    }
    // Round 16 (siege pass 2): in a tower's reach the squad holds its spot and shoots what its stand ground
    // stance picks (an attack order walked it on to the foot of the wall, into every tower's fire).
    if (tower !== null) volleyAt(c.world, sq, tower);
    else if (up && !shootWall(c, o, sq) && towersReaching(o, spotX[k]!, spotZ[k]!, TOWER_PAD) === 0) shootBack(c, sq);
  }
  return shooterList;
}

/**
 * Round 16 (siege pass 2): the tower of towerList support squad `sq` (the k-th) volleys at, or null: the nearest
 * within SHOOT_SHARE of its range; none for every even squad while a man on the walls is in range (they shoot
 * the men), nor for volley weapons (guns fire by rank at squads).
 */
function volleyPick(c: Ctx, sq: Squad, k: number): Building | null {
  // Round 16b: gun squads volley at a tower too (guns: ranged.ts structureVolley), and in the storm volley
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

/** Round 13b: the support line's spots this think (lineSpots), by shooterList index, and whether it stands up at its range. */
const spotX: number[] = [];
const spotZ: number[] = [];
let lineUp = false;

/**
 * Round 13b (siegetune): the support line at piece `p` (cover): its squads into shooterList, their spots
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
    // Round 16b (siege3): not the archers on battery work this think (battery).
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
  // Round 16b (siege3): and only while somebody works at the walls (coverNeed): with nobody there to cover, the
  // line stood in the longbows' reach with no target in its own, and one squad lost 11 of 12.
  for (let k = 0; k < shooterList.length && !up && coverNeed; k++) {
    const sq = shooterList[k]!;
    const w = lineWidth(sq);
    const out = (sq.type.ranged !== null ? RANGED[sq.type.ranged].range : 40) * SUPPORT_SHARE;
    const sx = from.x + ux * out + rx * (lat + w / 2);
    const sz = from.z + uz * out + rz * (lat + w / 2);
    // Round 16 (siege pass 2): behind mantlets and pavises the line walks up into the reach of the men on the
    // walls and of one tower, which it suppresses (volleyPick); was out of every reach while a tower covered a
    // spot or a longbow outranged it. Round shot (no mantlet stops it) keeps it back.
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
  // Round 13c (siege2): out of the guns' lines of fire (laneShift).
  const s = laneShift(c, o, shooterList, spotX, spotZ, rx, rz);
  for (let k = 0; k < shooterList.length; k++) {
    spotX[k] = spotX[k]! + rx * s;
    spotZ[k] = spotZ[k]! + rz * s;
  }
  return true;
}

/** Round 13c (siege2): the fire lanes of the army's flat-shooting engines this think (gun to the structure it batters), as segments. */
const laneAx: number[] = [];
const laneAz: number[] = [];
const laneBx: number[] = [];
const laneBz: number[] = [];
const lanePt: RectPoint = { x: 0, z: 0, nx: 0, nz: 0 };

/**
 * Round 13c (siege2, from the 13b review's trial): how far along the line (rx, rz) squads `list` at (xs, zs)
 * shift so that none stands within half its frontage plus LANE_CLEAR of a fire lane of the army's
 * flat-shooting engines (a gun holds its shot while friends stand in its line, ranged.ts lineClear: the
 * brace line in front of the guns held them up to 50 s a shot), and no shifted spot is in reach
 * (reached). Steps STANDOFF_STEP each way, nearer first, up to LANE_SHIFT_MAX; 0 when none is needed or
 * none is found.
 */
function laneShift(c: Ctx, o: CityInfo, list: readonly Squad[], xs: readonly number[], zs: readonly number[], rx: number, rz: number): number {
  laneAx.length = 0;
  laneAz.length = 0;
  laneBx.length = 0;
  laneBz.length = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (!shootsWalls(sq) || !shootsFlat(sq)) continue;
    const t = c.world.getBuilding(sq.targetBuilding);
    if (t === undefined || t.state === 'razed') continue;
    const g = sq.gun;
    const gx = g !== null ? g.pos.x : sq.anchor.x;
    const gz = g !== null ? g.pos.z : sq.anchor.z;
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
        // Never from out of reach into it; a line already up (in the wall men's reach) never under a tower.
        if (ok && k > 0 && !committed(c) && (reached(c, o, xs[j]!, zs[j]!) ? towersReaching(o, x, z, TOWER_PAD) > 0 : reached(c, o, x, z))) ok = false;
      }
      if (ok) return s;
      if (k === 0) break;
    }
  }
  return 0;
}

/**
 * Round 13b (siegetune): a man on the walls (seen or lately seen) out-ranges shooter `sq` and reaches
 * (x, z): the duel is lost (longbows on a wall shoot about 48 m behind cover, a yumi 40 m), so the
 * shooter stays back with the spears until the engines bring his piece down or the storm opens. Round
 * 13c (siege2): a shooter on the ground inside the ring counts too (shotReach).
 */
function outranged(c: Ctx, o: CityInfo, sq: Squad, x: number, z: number): boolean {
  const mine = sq.type.ranged !== null ? RANGED[sq.type.ranged].range : 0;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    const r = shotReach(o, e);
    if (r > mine && dist(e.x, e.z, x, z) <= r + REACH_PAD) return true;
  }
  return false;
}

/**
 * Round 13c (siege2): how far enemy `e` shoots at the army outside the walls (m): a man on the walls his
 * weapon's range times wallRangeMult; a shooter on the ground inside the ring (the men of a razed wall
 * piece shoot on from there: all 24 archers died walking into their reach) his range; -1 for anyone else.
 */
function shotReach(o: CityInfo, e: Contact): number {
  const w = e.sq.type.ranged;
  if (w === null) return -1;
  if (onWall(e.sq)) return RANGED[w].range * wallRangeMult(e.sq);
  if (!e.military || e.siege || o.wallR <= 0 || dist(e.x, e.z, o.cx, o.cz) > o.wallR) return -1;
  return RANGED[w].range;
}

/**
 * Round 13b (siegetune): true while the support line at piece `p` may stand up (lineSpots) and a squad of
 * it is still on its way there: the storm waits for its cover, and the archers on their spots see the
 * men on the walls and the towers behind for the engines.
 */
function coverWalking(c: Ctx, o: CityInfo, p: Building | null): boolean {
  if (p === null || !lineSpots(c, o, p, false) || !lineUp) return false;
  for (let k = 0; k < shooterList.length; k++) {
    const sq = shooterList[k]!;
    // Round 16 (siege pass 2): only while it walks (one that stopped beside a blocked spot held the storm for good).
    if (dist(sq.anchor.x, sq.anchor.z, spotX[k]!, spotZ[k]!) > 2 * AT_SPOT && (sq.order.kind === 'move' || sq.path.length > 0)) return true;
  }
  return false;
}

/**
 * Round 13b (siegetune): true when (x, z) lies within REACH_PAD of the reach of a seen tower of the city
 * (towersReaching) or of a seen enemy man on a wall (his weapon's range times wallRangeMult). Round 13c
 * (siege2): or of an enemy shooter on the ground inside the ring (shotReach).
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
 * Round 13b (siegetune): how far out from `from` (lineFrom, along its way out) a line STANDOFF_HALF to each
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
 * Round 13 (conquer): the brace line. Spears, pikes and other bracing foot (combat/gear canBrace) stand
 * in a line BRACE_AHEAD in front of the archers' support line at piece `p` (cover ran this think and
 * sent `shooters`), or BRACE_ENGINES in front of the engines without archers, facing the walls (a
 * standing spear squad braces against a charge by itself, combat/charge.ts): a sally meets the spears
 * first. Squads at a structure (torches, a ditch) are left to it. Returns the squads sent (null when
 * none, or nowhere to stand: no archers and no engines). Round 13b (siegetune): never inside the reach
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
  // Round 13b: out of reach of the towers and the wall men while the engines work (the storm column goes in).
  if (standOut !== standOut) standOut = standOff(c, o);
  out = Math.max(out, standOut);
  const x = from.x + from.ux * out;
  const z = from.z + from.uz * out;
  const f = Math.atan2(-from.ux, -from.uz);
  lineSlots(braceList, x, z, f);
  // Round 13c (siege2): out of the guns' lines of fire (laneShift).
  const lx = Math.cos(f);
  const lz = -Math.sin(f);
  const s = laneShift(c, o, braceList, slotX, slotZ, lx, lz);
  for (let i = 0; i < braceList.length; i++) {
    slotX[i] = slotX[i]! + lx * s;
    slotZ[i] = slotZ[i]! + lz * s;
  }
  const key = c.b.serial * 1e6 + p.id;
  for (let i = 0; i < braceList.length; i++) {
    const sq = braceList[i]!;
    stanceFor(sq, 'hold');
    moveTo(c.world, c.st, sq, slotX[i]!, slotZ[i]!, f);
    // At the spot: free pavises in front as the archers have (once per spot), against the arrows from the walls.
    const rec = recOf(c.st, sq);
    if (sq.order.kind !== 'hold' || sq.path.length > 0 || dist(sq.anchor.x, sq.anchor.z, rec.ex, rec.ez) > AT_SPOT || rec.pavise === key) continue;
    rec.pavise = key;
    if (!ownWorksNear(c.world, sq.owner, sq.anchor.x + Math.sin(f) * 2, sq.anchor.z + Math.cos(f) * 2, 3)) layGuardWorks(c.world, sq, f, SIEGE_PAVISES);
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
    // Not a general his guard screens (round 10b, combat/screen.ts).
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
  engines(c, o, -1);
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
  if (!committed(c)) return false;
  // The ground fight excludes wall posts. Keep up to half the archers covering the
  // entry so the column and the capture orders don't pull every shooter off the wall.
  if (o.pieces.length > 0 && c.contacts.some(e => e.visible && onWall(e.sq) && wallCity(e.sq) === o.city.id)) {
    const archers = c.squads.filter(sq => sq.type.ranged !== null && (roleOf(sq) === 'ranged' || roleOf(sq) === 'cavalry'));
    let slots = Math.ceil(archers.length / 2);
    for (const sq of archers) {
      if (!shootWall(c, o, sq)) continue;
      c.squads.splice(c.squads.indexOf(sq), 1);
      detached.push(sq);
      if (--slots === 0) break;
    }
    contested = true;
  }
  if (contested && torchHall(c, o, detached)) return true;
  if (c.army.order.kind === 'siege' && (!o.city.capital || hallBreached(c.world, o.city)) && gapOf(c, o)?.state === 'razed') {
    razeAfterEntry(c, o.city, detached);
  }
  return false;
}

/**
 * The storm: the melee and spears (and the engines on the towers) go at the defenders within `reach`;
 * the archers shoot over them from the support line and follow once the foot are inside (or after
 * ARCHER_FOLLOW); the riders guard the flanks of the breach and run down what comes out there.
 * Play-test round 13 (conquer): through a breach the melee and spears go in as a column, spears in
 * front (column), and the ladders stay up.
 */
function storm(c: Ctx, o: CityInfo, reach: number): void {
  const b = c.b;
  // Round 16 (siege pass 2): mantlets until inside the ring.
  mantlets(c, o);
  assaultParty(c, o, true);
  const p = coverPoint(c, o);
  const hostileWall = c.contacts.some((e) => e.visible && e.ranged && onWall(e.sq) && dist(e.x, e.z, o.cx, o.cz) < reach);
  const follow = (!hostileWall && footInside(c, o)) || c.time - b.stormAt >= ARCHER_FOLLOW;
  const shooters = follow ? null : cover(c, o, p, true);
  if (follow) for (let i = 0; i < c.squads.length; i++) stopVolley(c.world, c.squads[i]!);
  // The riders: flank posts beside the breach (or the line's wings at the stage when no piece is known).
  part.length = 0;
  // Keep the flanks covered while foot are storming the breach. If the foot fall,
  // the riders finish the fight instead of guarding an empty approach forever.
  const flank = !committed(c) || (o.pieces.length > 0 && c.squads.some((sq) => roleOf(sq) === 'melee' || roleOf(sq) === 'spear'));
  if (flank) for (let i = 0; i < c.squads.length; i++) if (roleOf(c.squads[i]!) === 'cavalry') part.push(c.squads[i]!);
  // The storm group: everyone else. Round 16 (siege pass 2): but a foot squad holding an improvised ladder holds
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
    addDefenders(c, o, reach, false);
    engines(c, o, -1);
    if (gap !== null && !column(c, o, gap)) return;
    fight(c, Number.NaN, Number.NaN, Infinity, true);
  });
  if (part.length > 0) withSquads(c, part, () => flanks(c, o, p));
}

/** Melee and spear squads of the storm column, spears first (scratch). */
const columnList: Squad[] = [];

/**
 * Round 13: the storm column at `gap`. The melee and spears (spears first) stand in a column out from
 * the gap toward the stage, COLUMN_OUT then COLUMN_GAP apart, facing it; once any of them stands within
 * COLUMN_GO of the gap (or inside the walls) the column goes in. True when it goes in (or has no foot).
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
  for (let i = 0; i < columnList.length; i++) {
    const sq = columnList[i]!;
    if (footprintDistance(gap, sq.anchor.x, sq.anchor.z) < COLUMN_GO || dist(sq.anchor.x, sq.anchor.z, o.cx, o.cz) < o.wallR - 4) return true;
  }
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
    const out = COLUMN_OUT + i * COLUMN_GAP;
    stanceFor(sq, 'hold');
    moveTo(c.world, c.st, sq, face.x + ux * out, face.z + uz * out, f);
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
    // Round 13: squads filling a ditch keep at it.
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
function waitAtStage(c: Ctx, o: CityInfo, beat = false): void {
  waitPoint(c, o, wait);
  const f = toward(o, wait.x, wait.z);
  lineSlots(c.squads, wait.x, wait.z, f);
  // Round 16b (siege3): the picket's beat. While the engines work, the foot and archers left in the waiting line
  // walk a short beat along it (PICKET_BEAT m, to and fro every PICKET_PERIOD s, each squad on its own count),
  // as a city's guards do (Defend City): a camp that keeps watch, not rows of men standing for minutes.
  if (beat && !committed(c)) {
    const rx = Math.cos(f);
    const rz = -Math.sin(f);
    for (let i = 0; i < c.squads.length; i++) {
      const sq = c.squads[i]!;
      const role = roleOf(sq);
      if (role !== 'melee' && role !== 'spear' && role !== 'ranged') continue;
      const side = Math.floor((c.time + sq.id * 7) / PICKET_PERIOD) % 2 === 0 ? 0.5 : -0.5;
      slotX[i] = slotX[i]! + rx * PICKET_BEAT * side;
      slotZ[i] = slotZ[i]! + rz * PICKET_BEAT * side;
    }
  }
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
    if (committed(c) && c.b.wallCommitted) {
      hands.length = 0;
      for (const sq of c.squads) if (!(wasTold(sq) && atStructure(c, sq))) hands.push(sq);
      fighting = withSquads(c, hands, () => fight(c, wait.x, wait.z, 90, true)) > 0;
    } else fighting = fight(c, wait.x, wait.z, 90, true) > 0;
  }
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const rec = recOf(c.st, sq);
    // Round 16b (siege3): at a structure only while it stands (the record outlived the razed piece: the wall
    // workers stood on in the gap, and went in after the men who fell from the walls).
    // Nor one the brain did not send there this think (work called off: losses, an enemy by the piece).
    if (pushingRam(c, sq) || siegeOf(sq).ladder !== null || (wasTold(sq) && atStructure(c, sq)) || (fighting && rec.kind === 'attack') || busy.includes(sq)) continue;
    stanceFor(sq, 'hold');
    // The archer setup line is farther back than the march. Hold advanced infantry in place
    // during that brief wait instead of recalling them to camp.
    if (committed(c) && c.b.phase === 'breach' && (roleOf(sq) === 'spear' || roleOf(sq) === 'melee') &&
        dist(sq.anchor.x, sq.anchor.z, o.cx, o.cz) + COLUMN_GAP < dist(slotX[i]!, slotZ[i]!, o.cx, o.cz)) {
      halt(c.world, c.st, sq);
      continue;
    }
    moveTo(c.world, c.st, sq, slotX[i]!, slotZ[i]!, f);
  }
}

/** Round 16b (siege3): the picket's beat: its length (m) and the time for one leg and the pause after it (s). */
const PICKET_BEAT = 14;
const PICKET_PERIOD = 30;

/** Round 16b (siege3): true while squad `sq` is on the brain's order at a structure that still stands (or a ditch it fills). */
function atStructure(c: Ctx, sq: Squad): boolean {
  if (recOf(c.st, sq).kind !== 'building' || sq.order.kind !== 'attackBuilding') return false;
  const t = c.world.getBuilding(sq.targetBuilding);
  return t !== undefined && t.state !== 'razed';
}

/**
 * Visible enemies within `r` of any commandable squad into the fight (addClose), but not those inside
 * the city's walls (or within `wallOut` beyond them): behind a shut ring they cannot be reached, and
 * going for them means standing at the walls under the towers. Returns their military strength.
 */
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
 * While the army fights on the way (play-test round 10) the engines walk on: the nearest foot squad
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

function addCloseOutside(c: Ctx, o: CityInfo, r: number, wallOut: number, cover = 0): number {
  const inside = o.wallR > 0 ? o.wallR + wallOut : 0;
  let s = 0;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (!e.visible || dist(e.x, e.z, o.cx, o.cz) <= inside) continue;
    // Round 16b (siege3): one under the cover of the walls only when he is on top of a squad (FIELD_ON).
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
  busy.length = 0;
  reserveBattery(c);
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
  busy.length = 0;
  reserveBattery(c);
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
  if (k === 'siege' && b.city === -1) return b.phase === 'ring' ? 'Plan: ring the city, hold its water and roads' : b.phase === 'approach' ? 'Plan: march to the city, then ring it' : '';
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
  busy.length = 0;
  reserveBattery(c);
  const b = c.b;
  const world = c.world;
  const city = world.getCity(o.city);
  if (city !== undefined && committed(c)) {
    // A player's siege keeps going after the last engine falls. The same breach
    // plan as Conquer City handles sapping, ladders, the assault and the garrison.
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
    return;
  }
  if (city === undefined || city.ruined || allied(world, c.owner, city.owner)) {
    c.army.label = 'Siege over';
    c.army.path.length = 0;
    return;
  }
  // Play-test round 13 (conquer): an AI siege with engines that break walls (or rams and ladders)
  // bombards and storms as Conquer City does, a capital too (GDD 13.1: engines open it); without them
  // (or once they are lost) it rings the city.
  if (breaches(c)) {
    if (conquerCity(c, city, '')) holdTaken(c, city);
    return;
  }
  if (b.city !== -1) {
    b.city = -1;
    setPhase(b, b.stageX === b.stageX ? 'ring' : '', c.time);
  }
  const info = cityInfo(world, c.owner, city);
  if (b.phase === '') {
    stagePoint(world, c.owner, info, c.cx, c.cz, stage);
    b.stageX = stage.x;
    b.stageZ = stage.z;
    setPhase(b, 'approach', c.time);
  }
  if (b.phase === 'approach') {
    // Play-test round 10: squads that are hit on the way fight back on a short leash, the rest wait
    // (fightBack); with nothing they can answer the march goes on.
    beginFight();
    // Round 16b (armybrain, field.ts meetThreat): a force near the column is fought by the whole army.
    if (meetThreat(c, (e) => byWalls(info, e, 4), `Fighting near ${city.name}`)) return;
    const s = addClose(c) + addThreats(c, (e) => byWalls(info, e, 4));
    if (s > 0 && fightBack(c) > 0) {
      escortEngines(c);
      c.army.label = `Fighting near ${city.name}`;
      return;
    }
    // A brisk march: the engines and carts walk on to the camp at the stage at their own pace.
    stances(c, 'march');
    const ms = marchTo(c, b.stageX, b.stageZ, marchOpts(c, b.stageX, b.stageZ, false, toward(info, b.stageX, b.stageZ), true));
    if (ms !== 'arrived') {
      c.army.label = ms === 'wait' ? 'Planning route' : `Marching to ${city.name}`;
      return;
    }
    setPhase(b, 'ring', c.time);
  }
  // Towers seen only on the way can reach the camp: pitch it again farther out on the same side.
  if (dist(b.stageX, b.stageZ, info.cx, info.cz) < safeRadius(info) - STAGE_OUT + 2) {
    stagePoint(world, c.owner, info, b.stageX, b.stageZ, stage);
    b.stageX = stage.x;
    b.stageZ = stage.z;
  }
  // The general's rally before the ring closes (rally.ts).
  if (rallyBefore(c, info.cx, info.cz)) return;
  ring(c, info);
  c.army.label = city.waterCut ? `Besieging ${city.name}, water cut` : `Besieging ${city.name}`;
  c.army.path.length = 0;
}

/** Round 13: an engine breaks walls with at least this much structure damage a shot (the AI's own bar, ai/military BREACH_STRUCTURE). */
const BREACH_MIN = 50;

/** Round 13: true when the army has an engine that breaks walls (BREACH_MIN), or a ram or ladder. */
function breaches(c: Ctx): boolean {
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    if (!isEngine(sq)) continue;
    if (siegeRole(sq) !== 'engine') return true;
    if (shootsWalls(sq) && sq.type.ranged !== null && RANGED[sq.type.ranged].structure >= BREACH_MIN) return true;
  }
  return false;
}

const angles: number[] = [];
const taken: boolean[] = [];

/** Ring the city: a squad on the water point, one facing each gate, the rest spread around; engines at the camp. */
function ring(c: Ctx, o: CityInfo): void {
  const b = c.b;
  const city = o.city;
  const range = Math.max(o.towerRange, o.hallRange);
  const R = Math.max(1.5 * range, o.wallR + range + 10, safeRadius(o) - 5);
  const n = c.squads.length;
  slotX.length = n;
  slotZ.length = n;
  taken.length = n;
  let fighters = 0;
  for (let i = 0; i < n; i++) {
    taken[i] = false;
    slotX[i] = Number.NaN;
    slotZ[i] = Number.NaN;
    const role = roleOf(c.squads[i]!);
    if (role === 'siege' || role === 'gun' || role === 'general' || role === 'support') {
      // The camp: engines, guns, carts and the general wait at the staging point.
      taken[i] = true;
      slotX[i] = b.stageX;
      slotZ[i] = b.stageZ;
    } else fighters++;
  }
  // The water point (outside the walls), held by a melee squad (the nearest one).
  const w = city.water;
  if (w !== null && fighters > 1 && dist(w.x, w.z, o.cx, o.cz) > o.wallR + 2) {
    const i = nearestFree(c, w.x, w.z, true);
    if (i >= 0) {
      taken[i] = true;
      slotX[i] = w.x;
      slotZ[i] = w.z;
      fighters--;
    }
  }
  // The roads out: one squad facing each gate, then the rest evenly around.
  angles.length = 0;
  for (let g = 0; g < o.gates.length && angles.length < fighters; g++) angles.push(Math.atan2(o.gates[g]!.x - o.cx, o.gates[g]!.z - o.cz));
  const fixed = angles.length;
  const base = Math.atan2(b.stageX - o.cx, b.stageZ - o.cz);
  for (let k = fixed; k < fighters; k++) angles.push(base + ((k - fixed) / Math.max(1, fighters - fixed)) * Math.PI * 2);
  for (let k = 0; k < angles.length; k++) {
    const x = o.cx + Math.sin(angles[k]!) * R;
    const z = o.cz + Math.cos(angles[k]!) * R;
    const i = nearestFree(c, x, z, false);
    if (i < 0) break;
    taken[i] = true;
    slotX[i] = x;
    slotZ[i] = z;
  }
  // Kill what comes out of the walls; never chase back inside.
  beginFight();
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    const d = dist(e.x, e.z, o.cx, o.cz);
    if (e.visible && d < R + 30 && d > o.wallR + 4) addTarget(e);
  }
  if (targetCount() > 0) keepTargets(c, o.cx, o.cz, R + 40);
  setHomes(slotX, slotZ, SALLY_REACH);
  const sent = targetCount() > 0 ? fight(c, o.cx, o.cz, R + 40, true) : 0;
  // Play-test round 10: squads still walking to their stations (too far from them for the fight
  // above) fight back when they are hit or have an enemy at their side, on a short leash.
  const defending = walkersFightBack(c, o);
  for (let i = 0; i < n; i++) {
    const sq = c.squads[i]!;
    const rec = recOf(c.st, sq);
    if (defending.includes(sq)) continue;
    const out = dist(sq.anchor.x, sq.anchor.z, o.cx, o.cz) > R + 40 || dist(sq.anchor.x, sq.anchor.z, o.cx, o.cz) < o.wallR + 4;
    if (!out && sent > 0 && rec.kind === 'attack') continue;
    if (slotX[i] !== slotX[i]) continue;
    stanceFor(sq, 'hold');
    const atWater = w !== null && slotX[i] === w.x && slotZ[i] === w.z;
    let x = slotX[i]!;
    let z = slotZ[i]!;
    // Walk around the ring, never through the city: step toward the station in 30 degree arcs.
    const a0 = Math.atan2(sq.anchor.x - o.cx, sq.anchor.z - o.cz);
    const a1 = Math.atan2(x - o.cx, z - o.cz);
    const diff = wrapAngle(a1 - a0);
    if (Math.abs(diff) > ARC_STEP * 1.3) {
      const k = Math.floor((Math.abs(diff) - 1e-6) / ARC_STEP);
      const a = a1 - Math.sign(diff) * k * ARC_STEP;
      x = o.cx + Math.sin(a) * R;
      z = o.cz + Math.cos(a) * R;
    }
    moveTo(c.world, c.st, sq, x, z, atWater ? toward(o, w.x, w.z) : toward(o, x, z), out);
  }
}

const walkers: Squad[] = [];
const NO_ROUTE: readonly Vec2[] = [];
const defenders: Squad[] = [];

/**
 * Siege ring (play-test round 10): the fighters farther than SALLY_REACH from their stations (on
 * their way there) answer the enemies that hit them or stand at their side, outside the walls, within
 * SELF_LEASH (a shooter: within its range). Returns the squads sent (valid until the next call).
 */
function walkersFightBack(c: Ctx, o: CityInfo): readonly Squad[] {
  walkers.length = 0;
  defenders.length = 0;
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    const role = roleOf(sq);
    if (role === 'siege' || role === 'gun' || role === 'general' || role === 'support') continue;
    if (slotX[i] !== slotX[i] || dist(sq.anchor.x, sq.anchor.z, slotX[i]!, slotZ[i]!) <= SALLY_REACH) continue;
    walkers.push(sq);
  }
  if (walkers.length === 0) return defenders;
  withSquads(c, walkers, () => {
    beginFight();
    if (addThreats(c, (e) => byWalls(o, e, 4), NO_ROUTE) <= 0) return;
    setReach(SELF_LEASH);
    placesSupport();
    if (fight(c, Number.NaN, Number.NaN, Infinity, true) === 0) return;
    for (let i = 0; i < walkers.length; i++) if (wasSent(walkers[i]!)) defenders.push(walkers[i]!);
  });
  return defenders;
}

/**
 * The free fighter for a station at (x, z): the one already sent there keeps it; else the nearest
 * (the nearest melee squad first when `strong`). -1 when none is free.
 */
function nearestFree(c: Ctx, x: number, z: number, strong: boolean): number {
  let best = -1;
  let bestS = Infinity;
  for (let i = 0; i < c.squads.length; i++) {
    if (taken[i]) continue;
    const sq = c.squads[i]!;
    const rec = recOf(c.st, sq);
    if (rec.kind === 'move' && dist(rec.gx, rec.gz, x, z) < 3) return i;
    let s = dist(sq.anchor.x, sq.anchor.z, x, z);
    if (strong) {
      const role = roleOf(sq);
      if (role === 'melee' || role === 'spear') s -= 1000;
    }
    if (s < bestS) {
      bestS = s;
      best = i;
    }
  }
  return best;
}
