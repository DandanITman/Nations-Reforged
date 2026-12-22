// Castle upgrades (play-test round 5, data/castle.ts): one built piece or shooting fort at a time,
// bought from its card with the 'upgradePiece' command. The price is paid at once and the upgrade is
// done PIECE_UPGRADES[id].time seconds later (the piece works as before meanwhile; razed, the work is
// lost). A wall becomes a gate in place (same line, style and era; its seal turns into gate cells, shut
// to everyone but the owner) and a gate a wall again. Walls take a ballista, towers and shooting forts
// take either mounted engine (combat/structureFire.ts). Hoardings and iron bands raise integrity, and an
// iron-bound gate burns at half the rate (combat/torches.ts). A razed piece loses all its upgrades.
// Play-test round 10: a Watch Fort takes arrow slits (it shoots arrows) and then fire arrows.
// The state lives in upgradeState.ts. Deterministic: no rng at all.

import { ageDef } from '../../data/ages';
import {
  CORNER_BEND,
  GATE_GAP,
  GATE_MIN_LENGTH,
  HOARD_PER_METER,
  IRON_COST,
  MOUNT_COST,
  MOUNTS,
  PIECE_UPGRADES,
  TO_GATE_SHARE,
  TO_WALL_SHARE,
  UPGRADE_ENEMY_NEAR,
  WATCH_COST,
  type PieceUpgradeId,
} from '../../data/castle';
import { DITCH, FORT_STYLES, GATE_WIDTH, type FortStyle } from '../../data/forts';
import type { Cost } from '../../data/resources';
import { angleDiff } from '../../core/math';
import { pointInRect } from '../cities/geometry';
import { hostile } from '../cities/sides';
import { buildingFire } from '../combat/torches';
import { leaveWall, pieceTaken, wallPhase } from '../combat/wallMen';
import { missing, notEnough, pay, refuse } from '../economy/players';
import type { Building, Command } from '../types';
import type { World } from '../World';
import { addCost, nationOf, roundCost } from './common';
import { retypePiece } from './pieces';
import { GREAT_WALL_STYLE, GREAT_WALL_STRENGTH } from './greatWall';
import { pieceCost, pieceIntegrity, stepMul } from './place';
import { gateHeight } from './ring';
import { dropTraps } from './traps';
import { GATE_DEPTH_MIN, PIECE_METERS } from './tuning';
import { integrityMul, pieceUpgrades, setIronBound, upgradesOf, type PieceUpgrades } from './upgradeState';

/** A button of a piece's card: its price and time, and what blocks it (null when it can be ordered). */
export interface PieceUpgradeOffer {
  id: PieceUpgradeId;
  name: string;
  help: string;
  cost: Cost;
  time: number;
  problem: string | null;
}

/** Ends of a wall closer than this (m) are joined. */
const JOIN = 2;
/** Probes for a way through a new gate: this far out from its faces (m). */
const PROBE_OUT = 2.5;

const shootingFort = (b: Building): boolean => b.type === 'border_fort' || b.type === 'river_fort' || b.type === 'siege_fort';

/** The upgrades a building's card offers, in button order (none for most buildings). */
export function upgradesFor(b: Building): readonly PieceUpgradeId[] {
  if (b.fort !== null && b.type === 'wall') return WALL_UPS;
  if (b.fort !== null && b.type === 'gate') return GATE_UPS;
  if (b.fort !== null && b.type === 'tower') return TOWER_UPS;
  if (shootingFort(b)) return FORT_UPS;
  if (b.type === 'watch_fort') return WATCH_UPS;
  return NONE;
}
const WALL_UPS: readonly PieceUpgradeId[] = ['toGate', 'hoardings', 'ballista'];
const GATE_UPS: readonly PieceUpgradeId[] = ['ironGate', 'hoardings', 'toWall'];
const TOWER_UPS: readonly PieceUpgradeId[] = ['ballista', 'stoneThrower', 'hoardings'];
const FORT_UPS: readonly PieceUpgradeId[] = ['ballista', 'stoneThrower'];
const WATCH_UPS: readonly PieceUpgradeId[] = ['arrowSlits', 'fireArrows'];
const NONE: readonly PieceUpgradeId[] = [];

