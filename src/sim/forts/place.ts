// Placing and changing walls (docs/TECH.md section 23.3): the Fortify menu and its order, Upgrade
// walls (a new era's style for half a new ring's price, England's Medieval steps) and border walls.
// The menu shows estimates while the plans are made in time slices; the order uses the plan (TECH 31).

import { AGES } from '../../data/ages';
import { BUILDINGS } from '../../data/buildings';
import {
  ENGLAND_STEPS,
  GATE_WIDTH,
  LAYOUTS,
  NATION_SPECIALS,
  RENKAKU_PALACE,
  SQUARE_FORT,
  STEP_INTEGRITY,
  TOWER_SIZE,
  UPGRADE_SHARE,
  WALL_LIMIT,
  type FortLayout,
  type FortStyle,
} from '../../data/forts';
import type { Cost } from '../../data/resources';
import { blockBatch, planFarmSlots } from '../cities';
import { imperialNetwork, isImperial, isRus, staffCityfortSite } from '../cities/urban';
import { pointInRect, rectsOverlap } from '../cities/geometry';
import { missing, notEnough, pay, refuse } from '../economy/players';
import { structureDefaults } from '../structures';
import type { Building, City, Command } from '../types';
import type { World } from '../World';
import { addCost, assignTowerWeapon, isPalace, nationOf, roundCost, styleOf } from './common';
import { squareMoat } from './ditch';
import { estimateEntry, estimateOf } from './estimate';
import type { FortifyOffer, FortPlan, WallUpgradeOffer } from './index';
import { samplePolyline } from './line';
import { gatherObstacles } from './obstacles';
import { trackPiece } from './pieces';
import { integrityMul } from './upgradeState';
import { cityWall, hasPieces, piecesPrice, planDrafts, planForOrder, planSignature, planStep, readyPlan } from './plan';
import { buildOpen, gateHeight, type Ctx, type Draft } from './ring';
import { BORDER_WALL_MAX, GATE_DEPTH_MIN, PIECE_METERS, SITE_SHARE } from './tuning';

/** Problem text a special shows when its terrain test fails (GDD 8.2: it lights up only when the land fits). */
const NEEDS: Record<FortLayout, string> = {
  tight: 'No room for walls here',
  roomy: 'No room for walls here',
  teikaku: 'Needs a cliff or river edge',
  renkaku: 'No room for the ridge and cross walls',
  cataract: 'Needs nearby water',
  castleTown: 'No room for walls here',
  squareFort: 'No room for a square around the Town Hall',
};

/** Problem text while a plan is still being made in slices (TECH 31). */
export const PLANNING = 'Planning the walls';
/** Problem text of a plan given up for taking too long (the last resort, TECH 31). */
export const PLANNING_SLOW = 'Planning the walls, try again';

/** Layouts that may grow out of a Tight ring, keeping it as the inner ring (GDD 8.3). */
const GROWS_FROM_TIGHT: readonly FortLayout[] = ['roomy', 'castleTown'];

/** Layouts a player's Fortify menu offers: Tight, Roomy and the nation's specials. */
export function layoutsFor(world: World, player: number): FortLayout[] {
  return ['tight', 'roomy', ...NATION_SPECIALS[nationOf(world, player)]];
}

/** Name of the first age of an art era ("Medieval Age" for era 2). */
const ageOfEra = (era: number): string => (AGES.find((a) => a.era >= era) ?? AGES[AGES.length - 1]!).name;

/** Why a ring cannot be added to a city before any plan is made, or null. */
export function walledProblem(world: World, city: City, layout: FortLayout, walled = hasPieces(world, city.id)): string | null {
  if (isPalace(world, city, layout)) {
    const hall = world.getBuilding(city.townHall);
    if (!hall || hall.owner !== city.owner || hall.state !== 'done') return 'Needs a completed capital';
    return hall.palace ? 'Castle Palace already built' : null;
  }
  if (isImperial(world, city.owner) && !city.capital && imperialNetwork(world, city.owner).includes(city)) return 'Fortify all districts from the Imperial Palace';
  if (city.curtain && (isRus(world, city.owner) || isImperial(world, city.owner))) return 'Expanding the city walls';
  if (walled && (isRus(world, city.owner) || isImperial(world, city.owner))) return 'Walls expand with the city';
  if (!walled) return null;
  return city.fortLayout === 'tight' && GROWS_FROM_TIGHT.includes(layout) ? null : 'Already fortified';
}

