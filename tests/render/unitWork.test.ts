// Work clips in the unit renderer (docs/TECH.md section 30): soldiers and engineers at field work play
// the clip of their work with the right tool, facing it; citizens dig earthworks with a spade and
// hammer timber; and every blow seen lands when the work effects and sounds do (the shared beat).

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { angleDiff } from '../../src/core/math';
import type { BuildingTypeId } from '../../src/data/buildings';
import { FIELDWORKS, type FieldworkKind } from '../../src/data/fieldworks';
import { workDir } from '../../src/render/effects/fieldSites';
import { WorkScan } from '../../src/render/effects/workSites';
import { Work } from '../../src/render/units/anim/clipsWork';
import type { SoldierAnim } from '../../src/render/units/anim/SoldierAnim';
import { workTime } from '../../src/render/units/anim/WorkLayer';
import { UnitRenderer } from '../../src/render/units/UnitRenderer';
import { ToolGroup } from '../../src/render/units/visuals/types';
import { beatPeriod, workKey } from '../../src/render/workBeat';
import { structureDefaults } from '../../src/sim/structures';
import type { Building, Fieldwork, Soldier, Squad } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

interface Scene {
  world: World;
  renderer: UnitRenderer;
  /** Run `frames` render frames at 60 fps (sim ticks at 20 Hz); `each` runs after every sim tick. */
  step: (frames: number, each?: () => void) => void;
  anim: (so: Soldier) => SoldierAnim;
}

function scene(): Scene {
  const world = new World(flatMap(300), { players: PLAYERS, seed: 4 });
  const renderer = new UnitRenderer(new THREE.Scene(), world);
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 3000);
  camera.position.set(150, 40, 110);
  camera.lookAt(150, 5, 150);
  camera.updateMatrixWorld();
  let acc = 0;
  const step = (frames: number, each?: () => void): void => {
    for (let f = 0; f < frames; f++) {
      acc += 1 / 60;
      while (acc >= SIM_DT - 1e-9) {
        acc -= SIM_DT;
        world.tick++;
        world.time += SIM_DT;
        each?.();
      }
      renderer.sync(acc / SIM_DT, 1 / 60, camera, 0);
    }
  };
  const states = (renderer as unknown as { states: (SoldierAnim | undefined)[] }).states;
  return { world, renderer, step, anim: (so) => states[so.id]! };
}

function fieldwork(world: World, kind: FieldworkKind, x: number, z: number, rot = 0): Fieldwork {
  const def = FIELDWORKS[kind];
  const f: Fieldwork = { id: world.newFieldworkId(), kind, owner: 0, x, z, rot, w: def.w, d: def.d, state: 'site', progress: 0, integrity: 10, maxIntegrity: def.integrity };
  world.addFieldwork(f);
  return f;
}

/** A squad at (x, z) facing `facing` with every man at work (the sim's 'work' action). */
function crew(world: World, type: string, x: number, z: number, facing: number): Squad {
  const sq = world.spawnSquad(0, type, { x, z }, facing);
  for (const so of sq.soldiers) so.action = 'work';
  return sq;
}

function building(world: World, type: BuildingTypeId, x: number, z: number, state: 'site' | 'done'): Building {
  const b: Building = { id: world.newBuildingId(), type, owner: 0, city: -1, x, z, rot: 0, state, progress: 0, integrity: 500, maxIntegrity: 500, resource: null, workers: [], queue: [], repeat: null, rally: null, research: null, era: 1, ...structureDefaults(type) };
  world.addBuilding(b);
  return b;
}

