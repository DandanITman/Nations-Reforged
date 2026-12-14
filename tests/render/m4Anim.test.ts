// Milestone 4 unit animation (docs/TECH.md sections 11, 15.8 and 23.4): the new weapon families
// (slings, fire pots, siege crews), pikes, axes and partisans, the engine layer of siege crews and the
// thrown item groups. Synthetic visuals stand in for the units' real models so the clips are checked
// against known items; the real visuals are checked too once they carry the same family.
// Opt-in pose sheets: POSE_SHEETS=./.shots/m4 npx vitest run tests/render/m4Anim.test.ts

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { HEAVE_STRIKE } from '../../src/render/units/anim/clipsCrew';
import { describe, expect, it } from 'vitest';
import { getUnitType, UNIT_TYPES, type GunId } from '../../src/data/units';
import { bakeHook, sampleAct, type ActClip } from '../../src/render/units/anim/act';
import { Animator, type Root } from '../../src/render/units/anim/Animator';
import { clipFor, heldItem, updateCombat } from '../../src/render/units/anim/CombatLayer';
import { combatSetFor, ITEM_POT, ITEM_STONE, type CombatSet } from '../../src/render/units/anim/combatSet';
import { Eng } from '../../src/render/units/anim/EngineLayer';
import { SoldierAnim } from '../../src/render/units/anim/SoldierAnim';
import { buildVisual, type BuiltVisual } from '../../src/render/units/build';
import { Bone, BONES_SIZE, GRIP, MAT_SIZE, POSE_SIZE, solvePose } from '../../src/render/units/rig';
import { VISUALS } from '../../src/render/units/visuals';
import { addBody } from '../../src/render/units/visuals/body';
import { shaft, SHOULDER_R, spearHead } from '../../src/render/units/visuals/gear';
import { along, ball, box, dirOf, rod, strip, unit, type V3 } from '../../src/render/units/visuals/shapes';
import type { Palette, VisualDef } from '../../src/render/units/visuals/types';
import * as THREE from 'three';
import { UnitRenderer } from '../../src/render/units/UnitRenderer';
import type { Gun, Soldier, Squad } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';
import { flatMap, PLAYERS } from '../sim/helpers';
import { sheet, type Hands } from './poseSheet';

const OUT = process.env.POSE_SHEETS ?? '';

const PAL: Palette = { skin: 0xd8b088, hair: 0x221a14, cloth1: 0x6a5a40, cloth2: 0x3a3a50, metal: 0xa0a4aa, wood: 0x6a4a2a, leather: 0x4a3020, accent: 0xb03020 };

const body = (p: Parameters<VisualDef['build']>[0]): void =>
  addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', thigh: 'cloth1', shin: 'cloth2', foot: 'leather' });

/** A 5.4 m pike upright at the right side, the butt just off the ground (as the yari is authored). */
const PIKE: VisualDef = {
  weapon: 'spear',
  shield: false,
  palette: PAL,
  build(p) {
    body(p);
    const g = p.gripR;
    const up = unit(-0.02, 1, 0);
    const back = (g[1] - 0.12) / up[1];
    shaft(p, Bone.ForearmR, g, up, back, 5.15 - back, 0.018);
    spearHead(p, Bone.ForearmR, along(g, up, 5.15 - back), up, 0.24, 0.034, [0, 0, 1]);
  },
};

/** A Dane axe shouldered like a polearm: short butt, broad head. */
const DANE_AXE: VisualDef = {
  weapon: 'polearm',
  shield: false,
  palette: PAL,
  build(p) {
    body(p);
    const g = p.gripR;
    const d = dirOf(g, SHOULDER_R);
    shaft(p, Bone.ForearmR, g, d, 0.32, 1.12, 0.018);
    const top = along(g, d, 1.08);
    p.hold(Bone.ForearmR, 'metal', box(0.03, 0.26, 0.22, along(top, [0, 0, -1], 0.1)), { shine: 0.8 });
  },
};