/**
 * Why a ring of this length and price cannot be placed now (era, wall limit, stock), or null. `built`
 * is the city's wall already standing (cityWall), when the caller has it.
 */
export function offerProblem(world: World, city: City, layout: FortLayout, wall: number, cost: Cost, built?: number): string | null {
  const { era } = styleOf(world, city.owner);
  const def = LAYOUTS[layout];
  if (isPalace(world,city,layout)) {
    if (world.player(city.owner).age < RENKAKU_PALACE.age) return 'Needs the Classical Age';
  } else if (era < def.minEra) return `Needs the ${ageOfEra(def.minEra)}`;
  let limit = WALL_LIMIT[Math.max(1, Math.min(5, city.level))] ?? 0;
  if (city.capital && isImperial(world, city.owner)) limit *= Math.max(1, imperialNetwork(world, city.owner).length);
  if (wall > 0 && (built ?? cityWall(world, city.id)) + wall > limit + 1e-6) return 'Wall limit reached';
  const r = missing(world.player(city.owner), cost);
  return r === null ? null : notEnough(r);
}

/**
 * One Fortify button (TECH 31): from the finished plan when there is one; else from the estimate, with
 * the plan asked for (the forts tick makes it in slices) and `pending` set. A special whose terrain
 * test fails shows why at once (the planner runs the same test, so no plan is asked for).
 */
export function offerFor(world: World, city: City, layout: FortLayout, look?: CityLook): FortifyOffer {
  if (city.ruined) return { layout, problem: 'The city is in ruins', plan: null, estimate: null, pending: false };
  // A walled city plans only the rings it may still add: each new wall piece would re-plan the rest.
  const walled = walledProblem(world, city, layout, look?.walled);
  if (walled !== null) return { layout, problem: walled, plan: null, estimate: null, pending: false };
  const sig = look?.sig ?? planSignature(world, city);
  const built = look?.built;
  const ready = readyPlan(world, city.id, layout, sig);
  if (ready !== undefined) {
    const plan = ready.plan;
    if (plan === null) return { layout, problem: ready.capped ? PLANNING_SLOW : ready.why || NEEDS[layout], plan: null, estimate: null, pending: false };
    return { layout, problem: offerProblem(world, city, layout, plan.wallLength, plan.cost, built), plan, estimate: estimateOf(plan), pending: false };
  }
  const { est, final } = estimateEntry(world, city, layout, sig);
  if (est === null && final) return { layout, problem: NEEDS[layout], plan: null, estimate: null, pending: false };
  planStep(world, city.id, layout, 0, sig);
  if (est === null) return { layout, problem: NEEDS[layout], plan: null, estimate: null, pending: true };
  return { layout, problem: offerProblem(world, city, layout, est.wallLength, est.cost, built) ?? PLANNING, plan: null, estimate: est, pending: true };
}

/** What every Fortify button of a city reads, read once for the whole menu. */
export interface CityLook {
  /** planSignature of the city. */
  sig: number;
  /** Meters of wall it has (cityWall) and whether it has any piece (hasPieces). */
  built: number;
  walled: boolean;
}

/** Read a city once for its Fortify menu. */
export function lookAt(world: World, city: City): CityLook {
  return { sig: planSignature(world, city), built: cityWall(world, city.id), walled: hasPieces(world, city.id) };
}

