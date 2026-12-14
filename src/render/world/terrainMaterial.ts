// Terrain material: Lambert with per-vertex colours, painted up in world space in the fragment shader,
// plus the strategic map look (blend to the mapColor attribute, flatter lighting and faint 5 m contour
// lines).
//
// The ground detail (terrainGeometry.ts gives each corner a base colour, soft dirt / sand / forest / rock
// weights, a hollow shade, leaf litter and the dry grass mask). Feedback round 8 ("too gritty", AOE4 look):
// no fine grain at all any more; the grass is a soft carpet of large colour patches.
//   - grass: lighter yellow-green and deeper green patches blending over tens of meters (60 m and 22 m
//     noise), a gentle 7 m mottle of a few percent,
//   - dry golden grass and bracken: the baked mask, its edge broken by the 22 m and 7 m noise,
//   - forest floor and fallen leaves: dark moss with the biome's litter colour under trees,
//   - dirt and sand: weight thresholds with wide soft edges,
//   - a low sand bank and a damp dark band at the water line, the riverbed darkening with depth,
//   - cliffs: pale grey stone with vertical strata and cracks across the face, moss on the rims and
//     on rock flats, pale scree in the hollows at the foot,
//   - the baked hollow shade (darker hollows, lighter ridges).
// Play-test round 10 ("improve terrain texture"): a painterly detail texture (terrainDetail.ts) sampled at two
// scales in world space (TILE_FINE and TILE_BROAD, the broad one turned, so neither repeat shows):
//   - grass: soft brush strokes, warm on the lit strokes and cool in the dark ones, more yellow-green on
//     high ground and worn toward bare earth on slopes before they turn to rock,
//   - dirt, sand, forest floor and leaf litter: soft dabs of tone,
//   - stone: a grain with fine cracks,
//   - every patch edge (dirt, sand, forest, dry grass) is broken by the strokes, so grass reaches over it.
// The fine scale fades out by FINE_FADE metres per pixel; the mips take both to plain 0.5 far away, so the
// far view stays calm. The texture's alpha also supplies soft noise for colour sweeps and rock veins,
// avoiding per-pixel gradient hashes and trigonometry. Biome colours are uniforms, so every map shares one program;
// a biome with its own ground colours (play-test round 14, the Desert) compiles them into a program of its own.

import * as THREE from 'three';
import type { MapData } from '../../sim/map/types';
import { biomeOf, GROUND, lin, MAP, type GroundSet, type MapSet, type RGB } from './palette';
import type { StrategicUniform } from './strategicTint';
import { terrainDetail } from './terrainDetail';

/** Ground detail texture repeat (m): fine strokes, and the broad turned layer. */
const TILE_FINE = 7.3;
const TILE_BROAD = 26.9;
/** The fine layer fades out between these sizes of a pixel on the ground (m). */
const FINE_FADE = [0.12, 0.45] as const;
/** Brightness swing of the grass strokes, and of dabs on dirt, sand and forest floor. */
const STROKE_GAIN = 0.2;
const DAB_GAIN = 0.18;

/** Map facts the ground detail needs (kind picks the biome colours; without it Open Plains). */
export type TerrainShape = Pick<MapData, 'waterLevel' | 'width' | 'depth'> & { kind?: MapData['kind'] };

/** GLSL vec3 literal of a linear colour. */
const v3 = (c: RGB): string => `vec3(${c[0].toFixed(4)}, ${c[1].toFixed(4)}, ${c[2].toFixed(4)})`;

const VERT_PARS = /* glsl */ `
uniform float uStrategic;
attribute vec3 mapColor;
attribute vec4 terrGround;
attribute vec4 terrGround2;
varying vec3 vTerrPos;
varying vec3 vTerrN;
varying vec3 vTerrMap;
varying vec4 vTerrGround;
varying vec4 vTerrGround2;
`;

const VERT = /* glsl */ `
#include <project_vertex>
vTerrPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vTerrN = normalize(objectNormal);
vTerrMap = mapColor;
vTerrGround = terrGround;
vTerrGround2 = terrGround2;
`;

