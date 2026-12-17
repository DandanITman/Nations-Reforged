// China has one continuous Great Wall project per match. Only funded sections occupy land.
// Survey and placement share the same deterministic plan. Replays reconstruct all pending work.
import type { Vec2 } from '../../core/math';
import { FORT_STYLES, MAX_SEGMENT, type FortStyle } from '../../data/forts';
import type { Cost } from '../../data/resources';
import { GREAT_WALL } from '../../data/wonders';
import { blockBatch } from '../cities';
import { reopenSite } from '../economy/ownership';
import { rebuildPrice } from '../capture/rebuild';
import { rectsOverlap } from '../cities/geometry';
import { finishBuilding, siteDamage, siteIntegrity } from '../economy/construction';
import { econOf } from '../economy/state';
import { heightAt } from '../map/heightfield';
import type { Building, Command } from '../types';
import type { World } from '../World';
import { addCost, lacking, nationOf, notEnough, payCost, refuse, roundCost } from './common';
import type { FortPlan, PlannedPiece } from './index';
import { densify, samplePolyline, sealCells, type Span } from './line';
import { gatherObstacles, rectBlocked, type Obstacles } from './obstacles';
import { nextRing, pieceCost, placePiece } from './place';
import type { Draft } from './ring';
import { PIECE_METERS } from './tuning';

const ERA = 2;
export const GREAT_WALL_STRENGTH = 5;
export const GREAT_WALL_STYLE: FortStyle = {
  ...FORT_STYLES.chinese[ERA - 1]!,
  wallThickness: 5, wallHeight: 8, towerHeight: 13, towerSpacing: 54,
  costPerMeter: { stone: 4, timber: 1 }, gateCost: { stone: 56, timber: 16 }, towerCost: { stone: 50, timber: 15 },
};
const SECTION = 40;
const COMMISSION_CREW = 8;
const MAX_POINTS = 32;
const MIN_LEG = 30;
const WAYSTATION = 7;
const GAUGE = 9;
const MIN_GATE_CLEARANCE = 7;

type Policy = 'hold' | 'local' | 'all';
interface Section {
  pieces: Draft[];
  cost: Cost;
}
export interface WallProject {
  ring: number;
  sections: Section[];
  /** Ordered by distance along the route, including the towers and gates. */
  pieces: Building[];
  next: number;
  current: Building[];
  paused: boolean;
  response: Policy;
  wait: string;
  retry: number;
}
interface Survey {
  plan: FortPlan;
  sections: Section[];
  problem: string;
}

const projects = new WeakMap<World, Map<number, WallProject>>();
export function greatWallOf(world: World, owner: number): WallProject | undefined {
  return projects.get(world)?.get(owner);
}

/** On a guest the funded pieces and project menu belong to the local seat. */
export function setReplicaWall(world: World, owner: number, project: WallProject | null): void {
  if (project === null) projects.delete(world);
  else projects.set(world, new Map([[owner, project]]));
}

export function greatWallProblem(world: World, owner: number): string {
  if (nationOf(world, owner) !== 'chinese') return 'Only China can commission the Great Wall';
  if (world.player(owner).age < GREAT_WALL.minAge) return 'Needs the Medieval Age';
  if (greatWallOf(world, owner)) return 'One Great Wall per player';
  return '';
}

// Towers bracket each bend. Divide each straight stretch into equal bays with a gate in
// the centre of each group of up to three bays. Wide friendly passages stay open.
function divide(points: Vec2[], pieces: Draft[], spans: Span[]): number {
  let distance = 0;
  for (let k = 1; k < points.length; k++) {
    const a = points[k - 1]!, b = points[k]!;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const dx = (b.x - a.x) / length, dz = (b.z - a.z) / length;
    const rot = Math.atan2(-dz, dx);
    const add = (type: Draft['type'], start: number, end: number) => {
      const d = (start + end) / 2;
      const w = type === 'tower' ? WAYSTATION : end - start;
      const depth = type === 'wall' ? GREAT_WALL_STYLE.wallThickness : WAYSTATION;
      const height = type === 'tower' ? GREAT_WALL_STYLE.towerHeight : type === 'gate' ? 10 : GREAT_WALL_STYLE.wallHeight;
      pieces.push({ type, x: a.x + dx * d, z: a.z + dz * d, w, d: depth, height, rot, seal: new Int32Array(0) });
      spans.push({ type, a: distance + start, b: distance + end });
    };
    const wall = (lo: number, hi: number) => {
      const count = Math.ceil((hi - lo) / MAX_SEGMENT);
      for (let j = 0; j < count; j++) add('wall', lo + (hi - lo) * j / count, lo + (hi - lo) * (j + 1) / count);
    };
    const bays = Math.max(1, Math.round((length - WAYSTATION) / GREAT_WALL_STYLE.towerSpacing));
    const start = k === 1 ? WAYSTATION / 2 : 0;
    const end = length - (k === points.length - 1 ? WAYSTATION / 2 : 0);
    const step = (end - start) / bays;
    if (k === 1) add('tower', 0, WAYSTATION);
    for (let j = 0; j < bays; j++) {
      const left = start + j * step + WAYSTATION / 2;
      const right = start + (j + 1) * step - WAYSTATION / 2;
      if (j % 3 === Math.min(1, bays - 1)) {
        const mid = (left + right) / 2;
        wall(left, mid - GAUGE / 2);
        add('gate', mid - GAUGE / 2, mid + GAUGE / 2);
        wall(mid + GAUGE / 2, right);
      } else wall(left, right);
      add('tower', right, right + WAYSTATION);
    }
    distance += length;
  }
  return distance;
}