/** The fortify order's offer: the plan (made now when it is not ready) and what blocks it. */
function orderOffer(world: World, city: City, layout: FortLayout): { problem: string | null; plan: FortPlan | null } {
  if (city.ruined) return { problem: 'The city is in ruins', plan: null };
  const walled = walledProblem(world, city, layout);
  if (walled !== null) return { problem: walled, plan: null };
  const { plan, capped, why } = planForOrder(world, city, layout);
  if (plan === null) return { problem: capped ? PLANNING_SLOW : why || NEEDS[layout], plan: null };
  return { problem: offerProblem(world, city, layout, plan.wallLength, plan.cost), plan };
}

/** Next ring id (rings are numbered per world; ids survive save and load because they live on the pieces). */
export function nextRing(world: World): number {
  let top = 0;
  for (const b of world.buildings) if (b.fort !== null && b.fort.ring > top) top = b.fort.ring;
  return top + 1;
}

/** England's Medieval steps raise integrity (GDD 8.6). */
export function stepMul(world: World, owner: number, era: number, step: number): number {
  return nationOf(world, owner) === 'england' && era === 2 ? 1 + STEP_INTEGRITY * step : 1;
}

/** Full price of one piece in a style. */
export function pieceCost(style: FortStyle, type: Draft['type'], w: number): Cost {
  if (type === 'tower') return { ...style.towerCost };
  if (type === 'gate') return { ...style.gateCost };
  const c: Cost = {};
  for (const [r, v] of Object.entries(style.costPerMeter)) c[r as keyof Cost] = Math.round(v * w * 10) / 10;
  return c;
}

/** Full integrity of one piece in a style. */
export function pieceIntegrity(style: FortStyle, type: Draft['type'], w: number): number {
  if (type === 'tower') return style.towerIntegrity;
  if (type === 'gate') return style.gateIntegrity;
  return Math.round(style.integrityPerMeter * w);
}

/** Place one planned piece as a construction site and start sealing it. */
export function placePiece(
  world: World,
  owner: number,
  city: number,
  d: Draft,
  ring: number,
  layout: FortLayout,
  era: number,
  style: FortStyle,
  mul: number,
  ringWork = 0,
  palace = false,
): Building {
  const fixed = layout === 'squareFort' ? SQUARE_FORT : palace ? RENKAKU_PALACE.walls : null;
  const work = (fixed ?? style).buildPerMeter * (d.type === 'wall' ? d.w : PIECE_METERS);
  // Split the flat price by work, so cancelling sites cannot refund a full-price ring.
  const paid = fixed ? addCost({}, fixed.cost, work / ringWork) : pieceCost(style, d.type, d.w);
  const maxIntegrity = Math.round(pieceIntegrity(style, d.type, d.w) * mul);
  const b: Building = {
    id: world.newBuildingId(),
    type: d.type,
    owner,
    city,
    x: d.x,
    z: d.z,
    rot: d.rot,
    state: 'site',
    progress: 0,
    integrity: maxIntegrity * SITE_SHARE,
    maxIntegrity,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era,
    ...structureDefaults(d.type),
    w: d.w,
    d: d.d,
    fort: {
      ring,
      layout,
      era,
      material: style.material,
      buildTime: work,
      paid,
      // Ordinary towers start as lookouts. The owner buys the crew through Upgrade walls.
      weapon: d.type === 'tower' ? d.weapon ?? null : null,
      height: d.height,
    },
  };
  staffCityfortSite(world, b);
  world.addBuilding(b);
  trackPiece(world, b, d.seal);
  return b;
}

