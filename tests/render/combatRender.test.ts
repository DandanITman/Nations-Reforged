// Combat rendering (docs/TECH.md section 15.8): clip sets, the combat layer, ragdolls, corpses and
// the unit renderer driven by sim actions and events. Runs three.js without a GPU.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { KIRIKOMI } from '../../src/data/japan';
import { UNIT_TYPES, type WeaponKind } from '../../src/data/units';
import { loopTime, playLength, sampleAct, type ActClip } from '../../src/render/units/anim/act';
import { carryFor } from '../../src/render/units/anim/carry';
import { Animator } from '../../src/render/units/anim/Animator';
import { clipFor, landSwing, stallCombat, strikeTime, updateCombat } from '../../src/render/units/anim/CombatLayer';
import { combatSetFor, type CombatSet } from '../../src/render/units/anim/combatSet';
import { Down, SoldierAnim } from '../../src/render/units/anim/SoldierAnim';
import { buildVisual } from '../../src/render/units/build';
import { buildBonePile, patchBonesShader } from '../../src/render/units/bones';
import { BONES_CAP, BONES_FADE, BONES_IN, BONES_KEEP, Corpses, CORPSE_CAP, CORPSE_DECAY, CORPSE_SINK } from '../../src/render/units/Corpses';
import { DECAY_STEPS } from '../../src/render/units/material';
import { Ragdoll, RagdollPool, RAG_STEP } from '../../src/render/units/ragdoll/Ragdoll';
import { Bone, BONES_SIZE, MAT_SIZE, POSE_SIZE, solvePose } from '../../src/render/units/rig';
import { UnitRenderer } from '../../src/render/units/UnitRenderer';
import { VISUALS } from '../../src/render/units/visuals';
import type { Soldier, Squad } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';
import { setupSandbox, SANDBOX_PLAYERS } from '../../src/game/sandbox';
import { generateMap } from '../../src/sim/map/generate';
import { flatMap, PLAYERS } from '../sim/helpers';

const setFor = (typeId: string): CombatSet => {
  const type = UNIT_TYPES.find((t) => t.id === typeId)!;
  const def = VISUALS[type.visual];
  return combatSetFor(def.weapon, def.shield, type.mount === 'horse', buildVisual(def));
};

/** A set for a weapon family with its authored item axes (no measured visual, e.g. gun crews). */
const kindSet = (kind: WeaponKind, shield = false, mounted = false): CombatSet =>
  combatSetFor(kind, shield, mounted, { ...buildVisual(VISUALS.jp_yari_ashigaru), heldR: null, heldL: null });

const allClips = (s: CombatSet): ActClip[] => [
  s.ready,
  ...s.swings,
  ...(s.rush ?? []),
  s.block,
  ...(s.aim ? [s.aim] : []),
  ...(s.fire ? [s.fire] : []),
  ...s.reload,
  s.brace,
  s.hit,
  s.evade,
  ...(s.duck ? [s.duck] : []),
  s.charge,
  s.flee,
  s.knock,
  s.getUpBack,
  s.getUpFront,
  s.fallBack,
  s.fallFwd,
  s.crumple,
  s.flinch,
  s.jolt,
];

/** Largest deviation of a 3x3 rotation block from orthonormal. */
function orthoError(m: Float32Array): number {
  let worst = 0;
  for (let o = 0; o < BONES_SIZE; o += MAT_SIZE) {
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        const d = m[o + i]! * m[o + j]! + m[o + 4 + i]! * m[o + 4 + j]! + m[o + 8 + i]! * m[o + 8 + j]!;
        worst = Math.max(worst, Math.abs(d - (i === j ? 1 : 0)));
      }
    }
  }
  return worst;
}

function fakeSoldier(id: number): Soldier {
  return {
    id,
    slot: 0,
    alive: true,
    pos: { x: 0, z: 0 },
    prevPos: { x: 0, z: 0 },
    facing: 0,
    prevFacing: 0,
    speed: 0,
    gait: 'idle',
    stride: 0,
    wounds: 0,
    action: 'none',
    actionStart: 0,
    actionDur: 0,
    foe: -1,
    reload: 0,
    fatigue: 0,
    diedAt: -1,
  };
}

