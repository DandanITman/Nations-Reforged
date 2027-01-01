// Stable sources for a building fire. Sample the model once per variant, then place those points
// only when the nearest fires are refreshed. Neither the fire shader nor the frame loop casts rays.
import type { Building } from '../../sim/types';
import type { World } from '../../sim/World';
import { PAD_Y } from '../buildings/kit/parts';
import { FARM_CANAL_X, FARM_HUT_X, FARM_HUT_Z, FIELD_HALF, ROW_STEP } from '../buildings/kit/works';
import { BuildingLooks, fieldSurface, shownBuilding, type Look } from '../buildings/looks';
import { buildModel, hasCropRows, variantKey, type BuildingModel } from '../buildings/models';
import { fieldTilt, standLevel } from '../buildings/placement';
import type { PieceModel } from '../forts/models';
import { TONGUE_MAX } from './burning';
import { builtShare, structureTop } from './materials';
import { idHash } from './math';

export const FIRE_STRIDE = 3 * TONGUE_MAX;
const GOLDEN = 2.399963;

/** Outermost surface along one model axis. For a roof project onto XZ, for
 * the four walls onto XY or ZY. Ignore slivers, flags and animated props. */
function surface(model: BuildingModel | PieceModel, x: number, z: number, axis = 1, side = 1): number {
  const p = model.geometry.getAttribute('position').array;
  const info = model.geometry.getAttribute('bInfo').array;
  const indices = model.geometry.index?.array;
  const a = axis === 0 ? 2 : 0;
  const b = axis === 1 ? 2 : 1;
  let y = -Infinity;
  const count = indices?.length ?? p.length / 3;
  for (let k = 0; k < count; k += 3) {
    const i = (indices ? indices[k]! : k) * 3;
    const j = (indices ? indices[k + 1]! : k + 1) * 3;
    const third = (indices ? indices[k + 2]! : k + 2) * 3;
    if (info[i + 1]! > 0.5) continue;
    const dx = x - p[i + a]!;
    const dz = z - p[i + b]!;
    const ux = p[j + a]! - p[i + a]!;
    const uz = p[j + b]! - p[i + b]!;
    const vx = p[third + a]! - p[i + a]!;
    const vz = p[third + b]! - p[i + b]!;
    const det = ux * vz - uz * vx;
    if (Math.abs(det) < 0.02) continue;
    const u = (dx * vz - dz * vx) / det;
    if (u < 0 || u > 1) continue;
    const v = (ux * dz - uz * dx) / det;
    if (v < 0 || u + v > 1) continue;
    y = Math.max(y, side * ((1 - u - v) * p[i + axis]! + u * p[j + axis]! + v * p[third + axis]!));
  }
  return y * side;
}

interface Rafter {
  x: number;
  z: number;
  eave: number;
  ridgeX: number;
  ridgeZ: number;
  ridgeY: number;
}

interface Roof {
  height: number;
  points: Float32Array;
  frame: Rafter[];
}

/** Only these small arrays survive model disposal. The keys already include nation, era and variant. */
const roofs = new Map<number, Roof>();

