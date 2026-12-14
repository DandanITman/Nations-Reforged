// Rigid model shader patches (horses and guns) apply to three.js's own shaders (docs/TECH.md 11).

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { patchRigidMain, patchRigidShadow, rigidLayout } from '../../src/render/units/mount/rigidMaterial';
import { HORSE_BONES } from '../../src/render/units/mount/horseRig';
import { GUN_BONES } from '../../src/render/units/artillery/gunModels';

describe('rigid materials', () => {
  for (const bones of [HORSE_BONES, GUN_BONES]) {
    it(`patch the standard, depth and distance shaders (${bones} bones)`, () => {
      const l = rigidLayout(bones);
      expect(l.width).toBeLessThanOrEqual(2048);
      expect(l.width % l.texels).toBe(0);
      const main = { vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
      patchRigidMain(main, l);
      expect(main.vertexShader).toContain('rwFetchBone();');
      expect(main.vertexShader).toContain('vec3 transformed = rwPoint(position);');
      expect(main.vertexShader).not.toContain('#include <begin_vertex>');
      expect(main.fragmentShader).toContain('vRwShine');
      // A carcass darkens by the decay in the coat texel's w (round 11).
      expect(main.vertexShader).toContain('rwTexel(rwBase + 1), 0).w');
      for (const lib of [THREE.ShaderLib.depth, THREE.ShaderLib.distance]) {
        const s = { vertexShader: lib.vertexShader };
        patchRigidShadow(s, l);
        expect(s.vertexShader).toContain('vec3 transformed = rwPoint(position);');
      }
    });
  }
});
