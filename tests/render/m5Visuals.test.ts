// Milestone 5 visuals (docs/GDD.md sections 3 and 10, TECH 11 and 24.7): the three generals (mounted
// commanders with a tall standard in the player colour) and the three engineers (the 'tool' family with
// a spade, axe, pick and mallet as swappable items like citizens) build finite low poly geometry inside
// the part and triangle budget, each has its own model, carries the player colour, and holds the weapon
// family and shield of its unit types.

import { describe, expect, it } from 'vitest';
import { UNIT_TYPES } from '../../src/data/units';
import { buildVisual, GROUP_STRIDE, Paint, type BuiltVisual } from '../../src/render/units/build';
import { Bone, GRIP } from '../../src/render/units/rig';
import { VISUALS } from '../../src/render/units/visuals';
import { MILESTONE3_VISUALS } from '../../src/render/units/visuals/m3';
import { MILESTONE5_VISUALS, type M5Id } from '../../src/render/units/visuals/m5';
import { SPADE_LEN } from '../../src/render/units/visuals/m5Gear';
import { Parts, ToolGroup } from '../../src/render/units/visuals/types';

const IDS = Object.keys(MILESTONE5_VISUALS) as M5Id[];
const GENERALS = IDS.filter((id) => id.endsWith('_general'));
const ENGINEERS = IDS.filter((id) => id.endsWith('_engineer'));
const cache = new Map<M5Id, BuiltVisual>();
const built = (id: M5Id): BuiltVisual => {
  let b = cache.get(id);
  if (!b) {
    b = buildVisual(MILESTONE5_VISUALS[id]);
    cache.set(id, b);
  }
  return b;
};

const angle = (a: readonly number[], b: readonly number[]): number =>
  (Math.acos(Math.min(1, a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!)) * 180) / Math.PI;

/** Surface area (m^2) of the player colour parts whose middle is at or above model height `minY` (rest pose). */
function playerArea(def: (typeof MILESTONE5_VISUALS)[M5Id], minY = -Infinity): number {
  const parts = new Parts([0, 0, 0], [0, 0, 0]);
  def.build(parts);
  let area = 0;
  for (const part of parts.list) {
    if (part.slot !== 'player' || part.carry) continue;
    part.geo.computeBoundingBox();
    const box = part.geo.boundingBox!;
    if ((box.min.y + box.max.y) / 2 < minY) continue;
    const g = part.geo.index ? part.geo.toNonIndexed() : part.geo;
    const pos = g.getAttribute('position');
    for (let i = 0; i + 2 < pos.count; i += 3) {
      const ax = pos.getX(i + 1) - pos.getX(i);
      const ay = pos.getY(i + 1) - pos.getY(i);
      const az = pos.getZ(i + 1) - pos.getZ(i);
      const bx = pos.getX(i + 2) - pos.getX(i);
      const by = pos.getY(i + 2) - pos.getY(i);
      const bz = pos.getZ(i + 2) - pos.getZ(i);
      area += 0.5 * Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
    }
  }
  return area;
}

/** Item groups the built visual uses, with the bones their vertices hang on and the farthest reach from the right fist. */
function groups(b: BuiltVisual): Map<number, { bones: Set<number>; reach: number }> {
  const pos = b.geometry.getAttribute('position');
  const rw = b.geometry.getAttribute('rwPart');
  const out = new Map<number, { bones: Set<number>; reach: number }>();
  for (let i = 0; i < rw.count; i++) {
    const v = Math.round(rw.getX(i));
    const g = Math.floor(v / GROUP_STRIDE);
    let e = out.get(g);
    if (!e) {
      e = { bones: new Set(), reach: 0 };
      out.set(g, e);
    }
    e.bones.add(v % GROUP_STRIDE);
    if (v % GROUP_STRIDE === Bone.ForearmR) e.reach = Math.max(e.reach, Math.hypot(pos.getX(i) - GRIP[0], pos.getY(i) - GRIP[1], pos.getZ(i) - GRIP[2]));
  }
  return out;
}