/** The style a piece was built in (its owner's nation, its own era). */
function styleFor(world: World, b: Building): FortStyle {
  if (b.fort?.greatWall !== undefined) return GREAT_WALL_STYLE;
  const era = Math.max(1, Math.min(4, b.fort?.era ?? b.era));
  return FORT_STYLES[nationOf(world, b.owner)][era - 1]!;
}

/** Button name: a mounted engine by its nation's name. */
export function upgradeName(world: World, b: Building, id: PieceUpgradeId): string {
  if (id === 'ballista' || id === 'stoneThrower') return MOUNTS[id].names[nationOf(world, b.owner)];
  return PIECE_UPGRADES[id].name;
}

/** Price of an upgrade on `b`. */
export function upgradeCost(world: World, b: Building, id: PieceUpgradeId): Cost {
  switch (id) {
    case 'toGate':
      return roundCost(addCost({}, styleFor(world, b).gateCost, TO_GATE_SHARE));
    case 'toWall':
      return roundCost(addCost({}, styleFor(world, b).costPerMeter, b.w * TO_WALL_SHARE));
    case 'ballista':
    case 'stoneThrower':
      return { ...MOUNT_COST[id] };
    case 'hoardings':
      return roundCost(addCost({}, HOARD_PER_METER, b.type === 'wall' ? b.w : PIECE_METERS));
    case 'ironGate':
      return { ...IRON_COST };
    case 'arrowSlits':
    case 'fireArrows':
      return { ...WATCH_COST[id] };
  }
}

/** True when a hostile squad stands within UPGRADE_ENEMY_NEAR of `b`. */
function enemiesNear(world: World, b: Building): boolean {
  const r2 = UPGRADE_ENEMY_NEAR * UPGRADE_ENEMY_NEAR;
  const squads = world.squads;
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    if (sq.destroyed || !hostile(world, sq.owner, b.owner)) continue;
    const dx = sq.anchor.x - b.x;
    const dz = sq.anchor.z - b.z;
    if (dx * dx + dz * dz <= r2) return true;
  }
  return false;
}

/** The two ends of a piece's long axis. */
function endsOf(b: Building): [number, number, number, number] {
  const hw = b.w * 0.5;
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  return [b.x - hw * c, b.z + hw * s, b.x + hw * c, b.z - hw * s];
}

