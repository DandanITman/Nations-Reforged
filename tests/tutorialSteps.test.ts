// Tutorial steps (docs/TECH.md section 29): every step of each lesson completes on a scripted sequence of
// commands (issued like the UI's), selection changes and camera moves; the runner's Next, Skip, chaining,
// the scripted raid's orders, and a saved match resuming at the right step.

import { describe, expect, it } from 'vitest';
import { MAP_SIDE } from '../src/data/maps';
import { NEUTRAL_COLOR, type PlayerInfo } from '../src/data/players';
import type { GameOptions } from '../src/game/Game';
import { setupSkirmish } from '../src/game/skirmish';
import { Selection } from '../src/input/Selection';
import { flipCity } from '../src/sim/capture';
import { checkPlacement } from '../src/sim/cities';
import { civilTypeId } from '../src/sim/economy';
import { generateMap } from '../src/sim/map/generate';
import { setupObjectives } from '../src/sim/objectives';
import { razeBuilding } from '../src/sim/structures';
import type { Building, Command } from '../src/sim/types';
import { World } from '../src/sim/World';
import { setupTutorial, tutorialOptions, tutorialSetupOf, TutorialRun, type TutorialSetup } from '../src/tutorial';
import { RESUME_AFTER } from '../src/tutorial/run';

/** The match a tutorial's options build, as the game builds it. */
function tutorialWorld(options: GameOptions): World {
  const rules = options.rules!;
  const lobby = options.players!;
  const side = MAP_SIDE[rules.size];
  const map = generateMap(options.seed, { width: side, depth: side, kind: rules.map, players: lobby.length });
  const players: PlayerInfo[] = [...lobby, { id: lobby.length, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true }];
  const world = new World(map, { players, seed: options.seed, rules });
  world.recorder = [];
  setupSkirmish(world);
  setupObjectives(world);
  setupTutorial(world, options.tutorial!);
  return world;
}

interface Harness {
  world: World;
  s: TutorialSetup;
  hall: Building;
  selection: Selection;
  view: { target: { x: number; z: number } };
  run: TutorialRun;
  /** Scripted orders the run issued. */
  issued: Command[];
  /** Step the sim `seconds` (the run checks 5 times a second); stops early when `until` holds. */
  tick(seconds: number, until?: () => boolean): void;
  issue(cmd: Command): void;
}

function harness(id: string, world = tutorialWorld(tutorialOptions(id))): Harness {
  const s = tutorialSetupOf(world)!;
  const hall = world.getBuilding(s.hall)!;
  const selection = new Selection();
  const view = { target: { x: hall.x, z: hall.z } };
  const issued: Command[] = [];
  const run = TutorialRun.create(id, {
    world,
    selection,
    player: 0,
    view,
    issue: (cmd) => {
      issued.push(cmd);
      world.issue(cmd);
    },
  })!;
  return {
    world,
    s,
    hall,
    selection,
    view,
    run,
    issued,
    issue: (cmd) => world.issue(cmd),
    tick(seconds, until) {
      const ticks = Math.round(seconds * 20);
      for (let t = 1; t <= ticks; t++) {
        world.step();
        if (t % 4 === 0 || t === ticks) run.update();
        if (until?.()) return;
      }
    },
  };
}

const ahead = (h: Harness, m: number): { x: number; z: number } => ({
  x: h.hall.x + Math.sin(h.hall.rot) * (h.hall.d / 2 + m),
  z: h.hall.z + Math.cos(h.hall.rot) * (h.hall.d / 2 + m),
});

const move = (ids: number[], target: { x: number; z: number }, frontage: number | null = null): Command => ({
  kind: 'move',
  squadIds: ids,
  target,
  facing: frontage !== null ? 0 : null,
  frontage,
});