describe('combat clip sets', () => {
  it('bake for every unit type and family with finite poses and strikes inside the swings', () => {
    const sets = UNIT_TYPES.map((t) => setFor(t.id));
    for (const kind of ['spear', 'polearm', 'sword', 'bow', 'gun', 'lance', 'rammer'] as const) {
      sets.push(kindSet(kind), kindSet(kind, true, true));
    }
    const out = new Float32Array(POSE_SIZE);
    const bad: string[] = [];
    for (const s of sets) {
      expect(s.swings.length).toBeGreaterThanOrEqual(2);
      for (const c of allClips(s)) {
        if (!(c.dur > 0)) bad.push(`${c.name}: no length`);
        for (const k of c.keys) if (!k.pose.every(Number.isFinite)) bad.push(`${c.name}: key ${k.t}`);
        for (let t = -0.1; t < c.dur + 0.2; t += 0.05) {
          sampleAct(c, t, out);
          if (!out.every(Number.isFinite)) bad.push(`${c.name}: sample ${t.toFixed(2)}`);
        }
      }
      for (const sw of s.swings) {
        expect(sw.hit).toBeGreaterThan(0.15);
        expect(sw.hit).toBeLessThan(sw.dur);
        expect(sw.minPlay).toBeGreaterThan(sw.hit);
      }
    }
    expect(bad).toEqual([]);
  }, 30000);

  it('ranged families have aim, fire and reload; melee families brace and block', () => {
    const bow = setFor('jp_bushi_archer');
    expect(bow.aim && bow.fire && bow.reload.length === 1).toBeTruthy();
    const crew = kindSet('rammer');
    expect(crew.reload.length).toBe(2);
    expect(crew.aim && crew.fire).toBeTruthy();
    const gun = kindSet('gun');
    expect(gun.aim && gun.fire && gun.reload[0]!.fill).toBeTruthy();
    const spear = setFor('jp_yari_ashigaru');
    expect(spear.aim).toBeNull();
    expect(spear.brace.hold && spear.brace.legsReplace).toBe(true);
  });

  it('riders hold the reins with a free hand and rock in the saddle when knocked down', () => {
    const samurai = setFor('jp_mounted_samurai');
    expect(samurai.mounted).toBe(true);
    expect(samurai.knock.name).toBe('rider.rock');
    const foot = setFor('jp_yari_ashigaru');
    expect(foot.knock.name).toBe('fall.back');
  });

  it('riders keep their hips on the saddle while they shoot', () => {
    const type = UNIT_TYPES.find((t) => t.id === 'eg_mamluk_horse_archer')!;
    const set = setFor(type.id);
    const sq = { retreating: false, type, target: -1, engaged: false, charging: false, gun: null } as unknown as Squad;
    const seat = { y: 1.4, pitch: 0, roll: 0, phase: 0, gallop: 0 };
    const anim = new Animator();
    const st = new SoldierAnim(5);
    st.set = set;
    st.mounted = true;
    anim.beginFrame(1 / 60, 0);
    anim.evaluateRider(st, set.carry, seat);
    const rest = st.bones.slice();
    const so = fakeSoldier(5);
    so.action = 'aim';
    so.actionDur = 1.2;
    for (let i = 0; i < 70; i++) {
      anim.beginFrame(1 / 60, i / 60);
      updateCombat(st, so, sq, i / 60, 1 / 60);
    }
    anim.evaluateRider(st, set.carry, seat);
    // The draw turns the chest, not the hips: knees and feet stay where they grip the horse.
    for (const b of [8, 10]) {
      for (const c of [3, 7, 11]) expect(Math.abs(st.bones[b * MAT_SIZE + c]! - rest[b * MAT_SIZE + c]!)).toBeLessThan(0.01);
    }
  });

  it('a loop region repeats inside the play time', () => {
    const gun = kindSet('rammer').reload[0]!;
    const span = gun.loopB - gun.loopA;
    expect(span).toBeGreaterThan(0);
    expect(playLength(gun, 3)).toBeCloseTo(gun.dur + 2 * span, 6);
    // Two loops in, the clip time is back inside the loop region; after the loops it continues.
    expect(loopTime(gun, gun.loopA + span * 1.5, 3)).toBeCloseTo(gun.loopA + span * 0.5, 6);
    expect(loopTime(gun, playLength(gun, 3) - 0.01, 3)).toBeCloseTo(gun.dur - 0.01, 6);
  });
});

