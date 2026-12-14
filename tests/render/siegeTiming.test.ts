// Siege engines in time and place with the sim (docs/TECH.md 23.2 and 23.4): the trebuchet's stone
// leaves the sling as the sim launches it, a ram's log meets the structure it batters as the blow
// lands, a ladder rises with the crew's raise and lies over the real wall top, and a bolt thrower
// lays on the structure the sim shoots.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GUN_MUZZLE } from '../../src/data/units';
import { drawnOverLadder, type WalkPoint } from '../../src/render/forts/wallWalks';
import { Animator, FootLock } from '../../src/render/units/anim/Animator';
import { carryFor } from '../../src/render/units/anim/carry';
import { SoldierAnim } from '../../src/render/units/anim/SoldierAnim';
import { Bone, MAT_SIZE } from '../../src/render/units/rig';
import { EASE_BACK, RAM_STRIKE } from '../../src/render/units/artillery/engineAnim';
import { LADDER_TOPPLE } from '../../src/render/units/artillery/enginePose';
import { GunRenderer } from '../../src/render/units/artillery/GunRenderer';
import { buildPiece, type GunModel } from '../../src/render/units/artillery/gunModels';
import type { PieceState } from '../../src/render/units/artillery/pieceState';
import { EB, type ArmRig } from '../../src/render/units/artillery/rig';
import { dropLadderOf, raiseLadder } from '../../src/sim/combat/ladders';
import { structureDefaults } from '../../src/sim/structures';
import type { Building, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

interface Internals {
  list: PieceState[];
  bones: Float32Array;
}
const internals = (g: GunRenderer): Internals => g as unknown as Internals;

function camera(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(50, 1, 0.5, 2000);
  cam.position.set(100, 60, 60);
  cam.lookAt(100, 5, 100);
  cam.updateMatrixWorld();
  return cam;
}

/** One crew squad at (100, 100) facing +z, and a renderer for it. */
function setup(unit: string): { world: World; sq: Squad; guns: GunRenderer; frame: (t: number, dt?: number) => void } {
  const world = new World(flatMap(200), { players: PLAYERS, seed: 1 });
  const sq = world.spawnSquad(0, unit, { x: 100, z: 100 }, 0);
  world.time = 100;
  const guns = new GunRenderer(new THREE.Scene(), world);
  const cam = camera();
  const frame = (t: number, dt = 1 / 60): void => {
    world.time = t;
    guns.sync(1, dt, cam, 0);
  };
  return { world, sq, guns, frame };
}

/** An enemy wall piece `height` m high, centred at (x, z), w by d, facing `rot`. */
function wall(world: World, x: number, z: number, w: number, d: number, height: number, rot = 0): Building {
  const b: Building = {
    id: world.newBuildingId(),
    type: 'wall',
    owner: 1,
    city: -1,
    x,
    z,
    rot,
    state: 'done',
    progress: 0,
    integrity: 1000,
    maxIntegrity: 1000,
    resource: null,
    workers: [],
    queue: [],
    repeat: null,
    rally: null,
    research: null,
    era: 1,
    ...structureDefaults('wall'),
    w,
    d,
    fort: { ring: 1, layout: 'tight', era: 1, material: 'stone', buildTime: 10, paid: {}, weapon: null, height },
  };
  world.addBuilding(b);
  return b;
}

/** Model-space position of a rest-pose point on `bone` under the bone matrices `b`. */
function at(b: Float32Array, m: GunModel, bone: number, p: readonly [number, number, number]): THREE.Vector3 {
  const j = m.joints[bone]!;
  const x = p[0] - j[0];
  const y = p[1] - j[1];
  const z = p[2] - j[2];
  const o = bone * 12;
  return new THREE.Vector3(b[o]! * x + b[o + 1]! * y + b[o + 2]! * z + b[o + 3]!, b[o + 4]! * x + b[o + 5]! * y + b[o + 6]! * z + b[o + 7]!, b[o + 8]! * x + b[o + 9]! * y + b[o + 10]! * z + b[o + 11]!);
}

/** Largest z of the posed vertices on `bone`. */
function frontOf(m: GunModel, b: Float32Array, bone: number): number {
  const g = m.built.geometry;
  const pos = g.getAttribute('position');
  const rw = g.getAttribute('rwPart');
  const o = bone * 12;
  let best = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    if (Math.round(rw.getX(i)) !== bone) continue;
    const z = b[o + 8]! * pos.getX(i) + b[o + 9]! * pos.getY(i) + b[o + 10]! * pos.getZ(i) + b[o + 11]!;
    if (z > best) best = z;
  }
  return best;
}