/** A partisan (bill family): a long shaft with a broad blade. */
const PARTISAN: VisualDef = {
  weapon: 'polearm',
  shield: false,
  palette: PAL,
  build(p) {
    body(p);
    const g = p.gripR;
    const d = dirOf(g, SHOULDER_R);
    shaft(p, Bone.ForearmR, g, d, 0.6, 1.6, 0.017);
    p.hold(Bone.ForearmR, 'metal', strip([along(g, d, 1.6), along(g, d, 1.75), along(g, d, 2.0)], [0.12, 0.08, 0], 0.012, [1, 0, 0]), { shine: 1 });
  },
};

/** A sling hanging from the right fist: two cords to a leather pouch, the stone in its item group. */
const SLINGER: VisualDef = {
  weapon: 'sling',
  shield: false,
  palette: PAL,
  build(p) {
    body(p);
    const g = p.gripR;
    const down: V3 = [0, -1, 0];
    const end = along(g, down, 0.62);
    p.hold(Bone.ForearmR, 'leather', rod(g, end, 0.007, 3));
    p.hold(Bone.ForearmR, 'leather', ball(0.04, along(end, down, 0.02), [1, 1.4, 0.8], 5, 4));
    p.hold(Bone.ForearmR, 'wood', ball(0.028, along(end, down, 0.02), [1, 1, 1], 5, 4), { group: ITEM_STONE, color: 0x9a948a });
    p.add(Bone.Pelvis, 'leather', box(0.12, 0.14, 0.08, [0.22, 0.9, 0.0]));
  },
};

/** A fire pot in the right fist (its item group), a satchel at the left hip. */
const POT_THROWER: VisualDef = {
  weapon: 'throw',
  shield: false,
  palette: PAL,
  build(p) {
    body(p);
    const g = p.gripR;
    p.hold(Bone.ForearmR, 'wood', ball(0.075, [g[0], g[1] + 0.05, g[2] + 0.02], [1, 1.1, 1], 6, 4), { group: ITEM_POT, color: 0xa0603a });
    p.add(Bone.Pelvis, 'leather', box(0.12, 0.18, 0.1, [0.22, 0.88, 0.02]));
  },
};

const CREWMAN: VisualDef = { weapon: 'crew', shield: false, palette: PAL, build: body };

const built = new Map<VisualDef, BuiltVisual>();
const builtOf = (def: VisualDef): BuiltVisual => {
  let b = built.get(def);
  if (!b) {
    b = buildVisual(def);
    built.set(def, b);
  }
  return b;
};
const setOf = (def: VisualDef, melee: string | null = null, gun: GunId | null = null): CombatSet =>
  combatSetFor(def.weapon, def.shield, false, builtOf(def), { melee: melee as never, gun });

const actionClips = (s: CombatSet): ActClip[] => [s.ready, ...(s.standby ? [s.standby] : []), ...s.swings, s.block, s.brace, s.charge, ...(s.aim ? [s.aim] : []), ...(s.fire ? [s.fire] : []), ...s.reload];

const crewClipsOf = (s: CombatSet): ActClip[] => {
  const out: ActClip[] = [];
  for (const side of s.crew?.sides ?? []) {
    out.push(side.standby, ...(side.aim ? [side.aim] : []), ...(side.fire ? [side.fire] : []), ...side.reload);
    const e = side.engine;
    for (const c of [e.push, e.grip, e.heave, e.raise, e.hold]) if (c) out.push(c);
  }
  return out;
};

const ENGINES: readonly GunId[] = ['oyumi', 'ishihajiki', 'trebuchet', 'ram', 'ladder'];

// ---------------------------------------------------------------- body capsules and items

const m = new Float32Array(BONES_SIZE);
const tmp = new Float32Array(POSE_SIZE);
type P = [number, number, number];

function pt(b: number, p: readonly number[]): P {
  const o = b * MAT_SIZE;
  return [
    m[o]! * p[0]! + m[o + 1]! * p[1]! + m[o + 2]! * p[2]! + m[o + 3]!,
    m[o + 4]! * p[0]! + m[o + 5]! * p[1]! + m[o + 6]! * p[2]! + m[o + 7]!,
    m[o + 8]! * p[0]! + m[o + 9]! * p[1]! + m[o + 10]! * p[2]! + m[o + 11]!,
  ];
}