/** Why wall `b` cannot become a gate (the ground, the ring, the ditch, men and enemies), or null. */
function gateProblem(world: World, b: Building): string | null {
  if (b.w < GATE_MIN_LENGTH) return 'Too short for a gate';
  const ring = b.fort!.ring;
  const [ax, az, bx, bz] = endsOf(b);
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const n = list[i]!;
    if (n === b || n.fort === null || n.fort.ring !== ring || n.state === 'razed') continue;
    if (n.type === 'gate') {
      if (Math.hypot(n.x - b.x, n.z - b.z) < GATE_GAP) return 'Too close to another gate';
      continue;
    }
    if (n.type !== 'wall') continue;
    const [cx, cz, dx, dz] = endsOf(n);
    const join = Math.min(Math.hypot(ax - cx, az - cz), Math.hypot(ax - dx, az - dz), Math.hypot(bx - cx, bz - cz), Math.hypot(bx - dx, bz - dz));
    if (join > JOIN) continue;
    const turn = Math.abs(angleDiff(n.rot, b.rot)) % Math.PI;
    if (Math.min(turn, Math.PI - turn) > CORNER_BEND) return 'Too close to a corner';
  }
  // Open ground before both faces, along the opening.
  const nav = world.map.nav;
  const fx = Math.sin(b.rot);
  const fz = Math.cos(b.rot);
  const lx = Math.cos(b.rot);
  const lz = -Math.sin(b.rot);
  const out = b.d * 0.5 + PROBE_OUT;
  for (const side of [-1, 1]) {
    for (const along of [-GATE_WIDTH * 0.25, 0, GATE_WIDTH * 0.25]) {
      const px = b.x + fx * out * side + lx * along;
      const pz = b.z + fz * out * side + lz * along;
      const cx = nav.cellX(px);
      const cz = nav.cellZ(pz);
      if (!nav.inBounds(cx, cz)) return 'No way through here';
      const k = nav.index(cx, cz);
      if (nav.terrainSpeed(k) === 0 || nav.hasObstacle(k)) return 'No way through here';
    }
  }
  // A ditch or moat before the wall has no causeway here.
  const reach = b.d * 0.5 + DITCH.gap + DITCH.width + 1;
  for (let i = 0; i < list.length; i++) {
    const n = list[i]!;
    if (n.type !== 'ditch' || n.state === 'razed') continue;
    if (Math.hypot(n.x - b.x, n.z - b.z) > reach + n.w) continue;
    for (const side of [-1, 1]) {
      for (let t = b.d * 0.5; t <= reach; t += 1) {
        if (pointInRect(b.x + fx * t * side, b.z + fz * t * side, n.x, n.z, n.w * 0.5, n.d * 0.5, n.rot, 0.5)) return 'The ditch is in the way';
      }
    }
  }
  if (pieceTaken(world, b)) return 'Men stand on this wall';
  if (enemiesNear(world, b)) return 'Enemies are near';
  return null;
}

/** Why gate `b` cannot become a wall (the ring's last gate, enemies), or null. */
function wallProblem(world: World, b: Building): string | null {
  const ring = b.fort!.ring;
  let gates = 0;
  for (const n of world.buildings) if (n !== b && n.type === 'gate' && n.fort !== null && n.fort.ring === ring && n.state !== 'razed') gates++;
  if (gates === 0) return 'The ring needs a gate';
  if (enemiesNear(world, b)) return 'Enemies are near';
  return null;
}

/** Why `player` cannot order upgrade `id` on `b` now (short UI text), or null. */
export function upgradeProblem(world: World, player: number, b: Building, id: PieceUpgradeId): string | null {
  if (b.owner !== player) return 'Not yours';
  if (!upgradesFor(b).includes(id)) return 'Not for this piece';
  if (b.state === 'site') return 'Not built yet';
  if (b.state === 'razed') return 'Razed';
  const def = PIECE_UPGRADES[id];
  if (world.player(player).age < def.minAge) return `Needs the ${ageDef(def.minAge).name}`;
  const u = pieceUpgrades(world, b);
  if (u !== undefined && u.job !== null) return 'Busy with an upgrade';
  if (buildingFire(world, b) > 0) return 'Put the fire out first';
  switch (id) {
    case 'ballista':
    case 'stoneThrower':
      if (u?.mount === id) return 'Already mounted';
      break;
    case 'hoardings':
      if (u?.hoardings === true) return 'Already built';
      break;
    case 'ironGate':
      if (u?.iron === true) return 'Already built';
      break;
    case 'arrowSlits':
      if (u?.slits === true) return 'Already built';
      break;
    case 'fireArrows':
      if (u?.fireArrows === true) return 'Already built';
      if (u?.slits !== true) return 'Needs Arrow Slits';
      break;
    case 'toGate': {
      const p = gateProblem(world, b);
      if (p !== null) return p;
      break;
    }
    case 'toWall': {
      const p = wallProblem(world, b);
      if (p !== null) return p;
      break;
    }
  }
  const r = missing(world.player(player), upgradeCost(world, b, id));
  return r === null ? null : notEnough(r);
}