describe('combat layer', () => {
  const set = setFor('en_man_at_arms');
  const sq = { retreating: false, type: UNIT_TYPES.find((t) => t.id === 'en_man_at_arms')!, target: -1, engaged: false, charging: false, gun: null } as unknown as Squad;

  it('plays the swing for a sim swing and lands the blow at the clip strike', () => {
    const st = new SoldierAnim(7);
    st.set = set;
    const so = fakeSoldier(7);
    so.action = 'swing';
    so.actionStart = 10;
    so.actionDur = 0.8;
    updateCombat(st, so, sq, 10, 1 / 60);
    const clip = clipFor(set, so, false)!;
    expect(st.cur.clip).toBe(clip);
    // The strike key lands a fixed share into the swing time (where the sim lands the blow).
    expect(strikeTime(set, so)).toBeCloseTo(10 + 0.8 * 0.56, 6);
    // A long swing time does not slow the clip below its limit.
    so.actionDur = 3;
    expect(strikeTime(set, so)).toBeCloseTo(10 + clip.hit / 0.6, 6);
  });

  it.each(['jp_samurai', 'jp_sohei', 'jp_bronze_sword'])('Kirikomi draws and reverses at the two sim strikes for %s', (unit) => {
    const st = new SoldierAnim(11);
    const set = st.set = setFor(unit);
    const so = fakeSoldier(11);
    so.action = 'swing';
    so.actionStart = 10;
    so.actionDur = KIRIKOMI.swingDur;
    for (const name of ['kirikomi.draw', 'kirikomi.return']) {
      updateCombat(st, so, sq, so.actionStart, 1 / 60);
      const clip = st.cur.clip!;
      expect(clip.name).toBe(name);
      expect(strikeTime(set, so)).toBeCloseTo(so.actionStart + KIRIKOMI.swingHit);
      expect(st.cur.time(so.actionStart + KIRIKOMI.swingHit)).toBeCloseTo(clip.hit);
      so.actionStart += so.actionDur;
    }
    so.actionDur = 0.8;
    updateCombat(st, so, sq, so.actionStart, 1 / 60);
    expect(set.swings).toContain(st.cur.clip);
  });

  it('a blow reported as it lands snaps a late swing to its strike', () => {
    const st = new SoldierAnim(11);
    st.set = set;
    const so = fakeSoldier(11);
    so.action = 'swing';
    so.actionStart = 10;
    so.actionDur = 0.8;
    updateCombat(st, so, sq, 10, 1 / 60);
    const clip = st.cur.clip!;
    st.cur.rate *= 0.8;
    const now = 10 + 0.4;
    expect(st.cur.time(now)).toBeLessThan(clip.hit);
    landSwing(st, so, now);
    expect(st.cur.time(now)).toBeCloseTo(clip.hit, 6);
  });

  it('a new action waits for a strike to land, and the stance stays up in a duel', () => {
    const st = new SoldierAnim(8);
    st.set = set;
    const so = fakeSoldier(8);
    so.foe = 3;
    so.action = 'swing';
    so.actionStart = 5;
    so.actionDur = 0.8;
    updateCombat(st, so, sq, 5, 1 / 60);
    const swing = st.cur.clip!;
    so.action = 'block';
    so.actionStart = 5.1;
    updateCombat(st, so, sq, 5.1, 1 / 60);
    expect(st.cur.clip).toBe(swing);
    updateCombat(st, so, sq, 5 + swing.minPlay / st.cur.rate + 0.01, 1 / 60);
    expect(st.cur.clip).toBe(set.block);
    expect(st.prev.clip).toBe(swing);
    for (let i = 0; i < 60; i++) updateCombat(st, so, sq, 6 + i / 60, 1 / 60);
    expect(st.ready).toBeGreaterThan(0.9);
  });

  it('a clip that starts during hit-stop waits for the freeze to end', () => {
    const st = new SoldierAnim(12);
    st.set = set;
    const so = fakeSoldier(12);
    so.action = 'hit';
    so.actionStart = 20;
    so.actionDur = 0.4;
    // Three frozen frames: the action is followed, but its clock does not run.
    for (let f = 0; f < 3; f++) {
      updateCombat(st, so, sq, 20 + f / 60, 0);
      stallCombat(st, 1 / 60);
    }
    expect(st.cur.clip).toBe(set.hit);
    expect(st.cur.w).toBe(0);
    expect(st.cur.time(20 + 3 / 60)).toBeLessThanOrEqual(1e-9);
    updateCombat(st, so, sq, 20 + 4 / 60, 1 / 60);
    expect(st.cur.time(20 + 4 / 60)).toBeCloseTo(1 / 60, 6);
    expect(st.cur.w).toBeGreaterThan(0);
  });

  it('a reload stretches over the reload time', () => {
    const crewSet = kindSet('rammer');
    const crewSq = { ...sq, type: UNIT_TYPES.find((t) => t.id === 'en_saker')! } as unknown as Squad;
    const st = new SoldierAnim(9);
    st.set = crewSet;
    const so = fakeSoldier(9);
    so.action = 'reload';
    so.actionStart = 0;
    so.actionDur = 30;
    updateCombat(st, so, crewSq, 0, 1 / 60);
    const c = st.cur;
    expect(c.clip).toBe(crewSet.reload[0]);
    expect(c.loops).toBeGreaterThan(1);
    // Never slower than the slowest rate, so the motion stays readable; the rest is a hold.
    expect(playLength(c.clip!, c.loops) / c.rate).toBeLessThanOrEqual(30 + 1e-6);
  });
});