/** Body capsules (bone, segment ends in bone space, radius): pelvis, torso, head, thighs, shins. */
const CAPSULES: readonly [number, readonly number[], readonly number[], number][] = [
  [Bone.Pelvis, [0, -0.06, 0], [0, 0.08, 0], 0.12],
  [Bone.Torso, [0, 0.04, 0], [0, 0.34, 0], 0.12],
  [Bone.Head, [0, 0.12, 0.01], [0, 0.26, 0.01], 0.1],
  [Bone.ThighL, [0, -0.04, 0], [0, -0.42, 0], 0.065],
  [Bone.ThighR, [0, -0.04, 0], [0, -0.42, 0], 0.065],
  [Bone.ShinL, [0, -0.02, 0], [0, -0.44, 0], 0.05],
  [Bone.ShinR, [0, -0.02, 0], [0, -0.44, 0], 0.05],
];

/** Closest distance between segments ab and cd. */
function segDist(a: P, b: P, c: P, d: P): number {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v = [d[0] - c[0], d[1] - c[1], d[2] - c[2]];
  const w = [a[0] - c[0], a[1] - c[1], a[2] - c[2]];
  const A = u[0]! * u[0]! + u[1]! * u[1]! + u[2]! * u[2]!;
  const B = u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!;
  const C = v[0]! * v[0]! + v[1]! * v[1]! + v[2]! * v[2]!;
  const D = u[0]! * w[0]! + u[1]! * w[1]! + u[2]! * w[2]!;
  const E = v[0]! * w[0]! + v[1]! * w[1]! + v[2]! * w[2]!;
  const den = A * C - B * B;
  let s = den > 1e-9 ? (B * E - C * D) / den : 0;
  s = Math.max(0, Math.min(1, s));
  let t = C > 1e-9 ? (B * s + E) / C : 0;
  if (t < 0 || t > 1) {
    t = Math.max(0, Math.min(1, t));
    s = A > 1e-9 ? Math.max(0, Math.min(1, (B * t - D) / A)) : 0;
  }
  let q = 0;
  for (let i = 0; i < 3; i++) {
    const e = w[i]! + u[i]! * s - v[i]! * t;
    q += e * e;
  }
  return Math.sqrt(q);
}

/** Worst clearance (m) between the right hand's item (butt to tip, radius r) and the body over a clip. */
function clearance(s: CombatSet, clip: ActClip, butt: number, reach: number, r: number, steps = 40): { worst: number; at: number; what: string } {
  let worst = Infinity;
  let at = 0;
  let what = '';
  const axis = s.axisR;
  for (let i = 0; i <= steps; i++) {
    const t = (clip.dur * i) / steps;
    sampleAct(clip, t, tmp);
    solvePose(tmp, m);
    const fist = pt(Bone.ForearmR, GRIP);
    let a: P = fist;
    let b: P = fist;
    if (axis !== null) {
      a = pt(Bone.ForearmR, [GRIP[0] - axis[0] * butt, GRIP[1] - axis[1] * butt, GRIP[2] - axis[2] * butt]);
      b = pt(Bone.ForearmR, [GRIP[0] + axis[0] * reach, GRIP[1] + axis[1] * reach, GRIP[2] + axis[2] * reach]);
    }
    for (const [bone, p0, p1, rad] of CAPSULES) {
      const d = segDist(a, b, pt(bone, p0), pt(bone, p1)) - rad - r;
      if (d < worst) {
        worst = d;
        at = t;
        const f = (q: P): string => q.map((v) => v.toFixed(2)).join(',');
        what = `bone ${bone} butt ${f(a)} fist ${f(fist)} tip ${f(b)}`;
      }
    }
  }
  return { worst, at, what };
}

// ---------------------------------------------------------------- tests