/** The fortify command: check the offer, pay and place every piece as a site. */
export function fortify(world: World, cmd: Extract<Command, { kind: 'fortify' }>): void {
  const p = cmd.player;
  const city = world.getCity(cmd.city);
  if (city === undefined || city.owner !== p) {
    refuse(world, p, 'Not your city');
    return;
  }
  if (!(cmd.layout in LAYOUTS) || !layoutsFor(world, p).includes(cmd.layout)) {
    refuse(world, p, 'Not for your nation');
    return;
  }
  const offer = orderOffer(world, city, cmd.layout);
  const drafts = offer.plan === null ? null : planDrafts(offer.plan);
  if (offer.problem !== null || offer.plan === null || drafts === null) {
    refuse(world, p, offer.problem ?? NEEDS[cmd.layout]);
    return;
  }
  const plan: FortPlan = offer.plan;
  pay(world.player(p), plan.cost);
  if (plan.palace) {
    const hall = world.getBuilding(city.townHall)!;
    const share = hall.integrity / hall.maxIntegrity;
    hall.palace = true;
    hall.maxIntegrity += RENKAKU_PALACE.integrity;
    hall.integrity = hall.maxIntegrity * share;
    if (!drafts.length) {
      world.events.push({kind:'fortifyPlaced',city:city.id,owner:p,layout:cmd.layout,pieces:0},world.tick);
      return;
    }
  }
  const { era, style } = styleOf(world, p);
  const ring = nextRing(world);
  // England's steps carry over to a new ring of the same era; a new era starts from step 0.
  const step = city.fortLayout !== null && city.fortEra === era ? city.fortStep : 0;
  const mul = stepMul(world, p, era, step);
  // One eviction and path repair for the whole plan, not one per piece.
  blockBatch(world, () => {
    for (const d of drafts) placePiece(world, p, city.id, d, ring, cmd.layout, era, style, mul, plan.buildTime, plan.palace);
  });
  city.fortLayout = cmd.layout;
  if (plan.earthwork) {
    // Replacing a cancelled ring resumes its existing foundation.
    if (city.earthwork?.stage) city.earthwork.ring = ring;
    else city.earthwork = { ...plan.earthwork, ring, stage: 0 };
  }
  if (cmd.layout === 'squareFort') squareMoat(world, city, ring);
  city.fortEra = era;
  city.fortStep = step;
  if (isImperial(world, p) && city.capital) {
    for (const district of imperialNetwork(world, p)) refitSlots(world, district, drafts);
  } else refitSlots(world, city, drafts);
  world.events.push({ kind: 'fortifyPlaced', city: city.id, owner: p, layout: cmd.layout, pieces: drafts.length }, world.tick);
}

/** True when a free farm slot of the city lies under a piece. */
function slotUnder(world: World, city: City, drafts: readonly Draft[]): boolean {
  const h = BUILDINGS.farm.w * 0.5;
  for (const s of city.farmSlots) {
    if (s.building !== -1 && world.getBuilding(s.building) !== undefined) continue;
    for (const d of drafts) if (rectsOverlap(s.x, s.z, h, h, s.rot, d.x, d.z, d.w * 0.5, d.d * 0.5, d.rot, 0)) return true;
  }
  return false;
}

/**
 * A close ring may run over free farm slots it could not get round: plan the city's free slots again
 * around the new walls (slots with farms stay), and drop any that still lie under a piece.
 */
export function refitSlots(world: World, city: City, drafts: readonly Draft[]): void {
  if (!slotUnder(world, city, drafts)) return;
  city.farmSlots = planFarmSlots(world, city);
  const h = BUILDINGS.farm.w * 0.5;
  city.farmSlots = city.farmSlots.filter(
    (s) =>
      (s.building !== -1 && world.getBuilding(s.building) !== undefined) ||
      !drafts.some((d) => rectsOverlap(s.x, s.z, h, h, s.rot, d.x, d.z, d.w * 0.5, d.d * 0.5, d.rot, 0)),
  );
}

/** Standing (not razed) pieces of a city. */
function cityPieces(world: World, cityId: number): Building[] {
  return world.buildings.filter((b) => b.city === cityId && b.fort !== null && b.state !== 'razed' && BUILDINGS[b.type].kind === 'piece');
}

interface Upgrade extends WallUpgradeOffer {
  pieces: Building[];
  /** True for one of England's Medieval steps, false for a new era's style. */
  step: boolean;
}

