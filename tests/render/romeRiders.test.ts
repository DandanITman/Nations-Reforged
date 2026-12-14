// Rome's riders, crews and civil units (play-test round 8, docs/feedback8-notes.md "roman-art C"): the
// Equites, the Legatus, Julius Caesar, the Fabri, the engine and gun crews (romeSupport.ts) and the
// seven civil units (civilRome.ts) build finite low poly geometry inside the budgets of the other
// nations' models of the same kind, carry the player colour, hold the item their weapon family and
// shield call for, and the Roman horses wear lighter tack under light riders than under commanders.

import { describe, expect, it } from 'vitest';
import { getUnitType, UNIT_TYPES } from '../../src/data/units';
import { buildVisual, GROUP_STRIDE, Paint, type BuiltVisual } from '../../src/render/units/build';
import { buildHorse } from '../../src/render/units/mount/horseModel';
import { RigidPaint } from '../../src/render/units/mount/rigidMaterial';
import { VISUALS } from '../../src/render/units/visuals';
import { ROME_CIVIL, type RomeCivilId } from '../../src/render/units/visuals/civilRome';
import { ROME_SUPPORT, type RomeSupportId } from '../../src/render/units/visuals/romeSupport';
import { Parts, ToolGroup, type VisualDef } from '../../src/render/units/visuals/types';

const SUPPORT = Object.keys(ROME_SUPPORT) as RomeSupportId[];
const CIVIL = Object.keys(ROME_CIVIL) as RomeCivilId[];
const cache = new Map<VisualDef, BuiltVisual>();
const built = (def: VisualDef): BuiltVisual => {
  let b = cache.get(def);
  if (!b) {
    b = buildVisual(def);
    cache.set(def, b);
  }
  return b;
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

/** Item groups used by a built visual. */
function groups(b: BuiltVisual): number[] {
  const rw = b.geometry.getAttribute('rwPart');
  const out = new Set<number>();
  for (let i = 0; i < rw.count; i++) out.add(Math.floor(Math.round(rw.getX(i)) / GROUP_STRIDE));
  return [...out].sort();
}

function partCount(def: VisualDef): number {
  const p = new Parts([0, 0, 0], [0, 0, 0]);
  def.build(p);
  return p.list.length;
}

function finite(b: BuiltVisual): void {
  const pos = b.geometry.getAttribute('position');
  const nor = b.geometry.getAttribute('normal');
  for (let i = 0; i < pos.count; i++) {
    expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))).toBe(true);
    expect(Number.isFinite(nor.getX(i) + nor.getY(i) + nor.getZ(i))).toBe(true);
  }
}

