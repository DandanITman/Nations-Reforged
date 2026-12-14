// Civil unit visuals (docs/TECH.md section 22.4, GDD sections 3 and 5.8): all 21 build with finite
// geometry, carry the player colour and the right hand item, and citizens carry four swappable
// tools that the unit shader shows one at a time. No soldier borrows a civil model: the milestone 5
// engineers swap tools like citizens but have their own (m5Visuals.test.ts).

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getUnitType, UNIT_TYPES } from '../../src/data/units';
import { buildVisual, encodeTone, GROUP_STRIDE, Paint } from '../../src/render/units/build';
import { DECAY_STEPS, DECAY_STRIDE, patchMainShader, patchShadowShader } from '../../src/render/units/material';
import { buildHorse } from '../../src/render/units/mount/horseModel';
import { RigidPaint } from '../../src/render/units/mount/rigidMaterial';
import { VISUALS } from '../../src/render/units/visuals';
import { MILESTONE3_VISUALS, type M3Id } from '../../src/render/units/visuals/m3';
import { MILESTONE5_VISUALS, type M5Id } from '../../src/render/units/visuals/m5';
import { ToolGroup } from '../../src/render/units/visuals/types';

const IDS = Object.keys(MILESTONE3_VISUALS) as M3Id[];
const ROLES = ['citizen', 'scout', 'supply', 'merchant', 'caravan', 'scholar', 'priest'] as const;

describe('civil visuals', () => {
  it('cover all 21 civil visual ids with their own models', () => {
    expect(IDS.length).toBe(21);
    for (const p of ['jp', 'eg', 'en']) for (const r of ROLES) expect(IDS).toContain(`${p}_${r}`);
    expect(new Set(IDS.map((id) => MILESTONE3_VISUALS[id])).size).toBe(21);
    // No civil visual reuses a soldier's model, generals and engineers included.
    const soldiers = new Set(UNIT_TYPES.filter((t) => t.role === 'military').map((t) => VISUALS[t.visual]));
    for (const id of IDS) expect(soldiers.has(MILESTONE3_VISUALS[id])).toBe(false);
    const civil = new Set(Object.values(MILESTONE3_VISUALS));
    for (const id of Object.keys(MILESTONE5_VISUALS) as M5Id[]) expect(civil.has(VISUALS[id]), id).toBe(false);
  });

  it('match their unit types: weapon family, no shield, mounts', () => {
    for (const id of IDS) {
      const t = getUnitType(id);
      expect(t.visual).toBe(id);
      expect(VISUALS[id].weapon, id).toBe(t.weapon);
      expect(VISUALS[id].shield, id).toBe(false);
    }
    for (const p of ['jp', 'eg', 'en']) {
      expect(getUnitType(`${p}_citizen`).weapon).toBe('tool');
      expect(getUnitType(`${p}_scout`).mount).toBe('horse');
      expect(getUnitType(`${p}_supply`).mount).toBe('cart');
      expect(getUnitType(`${p}_caravan`).mount).toBe('cart');
    }
  });

  for (const id of IDS) {
    it(`${id} builds finite, low poly, with the player colour and a held item`, () => {
      const built = buildVisual(MILESTONE3_VISUALS[id]);
      const pos = built.geometry.getAttribute('position');
      const nor = built.geometry.getAttribute('normal');
      const rw = built.geometry.getAttribute('rwPart');
      for (let i = 0; i < pos.count; i++) {
        expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))).toBe(true);
        expect(Number.isFinite(nor.getX(i) + nor.getY(i) + nor.getZ(i))).toBe(true);
      }
      expect(built.triangles).toBeGreaterThan(300);
      expect(built.triangles).toBeLessThan(2200);
      let player = 0;
      for (let i = 0; i < rw.count; i += 3) if (Math.round(rw.getY(i)) === Paint.Player) player++;
      // Sashes, armbands, hat bands, bundles, stoles: always a clear patch of the owner's colour.
      expect(player, id).toBeGreaterThan(10);
      // Citizens' tools swap with the job, so only the others always hold their item.
      if (id.endsWith('_citizen')) expect(built.heldR, id).toBeNull();
      else expect(built.heldR, id).not.toBeNull();
      expect(Number.isFinite(built.centerY) && Number.isFinite(built.radius)).toBe(true);
      expect(built.centerY + built.radius).toBeGreaterThan(1.8);
    });
  }

  it('citizens carry the hoe, axe, pick and mallet as separate groups; nobody else swaps items', () => {
    for (const id of IDS) {
      const rw = buildVisual(MILESTONE3_VISUALS[id]).geometry.getAttribute('rwPart');
      const groups = new Set<number>();
      for (let i = 0; i < rw.count; i++) {
        const v = Math.round(rw.getX(i));
        groups.add(Math.floor(v / GROUP_STRIDE));
        // The bone index stays a real bone.
        expect(v % GROUP_STRIDE).toBeLessThan(11);
      }
      if (id.endsWith('_citizen')) expect([...groups].sort()).toEqual([ToolGroup.None, ToolGroup.Hoe, ToolGroup.Axe, ToolGroup.Pick, ToolGroup.Hammer]);
      else expect([...groups]).toEqual([ToolGroup.None]);
    }
  });

  it('scouts ride horses in light tack: finite, lighter than the war tack, a player colour pad', () => {
    for (const n of ['japan', 'egypt', 'england', 'rome'] as const) {
      const war = buildHorse(n);
      const light = buildHorse(n, true);
      expect(light.triangles, n).toBeLessThan(war.triangles);
      const pos = light.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))).toBe(true);
      const rw = light.geometry.getAttribute('rwPart');
      let player = 0;
      for (let i = 0; i < rw.count; i += 3) if (Math.round(rw.getY(i)) === RigidPaint.Player) player++;
      expect(player, n).toBeGreaterThan(10);
    }
  });

  it('the paint texel carries the skin tone and the item group, decoded as the shader does', () => {
    for (const tone of [0, 0.25, 0.5, 0.999]) {
      for (const g of [0, 1, 2, 3, 4]) {
        const w = encodeTone(tone, g);
        expect(Math.trunc(w * 0.5)).toBe(g);
        expect(w - 2 * Math.floor(w * 0.5)).toBeCloseTo(tone, 6);
        // A corpse's decay level rides on top (round 11): group, tone and level all decode.
        for (const level of [1, 30, DECAY_STEPS]) {
          const d = w + DECAY_STRIDE * level;
          expect(Math.trunc(d * 0.5) & 15).toBe(g);
          expect(Math.trunc(d * 0.5) >> 4).toBe(level);
          expect(d - 2 * Math.floor(d * 0.5)).toBeCloseTo(tone, 4);
        }
      }
    }
  });

  it('the unit shaders drop the triangles of tools the soldier does not hold', () => {
    const main = { vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    patchMainShader(main);
    expect(main.vertexShader).toContain('rwHidden() ? vec3(0.0) : rwPoint(position)');
    expect(main.vertexShader).toContain('(rwId & 15) * 3');
    expect(main.vertexShader).toContain('(int(w * 0.5) & 15) != group');
    expect(main.vertexShader).toContain('rwDecay');
    // Shadows too: a hidden tool must not cast one.
    for (const lib of [THREE.ShaderLib.depth, THREE.ShaderLib.distance]) {
      const shadow = { vertexShader: lib.vertexShader };
      patchShadowShader(shadow);
      expect(shadow.vertexShader).toContain('rwHidden() ? vec3(0.0) : rwPoint(position)');
    }
  });
});
