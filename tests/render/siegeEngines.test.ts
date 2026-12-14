// Siege engine models and rendering (docs/TECH.md 15.8 and 23.4): every piece builds valid geometry
// on a valid bone set, muzzles sit on the models, the crew has room, and the renderer plays each
// engine's cycle from the sim fields (firedAt, deployed, setupLeft, the crew's reload).

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GUN_MUZZLE, getUnitType, type GunId } from '../../src/data/units';
import { RAM_STRIKE } from '../../src/render/units/artillery/engineAnim';
import { EnginePoser } from '../../src/render/units/artillery/enginePose';
import { GunRenderer } from '../../src/render/units/artillery/GunRenderer';
import { buildGun, buildPiece, idOf, isFieldGun, PIECE_KEYS, pieceKey, type GunModel, type PieceKey } from '../../src/render/units/artillery/gunModels';
import { PieceState } from '../../src/render/units/artillery/pieceState';
import { EB, ENGINE_BONES, GUN_BONES, type ArmRig } from '../../src/render/units/artillery/rig';
import type { Squad } from '../../src/sim/types';
import { squadLayout } from '../../src/sim/units/formation';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';

const ENGINES: readonly GunId[] = ['oyumi', 'ballista', 'ishihajiki', 'manjaniq', 'trebuchet', 'warwolf', 'ozutsu', 'midfa', 'bombard', 'ram', 'ladder'];

/** Unit type serving each engine model. */
const UNIT_OF: Record<Exclude<PieceKey, 'saker' | 'culverin' | 'kunikuzushi' | 'culverin_rome'>, string> = {
  oyumi: 'jp_oyumi',
  ballista: 'en_ballista',
  ishihajiki: 'jp_ishihajiki',
  manjaniq: 'eg_manjaniq',
  trebuchet: 'en_trebuchet',
  warwolf: 'en_warwolf',
  ozutsu: 'jp_ozutsu',
  midfa: 'eg_midfa',
  bombard: 'en_bombard',
  ram: 'en_ram',
  ram_japan: 'jp_ram',
  ram_egypt: 'eg_ram',
  ladder: 'eg_ladder_crew',
  scorpio: 'ro_scorpio',
  onager: 'ro_onager',
  bombard_rome: 'ro_bombard',
  ram_rome: 'ro_ram',
};

/** Siege engine models (every piece but the field guns), in draw order. */
const ENGINE_KEYS = PIECE_KEYS.filter((k) => !isFieldGun(k));

const MODELS = new Map<PieceKey, GunModel>();
const model = (key: PieceKey): GunModel => {
  let m = MODELS.get(key);
  if (m === undefined) {
    m = buildPiece(key);
    MODELS.set(key, m);
  }
  return m;
};

interface Internals {
  list: PieceState[];
  bones: Float32Array;
  models: GunModel[];
}
const internals = (g: GunRenderer): Internals => g as unknown as Internals;

function camera(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(50, 1, 0.5, 2000);
  cam.position.set(100, 60, 60);
  cam.lookAt(100, 5, 100);
  cam.updateMatrixWorld();
  return cam;
}

function setup(unit: string): { world: World; sq: Squad; guns: GunRenderer; cam: THREE.PerspectiveCamera } {
  const world = new World(flatMap(200), { players: PLAYERS, seed: 1 });
  const sq = world.spawnSquad(0, unit, { x: 100, z: 100 }, 0);
  world.time = 100;
  return { world, sq, guns: new GunRenderer(new THREE.Scene(), world), cam: camera() };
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

/** Posed vertices of the model (optionally only those on `bone`). */
function posedVerts(m: GunModel, b: Float32Array, bone = -1): THREE.Vector3[] {
  const g = m.built.geometry;
  const pos = g.getAttribute('position');
  const rw = g.getAttribute('rwPart');
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < pos.count; i++) {
    const k = Math.round(rw.getX(i));
    if (bone >= 0 && k !== bone) continue;
    const o = k * 12;
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    out.push(new THREE.Vector3(b[o]! * x + b[o + 1]! * y + b[o + 2]! * z + b[o + 3]!, b[o + 4]! * x + b[o + 5]! * y + b[o + 6]! * z + b[o + 7]!, b[o + 8]! * x + b[o + 9]! * y + b[o + 10]! * z + b[o + 11]!));
  }
  return out;
}