describe('ragdoll', () => {
  const map = flatMap(200);
  const ground = 5;

  it('falls from a standing pose, settles on the ground and sleeps', () => {
    const set = setFor('jp_yari_ashigaru');
    const bones = new Float32Array(BONES_SIZE);
    const pose = new Float32Array(POSE_SIZE);
    pose.set(set.carry.base);
    solvePose(pose, bones);
    const r = new Ragdoll();
    r.init(bones, 100, ground, 100, 1, 0, 1, [0, 3.4, 0.1], null, map);
    r.push(0, -1, 0.4, 0, 1, 1, false);
    let steps = 0;
    while (r.awake && steps < 1000) {
      r.step(map);
      steps++;
    }
    expect(r.awake).toBe(false);
    expect(steps * RAG_STEP).toBeLessThan(8.01);
    // Lying: every point on or above the ground, the pelvis low.
    for (let i = 0; i < r.x.length / 3; i++) expect(r.x[i * 3 + 1]!).toBeGreaterThanOrEqual(ground - 1e-6);
    expect(r.x[1]! - ground).toBeLessThan(0.35);
    // Pushed toward -z: the body went that way.
    expect(r.x[2]!).toBeLessThan(100);
    const out = new Float32Array(BONES_SIZE);
    r.write(out);
    expect(orthoError(out)).toBeLessThan(1e-3);
    for (let i = 0; i < BONES_SIZE; i++) expect(Number.isFinite(out[i]!)).toBe(true);
  });

  it('Kirikomi separates the two pieces without stretching either, then the pooled rig resets', () => {
    const bones = new Float32Array(BONES_SIZE);
    solvePose(carryFor('sword', true).base, bones);
    const out = new Float32Array(BONES_SIZE);
    const r = new Ragdoll();
    const gap = (a: number, b: number) => Math.hypot(...[3, 7, 11].map((i) => out[a * MAT_SIZE + i]! - out[b * MAT_SIZE + i]!));
    for (const cut of [true, false]) {
      r.init(bones, 100, ground, 100, 1, 0, 1, null, null, map);
      r.push(0, -1, 0.3, 0, 1, 1, false, cut);
      for (let t = 0; t < 0.45; t += RAG_STEP) {
        r.step(map);
        r.write(out);
        expect(orthoError(out)).toBeLessThan(1e-3);
        expect(gap(Bone.Pelvis, Bone.ThighL)).toBeLessThan(0.16);
        expect(gap(Bone.Torso, Bone.Head)).toBeLessThan(0.7);
      }
      if (cut) expect(gap(Bone.Pelvis, Bone.Torso)).toBeGreaterThan(0.65);
      else expect(gap(Bone.Pelvis, Bone.Torso)).toBeCloseTo(0.07);
    }
  });

  it('starts from the exact pose it was given', () => {
    const bones = new Float32Array(BONES_SIZE);
    const pose = new Float32Array(POSE_SIZE);
    pose.set(carryFor('sword', true).base);
    solvePose(pose, bones);
    const r = new Ragdoll();
    r.init(bones, 50, ground, 60, 1, 0, 1, null, null, map);
    const out = new Float32Array(BONES_SIZE);
    r.write(out);
    for (let o = 0; o < BONES_SIZE; o += MAT_SIZE) {
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) expect(out[o + i * 4 + j]!).toBeCloseTo(bones[o + i * 4 + j]!, 4);
      expect(out[o + 3]! + r.ax - 50).toBeCloseTo(bones[o + 3]!, 4);
      expect(out[o + 7]! + r.ay - ground).toBeCloseTo(bones[o + 7]!, 4);
      expect(out[o + 11]! + r.az - 60).toBeCloseTo(bones[o + 11]!, 4);
    }
  });

  it('a pool hands out at most its capacity', () => {
    const pool = new RagdollPool(2);
    const a = pool.acquire();
    const b = pool.acquire();
    expect(a && b).toBeTruthy();
    expect(pool.acquire()).toBeNull();
    pool.release(a!);
    expect(pool.acquire()).toBe(a);
  });
});

