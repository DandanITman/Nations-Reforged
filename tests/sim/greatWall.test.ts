import { describe, expect, it } from 'vitest';
import { GREAT_WALL, wondersFor } from '../../src/data/wonders';
import { DEFAULT_RULES, MAP_SIDE } from '../../src/data/maps';
import { setupSkirmish } from '../../src/game/skirmish';
import { generateMap } from '../../src/sim/map/generate';
import { WallSurveyMode } from '../../src/input/WallSurveyMode';
import { manWallOrder } from '../../src/input/combatOrders';
import { UiState } from '../../src/input/UiState';
import type { PlacementDeps } from '../../src/input/PlacementMode';
import type { CursorNote } from '../../src/ui/CursorNote';
import { wonderBlockReason } from '../../src/input/wonders';
import { wonderProblem } from '../../src/sim/cities/placement';
import { onWall, orderManWall, startManning, stepWallMen, wallPiece, wallRefusal } from '../../src/sim/combat/wallMen';
import { applyFortCommand, stepForts } from '../../src/sim/forts';
import { greatWallOf, stepGreatWalls, surveyGreatWall } from '../../src/sim/forts/greatWall';
import { stepPieces } from '../../src/sim/forts/pieces';
import { stepSignals } from '../../src/sim/forts/signal';
import { wallMarch } from '../../src/sim/forts/wallMarch';
import { razeBuilding } from '../../src/sim/structures';
import { World } from '../../src/sim/World';
import { FORT_PLAYERS, addBuilding, addCity, flat, fortTicks, ofKind, rich, shapedMap } from './fortsHelpers';

const route = [{x: 0, z: 150}, {x: 400, z: 150}];
const make = (map = flat()) => {
  const world = new World(map, {players: [{...FORT_PLAYERS[0]!, nation: 'chinese'}, FORT_PLAYERS[1]!], seed: 123});
  rich(world, 0);
  world.player(0).age = 3;
  return world;
};
function built(world: World, path = route) {
  applyFortCommand(world, {kind: 'greatWall', player: 0, route: path});
  const project = greatWallOf(world, 0)!;
  for (let i = 0; i < 800; i++) {
    stepGreatWalls(world, 1);
    stepPieces(world);
    world.time++;
  }
  expect(project.next).toBe(project.sections.length);
  expect(project.pieces.every(b => b.state === 'done')).toBe(true);
  return project;
}