export function sampleRoof(model: BuildingModel | PieceModel): Roof {
  // Piece models have their own key space. Store them at negative keys.
  const piece = 'kind' in model;
  const key = piece ? -model.key - 1 : model.key;
  const known = roofs.get(key);
  if (known !== undefined) return known;
  const w = piece ? model.len : model.w;
  const d = piece ? model.dep : model.d;
  // The largest body is usually the main hall. On a barracks or market it is behind the yard.
  const bodies = piece ? [] : model.bodies;
  let main = -1;
  let biggest = 0;
  for (let i = 0; i < bodies.length; i += 5) {
    const area = (bodies[i + 2]! - bodies[i]!) * (bodies[i + 3]! - bodies[i + 1]!);
    if (area > biggest) {
      biggest = area;
      main = i;
    }
  }
  const x0 = main < 0 ? -w / 2 : bodies[main]!;
  const z0 = main < 0 ? -d / 2 : bodies[main + 1]!;
  const dx = main < 0 ? w : bodies[main + 2]! - x0;
  const dz = main < 0 ? d : bodies[main + 3]! - z0;
  const top = main < 0 ? (piece ? model.top : model.height) * 0.64 : bodies[main + 4]!;
  const points = new Float32Array(FIRE_STRIDE);
  const wall = piece && model.kind === 'wall';
  for (let i = 0; i < TONGUE_MAX; i++) {
    // One ridge and four slopes out towards the eaves. Then alternate
    // high and low wall fires on all sides. Keep the last spot for an annex.
    let x = x0 + dx * (i === 0 ? 0.5 : i === 1 || i === 4 ? 0.23 : 0.78);
    let z = z0 + dz * (i === 0 ? 0.5 : i < 3 ? 0.88 : 0.12);
    if (wall) {
      // Follow the length of the narrow parapet, with one fire on each face.
      x = w * (((i * 5) % TONGUE_MAX + 0.5) / TONGUE_MAX - 0.5) * 0.89;
      z = d * (i % 2 ? 0.22 : -0.22);
    } else if (i === 13) {
      x = w * 0.36;
      z = d * 0.32;
    }
    let y = -Infinity;
    if (wall ? i === 5 || i === 7 : i >= 5 && i < 13) {
      const side = (i - 5) % 4;
      const low = i >= 9;
      const u = low === (side < 2) ? 0.22 : 0.78;
      const h = top * (low ? 0.23 : 0.68);
      const along = side % 2 ? z0 + u * dz : x0 + u * dx;
      const hit = surface(model, along, h, side % 2 ? 0 : 2, side < 2 ? 1 : -1);
      if (Number.isFinite(hit)) {
        x = side % 2 ? hit : along;
        z = side % 2 ? along : hit;
        y = h;
      }
    }
    if (!Number.isFinite(y)) y = surface(model, x, z);
    if (!(y > PAD_Y + 0.15) && i > 0) {
      // A courtyard, or a gap in a gate: return to the main body.
      x = x0 + dx * (0.5 + 0.3 * Math.cos(i * GOLDEN));
      z = z0 + dz * (0.5 + 0.3 * Math.sin(i * GOLDEN));
      y = surface(model, x, z);
    }
    points[i * 3] = x / w;
    points[i * 3 + 1] = Math.max(PAD_Y, y);
    points[i * 3 + 2] = z / d;
  }
  // Three pairs of posts and rafters fitted under the main span, even
  // when it is offset or the roof runs across the short side of the lot.
  const frame: Rafter[] = [];
  if (main >= 0 && top >= 1.2) {
    for (const u of [0.13, 0.5, 0.87]) {
      const ridgeX = x0 + dx * (dx >= dz ? u : 0.5);
      const ridgeZ = z0 + dz * (dx >= dz ? 0.5 : u);
      const ridgeY = surface(model, ridgeX, ridgeZ) - 0.12;
      if (ridgeY < 1.25) continue;
      for (const edge of [1, 0]) {
        const x = dx >= dz ? ridgeX : x0 + dx * edge;
        const z = dx >= dz ? z0 + dz * edge : ridgeZ;
        const eave = Math.min(ridgeY, surface(model, x, z) - 0.08, top);
        if (eave > 1) frame.push({ x, z, eave, ridgeX, ridgeZ, ridgeY });
      }
    }
  }
  const roof = { height: piece ? model.top : model.height, points, frame };
  roofs.set(key, roof);
  return roof;
}

export class FireSurfaces {
  private readonly looks: BuildingLooks;
  private readonly look: Look = { nation: 'england', era: 1, variant: -1 };
  private readonly tilt = { y: 0, gx: 0, gz: 0 };

  constructor(private readonly world: World) {
    this.looks = new BuildingLooks(world);
  }

  /** Use the live renderer's mesh. A headless world can generate the same anchors once. */
  private roof(b: Building, model?: BuildingModel): Roof {
    if (model !== undefined) return sampleRoof(model);
    const { nation, era, variant } = this.looks.shownLook(b, this.look);
    const known = roofs.get(variantKey(b.type, nation, era, variant));
    if (known !== undefined) return known;
    const m = buildModel(b.type, nation, era, variant);
    const result = sampleRoof(m);
    m.geometry.dispose();
    return result;
  }

