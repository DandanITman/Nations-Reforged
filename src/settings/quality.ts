// Graphics quality presets (docs/TECH.md section 28.1): shadow map size, unit LOD distance scale and
// the pixel ratio cap for each setting.

import type { Quality } from './settings';

export interface QualityPreset {
  /** Sun shadow map size in texels (high falls back to 2048 on GPUs without 8192 textures). */
  shadowSize: number;
  /** Scale on the unit renderer's LOD distances (1 = full detail bands). */
  lodScale: number;
  /** Most device pixels per CSS pixel the canvas renders at. */
  pixelRatioCap: number;
}

export const QUALITY: Record<Quality, QualityPreset> = {
  low: { shadowSize: 1024, lodScale: 0.6, pixelRatioCap: 1 },
  medium: { shadowSize: 2048, lodScale: 0.8, pixelRatioCap: 1.5 },
  high: { shadowSize: 4096, lodScale: 1, pixelRatioCap: 2 },
};

export const QUALITY_NAMES: Record<Quality, string> = { low: 'Low', medium: 'Medium', high: 'High' };