/** Scale of a bone's x axis: 0 when the part is collapsed (not there). */
const scaleOf = (b: Float32Array, bone: number): number => Math.hypot(b[bone * 12]!, b[bone * 12 + 4]!, b[bone * 12 + 8]!);

const ARMS = [
  ['en_trebuchet', 'trebuchet', 'trebuchet'],
  ['eg_manjaniq', 'manjaniq', 'manjaniq'],
  ['jp_ishihajiki', 'ishihajiki', 'ishihajiki'],
  ['en_warwolf', 'warwolf', 'warwolf'],
  ['ro_onager', 'onager', 'ishihajiki'],
] as const;

describe('trebuchet release in time with the sim', () => {
  it('swings ahead of the shot so the stone leaves the sling where and when the sim launches it', () => {
    for (const [unit, key, gunId] of ARMS) {
      const { sq, guns, frame } = setup(unit);
      const m = buildPiece(key);
      const rig = m.rig as ArmRig;
      const gun = sq.gun!;
      const lead = rig.swing * rig.releaseU;
      const tipRest: [number, number, number] = [0, rig.pivot[1], rig.pivot[2] - rig.long];
      const tipY = (): number => at(internals(guns).bones, m, EB.Main, tipRest).y;
      const cockedY = rig.pivot[1] + rig.long * Math.sin(rig.cocked);
      // The gunner aims for 1.6 s; the sim launches the stone when the aim ends.
      const gunner = sq.soldiers[0]!;
      const t0 = 100;
      gunner.action = 'aim';
      gunner.actionStart = t0;
      gunner.actionDur = 1.6;
      const due = t0 + 1.6;
      frame(t0);
      frame(due - lead - 0.05);
      expect(tipY(), key).toBeCloseTo(cockedY, 3);
      expect(scaleOf(internals(guns).bones, EB.Shot), key).toBeCloseTo(1, 4);
      // Swinging before the shot, the stone still in the sling.
      frame(due - lead * 0.4);
      expect(tipY(), key).toBeGreaterThan(cockedY + 1);
      expect(scaleOf(internals(guns).bones, EB.Shot), key).toBeCloseTo(1, 4);
      const before = tipY();
      // The sim's shot: the pouch is at the muzzle and the stone has left it.
      gun.firedAt = due;
      gunner.action = 'fire';
      gunner.actionStart = due;
      gunner.actionDur = 0;
      frame(due);
      const tip = m.joints[EB.Sling]!;
      const pouch = at(internals(guns).bones, m, EB.Sling, [tip[0], tip[1], tip[2] + rig.sling]);
      expect(pouch.distanceTo(new THREE.Vector3(...m.muzzle)), key).toBeLessThan(0.05);
      expect(m.muzzle[2], key).toBeCloseTo(GUN_MUZZLE[gunId].ahead, 1);
      // No jump where the sim confirms the swing: the arm carried on.
      expect(tipY(), key).toBeGreaterThan(before);
      frame(due + 1 / 120);
      expect(scaleOf(internals(guns).bones, EB.Shot), key).toBe(0);
      const st = internals(guns).list[0]!;
      expect(st.pre, key).toBe(false);
      expect(st.at, key).toBeCloseTo(due - lead, 9);
      // The swing finishes as before: a counterweight arm stands up until it is wound down, a
      // traction arm falls back onto its stop.
      frame(due + 5);
      if (rig.traction) expect(tipY(), key).toBeLessThan(cockedY + 0.5);
      else expect(tipY(), key).toBeGreaterThan(rig.pivot[1] + rig.long * 0.8);
      guns.dispose();
    }
  });

  it('throws at once (no lead) when the shot was not foreseen', () => {
    const { sq, guns, frame } = setup('en_trebuchet');
    const m = buildPiece('trebuchet');
    const rig = m.rig as ArmRig;
    frame(100);
    sq.gun!.firedAt = 100.5;
    frame(100.5);
    const st = internals(guns).list[0]!;
    expect(st.at).toBe(100.5);
    expect(st.rel).toBe(0);
    // The stone is gone with the shot; the arm swings from it.
    expect(scaleOf(internals(guns).bones, EB.Shot)).toBe(0);
    frame(100.5 + rig.swing);
    const tipRest: [number, number, number] = [0, rig.pivot[1], rig.pivot[2] - rig.long];
    expect(at(internals(guns).bones, m, EB.Main, tipRest).y).toBeGreaterThan(rig.pivot[1] + rig.long * 0.85);
    guns.dispose();
  });

  it('eases the arm back down when a foreseen shot is called off', () => {
    const { sq, guns, frame } = setup('en_warwolf');
    const m = buildPiece('warwolf');
    const rig = m.rig as ArmRig;
    const lead = rig.swing * rig.releaseU;
    const tipRest: [number, number, number] = [0, rig.pivot[1], rig.pivot[2] - rig.long];
    const tipY = (): number => at(internals(guns).bones, m, EB.Main, tipRest).y;
    const gunner = sq.soldiers[0]!;
    gunner.action = 'aim';
    gunner.actionStart = 100;
    gunner.actionDur = 1.6;
    const due = 101.6;
    let t = 100;
    for (; t < due - lead * 0.3; t += 1 / 60) frame(t);
    const high = tipY();
    expect(high).toBeGreaterThan(rig.pivot[1]);
    // The aim is cancelled (target gone, hold fire): no shot comes.
    gunner.action = 'none';
    gunner.actionDur = 0;
    let prev = high;
    let worst = 0;
    for (; t < due + EASE_BACK + 0.5; t += 1 / 60) {
      frame(t);
      worst = Math.max(worst, Math.abs(tipY() - prev));
      prev = tipY();
    }
    // Back at cocked with the stone still loaded, without snapping (a fast swing moves the tip of
    // the Warwolf's 11.8 m arm about a metre a frame).
    expect(worst).toBeLessThan(1.2);
    expect(tipY()).toBeCloseTo(rig.pivot[1] + rig.long * Math.sin(rig.cocked), 3);
    expect(scaleOf(internals(guns).bones, EB.Shot)).toBeCloseTo(1, 4);
    expect(internals(guns).list[0]!.pre).toBe(false);
    guns.dispose();
  });
});