/** Every upgrade button of `b`'s card for `player` (empty for buildings with none). */
export function upgradeOffers(world: World, player: number, b: Building): PieceUpgradeOffer[] {
  return upgradesFor(b).map((id) => ({
    id,
    name: upgradeName(world, b, id),
    help: id === 'toGate' && pieceUpgrades(world, b)?.mount
      ? `${PIECE_UPGRADES[id].help} This removes the mounted engine.`
      : PIECE_UPGRADES[id].help,
    cost: upgradeCost(world, b, id),
    time: PIECE_UPGRADES[id].time,
    problem: upgradeProblem(world, player, b, id),
  }));
}

/** The record of `b`, made when missing. */
function recordOf(world: World, b: Building): PieceUpgrades {
  const st = upgradesOf(world);
  let u = st.byId.get(b.id);
  if (u === undefined || u.b !== b) {
    if (u !== undefined) drop(world, u);
    u = { b, owner: b.owner, mount: null, hoardings: false, iron: false, slits: false, fireArrows: false, job: null, left: 0, total: 0, shotT: 0, scanT: 0, target: -1, misses: 0 };
    st.byId.set(b.id, u);
    st.list.push(u);
  }
  return u;
}

/** Forget a record (the caller or the next step drops it from the list). */
function drop(world: World, u: PieceUpgrades): void {
  const st = upgradesOf(world);
  if (st.byId.get(u.b.id) === u) st.byId.delete(u.b.id);
  setIronBound(u.b, false);
  const i = st.list.indexOf(u);
  if (i >= 0) st.list.splice(i, 1);
}

/** The upgradePiece command: check, pay and start the timer. */
export function upgradePiece(world: World, cmd: Extract<Command, { kind: 'upgradePiece' }>): void {
  const p = cmd.player;
  const b = world.getBuilding(cmd.building);
  if (b === undefined) {
    refuse(world, p, 'It is gone');
    return;
  }
  if (!(cmd.upgrade in PIECE_UPGRADES)) {
    refuse(world, p, 'Unknown upgrade');
    return;
  }
  const problem = upgradeProblem(world, p, b, cmd.upgrade);
  if (problem !== null) {
    refuse(world, p, problem);
    return;
  }
  pay(world.player(p), upgradeCost(world, b, cmd.upgrade));
  const u = recordOf(world, b);
  u.owner = b.owner;
  u.job = cmd.upgrade;
  u.total = PIECE_UPGRADES[cmd.upgrade].time;
  u.left = u.total;
  world.events.push({ kind: 'pieceUpgraded', building: b.id, owner: b.owner, upgrade: cmd.upgrade, done: false }, world.tick);
}

/** Change `b`'s integrity multiplier (hoardings, iron): maximum and current integrity scale with it. */
function rescale(world: World, b: Building, change: () => void): void {
  const before = integrityMul(world, b);
  change();
  const k = integrityMul(world, b) / before;
  b.maxIntegrity = Math.round(b.maxIntegrity * k);
  b.integrity = Math.min(b.maxIntegrity, b.integrity * k);
}

/** Men on wall `b` come down before it becomes a gate. */
function bringDown(world: World, b: Building): void {
  if (!pieceTaken(world, b)) return;
  const squads = world.squads;
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    if (wallPhase(sq) !== null && pieceTaken(world, b) && !pieceTaken(world, b, sq)) leaveWall(world, sq);
  }
}

/** A wall becomes a gate (or a gate a wall) in its own style, keeping its integrity share. */
function convert(world: World, u: PieceUpgrades, to: 'gate' | 'wall'): void {
  const b = u.b;
  const f = b.fort!;
  const style = styleFor(world, b);
  if (to === 'gate') {
    bringDown(world, b);
    u.mount = null;
    u.target = -1;
    u.scanT = u.shotT = 0;
  } else {
    dropTraps(world, b.id);
    u.iron = false;
    setIronBound(b, false);
  }
  const share = b.maxIntegrity > 0 ? b.integrity / b.maxIntegrity : 1;
  retypePiece(world, b, () => {
    b.type = to;
    b.d = to === 'gate' ? Math.max(GATE_DEPTH_MIN, style.wallThickness + 1) : style.wallThickness;
    f.height = to === 'gate' ? gateHeight(style) : style.wallHeight;
    f.weapon = null;
    f.paid = pieceCost(style, to, b.w);
    f.buildTime = style.buildPerMeter * (to === 'wall' ? b.w : PIECE_METERS);
    const city = world.getCity(b.city);
    const step = city !== undefined && city.fortEra === f.era ? city.fortStep : 0;
    const base = f.greatWall === undefined ? stepMul(world, b.owner, f.era, step) : GREAT_WALL_STRENGTH;
    b.maxIntegrity = Math.round(pieceIntegrity(style, to, b.w) * base * integrityMul(world, b));
    b.integrity = share * b.maxIntegrity;
  });
}

