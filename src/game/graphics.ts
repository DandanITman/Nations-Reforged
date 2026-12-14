// Graphics quality (docs/TECH.md section 28.1) applied through the renderer's public parts: the sun's
// shadow map size, the pixel ratio cap and the unit LOD distance scale (values in settings/quality.ts).

import type { GameRenderer } from '../render/Renderer';
import { QUALITY } from '../settings/quality';
import type { Quality } from '../settings/settings';

/** Shadow map size for `quality` on this GPU (high is 2048 without 8192 texture support). */
export function shadowSizeFor(quality: Quality, maxTextureSize: number): number {
  const cap = maxTextureSize >= 8192 ? 4096 : 2048;
  return Math.min(QUALITY[quality].shadowSize, cap);
}

/** Set the sun's shadow map size (three.js resizes the map on the next shadow pass). */
export function applyShadowSize(renderer: GameRenderer, size: number): void {
  renderer.sun.setMapSize(size);
}

/** Apply the shadow part of a quality setting. */
export function applyQuality(renderer: GameRenderer, quality: Quality, units?: { setLodScale(k: number): void }): void {
  applyShadowSize(renderer, shadowSizeFor(quality, renderer.renderer.capabilities.maxTextureSize));
  renderer.setPixelRatioCap(QUALITY[quality].pixelRatioCap);
  units?.setLodScale(QUALITY[quality].lodScale);
}
