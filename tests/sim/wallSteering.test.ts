import { describe, expect, it } from 'vitest';
import { MAP_SIDE } from '../../src/data/maps';
import { setupSkirmish } from '../../src/game/skirmish';
import { WallSurveyMode } from '../../src/input/WallSurveyMode';
import { UiState } from '../../src/input/UiState';
import type { PlacementDeps } from '../../src/input/PlacementMode';
import type { CursorNote } from '../../src/ui/CursorNote';
import { applyFortCommand } from '../../src/sim/forts';
import { greatWallOf, spanGreatWall, stepGreatWalls, WALL_TURN } from '../../src/sim/forts/greatWall';
import { generateMap } from '../../src/sim/map/generate';
import { World } from '../../src/sim/World';
import { FORT_PLAYERS, addBuilding, addCity, flat, rich, shapedMap } from './fortsHelpers';

const players = [{...FORT_PLAYERS[0]!,nation:'chinese' as const},FORT_PLAYERS[1]!];
function make(map=flat()) {
  const w = new World(map,{players,seed:39});
  rich(w,0);
  w.player(0).age = 3;
  return w;
}
const center = {x:200,z:200};
function start(w: World) {
  const s = spanGreatWall(w,0,center,0);
  expect(s.problem).toBe('');
  applyFortCommand(w,{kind:'greatWall',player:0,route:s.route,auto:true});
  return greatWallOf(w,0)!;
}
describe('Great Wall automatic survey and steering', () => {
  it('pins a full map preview, rotates in place, then charges only the first bay', () => {
    const world=make(), ui=new UiState();
    const deps = {player:0,world,selection:{ui},camera:{surveyView(){}},issue:world.issue.bind(world)} as unknown as PlacementDeps;
    const note = {root:{style:{}},setBad(){},show(){}} as unknown as CursorNote;
    const tool = new WallSurveyMode(deps,note);
    tool.update(1,center,0,0);
    expect(ui.fortGhost?.wallLength).toBeCloseTo(400);
    expect(tool.place(false)).toBe(false);
    tool.rotate(1);
    tool.update(.1,{x:200,z:80},0,0);
    const end = ui.fortGhost!.pieces.at(-1)!;
    expect(end.z).toBeLessThan(151);
    expect(end.z).toBeGreaterThan(140);
    expect(tool.place(false)).toBe(true);
    const before=world.player(0).resources.stone;
    world.step();
    const p=greatWallOf(world,0)!;
    expect(p.heading).toBeCloseTo(-WALL_TURN);
    expect(p.pieces.at(-1)!.type).toBe('tower');
    expect(world.player(0).resources.stone).toBe(before-p.sections[0]!.cost.stone!);
  });
  it('keeps all paid pieces and bills each new bay only once through a live turn', () => {
    const w=make();
    const p=start(w);
    const existing=p.pieces.slice(), first=p.sections[0], money=w.player(0).resources.stone;
    applyFortCommand(w,{kind:'greatWallPolicy',player:0,policy:'right'});
    expect(p.heading).toBeCloseTo(WALL_TURN);
    expect(p.sections[0]).toBe(first);
    expect(p.pieces).toEqual(existing);
    expect(w.player(0).resources.stone).toBe(money);
    const next=p.sections[1]!.pieces[0]!;
    expect(next.type).toBe('wall');
    expect(next.rot).toBeCloseTo(-WALL_TURN);
    for (let i=0;i<800;i++) {
      stepGreatWalls(w,1);
      w.time++;
    }
    expect(p.next).toBe(p.sections.length);
    expect(p.pieces.at(-1)!.x).toBeGreaterThan(395);
    expect(p.pieces.at(-1)!.z).toBeGreaterThan(275);
    expect(w.player(0).resources.stone).toBe(100000-p.sections.reduce((cost,s)=>cost+s.cost.stone!,0));
    expect(p.pieces.every((b,i)=>b.fort?.greatWall===i && b.state==='done')).toBe(true);
    const complete = p.sections.slice();
    applyFortCommand(w,{kind:'greatWallPolicy',player:0,policy:'left'});
    expect(p.sections).toEqual(complete);
  });
  it('routes around cities, occupied ground and ponds while keeping both ends on the rim', () => {
    const w=make(shapedMap(400,(x,z)=>Math.hypot(x-273,z-215)<42 ? -1 : 5));
    addBuilding(w,'market',0,-1,80,200);
    addCity(w,1,170,207);
    const s = spanGreatWall(w,0,center,0);
    expect(s.problem).toBe('');
    expect(s.route[0]!.x).toBe(0);
    expect(s.route.at(-1)!.x).toBe(400);
    expect(s.route.length).toBeGreaterThan(2);
    expect(s.plan.pieces.every(d=>w.territory.ownerAt(d.x,d.z)!==1)).toBe(true);
    expect(start(w).next).toBe(1);
  });
  it('does not bridge an impassable sea and finds a legal span when turned', () => {
    const w=make(shapedMap(400,x=>x>=168 && x<=226 ? -1 : 5));
    const point = {x:120,z:200};
    expect(spanGreatWall(w,0,point,0).problem).not.toBe('');
    expect(spanGreatWall(w,0,point,Math.PI/2).problem).toBe('');
  });
  it('resurveys around new obstacles before billing an unpaid section', () => {
    const w=make(), p=start(w);
    const paid = p.pieces.slice(), before = w.player(0).resources.stone;
    const site = addBuilding(w,'house',0,-1,106,200);
    for (let i=0;i<160 && !p.revision;i++) {
      stepGreatWalls(w,1);
      w.time++;
    }
    expect(p.revision).toBe(1);
    expect(p.pieces).toEqual(paid);
    expect(w.player(0).resources.stone).toBe(before);
    for (let i=0;i<800;i++) {
      stepGreatWalls(w,1);
      w.time++;
    }
    expect(p.next).toBe(p.sections.length);
    expect(p.pieces.at(-1)!.x).toBeGreaterThan(395);
    expect(p.pieces.every(d => Math.hypot(d.x-site.x,d.z-site.z)>8)).toBe(true);
  });
  it.each(['openPlains','goldenBasin','desert'] as const)('finds a legal route on %s with cities and resources', kind => {
    const size = MAP_SIDE.small;
    const map = generateMap(49,{width:size,depth:size,kind,players:2});
    const w = new World(map,{seed:49,players:[...players,{...FORT_PLAYERS[2]!,neutral:true}]});
    setupSkirmish(w);
    w.player(0).age = 3;
    rich(w,0);
    const s = spanGreatWall(w,0,{x:size/2,z:size/2},0);
    expect(s.problem).toBe('');
    expect(s.route.at(-1)!.x-s.route[0]!.x).toBe(size);
    expect(s.plan.wallLength).toBeGreaterThanOrEqual(size);
  });
});
