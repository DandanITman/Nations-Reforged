// Milestone 2 soldier visuals: every one builds, carries its weapon and shows the player colour.
// Civil units (milestone 3), the Ancient to Gunpowder units (milestone 4) and the generals and
// engineers (milestone 5) have their own checks in civilVisuals.test.ts, m4Visuals.test.ts and
// m5Visuals.test.ts; here they only have to match their unit types like everyone else.

import { describe, expect, it } from 'vitest';
import { buildVisual, Paint } from '../../src/render/units/build';
import { buildGun, GUN_MUZZLE } from '../../src/render/units/artillery/gunModels';
import { VISUALS } from '../../src/render/units/visuals';
import { MILESTONE2_VISUALS } from '../../src/render/units/visuals/m2';
import { MILESTONE3_VISUALS } from '../../src/render/units/visuals/m3';
import { MILESTONE5_VISUALS } from '../../src/render/units/visuals/m5';
import { UNIT_TYPES } from '../../src/data/units';

describe('milestone 2 visuals', () => {
  const ids = Object.keys(MILESTONE2_VISUALS) as (keyof typeof MILESTONE2_VISUALS)[];

  it('covers all nine new visual ids and no placeholder is reused', () => {
    expect(ids.length).toBe(9);
    const defs = new Set(ids.map((id) => MILESTONE2_VISUALS[id]));
    expect(defs.size).toBe(9);
    for (const id of ids) {
      for (const old of ['jp_yari_ashigaru', 'jp_sohei', 'jp_bushi_archer', 'eg_fatimid_spear', 'eg_fatimid_guard', 'eg_fatimid_archer', 'en_billman', 'en_man_at_arms', 'en_longbowman'] as const) {
        expect(MILESTONE2_VISUALS[id]).not.toBe(VISUALS[old]);
      }
      // Nor does a civil visual, a general or an engineer stand in for a milestone 2 soldier.
      for (const civil of Object.values(MILESTONE3_VISUALS)) expect(MILESTONE2_VISUALS[id]).not.toBe(civil);
      for (const m5 of Object.values(MILESTONE5_VISUALS)) expect(MILESTONE2_VISUALS[id]).not.toBe(m5);
    }
  });

  it('matches each unit type, civil, milestone 4 and 5 units included: weapon kind and shield', () => {
    for (const t of UNIT_TYPES) {
      const def = VISUALS[t.visual];
      expect(def.weapon, t.id).toBe(t.weapon);
      // The Roman Fabri carry their scutum slung on the back: free hands for the tools.
      if (t.visual === 'ro_engineer') expect(def.shield, t.id).toBe(false);
      else expect(def.shield, t.id).toBe(t.hasShield);
    }
  });

  for (const id of Object.keys(MILESTONE2_VISUALS) as (keyof typeof MILESTONE2_VISUALS)[]) {
    it(`${id} builds with player colour and a held weapon`, () => {
      const def = MILESTONE2_VISUALS[id];
      const built = buildVisual(def);
      expect(built.triangles).toBeGreaterThan(400);
      expect(built.triangles).toBeLessThan(1700);
      const rw = built.geometry.getAttribute('rwPart');
      let player = 0;
      for (let i = 0; i < rw.count; i++) if (Math.round(rw.getY(i)) === Paint.Player) player++;
      // At least a few dozen triangles of player colour (banner, sash, shield face, armband).
      expect(player / 3).toBeGreaterThan(20);
      // Guns and lances stand tall, rammers reach over the shoulder: the culling sphere grows to fit.
      expect(built.centerY + built.radius).toBeGreaterThan(2.1);
    });
  }
});

describe('gun muzzles', () => {
  it('match the built barrels', () => {
    for (const id of ['kunikuzushi', 'culverin', 'saker'] as const) {
      const g = buildGun(id);
      expect(g.muzzle[2]).toBeCloseTo(GUN_MUZZLE[id].ahead, 5);
      expect(g.muzzle[1]).toBeCloseTo(GUN_MUZZLE[id].height, 5);
    }
  });
});