describe('ram blows on the structure', () => {
  it('meets the face of the wall it batters as the blow lands, once per blow', () => {
    const { world, sq, guns, frame } = setup('en_ram');
    const m = buildPiece('ram');
    const rig = m.rig!;
    if (rig.kind !== 'ram') throw new Error('not a ram');
    // The sim stops the head RAM_GAP (0.4 m) short of the face: the face is 3.0 m ahead.
    const face = GUN_MUZZLE.ram.ahead + 0.4;
    const b = wall(world, 100, 100 + face + 1, 10, 2, 6);
    sq.targetBuilding = b.id;
    let t = 100;
    for (let i = 0; i < 90; i++, t += 1 / 30) frame(t, 1 / 30);
    const st = internals(guns).list[0]!;
    expect(st.log).toBeCloseTo(rig.back, 3);
    // The crew works the ram: the blow is due when their work clip runs out.
    const due = t + 2;
    for (const so of sq.soldiers) {
      so.action = 'reload';
      so.actionStart = t;
      so.actionDur = 2;
    }
    for (; t < due - RAM_STRIKE * 0.5; t += 1 / 60) frame(t);
    expect(st.pre).toBe(true);
    expect(st.log).toBeGreaterThan(rig.back + 0.1);
    // The blow lands: the head is on the wall face.
    sq.gun!.firedAt = due;
    for (const so of sq.soldiers) {
      so.action = 'fire';
      so.actionStart = due;
      so.actionDur = 0;
    }
    frame(due);
    expect(frontOf(m, internals(guns).bones, EB.Main)).toBeCloseTo(face, 1);
    expect(Math.abs(frontOf(m, internals(guns).bones, EB.Main) - face)).toBeLessThan(0.03);
    // One strike for the blow, then drawn back for the next one (due 4.5 s later).
    for (const so of sq.soldiers) {
      so.action = 'reload';
      so.actionStart = due + 0.3;
      so.actionDur = 4.2;
    }
    let strikes = 1;
    let wasForward = true;
    for (t = due + 1 / 60; t < due + 4; t += 1 / 60) {
      frame(t);
      const forward = st.log > st.strike - 0.02;
      if (forward && !wasForward) strikes++;
      wasForward = forward;
    }
    expect(strikes).toBe(1);
    expect(st.log).toBeCloseTo(rig.back, 2);
    guns.dispose();
  });

  it('swings no further than its frame allows at a far structure', () => {
    const { world, sq, guns, frame } = setup('jp_ram');
    const m = buildPiece('ram_japan');
    const rig = m.rig!;
    if (rig.kind !== 'ram') throw new Error('not a ram');
    const b = wall(world, 100, 100 + 9, 10, 2, 6);
    sq.targetBuilding = b.id;
    frame(100);
    expect(internals(guns).list[0]!.strike).toBeCloseTo(rig.maxStrike, 9);
    guns.dispose();
  });
});

