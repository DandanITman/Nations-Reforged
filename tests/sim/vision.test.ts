// Vision and fog of war (docs/TECH.md section 24.5): sight around squads and buildings, explored
// memory, scouts, the height bonus, allied vision, buildings seen before, versions, the staggered
// schedule, signal reveals, the neutral side and determinism.

import { describe, expect, it } from 'vitest';
import { BUILDINGS, type BuildingTypeId } from '../../src/data/buildings';
import type { PlayerInfo } from '../../src/data/players';
import { VISION_PERIOD } from '../../src/data/vision';
import type { MapData } from '../../src/sim/map/types';
import { structureDefaults } from '../../src/sim/structures';
import type { Building, Squad } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';
import { shapedMap } from './fortsHelpers';
import { flatMap, PLAYERS } from './helpers';

function makeWorld(players: PlayerInfo[] = PLAYERS, map: MapData = flatMap(400)): World {
  return new World(map, { players, seed: 7 });
}

/** Vision only: advance the clock one tick at a time. */
function tick(w: World, n = 1): void {
  for (let i = 0; i < n; i++) {
    w.events.trim(w.tick);
    w.vision.update(w, SIM_DT);
    w.tick++;
    w.time += SIM_DT;
  }
}

/** Ticks until every player has been rebuilt at least once since now. */
const PERIOD_TICKS = Math.ceil(VISION_PERIOD / SIM_DT) + 1;

function moveSquad(sq: Squad, x: number, z: number): void {
  const dx = x - sq.anchor.x;
  const dz = z - sq.anchor.z;
  sq.anchor.x = x;
  sq.anchor.z = z;
  for (const so of sq.soldiers) {
    so.pos.x += dx;
    so.pos.z += dz;
  }
}

function addBuilding(w: World, type: BuildingTypeId, owner: number, x: number, z: number, state: Building['state'] = 'done'): Building {
  const def = BUILDINGS[type];
  const b: Building = {
    id: w.newBuildingId(),
    type,
    owner,
    city: -1,
    x,
    z,
    rot: 0,
    state,
    progress: state === 'done' ? def.buildTime : 0,
    integrity: def.integrity,
    maxIntegrity: def.integrity,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
    ...structureDefaults(type),
  };
  w.addBuilding(b);
  return b;
}

