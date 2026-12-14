// Tutorial setup and options (docs/TECH.md section 29): each lesson's match options, its setup on its map
// (troops, raiders, the walled town, the raid), determinism, and no Date or Math.random in the setup.

import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LAST_AGE } from '../src/data/ages';
import { MAP_SIDE } from '../src/data/maps';
import { NEUTRAL_COLOR, type PlayerInfo } from '../src/data/players';
import type { GameOptions } from '../src/game/Game';
import { setupSkirmish } from '../src/game/skirmish';
import { generateMap } from '../src/sim/map/generate';
import { setupObjectives } from '../src/sim/objectives';
import { objOf } from '../src/sim/objectives/state';
import { World } from '../src/sim/World';
import { setupTutorial, tutorialOptions, tutorialSetupOf, TUTORIALS } from '../src/tutorial';
import { TUTORIAL_SPECS } from '../src/tutorial/defs';

/** The match a tutorial's options build, as the game builds it (map, neutral side, start, extras). */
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

const dist = (ax: number, az: number, bx: number, bz: number): number => Math.hypot(ax - bx, az - bz);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('tutorial list and options', () => {
  it('lists 4 lessons in order with a name and a help line', () => {
    expect(TUTORIALS.map((t) => t.id)).toEqual(['command', 'build', 'conquer', 'defend']);
    for (const t of TUTORIALS) {
      expect(t.name.length).toBeGreaterThan(0);
      expect(t.help.length).toBeGreaterThan(10);
    }
  });

  it('builds options: a small map, the human Japan alone (no AI), the start age and the tutorial id', () => {
    for (const spec of TUTORIAL_SPECS) {
      const o = tutorialOptions(spec.id);
      expect(o.mode).toBe('skirmish');
      expect(o.tutorial).toBe(spec.id);
      expect(o.seed).toBe(spec.match.seed);
      expect(o.rules!.size).toBe('small');
      expect(o.rules!.map).toBe(spec.match.map);
      expect(o.rules!.startAge).toBe(spec.match.startAge);
      expect(o.rules!.lastAge).toBe(LAST_AGE);
      expect(o.rules!.relicVictory).toBe(false);
      expect(o.players).toHaveLength(1);
      expect(o.players![0]).toMatchObject({ id: 0, nation: 'japan', isHuman: true });
      expect(o.debug).toBe(false);
    }
    expect(tutorialOptions('build', true).debug).toBe(true);
    expect(new Set(TUTORIAL_SPECS.map((s) => s.match.map)).size).toBe(4);
  });

  it('refuses an unknown tutorial', () => {
    expect(() => tutorialOptions('nope')).toThrow();
  });
});