describe('Roman riders and crews', () => {
  it('are their own models, used by the Roman unit types with the matching weapon family', () => {
    expect(new Set(SUPPORT.map((id) => ROME_SUPPORT[id])).size).toBe(SUPPORT.length);
    const others = new Set(Object.entries(VISUALS).filter(([id]) => !id.startsWith('ro_')).map(([, d]) => d));
    for (const id of SUPPORT) {
      expect(others.has(ROME_SUPPORT[id]), id).toBe(false);
      expect(VISUALS[id]).toBe(ROME_SUPPORT[id]);
    }
    const used = new Set<string>();
    for (const t of UNIT_TYPES) {
      if (!(t.visual in ROME_SUPPORT)) continue;
      used.add(t.visual);
      const def = ROME_SUPPORT[t.visual as RomeSupportId];
      expect(def.weapon, t.id).toBe(t.weapon);
      // The Fabri carry their scutum slung on the back, so their hands stay free for the tools.
      if (t.visual === 'ro_engineer') expect(def.shield, t.id).toBe(false);
      else expect(def.shield, t.id).toBe(t.hasShield);
    }
    expect(used.size).toBe(SUPPORT.length);
  });

  for (const id of SUPPORT) {
    it(`${id} builds finite and low poly, in the player colour`, () => {
      const def = ROME_SUPPORT[id];
      const b = built(def);
      finite(b);
      expect(partCount(def), id).toBeLessThanOrEqual(80);
      expect(b.triangles, id).toBeGreaterThan(500);
      expect(b.triangles, id).toBeLessThan(1600);
      expect(playerArea(b), id).toBeGreaterThan(id === 'ro_gun_crew' ? 0.08 : 0.2);
    });
  }

  it('the Equites hold a spear and a small shield, lighter than an English Knight', () => {
    const b = built(ROME_SUPPORT.ro_eques);
    expect(b.heldR).not.toBeNull();
    expect(angle(b.heldR!.axis, built(VISUALS.en_hobelar).heldR!.axis)).toBeLessThan(3);
    expect(b.heldL).not.toBeNull();
    expect(b.heldL!.reach).toBeLessThan(0.95);
    expect(b.triangles).toBeLessThan(built(VISUALS.en_knight).triangles);
  });

  it('the Legatus carries a high standard, Caesar none; both hold a gladius on the sword axis', () => {
    const ref = built(VISUALS.en_man_at_arms).heldR!.axis;
    for (const id of ['ro_general', 'ro_hero'] as const) {
      const b = built(ROME_SUPPORT[id]);
      expect(b.heldR, id).not.toBeNull();
      expect(angle(b.heldR!.axis, ref), id).toBeLessThan(10);
      expect(b.heldR!.reach, id).toBeGreaterThan(0.6);
      expect(b.heldR!.reach, id).toBeLessThan(1.1);
      expect(b.heldL, id).toBeNull();
    }
    expect(built(ROME_SUPPORT.ro_general).centerY + built(ROME_SUPPORT.ro_general).radius).toBeGreaterThan(2.8);
  });

  it('the Fabri swap a shovel, an axe, a dolabra and a mallet; the crews hold nothing or the rammer', () => {
    expect(groups(built(ROME_SUPPORT.ro_engineer))).toEqual([ToolGroup.None, ToolGroup.Hoe, ToolGroup.Axe, ToolGroup.Pick, ToolGroup.Hammer]);
    expect(built(ROME_SUPPORT.ro_engineer).heldR).toBeNull();
    expect(built(ROME_SUPPORT.ro_engine_crew).heldR).toBeNull();
    expect(built(ROME_SUPPORT.ro_gun_crew).heldR).not.toBeNull();
  });
});

describe('Roman civil visuals', () => {
  it('match their unit types: weapon family, no shield', () => {
    expect(CIVIL.length).toBe(7);
    expect(new Set(CIVIL.map((id) => ROME_CIVIL[id])).size).toBe(7);
    for (const id of CIVIL) {
      const t = getUnitType(id);
      expect(t.visual).toBe(id);
      expect(VISUALS[id]).toBe(ROME_CIVIL[id]);
      expect(ROME_CIVIL[id].weapon, id).toBe(t.weapon);
      expect(ROME_CIVIL[id].shield, id).toBe(false);
    }
  });

  for (const id of CIVIL) {
    it(`${id} builds finite, low poly, with the player colour and its hand item`, () => {
      const b = built(ROME_CIVIL[id]);
      finite(b);
      expect(b.triangles, id).toBeGreaterThan(300);
      expect(b.triangles, id).toBeLessThan(2200);
      const rw = b.geometry.getAttribute('rwPart');
      let player = 0;
      for (let i = 0; i < rw.count; i += 3) if (Math.round(rw.getY(i)) === Paint.Player) player++;
      expect(player, id).toBeGreaterThan(10);
      if (id === 'ro_citizen') {
        expect(b.heldR).toBeNull();
        expect(groups(b)).toEqual([ToolGroup.None, ToolGroup.Hoe, ToolGroup.Axe, ToolGroup.Pick, ToolGroup.Hammer]);
      } else {
        expect(b.heldR, id).not.toBeNull();
        expect(groups(b), id).toEqual([ToolGroup.None]);
      }
      expect(b.centerY + b.radius).toBeGreaterThan(1.8);
    });
  }

  it('Roman horses: light tack under the Equites and scouts, war tack under commanders, a player colour cloth', () => {
    const war = buildHorse('rome');
    const light = buildHorse('rome', true);
    expect(light.triangles).toBeLessThan(war.triangles);
    for (const h of [war, light]) {
      const rw = h.geometry.getAttribute('rwPart');
      let player = 0;
      for (let i = 0; i < rw.count; i += 3) if (Math.round(rw.getY(i)) === RigidPaint.Player) player++;
      expect(player).toBeGreaterThan(10);
    }
    // Near the other nations' tack.
    expect(war.triangles).toBeLessThan(buildHorse('egypt').triangles + 100);
  });
});