function obstacleProblem(world: World, owner: number, piece: PlannedPiece, obstacles: Obstacles): string {
  const { x, z, rot, w, d } = piece;
  const t = world.territory.ownerAt(x, z);
  if (t >= 0 && t !== owner) return 'Route crosses another nation’s territory';
  if (rectBlocked(obstacles, x, z, w / 2, d / 2, rot)) return 'Bend around structures and resource deposits';
  if (piece.type === 'gate') {
    for (const side of [-1, 1]) {
      const gx = x + Math.sin(rot) * MIN_GATE_CLEARANCE * side;
      const gz = z + Math.cos(rot) * MIN_GATE_CLEARANCE * side;
      const nav = world.map.nav;
      const cx = nav.cellX(gx), cz = nav.cellZ(gz);
      if (!nav.inBounds(cx, cz) || nav.terrainSpeed(nav.index(cx, cz)) <= 0) return 'A gate needs level ground on both sides';
    }
  }
  return '';
}

function obstaclesFor(world: World, pieces: PlannedPiece[], skip?: number[]): Obstacles {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const d of pieces) {
    x0 = Math.min(x0, d.x); x1 = Math.max(x1, d.x);
    z0 = Math.min(z0, d.z); z1 = Math.max(z1, d.z);
  }
  return gatherObstacles(world, null, x0, z0, x1, z1, 16, skip);
}

/** Direction is unknown until the next click. Reject a blocked starting point right
 * away, then test the complete tower footprint after the player aims the line. */
export function wallStartProblem(world: World, owner: number, p: Vec2): string {
  const blocked = greatWallProblem(world, owner);
  if (blocked) return blocked;
  if (heightAt(world.map, p.x, p.z) < world.map.waterLevel) return 'Begin on dry ground';
  const claim = world.territory.ownerAt(p.x, p.z);
  if (claim >= 0 && claim !== owner) return 'Choose your own or unclaimed land';
  const obstacles = gatherObstacles(world, null, p.x, p.z, p.x, p.z, 8);
  return rectBlocked(obstacles, p.x, p.z, 0, 0, 0) ? 'Begin away from structures and deposits' : '';
}

export function surveyGreatWall(world: World, owner: number, points: Vec2[]): Survey {
  const pieces: Draft[] = [];
  const spans: Span[] = [];
  const plan: FortPlan = { city: -1, owner, layout: 'tight', era: ERA, pieces, cost: { ...GREAT_WALL.cost },
    gates: 0, towers: 0, buildTime: 0, wallLength: 0 };
  const sections: Section[] = [];
  const invalid = (problem: string): Survey => ({ plan, sections, problem });
  const blocked = greatWallProblem(world, owner);
  if (blocked) return invalid(blocked);
  if (!Array.isArray(points) || points.length < 2 || points.length > MAX_POINTS) return invalid('Choose 2 to 32 points');
  const map = world.map;
  let total = 0;
  for (let k = 0; k < points.length; k++) {
    const p = points[k]!;
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z) || p.x < 0 || p.z < 0 ||
      p.x > map.width || p.z > map.depth) return invalid('Choose ground on the map');
    if (k === 0) continue;
    const a = points[k - 1]!;
    const dist = Math.hypot(p.x - a.x, p.z - a.z);
    if (dist < MIN_LEG) return invalid('Leave at least 30 m between bends');
    total += dist;
    if (total > Math.hypot(map.width, map.depth) * 2) return invalid('Route too long');
    if (k >= 2) {
      const b = points[k - 2]!;
      const dot = (p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z);
      if (dot > 0.25 * dist * Math.hypot(b.x - a.x, b.z - a.z)) return invalid('Make this bend gentler');
    }
  }
  plan.wallLength = divide(points, pieces, spans);
  const obstacles = obstaclesFor(world, pieces);
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i]!;
    if (piece.type === 'gate') plan.gates++;
    if (piece.type === 'tower') plan.towers++;
    const why = obstacleProblem(world, owner, piece, obstacles);
    if (why) return invalid(why);
    for (let j = 0; j < i - 2; j++) {
      const a = pieces[j]!;
      if (rectsOverlap(a.x, a.z, a.w / 2, a.d / 2, a.rot,
        piece.x, piece.z, piece.w / 2, piece.d / 2, piece.rot, 1)) return invalid('The Great Wall cannot cross itself');
    }
    if (!sections.length || spans[i]!.a >= sections.length * SECTION) sections.push({ pieces: [], cost: {} });
    const section = sections[sections.length - 1]!;
    section.pieces.push(piece);
    section.cost = addCost(section.cost, pieceCost(GREAT_WALL_STYLE, piece.type, piece.w));
    plan.buildTime += GREAT_WALL_STYLE.buildPerMeter * (piece.type === 'wall' ? piece.w : PIECE_METERS);
  }
  const line = densify(samplePolyline(points.flatMap(p => [p.x, p.z])), map);
  for (let i = 0; i < line.x.length; i++) {
    if (heightAt(map, line.x[i]!, line.z[i]!) < map.waterLevel) return invalid('Route the wall around water');
  }
  const seals = sealCells(line, map, spans);
  for (let i = 0; i < pieces.length; i++) pieces[i]!.seal = seals[i]!;
  sections[0]!.cost = { ...GREAT_WALL.cost };
  for (const s of sections.slice(1)) {
    s.cost = roundCost(s.cost);
    plan.cost = addCost(plan.cost, s.cost);
  }
  const short = lacking(world.player(owner), GREAT_WALL.cost);
  return { plan, sections, problem: short ? notEnough(short) : '' };
}