/** Fragment declarations and the ground painter, with a ground and a strategic colour set compiled in. */
const fragPars = (gr: GroundSet, mp: MapSet): string => /* glsl */ `
uniform float uStrategic;
uniform float uTerrWater;
uniform vec2 uTerrSize;
uniform vec3 uTerrDry;
uniform vec3 uTerrBracken;
uniform vec3 uTerrLitter;
uniform vec3 uTerrLitterAlt;
uniform sampler2D uTerrDetail;
varying vec3 vTerrPos;
varying vec3 vTerrN;
varying vec3 vTerrMap;
varying vec4 vTerrGround;
varying vec4 vTerrGround2;

// A smooth, seamless eight-cell field is baked into the alpha channel.
// Rotate and scale each octave independently so the tiled texture disappears.
float rowTerrWash(vec2 p) {
  return texture2D(uTerrDetail, p * 0.125).a;
}

/**
 * Close-view ground colour from the vertex base colour, and (in mapC) the strategic map colour with the
 * same patches laid on vTerrMap. px: metres per pixel.
 */
vec3 rowTerrain(vec3 base, float px, out vec3 mapC) {
  vec2 p = vTerrPos.xz;
  float y = vTerrPos.y;
  float ny = vTerrN.y;
  // The 7 m mottle and the cliff cracks fade out before they would shimmer.
  float mid = 1.0 - smoothstep(1.2, 3.5, px);
  float nBig = rowTerrWash(p * 0.016 + 3.7);
  float nMed = rowTerrWash(mat2(0.041, 0.018, -0.018, 0.041) * p - 11.3);
  float nMot = mix(0.5, rowTerrWash(mat2(0.12, -0.09, 0.09, 0.12) * p + 23.1), mid);
  // Painterly detail at two scales: strokes (r), dabs (g), stone grain (b).
  float fine = 1.0 - smoothstep(${FINE_FADE[0].toFixed(2)}, ${FINE_FADE[1].toFixed(2)}, px);
  vec4 dF = mix(vec4(0.5), texture2D(uTerrDetail, p * ${(1 / TILE_FINE).toFixed(5)}), fine);
  vec4 dB = texture2D(uTerrDetail, mat2(0.8, -0.6, 0.6, 0.8) * p * ${(1 / TILE_BROAD).toFixed(5)} + vec2(0.37, 0.71));
  float stroke = (dF.r - 0.5) * 0.6 + (dB.r - 0.5) * 0.55;
  float dab = (dF.g - 0.5) * 0.55 + (dB.g - 0.5) * 0.6;
  float grain = (dF.b - 0.5) * 0.65 + (dB.b - 0.5) * 0.5;
  float edge = (nMed - 0.5) * 0.8 + (nMot - 0.5) * 0.6 + stroke * 0.7;
  vec4 g = vTerrGround;
  vec4 g2 = vTerrGround2;
  vec3 c = base;
  vec3 m = vTerrMap;

  // Steepness: bare stone on faces steeper than about 40 degrees.
  float steep = 1.0 - smoothstep(0.7, 0.84, ny + (nMed - 0.5) * 0.06);
  float rocky = max(steep, smoothstep(0.35, 0.65, g2.x + edge * 0.3));
  float grassy = 1.0 - rocky;

  // Grass: broad lighter and deeper patches, a soft mottle, no fine grain (the strokes below are soft).
  float lum = smoothstep(0.25, 0.78, nBig * 0.62 + nMed * 0.38);
  c = mix(c, mix(${v3(gr.grassDeep)}, ${v3(gr.grassLight)}, lum), 0.55 * grassy);
  // Broad meadow bands: cool sheltered greens between warm wind-swept
  // ridges. Let the angled brush texture break up their edges into tufts.
  float meadow = smoothstep(0.28, 0.73, nMed * 0.66 + dB.a * 0.34 + stroke * 0.48);
  vec3 grassCast = mix(vec3(0.77, 0.95, 1.12), vec3(1.19, 1.05, 0.8), meadow);
  c *= mix(vec3(1.0), grassCast, grassy * (1.0 - g.y));
  c *= 1.0 + (nMot - 0.5) * 0.19;
  // High ground a little more yellow-green; slopes worn toward bare earth before they turn to stone.
  float above = y - uTerrWater;
  c = mix(c, c * vec3(1.05, 1.01, 0.86), smoothstep(4.0, 22.0, above) * 0.35 * grassy);
  float worn = (1.0 - smoothstep(0.8, 0.92, ny)) * (1.0 - steep) * smoothstep(0.35, 0.65, 0.5 + stroke * 1.5 + (nMot - 0.5));
  c = mix(c, mix(${v3(gr.dirt)}, ${v3(gr.dirtAlt)}, nMed) * (1.0 + dab * ${DAB_GAIN.toFixed(2)}), worn * 0.35);

  // Dry golden grass and bracken patches (the baked mask, edges broken by noise).
  float dm = smoothstep(0.32, 0.68, g2.z + edge * 0.45) * grassy;
  vec3 dc = mix(uTerrDry, uTerrBracken, smoothstep(0.5, 0.8, nMot) * 0.55 + smoothstep(0.55, 0.8, nMed) * 0.25);
  c = mix(c, dc, dm * 0.7);
  float straw = smoothstep(0.72, 0.92, dF.r + (meadow - 0.5) * 0.2);
  c += uTerrDry * straw * (0.12 + dm * 0.18) * grassy;
  // Brush strokes over green and dry grass: lit strokes warmer and lighter, dark strokes cooler.
  float sk = clamp(stroke * 2.6, -1.0, 1.0);
  c *= mix(vec3(1.0), (1.0 + sk * ${STROKE_GAIN.toFixed(2)}) * mix(vec3(0.95, 0.99, 1.06), vec3(1.05, 1.02, 0.9), sk * 0.5 + 0.5), grassy);

  // Forest floor: dark moss.
  float fm = smoothstep(0.32, 0.62, g.z + edge * 0.6);
  vec3 fc = mix(${v3(gr.forest)}, ${v3(gr.forestAlt)}, nMed) * (1.0 + dab * ${DAB_GAIN.toFixed(2)} + stroke * 0.12);
  c = mix(c, fc, fm * 0.85);
  m = mix(m, ${v3(mp.forest)}, fm);

  // Fallen leaves under trees: soft drifts of the biome's litter colours.
  float lm = smoothstep(0.3, 0.75, g2.y + (nMot - 0.5) * 0.8 + (nMed - 0.5) * 0.2) * grassy;
  vec3 lc = mix(uTerrLitter, uTerrLitterAlt, smoothstep(0.35, 0.7, nMot + dab * 0.8));
  c = mix(c, lc, lm * 0.45);

  // Dirt: worn, dry earth in the middle of its patches, soft edges with grass showing through.
  float dw = smoothstep(0.48, 0.85, g.x + edge * 0.75) * 0.8;
  vec3 dtc = mix(${v3(gr.dirt)}, ${v3(gr.dirtAlt)}, nMed);
  dtc = mix(dtc, ${v3(gr.grassDry)}, 0.2);
  dtc = mix(dtc, c, smoothstep(0.4, 0.85, nMot) * 0.35);
  dtc *= 1.0 + dab * ${DAB_GAIN.toFixed(2)};
  c = mix(c, dtc, dw);
  m = mix(m, ${v3(mp.dirt)}, dw);

  // Sand: its own patches, and a low bank along the water.
  float bankH = above + (nMed - 0.5) * 0.8 + (dB.a - 0.5) * 0.54 + dab * 0.32;
  float bank = 1.0 - smoothstep(0.3, 1.08, bankH);
  float sm = max(smoothstep(0.36, 0.62, g.y + edge * 0.6), bank * (1.0 - fm));
  c = mix(c, mix(${v3(gr.sand)}, ${v3(gr.sandAlt)}, nMot) * (1.0 + dab * ${(DAB_GAIN * 0.7).toFixed(2)}), sm);
  m = mix(m, ${v3(mp.sand)}, sm);

  // Stone: pale grey with vertical strata and cracks across the face. Faces facing x read the noise along
  // z and the other way round (weighted by the normal), so the pattern never depends on the facet's turn.
  // Rock flats get a plain mottle.
  vec3 rc = mix(${v3(gr.stonePale)}, ${v3(gr.stoneMid)}, smoothstep(0.3, 0.75, nMed * 0.5 + nMot * 0.5));
  if (rocky > 0.01) {
    vec2 an = vTerrN.xz * vTerrN.xz;
    float aw = an.x / max(1e-4, an.x + an.y);
    // Explicit LOD for the non-uniform cliff branch, so neighbours that
    // shade as grass do not disturb derivatives at the rim.
    float lod = max(0.0, log2(max(0.01, px * 11.0)));
    vec2 rx = vec2(p.x * 0.046, y * 0.006 + 0.21);
    vec2 rz = vec2(p.y * 0.046, y * 0.006 + 0.21);
    float strata = mix(textureLod(uTerrDetail, rx, lod).a, textureLod(uTerrDetail, rz, lod).a, aw);
    float crack = mix(textureLod(uTerrDetail, rx * 0.52 + 0.71, lod).a, textureLod(uTerrDetail, rz * 0.52 + 0.71, lod).a, aw);
    crack = (1.0 - smoothstep(0.0, 0.045, abs(crack - 0.5))) * mid * steep;
    float ledge = smoothstep(0.86, 0.95, fract(y * 0.22 + nMed * 0.8)) * 0.2 * steep;
    rc = mix(rc, mix(${v3(gr.stonePale)}, ${v3(gr.stoneMid)}, smoothstep(0.38, 0.62, strata)), steep);
    rc = mix(rc, ${v3(gr.stoneCrack)}, max(crack * 0.75, ledge));
  }
  // Moss: on rims (flattening, convex ground) and patches on rock flats; scree in hollows at the foot.
  float shade = g.w + 0.5;
  float rim = smoothstep(0.76, 0.9, ny) * smoothstep(0.985, 1.03, shade);
  float flatMoss = smoothstep(0.84, 0.95, ny) * smoothstep(0.45, 0.7, nMed * 0.7 + nMot * 0.3);
  rc = mix(rc, ${v3(gr.moss)} * (0.9 + 0.2 * nMot), max(rim, flatMoss) * 0.8);
  float scree = smoothstep(0.7, 0.86, ny) * (1.0 - smoothstep(0.93, 0.99, shade));
  rc = mix(rc, ${v3(gr.scree)} * (0.92 + 0.16 * nMot), scree * 0.7);
  rc *= 1.0 + grain * 0.32;
  c = mix(c, rc, rocky);

  // Damp band at the water line, riverbed darkening with depth.
  float shore = above + dab * 0.18 + (dF.a - 0.5) * 0.12;
  float wet = 1.0 - smoothstep(0.05, 0.35 + nMot * 0.26, shore);
  float rimSand = (1.0 - smoothstep(0.06, 0.36, abs(shore - 0.43))) * bank * grassy;
  c *= mix(vec3(1.0), vec3(0.54, 0.66, 0.8), wet);
  c += rimSand * vec3(0.125, 0.092, 0.047);
  c = mix(c, ${v3(gr.bedDeep)}, smoothstep(0.0, 3.5, -above) * 0.8);

  // The baked hollow shade.
  c *= shade;
  mapC = m;
  return c;
}
`;