describe('corpses', () => {
  /** A stand-in visual batch that keeps what each body was written with. */
  const fakeBatch = (): { count: number; radius: number; ys: number[]; tones: number[]; write: (...a: number[]) => void } => {
    const b = {
      count: 0,
      radius: 1,
      ys: [] as number[],
      tones: [] as number[],
      write: (_i: number, _bones: unknown, _x: number, y: number, _z: number, _c: number, _s: number, _k: number, _r: number, _g: number, _b: number, tone: number): void => {
        b.ys.push(y);
        b.tones.push(tone);
      },
    };
    return b;
  };
  const everywhere = (): THREE.Frustum => new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().makeOrthographic(-2000, 2000, 2000, -2000, -2000, 2000));

  it('keep at most the cap lying: the oldest sink away to bones, which lie, fade and go', () => {
    const set = setFor('jp_yari_ashigaru');
    const corpses = new Corpses(new RagdollPool(4));
    const batch = { count: 0 } as never;
    for (let i = 0; i < CORPSE_CAP + 50; i++) {
      const c = corpses.add(i + 1, batch, i * 0.01);
      c.fall = set.fallBack;
      c.fallAt = i * 0.01;
    }
    corpses.update(7);
    expect(corpses.lyingCount).toBe(CORPSE_CAP);
    expect(corpses.bodyCount).toBe(CORPSE_CAP + 50);
    corpses.update(7 + CORPSE_SINK + 0.1);
    expect(corpses.bodyCount).toBe(CORPSE_CAP);
    expect(corpses.bonesCount).toBe(50);
    expect(corpses.count).toBe(CORPSE_CAP + 50);
    corpses.update(7 + CORPSE_DECAY);
    expect(corpses.lyingCount).toBe(0);
    // The 50 sent early have lain their time and gone.
    expect(corpses.bonesCount).toBe(CORPSE_CAP);
    corpses.update(7 + CORPSE_DECAY + BONES_KEEP + BONES_FADE + 0.1);
    expect(corpses.count).toBe(0);
  });

  it('keep at most the cap of bones: the oldest piles fade out early', () => {
    const corpses = new Corpses(new RagdollPool(0));
    const batch = { count: 0 } as never;
    const wave = 400;
    for (let i = 0; i < wave; i++) corpses.add(i + 1, batch, 0);
    corpses.update(10);
    for (let i = 0; i < wave; i++) corpses.add(wave + i + 1, batch, 10);
    const t = 10 + CORPSE_DECAY + 1;
    corpses.update(t);
    expect(corpses.lyingCount).toBe(0);
    expect(corpses.bonesCount).toBe(2 * wave);
    expect(2 * wave).toBeGreaterThan(BONES_CAP);
    corpses.update(t + BONES_FADE + 0.1);
    expect(corpses.bonesCount).toBe(BONES_CAP);
  });

  it('a body darkens and settles as it rots, sinks away, and leaves a pile of bones that fades out', () => {
    const corpses = new Corpses(new RagdollPool(0));
    const scene = new THREE.Scene();
    corpses.setScene(scene);
    const b = fakeBatch();
    const c = corpses.add(7, b as never, 0);
    c.x = 50;
    c.y = 2;
    c.z = 60;
    c.tone = 0.4;
    const view = everywhere();
    const frame = (now: number): void => {
      b.count = 0;
      corpses.update(now);
      corpses.tally();
      b.count = 0;
      corpses.write(view, now);
    };
    const levelAt = (i: number): number => Math.floor(Math.trunc(b.tones[i]! * 0.5) / 16);
    for (const t of [0.5, CORPSE_DECAY * 0.25, CORPSE_DECAY * 0.5, CORPSE_DECAY * 0.9]) frame(t);
    expect(b.tones).toHaveLength(4);
    // The tone and item group survive under the decay level, which climbs to near the top.
    for (let i = 0; i < 4; i++) expect(b.tones[i]! - 2 * Math.floor(b.tones[i]! * 0.5)).toBeCloseTo(0.4, 5);
    expect(levelAt(0)).toBeLessThan(2);
    expect(levelAt(1)).toBeGreaterThan(levelAt(0));
    expect(levelAt(2)).toBeGreaterThan(levelAt(1));
    expect(levelAt(3)).toBeGreaterThan(DECAY_STEPS * 0.9);
    expect(levelAt(3)).toBeLessThanOrEqual(DECAY_STEPS);
    expect(b.ys[0]).toBeCloseTo(2, 1);
    expect(b.ys[3]).toBeLessThan(b.ys[0]!);
    expect(corpses.pilesDrawn).toBe(0);
    // The last seconds: it sinks away while the bones come.
    frame(CORPSE_DECAY - BONES_IN / 2);
    expect(b.ys[4]).toBeLessThan(b.ys[3]! - 0.1);
    expect(corpses.pilesDrawn).toBe(1);
    // Bones only.
    b.ys.length = 0;
    frame(CORPSE_DECAY + 1);
    expect(b.ys).toHaveLength(0);
    expect(corpses.bodyCount).toBe(0);
    expect(corpses.pilesDrawn).toBe(1);
    const mesh = scene.getObjectByName('bones:human') as THREE.InstancedMesh;
    expect(mesh.visible).toBe(true);
    // The pile lies where the body lay.
    const m = new THREE.Matrix4();
    mesh.getMatrixAt(0, m);
    const at = new THREE.Vector3().setFromMatrixPosition(m);
    expect(at.y).toBe(2);
    expect(Math.hypot(at.x - 50, at.z - 60)).toBeLessThan(1.5);
    // Fading out, then gone.
    frame(CORPSE_DECAY + BONES_KEEP + BONES_FADE / 2);
    expect(corpses.pilesDrawn).toBe(1);
    const fade = mesh.geometry.getAttribute('bFade') as THREE.InstancedBufferAttribute;
    expect(fade.getX(0)).toBeGreaterThan(0.3);
    expect(fade.getX(0)).toBeLessThan(0.7);
    frame(CORPSE_DECAY + BONES_KEEP + BONES_FADE + 0.1);
    expect(corpses.count).toBe(0);
    expect(mesh.visible).toBe(false);
    corpses.clear();
    expect(scene.getObjectByName('bones:human')).toBeUndefined();
  });

  it('bone piles are low poly and patch the Lambert shader', () => {
    for (const kind of ['human', 'horse'] as const) {
      const built = buildBonePile(kind);
      expect(built.triangles).toBeGreaterThan(50);
      expect(built.triangles).toBeLessThan(kind === 'horse' ? 600 : 400);
      expect(built.geometry.getAttribute('color')).toBeDefined();
    }
    expect(buildBonePile('horse').radius).toBeGreaterThan(buildBonePile('human').radius * 1.3);
    const sh = { vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
    patchBonesShader(sh);
    expect(sh.vertexShader).toContain('vBoneFade = bFade;');
    expect(sh.fragmentShader).toContain('vBoneFade <=');
  });
});

