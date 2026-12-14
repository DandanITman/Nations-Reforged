// Strategic map tint (docs/TECH.md section 12). One shared uniform drives every world material,
// so the whole world shifts toward a paler, warmer, map-like look as the camera pulls out.

import type * as THREE from 'three';

export interface StrategicUniform {
  value: number;
}

/** GLSL declaring the tint uniform. */
export const TINT_PARS = 'uniform float uStrategic;\n';

/** GLSL that blends the lit colour (linear, before tone mapping) toward a desaturated warm tint. */
export const TINT_FRAGMENT = /* glsl */ `
{
  float tintL = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  vec3 tintC = mix(vec3(tintL), gl_FragColor.rgb, 0.6) * vec3(1.05, 1.0, 0.9);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, tintC, uStrategic);
}
#include <tonemapping_fragment>`;

/** Patches a built-in lit material with the strategic tint. */
export function applyStrategicTint(material: THREE.Material, u: StrategicUniform): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uStrategic = u;
    shader.fragmentShader = TINT_PARS + shader.fragmentShader.replace('#include <tonemapping_fragment>', TINT_FRAGMENT);
  };
  material.customProgramCacheKey = () => 'row-tint';
}
