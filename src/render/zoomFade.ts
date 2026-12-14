import { NoBlending, NormalBlending, type Material } from 'three';

/**
 * Keep the same shader throughout the map crossfade. Three defines OPAQUE for
 * non-transparent materials with NormalBlending, forcing alpha to 1 and
 * compiling a second program on the first fade. With explicit NoBlending at
 * full opacity we still get the opaque queue, depth writes and alpha 1, but
 * switching to the blended queue only changes draw state and the uniform.
 */
export function setZoomOpacity(material: Material, opacity: number): void {
  const fading = opacity < 0.999;
  material.transparent = fading;
  material.blending = fading ? NormalBlending : NoBlending;
  material.opacity = fading ? opacity : 1;
}
