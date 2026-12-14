// Milestone 4 soldier visuals (docs/GDD.md sections 3 and 5.5 to 5.7, TECH 11 and 23.4): all 43 (40
// Ancient to Gunpowder units and 3 engine crews) build finite low poly geometry inside the part and
// triangle budget, each has its own model (no older id and no milestone 5 general or engineer shares
// one; m5Visuals.test.ts checks those), carries a clear patch of the player colour, and holds the
// weapon family and shield of its unit types (spears and pikes on the yari's axis so the spear clips
// fit them, the sling hanging from the fist with its stone in the Stone item group, the fire pot on the
// fist in the Pot item group, engine crews with empty hands).

import { describe, expect, it } from 'vitest';
import { UNIT_TYPES, type WeaponKind } from '../../src/data/units';
import { carryFor } from '../../src/render/units/anim/carry';
import { ITEM_POT, ITEM_STONE } from '../../src/render/units/anim/combatSet';
import { buildVisual, GROUP_STRIDE, Paint, type BuiltVisual } from '../../src/render/units/build';
import { Bone, BONES_SIZE, GRIP, MAT_SIZE, solvePose } from '../../src/render/units/rig';
import { VISUALS } from '../../src/render/units/visuals';
import { MILESTONE4_VISUALS, type M4Id } from '../../src/render/units/visuals/m4';
import { MILESTONE5_VISUALS } from '../../src/render/units/visuals/m5';
import { heldShield, limbRings, rect, shinRadius, stud, thighRadius } from '../../src/render/units/visuals/m4Gear';
import { addBody } from '../../src/render/units/visuals/body';
import { Parts, ToolGroup } from '../../src/render/units/visuals/types';

const IDS = Object.keys(MILESTONE4_VISUALS) as M4Id[];
const cache = new Map<M4Id, BuiltVisual>();
const built = (id: M4Id): BuiltVisual => {
  let b = cache.get(id);
  if (!b) {
    b = buildVisual(MILESTONE4_VISUALS[id]);
    cache.set(id, b);
  }
  return b;
};

/**
 * The right hand item axis of an older visual of the same family, the reference the clips were tuned
 * on. Polearms are held tight: the clips put the left hand on that axis and find the butt along it,
 * so it must run along the haft (the billman's does), not out to an axe blade's corner.
 */
const REFERENCE: Partial<Record<WeaponKind, { id: keyof typeof VISUALS; tolerance: number }>> = {
  spear: { id: 'jp_yari_ashigaru', tolerance: 2 },
  lance: { id: 'en_knight', tolerance: 2 },
  sword: { id: 'en_man_at_arms', tolerance: 10 },
  polearm: { id: 'en_billman', tolerance: 3 },
};

const angle = (a: readonly number[], b: readonly number[]): number =>
  (Math.acos(Math.min(1, a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!)) * 180) / Math.PI;

/** Surface area (m^2) of the triangles painted in the player colour. */
function playerArea(b: BuiltVisual): number {
  const pos = b.geometry.getAttribute('position');
  const rw = b.geometry.getAttribute('rwPart');
  let area = 0;
  for (let i = 0; i < rw.count; i += 3) {
    if (Math.round(rw.getY(i)) !== Paint.Player) continue;
    const ax = pos.getX(i + 1) - pos.getX(i);
    const ay = pos.getY(i + 1) - pos.getY(i);
    const az = pos.getZ(i + 1) - pos.getZ(i);
    const bx = pos.getX(i + 2) - pos.getX(i);
    const by = pos.getY(i + 2) - pos.getY(i);
    const bz = pos.getZ(i + 2) - pos.getZ(i);
    area += 0.5 * Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
  }
  return area;
}

/** Item groups the visual uses, and the centre (right forearm bone space) of each group's vertices on that bone. */
function groups(b: BuiltVisual): Map<number, { n: number; other: number; c: [number, number, number] }> {
  const pos = b.geometry.getAttribute('position');
  const rw = b.geometry.getAttribute('rwPart');
  const out = new Map<number, { n: number; other: number; c: [number, number, number] }>();
  for (let i = 0; i < rw.count; i++) {
    const v = Math.round(rw.getX(i));
    const g = Math.floor(v / GROUP_STRIDE);
    let e = out.get(g);
    if (!e) {
      e = { n: 0, other: 0, c: [0, 0, 0] };
      out.set(g, e);
    }
    if (v % GROUP_STRIDE !== Bone.ForearmR) {
      e.other++;
      continue;
    }
    e.n++;
    e.c[0] += pos.getX(i);
    e.c[1] += pos.getY(i);
    e.c[2] += pos.getZ(i);
  }
  for (const e of out.values()) if (e.n > 0) e.c = [e.c[0] / e.n, e.c[1] / e.n, e.c[2] / e.n];
  return out;
}

