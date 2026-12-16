// Where the pieces of a field work stand (docs/TECH.md 24.7): a row of pieces across its footprint
// (w along local x, d along local z, the front toward +z), each with its own lean, height and build
// order, laid out to fit the placed work's own size. Jitter comes from a stream seeded by the work id,
// so a work looks the same every time it is drawn.

import type { FieldworkKind } from '../../data/fieldworks';
import { nationKit, type NationId } from '../../data/nations';
import { rng, type Rnd } from '../forts/kit/geom';

/** What a piece is to its work: a part of the defense, the dug earth under it, the pennant, or razed bits. */
export const Role = { Part: 0, Ground: 1, Flag: 2, Bits: 3 } as const;
export type Role = (typeof Role)[keyof typeof Role];

export interface PieceSpec {
  key: string;
  role: Role;
  /** Base point in the work's frame (m). */
  lx: number;
  lz: number;
  /** Turn about y, lean about the piece's x (positive tips its top toward +z), roll about its z (rad). */
  yaw: number;
  pitch: number;
  roll: number;
  sx: number;
  sy: number;
  sz: number;
  /** Build order 0 to 1: parts rise out of the ground in this order as the work is built. */
  order: number;
}

/** Height of a sharpened stake above the ground (pieces.ts stake). */
const STAKE_LEN = 1.45;

function spec(key: string, role: Role, lx: number, lz: number, order: number, o: Partial<PieceSpec> = {}): PieceSpec {
  return { key, role, lx, lz, yaw: 0, pitch: 0, roll: 0, sx: 1, sy: 1, sz: 1, order, ...o };
}

/** Kinds whose faces carry the player colour: no pennant needed. */
const FACED: ReadonlySet<FieldworkKind> = new Set(['shieldWall', 'pavise']);

const jit = (r: Rnd, a: number): number => (r() - 0.5) * 2 * a;