/** Bones of a model posed by the engine poser from a hand-set state. */
function poseOf(m: GunModel, set: (st: PieceState) => number, wreck = false): Float32Array {
  const st = new PieceState(3, 0, 0);
  st.limb = 0;
  const t = set(st);
  const b = new Float32Array(ENGINE_BONES * 12);
  const poser = new EnginePoser();
  if (wreck) poser.poseWreck(st, m, b);
  else poser.pose(st, m, t, b);
  return b;
}

const allFinite = (a: Float32Array): boolean => a.every((v) => Number.isFinite(v));

describe('siege engine models', () => {
  it('builds every piece with finite geometry on a valid bone set', () => {
    for (const key of PIECE_KEYS) {
      const m = model(key);
      const engine = !isFieldGun(key);
      expect(m.bones, key).toBe(engine ? ENGINE_BONES : GUN_BONES);
      expect(m.joints.length, key).toBe(m.bones);
      for (const j of m.joints) expect(j.every((v) => Number.isFinite(v)), key).toBe(true);
      expect(m.rig === null, key).toBe(!engine);
      const g = m.built.geometry;
      const pos = g.getAttribute('position');
      const rw = g.getAttribute('rwPart');
      const nor = g.getAttribute('normal');
      let bad = 0;
      for (let i = 0; i < pos.count; i++) {
        const bone = Math.round(rw.getX(i));
        if (!(bone >= 0 && bone < m.bones)) bad++;
        if (!Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))) bad++;
        if (!(Math.abs(Math.hypot(nor.getX(i), nor.getY(i), nor.getZ(i)) - 1) < 1e-3)) bad++;
      }
      expect(bad, key).toBe(0);
      // About the cost of a gun (TECH 15.11): a few thousand triangles at most.
      expect(m.built.triangles, key).toBeGreaterThan(500);
      expect(m.built.triangles, key).toBeLessThan(engine ? 3000 : 1500);
      expect(m.built.min[1], key).toBeGreaterThan(-0.05);
      expect(Number.isFinite(m.radius) && m.radius > 1, key).toBe(true);
    }
  });

  it('builds every GunId through buildGun and gives rams the crew nation', () => {
    for (const id of [...ENGINES, 'saker', 'culverin', 'kunikuzushi'] as GunId[]) expect(buildGun(id).id).toBe(id);
    expect(pieceKey('ram', 'japan')).toBe('ram_japan');
    expect(pieceKey('ram', 'egypt')).toBe('ram_egypt');
    expect(pieceKey('ram', 'england')).toBe('ram');
    expect(pieceKey('ram', 'rome')).toBe('ram_rome');
    expect(pieceKey('trebuchet', 'egypt')).toBe('trebuchet');
    // Each nation's ram is its own model.
    const tris = new Set(['ram', 'ram_japan', 'ram_egypt', 'ram_rome'].map((k) => model(k as PieceKey).built.triangles));
    expect(tris.size).toBe(4);
  });

  it('gives Rome its own looks of the shared pieces, serving the same GunIds', () => {
    expect(pieceKey('ballista', 'rome')).toBe('scorpio');
    expect(pieceKey('ishihajiki', 'rome')).toBe('onager');
    expect(pieceKey('bombard', 'rome')).toBe('bombard_rome');
    expect(pieceKey('culverin', 'rome')).toBe('culverin_rome');
    expect(pieceKey('ballista', 'england')).toBe('ballista');
    expect(pieceKey('culverin', 'egypt')).toBe('culverin');
    for (const key of PIECE_KEYS) expect(model(key).id, key).toBe(idOf(key));
    for (const [unit, key] of [
      ['ro_scorpio', 'scorpio'],
      ['ro_onager', 'onager'],
      ['ro_bombard', 'bombard_rome'],
      ['ro_culverin', 'culverin_rome'],
      ['ro_ram', 'ram_rome'],
    ] as const) {
      const t = getUnitType(unit);
      expect(pieceKey(t.gun!, t.nation), unit).toBe(key);
    }
    // The scorpio keeps the ballista's release point (the sim fires from GUN_MUZZLE), and the onager
    // releases as far ahead as the ishihajiki.
    expect(Math.abs(model('scorpio').muzzle[2] - GUN_MUZZLE.ballista.ahead)).toBeLessThan(0.011);
    expect(Math.abs(model('scorpio').muzzle[1] - GUN_MUZZLE.ballista.height)).toBeLessThan(0.011);
    expect(Math.abs(model('onager').muzzle[2] - GUN_MUZZLE.ishihajiki.ahead)).toBeLessThan(0.02);
    expect(Math.abs(model('culverin_rome').muzzle[2] - GUN_MUZZLE.culverin.ahead)).toBeLessThan(0.011);
    expect(Math.abs(model('bombard_rome').muzzle[2] - GUN_MUZZLE.bombard.ahead)).toBeLessThan(0.011);
    expect(Math.abs(model('ram_rome').muzzle[2] - GUN_MUZZLE.ram.ahead)).toBeLessThan(0.011);
  });

  it('has GUN_MUZZLE match each engine model', () => {
    for (const id of ENGINES) {
      const m = model(id);
      expect(Math.abs(m.muzzle[2] - GUN_MUZZLE[id].ahead), id).toBeLessThan(0.011);
      expect(Math.abs(m.muzzle[1] - GUN_MUZZLE[id].height), id).toBeLessThan(0.011);
      expect(m.muzzle[0]).toBe(0);
    }
  });

  it('keeps the crew slots clear of the engine when it stands ready', () => {
    for (const key of ENGINE_KEYS) {
      const m = model(key);
      const type = getUnitType(UNIT_OF[key as keyof typeof UNIT_OF]);
      const slots = squadLayout(type, type.squadSize, type.files, 'tight');
      const b = poseOf(m, (st) => ((st.p = 1), (st.firedAt = -1), (st.lean = m.rig!.kind === 'ladder' ? m.rig!.lean : 0), 10));
      let nearest = Infinity;
      for (const v of posedVerts(m, b)) {
        if (v.y < 0.15 || v.y > 1.6) continue;
        for (const s of slots) nearest = Math.min(nearest, Math.hypot(v.x - s.x, v.z - s.z));
      }
      expect(nearest, key).toBeGreaterThan(0.2);
    }
  });
});

