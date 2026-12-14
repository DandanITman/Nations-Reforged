// Materials of the rare resource props and markers (docs/TECH.md section 31): the building kit's shader
// (player-colour faces from the instance colour, prop and core fades with an ordered dither, the
// strategic map tint) with the scene's ground fog on top, so sites darken in explored fog like the
// terrain, trees and deposits. Each set has its own uniforms: the props fade out in strategic zoom
// while the markers fade in.

import * as THREE from 'three';
import { applyGroundFog, type GroundUniforms } from '../fog/groundShader';
import { patchDepthShader, patchMainShader, type BuildingUniforms } from '../buildings/material';

export interface RareMaterials {
  main: THREE.MeshLambertMaterial;
  /** Shadow depth with the same fades (props cast shadows; markers do not). */
  depth: THREE.MeshDepthMaterial;
}

export function createRareMaterials(u: BuildingUniforms, ground: GroundUniforms): RareMaterials {
  const bind = (shader: { uniforms: Record<string, THREE.IUniform> }): void => {
    shader.uniforms.uTime = u.uTime;
    shader.uniforms.uPropFade = u.uPropFade;
    shader.uniforms.uCoreFade = u.uCoreFade;
    shader.uniforms.uStrategic = u.uStrategic;
  };
  const main = new THREE.MeshLambertMaterial({ vertexColors: true });
  main.onBeforeCompile = (shader) => {
    bind(shader);
    patchMainShader(shader, false);
  };
  main.customProgramCacheKey = () => 'rw-rares-main-1';
  applyGroundFog(main, ground);

  const depth = new THREE.MeshDepthMaterial();
  depth.onBeforeCompile = (shader) => {
    bind(shader);
    patchDepthShader(shader);
  };
  depth.customProgramCacheKey = () => 'rw-rares-depth-1';
  return { main, depth };
}