describe('milestone 4 clip sets', () => {
  it('every new family and variant bakes with finite poses for all its actions', () => {
    const sets: CombatSet[] = [setOf(PIKE, 'pike'), setOf(DANE_AXE, 'axe'), setOf(PARTISAN, 'bill'), setOf(SLINGER, 'sidearm'), setOf(POT_THROWER, 'sidearm')];
    for (const g of ENGINES) sets.push(setOf(CREWMAN, 'sidearm', g));
    for (const t of UNIT_TYPES) {
      const def = VISUALS[t.visual];
      sets.push(combatSetFor(def.weapon, def.shield, t.mount === 'horse' || t.mount === 'cart', buildVisual(def), { melee: t.melee, gun: t.gun }));
    }
    const out = new Float32Array(POSE_SIZE);
    const bad: string[] = [];
    for (const s of sets) {
      for (const c of [...actionClips(s), ...crewClipsOf(s), s.rock, s.knock, s.flee, s.hit]) {
        if (!(c.dur > 0)) bad.push(`${c.name}: no length`);
        for (let t = -0.1; t < c.dur + 0.3; t += 0.03) {
          sampleAct(c, t, out);
          if (!out.every(Number.isFinite)) bad.push(`${c.name}: ${t.toFixed(2)}`);
        }
      }
      expect(s.swings.length).toBeGreaterThanOrEqual(2);
      for (const sw of s.swings) {
        expect(sw.hit).toBeGreaterThan(0.15);
        expect(sw.minPlay).toBeGreaterThan(sw.hit);
      }
    }
    expect(bad).toEqual([]);
  }, 30000);

  it('picks each family its own clips: pikes, axes, partisans, slings, fire pots and engine crews', () => {
    expect(setOf(PIKE, 'pike').ready.name).toBe('pike.ready');
    expect(setOf(PIKE, 'yari').ready.name).toBe('spear.ready');
    expect(setOf(DANE_AXE, 'axe').swings.map((c) => c.name)).toContain('axe.chop');
    const bill = setOf(PARTISAN, 'bill').swings.map((c) => c.name);
    expect(bill).toContain('polearm.chop');
    expect(bill).toContain('polearm.slash');
    const sling = setOf(SLINGER, 'sidearm');
    expect(sling.aim?.name).toBe('sling.whirl');
    expect(sling.fire?.name).toBe('sling.release');
    expect(sling.reload[0]?.name).toBe('sling.load');
    expect(sling.itemGroup).toBe(ITEM_STONE);
    const pot = setOf(POT_THROWER, 'sidearm');
    expect(pot.aim?.name).toBe('throw.windup');
    expect(pot.itemGroup).toBe(ITEM_POT);
    expect(setOf(CREWMAN, 'sidearm', 'oyumi').reload.map((c) => c.name)).toEqual(['crew.winch', 'crew.loadBolt']);
    expect(setOf(CREWMAN, 'sidearm', 'ishihajiki').fire?.name).toBe('crew.yank');
    expect(setOf(CREWMAN, 'sidearm', 'trebuchet').reload.map((c) => c.name)).toContain('crew.loadStone');
    expect(setOf(CREWMAN, 'sidearm', 'ram').crew?.sides[0].engine.heave?.name).toBe('crew.heave');
    expect(setOf(CREWMAN, 'sidearm', 'ladder').crew?.sides[0].engine.raise?.name).toBe('crew.raise');
    // A pike measured from its model: the butt runs about 0.9 m behind the fist.
    expect(setOf(PIKE, 'pike').buttR).toBeGreaterThan(0.7);
  });

  it('pike, axe, partisan, sling and fire pot poses keep the item out of the body', () => {
    const cases: [string, CombatSet, number][] = [
      ['pike', setOf(PIKE, 'pike'), 0.02],
      ['axe', setOf(DANE_AXE, 'axe'), 0.02],
      ['partisan', setOf(PARTISAN, 'bill'), 0.02],
      ['sling', setOf(SLINGER, 'sidearm'), 0.03],
      ['pot', setOf(POT_THROWER, 'sidearm'), 0.08],
    ];
    const bad: string[] = [];
    for (const [name, s, r] of cases) {
      const reach = s.kind === 'throw' ? 0 : s.reachR;
      for (const c of actionClips(s)) {
        const { worst, at, what } = clearance(s, c, s.buttR, reach, r);
        if (worst < 0) bad.push(`${name} ${c.name} at ${at.toFixed(2)}: ${worst.toFixed(3)} m into the body (${what})`);
      }
    }
    expect(bad).toEqual([]);
  }, 30000);

  it('the real pike, axe, partisan, sling and fire pot units keep their items out of the body', () => {
    const bad: string[] = [];
    let checked = 0;
    for (const t of UNIT_TYPES) {
      const def = VISUALS[t.visual];
      if (def.weapon !== t.weapon || t.mount !== 'none') continue;
      const pole = (t.weapon === 'spear' && t.melee === 'pike') || t.weapon === 'polearm';
      if (!pole && t.weapon !== 'sling' && t.weapon !== 'throw') continue;
      const s = combatSetFor(def.weapon, def.shield, false, buildVisual(def), { melee: t.melee, gun: t.gun });
      checked++;
      const r = t.weapon === 'throw' ? 0.08 : t.weapon === 'sling' ? 0.03 : 0.02;
      const reach = t.weapon === 'throw' ? 0 : s.reachR;
      for (const c of actionClips(s)) {
        const { worst, at, what } = clearance(s, c, s.buttR, reach, r);
        if (worst < 0) bad.push(`${t.id} ${c.name} at ${at.toFixed(2)}: ${worst.toFixed(3)} m (${what})`);
      }
    }
    expect(checked).toBeGreaterThan(0);
    expect(bad).toEqual([]);
  }, 30000);

  it('the sling whirls overhead: the pouch sweeps all the way round above the head', () => {
    const s = setOf(SLINGER, 'sidearm');
    const aim = s.aim!;
    const axis = s.axisR!;
    let turned = 0;
    let last = Number.NaN;
    let low = Infinity;
    for (let t = 0.2; t <= aim.dur; t += 0.005) {
      sampleAct(aim, t, tmp);
      solvePose(tmp, m);
      const tip = pt(Bone.ForearmR, [GRIP[0] + axis[0] * s.reachR, GRIP[1] + axis[1] * s.reachR, GRIP[2] + axis[2] * s.reachR]);
      const head = pt(Bone.Head, [0, 0.2, 0]);
      low = Math.min(low, tip[1] - head[1]);
      const a = Math.atan2(tip[2] - head[2], tip[0] - head[0]);
      if (!Number.isNaN(last)) {
        let d = a - last;
        d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
        turned += d;
      }
      last = a;
    }
    // About three turns, and the pouch stays above head height.
    expect(Math.abs(turned) / (2 * Math.PI)).toBeGreaterThan(2);
    expect(low).toBeGreaterThan(0);
  });

  it('crews on the far side of their engine play the mirrored work', () => {
    const s = setOf(CREWMAN, 'sidearm', 'oyumi');
    const so = soldier(1);
    so.action = 'reload';
    so.slot = 0;
    expect(clipFor(s, so, false, 1)).toBe(s.crew!.sides[0].reload[0]);
    expect(clipFor(s, so, false, -1)).toBe(s.crew!.sides[1].reload[0]);
    // Mirrored: the right arm's angles become the left arm's, turned the other way.
    const a = s.crew!.sides[0].reload[0]!.keys[3]!.pose;
    const b = s.crew!.sides[1].reload[0]!.keys[3]!.pose;
    expect(b[Bone.UpperArmL * 3]).toBeCloseTo(a[Bone.UpperArmR * 3]!, 6);
    expect(b[Bone.UpperArmL * 3 + 1]).toBeCloseTo(-a[Bone.UpperArmR * 3 + 1]!, 6);
    // A ram crewman's blow at a gate is the heave, not a duel swing.
    const ram = setOf(CREWMAN, 'sidearm', 'ram');
    so.action = 'swing';
    so.foe = -1;
    expect(clipFor(ram, so, false)).toBeNull();
    so.foe = 9;
    expect(clipFor(ram, so, false)).not.toBeNull();
  });
});