const FRAG_COLOR = /* glsl */ `
#include <color_fragment>
{
  float terrPx = max(fwidth(vTerrPos.x), fwidth(vTerrPos.z));
  vec3 terrMap;
  vec3 terrClose = rowTerrain(diffuseColor.rgb, terrPx, terrMap);
  diffuseColor.rgb = mix(terrClose, terrMap, uStrategic);
}
`;

const FRAG = /* glsl */ `
{
  outgoingLight = mix(outgoingLight, diffuseColor.rgb * 0.85, uStrategic * 0.5);
  float cv = vTerrPos.y * 0.2;
  float cw = max(fwidth(cv), 1e-4);
  float cl = 1.0 - smoothstep(0.6, 1.6, abs(fract(cv + 0.5) - 0.5) / cw);
  cl *= smoothstep(0.004, 0.04, 1.0 - vTerrN.y);
  // No contour lines on the outer ground.
  vec2 terrOut = max(-vTerrPos.xz, vTerrPos.xz - uTerrSize);
  cl *= 1.0 - smoothstep(0.0, 12.0, max(terrOut.x, terrOut.y));
  outgoingLight *= 1.0 - cl * uStrategic * 0.35;
}
#include <opaque_fragment>`;

const vec = (c: RGB): THREE.Vector3 => new THREE.Vector3(c[0], c[1], c[2]);