/** The running upgrade of `u` is done. */
function finish(world: World, u: PieceUpgrades): void {
  const id = u.job!;
  const b = u.b;
  u.job = null;
  u.left = 0;
  switch (id) {
    case 'ballista':
    case 'stoneThrower':
      u.mount = id;
      u.target = -1;
      u.shotT = 0;
      break;
    case 'hoardings':
      rescale(world, b, () => (u.hoardings = true));
      break;
    case 'ironGate':
      rescale(world, b, () => {
        u.iron = true;
        setIronBound(b, true);
      });
      break;
    case 'arrowSlits':
      u.slits = true;
      u.target = -1;
      u.shotT = 0;
      break;
    case 'fireArrows':
      u.fireArrows = true;
      break;
    case 'toGate':
      convert(world, u, 'gate');
      break;
    case 'toWall':
      convert(world, u, 'wall');
      break;
  }
  world.events.push({ kind: 'pieceUpgraded', building: b.id, owner: b.owner, upgrade: id, done: true }, world.tick);
}

/**
 * One tick of castle upgrades: running ones count down (only while the piece stands finished) and
 * finish; a piece that changed hands drops the one it was building; a razed one loses them all.
 */
export function stepUpgrades(world: World, dt: number): void {
  const st = upgradesOf(world);
  const list = st.list;
  if (list.length === 0) return;
  let n = 0;
  for (let i = 0; i < list.length; i++) {
    const u = list[i]!;
    const b = u.b;
    if (world.getBuilding(b.id) !== b || b.state === 'razed') {
      if (b.state === 'razed') {
        b.maxIntegrity = Math.max(1, Math.round(b.maxIntegrity / integrityMul(world, b)));
        b.integrity = Math.min(b.integrity, b.maxIntegrity);
      }
      if (st.byId.get(b.id) === u) st.byId.delete(b.id);
      setIronBound(b, false);
      continue;
    }
    if (b.owner !== u.owner) {
      u.owner = b.owner;
      u.job = null;
    }
    if (u.job !== null && b.state === 'done') {
      u.left -= dt;
      if (u.left <= 1e-9) finish(world, u);
    }
    if (u.job === null && u.mount === null && !u.hoardings && !u.iron && !u.slits) {
      if (st.byId.get(b.id) === u) st.byId.delete(b.id);
      continue;
    }
    list[n++] = u;
  }
  list.length = n;
}

/** Plain view of `b`'s upgrades for the card: what it has and what is being built. */
export function upgradeView(
  world: World,
  b: Building,
): { mount: string | null; hoardings: boolean; iron: boolean; slits: boolean; fireArrows: boolean; job: PieceUpgradeId | null; jobName: string; left: number; total: number } {
  const u = pieceUpgrades(world, b);
  return {
    mount: u?.mount != null ? upgradeName(world, b, u.mount) : null,
    hoardings: u?.hoardings === true,
    iron: u?.iron === true,
    slits: u?.slits === true,
    fireArrows: u?.fireArrows === true,
    job: u?.job ?? null,
    jobName: u?.job != null ? upgradeName(world, b, u.job) : '',
    left: u?.left ?? 0,
    total: u?.total ?? 0,
  };
}

/** True for buildings whose card can show castle upgrades. */
export const hasUpgrades = (b: Building): boolean => upgradesFor(b).length > 0;
