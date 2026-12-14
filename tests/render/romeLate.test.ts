// Late Roman and Byzantine foot visuals (play-test round 8, docs/feedback8-notes.md "roman-sim
// contract"): Palatini, Skoutatoi, Menavlatoi, the Varangian Guard, Toxotai and the hand-gunners build
// finite low poly geometry inside the milestone 4 part and triangle budget, each with its own model,
// a clear patch of the player colour and the weapon family and shield of its unit type, held on the
// axes the clips were tuned on. Curved shields stay in front of the legs and bend back at the rim.

import { describe, expect, it } from 'vitest';
import { UNIT_TYPES, type WeaponKind } from '../../src/data/units';
import { carryFor } from '../../src/render/units/anim/carry';
import { buildVisual, Paint, type BuiltVisual } from '../../src/render/units/build';
import { Bone, BONES_SIZE, MAT_SIZE, solvePose } from '../../src/render/units/rig';
import { VISUALS } from '../../src/render/units/visuals';
import { ROME_LATE, type RomeLateId } from '../../src/render/units/visuals/romeLate';
import { curvedShield, kiteColumns, ovalColumns } from '../../src/render/units/visuals/romeLateGear';
import { Parts } from '../../src/render/units/visuals/types';

const IDS = Object.keys(ROME_LATE) as RomeLateId[];
const cache = new Map<RomeLateId, BuiltVisual>();
const built = (id: RomeLateId): BuiltVisual => {
  let b = cache.get(id);
  if (!b) {
    b = buildVisual(ROME_LATE[id]);
    cache.set(id, b);
  }
  return b;
};

const REFERENCE: Partial<Record<WeaponKind, { id: keyof typeof VISUALS; tolerance: number }>> = {
  spear: { id: 'jp_yari_ashigaru', tolerance: 2 },
  sword: { id: 'en_man_at_arms', tolerance: 10 },
  polearm: { id: 'en_billman', tolerance: 3 },
};

const angle = (a: readonly number[], b: readonly number[]): number =>
  (Math.acos(Math.min(1, a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!)) * 180) / Math.PI;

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

describe('late Roman and Byzantine foot visuals', () => {
  it('cover all 6 ids, each with its own model, none shared with another visual', () => {
    expect(IDS.length).toBe(6);
    const others = new Set(Object.entries(VISUALS).filter(([id]) => !(id in ROME_LATE)).map(([, d]) => d));
    for (const id of IDS) {
      expect(others.has(ROME_LATE[id]), id).toBe(false);
      expect(VISUALS[id]).toBe(ROME_LATE[id]);
    }
    expect(new Set(Object.values(ROME_LATE)).size).toBe(6);
  });

  it('match every unit type that uses them: weapon family and shield', () => {
    const used = new Set<string>();
    for (const t of UNIT_TYPES) {
      if (!(t.visual in ROME_LATE)) continue;
      used.add(t.visual);
      const def = ROME_LATE[t.visual as RomeLateId];
      expect(def.weapon, t.id).toBe(t.weapon);
      expect(def.shield, t.id).toBe(t.hasShield);
    }
    expect(used.size).toBe(6);
  });

  for (const id of IDS) {
    it(`${id} builds finite and low poly, in the player colour, with its weapon and shield`, () => {
      const def = ROME_LATE[id];
      const b = built(id);
      const pos = b.geometry.getAttribute('position');
      const nor = b.geometry.getAttribute('normal');
      for (let i = 0; i < pos.count; i++) {
        expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))).toBe(true);
        expect(Number.isFinite(nor.getX(i) + nor.getY(i) + nor.getZ(i))).toBe(true);
      }
      const parts = new Parts([0, 0, 0], [0, 0, 0]);
      def.build(parts);
      expect(parts.list.length, id).toBeLessThanOrEqual(80);
      expect(b.triangles, id).toBeGreaterThan(500);
      expect(b.triangles, id).toBeLessThan(1600);
      expect(b.centerY + b.radius).toBeGreaterThan(2.0);
      expect(playerArea(b), id).toBeGreaterThan(0.3);
      const ref = REFERENCE[def.weapon];
      if (ref) {
        expect(b.heldR, id).not.toBeNull();
        expect(angle(b.heldR!.axis, buildVisual(VISUALS[ref.id]).heldR!.axis), id).toBeLessThan(ref.tolerance);
      }
      if (def.weapon === 'bow') expect(b.heldR, id).toBeNull();
      if (def.weapon === 'bow' || def.shield) expect(b.heldL, id).not.toBeNull();
      else expect(b.heldL, id).toBeNull();
      if (def.shield) expect(b.heldL!.reach, id).toBeLessThan(0.95);
    });
  }

  it('the menavlion reaches beyond the kontarion, both short of a pike', () => {
    const kontarion = built('ro_skoutatos').heldR!.reach;
    const menavlion = built('ro_menavlatos').heldR!.reach;
    expect(kontarion).toBeGreaterThan(1.6);
    expect(menavlion).toBeGreaterThan(kontarion + 0.2);
    expect(menavlion).toBeLessThan(3);
  });

  it('curved shields bend back at the rim and keep the boss on the face', () => {
    for (const cols of [ovalColumns(0.66, 1.06), kiteColumns(0.56, 1.02)]) {
      // Columns run left to right, each with its top over its bottom.
      for (let i = 0; i < cols.length; i++) {
        expect(cols[i]![1]).toBeGreaterThanOrEqual(cols[i]![2]);
        if (i > 0) expect(cols[i]![0]).toBeGreaterThan(cols[i - 1]![0]);
      }
      const p = new Parts([0.12, 1.2, 0.38], [0, 0, 0]);
      const f = curvedShield(p, { cols, drop: 0.2, bend: 0.08, yaw: 0, board: ['wood', {}] });
      const mid = f.at(0, 0, 0);
      const rim = f.at(cols[0]![0], 0, 0);
      expect(mid[2] - rim[2]).toBeCloseTo(0.08, 5);
    }
  });

  it('big shields stay in front of the legs in the shield carry', () => {
    for (const id of ['ro_palatinus', 'ro_skoutatos', 'ro_menavlatos'] as const) {
      const def = ROME_LATE[id];
      const b = built(id);
      const bones = new Float32Array(BONES_SIZE);
      solvePose(carryFor(def.weapon, def.shield).base, bones);
      const o = Bone.ForearmL * MAT_SIZE;
      const pos = b.geometry.getAttribute('position');
      const rw = b.geometry.getAttribute('rwPart');
      let minZ = Infinity;
      let minY = Infinity;
      for (let i = 0; i < pos.count; i++) {
        if (Math.round(rw.getX(i)) !== Bone.ForearmL || Math.round(rw.getY(i)) !== Paint.Player) continue;
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        const wy = bones[o + 4]! * x + bones[o + 5]! * y + bones[o + 6]! * z + bones[o + 7]!;
        const wz = bones[o + 8]! * x + bones[o + 9]! * y + bones[o + 10]! * z + bones[o + 11]!;
        minZ = Math.min(minZ, wz);
        minY = Math.min(minY, wy);
      }
      // Ahead of a striding knee and clear of the ground.
      expect(minZ, id).toBeGreaterThan(0.25);
      expect(minY, id).toBeGreaterThan(0.35);
    }
  });
});