// ---------------------------------------------------------------- the engine layer and thrown items

function soldier(id: number): Soldier {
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

function gun(): Gun {
  return { pos: { x: 0, z: 0 }, prevPos: { x: 0, z: 0 }, facing: 0, prevFacing: 0, deployed: true, setupLeft: 0, firedAt: -1 };
}

function crewSquad(typeId: string, g: Gun): Squad {
  return { retreating: false, type: getUnitType(typeId), target: -1, targetBuilding: -1, engaged: false, charging: false, gun: g } as unknown as Squad;
}

describe('engine layer', () => {
  const frames = (st: SoldierAnim, so: Soldier, sq: Squad, from: number, n: number): number => {
    let t = from;
    for (let i = 0; i < n; i++) {
      t += 1 / 60;
      updateCombat(st, so, sq, t, 1 / 60);
    }
    return t;
  };

  it('ram crews grip the frame, heave from each blow and hold drawn back till the next', () => {
    const s = setOf(CREWMAN, 'sidearm', 'ram');
    const g = gun();
    const sq = crewSquad('en_ram', g);
    const so = soldier(3);
    // On the ram's left side (local +x is world +x for facing 0): the ram is on his right.
    so.pos.x = 0.6;
    const st = new SoldierAnim(3);
    st.set = s;
    sq.targetBuilding = 7;
    let t = frames(st, so, sq, 10, 30);
    expect(st.engKind).toBe(Eng.Grip);
    expect(st.crewSide).toBe(1);
    g.firedAt = t;
    t = frames(st, so, sq, t, 3);
    expect(st.engKind).toBe(Eng.Heave);
    expect(st.eng.clip).toBe(s.crew!.sides[0].engine.heave);
    // The clip is set so its strike lands on the blow (the log strikes at firedAt).
    expect(st.eng.time(t)).toBeCloseTo(t - g.firedAt + HEAVE_STRIKE, 6);
    // Long after the last blow the crew lets go of the heave.
    t = frames(st, so, sq, t, 60 * 9);
    expect(st.engKind).toBe(Eng.Grip);
    // The man on the other side plays it mirrored.
    so.pos.x = -0.6;
    frames(st, so, sq, t, 2);
    expect(st.crewSide).toBe(-1);
    expect(st.eng.clip).toBe(s.crew!.sides[1].engine.grip);
  });

  it('a crewman first seen in the middle of a reload starts it on his own side of the engine', () => {
    const s = setOf(CREWMAN, 'sidearm', 'oyumi');
    const g = gun();
    const sq = crewSquad('jp_oyumi', g);
    const so = soldier(8);
    // On the engine's right (local -x): the engine is on his left, so he plays the mirrored clips.
    so.pos.x = -0.8;
    so.action = 'reload';
    so.actionStart = 3;
    so.actionDur = 8;
    so.slot = 1;
    const st = new SoldierAnim(8);
    st.set = s;
    frames(st, so, sq, 4, 1);
    expect(st.crewSide).toBe(-1);
    expect(st.cur.clip).toBe(s.crew!.sides[1].reload[1]);
  });

  it('crews push a rolling engine and ladder crews brace the ladder while it rises', () => {
    const g = gun();
    const sq = crewSquad('eg_ladder_crew', g);
    const st = new SoldierAnim(4);
    st.set = setOf(CREWMAN, 'sidearm', 'ladder');
    const so = soldier(4);
    so.pos.z = -1;
    g.prevPos.z = -0.05;
    let t = frames(st, so, sq, 5, 20);
    expect(st.engKind).toBe(Eng.Push);
    g.prevPos.z = 0;
    g.deployed = false;
    g.setupLeft = 10;
    t = frames(st, so, sq, t, 20);
    expect(st.engKind).toBe(Eng.Raise);
    // The sim raises it as the crew's 'reload' at the wall: the same brace, and the raising clip.
    g.setupLeft = 0;
    so.action = 'reload';
    so.actionStart = t;
    so.actionDur = 12;
    t = frames(st, so, sq, t, 20);
    expect(st.engKind).toBe(Eng.Raise);
    expect(st.cur.clip?.name).toBe('crew.raiseLadder');
    so.action = 'none';
    // Stood up, the ladder still rises a few seconds (as the engine renderer raises it), then stands.
    g.deployed = true;
    g.setupLeft = 0;
    sq.targetBuilding = 3;
    t = frames(st, so, sq, t, 20);
    expect(st.engKind).toBe(Eng.Raise);
    frames(st, so, sq, t, 60 * 7);
    expect(st.engKind).toBe(Eng.Hold);
    expect(st.eng.w).toBeGreaterThan(0.5);
  });

  it('a crew blends its engine work through the animator without NaN', () => {
    const anim = new Animator();
    const g = gun();
    for (const id of ['jp_oyumi', 'jp_ishihajiki', 'en_trebuchet', 'en_ram', 'eg_ladder_crew']) {
      const sq = crewSquad(id, g);
      const s = setOf(CREWMAN, 'sidearm', getUnitType(id).gun);
      const st = new SoldierAnim(20);
      st.set = s;
      const so = soldier(20);
      so.pos.x = -0.7;
      const root: Root = { x: 0, y: 0, z: 0, cos: 1, sin: 0, scale: 1 };
      const actions = ['reload', 'aim', 'fire', 'none', 'swing'] as const;
      for (let f = 0; f < 400; f++) {
        const now = f / 60;
        if (f % 80 === 0) {
          so.action = actions[(f / 80) % actions.length]!;
          so.actionStart = now;
          so.actionDur = 6;
          g.firedAt = now;
        }
        g.prevPos.z = f % 160 < 40 ? -0.05 : 0;
        anim.beginFrame(1 / 60, now);
        updateCombat(st, so, sq, now, 1 / 60);
        anim.evaluate(st, s.carry, root, null, 0);
        expect(st.bones.every(Number.isFinite)).toBe(true);
      }
    }
  });

  it('a thrown pot leaves the hand at the release and a new one comes from the satchel', () => {
    const s = setOf(POT_THROWER, 'sidearm');
    const st = new SoldierAnim(5);
    st.set = s;
    const so = soldier(5);
    so.action = 'aim';
    expect(heldItem(st, so, 1)).toBe(ITEM_POT);
    so.action = 'fire';
    so.actionStart = 2;
    expect(heldItem(st, so, 2.01)).toBe(ITEM_POT);
    expect(heldItem(st, so, 2.2)).toBe(0);
    so.action = 'reload';
    so.actionStart = 2.3;
    expect(heldItem(st, so, 2.5)).toBe(0);
    expect(heldItem(st, so, 3.0)).toBe(ITEM_POT);
    // A slinger's stone goes with the release and is back once the pouch is loaded.
    const sl = setOf(SLINGER, 'sidearm');
    const st2 = new SoldierAnim(6);
    st2.set = sl;
    const so2 = soldier(6);
    so2.action = 'fire';
    so2.actionStart = 1;
    expect(heldItem(st2, so2, 1.1)).toBe(0);
    so2.action = 'reload';
    so2.actionStart = 1.3;
    expect(heldItem(st2, so2, 2.4)).toBe(ITEM_STONE);
  });
});

// ---------------------------------------------------------------- frame budget

describe('milestone 4 units in the renderer', () => {
  it.skipIf(!process.env.PERF)('1,280 milestone 4 soldiers in combat stay within the frame budget', () => {
    const world = new World(flatMap(600), { players: PLAYERS, seed: 7 });
    const types = ['jp_nagae_pike', 'en_briton_slinger', 'en_huscarl', 'eg_war_chariot', 'jp_oyumi', 'eg_naffatun', 'en_ram', 'eg_azab_pike', 'en_yeoman_guard', 'en_briton_chariot', 'en_trebuchet', 'eg_medjay'];
    let n = 0;
    let i = 0;
    while (n < 1280) {
      const sq = world.spawnSquad(i % 2, types[i % types.length]!, { x: 120 + (i % 12) * 16, z: 120 + Math.floor(i / 12) * 14 }, i % 2 ? Math.PI : 0);
      n += sq.soldiers.length;
      i++;
    }
    const renderer = new UnitRenderer(new THREE.Scene(), world);
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 3000);
    camera.position.set(210, 90, 40);
    camera.lookAt(210, 5, 200);
    camera.updateMatrixWorld();
    const actions = ['swing', 'block', 'aim', 'fire', 'reload', 'none', 'brace', 'hit'] as const;
    const times: number[] = [];
    for (let f = 0; f < 600; f++) {
      if (f % 3 === 0) {
        world.tick++;
        world.time += SIM_DT;
        for (const sq of world.squads) {
          sq.engaged = true;
          if (sq.gun) sq.gun.firedAt = world.time - (world.tick % 90) * SIM_DT;
          for (const so of sq.soldiers) {
            if ((so.id + world.tick) % 37 === 0) {
              so.action = actions[(so.id + world.tick) % actions.length]!;
              so.actionStart = world.time;
              so.actionDur = so.action === 'reload' ? 20 : 1.8;
              so.foe = so.action === 'swing' ? 1 : -1;
            }
          }
        }
      }
      const t0 = performance.now();
      renderer.sync((f % 3) / 3, 1 / 60, camera, 0);
      times.push(performance.now() - t0);
    }
    const steady = times.slice(120);
    const mean = steady.reduce((a, t) => a + t, 0) / steady.length;
    console.log(`UnitRenderer.sync with ${n} milestone 4 soldiers in combat: mean ${mean.toFixed(3)} ms, posed ${renderer.stats.posed}, visible ${renderer.stats.visible}, chariots ${renderer.chariotStats.chariots}`);
    expect(mean).toBeLessThan(12);
  }, 60000);
});