/** A small battle on a flat map, driven by hand: no sim combat. */
function battle(): { world: World; renderer: UnitRenderer; camera: THREE.PerspectiveCamera; step: (frames: number) => void } {
  const world = new World(flatMap(300), { players: PLAYERS, seed: 3 });
  world.spawnSquad(0, 'jp_yari_ashigaru', { x: 140, z: 140 }, 0);
  world.spawnSquad(1, 'en_man_at_arms', { x: 140, z: 146 }, Math.PI);
  world.spawnSquad(0, 'jp_mounted_samurai', { x: 120, z: 140 }, 0);
  world.spawnSquad(1, 'en_longbowman', { x: 160, z: 150 }, Math.PI);
  world.spawnSquad(0, 'jp_kunikuzushi', { x: 130, z: 125 }, 0);
  const scene = new THREE.Scene();
  const renderer = new UnitRenderer(scene, world);
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 3000);
  camera.position.set(140, 30, 100);
  camera.lookAt(140, 5, 140);
  camera.updateMatrixWorld();
  let acc = 0;
  const step = (frames: number): void => {
    for (let f = 0; f < frames; f++) {
      acc += 1 / 60;
      while (acc >= SIM_DT) {
        acc -= SIM_DT;
        world.tick++;
        world.time += SIM_DT;
        for (const sq of world.squads) for (const so of sq.soldiers) {
          so.prevPos.x = so.pos.x;
          so.prevPos.z = so.pos.z;
          so.prevFacing = so.facing;
        }
      }
      renderer.sync(acc / SIM_DT, 1 / 60, camera, 0);
    }
  };
  return { world, renderer, camera, step };
}

type Internals = {
  states: (SoldierAnim | undefined)[];
  corpses: Corpses;
  ragdolls: RagdollPool;
};