  /** Write x,y,z triples in world space and return the model's ground level. */
  place(b: Building, out: Float32Array, base: number): number {
    const world = this.world;
    const live = shownBuilding(world, b.id);
    if (live && 'mat' in live && live.model) {
      const m = live.mat;
      const roof = sampleRoof(live.model);
      const clip = b.state === 'site' ? 0.1 + (roof.height - 0.1) * live.progress : Infinity;
      for (let i = 0; i < FIRE_STRIDE; i += 3) {
        const x = roof.points[i]! * live.nl;
        const z = roof.points[i + 2]! * live.nd;
        const y = Math.min(clip, roof.points[i + 1]!) * live.nh / live.model.hgt;
        out[base++] = m[12]! + x * m[0]! + y * m[4]! + z * m[8]!;
        out[base++] = m[13]! + x * m[1]! + y * m[5]! + z * m[9]!;
        out[base++] = m[14]! + x * m[2]! + y * m[6]! + z * m[10]!;
      }
      return m[13]!;
    }
    const shown = live && 'y' in live ? live : undefined;
    const farm = b.type === 'farm';
    const piece = b.type === 'wall' || b.type === 'tower' || b.type === 'gate';
    const tilt = farm ? shown ?? fieldTilt(world.map, b.x, b.z, b.rot, b.w, b.d, this.tilt) : null;
    const gy = tilt?.y ?? shown?.y ?? (piece ? world.surfaceY(b.x, b.z) : standLevel(world.map, b));
    const hut = farm && shown && shown.model.bodies.length > 0 && hasCropRows(shown.model.nation);
    const roof = (farm && !hut) || piece ? null : this.roof(b, shown?.model);
    const nation = farm ? shown?.model.nation ?? this.looks.shownLook(b, this.look).nation : null;
    const clip = b.state === 'site' && roof ? 0.12 + (roof.height - 0.12) * (shown?.progress ?? builtShare(b)) : Infinity;
    const cut = shown?.fireCut ?? 0;
    const top = piece ? structureTop(b) : 0;
    const c = Math.cos(b.rot);
    const s = Math.sin(b.rot);
    const turn = idHash(b.id, 3) * Math.PI * 2;
    for (let i = 0; i < TONGUE_MAX; i++) {
      let x: number;
      let z: number;
      let y: number;
      // As the crop fire grows, two of its flames catch on the hut itself.
      if (roof && (!farm || i === 7 || i === 12)) {
        const p = (farm ? (i === 7 ? 1 : 6) : i) * 3;
        x = roof.points[p]! * b.w;
        z = roof.points[p + 2]! * b.d;
        // Keep fire below the lowest part of the ragged cut, inside the shell.
        const limit = cut > 0 ? Math.max(0.16, cut - 0.99) : clip;
        y = gy + Math.min(limit, roof.points[p + 1]!);
        if (tilt) y += tilt.gx * x + tilt.gz * z;
      } else {
        const r = 0.4 * Math.sqrt(i / TONGUE_MAX);
        x = Math.cos(turn + i * GOLDEN) * r * b.w;
        z = Math.sin(turn + i * GOLDEN) * r * b.d;
        if (tilt) {
          // Put the base in the crop rows, below the changing stalk tops. Avoid the hut and canal.
          const rice = nation === 'japan';
          const start = -FIELD_HALF + (rice ? 0.3 : 0.1);
          const step = rice ? 0.75 : ROW_STEP;
          z = start + Math.round((z - start) / step) * step;
          if (rice && Math.abs(z + 0.4) < 0.4) z += step;
          if (z > FARM_HUT_Z - 0.6) x = Math.max(x, FARM_HUT_X + 0.6);
          if (nation === 'egypt') x = Math.min(x, FARM_CANAL_X - 0.65);
          if (rice) x = start + Math.round((x - start) / step) * step;
          y = gy + tilt.gx * x + tilt.gz * z + PAD_Y + (rice ? 0.07 : 0.035);
          if (nation && !hasCropRows(nation)) {
            y = fieldSurface(world, b, b.x + x * c + z * s, b.z - x * s + z * c) ?? y;
          }
        } else {
          y = world.surfaceY(b.x + x * c + z * s, b.z - x * s + z * c) + top * 0.93;
        }
      }
      out[base++] = b.x + x * c + z * s;
      out[base++] = y;
      out[base++] = b.z - x * s + z * c;
    }
    return gy;
  }
}