/** Bill only the next section. Never place an unpaid obstacle or build over a newly founded city. */
function fund(world: World, owner: number, project: WallProject): void {
  const section = project.sections[project.next]!;
  const ps = world.player(owner);
  const short = lacking(ps, section.cost);
  project.retry = world.time + 1;
  if (short) { project.wait = notEnough(short); return; }
  if (project.next > 0) {
    const obstacles = obstaclesFor(world, section.pieces, project.pieces.map(b => b.id));
    for (const piece of section.pieces) {
      const reason = obstacleProblem(world, owner, piece, obstacles);
      if (reason) { project.wait = reason; return; }
    }
  }
  payCost(ps, section.cost);
  project.wait = '';
  project.next++;
  blockBatch(world, () => {
    for (const d of section.pieces) {
      const b = placePiece(world, owner, -1, d, project.ring, 'tight', ERA, GREAT_WALL_STYLE, GREAT_WALL_STRENGTH);
      b.fort!.greatWall = project.pieces.length;
      project.pieces.push(b);
      project.current.push(b);
    }
  });
}

export function repairGreatWallOffer(world: World, project: WallProject): { broken: Building[]; cost: Cost } {
  const broken = project.pieces.filter(b => b.state === 'razed' && world.getBuilding(b.id) === b && heightAt(world.map, b.x, b.z) >= world.map.waterLevel);
  return { broken, cost: broken.reduce<Cost>((sum, b) => addCost(sum, rebuildPrice(b)), {}) };
}

export function greatWallCommand(world: World, cmd: Extract<Command, { kind: 'greatWall' | 'greatWallPolicy' }>): void {
  const p = cmd.player;
  if (cmd.kind === 'greatWallPolicy') {
    const active = greatWallOf(world, p);
    if (!active) return refuse(world, p, 'No Great Wall');
    if (cmd.policy === 'fund') active.paused = !active.paused;
    else if (cmd.policy === 'rebuild') {
      const { broken, cost } = repairGreatWallOffer(world, active);
      if (!broken.length || broken.some(b => b.owner !== p)) return refuse(world, p, 'No breaches to rebuild');
      const short = lacking(world.player(p), cost);
      if (short) return refuse(world, p, notEnough(short));
      payCost(world.player(p), cost);
      for (const b of broken) {
        reopenSite(world, b, rebuildPrice(b));
        if (!active.current.includes(b)) active.current.push(b);
      }
    }
    else if (cmd.policy === 'hold' || cmd.policy === 'local' || cmd.policy === 'all') active.response = cmd.policy;
    return;
  }
  const survey = surveyGreatWall(world, p, cmd.route);
  if (survey.problem) return refuse(world, p, survey.problem);
  let all = projects.get(world);
  if (!all) { all = new Map(); projects.set(world, all); }
  const project: WallProject = { ring: nextRing(world), sections: survey.sections, pieces: [],
    next: 0, current: [], paused: false, response: 'local', wait: '', retry: 0 };
  all.set(p, project);
  fund(world, p, project);
}

export function stepGreatWalls(world: World, dt: number): void {
  const all = projects.get(world);
  if (!all) return;
  for (const [owner, project] of all) {
    const current = project.current;
    if (!current.length) {
      if (!project.paused && project.next < project.sections.length && world.time >= project.retry) fund(world, owner, project);
      continue;
    }
    // Commissioned crews distribute eight worker-seconds per second among active sites.
    // Normal citizen jobs can speed construction. Damage persists through completion.
    const share = COMMISSION_CREW * dt / current.length;
    let n = 0;
    for (const b of current) {
      if (b.state !== 'site' || b.owner !== owner || world.getBuilding(b.id) !== b) continue;
      const lost = siteDamage(b);
      b.progress += share;
      b.integrity = Math.max(1, siteIntegrity(b) - lost);
      if (b.progress >= b.fort!.buildTime) finishBuilding(world, econOf(world), b);
      else current[n++] = b;
    }
    current.length = n;
  }
}