describe('unit renderer in battle', () => {
  it.each(['en_musketeer', 'jp_teppo_ashigaru', 'eg_tufekci', 'ro_handgunner'])('%s fires standing, drops under the second rank and rises to finish loading', (id) => {
    const world = new World(flatMap(300), { players: PLAYERS, seed: 11 });
    const guns = world.spawnSquad(0, id, { x: 120, z: 80 }, 0);
    const target = world.spawnSquad(1, 'en_billman', { x: 120, z: 110 }, Math.PI);
    world.issue({ kind: 'setStance', squadIds: [target.id], stance: 'standGround' });
    world.issue({ kind: 'attack', squadIds: [guns.id], target: target.id });
    const renderer = new UnitRenderer(new THREE.Scene(), world);
    const states = (renderer as unknown as Internals).states;
    const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 300);
    cam.position.set(120, 12, 67);
    cam.lookAt(120, 5, 80);
    cam.updateMatrixWorld();
    const head = (slot: number) => states[guns.soldiers[slot]!.id]!.bones[Bone.Head * MAT_SIZE + 7]!;
    const rear = guns.soldiers[guns.files]!;
    let sawBoth = false;
    for (let t = 0; t < 5; t += SIM_DT) {
      world.step();
      renderer.sync(1, SIM_DT, cam, 0);
      if (rear.action !== 'fire') continue;
      sawBoth = true;
      expect(head(guns.files)).toBeGreaterThan(1.4);
      for (let i = 0; i < guns.files; i++) expect(head(i)).toBeLessThan(head(guns.files) - 0.35);
    }
    expect(sawBoth).toBe(true);
    expect(guns.soldiers[0]!.action).toBe('reload');
    expect(head(0)).toBeGreaterThan(1.4);
    const front = states[guns.soldiers[0]!.id]!;
    expect(front.set!.swings.map((c) => c.name)).toEqual(['gun.bayonet', 'gun.bayonetLow']);
    expect(front.set!.reachR).toBeGreaterThan(1.3);
    renderer.dispose();
  });

  it('streams only the cutting part of a visible swing, hides the trail at strategic zoom and frees it', () => {
    const world = new World(flatMap(300), { players: PLAYERS, seed: 4 });
    const line = world.spawnSquad(0, 'en_man_at_arms', { x: 100, z: 100 }, 0);
    const scene = new THREE.Scene();
    const renderer = new UnitRenderer(scene, world);
    const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 300);
    cam.position.set(100, 12, 87);
    cam.lookAt(100, 5, 100);
    cam.updateMatrixWorld();
    const trail = scene.getObjectByName('units:blade-trails') as THREE.Mesh;
    for (const so of line.soldiers) {
      so.action = 'swing';
      so.actionStart = 0;
      so.actionDur = 0.8;
    }
    let flashed = false;
    for (let f = 0; f < 60; f++) {
      world.time = f / 60;
      renderer.sync(1, 1 / 60, cam, f === 25 ? 1 : 0);
      if (f === 25 || f < 10 || f > 50) expect(trail.visible).toBe(false);
      if (!trail.visible) continue;
      flashed = true;
      const n = trail.geometry.drawRange.count;
      expect(n).toBeGreaterThan(0);
      expect(n).toBeLessThanOrEqual(trail.geometry.index!.count);
    }
    expect(flashed).toBe(true);
    expect(trail.geometry.getAttribute('position').array.every(Number.isFinite)).toBe(true);
    renderer.dispose();
    expect(scene.getObjectByName('units:blade-trails')).toBeUndefined();
  });

  it.each([false, true])('Kirikomi defeat events separate the model even on a distant canned fall (%s)', (far) => {
    const { world, renderer, step, camera } = battle();
    if (far) camera.position.y = 400;
    step(6);
    const inner = renderer as unknown as Internals;
    const target = world.squads[0]!;
    const vic = target.soldiers[0]!;
    vic.alive = false;
    vic.diedAt = world.time;
    world.events.push({ kind: 'death', soldier: vic.id, squad: target.id, cause: 'melee', dirX: 0, dirZ: -1, force: 0.3, kirikomi: true }, world.tick);
    step(32);
    const body = inner.corpses.recent(vic.id)!;
    expect(body.fall !== null).toBe(far);
    const gap = Math.hypot(...[3, 7, 11].map((i) => body.bones[i]! - body.bones[Bone.Torso * MAT_SIZE + i]!));
    expect(gap).toBeGreaterThan(0.65);
    renderer.dispose();
  });

  it('draws everyone, plays actions and keeps hit-stop and corpses', () => {
    const { world, renderer, step } = battle();
    step(10);
    const inner = renderer as unknown as Internals;
    const total = world.squads.reduce((s, q) => s + q.soldiers.length, 0);
    expect(renderer.stats.soldiers).toBe(total);
    expect(renderer.stats.visible).toBeGreaterThan(0);

    const spears = world.squads[0]!;
    const guards = world.squads[1]!;
    const atk = guards.soldiers[0]!;
    const vic = spears.soldiers[0]!;
    atk.action = 'swing';
    atk.actionStart = world.time;
    atk.actionDur = 0.8;
    atk.foe = vic.id;
    world.events.push({ kind: 'swing', attacker: atk.id, target: vic.id, result: 'kill' }, world.tick);
    vic.alive = false;
    vic.diedAt = world.time;
    world.events.push({ kind: 'death', soldier: vic.id, squad: spears.id, cause: 'melee', dirX: 0, dirZ: -1, force: 0.3 }, world.tick);
    step(1);
    expect(inner.corpses.count).toBe(1);
    expect(inner.ragdolls.active.length).toBe(1);
    const atkState = inner.states[atk.id]!;
    // The blow has not landed yet: the body waits for it.
    expect(inner.ragdolls.active[0]!.wakeAt).toBeGreaterThan(world.time - SIM_DT);
    step(40);
    // The blow landed: the attacker froze for a few frames and his swing went on.
    expect(atkState.cur.stall).toBeGreaterThan(0);
    step(600);
    expect(inner.ragdolls.active.length).toBe(0);
    expect(inner.corpses.count).toBe(1);
  }, 30000);

  it('a wound from canister or round shot (no blow, no impact) still gives hit-stop', () => {
    const { world, renderer, step } = battle();
    step(5);
    const inner = renderer as unknown as Internals;
    const so = world.squads[0]!.soldiers[2]!;
    so.action = 'hit';
    so.actionStart = world.time;
    so.actionDur = 0.4;
    world.events.push({ kind: 'wound', soldier: so.id, squad: world.squads[0]!.id, cause: 'melee' }, world.tick);
    step(1);
    const a = inner.states[so.id]!;
    expect(a.freeze).toBeGreaterThan(0);
    // The flinch clip is already set up and waits for the freeze.
    expect(a.cur.clip?.name).toBe('body.hit');
    step(5);
    expect(a.freeze).toBe(0);
  });

  it('knocks a soldier down into a ragdoll and gets him back up', () => {
    const { world, renderer, step } = battle();
    step(5);
    const inner = renderer as unknown as Internals;
    const so = world.squads[0]!.soldiers[3]!;
    so.action = 'knockdown';
    so.actionStart = world.time;
    so.actionDur = 2.5;
    world.events.push({ kind: 'knockdown', soldier: so.id, squad: world.squads[0]!.id, dirX: 0, dirZ: -1, force: 0.6 }, world.tick);
    step(2);
    const a = inner.states[so.id]!;
    expect(a.down).toBe(Down.Rag);
    step(90);
    expect(a.down).toBe(Down.GetUp);
    so.action = 'none';
    step(150);
    expect(a.down).toBe(Down.None);
    expect(inner.ragdolls.active.length).toBe(0);
  }, 30000);

  it('seats riders on their horses', () => {
    const { world, renderer, step } = battle();
    step(5);
    const inner = renderer as unknown as Internals;
    const rider = world.squads[2]!.soldiers[0]!;
    const a = inner.states[rider.id]!;
    // The hip joint sits high, on the saddle.
    const hipY = a.ry + a.bones[7]! * a.scale;
    expect(hipY - 5).toBeGreaterThan(1);
    // A rider dies: his body falls from the saddle.
    rider.alive = false;
    world.events.push({ kind: 'death', soldier: rider.id, squad: world.squads[2]!.id, cause: 'melee', dirX: 1, dirZ: 0, force: 0.5 }, world.tick);
    step(240);
    expect(inner.corpses.count).toBe(1);
  }, 30000);

  it.skipIf(!process.env.PERF)('stays within the frame budget with 1,280 soldiers fighting', () => {
    const world = new World(flatMap(600), { players: PLAYERS, seed: 5 });
    const types = ['jp_yari_ashigaru', 'en_man_at_arms', 'eg_fatimid_archer', 'jp_sohei', 'en_billman', 'eg_fatimid_guard', 'en_longbowman', 'jp_teppo_ashigaru'];
    let n = 0;
    let i = 0;
    while (n < 1280) {
      const sq = world.spawnSquad(i % 2, types[i % types.length]!, { x: 120 + (i % 10) * 16, z: 120 + Math.floor(i / 10) * 14 }, i % 2 ? Math.PI : 0);
      n += sq.soldiers.length;
      i++;
    }
    const scene = new THREE.Scene();
    const renderer = new UnitRenderer(scene, world);
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 3000);
    camera.position.set(200, 90, 40);
    camera.lookAt(200, 5, 200);
    camera.updateMatrixWorld();
    const actions = ['swing', 'block', 'aim', 'reload', 'none', 'brace', 'hit'] as const;
    const times: number[] = [];
    for (let f = 0; f < 600; f++) {
      if (f % 3 === 0) {
        world.tick++;
        world.time += SIM_DT;
        for (const sq of world.squads) {
          sq.engaged = true;
          for (const so of sq.soldiers) {
            if ((so.id + world.tick) % 37 === 0) {
              so.action = actions[(so.id + world.tick) % actions.length]!;
              so.actionStart = world.time;
              so.actionDur = so.action === 'reload' ? 30 : 1.8;
              so.foe = 1;
            }
          }
        }
      }
      const t0 = performance.now();
      renderer.sync((f % 3) / 3, 1 / 60, camera, 0);
      times.push(performance.now() - t0);
    }
    const steady = times.slice(120);
    const mean = steady.reduce((s, t) => s + t, 0) / steady.length;
    console.log(`UnitRenderer.sync with ${n} soldiers in combat: mean ${mean.toFixed(3)} ms, posed ${renderer.stats.posed}, visible ${renderer.stats.visible}`);
    expect(mean).toBeLessThan(12);
  }, 60000);
});