/** Terrain material. `shape` gives the water level, map size and biome (without it: no water line, no map edge). */
export function makeTerrainMaterial(u: StrategicUniform, shape?: TerrainShape): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  const biome = biomeOf(shape?.kind);
  const water = { value: shape ? shape.waterLevel : -1e4 };
  const size = { value: new THREE.Vector2(shape ? shape.width : 1e6, shape ? shape.depth : 1e6) };
  const dry = { value: vec(lin(biome.dryGrass)) };
  const bracken = { value: vec(lin(biome.bracken)) };
  const litter = { value: vec(lin(biome.litter[0] ?? biome.dryGrass)) };
  const litterAlt = { value: vec(lin(biome.litter[2] ?? biome.litter[0] ?? biome.dryGrass)) };
  const detail = { value: terrainDetail() };
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uStrategic = u;
    shader.uniforms.uTerrWater = water;
    shader.uniforms.uTerrSize = size;
    shader.uniforms.uTerrDry = dry;
    shader.uniforms.uTerrBracken = bracken;
    shader.uniforms.uTerrLitter = litter;
    shader.uniforms.uTerrLitterAlt = litterAlt;
    shader.uniforms.uTerrDetail = detail;
    shader.vertexShader = VERT_PARS + shader.vertexShader.replace('#include <project_vertex>', VERT);
    shader.fragmentShader =
      fragPars(biome.ground ?? GROUND, biome.map ?? MAP) +
      shader.fragmentShader
        .replace('#include <color_fragment>', FRAG_COLOR)
        .replace('#include <opaque_fragment>', FRAG);
  };
  const key = biome.ground !== undefined ? `row-terrain2-${shape?.kind ?? ''}` : 'row-terrain2';
  m.customProgramCacheKey = () => key;
  return m;
}