describe('siege engine muzzles sit on the models', () => {
  it('bolt throwers: the loaded bolt reaches the muzzle', () => {
    for (const key of ['oyumi', 'ballista', 'scorpio'] as const) {
      const m = model(key);
      const b = poseOf(m, (st) => ((st.p = 1), 10));
      const tip = posedVerts(m, b, EB.Shot).reduce((a, v) => (v.z > a.z ? v : a));
      expect(Math.abs(tip.z - m.muzzle[2]), key).toBeLessThan(0.25);
      expect(Math.abs(tip.y - m.muzzle[1]), key).toBeLessThan(0.1);
    }
  });

  it('trebuchets: the pouch is at the muzzle when the stone leaves', () => {
    for (const key of ['ishihajiki', 'manjaniq', 'trebuchet', 'warwolf', 'onager'] as const) {
      const m = model(key);
      const rig = m.rig as ArmRig;
      const b = poseOf(m, (st) => ((st.firedAt = 10), (st.shot = true), (st.at = 10), (st.p = 0), 10 + rig.swing * rig.releaseU));
      const tip = m.joints[EB.Sling]!;
      const pouch = at(b, m, EB.Sling, [tip[0], tip[1], tip[2] + rig.sling]);
      expect(pouch.distanceTo(new THREE.Vector3(...m.muzzle)), key).toBeLessThan(0.05);
      // Up high and ahead of the frame's pivot: the stone is thrown forward over the top.
      expect(m.muzzle[1], key).toBeGreaterThan(rig.pivot[1] + rig.long * 0.8);
    }
  });

  it('bombards: the muzzle is the front of the barrel', () => {
    for (const key of ['ozutsu', 'midfa', 'bombard', 'bombard_rome'] as const) {
      const m = model(key);
      const b = poseOf(m, (st) => ((st.elev = 0), 10));
      const front = posedVerts(m, b, EB.Main).reduce((a, v) => (v.z > a.z ? v : a));
      expect(Math.abs(front.z - m.muzzle[2]), key).toBeLessThan(0.05);
    }
  });

  it('rams: the head reaches the muzzle at the strike', () => {
    for (const key of ['ram', 'ram_japan', 'ram_egypt', 'ram_rome'] as const) {
      const m = model(key);
      const rig = m.rig!;
      if (rig.kind !== 'ram') throw new Error('not a ram');
      const b = poseOf(m, (st) => ((st.log = rig.strike), 10));
      const head = posedVerts(m, b, EB.Main).reduce((a, v) => (v.z > a.z ? v : a));
      expect(Math.abs(head.z - m.muzzle[2]), key).toBeLessThan(0.03);
      expect(Math.abs(head.y - m.muzzle[1]), key).toBeLessThan(0.3);
    }
  });

  it('ladders: the top rests at the muzzle when raised', () => {
    const m = model('ladder');
    const rig = m.rig!;
    if (rig.kind !== 'ladder') throw new Error('not a ladder');
    const b = poseOf(m, (st) => ((st.raise = 1), (st.lean = rig.lean), 10));
    const top = at(b, m, EB.Main, [0, rig.hinge[1], rig.hinge[2] - rig.length]);
    expect(top.distanceTo(new THREE.Vector3(...m.muzzle))).toBeLessThan(0.01);
  });
});

