// Stable sources for a building fire. Sample the model once per variant, then place those points
// only when the nearest fires are refreshed. Neither the fire shader nor the frame loop casts rays.
import type { Building } from '../../sim/types';
import type { World } from '../../sim/World';
import { PAD_Y } from '../buildings/kit/parts';
import { FARM_CANAL_X, FARM_HUT_X, FARM_HUT_Z, FIELD_HALF, ROW_STEP } from '../buildings/kit/works';
import { BuildingLooks, shownBuilding, type Look } from '../buildings/looks';
import { buildModel, variantKey, type BuildingModel } from '../buildings/models';
import { fieldTilt, standLevel } from '../buildings/placement';
import type { PieceModel } from '../forts/models';
import { TONGUE_MAX } from './burning';
import { builtShare, structureTop } from './materials';
import { idHash } from './math';

export const FIRE_STRIDE = 3 * TONGUE_MAX;
const GOLDEN = 2.399963;

/** Highest solid surface under (x,z) in a triangle list, ignoring slivers and flagpoles. */
function surfaceY(p: ArrayLike<number>, indices: ArrayLike<number> | undefined, x: number, z: number): number {
  let y = PAD_Y;
  const count = indices?.length ?? p.length / 3;
  for (let k = 0; k < count; k += 3) {
    const i = (indices ? indices[k]! : k) * 3;
    const j = (indices ? indices[k + 1]! : k + 1) * 3;
    const third = (indices ? indices[k + 2]! : k + 2) * 3;
    const dx = x - p[i]!;
    const dz = z - p[i + 2]!;
    const ux = p[j]! - p[i]!;
    const uz = p[j + 2]! - p[i + 2]!;
    const vx = p[third]! - p[i]!;
    const vz = p[third + 2]! - p[i + 2]!;
    const det = ux * vz - uz * vx;
    if (Math.abs(det) < 0.02) continue;
    const u = (dx * vz - dz * vx) / det;
    if (u < 0 || u > 1) continue;
    const v = (ux * dz - uz * dx) / det;
    if (v < 0 || u + v > 1) continue;
    y = Math.max(y, (1 - u - v) * p[i + 1]! + u * p[j + 1]! + v * p[third + 1]!);
  }
  return y;
}

interface Roof {
  height: number;
  points: Float32Array;
}

/** Only these small arrays survive model disposal. The keys already include nation, era and variant. */
const roofs = new Map<number, Roof>();

function sampleRoof(model: BuildingModel | PieceModel): Roof {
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
  const p = model.geometry.getAttribute('position').array;
  const points = new Float32Array(FIRE_STRIDE);
  for (let i = 0; i < TONGUE_MAX; i++) {
    // Early tongues hug the main roof. A larger blaze can reach the outbuildings and yard.
    const centre = main >= 0 && i < 9;
    const r = 0.42 * Math.sqrt((i + 0.12) / (centre ? 9 : TONGUE_MAX));
    const u = r * Math.cos(i * GOLDEN);
    const v = r * Math.sin(i * GOLDEN);
    const x = centre ? bodies[main]! * (0.5 - u) + bodies[main + 2]! * (0.5 + u) : u * w;
    const z = centre ? bodies[main + 1]! * (0.5 - v) + bodies[main + 3]! * (0.5 + v) : v * d;
    points[i * 3] = x / w;
    points[i * 3 + 1] = surfaceY(p, model.geometry.index?.array, x, z);
    points[i * 3 + 2] = z / d;
  }
  const roof = { height: piece ? model.top : model.height, points };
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
    const roof = farm || piece ? null : this.roof(b, shown?.model);
    const nation = farm ? shown?.model.nation ?? this.looks.shownLook(b, this.look).nation : null;
    const clip = b.state === 'site' && roof ? 0.12 + (roof.height - 0.12) * (shown?.progress ?? builtShare(b)) : Infinity;
    const top = piece ? structureTop(b) : 0;
    const c = Math.cos(b.rot);
    const s = Math.sin(b.rot);
    const turn = idHash(b.id, 3) * Math.PI * 2;
    for (let i = 0; i < TONGUE_MAX; i++) {
      let x: number;
      let z: number;
      let y: number;
      if (roof) {
        x = roof.points[i * 3]! * b.w;
        z = roof.points[i * 3 + 2]! * b.d;
        y = gy + Math.min(clip, roof.points[i * 3 + 1]!);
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