describe('Great Wall project', () => {
  it('previews the route before payment, snaps edges and supports undoing a Shift-click bend', () => {
    const world = make();
    const ui = new UiState();
    const deps = { player: 0, world, selection: { ui }, camera: { surveyView() {} },
      issue: world.issue.bind(world) } as unknown as PlacementDeps;
    const note = { root: { style: {} }, setBad() {}, show() {} } as unknown as CursorNote;
    const tool = new WallSurveyMode(deps, note);
    tool.update(1, {x: 3, z: 120}, 0, 0);
    expect(tool.place(false)).toBe(false);
    tool.update(1, {x: 200, z: 200}, 0, 0);
    expect(tool.place(true)).toBe(false);
    tool.update(1, {x: 397, z: 120}, 0, 0);
    expect(ui.fortGhost!.wallLength).toBeGreaterThan(400);
    tool.undo();
    tool.update(1, {x: 397, z: 120}, 0, 0);
    expect(ui.fortGhost!.wallLength).toBe(400);
    expect(ui.fortGhostValid).toBe(true);
    expect(tool.place(false)).toBe(true);
    expect(greatWallOf(world, 0)).toBeUndefined();
    world.step();
    expect(greatWallOf(world, 0)?.pieces.length).toBeGreaterThan(0);
    tool.end();
    expect(ui.fortGhost).toBeNull();
  });
  it.each(['openPlains', 'desert', 'goldenBasin'] as const)('can span a generated %s skirmish', kind => {
    const size = MAP_SIDE.small;
    const map = generateMap(49, {width: size, depth: size, kind, players: 2});
    const players = [{...FORT_PLAYERS[0]!, nation: 'chinese' as const}, FORT_PLAYERS[1]!, {...FORT_PLAYERS[2]!, neutral: true}];
    const w = new World(map, {players, seed: 49, rules: {...DEFAULT_RULES, map: kind, size: 'small'}});
    setupSkirmish(w);
    rich(w, 0);
    w.player(0).age = 3;
    const lanes = Array.from({length: 43}, (_, i) => (i + 1) * 12);
    const routes = lanes.flatMap(v => [[{x: v, z: 0}, {x: v, z: size}], [{x: 0, z: v}, {x: size, z: v}]]);
    const valid = routes.find(points => !surveyGreatWall(w, 0, points).problem);
    expect(valid).toBeDefined();
    w.issue({ kind: 'greatWall', player: 0, route: valid! });
    w.step();
    expect(greatWallOf(w, 0)?.next).toBe(1);
  });
  it('reserves the Chinese linear wonder and leaves the independent Great Wonder victory', () => {
    const w = make();
    expect(wondersFor('chinese', 3)).toContain(GREAT_WALL);
    expect(wondersFor('chinese', 3).find(w => w.bonus === 'great')?.name).toBe('Forbidden City');
    expect(wonderProblem(w, 0, GREAT_WALL.id)).toContain('Draw');
    expect(wonderBlockReason(w, 0, GREAT_WALL)).toBe('');
    expect(surveyGreatWall(w, 1, route).problem).toContain('China');
    w.player(0).age = 2;
    expect(surveyGreatWall(w, 0, route).problem).toContain('Medieval');
  });
  it('rejects invalid routes, structures, enemy claims and water', () => {
    const w = make();
    for (const p of [[], [{x: 300, z: 50}], [{x: 0, z: NaN}, route[1]!], [{x: -1, z: 0}, route[1]!],
      [{x: 30, z: 40}, {x: 25, z: 50}]]) {
      applyFortCommand(w, {kind: 'greatWall', player: 0, route: p});
      expect(greatWallOf(w, 0)).toBeUndefined();
    }
    addBuilding(w, 'market', 0, -1, 200, 150);
    expect(surveyGreatWall(w, 0, route).problem).toMatch(/structures/);
    const enemy = make();
    addCity(enemy, 1, 200, 170);
    expect(surveyGreatWall(enemy, 0, route).problem).toContain('territory');
    const wet = make(shapedMap(400, x => x > 120 && x < 132 ? -2 : 3));
    expect(surveyGreatWall(wet, 0, route).problem).toMatch(/water|gate/);
  });
  it('commissions a single project from rim to rim, pays by section and supports pause', () => {
    const w = make();
    const survey = surveyGreatWall(w, 0, route);
    expect(survey.problem).toBe('');
    expect(survey.plan.gates).toBeGreaterThan(1);
    expect(survey.plan.towers).toBeGreaterThan(3);
    const ps = w.player(0);
    ps.resources.stone = GREAT_WALL.cost.stone!;
    applyFortCommand(w, {kind: 'greatWall', player: 0, route});
    const p = greatWallOf(w, 0)!;
    expect(p.next).toBe(1);
    expect(p.pieces.length).toBeLessThan(survey.plan.pieces.length);
    expect(ps.resources.stone).toBe(0);
    fortTicks(w, 1300, stepForts);
    expect(p.next).toBe(1);
    expect(p.wait).toMatch(/stone/i);
    applyFortCommand(w, {kind: 'greatWallPolicy', player: 0, policy: 'fund'});
    rich(w, 0);
    fortTicks(w, 100, stepForts);
    expect(p.next).toBe(1);
    applyFortCommand(w, {kind: 'greatWallPolicy', player: 0, policy: 'fund'});
    fortTicks(w, 100, stepForts);
    expect(p.next).toBe(2);
    expect(wonderBlockReason(w, 0, GREAT_WALL)).toContain('One');
    applyFortCommand(w, {kind: 'greatWall', player: 0, route: [{x: 0, z: 75}, {x: 400, z: 75}]});
    expect(greatWallOf(w, 0)).toBe(p);
  });
  it('uses the same gate geometry and total price as the preview, then restores broken sections', () => {
    const w = make();
    const {plan} = surveyGreatWall(w, 0, route);
    const p = built(w);
    const beacons = p.pieces.filter(b => b.type === 'tower');
    expect(beacons).toHaveLength(plan.towers);
    expect(beacons.every(b => b.fort?.weapon === 'arrows')).toBe(true);
    expect(w.player(0).resources.stone).toBeCloseTo(100000 - plan.cost.stone!);
    expect(p.pieces.map(b => b.x)).toEqual(plan.pieces.map(d => d.x));
    const gate = p.pieces.find(b => b.type === 'gate')!;
    const first = p.pieces.find(b => b.type === 'wall')!;
    expect(first.maxIntegrity / first.w).toBeGreaterThan(300);
    const nav = w.map.nav;
    nav.mover = 0;
    expect(nav.isWalkable(gate.x, gate.z)).toBe(true);
    nav.mover = 1;
    expect(nav.isWalkable(gate.x, gate.z)).toBe(false);
    nav.mover = -1;
    razeBuilding(w, gate);
    stepPieces(w);
    expect(wallMarch(w, first, p.pieces.at(-1)!)).toBeNull();
    applyFortCommand(w, {kind: 'greatWallPolicy', player: 0, policy: 'rebuild'});
    expect(gate.state).toBe('site');
    fortTicks(w, 300, stepForts);
    expect(gate.state).toBe('done');
  });
  it('marches around bends on the rampart at twice the ordinary 1.3 m/s and stops at a breach', () => {
    const w = make();
    const path = [{x: 30, z: 90}, {x: 180, z: 90}, {x: 180, z: 350}];
    const walls = built(w, path).pieces.filter(b => b.type === 'wall');
    const first = walls[0]!, last = walls.at(-1)!;
    const sq = w.spawnSquad(0, 'cn_bushi_archer', {x: first.x, z: first.z + 4}, 0);
    expect(startManning(w, sq, first, 'hand')).toBe(true);
    fortTicks(w, 44, stepWallMen);
    expect(onWall(sq)).toBe(true);
    orderManWall(w, [sq], last.id);
    fortTicks(w, 200, stepWallMen);
    expect(sq.anchor.x - first.x).toBeCloseTo(26);
    expect(sq.soldiers[0]!.pos.z).toBeCloseTo(90, -1);
    razeBuilding(w, walls.at(-3)!);
    stepWallMen(w, 0.05);
    expect(onWall(sq)).toBe(false);
    expect(sq.anchor.x).toBeLessThan(100);
    expect(sq.soldiers.every(s => s.pos.x < 100 && s.pos.z < 110)).toBe(true);
  });
  it('sends beacons and can automatically dispatch a connected wall squad', () => {
    const w = make();
    const p = built(w);
    const first = p.pieces.find(b => b.type === 'wall')!;
    const sq = w.spawnSquad(0, 'cn_bushi_archer', {x: first.x, z: first.z + 4}, 0);
    startManning(w, sq, first, 'hand');
    fortTicks(w, 44, stepWallMen);
    w.spawnSquad(1, 'en_longbowman', {x: 380, z: 174}, 0);
    applyFortCommand(w, {kind: 'greatWallPolicy', player: 0, policy: 'all'});
    const events = fortTicks(w, 80, stepSignals);
    expect(ofKind(events, 'signal').some(e => e.beacon !== undefined)).toBe(true);
    expect(wallPiece(sq)!.x).toBeGreaterThan(350);
  });
  it('posts melee and ranged infantry together through the right-click UI and excludes mounted units, civilians and crews', () => {
    const w = make();
    const first = built(w).pieces.find(b => b.type === 'wall')!;
    const pos = { x: first.x, z: first.z + 4 };
    const foot = ['cn_yari_ashigaru', 'cn_sohei', 'cn_bushi_archer'].map(t => w.spawnSquad(0, t, pos, 0));
    const other = ['cn_mounted_samurai', 'cn_bushi_horse_archer', 'cn_supply', 'cn_citizen', 'cn_oyumi', 'cn_kanahori']
      .map(t => w.spawnSquad(0, t, { x: 90, z: 260 }, 0));
    const order = manWallOrder(w, [...other, ...foot], first);
    expect(order.cmd?.squadIds).toEqual(foot.map(s => s.id));
    expect(order.rest.map(s => s.id)).toEqual(other.map(s => s.id));
    for (const sq of other) expect(wallRefusal(w, sq, first.id)).toContain('infantry');
    expect(manWallOrder(w, [other[0]!], first).refusal).toContain('infantry');
    w.issue(manWallOrder(w, [foot[0]!], first).cmd!);
    w.step();
    fortTicks(w, 44, stepWallMen);
    expect(onWall(foot[0]!)).toBe(true);
    const last = greatWallOf(w, 0)!.pieces.filter(b => b.type === 'wall').at(-1)!;
    w.issue(manWallOrder(w, [foot[0]!], last).cmd!);
    w.step();
    fortTicks(w, 199, stepWallMen);
    expect(foot[0]!.anchor.x - first.x).toBeCloseTo(26);
  });
  it('dispatches a posted melee squad to a beacon while riders stay on the ground', () => {
    const w = make();
    const first = built(w).pieces.find(b => b.type === 'wall')!;
    const guard = w.spawnSquad(0, 'cn_sohei', { x: first.x, z: first.z + 4 }, 0);
    const rider = w.spawnSquad(0, 'cn_mounted_samurai', { x: first.x, z: first.z + 8 }, 0);
    w.issue({ kind: 'manWall', building: first.id, squadIds: [guard.id, rider.id] });
    w.step();
    fortTicks(w, 44, stepWallMen);
    expect(onWall(guard)).toBe(true);
    expect(onWall(rider)).toBe(false);
    w.spawnSquad(1, 'en_longbowman', {x: 380, z: 174}, 0);
    applyFortCommand(w, {kind: 'greatWallPolicy', player: 0, policy: 'all'});
    guard.engaged = true;
    fortTicks(w, 80, stepSignals);
    expect(wallPiece(guard)).toBe(first);
    guard.engaged = false;
    fortTicks(w, 1000, stepSignals);
    expect(wallPiece(guard)!.x).toBeGreaterThan(350);
    expect(wallPiece(rider)).toBeNull();
  });
  it('follows a bend in both directions, keeping each soldier on the walkway', () => {
    const w = make();
    const bend = [{x: 30, z: 90}, {x: 180, z: 90}, {x: 180, z: 260}];
    const walls = built(w, bend).pieces.filter(b => b.type === 'wall');
    const start = walls[0]!, end = walls.at(-1)!;
    const sq = w.spawnSquad(0, 'cn_bushi_archer', {x: start.x, z: start.z + 4}, 0);
    startManning(w, sq, start, 'hand');
    fortTicks(w, 44, stepWallMen);
    for (const b of [end, start]) {
      w.issue({kind: 'manWall', squadIds: [sq.id], building: b.id});
      w.step();
      for (let second = 0; second < 125; second++) {
        fortTicks(w, 20, stepWallMen);
        expect(sq.soldiers.every(s => Math.abs(s.pos.x - 180) <= 3 || Math.abs(s.pos.z - 90) <= 3)).toBe(true);
      }
      expect(wallPiece(sq)).toBe(b);
      expect(Math.hypot(sq.anchor.x - b.x, sq.anchor.z - b.z)).toBeLessThan(6);
    }
  });
  it('respects hold orders and breaks a beacon chain at a single razed wall', () => {
    const w = make();
    const p = built(w);
    const first = p.pieces.find(b => b.type === 'wall')!;
    const sq = w.spawnSquad(0, 'cn_bushi_archer', {x: first.x, z: first.z + 4}, 0);
    startManning(w, sq, first, 'hand');
    fortTicks(w, 44, stepWallMen);
    w.spawnSquad(1, 'en_longbowman', {x: 380, z: 174}, 0);
    applyFortCommand(w, {kind: 'greatWallPolicy', player: 0, policy: 'hold'});
    const firstSignal = ofKind(fortTicks(w, 80, stepSignals), 'signal')[0]!;
    expect(wallPiece(sq)).toBe(first);
    razeBuilding(w, p.pieces.find(b => b.type === 'wall' && b.x > 180)!);
    applyFortCommand(w, {kind: 'greatWallPolicy', player: 0, policy: 'all'});
    const laterSignal = ofKind(fortTicks(w, 800, stepSignals), 'signal')[0]!;
    expect(firstSignal.chain).not.toBe(laterSignal.chain);
    expect(wallPiece(sq)).toBe(first);
  });
});