/** What Upgrade walls would do to a city now. Null when it has no standing walls. */
function upgradeFor(world: World, city: City): Upgrade | null {
  const pieces = cityPieces(world, city.id);
  if (pieces.length === 0) return null;
  const { era, style } = styleOf(world, city.owner);
  const old = pieces.filter((b) => b.fort!.era < era);
  // A new ring can share an art era with an older, already equipped ring. Only
  // charge for the towers that actually need crews or new weapons.
  const rearm = pieces.filter((b) => b.type === 'tower' && b.fort!.era >= era &&
    (b.fort!.weapon === null || (b.fort!.weapon === 'arrows' && style.towerWeapon !== 'arrows')));
  const price = (list: Building[]): Cost => {
    let wall = 0;
    let towers = 0;
    let gates = 0;
    let square: Cost = {};
    for (const b of list) {
      if (b.fort!.layout === 'squareFort') {
        square = addCost(square, b.fort!.paid);
        continue;
      }
      if (b.type === 'wall') wall += b.w;
      else if (b.type === 'tower') towers++;
      else gates++;
    }
    return roundCost(addCost({}, addCost(square, piecesPrice(style, wall, towers, gates).cost), UPGRADE_SHARE));
  };
  let up: Upgrade;
  if (old.length || rearm.length) {
    const targets = old.concat(rearm);
    up = { pieces: targets, step: false, armOnly: !old.length, cost: price(targets), problem: null };
  } else if (nationOf(world, city.owner) === 'england' && era === 2 && city.fortStep < ENGLAND_STEPS) {
    up = { pieces, step: true, cost: price(pieces), problem: null };
  } else {
    return { pieces: [], step: false, cost: price(pieces), problem: 'Walls are up to date' };
  }
  if (up.pieces.some(b => b.type === 'tower')) up.towerWeapon = style.towerWeapon;
  const r = missing(world.player(city.owner), up.cost);
  if (r !== null) up.problem = notEnough(r);
  return up;
}

/** The Upgrade walls button: price and what blocks it (null when allowed); null when the city has no walls. */
export function upgradeOfferImpl(world: World, cityId: number): WallUpgradeOffer | null {
  const city = world.getCity(cityId);
  if (city === undefined || city.ruined) return null;
  const up = upgradeFor(world, city);
  return up === null ? null : { cost: up.cost, problem: up.problem, armOnly: up.armOnly, towerWeapon: up.towerWeapon };
}

/** The upgradeWalls command (GDD 8.1, 8.6): each piece takes the current style and keeps its integrity share. */
export function upgradeWalls(world: World, cmd: Extract<Command, { kind: 'upgradeWalls' }>): void {
  const p = cmd.player;
  const city = world.getCity(cmd.city);
  if (city === undefined || city.owner !== p) {
    refuse(world, p, 'Not your city');
    return;
  }
  const up = upgradeFor(world, city);
  if (up === null || up.problem !== null) {
    refuse(world, p, up?.problem ?? 'No walls to upgrade');
    return;
  }
  pay(world.player(p), up.cost);
  const { era, style } = styleOf(world, p);
  const step = up.step ? city.fortStep + 1 : city.fortEra === era ? city.fortStep : 0;
  const mul = stepMul(world, p, era, step);
  // A rebuilt section may be upgraded after its neighbours. Reserve existing batteries too.
  const batteries: { x: number; z: number }[] = style.towerWeapon === 'cannon'
    ? world.buildings.filter((b) => b.city === city.id && b.type === 'tower' && b.fort?.weapon === 'cannon')
    : [];
  for (const b of up.pieces) {
    const f = b.fort!;
    if (b.type === 'tower') {
      f.weapon = assignTowerWeapon(style, b, batteries);
      // Arming never replaces discounted walls' integrity, cost or construction time.
      if (!up.step && f.era >= era) continue;
    }
    const share = b.maxIntegrity > 0 ? b.integrity / b.maxIntegrity : 1;
    const type = b.type as Draft['type'];
    // Castle upgrades (hoardings, iron bands) keep their share on top of the new style.
    b.maxIntegrity = Math.round(pieceIntegrity(style, type, b.w) * mul * integrityMul(world, b));
    b.integrity = share * b.maxIntegrity;
    b.era = era;
    f.era = era;
    f.material = style.material;
    f.height = type === 'tower' ? style.towerHeight : type === 'gate' ? gateHeight(style) : style.wallHeight;
    if (f.layout !== 'squareFort') {
      f.paid = pieceCost(style, type, b.w);
      f.buildTime = style.buildPerMeter * (type === 'wall' ? b.w : PIECE_METERS);
    }
  }
  if (!up.armOnly) {
    city.fortEra = era;
    city.fortStep = step;
  }
  world.events.push({ kind: 'wallsUpgraded', city: city.id, owner: p, era }, world.tick);
}