describe('milestone 5 visuals', () => {
  it('cover a general and an engineer per nation, each with its own model, none borrowed from an older unit', () => {
    expect(IDS.length).toBe(6);
    for (const n of ['jp', 'eg', 'en']) for (const r of ['general', 'engineer']) expect(IDS).toContain(`${n}_${r}`);
    expect(new Set(IDS.map((id) => MILESTONE5_VISUALS[id])).size).toBe(6);
    const older = new Set(Object.entries(VISUALS).filter(([id]) => !(id in MILESTONE5_VISUALS)).map(([, d]) => d));
    for (const id of IDS) {
      expect(older.has(MILESTONE5_VISUALS[id]), id).toBe(false);
      expect(VISUALS[id]).toBe(MILESTONE5_VISUALS[id]);
    }
    // Engineers swap tools like citizens, but never wear a citizen's model.
    for (const id of ENGINEERS) for (const civil of Object.values(MILESTONE3_VISUALS)) expect(MILESTONE5_VISUALS[id]).not.toBe(civil);
  });

  it('match every unit type that uses them: weapon family, shield, mount and special; every id is used', () => {
    const used = new Set<string>();
    for (const t of UNIT_TYPES) {
      if (!(t.visual in MILESTONE5_VISUALS)) continue;
      used.add(t.visual);
      const def = MILESTONE5_VISUALS[t.visual as M5Id];
      expect(def.weapon, t.id).toBe(t.weapon);
      expect(def.shield, t.id).toBe(t.hasShield);
      if (t.visual.endsWith('_general')) {
        expect(t.special, t.id).toBe('general');
        expect(t.mount, t.id).toBe('horse');
      } else {
        expect(t.special, t.id).toBe('engineer');
        expect(t.weapon, t.id).toBe('tool');
        expect(t.mount, t.id).toBe('none');
      }
    }
    expect(used.size).toBe(6);
  });

  for (const id of IDS) {
    it(`${id} builds finite and low poly, in the player colour, with its weapon family and hands`, () => {
      const def = MILESTONE5_VISUALS[id];
      const b = built(id);
      const pos = b.geometry.getAttribute('position');
      const nor = b.geometry.getAttribute('normal');
      for (let i = 0; i < pos.count; i++) {
        expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))).toBe(true);
        expect(Number.isFinite(nor.getX(i) + nor.getY(i) + nor.getZ(i))).toBe(true);
      }
      // Part and triangle budget (TECH 11): as heavy as the milestone 4 soldiers.
      const parts = new Parts([0, 0, 0], [0, 0, 0]);
      def.build(parts);
      expect(parts.list.length, id).toBeLessThanOrEqual(80);
      expect(b.triangles, id).toBeGreaterThan(500);
      expect(b.triangles, id).toBeLessThan(1600);
      expect(Number.isFinite(b.centerY) && Number.isFinite(b.radius)).toBe(true);
      // Every vertex is painted: fixed, player or skin.
      const rw = b.geometry.getAttribute('rwPart');
      for (let i = 0; i < rw.count; i++) expect([Paint.Fixed, Paint.Player, Paint.Skin]).toContain(Math.round(rw.getY(i)));
      // Nobody holds anything in the left hand: the reins when mounted, free on foot.
      expect(b.heldL, id).toBeNull();
      if (def.weapon === 'sword') {
        // Generals: the sword along the axis the sword clips were tuned on, a tall standard, a big
        // patch of the player colour.
        expect(def.shield).toBe(false);
        expect(b.heldR, id).not.toBeNull();
        expect(angle(b.heldR!.axis, buildVisual(VISUALS.en_man_at_arms).heldR!.axis), id).toBeLessThan(10);
        expect(b.heldR!.reach, id).toBeGreaterThan(0.6);
        expect(b.heldR!.reach, id).toBeLessThan(1.1);
        expect(b.centerY + b.radius, id).toBeGreaterThan(2.8);
        expect(playerArea(def), id).toBeGreaterThan(0.6);
        expect([...groups(b).keys()], id).toEqual([ToolGroup.None]);
      } else {
        // Engineers: no fixed item (the tools swap), the citizens' four groups, a clear patch of colour.
        expect(def.weapon).toBe('tool');
        expect(b.heldR, id).toBeNull();
        expect(b.centerY + b.radius, id).toBeGreaterThan(1.8);
        expect(playerArea(def), id).toBeGreaterThan(0.12);
        const g = groups(b);
        expect([...g.keys()].sort(), id).toEqual([ToolGroup.None, ToolGroup.Hoe, ToolGroup.Axe, ToolGroup.Pick, ToolGroup.Hammer]);
        // Every tool hangs on the right forearm only.
        for (const t of [ToolGroup.Hoe, ToolGroup.Axe, ToolGroup.Pick, ToolGroup.Hammer]) expect([...g.get(t)!.bones], `${id} group ${t}`).toEqual([Bone.ForearmR]);
        // The spade reaches as far as a citizen's hoe, so the work clips and a dropped tool fit it.
        expect(g.get(ToolGroup.Hoe)!.reach, id).toBeGreaterThan(SPADE_LEN - 0.05);
        expect(g.get(ToolGroup.Hoe)!.reach, id).toBeLessThan(SPADE_LEN + 0.12);
      }
    });
  }

  it('generals carry their standards high, the flag in the player colour above the army', () => {
    for (const id of GENERALS) {
      // On foot the flag already flies above 2 m; mounted it rides another meter higher.
      expect(playerArea(MILESTONE5_VISUALS[id], 2.0), id).toBeGreaterThan(0.25);
    }
  });

  it('engineers of each nation look different from each other and from their generals', () => {
    const tris = new Set(IDS.map((id) => built(id).triangles));
    expect(tris.size).toBeGreaterThanOrEqual(5);
    for (const n of ['jp', 'eg', 'en'] as const) expect(MILESTONE5_VISUALS[`${n}_engineer`].palette).not.toEqual(MILESTONE5_VISUALS[`${n}_general`].palette);
  });
});