describe('ladders against the wall', () => {
  it('foot soldiers reach the carriage, climb the rails, cross the walk and land. Only the ladder owner can climb', () => {
    const { world, sq, guns } = setup('jp_ladder_crew');
    const b = wall(world, 100, 106.2, 10, 3, 5);
    const foot = world.spawnSquad(0, 'jp_samurai', { x: 100, z: 90 }, 0);
    const enemy = world.spawnSquad(1, 'en_billman', { x: 100, z: 117 }, Math.PI);
    const point: WalkPoint = { x: 0, y: 0, z: 0, inX: 0, inZ: 0, off: 0 };
    const level = (z: number, squad: Squad = foot) => drawnOverLadder(world, 102, z, point, squad);
    expect(level(103)).toBe(5);
    raiseLadder(world, sq, b);
    expect(level(103, enemy)).toBe(5);
    expect(level(103, sq)).toBe(5);
    expect(level(101)).toBe(5);
    const halfway = level(103);
    expect(halfway).toBeGreaterThan(6);
    expect(Math.abs(point.x - 100)).toBeLessThan(0.3);
    expect(point.climb).toBe(1);
    const crest = level(106.2);
    expect(crest).toBeGreaterThan(halfway);
    expect(point.climb).toBe(0);
    expect(level(108.5)).toBeLessThan(crest);
    expect(level(110)).toBe(5);
    dropLadderOf(world, sq);
    expect(level(103)).toBe(5);
    guns.dispose();
  });

  it('climbing alternates reaching arms and knees as the feet rise by half a cycle', () => {
    const anim = new Animator();
    const st = new SoldierAnim(42);
    const root = { x: 100, y: 6, z: 105, cos: 1, sin: 0, scale: 1 };
    const hand = (y: number) => {
      root.y = y;
      anim.beginFrame(1 / 60);
      anim.evaluate(st, carryFor('sword', false), root, null, FootLock.Off, 1);
      return st.bones[Bone.ForearmL * MAT_SIZE + 7]! - st.bones[Bone.ForearmR * MAT_SIZE + 7]!;
    };
    const a = (Math.PI / 2 - st.stanceOffset * Math.PI * 2) / 5.3;
    expect(hand(a)).toBeGreaterThan(0.16);
    expect(hand(a + Math.PI / 5.3)).toBeLessThan(-0.16);
  });

  it('rises with the crew raise, stands while the sim keeps it up, and falls when it is dropped', () => {
    const { world, sq, guns, frame } = setup('eg_ladder_crew');
    const m = buildPiece('ladder');
    const rig = m.rig!;
    if (rig.kind !== 'ladder') throw new Error('not a ladder');
    const gun = sq.gun!;
    const b = wall(world, 100, 100 + 4.7 + 1.5, 10, 3, 5);
    sq.targetBuilding = b.id;
    gun.deployed = false;
    let t = 100;
    frame(t, 1 / 30);
    const st = internals(guns).list[0]!;
    expect(st.raise).toBe(0);
    // Use a deliberately slow 10 s lift here. The work clip starts with
    // the raise and ends when the ladder stands. The drawing follows the clip, never a fixed 15 s.
    for (const so of sq.soldiers) {
      so.action = 'reload';
      so.actionStart = t;
      so.actionDur = 10;
    }
    const start = t;
    for (; t < start + 2; t += 1 / 30) frame(t, 1 / 30);
    expect(st.raise).toBeGreaterThan(0.15);
    expect(st.raise).toBeLessThan(0.25);
    for (; t < start + 5; t += 1 / 30) frame(t, 1 / 30);
    expect(st.raise).toBeGreaterThan(0.45);
    expect(st.raise).toBeLessThan(0.55);
    for (; t < start + 10; t += 1 / 30) frame(t, 1 / 30);
    expect(st.raise).toBeGreaterThan(0.97);
    // The sim stands it: up against the wall.
    gun.deployed = true;
    for (const so of sq.soldiers) so.action = 'none';
    for (let i = 0; i < 30; i++, t += 1 / 30) frame(t, 1 / 30);
    expect(st.raise).toBe(1);
    // Dropped: it falls back onto its cart.
    gun.deployed = false;
    for (let i = 0; i < 30 * 3; i++, t += 1 / 30) frame(t, 1 / 30);
    expect(st.raise).toBe(0);
    guns.dispose();
  });

  it('lies over the wall top where the wall face really is', () => {
    for (const height of [5, 8]) {
      for (const face of [GUN_MUZZLE.ladder.ahead, GUN_MUZZLE.ladder.ahead + 0.6, GUN_MUZZLE.ladder.ahead + 1.5]) {
        const { world, sq, guns, frame } = setup('eg_ladder_crew');
        const m = buildPiece('ladder');
        const rig = m.rig!;
        if (rig.kind !== 'ladder') throw new Error('not a ladder');
        const b = wall(world, 100, 100 + face + 1.5, 10, 3, height);
        sq.targetBuilding = b.id;
        let t = 100;
        for (let i = 0; i < 30 * 12; i++, t += 1 / 30) frame(t, 1 / 30);
        const bones = internals(guns).bones;
        const foot = at(bones, m, EB.Main, rig.hinge);
        const top = at(bones, m, EB.Main, [0, rig.hinge[1], rig.hinge[2] - rig.length]);
        // It crosses the wall face just over the top, and reaches past it.
        const u = (face - foot.z) / (top.z - foot.z);
        expect(foot.y + (top.y - foot.y) * u, `${height} m wall ${face} m ahead`).toBeCloseTo(height + 0.3, 1);
        expect(top.z, `${height} m wall ${face} m ahead`).toBeGreaterThan(face);
        guns.dispose();
      }
    }
  });

  it('topples a standing ladder back onto its cart when its crew is gone', () => {
    const { world, guns, frame } = setup('eg_ladder_crew');
    const m = buildPiece('ladder');
    const rig = m.rig!;
    if (rig.kind !== 'ladder') throw new Error('not a ladder');
    let t = 100;
    frame(t, 1 / 30);
    expect(internals(guns).list[0]!.raise).toBe(1);
    const top = (): THREE.Vector3 => at(internals(guns).bones, m, EB.Main, [0, rig.hinge[1], rig.hinge[2] - rig.length]);
    world.squads.splice(0, 1);
    t += 1 / 30;
    frame(t, 1 / 30);
    expect(guns.stats.wrecks).toBe(1);
    expect(top().y).toBeGreaterThan(7);
    // Back over the upright and down, never through the ground.
    let upright = false;
    for (; t < 100 + LADDER_TOPPLE + 0.3; t += 1 / 30) {
      frame(t, 1 / 30);
      const y = top().y;
      if (y > rig.hinge[1] + rig.length - 0.2) upright = true;
      expect(y).toBeLessThan(rig.hinge[1] + rig.length + 0.2);
      expect(y).toBeGreaterThan(0);
    }
    expect(upright).toBe(true);
    // Lying back on its broken cart.
    expect(top().y).toBeLessThan(1.6);
    expect(top().z).toBeLessThan(rig.hinge[2] - rig.length + 0.8);
    guns.dispose();
  });

  it('leans a low wall at its least lean, still over the top', () => {
    const { world, sq, guns, frame } = setup('eg_ladder_crew');
    const m = buildPiece('ladder');
    const rig = m.rig!;
    if (rig.kind !== 'ladder') throw new Error('not a ladder');
    const face = 4.7;
    const b = wall(world, 100, 100 + face + 0.3, 10, 0.6, 3);
    sq.targetBuilding = b.id;
    let t = 100;
    for (let i = 0; i < 30 * 12; i++, t += 1 / 30) frame(t, 1 / 30);
    const bones = internals(guns).bones;
    const foot = at(bones, m, EB.Main, rig.hinge);
    const top = at(bones, m, EB.Main, [0, rig.hinge[1], rig.hinge[2] - rig.length]);
    const u = (face - foot.z) / (top.z - foot.z);
    expect(foot.y + (top.y - foot.y) * u).toBeGreaterThan(3.3 - 1e-6);
    expect(internals(guns).list[0]!.lean).toBeCloseTo(Math.PI / 4, 3);
    guns.dispose();
  });
});

describe('bolt throwers lay like the sim shoots', () => {
  it('lays on the structure it attacks before its target squad', () => {
    const elevWith = (building: boolean): number => {
      const { world, sq, guns, frame } = setup('en_ballista');
      const foe = world.spawnSquad(1, 'en_billman', { x: 100, z: 190 }, Math.PI);
      sq.target = foe.id;
      if (building) sq.targetBuilding = wall(world, 100, 130, 10, 2, 8).id;
      frame(100);
      const e = internals(guns).list[0]!.elev;
      guns.dispose();
      return e;
    };
    // A wall 8 m high 30 m off: aimed at its upper part, well above the far squad's line.
    expect(elevWith(true)).toBeGreaterThan(0.11);
    expect(elevWith(false)).toBeLessThan(0.08);
  });
});
