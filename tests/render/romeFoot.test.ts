// Rome, early Republic and Imperial foot (play-test round 8, docs/feedback8-notes.md "roman-sim
// contract"): the 7 models build finite low poly geometry inside the part and triangle budget of the
// milestone 4 soldiers, each its own model, carry a clear patch of the player colour, match the weapon
// family and shield of their unit types, hold the spear and the gladius on the axes the clips expect,
// keep the velite's javelin in the Pot item group, and keep the scutum inside the shield arm's reach.

import { describe, expect, it } from 'vitest';
import { UNIT_TYPES } from '../../src/data/units';
import { buildVisual, GROUP_STRIDE, Paint, type BuiltVisual } from '../../src/render/units/build';
import { Bone } from '../../src/render/units/rig';
import { VISUALS } from '../../src/render/units/visuals';
import { ROME_FOOT, type RomeFootId } from '../../src/render/units/visuals/romeFoot';
import { Parts, ToolGroup } from '../../src/render/units/visuals/types';

const IDS = Object.keys(ROME_FOOT) as RomeFootId[];
const cache = new Map<RomeFootId, BuiltVisual>();
const built = (id: RomeFootId): BuiltVisual => {
  let b = cache.get(id);
  if (!b) {
    b = buildVisual(ROME_FOOT[id]);
    cache.set(id, b);
  }
  return b;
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

/** Item groups in use, with the bones their vertices hang on. */
function groups(b: BuiltVisual): Map<number, Set<number>> {
  const rw = b.geometry.getAttribute('rwPart');
  const out = new Map<number, Set<number>>();
  for (let i = 0; i < rw.count; i++) {
    const v = Math.round(rw.getX(i));
    const g = Math.floor(v / GROUP_STRIDE);
    if (!out.has(g)) out.set(g, new Set());
    out.get(g)!.add(v % GROUP_STRIDE);
  }
  return out;
}

describe('Roman early and Imperial foot visuals', () => {
  it('each id has its own model, shared with no other visual', () => {
    expect(new Set(IDS.map((id) => ROME_FOOT[id])).size).toBe(IDS.length);
    const others = new Set(Object.entries(VISUALS).filter(([id]) => !(id in ROME_FOOT)).map(([, d]) => d));
    for (const id of IDS) {
      expect(others.has(ROME_FOOT[id]), id).toBe(false);
      expect(VISUALS[id]).toBe(ROME_FOOT[id]);
    }
  });

  it('match every unit type that uses them: weapon family and shield', () => {
    const used = new Set<string>();
    for (const t of UNIT_TYPES) {
      if (!(t.visual in ROME_FOOT)) continue;
      used.add(t.visual);
      const def = ROME_FOOT[t.visual as RomeFootId];
      expect(def.weapon, t.id).toBe(t.weapon);
      expect(def.shield, t.id).toBe(t.hasShield);
    }
    expect(used.size).toBe(IDS.length);
  });

  for (const id of IDS) {
    it(`${id} builds finite and low poly, in the player colour, with its weapon and shield`, () => {
      const def = ROME_FOOT[id];
      const b = built(id);
      const pos = b.geometry.getAttribute('position');
      const nor = b.geometry.getAttribute('normal');
      for (let i = 0; i < pos.count; i++) {
        expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))).toBe(true);
        expect(Number.isFinite(nor.getX(i) + nor.getY(i) + nor.getZ(i))).toBe(true);
      }
      // Part and triangle budget (TECH 11): the milestone 4 soldiers' numbers.
      const parts = new Parts([0, 0, 0], [0, 0, 0]);
      def.build(parts);
      expect(parts.list.length, id).toBeLessThanOrEqual(80);
      expect(b.triangles, id).toBeGreaterThan(500);
      expect(b.triangles, id).toBeLessThan(1600);
      expect(b.centerY + b.radius).toBeGreaterThan(2.0);
      expect(playerArea(b), id).toBeGreaterThan(0.3);

      // Right hand: the spear on the yari's axis, the gladius near the arming sword's.
      const ref = def.weapon === 'spear' ? { id: 'jp_yari_ashigaru' as const, tol: 2 } : def.weapon === 'sword' ? { id: 'en_man_at_arms' as const, tol: 10 } : null;
      if (ref) {
        expect(b.heldR, id).not.toBeNull();
        expect(angle(b.heldR!.axis, buildVisual(VISUALS[ref.id]).heldR!.axis), id).toBeLessThan(ref.tol);
      }
      if (def.weapon === 'bow' || def.weapon === 'throw') expect(b.heldR, id).toBeNull();
      // The thrown javelin is in the Pot group, all of it on the right forearm.
      const used = groups(b);
      expect([...used.keys()].sort(), id).toEqual(def.weapon === 'throw' ? [ToolGroup.None, ToolGroup.Pot] : [ToolGroup.None]);
      if (def.weapon === 'throw') expect([...used.get(ToolGroup.Pot)!]).toEqual([Bone.ForearmR]);
      // Left hand: the bow or the shield, which stays inside the reach the shield clips allow.
      if (def.weapon === 'bow' || def.shield) expect(b.heldL, id).not.toBeNull();
      if (def.shield) expect(b.heldL!.reach, id).toBeLessThan(0.95);
    });
  }

  it('the triarii carry a longer spear than the hastati', () => {
    expect(built('ro_triarius').heldR!.reach).toBeGreaterThan(built('ro_hastatus').heldR!.reach + 0.3);
  });
});
