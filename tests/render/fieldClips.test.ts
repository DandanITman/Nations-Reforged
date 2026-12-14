// Field work clips (docs/TECH.md section 30): foot soldiers digging in work with their own weapon
// (tamping with a shaft, pounding with a pommel, a gun butt or a fist), engineers with their tools;
// every work clip with a blow plays on the shared work beat and rests through a skipped beat. The
// pose sheets at the end are a dev tool, opt in:
//   POSE_SHEETS=./.shots/poses npx vitest run tests/render/fieldClips.test.ts

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getUnitType } from '../../src/data/units';
import { sampleAct, type ActClip } from '../../src/render/units/anim/act';
import { Animator, FootLock, type Root } from '../../src/render/units/anim/Animator';
import { beatOfWork, Work, workClip, workOfBeat } from '../../src/render/units/anim/clipsWork';
import { combatSetFor, type CombatSet } from '../../src/render/units/anim/combatSet';
import { SoldierAnim } from '../../src/render/units/anim/SoldierAnim';
import { workTime } from '../../src/render/units/anim/WorkLayer';
import { buildVisual } from '../../src/render/units/build';
import { Bone, bonePoint, BONES_SIZE, GRIP, HEEL, liftBones, MAT_SIZE, POSE_SIZE, solvePose, TOE } from '../../src/render/units/rig';
import { VISUALS } from '../../src/render/units/visuals';
import { beatIndex, beatSkipped, beatTime, workKey } from '../../src/render/workBeat';
import { Canvas, drawPose, sheet, type Hands } from './poseSheet';

const sets = new Map<string, CombatSet>();
/** The clip set the unit renderer gives a unit type. */
function setOf(id: string): CombatSet {
  let s = sets.get(id);
  if (s === undefined) {
    const t = getUnitType(id);
    const def = VISUALS[t.visual];
    s = combatSetFor(def.weapon, def.shield, t.mount === 'horse' || t.mount === 'cart', buildVisual(def), { melee: t.melee, gun: t.gun });
    sets.set(id, s);
  }
  return s;
}

/** Bones of a clip at time t, planted on the lowest sole point (flat ground at y = 0). */
function planted(c: ActClip, t: number): Float32Array {
  const pose = new Float32Array(POSE_SIZE);
  sampleAct(c, t, pose);
  const bones = new Float32Array(BONES_SIZE);
  solvePose(pose, bones);
  let low = Infinity;
  const o = { x: 0, y: 0, z: 0 };
  for (const b of [Bone.ShinL, Bone.ShinR]) {
    for (const p of [HEEL, TOE]) {
      bonePoint(bones, b, p, o);
      low = Math.min(low, o.y);
    }
  }
  liftBones(bones, -low);
  return bones;
}

/** A point `s` meters along the right hand item (negative: behind the fist), model space. */
function itemPoint(bones: Float32Array, axis: readonly number[], s: number): { x: number; y: number; z: number } {
  const f = { x: 0, y: 0, z: 0 };
  bonePoint(bones, Bone.ForearmR, GRIP, f);
  const o = Bone.ForearmR * MAT_SIZE;
  return {
    x: f.x + (bones[o]! * axis[0]! + bones[o + 1]! * axis[1]! + bones[o + 2]! * axis[2]!) * s,
    y: f.y + (bones[o + 4]! * axis[0]! + bones[o + 5]! * axis[1]! + bones[o + 6]! * axis[2]!) * s,
    z: f.z + (bones[o + 8]! * axis[0]! + bones[o + 9]! * axis[1]! + bones[o + 10]! * axis[2]!) * s,
  };
}

function fist(bones: Float32Array): { x: number; y: number; z: number } {
  const f = { x: 0, y: 0, z: 0 };
  bonePoint(bones, Bone.ForearmR, GRIP, f);
  return f;
}

const allFinite = (a: ArrayLike<number>): boolean => {
  for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i]!)) return false;
  return true;
};

/** Foot soldiers of every weapon family that digs in. */
const DIGGERS = ['jp_yari_ashigaru', 'eg_fatimid_spear', 'en_pikeman', 'en_billman', 'en_man_at_arms', 'jp_bushi_archer', 'jp_teppo_ashigaru', 'en_briton_slinger', 'eg_naffatun'];