describe('tutorial setups', () => {
  it('Command: troops before the Town Hall and a raider band camped out of bow range', () => {
    const world = tutorialWorld(tutorialOptions('command'));
    const s = tutorialSetupOf(world)!;
    expect(s.id).toBe('command');
    const hall = world.getBuilding(s.hall)!;
    expect(s.troops.length).toBe(4);
    for (const id of s.troops) expect(world.getSquad(id)!.owner).toBe(0);
    expect(s.enemies.length).toBe(2);
    for (const id of s.enemies) {
      const sq = world.getSquad(id)!;
      expect(sq.owner).toBe(s.neutral);
      expect(sq.stance).toBe('defensive');
    }
    const camp = dist(s.enemyX, s.enemyZ, hall.x, hall.z);
    expect(camp).toBeGreaterThan(100);
    expect(camp).toBeLessThan(160);
    expect(s.enemySoldiers).toBeGreaterThan(0);
    // No raider waves or gold rushes during a lesson.
    expect(objOf(world).nextRaid).toBe(Infinity);
    expect(objOf(world).nextRush).toBe(Infinity);
  });

  it('Build: a woodcutter spot by the forest and a deposit for the mine near the hall', () => {
    const world = tutorialWorld(tutorialOptions('build'));
    const s = tutorialSetupOf(world)!;
    const hall = world.getBuilding(s.hall)!;
    expect(Number.isFinite(s.woodX)).toBe(true);
    expect(Number.isFinite(s.mineX)).toBe(true);
    expect(dist(s.woodX, s.woodZ, hall.x, hall.z)).toBeLessThan(85);
    expect(dist(s.mineX, s.mineZ, hall.x, hall.z)).toBeLessThan(90);
    expect(s.troops).toEqual([]);
    expect(world.player(0).age).toBe(1);
  });

  it('Conquer: an army with a general and siege engines, and a small walled neutral town nearby', () => {
    const world = tutorialWorld(tutorialOptions('conquer'));
    const s = tutorialSetupOf(world)!;
    const hall = world.getBuilding(s.hall)!;
    expect(world.player(0).age).toBe(2);
    expect(s.general).toBeGreaterThan(0);
    expect(world.getSquad(s.general)!.type.special).toBe('general');
    expect(s.siege.length).toBeGreaterThanOrEqual(2);
    for (const id of s.siege) expect(world.getSquad(id)!.type.line).toBe('siege');
    expect(s.troops.length).toBeGreaterThanOrEqual(8);
    const town = world.getCity(s.town)!;
    expect(town.owner).toBe(s.neutral);
    expect(town.capital).toBe(false);
    const d = dist(town.x, town.z, hall.x, hall.z);
    expect(d).toBeGreaterThanOrEqual(140);
    expect(d).toBeLessThanOrEqual(220);
    expect(town.fortLayout).toBe('tight');
    const pieces = world.buildings.filter((b) => b.city === town.id && b.fort !== null);
    expect(pieces.some((b) => b.type === 'gate')).toBe(true);
    expect(pieces.every((b) => b.state === 'done')).toBe(true);
    // An old town: nobody mans the towers, and the walls, gates and hall start worn.
    expect(pieces.some((b) => b.type === 'tower')).toBe(false);
    for (const b of pieces) expect(b.integrity).toBeLessThan(b.maxIntegrity * 0.5);
    const th = world.getBuilding(town.townHall)!;
    expect(th.integrity).toBeLessThan(th.maxIntegrity * 0.5);
    expect(world.buildings.filter((b) => b.city === town.id && b.fort === null).length).toBeGreaterThanOrEqual(3);
    const garrison = world.squads.filter((q) => q.owner === s.neutral && dist(q.anchor.x, q.anchor.z, town.x, town.z) < 30);
    expect(garrison.length).toBeGreaterThanOrEqual(2);
  });

  it('Defend: more citizens, defenders, stock for walls and a raid waiting out of sight', () => {
    const world = tutorialWorld(tutorialOptions('defend'));
    const s = tutorialSetupOf(world)!;
    const hall = world.getBuilding(s.hall)!;
    expect(world.player(0).age).toBe(3);
    const citizens = world.squads.filter((q) => q.owner === 0 && q.type.role === 'citizen');
    expect(citizens.length).toBe(10);
    expect(s.troops.length).toBe(4);
    expect(world.player(0).resources.stone).toBeGreaterThanOrEqual(3000);
    expect(s.enemies.length).toBe(6);
    for (const id of s.enemies) {
      expect(world.getSquad(id)!.owner).toBe(s.neutral);
      expect(world.getSquad(id)!.stance).toBe('standGround');
    }
    expect(s.enemies.some((id) => world.getSquad(id)!.type.gun === 'ram')).toBe(true);
    expect(dist(s.enemyX, s.enemyZ, hall.x, hall.z)).toBeGreaterThan(150);
  });

  it('is deterministic: the same options give the same setup', () => {
    for (const id of ['command', 'conquer', 'defend']) {
      const a = tutorialWorld(tutorialOptions(id));
      const b = tutorialWorld(tutorialOptions(id));
      const pick = (w: World): unknown => ({
        setup: tutorialSetupOf(w),
        squads: w.squads.map((q) => [q.id, q.type.id, q.owner, q.anchor.x, q.anchor.z]),
        buildings: w.buildings.map((q) => [q.id, q.type, q.owner, q.x, q.z, q.state]),
      });
      expect(pick(a)).toEqual(pick(b));
    }
  });

  it('uses no Date or Math.random', () => {
    const options = TUTORIAL_SPECS.map((s) => tutorialOptions(s.id));
    // Build the maps first (outside the check), then run only the tutorial setup under the spies.
    const worlds = options.map((o) => {
      const rules = o.rules!;
      const side = MAP_SIDE[rules.size];
      const map = generateMap(o.seed, { width: side, depth: side, kind: rules.map, players: 1 });
      const players: PlayerInfo[] = [...o.players!, { id: 1, name: 'Neutral', nation: 'england', color: NEUTRAL_COLOR, isHuman: false, neutral: true }];
      const w = new World(map, { players, seed: o.seed, rules });
      setupSkirmish(w);
      setupObjectives(w);
      return w;
    });
    const random = vi.spyOn(Math, 'random').mockImplementation(() => {
      throw new Error('Math.random in setupTutorial');
    });
    const now = vi.spyOn(Date, 'now').mockImplementation(() => {
      throw new Error('Date.now in setupTutorial');
    });
    worlds.forEach((w, i) => setupTutorial(w, options[i]!.tutorial!));
    expect(random).not.toHaveBeenCalled();
    expect(now).not.toHaveBeenCalled();
    for (const w of worlds) expect(tutorialSetupOf(w)).not.toBeNull();
    // Nor in the source of the setup and its searches.
    for (const file of ['setup.ts', 'places.ts', 'defs.ts']) {
      const src = readFileSync(new URL(`../src/tutorial/${file}`, import.meta.url), 'utf8');
      expect(src).not.toMatch(/Math\.random|\bDate\b|performance\.now/);
    }
  });

  it('ignores an unknown id and a second call', () => {
    const world = tutorialWorld(tutorialOptions('command'));
    const squads = world.squads.length;
    setupTutorial(world, 'command');
    setupTutorial(world, 'nope');
    expect(world.squads.length).toBe(squads);
  });
});