/** A point in the right forearm's bone space, in model space in the carry pose. */
function carryPoint(id: M4Id, p: readonly number[]): { x: number; y: number; z: number } {
  const def = MILESTONE4_VISUALS[id];
  const bones = new Float32Array(BONES_SIZE);
  solvePose(carryFor(def.weapon, def.shield).base, bones);
  const o = Bone.ForearmR * MAT_SIZE;
  return {
    x: bones[o]! * p[0]! + bones[o + 1]! * p[1]! + bones[o + 2]! * p[2]! + bones[o + 3]!,
    y: bones[o + 4]! * p[0]! + bones[o + 5]! * p[1]! + bones[o + 6]! * p[2]! + bones[o + 7]!,
    z: bones[o + 8]! * p[0]! + bones[o + 9]! * p[1]! + bones[o + 10]! * p[2]! + bones[o + 11]!,
  };
}

describe('milestone 4 visuals', () => {
  it('cover all 43 ids, each with its own model, none shared with an older or a milestone 5 unit', () => {
    expect(IDS.length).toBe(43);
    expect(new Set(IDS.map((id) => MILESTONE4_VISUALS[id])).size).toBe(43);
    const others = new Set(Object.entries(VISUALS).filter(([id]) => !(id in MILESTONE4_VISUALS)).map(([, d]) => d));
    const m5 = new Set(Object.values(MILESTONE5_VISUALS));
    for (const id of IDS) {
      expect(others.has(MILESTONE4_VISUALS[id]), id).toBe(false);
      expect(m5.has(MILESTONE4_VISUALS[id]), id).toBe(false);
      expect(VISUALS[id]).toBe(MILESTONE4_VISUALS[id]);
    }
  });

  it('put thrown items in the groups the animation shows and hides', () => {
    expect(ToolGroup.Pot).toBe(ITEM_POT);
    expect(ToolGroup.Stone).toBe(ITEM_STONE);
  });

  it('match every unit type that uses them: weapon family and shield; every id is used', () => {
    const used = new Set<string>();
    for (const t of UNIT_TYPES) {
      if (!(t.visual in MILESTONE4_VISUALS)) continue;
      used.add(t.visual);
      const def = MILESTONE4_VISUALS[t.visual as M4Id];
      expect(def.weapon, t.id).toBe(t.weapon);
      expect(def.shield, t.id).toBe(t.hasShield);
    }
    expect(used.size).toBe(43);
  });

  for (const id of IDS) {
    it(`${id} builds finite and low poly, in the player colour, with its weapon and shield`, () => {
      const def = MILESTONE4_VISUALS[id];
      const b = built(id);
      const pos = b.geometry.getAttribute('position');
      const nor = b.geometry.getAttribute('normal');
      for (let i = 0; i < pos.count; i++) {
        expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))).toBe(true);
        expect(Number.isFinite(nor.getX(i) + nor.getY(i) + nor.getZ(i))).toBe(true);
      }
      // Part and triangle budget (TECH 11): about as heavy as the milestone 1 to 3 soldiers.
      const parts = new Parts([0, 0, 0], [0, 0, 0]);
      def.build(parts);
      expect(parts.list.length, id).toBeLessThanOrEqual(80);
      expect(b.triangles, id).toBeGreaterThan(500);
      expect(b.triangles, id).toBeLessThan(1600);
      expect(Number.isFinite(b.centerY) && Number.isFinite(b.radius)).toBe(true);
      expect(b.centerY + b.radius).toBeGreaterThan(2.0);
      // Banners, sashes, shield faces, cloaks, plumes: a clear patch of the owner's colour.
      expect(playerArea(b), id).toBeGreaterThan(0.3);

      // The right hand: the item of the family, along the axis the clips expect.
      const ref = REFERENCE[def.weapon];
      if (ref) {
        expect(b.heldR, id).not.toBeNull();
        const axis = buildVisual(VISUALS[ref.id]).heldR!.axis;
        expect(angle(b.heldR!.axis, axis), id).toBeLessThan(ref.tolerance);
      }
      if (def.weapon === 'bow' || def.weapon === 'crew') expect(b.heldR, id).toBeNull();
      // Thrown items show only while in hand: the sling's stone and the fire pot have item groups.
      const used = groups(b);
      const expected = def.weapon === 'sling' ? [ToolGroup.None, ToolGroup.Stone] : def.weapon === 'throw' ? [ToolGroup.None, ToolGroup.Pot] : [ToolGroup.None];
      expect([...used.keys()].sort(), id).toEqual(expected);
      if (def.weapon === 'sling') {
        // Cords and pouch hang below the fist, the stone in the pouch.
        expect(b.heldR!.reach).toBeGreaterThan(0.3);
        expect(b.heldR!.reach).toBeLessThan(0.7);
        const fist = carryPoint(id, GRIP).y;
        expect(carryPoint(id, b.heldR!.tip).y).toBeLessThan(fist - 0.3);
        const stone = used.get(ToolGroup.Stone)!;
        expect(stone.other).toBe(0);
        expect(carryPoint(id, stone.c).y).toBeLessThan(fist - 0.3);
      }
      if (def.weapon === 'throw') {
        // The pot sits on the fist, all of it in its group, so nothing else is held.
        expect(b.heldR).toBeNull();
        const pot = used.get(ToolGroup.Pot)!;
        expect(pot.other).toBe(0);
        const c = carryPoint(id, pot.c);
        const g = carryPoint(id, GRIP);
        expect(c.y).toBeGreaterThan(g.y);
        expect(Math.hypot(c.x - g.x, c.y - g.y, c.z - g.z)).toBeLessThan(0.15);
      }
      // The left hand: the bow or the shield, otherwise free (the reins when mounted).
      if (def.weapon === 'bow' || def.shield) expect(b.heldL, id).not.toBeNull();
      else expect(b.heldL, id).toBeNull();
      if (def.shield) expect(b.heldL!.reach, id).toBeLessThan(0.95);
    });
  }

  it('pikes reach far beyond the spears of the same line', () => {
    for (const id of ['jp_nagae_pike', 'eg_azab_pike', 'en_pikeman'] as const) expect(built(id).heldR!.reach, id).toBeGreaterThan(4);
    for (const id of ['jp_hoko_spear', 'eg_menfat_spear', 'en_briton_spear', 'en_fyrd_spear'] as const) expect(built(id).heldR!.reach, id).toBeLessThan(2.2);
  });

  it('bands round the legs follow the thighs and shins of the body, outside them', () => {
    // The radius helpers match the limbs addBody makes.
    const body = new Parts([0, 0, 0], [0, 0, 0]);
    addBody(body, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', thigh: 'cloth1', shin: 'cloth1', foot: 'leather' });
    for (const [bone, radius] of [[Bone.ThighL, thighRadius], [Bone.ShinL, shinRadius]] as const) {
      const limb = body.list.find((q) => q.bone === bone && q.geo.type === 'CylinderGeometry')!;
      const pos = limb.geo.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        const r = Math.hypot(pos.getX(i) - 0.1, pos.getZ(i));
        if (r > 1e-6) expect(r).toBeCloseTo(radius(pos.getY(i)), 4);
      }
    }
    // Every ring stands proud of the limb along its whole height, the widest part included.
    const p = new Parts([0, 0, 0], [0, 0, 0]);
    limbRings(p, Bone.ThighL, 0.1, [0.9, 0.82, 0.7, 0.58, 0.5], thighRadius, 'cloth2', {}, 0.025);
    limbRings(p, Bone.ShinL, 0.1, [0.45, 0.4, 0.28, 0.16], shinRadius, 'cloth2', {}, 0.03);
    for (const q of p.list) {
      const radius = q.bone === Bone.ThighL ? thighRadius : shinRadius;
      const pos = q.geo.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        const gap = Math.hypot(pos.getX(i) - 0.1, pos.getZ(i)) - radius(pos.getY(i));
        expect(gap).toBeGreaterThan(0.002);
        expect(gap).toBeLessThan(0.004);
      }
    }
  });

  it('shield studs point out along the face of a turned shield', () => {
    for (const yaw of [0, 12, 30]) {
      const p = new Parts([0.3, 1.1, 0.3], [0, 0, 0]);
      const f = heldShield(p, { outline: rect(0.4, 0.6), drop: 0.1, yaw, board: ['wood', {}] });
      const n = p.list.length;
      stud(p, f, 0.05, 0.1, 0.02, 0.05, 'metal', {});
      // A cone's first vertex is its apex; the stud is centred on the face point it was given.
      const pos = p.list[n]!.geo.getAttribute('position');
      const c = f.at(0.05, 0.1, 0.02 + 0.05 * 0.45);
      const d = [pos.getX(0) - c[0], pos.getY(0) - c[1], pos.getZ(0) - c[2]];
      const l = Math.hypot(d[0]!, d[1]!, d[2]!);
      const a = (yaw * Math.PI) / 180;
      expect((d[0]! * Math.sin(a) + d[2]! * Math.cos(a)) / l, `yaw ${yaw}`).toBeGreaterThan(0.9999);
    }
  });

  it('spears and lances stand upright over the fist, axes and partisans rest on the right shoulder', () => {
    for (const id of IDS) {
      const def = MILESTONE4_VISUALS[id];
      const b = built(id);
      if (!b.heldR || (def.weapon !== 'spear' && def.weapon !== 'lance' && def.weapon !== 'polearm')) continue;
      const g = carryPoint(id, GRIP);
      const tip = carryPoint(id, b.heldR.tip);
      if (def.weapon === 'polearm') {
        expect(tip.y, id).toBeGreaterThan(1.6);
        expect(tip.z, id).toBeLessThan(g.z);
        expect(tip.x, id).toBeLessThan(0);
      } else {
        expect(tip.y - g.y, id).toBeGreaterThan(1.2);
        expect(Math.abs(tip.x - g.x), id).toBeLessThan(0.15);
        expect(Math.abs(tip.z - g.z), id).toBeLessThan(0.1);
      }
    }
  });
});