describe('field work clips', () => {
  it('every foot soldier family that digs in has a looping field clip with a blow and a rest', () => {
    const out = new Float32Array(POSE_SIZE);
    for (const id of DIGGERS) {
      const w = setOf(id).work;
      expect(w, id).not.toBeNull();
      const c = w!.hammer[0]!;
      expect(c.name.startsWith('field.'), id).toBe(true);
      // Spades and axes fall back on the same clip; no picks, no books.
      expect(workClip(w!, Work.Hoe, 0)).toBe(c);
      expect(workClip(w!, Work.Chop, 0)).toBe(c);
      expect(workClip(w!, Work.Pick, 0)).toBeNull();
      expect(workClip(w!, Work.Read, 0)).toBeNull();
      expect(c.cyclic).toBe(true);
      expect(c.hit).toBeGreaterThan(0);
      expect(c.rest).toBeGreaterThan(c.hit);
      expect(c.rest).toBeLessThan(c.dur);
      const first = c.keys[0]!.pose;
      const last = c.keys[c.keys.length - 1]!.pose;
      for (let i = 0; i < POSE_SIZE; i++) expect(Math.abs(first[i]! - last[i]!), `${id} channel ${i}`).toBeLessThan(1e-6);
      for (let t = 0; t < c.dur * 2; t += 0.041) {
        sampleAct(c, t, out);
        expect(allFinite(out), `${id} at ${t.toFixed(2)}`).toBe(true);
      }
    }
  });

  it('riders, gun and engine crews and generals have none; engineers keep their tools', () => {
    expect(setOf('jp_mounted_samurai').work).toBeNull();
    expect(setOf('en_saker').work).toBeNull();
    expect(setOf('jp_oyumi').work).toBeNull();
    const eng = setOf('jp_kanahori').work!;
    expect(eng.hoe!.name).toBe('work.hoe');
    expect(eng.chop!.name).toBe('work.chop');
    expect(eng.hammer.length).toBe(2);
  });

  it('a spearman drives his butt down at the blow (the earth, or a long stake), raised well clear before it', () => {
    for (const id of ['jp_yari_ashigaru', 'en_billman']) {
      const s = setOf(id);
      const c = s.work!.hammer[0]!;
      expect(c.name).toBe('field.tamp');
      const butt = s.buttR;
      expect(butt).toBeGreaterThan(0.5);
      const hit = itemPoint(planted(c, c.hit), s.axisR!, -butt);
      const up = itemPoint(planted(c, 0), s.axisR!, -butt);
      // The butt end comes down low in front of the feet at the blow, and never deep into the ground.
      expect(hit.y, id).toBeLessThan(0.4);
      expect(hit.y, id).toBeGreaterThan(-0.2);
      expect(hit.z, id).toBeGreaterThan(0.25);
      expect(up.y - hit.y, id).toBeGreaterThan(0.25);
      // The shaft stands near upright.
      const tip = itemPoint(planted(c, c.hit), s.axisR!, 1);
      const f = fist(planted(c, c.hit));
      expect(tip.y - f.y, id).toBeGreaterThan(0.85);
    }
  });

  it('pommels, gun butts and fists come down low before the kneeling soldier', () => {
    for (const id of ['en_man_at_arms', 'jp_teppo_ashigaru', 'jp_bushi_archer', 'en_briton_slinger']) {
      const c = setOf(id).work!.hammer[0]!;
      expect(c.legsReplace, id).toBe(true);
      const hit = fist(planted(c, c.hit));
      const up = fist(planted(c, 0));
      expect(hit.y, id).toBeLessThan(0.8);
      expect(hit.z, id).toBeGreaterThan(0.2);
      expect(up.y - hit.y, id).toBeGreaterThan(0.25);
    }
  });

  it('every field clip evaluates through the animator without NaN', () => {
    const anim = new Animator();
    const root: Root = { x: 10, y: 3, z: 10, cos: 1, sin: 0, scale: 1 };
    for (const id of DIGGERS) {
      const s = setOf(id);
      const a = new SoldierAnim(40);
      a.set = s;
      a.workKind = Work.Hammer;
      a.workClip = s.work!.hammer[0]!;
      a.work = 1;
      for (let f = 0; f < 90; f++) {
        anim.beginFrame(1 / 60, f / 60);
        anim.evaluate(a, s.carry, root, null, FootLock.Release);
        expect(allFinite(a.bones), `${id} frame ${f}`).toBe(true);
      }
    }
  });
});

describe('work clips on the shared beat', () => {
  it('maps work kinds and beats both ways', () => {
    for (const k of [Work.Hoe, Work.Chop, Work.Pick, Work.Hammer]) expect(workOfBeat(beatOfWork(k)!)).toBe(k);
    expect(beatOfWork(Work.Read)).toBeNull();
    expect(beatOfWork(Work.None)).toBeNull();
  });

  it('a clip strikes exactly on each beat and rests through a skipped one', () => {
    const tool = setOf('jp_citizen');
    const a = new SoldierAnim(5);
    a.set = tool;
    a.workKind = Work.Chop;
    a.workClip = tool.work!.chop;
    a.beatKey = workKey(77, 0);
    const c = a.workClip!;
    let struck = 0;
    let rested = 0;
    for (let n = 10; n < 60; n++) {
      const t = beatTime('chop', a.beatKey, n);
      expect(beatIndex('chop', a.beatKey, t + 1e-6)).toBe(n);
      const ct = workTime(a, t + 1e-7);
      if (beatSkipped(a.beatKey, n)) {
        expect(ct).toBeCloseTo(c.rest, 4);
        rested++;
      } else {
        expect(ct).toBeCloseTo(c.hit, 3);
        struck++;
      }
    }
    expect(struck).toBeGreaterThan(30);
    expect(rested).toBeGreaterThan(2);
  });

  it('reading keeps its own pace (no blow)', () => {
    const scholar = setOf('en_scholar');
    const a = new SoldierAnim(8);
    a.set = scholar;
    a.workKind = Work.Read;
    a.workClip = scholar.work!.read;
    expect(workTime(a, 10)).toBeCloseTo((10 + a.workOffset) * a.workRate, 6);
  });
});

const OUT = process.env.POSE_SHEETS ?? '';

describe.skipIf(OUT === '')('field work pose sheets', () => {
  it('draws the field clips of every digging family', () => {
    mkdirSync(OUT, { recursive: true });
    for (const id of DIGGERS) {
      const s = setOf(id);
      const h: Hands = { axisR: s.axisR, reachR: s.reachR || 0.5, axisL: s.axisL, reachL: s.reachL || 0.5 };
      sheet(join(OUT, `field-${id}.png`), [s.work!.hammer[0]!], h);
    }
    // The tamp at its blow, drawn with the measured butt.
    const s = setOf('jp_yari_ashigaru');
    const cv = new Canvas(660, 300);
    const pose = new Float32Array(POSE_SIZE);
    sampleAct(s.work!.hammer[0]!, s.work!.hammer[0]!.hit, pose);
    drawPose(cv, 330, 278, 105, pose, { axisR: s.axisR, reachR: 1.6, axisL: null, reachL: 0 });
    cv.save(join(OUT, 'field-tamp-hit.png'));
  });
});