/** Pieces of a field work of `kind` and size w by d, for a work of `nation`. `seed` varies the jitter. */
export function layoutFieldwork(kind: FieldworkKind, nation: NationId, w: number, d: number, seed: number): PieceSpec[] {
  nation = nationKit(nation);
  const r = rng(seed * 7919 + 17);
  const out: PieceSpec[] = [spec('scar', Role.Ground, 0, 0, -1, { sx: w, sz: d })];
  const hw = w / 2;
  const hd = d / 2;
  switch (kind) {
    case 'stakes': {
      const n = Math.max(2, Math.round(w / 0.48));
      const step = w / n;
      const rows = d >= 0.9 ? 2 : 1;
      for (let row = 0; row < rows; row++) {
        const baseZ = -hd + 0.1 + row * 0.24;
        const count = n - row;
        for (let i = 0; i < count; i++) {
          const sy = 0.9 + r() * 0.18;
          const reach = Math.max(0.2, hd - 0.08 - baseZ);
          const lean = Math.min(0.72, Math.max(0.25, Math.asin(Math.min(0.95, reach / (STAKE_LEN * sy))))) - r() * 0.08;
          out.push(spec('stake', Role.Part, -hw + (i + 0.5 + row * 0.5) * step + jit(r, 0.03), baseZ, (i + row * 0.5) / n, { yaw: jit(r, 0.12), pitch: lean, roll: jit(r, 0.06), sy }));
        }
      }
      break;
    }
    case 'shieldWall': {
      // Half the width of a shield: the end ones stand inside the footprint.
      const half = nation === 'england' ? 0.43 : 0.31;
      const n = Math.max(2, Math.round(w / (nation === 'england' ? 0.66 : 0.62)));
      const step = Math.max(0, w - 2 * half) / (n - 1);
      for (let i = 0; i < n; i++) {
        // Round shields overlap: every other one stands a little forward.
        const lz = hd - 0.16 + (nation === 'england' ? (i % 2 ? -0.05 : 0.02) : 0);
        out.push(spec(`shield:${nation}`, Role.Part, -hw + half + i * step, lz, i / n, { yaw: jit(r, 0.08), pitch: -0.2 + jit(r, 0.04), roll: jit(r, 0.04) }));
      }
      break;
    }
    case 'palisade': {
      const n = Math.max(3, Math.round(w / 0.24));
      const step = w / n;
      for (let i = 0; i < n; i++) {
        const key = i % 4 === 2 || (n < 6 && i === 1) ? 'logBrace' : 'log';
        out.push(spec(key, Role.Part, -hw + (i + 0.5) * step, hd - 0.14, i / n, { yaw: jit(r, 0.05), roll: jit(r, 0.025), sx: step / 0.25, sy: 0.92 + r() * 0.14 }));
      }
      break;
    }
    case 'pavise': {
      const n = Math.max(1, Math.round(w / 1.0));
      const step = w / n;
      for (let i = 0; i < n; i++) {
        out.push(spec(`pavise:${nation}`, Role.Part, -hw + (i + 0.5) * step, hd - 0.13, i / n, { yaw: jit(r, 0.1), pitch: -0.17 + jit(r, 0.03) }));
      }
      break;
    }
    case 'gabion': {
      const n = Math.max(1, Math.round(w / 0.96));
      const step = w / n;
      const k = Math.min(1, step / 0.96, d / 0.96);
      for (let i = 0; i < n; i++) out.push(spec('gabion', Role.Part, -hw + (i + 0.5) * step, 0, i / n, { yaw: r() * Math.PI * 2, sx: k, sy: 0.95 + r() * 0.08, sz: k }));
      break;
    }
    case 'abatis': {
      const n = Math.max(1, Math.round(w / 2.2));
      const step = w / n;
      for (let i = 0; i < n; i++) {
        out.push(spec('abatis', Role.Part, -hw + (i + 0.5) * step, (i % 2 ? 0.08 : -0.05) * Math.min(1, d / 2), i / n, { yaw: jit(r, 0.05), sx: step / 2.36, sz: Math.min(1, d / 2), sy: 0.9 + r() * 0.2 }));
      }
      break;
    }
    case 'trench': {
      const n = Math.max(1, Math.round(w / 1.25));
      const step = w / n;
      for (let i = 0; i < n; i++) out.push(spec('trench', Role.Part, -hw + (i + 0.5) * step, 0, i / n, { sx: step, sz: d / 1.5 }));
      break;
    }
    case 'wire': {
      const n = Math.max(1, Math.round(w / 1.5));
      const step = w / n;
      for (let i = 0; i < n; i++) out.push(spec('wire', Role.Part, -hw + i * step, 0, i / n, { sx: step, sy: 0.95 + r() * 0.1, sz: d / 1.2 }));
      break;
    }
    case 'umadome': {
      // Bamboo fence bays (Japan's Umadome, play-test round 10b), each about 1.3 m wide.
      const n = Math.max(1, Math.round(w / 1.3));
      const step = w / n;
      for (let i = 0; i < n; i++) out.push(spec('bamboo', Role.Part, -hw + i * step, 0, i / n, { sx: step, sy: 0.95 + r() * 0.08, sz: Math.min(1, d / 0.8) }));
      break;
    }
    case 'sandbags': {
      const n = Math.max(1, Math.round(w / 1.0));
      const step = w / n;
      for (let i = 0; i < n; i++) out.push(spec('sandbags', Role.Part, -hw + (i + 0.5) * step, 0, i / n, { sx: step, sz: d / 1.0 }));
      break;
    }
    case 'tankTrap': {
      // A hedgehog reaches 0.82 m from its middle; turned in steps of 60 degrees its ends stay 0.71 m
      // deep, so it fits the footprint's depth.
      const n = Math.max(1, Math.round(w / 1.8));
      const step = w / n;
      const k = Math.min(1, d / 1.44, step / 1.66);
      for (let i = 0; i < n; i++) out.push(spec('hedgehog', Role.Part, -hw + (i + 0.5) * step, 0, i / n, { yaw: (i % 2) * (Math.PI / 3) + jit(r, 0.06), sx: k, sy: k, sz: k }));
      break;
    }
    case 'deployable': {
      const n = Math.max(1, Math.round(w / 2.0));
      const step = w / n;
      for (let i = 0; i < n; i++) out.push(spec('cover', Role.Part, -hw + (i + 0.5) * step, 0, i / n, { yaw: jit(r, 0.05), sx: step / 2.0, sz: Math.min(1, d / 0.8) }));
      break;
    }
  }
  if (!FACED.has(kind)) out.push(spec('pennant', Role.Flag, hw - 0.14, -hd + 0.12, -1));
  // Razed bits: a patch about every 1.6 m along the line.
  const bits = Math.max(1, Math.round(w / 1.6));
  for (let i = 0; i < bits; i++) out.push(spec('debris', Role.Bits, -hw + (i + 0.5) * (w / bits), jit(r, 0.15 * d), -1, { yaw: r() * Math.PI * 2 }));
  return out;
}
