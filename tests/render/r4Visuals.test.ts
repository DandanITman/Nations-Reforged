// Play-test round 4 visuals (docs/GDD.md section 3, TECH 11): the three heroes (mounted, sword in the
// sword carry, a horo or cape in the player colour and no back standard, so they never read as a
// general) and the three elite squads (Iga Shinobi, Kushite Archers, Knights Templar) build finite low
// poly geometry inside the part and triangle budget, each has its own model, carries the player
// colour, and holds the weapon family and shield of its unit types.

import { describe, expect, it } from 'vitest';
import { UNIT_TYPES, type WeaponKind } from '../../src/data/units';
import { carryFor } from '../../src/render/units/anim/carry';
import { buildVisual, GROUP_STRIDE, Paint, type BuiltVisual } from '../../src/render/units/build';
import { Bone, BONES_SIZE, GRIP, MAT_SIZE, solvePose } from '../../src/render/units/rig';
import { VISUALS } from '../../src/render/units/visuals';
import { MILESTONE5_VISUALS } from '../../src/render/units/visuals/m5';
import { ROUND4_VISUALS, type R4Id } from '../../src/render/units/visuals/r4';
import { Parts, ToolGroup, type VisualDef } from '../../src/render/units/visuals/types';

const IDS = Object.keys(ROUND4_VISUALS) as R4Id[];
const HEROES = IDS.filter((id) => id.endsWith('_hero'));
const GENERALS = ['jp_general', 'eg_general', 'en_general'] as const;
const cache = new Map<VisualDef, BuiltVisual>();
const built = (def: VisualDef): BuiltVisual => {
  let b = cache.get(def);
  if (!b) {
    b = buildVisual(def);
    cache.set(def, b);
  }
  return b;
};

/** The item axis of an older visual of the same family, the reference the clips were tuned on. */
const REFERENCE: Partial<Record<WeaponKind, { id: keyof typeof VISUALS; tolerance: number }>> = {
  lance: { id: 'en_knight', tolerance: 2 },
  sword: { id: 'en_man_at_arms', tolerance: 10 },
};

const angle = (a: readonly number[], b: readonly number[]): number =>
  (Math.acos(Math.min(1, a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!)) * 180) / Math.PI;

/** Surface area (m^2) of the triangles painted in the player colour (built geometry). */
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

/** Authored parts of a visual. */
function partsOf(def: VisualDef): Parts {
  const parts = new Parts([0, 0, 0], [0, 0, 0]);
  def.build(parts);
  return parts;
}