describe('Command', () => {
  it('completes every step on a scripted sequence', () => {
    const h = harness('command');
    const { run, s } = h;
    expect(run.stepIndex).toBe(0);
    // The welcome card waits for Next.
    h.tick(1);
    expect(run.stepIndex).toBe(0);
    run.next();
    expect(run.stepIndex).toBe(1);
    // Camera.
    h.tick(0.2);
    expect(run.stepIndex).toBe(1);
    h.view.target.x += 25;
    run.update();
    expect(run.stepIndex).toBe(2);
    // Select: a citizen is not a squad of soldiers.
    const citizen = h.world.squads.find((q) => q.owner === 0 && q.type.role === 'citizen')!;
    h.selection.select([citizen.id]);
    run.update();
    expect(run.stepIndex).toBe(2);
    h.selection.select(s.troops);
    run.update();
    expect(run.stepIndex).toBe(3);
    // Move, line.
    h.issue(move(s.troops, ahead(h, 34)));
    h.tick(0.2);
    expect(run.stepIndex).toBe(4);
    h.issue(move(s.troops, ahead(h, 44), 50));
    h.tick(0.2);
    expect(run.stepIndex).toBe(5);
    // Attack the raiders, then beat them.
    h.issue({ kind: 'attack', squadIds: s.troops.slice(0, 2), target: s.enemies[0]! });
    h.issue({ kind: 'attack', squadIds: s.troops.slice(2), target: s.enemies[1]! });
    h.tick(0.2);
    expect(run.stepIndex).toBe(6);
    expect(run.note()).toMatch(/^Raiders left: \d+$/);
    h.tick(300, () => run.stepIndex >= 7);
    expect(run.stepIndex).toBe(7);
    for (const id of s.enemies) {
      const sq = h.world.getSquad(id);
      expect(sq === undefined || sq.destroyed || sq.retreating).toBe(true);
    }
    // Stance.
    h.issue({ kind: 'setStance', squadIds: [s.troops[0]!], stance: 'standGround' });
    h.tick(0.2);
    expect(run.finished).toBe(true);
    expect(run.current).toBeNull();
  });

  it('one right drag completes move and line at once', () => {
    const h = harness('command');
    h.run.next();
    h.view.target.z += 30;
    h.selection.select(h.s.troops);
    h.run.update();
    expect(h.run.stepIndex).toBe(3);
    h.issue(move(h.s.troops, ahead(h, 40), 50));
    h.tick(0.2);
    expect(h.run.stepIndex).toBe(5);
  });

  it('counts a move made while an earlier card showed', () => {
    const h = harness('command');
    h.run.next();
    h.issue(move(h.s.troops, ahead(h, 34)));
    h.tick(0.5);
    expect(h.run.stepIndex).toBe(1);
    h.view.target.x -= 30;
    h.selection.select(h.s.troops);
    h.run.update();
    // Camera, select, then move from the record.
    expect(h.run.stepIndex).toBe(4);
  });

  it('Next works only on read-only steps; Skip stops the run', () => {
    const h = harness('command');
    h.run.next();
    expect(h.run.stepIndex).toBe(1);
    h.run.next();
    expect(h.run.stepIndex).toBe(1);
    h.run.skip();
    expect(h.run.skipped).toBe(true);
    expect(h.run.current).toBeNull();
    h.view.target.x += 50;
    expect(h.run.update()).toBe(0);
    expect(h.run.stepIndex).toBe(1);
  });

  it('a resumed save catches up from the record and the world', () => {
    const h = harness('command');
    h.run.next();
    h.view.target.x += 25;
    h.selection.select(h.s.troops);
    h.run.update();
    h.issue(move(h.s.troops, ahead(h, 34)));
    h.tick(0.2);
    h.issue(move(h.s.troops, ahead(h, 44), 50));
    h.tick(RESUME_AFTER + 1);
    expect(h.run.stepIndex).toBe(5);
    // A new run on the same world: the camera and selection steps pass, the record replays the rest.
    const again = harness('command', h.world);
    again.run.update();
    expect(again.run.stepIndex).toBe(5);
  });

  it('does not issue scripted orders while a save replays', () => {
    const h = harness('defend');
    h.world.replaying = true;
    h.run.ctx.issue({ kind: 'stop', squadIds: h.s.enemies });
    expect(h.issued).toEqual([]);
    h.world.replaying = false;
    h.run.ctx.issue({ kind: 'stop', squadIds: h.s.enemies });
    expect(h.issued).toHaveLength(1);
  });
});