describe('vision', () => {
  it('own squads see around them and enemies outside their sight are hidden', () => {
    const w = makeWorld();
    const a = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 100 }, 0);
    const near = w.spawnSquad(1, 'en_billman', { x: 100, z: 130 }, Math.PI);
    const far = w.spawnSquad(1, 'en_billman', { x: 300, z: 300 }, Math.PI);
    tick(w);
    expect(w.vision.visible(0, 100, 100)).toBe(true);
    expect(w.vision.visible(0, 130, 100)).toBe(true);
    expect(w.vision.visible(0, 100, 165)).toBe(false);
    expect(w.vision.visible(0, 300, 300)).toBe(false);
    expect(w.vision.squadVisible(0, a)).toBe(true);
    expect(w.vision.squadVisible(0, near)).toBe(true);
    expect(w.vision.squadVisible(0, far)).toBe(false);
    // B sees A from its near squad, and its own far squad always.
    expect(w.vision.squadVisible(1, a)).toBe(true);
    expect(w.vision.squadVisible(1, far)).toBe(true);
    // Off the map is never visible.
    expect(w.vision.visible(0, -10, 100)).toBe(false);
    const grid = w.vision.visibleGrid(0)!;
    expect(grid.length).toBe(w.vision.cols * w.vision.rows);
    const i = Math.floor(100 / w.vision.cell) * w.vision.cols + Math.floor(100 / w.vision.cell);
    expect(grid[i]).toBeGreaterThan(0);
  });

  it('counts overlapping sight sources per cell', () => {
    const w = makeWorld();
    w.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 100 }, 0);
    w.spawnSquad(0, 'jp_yari_ashigaru', { x: 110, z: 100 }, 0);
    tick(w);
    const grid = w.vision.visibleGrid(0)!;
    const c = w.vision.cell;
    expect(grid[Math.floor(100 / c) * w.vision.cols + Math.floor(105 / c)]).toBe(2);
  });

  it('explored ground stays explored after the units leave', () => {
    const w = makeWorld();
    const a = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 100 }, 0);
    tick(w);
    expect(w.vision.explored(0, 100, 100)).toBe(true);
    expect(w.vision.explored(0, 300, 300)).toBe(false);
    moveSquad(a, 300, 300);
    tick(w, PERIOD_TICKS);
    expect(w.vision.visible(0, 100, 100)).toBe(false);
    expect(w.vision.explored(0, 100, 100)).toBe(true);
    expect(w.vision.visible(0, 300, 300)).toBe(true);
    expect(w.vision.explored(0, 300, 300)).toBe(true);
    expect(w.vision.exploredGrid(0)![Math.floor(100 / 4) * w.vision.cols + Math.floor(100 / 4)]).toBe(1);
  });

  it('scouts see further than infantry, generals and cavalry further than foot', () => {
    const w = makeWorld();
    w.spawnSquad(0, 'jp_scout', { x: 100, z: 100 }, 0);
    w.spawnSquad(1, 'en_billman', { x: 300, z: 100 }, 0);
    tick(w);
    expect(w.vision.visible(0, 170, 100)).toBe(true);
    expect(w.vision.visible(1, 370, 100)).toBe(false);
    expect(w.vision.visible(1, 340, 100)).toBe(true);
    const w2 = makeWorld();
    w2.spawnSquad(0, 'jp_taisho', { x: 100, z: 100 }, 0);
    w2.spawnSquad(1, 'en_knight', { x: 300, z: 100 }, 0);
    w2.spawnSquad(1, 'en_billman', { x: 300, z: 300 }, 0);
    tick(w2);
    expect(w2.vision.visible(0, 156, 100)).toBe(true);
    expect(w2.vision.visible(1, 352, 100)).toBe(true);
    expect(w2.vision.visible(1, 352, 300)).toBe(false);
  });

  it('high ground adds sight, capped', () => {
    // A 25 m hill around (100, 100) on 5 m ground.
    const map = shapedMap(400, (x, z) => 5 + 25 * Math.max(0, 1 - Math.hypot(x - 100, z - 100) / 60));
    const w = makeWorld(PLAYERS, map);
    w.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 100 }, 0);
    w.spawnSquad(1, 'en_billman', { x: 300, z: 300 }, 0);
    tick(w);
    expect(w.vision.visible(0, 164, 100)).toBe(true);
    expect(w.vision.visible(0, 100, 36)).toBe(true);
    expect(w.vision.visible(0, 185, 100)).toBe(false);
    // The same squad on the plain sees only its base sight.
    expect(w.vision.visible(1, 364, 300)).toBe(false);
    expect(w.vision.visible(1, 340, 300)).toBe(true);
  });

  it('allies share vision and explored ground; enemies do not', () => {
    const players: PlayerInfo[] = [
      { ...PLAYERS[0]!, team: 1 },
      { ...PLAYERS[1]!, team: 2 },
      { id: 2, name: 'C', nation: 'egypt', color: 0xe0b81f, isHuman: false, team: 1 },
    ];
    const w = makeWorld(players);
    w.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 100 }, 0);
    const c = w.spawnSquad(2, 'eg_fatimid_spear', { x: 300, z: 300 }, 0);
    const b = w.spawnSquad(1, 'en_billman', { x: 300, z: 320 }, 0);
    const bFar = w.spawnSquad(1, 'en_billman', { x: 300, z: 100 }, 0);
    tick(w);
    expect(w.vision.visible(0, 300, 300)).toBe(true);
    expect(w.vision.visible(2, 100, 100)).toBe(true);
    expect(w.vision.explored(0, 300, 300)).toBe(true);
    expect(w.vision.squadVisible(0, c)).toBe(true);
    expect(w.vision.squadVisible(0, b)).toBe(true);
    expect(w.vision.squadVisible(0, bFar)).toBe(false);
    expect(w.vision.visible(1, 100, 100)).toBe(false);
  });

  it('own buildings see by type; enemy buildings stay seen once found', () => {
    const w = makeWorld();
    addBuilding(w, 'town_hall', 0, 100, 100);
    addBuilding(w, 'farm', 0, 100, 300, 'site');
    const enemy = addBuilding(w, 'barracks', 1, 300, 300);
    const scout = w.spawnSquad(0, 'jp_scout', { x: 300, z: 240 }, 0);
    tick(w);
    expect(w.vision.visible(0, 160, 100)).toBe(true);
    expect(w.vision.visible(0, 185, 100)).toBe(false);
    // A site sees nothing yet.
    expect(w.vision.visible(0, 100, 330)).toBe(false);
    expect(w.vision.buildingInSight(0, enemy)).toBe(true);
    expect(w.vision.buildingSeen(0, enemy)).toBe(true);
    moveSquad(scout, 60, 300);
    tick(w, PERIOD_TICKS);
    expect(w.vision.buildingInSight(0, enemy)).toBe(false);
    expect(w.vision.buildingSeen(0, enemy)).toBe(true);
    // Placed later in the fog: never seen.
    const later = addBuilding(w, 'stable', 1, 320, 340);
    tick(w, PERIOD_TICKS);
    expect(w.vision.buildingSeen(0, later)).toBe(false);
    // Own buildings are always seen.
    expect(w.vision.buildingSeen(1, later)).toBe(true);
  });

  it('watch forts see furthest, towers further than plain buildings', () => {
    const w = makeWorld();
    addBuilding(w, 'watch_fort', 0, 100, 100);
    addBuilding(w, 'library', 0, 300, 300);
    tick(w);
    expect(w.vision.visible(0, 215, 100)).toBe(true);
    expect(w.vision.visible(0, 345, 300)).toBe(false);
    expect(w.vision.visible(0, 330, 300)).toBe(true);
  });

  it('held objectives give their sight to the holder', () => {
    const w = makeWorld();
    w.addObjective({
      id: w.newObjectiveId(),
      kind: 'signalTower',
      x: 200,
      z: 200,
      region: -1,
      owner: 1,
      building: -1,
      city: -1,
      capture: 0,
      capturer: -1,
      sight: 140,
      used: false,
      timer: 0,
      unit: '',
      reward: null,
      questBy: -1,
      questLeft: 0,
    });
    tick(w);
    expect(w.vision.visible(1, 320, 200)).toBe(true);
    expect(w.vision.visible(0, 200, 200)).toBe(false);
  });

  it('a vision wonder widens every unit and building sight', () => {
    const w = makeWorld();
    w.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 100 }, 0);
    tick(w);
    expect(w.vision.visible(0, 157, 100)).toBe(false);
    const wonder = addBuilding(w, 'wonder', 0, 340, 340);
    wonder.variant = 'lighthouse';
    tick(w, PERIOD_TICKS);
    expect(w.vision.visible(0, 157, 100)).toBe(true);
  });

  it('the version bumps only when what is seen changes', () => {
    const w = makeWorld();
    const a = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 100, z: 100 }, 0);
    expect(w.vision.version(0)).toBe(0);
    // The grids exist from the start, dark until the first tick.
    expect(w.vision.visibleGrid(0)).not.toBeNull();
    expect(w.vision.visible(0, 100, 100)).toBe(false);
    tick(w);
    expect(w.vision.visible(0, 100, 100)).toBe(true);
    const v1 = w.vision.version(0);
    expect(v1).toBeGreaterThan(0);
    tick(w, 40);
    expect(w.vision.version(0)).toBe(v1);
    moveSquad(a, 200, 200);
    tick(w, PERIOD_TICKS);
    expect(w.vision.version(0)).toBeGreaterThan(v1);
    const v2 = w.vision.version(0);
    tick(w, 40);
    expect(w.vision.version(0)).toBe(v2);
  });

  it('players rebuild on their own staggered schedule', () => {
    const w = makeWorld();
    const a = w.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 100 }, 0);
    const b = w.spawnSquad(1, 'en_billman', { x: 60, z: 300 }, 0);
    const bumps: [number[], number[]] = [[], []];
    const last = [0, 0];
    for (let t = 0; t < 41; t++) {
      // Both squads walk a full cell every tick, so every rebuild changes the grid.
      moveSquad(a, 60 + t * 4, 100);
      moveSquad(b, 60 + t * 4, 300);
      tick(w);
      for (let p = 0; p < 2; p++) {
        const v = w.vision.version(p);
        if (v !== last[p]) bumps[p]!.push(t);
        last[p] = v;
      }
    }
    const period = Math.round(VISION_PERIOD / SIM_DT);
    for (const list of bumps) {
      expect(list[0]).toBe(0);
      for (let k = 2; k < list.length; k++) expect(list[k]! - list[k - 1]!).toBe(period);
    }
    const later0 = bumps[0].slice(1);
    for (const t of bumps[1].slice(1)) expect(later0).not.toContain(t);
  });

  it('a signal chain alarm reveals around the spotted enemy for a while', () => {
    const w = makeWorld();
    w.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 60 }, 0);
    tick(w);
    expect(w.vision.visible(0, 300, 300)).toBe(false);
    w.events.push({ kind: 'signal', owner: 0, chain: 1, x: 300, z: 300 }, w.tick);
    tick(w, PERIOD_TICKS);
    expect(w.vision.visible(0, 300, 300)).toBe(true);
    expect(w.vision.visible(1, 300, 300)).toBe(false);
    tick(w, Math.round(9 / SIM_DT));
    expect(w.vision.visible(0, 300, 300)).toBe(false);
    expect(w.vision.explored(0, 300, 300)).toBe(true);
    // A reveal from another module works the same way.
    w.vision.reveal(1, 100, 300, 30, 1);
    tick(w, PERIOD_TICKS);
    expect(w.vision.visible(1, 100, 300)).toBe(true);
  });

  it('the neutral side has no fog and gives no vision to players', () => {
    const players: PlayerInfo[] = [...PLAYERS, { id: 2, name: 'Neutral', nation: 'england', color: 0x8a8a7a, isHuman: false, neutral: true }];
    const w = makeWorld(players);
    const n = w.spawnSquad(2, 'en_billman', { x: 300, z: 300 }, 0);
    w.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 60 }, 0);
    tick(w);
    expect(w.vision.visible(2, 60, 60)).toBe(true);
    expect(w.vision.visibleGrid(2)).toBeNull();
    expect(w.vision.exploredGrid(2)).toBeNull();
    expect(w.vision.visible(0, 300, 300)).toBe(false);
    expect(w.vision.squadVisible(0, n)).toBe(false);
    w.vision.revealAll = true;
    expect(w.vision.squadVisible(0, n)).toBe(true);
    expect(w.vision.visibleGrid(0)).toBeNull();
  });

  it('signals of the neutral side are not kept (it has no fog to show them in)', () => {
    const players: PlayerInfo[] = [...PLAYERS, { id: 2, name: 'Neutral', nation: 'england', color: 0x8a8a7a, isHuman: false, neutral: true }];
    const w = makeWorld(players);
    w.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 60 }, 0);
    // One reveal asked before the first tick, then a neutral signal chain firing every second.
    w.vision.reveal(2, 200, 200, 40, 2);
    for (let s = 0; s < 30; s++) {
      w.events.push({ kind: 'signal', owner: 2, chain: 1, x: 200, z: 200 }, w.tick);
      tick(w, Math.round(1 / SIM_DT));
    }
    const kept = (w.vision as unknown as { reveals: unknown[] }).reveals;
    expect(kept).toHaveLength(0);
    // Players' own reveals still work and go after their time.
    w.vision.reveal(0, 300, 300, 30, 1);
    tick(w, PERIOD_TICKS);
    expect(w.vision.visible(0, 300, 300)).toBe(true);
    tick(w, Math.round(2 / SIM_DT));
    expect(w.vision.visible(0, 300, 300)).toBe(false);
    expect(kept).toHaveLength(0);
  });

  it('an enemy siege fort hidden in a forest is not seen until it shows itself', () => {
    const w = makeWorld();
    w.spawnSquad(0, 'jp_scout', { x: 300, z: 260 }, 0);
    const fort = addBuilding(w, 'siege_fort', 1, 300, 300, 'site');
    fort.concealed = true;
    tick(w);
    expect(w.vision.visible(0, 300, 300)).toBe(true);
    expect(w.vision.buildingInSight(0, fort)).toBe(false);
    expect(w.vision.buildingSeen(0, fort)).toBe(false);
    // Its owner and the owner's allies always know it.
    expect(w.vision.buildingSeen(1, fort)).toBe(true);
    // Finished, it shows itself: seen now, and it stays seen.
    fort.concealed = false;
    fort.state = 'done';
    tick(w, PERIOD_TICKS);
    expect(w.vision.buildingInSight(0, fort)).toBe(true);
    expect(w.vision.buildingSeen(0, fort)).toBe(true);
  });

  it('is deterministic', () => {
    const runOnce = (): { grid: number[]; explored: number; versions: number[] } => {
      const w = makeWorld();
      const sq = [
        w.spawnSquad(0, 'jp_yari_ashigaru', { x: 60, z: 60 }, 0),
        w.spawnSquad(0, 'jp_scout', { x: 200, z: 60 }, 0),
        w.spawnSquad(1, 'en_billman', { x: 340, z: 340 }, 0),
        w.spawnSquad(1, 'en_knight', { x: 200, z: 340 }, 0),
      ];
      addBuilding(w, 'town_hall', 1, 340, 200);
      for (let t = 0; t < 120; t++) {
        for (let k = 0; k < sq.length; k++) {
          const s = sq[k]!;
          moveSquad(s, s.anchor.x + Math.sin(t * 0.1 + k) * 2, s.anchor.z + Math.cos(t * 0.07 + k) * 2);
        }
        tick(w);
      }
      const g = w.vision.visibleGrid(0)!;
      let explored = 0;
      for (const v of w.vision.exploredGrid(1)!) explored += v;
      return { grid: Array.from(g), explored, versions: [w.vision.version(0), w.vision.version(1)] };
    };
    expect(runOnce()).toEqual(runOnce());
  });
});