/** Player colour area (m^2) of body parts (not held items) whose middle is at or above `minY` (rest pose). */
function highPlayerArea(def: VisualDef, minY: number): number {
  let area = 0;
  for (const part of partsOf(def).list) {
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

/** Highest point (m) of the body parts (not held items) in the rest pose. */
function bodyTop(def: VisualDef): number {
  let top = -Infinity;
  for (const part of partsOf(def).list) {
    if (part.carry) continue;
    part.geo.computeBoundingBox();
    top = Math.max(top, part.geo.boundingBox!.max.y);
  }
  return top;
}

/** A point in the right forearm's bone space, in model space in the carry pose. */
function carryPoint(def: VisualDef, p: readonly number[]): { x: number; y: number; z: number } {
  const bones = new Float32Array(BONES_SIZE);
  solvePose(carryFor(def.weapon, def.shield).base, bones);
  const o = Bone.ForearmR * MAT_SIZE;
  return {
    x: bones[o]! * p[0]! + bones[o + 1]! * p[1]! + bones[o + 2]! * p[2]! + bones[o + 3]!,
    y: bones[o + 4]! * p[0]! + bones[o + 5]! * p[1]! + bones[o + 6]! * p[2]! + bones[o + 7]!,
    z: bones[o + 8]! * p[0]! + bones[o + 9]! * p[1]! + bones[o + 10]! * p[2]! + bones[o + 11]!,
  };
}

describe('round 4 visuals', () => {
  it('cover a hero and an elite squad per nation, each with its own model, none borrowed from another id', () => {
    expect(IDS.length).toBe(6);
    expect(new Set(IDS.map((id) => ROUND4_VISUALS[id])).size).toBe(6);
    const older = new Set(Object.entries(VISUALS).filter(([id]) => !(id in ROUND4_VISUALS)).map(([, d]) => d));
    for (const id of IDS) {
      expect(older.has(ROUND4_VISUALS[id]), id).toBe(false);
      expect(VISUALS[id]).toBe(ROUND4_VISUALS[id]);
    }
  });

  it('match every unit type that uses them: weapon family, shield, mount and special; every id is used', () => {
    const used = new Set<string>();
    for (const t of UNIT_TYPES) {
      if (!(t.visual in ROUND4_VISUALS)) continue;
      used.add(t.visual);
      const def = ROUND4_VISUALS[t.visual as R4Id];
      expect(def.weapon, t.id).toBe(t.weapon);
      expect(def.shield, t.id).toBe(t.hasShield);
      if (t.visual.endsWith('_hero')) {
        expect(t.special, t.id).toBe('hero');
        expect(t.mount, t.id).toBe('horse');
      } else {
        expect(t.special, t.id).not.toBe('hero');
      }
    }
    expect(used.size).toBe(6);
  });

  for (const id of IDS) {
    it(`${id} builds finite and low poly, in the player colour, with its weapon and shield`, () => {
      const def = ROUND4_VISUALS[id];
      const b = built(def);
      const pos = b.geometry.getAttribute('position');
      const nor = b.geometry.getAttribute('normal');
      for (let i = 0; i < pos.count; i++) {
        expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))).toBe(true);
        expect(Number.isFinite(nor.getX(i) + nor.getY(i) + nor.getZ(i))).toBe(true);
      }
      // Part and triangle budget (TECH 11): as heavy as the milestone 4 and 5 soldiers.
      expect(partsOf(def).list.length, id).toBeLessThanOrEqual(80);
      expect(b.triangles, id).toBeGreaterThan(500);
      expect(b.triangles, id).toBeLessThan(1600);
      expect(Number.isFinite(b.centerY) && Number.isFinite(b.radius)).toBe(true);
      // Every vertex is painted: fixed, player or skin; one item group only (nothing swaps).
      const rw = b.geometry.getAttribute('rwPart');
      const groups = new Set<number>();
      for (let i = 0; i < rw.count; i++) {
        expect([Paint.Fixed, Paint.Player, Paint.Skin]).toContain(Math.round(rw.getY(i)));
        groups.add(Math.floor(Math.round(rw.getX(i)) / GROUP_STRIDE));
      }
      expect([...groups], id).toEqual([ToolGroup.None]);
      // A clear patch of the owner's colour: horo, capes, surcoats, sashes, pennons, shield rims.
      expect(playerArea(b), id).toBeGreaterThan(0.3);

      // The right hand: the item of the family, along the axis the clips expect.
      const ref = REFERENCE[def.weapon];
      if (ref) {
        expect(b.heldR, id).not.toBeNull();
        expect(angle(b.heldR!.axis, built(VISUALS[ref.id]).heldR!.axis), id).toBeLessThan(ref.tolerance);
      }
      if (def.weapon === 'bow') expect(b.heldR, id).toBeNull();
      // The left hand: the bow or the shield, otherwise free (the reins when mounted).
      if (def.weapon === 'bow' || def.shield) expect(b.heldL, id).not.toBeNull();
      else expect(b.heldL, id).toBeNull();
      if (def.shield) expect(b.heldL!.reach, id).toBeLessThan(0.95);
    });
  }

  it('heroes hold a sword of the sword family and nothing in the left hand', () => {
    expect(HEROES.length).toBe(3);
    for (const id of HEROES) {
      const def = ROUND4_VISUALS[id];
      const b = built(def);
      expect(def.weapon).toBe('sword');
      expect(def.shield).toBe(false);
      expect(b.heldR!.reach, id).toBeGreaterThan(0.6);
      expect(b.heldR!.reach, id).toBeLessThan(1.1);
      expect(b.heldL, id).toBeNull();
    }
  });

  it('heroes carry no standard: no player colour flies high and they stand far lower than a general', () => {
    for (const g of GENERALS) {
      expect(highPlayerArea(MILESTONE5_VISUALS[g], 2.0), g).toBeGreaterThan(0.25);
      expect(bodyTop(MILESTONE5_VISUALS[g]), g).toBeGreaterThan(2.7);
    }
    for (const id of HEROES) {
      const def = ROUND4_VISUALS[id];
      expect(highPlayerArea(def, 2.0), id).toBeLessThan(0.02);
      expect(bodyTop(def), id).toBeLessThan(2.45);
      // Grander than a soldier: a crest, horns or a crown above the head.
      expect(bodyTop(def), id).toBeGreaterThan(1.95);
    }
    // And each hero differs from his nation's general.
    for (const n of ['jp', 'eg', 'en'] as const) {
      const hero = ROUND4_VISUALS[`${n}_hero`];
      const general = MILESTONE5_VISUALS[`${n}_general`];
      expect(hero.palette, n).not.toEqual(general.palette);
      expect(built(hero).triangles, n).not.toBe(built(general).triangles);
    }
  });

  it('the Templar lance stands upright over the fist like the knight', () => {
    const def = ROUND4_VISUALS.en_templar;
    const b = built(def);
    const g = carryPoint(def, GRIP);
    const tip = carryPoint(def, b.heldR!.tip);
    expect(tip.y - g.y).toBeGreaterThan(1.2);
    expect(Math.abs(tip.x - g.x)).toBeLessThan(0.15);
    expect(Math.abs(tip.z - g.z)).toBeLessThan(0.1);
  });

  it('the elites look different from the older units they recall', () => {
    expect(ROUND4_VISUALS.eg_kushite_archer).not.toBe(VISUALS.eg_nubian_bow);
    expect(ROUND4_VISUALS.eg_kushite_archer.palette).not.toEqual(VISUALS.eg_nubian_bow.palette);
    expect(built(ROUND4_VISUALS.eg_kushite_archer).triangles).not.toBe(built(VISUALS.eg_nubian_bow).triangles);
    expect(ROUND4_VISUALS.en_templar.palette).not.toEqual(VISUALS.en_knight.palette);
    expect(built(ROUND4_VISUALS.en_templar).triangles).not.toBe(built(VISUALS.en_knight).triangles);
  });
});