describe('Build', () => {
  it('completes every step on a scripted sequence', () => {
    const h = harness('build');
    const { run, s, world, hall } = h;
    run.next();
    expect(run.stepIndex).toBe(1);
    const citizens = world.squads.filter((q) => q.owner === 0 && q.type.role === 'citizen').map((q) => q.id);
    h.selection.select(citizens.slice(0, 3));
    run.update();
    expect(run.stepIndex).toBe(2);
    // Auto Farms.
    h.issue({ kind: 'autoFarms', player: 0, city: s.capital });
    h.tick(0.2);
    expect(run.stepIndex).toBe(3);
    // A woodcutter camp and a mine on the spots the lesson points at.
    const toHall = (x: number, z: number): number => Math.atan2(hall.x - x, hall.z - z);
    h.issue({ kind: 'build', player: 0, squadIds: citizens.slice(0, 2), building: 'woodcutter', x: s.woodX, z: s.woodZ, rot: toHall(s.woodX, s.woodZ) });
    h.tick(0.2);
    expect(run.stepIndex).toBe(4);
    h.issue({ kind: 'build', player: 0, squadIds: citizens.slice(2, 4), building: 'mine', x: s.mineX, z: s.mineZ, rot: toHall(s.mineX, s.mineZ) });
    h.tick(0.2);
    expect(run.stepIndex).toBe(5);
    // Citizens on repeat.
    const citizenType = civilTypeId('japan', 'citizen');
    h.issue({ kind: 'setRepeat', player: 0, building: hall.id, typeId: citizenType });
    h.tick(0.2);
    expect(run.stepIndex).toBe(6);
    h.issue({ kind: 'setRepeat', player: 0, building: hall.id, typeId: null });
    // A Library by the hall.
    let lib: { x: number; z: number; rot: number } | null = null;
    for (let r = 22; r <= 50 && lib === null; r += 4) {
      for (let k = 0; k < 16 && lib === null; k++) {
        const a = (k / 16) * Math.PI * 2;
        const x = hall.x + Math.sin(a) * r;
        const z = hall.z + Math.cos(a) * r;
        if (checkPlacement(world, 0, 'library', x, z, toHall(x, z)).ok) lib = { x, z, rot: toHall(x, z) };
      }
    }
    expect(lib).not.toBeNull();
    h.issue({ kind: 'build', player: 0, squadIds: citizens.slice(4, 6), building: 'library', x: lib!.x, z: lib!.z, rot: lib!.rot });
    h.tick(0.2);
    expect(run.stepIndex).toBe(7);
    // The next age: researched at the Town Hall (play-test round 10), not the Library.
    const library = (): Building | undefined => world.buildings.find((b) => b.owner === 0 && b.type === 'library');
    h.tick(240, () => library()?.state === 'done');
    expect(library()!.state).toBe('done');
    expect(run.stepIndex).toBe(7);
    h.issue({ kind: 'research', player: 0, building: library()!.id, tech: 'age' });
    h.tick(0.2);
    expect(run.stepIndex).toBe(7);
    world.player(0).resources.food += 1000;
    world.player(0).resources.wealth += 1000;
    h.issue({ kind: 'research', player: 0, building: hall.id, tech: 'age' });
    h.tick(0.2);
    expect(run.stepIndex).toBe(8);
    // The governor panel.
    h.selection.ui.setGovernor(true);
    run.update();
    expect(run.finished).toBe(true);
  });
});