// ---------------------------------------------------------------- opt-in pose sheets

describe.skipIf(OUT === '')('milestone 4 pose sheets', () => {
  it('draws the new families and variants', () => {
    mkdirSync(OUT, { recursive: true });
    const worst = new Map<string, number>();
    bakeHook.report = (clip, _t, _left, fist) => worst.set(clip, Math.max(worst.get(clip) ?? 0, fist));
    const cases: [string, CombatSet][] = [
      ['pike', setOf(PIKE, 'pike')],
      ['axe', setOf(DANE_AXE, 'axe')],
      ['partisan', setOf(PARTISAN, 'bill')],
      ['sling', setOf(SLINGER, 'sidearm')],
      ['pot', setOf(POT_THROWER, 'sidearm')],
    ];
    for (const g of ENGINES) cases.push([`crew-${g}`, setOf(CREWMAN, 'sidearm', g)]);
    bakeHook.report = null;
    for (const [name, s] of cases) {
      const h: Hands = { axisR: s.axisR, reachR: s.reachR || 0.3, axisL: s.axisL, reachL: s.reachL || 0.5 };
      sheet(join(OUT, `${name}-fight.png`), [s.ready, ...s.swings, s.block, s.brace, s.charge], h, 10, false, 10);
      const ranged = [...(s.aim ? [s.aim] : []), ...(s.fire ? [s.fire] : []), ...s.reload];
      if (ranged.length > 0) sheet(join(OUT, `${name}-ranged.png`), ranged, h, 10, false, 10);
      if (s.crew) {
        const e = s.crew.sides[0].engine;
        sheet(join(OUT, `${name}-engine.png`), [s.crew.sides[0].standby, ...[e.push, e.grip, e.heave, e.raise, e.hold].filter((c): c is ActClip => c !== null)], h);
      }
    }
    console.log('fist errors over 3 cm:', [...worst].filter(([, e]) => e > 0.03).map(([c, e]) => `${c} ${e.toFixed(3)}`));
  });
});