describe('field work in the unit renderer', () => {
  it('soldiers at work play their field clip on their own beat, turned to face their work', () => {
    const { world, step, anim } = scene();
    const f = fieldwork(world, 'stakes', 150, 150);
    const sq = crew(world, 'jp_yari_ashigaru', 150, 153.5, Math.PI);
    step(120);
    const dir = { x: 0, z: 0 };
    for (const so of sq.soldiers) {
      const a = anim(so);
      expect(a.workKind).toBe(Work.Hammer);
      expect(a.work).toBeGreaterThan(0.9);
      expect(a.workClip).toBe(a.set!.work!.hammer[0]);
      expect(a.workClip!.name).toBe('field.tamp');
      expect(a.beatKey).toBe(workKey(sq.id, so.slot));
      workDir(f, so.pos.x, so.pos.z, so.facing, dir);
      expect(Math.abs(angleDiff(so.facing + a.workTurn, Math.atan2(dir.x, dir.z)))).toBeLessThan(0.1);
    }
    // The work ends: the clip fades out and the men turn back.
    for (const so of sq.soldiers) so.action = 'none';
    step(120);
    for (const so of sq.soldiers) {
      expect(anim(so).work).toBe(0);
      expect(Math.abs(anim(so).workTurn)).toBeLessThan(0.01);
    }
  });

  it('engineers take the right tool: a spade at trenches, a mallet at stakes, an axe at abatis', () => {
    const { world, step, anim } = scene();
    const cases: [FieldworkKind, number, number][] = [
      ['trench', Work.Hoe, ToolGroup.Hoe],
      ['stakes', Work.Hammer, ToolGroup.Hammer],
      ['abatis', Work.Chop, ToolGroup.Axe],
    ];
    const squads = cases.map(([kind], i) => {
      fieldwork(world, kind, 100 + i * 60, 150);
      return crew(world, 'jp_kanahori', 100 + i * 60, 153, Math.PI);
    });
    step(150);
    cases.forEach(([, work, tool], i) => {
      for (const so of squads[i]!.soldiers) {
        const a = anim(so);
        expect(a.workKind).toBe(work);
        expect(a.tool).toBe(tool);
        expect(a.workClip!.name.startsWith('work.')).toBe(true);
      }
    });
  });

  it('a thrower digging in puts his fire pot away', () => {
    const { world, step, anim } = scene();
    fieldwork(world, 'stakes', 150, 150);
    const sq = crew(world, 'eg_naffatun', 150, 153, Math.PI);
    step(90);
    for (const so of sq.soldiers) expect(anim(so).tool).toBe(0);
    for (const so of sq.soldiers) so.action = 'none';
    step(180);
    for (const so of sq.soldiers) expect(anim(so).tool).toBeGreaterThan(0);
  });

  it('citizens dig earthworks with a spade and hammer timber pieces', () => {
    const { world, step, anim } = scene();
    const earth = building(world, 'wall', 120, 150, 'site');
    earth.w = 8;
    earth.d = 3;
    earth.fort = { ring: 1, layout: 'tight', era: 1, material: 'earth', buildTime: 100, paid: {}, weapon: null, height: 3 };
    const wood = building(world, 'wall', 180, 150, 'site');
    wood.w = 8;
    wood.d = 3;
    wood.fort = { ring: 1, layout: 'tight', era: 1, material: 'wood', buildTime: 100, paid: {}, weapon: null, height: 3 };
    const a = world.spawnSquad(0, 'jp_citizen', { x: 120, z: 153 }, Math.PI);
    const b = world.spawnSquad(0, 'jp_citizen', { x: 180, z: 153 }, Math.PI);
    a.job = { kind: 'build', building: earth.id };
    b.job = { kind: 'build', building: wood.id };
    step(120);
    expect(anim(a.soldiers[0]!).workKind).toBe(Work.Hoe);
    expect(anim(a.soldiers[0]!).tool).toBe(ToolGroup.Hoe);
    expect(anim(b.soldiers[0]!).workKind).toBe(Work.Hammer);
    expect(anim(b.soldiers[0]!).tool).toBe(ToolGroup.Hammer);
  });
});

describe('the blow seen is the blow heard', () => {
  it('each work stroke of the effects and sounds falls just as the clip passes its blow', () => {
    const { world, step, anim } = scene();
    const camp = building(world, 'woodcutter', 150, 150, 'done');
    const men = [0, 1, 2].map((i) => {
      const sq = world.spawnSquad(0, 'en_citizen', { x: 146 + i * 4, z: 155 }, Math.PI);
      sq.job = { kind: 'gather', building: camp.id };
      return sq;
    });
    camp.workers = men.map((s) => s.id);
    step(60);
    const scan = new WorkScan(world);
    let last = world.time;
    let strokes = 0;
    for (let f = 0; f < 600; f++) {
      step(1);
      const t = world.time;
      scan.scan(last, t, 150, 150, 100, (kind, x, z) => {
        expect(kind).toBe('chop');
        const sq = men.find((s) => Math.hypot(x - s.soldiers[0]!.pos.x, z - s.soldiers[0]!.pos.z) < 0.7)!;
        const a = anim(sq.soldiers[0]!);
        const c = a.workClip!;
        // At this tick's sim time the clip has just passed its blow: by at most one tick of clip time.
        const ct = workTime(a, t);
        const tick = (SIM_DT * c.dur) / beatPeriod('chop', a.beatKey);
        expect(ct).toBeGreaterThanOrEqual(c.hit - 1e-6);
        expect(ct).toBeLessThanOrEqual(c.hit + tick + 1e-6);
        strokes++;
      });
      last = t;
    }
    expect(strokes).toBeGreaterThan(10);
  });
});