describe('Conquer', () => {
  /** Make the army and give Conquer City on the town. */
  function ordered(): Harness {
    const h = harness('conquer');
    h.run.next();
    h.issue({ kind: 'createArmy', player: 0, squadIds: h.s.troops.slice() });
    h.tick(0.2);
    // The army holds the general and the siege engines: both army steps at once.
    expect(h.run.stepIndex).toBe(3);
    const army = h.world.armies.find((a) => a.owner === 0)!;
    expect(army.squads).toContain(h.s.general);
    h.issue({ kind: 'armyOrder', player: 0, army: army.id, order: { kind: 'conquer', city: h.s.town } });
    h.tick(0.2);
    expect(h.run.stepIndex).toBe(4);
    return h;
  }

  it('asks for the siege engines when the army was made without them', () => {
    const h = harness('conquer');
    h.run.next();
    const foot = h.s.troops.filter((id) => !h.s.siege.includes(id));
    h.issue({ kind: 'createArmy', player: 0, squadIds: foot });
    h.tick(0.2);
    expect(h.run.stepIndex).toBe(2);
    const army = h.world.armies.find((a) => a.owner === 0)!;
    h.issue({ kind: 'armyAdd', player: 0, army: army.id, squadIds: h.s.siege.slice() });
    h.tick(0.2);
    expect(h.run.stepIndex).toBe(3);
  });

  it('the army leaves the town alone until it is ordered', () => {
    // The bolt thrower stands in range of the old walls: idle, it must not start the breach on its own.
    const h = harness('conquer');
    const town = h.world.getCity(h.s.town)!;
    const pieces = h.world.buildings.filter((b) => b.city === town.id && b.fort !== null);
    const before = pieces.map((b) => b.integrity);
    h.run.next();
    h.tick(60);
    expect(pieces.map((b) => b.integrity)).toEqual(before);
    expect(h.run.stepIndex).toBe(1);
  });

  it('the breach and capture steps read the town', () => {
    const h = ordered();
    const town = h.world.getCity(h.s.town)!;
    const gate = h.world.buildings.find((b) => b.city === town.id && b.type === 'gate')!;
    razeBuilding(h.world, gate);
    h.run.update();
    expect(h.run.stepIndex).toBe(5);
    flipCity(h.world, town, 0);
    h.run.update();
    expect(h.run.finished).toBe(true);
  });

  it('the army breaches the town and takes it', () => {
    const h = ordered();
    h.tick(900, () => h.run.finished);
    expect(h.run.finished).toBe(true);
    expect(h.world.getCity(h.s.town)!.owner).toBe(0);
    expect(h.world.buildings.some((b) => b.city === h.s.town && b.fort !== null && b.state === 'razed')).toBe(true);
  });
});

describe('Defend', () => {
  it('completes every step on a scripted sequence; the raid storms the trapped gate and goes home', () => {
    const h = harness('defend');
    const { run, s, world } = h;
    run.next();
    // Fortify.
    h.issue({ kind: 'fortify', player: 0, city: s.capital, layout: 'tight' });
    h.tick(0.2);
    expect(run.stepIndex).toBe(2);
    // Citizens build a gate.
    const gate = (): Building | undefined => world.buildings.find((b) => b.owner === 0 && b.type === 'gate' && b.state === 'done');
    h.tick(300, () => run.stepIndex >= 3);
    expect(run.stepIndex).toBe(3);
    const g = gate()!;
    // The raid waits until the trap is on.
    h.tick(2);
    expect(h.issued).toEqual([]);
    h.issue({ kind: 'placeTrap', player: 0, trap: 'hot_oil', x: g.x, z: g.z, host: g.id });
    h.tick(0.2);
    expect(run.stepIndex).toBe(4);
    expect(h.issued.some((c) => c.kind === 'setStance' && c.stance === 'aggressive')).toBe(true);
    const storm = h.issued.find((c) => c.kind === 'attackBuilding');
    expect(storm).toBeDefined();
    expect(storm!.kind === 'attackBuilding' && storm!.target).toBe(g.id);
    // The raid arrives.
    h.tick(300, () => run.stepIndex >= 5);
    expect(run.stepIndex).toBe(5);
    // Ring the bell, then an army with Defend City.
    h.issue({ kind: 'ringBell', player: 0, city: s.capital, on: true });
    h.tick(0.2);
    expect(run.stepIndex).toBe(6);
    h.issue({ kind: 'createArmy', player: 0, squadIds: s.troops.slice() });
    h.tick(0.2);
    const army = world.armies.find((a) => a.owner === 0)!;
    h.issue({ kind: 'armyOrder', player: 0, army: army.id, order: { kind: 'defendCity', city: s.capital } });
    h.tick(0.2);
    expect(run.stepIndex).toBe(7);
    expect(run.note()).toMatch(/^Raiders left: \d+ of \d+$/);
    // Hold until the raid is beaten; its survivors go home.
    h.tick(400, () => run.finished);
    expect(run.finished).toBe(true);
    const survivors = s.enemies.filter((id) => world.getSquad(id)?.destroyed === false);
    if (survivors.length > 0) {
      const moves = h.issued.filter((c) => c.kind === 'move');
      const last = moves[moves.length - 1]!;
      expect(last.kind === 'move' && Math.hypot(last.target.x - s.enemyX, last.target.z - s.enemyZ)).toBeLessThan(1);
    }
    expect(world.player(0).defeated).toBe(false);
  });
});