/** Plan a border wall between two of a player's finished standalone forts (GDD 8.7), or a reason. */
export function borderPlan(world: World, player: number, from: number, to: number): { drafts: Draft[]; cost: Cost; problem: string | null } {
  const a = world.getBuilding(from);
  const b = world.getBuilding(to);
  const fort = (x: Building | undefined): x is Building =>
    x !== undefined && x.owner === player && x.state === 'done' && BUILDINGS[x.type].kind === 'fort';
  const none = (problem: string): { drafts: Draft[]; cost: Cost; problem: string } => ({ drafts: [], cost: {}, problem });
  if (!fort(a) || !fort(b) || a.id === b.id) return none('Needs 2 of your finished forts');
  if (Math.hypot(a.x - b.x, a.z - b.z) > BORDER_WALL_MAX) return none('The forts are too far apart');
  const { era, style } = styleOf(world, player);
  const ctx: Ctx = {
    world,
    map: world.map,
    owner: player,
    city: null,
    style,
    era,
    tower: TOWER_SIZE[era] ?? 5,
    gateW: GATE_WIDTH,
    gateD: Math.max(GATE_DEPTH_MIN, style.wallThickness + 1),
    thick: style.wallThickness,
    o: gatherObstacles(world, null, Math.min(a.x, b.x), Math.min(a.z, b.z), Math.max(a.x, b.x), Math.max(a.z, b.z), 20, [a.id, b.id]),
  };
  const inFort = (x: number, z: number): boolean =>
    pointInRect(x, z, a.x, a.z, a.w * 0.5, a.d * 0.5, a.rot, 0.5) || pointInRect(x, z, b.x, b.z, b.w * 0.5, b.d * 0.5, b.rot, 0.5);
  const built = buildOpen(ctx, samplePolyline([a.x, a.z, b.x, b.z]), { gate: true, covered: inFort, endMargin: 2 });
  if (built === null) return none('Something is in the way');
  let wall = 0;
  let gates = 0;
  for (const d of built.drafts) {
    if (d.type === 'wall') wall += d.w;
    else if (d.type === 'gate') gates++;
  }
  const cost = piecesPrice(style, wall, 0, gates).cost;
  const r = missing(world.player(player), cost);
  return { drafts: built.drafts, cost, problem: r === null ? null : notEnough(r) };
}

/** The borderWall command: a wall line with a middle gate between two own standalone forts. */
export function borderWall(world: World, cmd: Extract<Command, { kind: 'borderWall' }>): void {
  const p = cmd.player;
  const plan = borderPlan(world, p, cmd.from, cmd.to);
  if (plan.problem !== null) {
    refuse(world, p, plan.problem);
    return;
  }
  pay(world.player(p), plan.cost);
  const { era, style } = styleOf(world, p);
  const ring = nextRing(world);
  // Gate first, then the walls (citizens build gates first).
  const drafts = plan.drafts.slice().sort((x, y) => (x.type === 'gate' ? 0 : 1) - (y.type === 'gate' ? 0 : 1));
  for (const d of drafts) placePiece(world, p, -1, d, ring, 'tight', era, style, 1);
  world.events.push({ kind: 'fortifyPlaced', city: -1, owner: p, layout: 'tight', pieces: drafts.length }, world.tick);
}