describe('siege engine rendering', () => {
  it('draws every engine and poses it finite through its whole cycle, wrecks included', () => {
    for (const key of ENGINE_KEYS) {
      const { world, sq, guns, cam } = setup(UNIT_OF[key as keyof typeof UNIT_OF]);
      guns.sync(1, 1 / 60, cam, 0);
      expect(guns.stats.drawn, key).toBe(1);
      expect(internals(guns).list[0]!.model, key).toBe(PIECE_KEYS.indexOf(key));
      const gun = sq.gun!;
      for (const e of [0, 0.02, 0.05, 0.1, 0.3, 0.6, 1, 2, 5, 12, 30, 70]) {
        gun.firedAt = world.time - e;
        for (const so of sq.soldiers) so.reload = Math.max(0, 40 - e);
        guns.sync(1, 1 / 60, cam, 0);
        expect(allFinite(internals(guns).bones), `${key} ${e} s after the shot`).toBe(true);
      }
      gun.deployed = false;
      gun.prevPos.x = gun.pos.x;
      gun.pos.x += 0.5;
      for (let i = 0; i < 90; i++) guns.sync(1, 1 / 30, cam, 0);
      expect(internals(guns).list[0]!.limb, key).toBeCloseTo(1, 5);
      expect(allFinite(internals(guns).bones), `${key} limbered`).toBe(true);
      world.squads.splice(0, 1);
      guns.sync(1, 1 / 30, cam, 0);
      expect(guns.stats.wrecks, key).toBe(1);
      expect(allFinite(internals(guns).bones), `${key} wreck`).toBe(true);
      guns.sync(1, 1 / 30, cam, 1);
      expect(guns.stats.drawn, `${key} in strategic zoom`).toBe(0);
      guns.dispose();
    }
  });

  it('swings a trebuchet arm on the shot and winds it back down over the reload', () => {
    const { world, sq, guns, cam } = setup('en_trebuchet');
    const m = model('trebuchet');
    const rig = m.rig as ArmRig;
    const gun = sq.gun!;
    // The long arm's tip in the rest (level) pose; its height tells the arm's angle.
    const tipRest: [number, number, number] = [0, rig.pivot[1], rig.pivot[2] - rig.long];
    const tipY = (): number => at(internals(guns).bones, m, EB.Main, tipRest).y;
    guns.sync(1, 1 / 60, cam, 0);
    expect(tipY()).toBeLessThan(0.6);
    gun.firedAt = world.time;
    const reload = 30;
    const step = (e: number): void => {
      world.time = gun.firedAt + e;
      for (const so of sq.soldiers) so.reload = Math.max(0, reload - e);
      guns.sync(1, 1 / 60, cam, 0);
    };
    step(rig.swing);
    expect(tipY()).toBeGreaterThan(rig.pivot[1] + rig.long * 0.85);
    step(4);
    const high = tipY();
    step(reload * 0.5);
    const mid = tipY();
    step(reload);
    expect(mid).toBeLessThan(high);
    expect(tipY()).toBeLessThan(0.6);
    // The stone is back in the sling once loaded, and gone from it while the arm winds down.
    const st = internals(guns).list[0]!;
    expect(st.p).toBe(1);
    guns.dispose();
  });

  it('snaps a bolt thrower string forward on the shot and winds the slider back over the reload', () => {
    const { world, sq, guns, cam } = setup('en_ballista');
    const m = model('ballista');
    const rig = m.rig!;
    if (rig.kind !== 'bolt') throw new Error('not a bolt thrower');
    const gun = sq.gun!;
    const slider = (): number => at(internals(guns).bones, m, EB.Slider, [0, rig.stringY, rig.nockZ]).z;
    const shotScale = (): number => Math.hypot(internals(guns).bones[EB.Shot * 12]!, internals(guns).bones[EB.Shot * 12 + 4]!, internals(guns).bones[EB.Shot * 12 + 8]!);
    guns.sync(1, 1 / 60, cam, 0);
    // Ready: drawn back with a bolt in the groove.
    expect(slider()).toBeLessThan(rig.drawZ + 0.3);
    expect(shotScale()).toBeCloseTo(1, 4);
    gun.firedAt = world.time;
    const reload = 16;
    const step = (e: number): void => {
      world.time = gun.firedAt + e;
      for (const so of sq.soldiers) so.reload = Math.max(0, reload - e);
      guns.sync(1, 1 / 60, cam, 0);
    };
    step(0.1);
    expect(shotScale()).toBe(0);
    step(reload * 0.21);
    expect(slider()).toBeGreaterThan(rig.nockZ - 0.3);
    step(reload * 0.6);
    const mid = slider();
    expect(mid).toBeLessThan(rig.nockZ - 0.3);
    expect(mid).toBeGreaterThan(rig.drawZ + 0.1);
    step(reload);
    expect(slider()).toBeLessThan(rig.drawZ + 0.05);
    expect(shotScale()).toBeCloseTo(1, 4);
    guns.dispose();
  });

  it('kicks a bombard back harder than a field gun', () => {
    const { world, sq, guns, cam } = setup('en_bombard');
    const gun = sq.gun!;
    guns.sync(1, 1 / 60, cam, 0);
    const z0 = internals(guns).bones[11]!;
    gun.firedAt = world.time - 0.08;
    guns.sync(1, 1 / 60, cam, 0);
    expect(z0 - internals(guns).bones[11]!).toBeGreaterThan(0.7);
    gun.firedAt = world.time - 3;
    guns.sync(1, 1 / 60, cam, 0);
    expect(internals(guns).bones[11]!).toBeCloseTo(z0, 4);
    guns.dispose();
  });

  it('strikes a ram once per firedAt and draws the log back for the next blow', () => {
    const { world, sq, guns, cam } = setup('eg_ram');
    const m = model('ram_egypt');
    const rig = m.rig!;
    if (rig.kind !== 'ram') throw new Error('not a ram');
    const gun = sq.gun!;
    sq.targetBuilding = 9;
    for (let i = 0; i < 90; i++) guns.sync(1, 1 / 30, cam, 0);
    const st = internals(guns).list[0]!;
    expect(st.log).toBeCloseTo(rig.back, 3);
    gun.firedAt = world.time;
    let strikes = 0;
    let wasForward = false;
    const t0 = world.time;
    for (let f = 0; f <= 300; f++) {
      world.time = t0 + f / 30;
      guns.sync(1, 1 / 30, cam, 0);
      const forward = st.log > rig.strike - 0.02;
      if (forward && !wasForward) strikes++;
      wasForward = forward;
    }
    expect(strikes).toBe(1);
    expect(st.log).toBeCloseTo(rig.back, 3);
    // The log hangs level: the head's height follows the pendulum.
    const head = posedVerts(m, internals(guns).bones, EB.Main).reduce((a, v) => (v.z > a.z ? v : a));
    expect(head.z).toBeLessThan(m.muzzle[2] - 0.6);
    // A second blow is a second strike.
    gun.firedAt = world.time;
    const t1 = world.time;
    world.time = t1 + RAM_STRIKE;
    guns.sync(1, 1 / 30, cam, 0);
    expect(st.log).toBeCloseTo(rig.strike, 2);
    guns.dispose();
  });

  it('raises the ladder while deployed and lowers it when not', () => {
    const { sq, guns, cam } = setup('eg_ladder_crew');
    const m = model('ladder');
    const rig = m.rig!;
    if (rig.kind !== 'ladder') throw new Error('not a ladder');
    const gun = sq.gun!;
    gun.deployed = false;
    guns.sync(1, 1 / 30, cam, 0);
    const st = internals(guns).list[0]!;
    expect(st.raise).toBe(0);
    const top = (): THREE.Vector3 => at(internals(guns).bones, m, EB.Main, [0, rig.hinge[1], rig.hinge[2] - rig.length]);
    expect(top().y).toBeLessThan(1.5);
    gun.deployed = true;
    for (let i = 0; i < 30 * 3; i++) guns.sync(1, 1 / 30, cam, 0);
    expect(st.raise).toBeGreaterThan(0.3);
    expect(st.raise).toBeLessThan(0.7);
    for (let i = 0; i < 30 * 5; i++) guns.sync(1, 1 / 30, cam, 0);
    expect(st.raise).toBeCloseTo(1, 9);
    expect(top().distanceTo(new THREE.Vector3(...m.muzzle))).toBeLessThan(0.01);
    gun.deployed = false;
    for (let i = 0; i < 30 * 3; i++) guns.sync(1, 1 / 30, cam, 0);
    expect(st.raise).toBe(0);
    guns.dispose();
  });

  it('stows an engine while it moves: arms lowered, no stone, wheels rolling with distance', () => {
    const { sq, guns, cam } = setup('en_trebuchet');
    const m = model('trebuchet');
    const gun = sq.gun!;
    gun.deployed = false;
    gun.setupLeft = 40;
    guns.sync(1, 1 / 60, cam, 0);
    const st = internals(guns).list[0]!;
    expect(st.limb).toBe(1);
    const b = internals(guns).bones;
    // Stone collapsed while stowed.
    expect(Math.hypot(b[EB.Shot * 12]!, b[EB.Shot * 12 + 4]!, b[EB.Shot * 12 + 8]!)).toBe(0);
    const w0 = st.wheelL;
    gun.prevPos.z = gun.pos.z;
    gun.pos.z += 1.0;
    guns.sync(1, 1 / 60, cam, 0);
    expect(st.wheelL - w0).toBeCloseTo(1.0 / m.wheelR, 4);
    // A sledge has no wheels to turn.
    expect(model('oyumi').wheelR).toBe(0);
    expect(model('ozutsu').wheelR).toBe(0);
    guns.dispose();
  });

  it('leaves engines as broken wrecks that sink fully under before they go', () => {
    for (const key of ['warwolf', 'ram', 'ladder', 'ballista', 'scorpio', 'onager'] as const) {
      const m = model(key);
      // Wreck pose: everything below the sinking depth and nothing deep under the ground.
      const b = poseOf(m, () => 10, true);
      const verts = posedVerts(m, b);
      const top = Math.max(...verts.map((v) => v.y));
      const low = Math.min(...verts.map((v) => v.y));
      expect(top, key).toBeLessThan(Math.max(m.built.max[1], 0) + 1.5);
      expect(low, key).toBeGreaterThan(-0.5);
    }
    const { world, guns, cam } = setup('en_warwolf');
    guns.sync(1, 1 / 60, cam, 0);
    world.squads.splice(0, 1);
    for (let i = 0; i < 30 * 62.9; i++) guns.sync(1, 1 / 30, cam, 0);
    expect(guns.stats.wrecks).toBe(1);
    const batch = (guns as unknown as { batches: { mesh: THREE.InstancedMesh }[] }).batches[PIECE_KEYS.indexOf('warwolf')]!;
    expect(batch.mesh.count).toBe(1);
    const rig = model('warwolf').rig as ArmRig;
    // Sunk at least as deep as the raised short arm of the wreck stands.
    expect(5 - batch.mesh.instanceMatrix.array[13]!).toBeGreaterThan(rig.pivot[1] + rig.short * Math.sin(-rig.cocked));
    for (let i = 0; i < 30; i++) guns.sync(1, 1 / 30, cam, 0);
    expect(guns.stats.wrecks).toBe(0);
    guns.dispose();
  });

  it.skipIf(!process.env.PERF)('poses 60 engines in well under a millisecond per frame', () => {
    const world = new World(flatMap(200), { players: PLAYERS, seed: 1 });
    const keys = ENGINE_KEYS;
    for (let i = 0; i < 60; i++) world.spawnSquad(i % 2, UNIT_OF[keys[i % keys.length] as keyof typeof UNIT_OF], { x: 40 + (i % 10) * 12, z: 40 + Math.floor(i / 10) * 20 }, 0);
    world.time = 100;
    const guns = new GunRenderer(new THREE.Scene(), world);
    const cam = new THREE.PerspectiveCamera(70, 1, 0.5, 2000);
    cam.position.set(100, 150, -20);
    cam.lookAt(100, 0, 90);
    cam.updateMatrixWorld();
    for (const sq of world.squads) sq.gun!.firedAt = 99;
    for (let i = 0; i < 60; i++) guns.sync(0.5, 1 / 60, cam, 0);
    const t0 = performance.now();
    const frames = 300;
    for (let i = 0; i < frames; i++) {
      world.time += 1 / 60;
      guns.sync(0.5, 1 / 60, cam, 0);
    }
    const ms = (performance.now() - t0) / frames;
    expect(guns.stats.drawn).toBeGreaterThan(30);
    expect(ms).toBeLessThan(0.5);
    guns.dispose();
  });
});