describe('unit renderer with the real sim', () => {
  it('draws a sandbox battle: actions, deaths, corpses and ragdolls stay consistent', () => {
    const world = new World(generateMap(42), { players: SANDBOX_PLAYERS, seed: 42 });
    setupSandbox(world);
    const renderer = new UnitRenderer(new THREE.Scene(), world);
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 3000);
    const mine = world.squads.filter((s) => s.owner === 0);
    const theirs = world.squads.filter((s) => s.owner === 1);
    mine.forEach((sq, i) => world.issue({ kind: 'attack', squadIds: [sq.id], target: theirs[i % theirs.length]!.id }));
    let deaths = 0;
    let last = world.events.lastSeq;
    let acc = 0;
    let maxRagdolls = 0;
    for (let f = 0; f < 60 * 45; f++) {
      acc += 1 / 60;
      while (acc >= SIM_DT) {
        acc -= SIM_DT;
        world.step(SIM_DT);
        last = world.events.forEachSince(last, (e) => {
          if (e.kind === 'death') deaths++;
        });
      }
      let cx = 0;
      let cz = 0;
      for (const sq of world.squads) {
        cx += sq.anchor.x / world.squads.length;
        cz += sq.anchor.z / world.squads.length;
      }
      camera.position.set(cx, 70, cz - 60);
      camera.lookAt(cx, 20, cz);
      camera.updateMatrixWorld();
      renderer.sync(acc / SIM_DT, 1 / 60, camera, 0);
      maxRagdolls = Math.max(maxRagdolls, renderer.stats.ragdolls);
    }
    const alive = world.squads.reduce((n, sq) => n + sq.soldiers.filter((so) => so.alive).length, 0);
    expect(renderer.stats.soldiers).toBe(alive);
    expect(renderer.stats.corpses).toBeLessThanOrEqual(deaths);
    expect(maxRagdolls).toBeLessThanOrEqual(64);
    const inner = renderer as unknown as Internals;
    for (const a of inner.states) {
      if (a === undefined) continue;
      for (let i = 0; i < BONES_SIZE; i++) expect(Number.isFinite(a.bones[i]!)).toBe(true);
    }
  }, 120000);
});
